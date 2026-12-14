-- Ecosystem A1 (plan ~/sovafit-ops/plans/ecosystem/a1-i1-plan.md, PR 2; owner decisions 15 Dec 2026). Additive only.
--
--   workout_logs.feel     the finish sheet's "How did it feel?" as 1..5 (Easy, OK, Good, Hard, Max), read from the first
--                         line of the note ("Felt: Hard"), which old and new app builds keep writing. A trigger fills it on
--                         every write; existing logs are back-filled in batches below (their updated_at is kept).
--   automation_settings   ready-made automations, all OFF by default: one row per (workspace, client, key); client_id
--                         null = "all my clients". A client row overrides the workspace row as a whole.
--   checkin_schedules     the weekly check-in (A1-1): one per client; weekday + local time (client zone), every 1-4 weeks.
--   automation_runs       history (spec §13) and dedupe: one row per (rule, period) via dedupe_key; pruned after 90 days.
--   private.automation_tick()  every 15 minutes (cron automation-tick): sends due check-ins (A1-1), check-in reminders
--                         (A1-2, auto-cancelled once the form is submitted), and the 9 am client nudges: missed session
--                         (A1-3), quiet week (A1-4), re-scan (A1-5). Coach-only insights are I1 (a later migration).
--
-- Client messages are neutral or positive only (owner Q2). Caps on automation pushes: 1 per client per local day,
-- 3 per 7 days, none 21:00-08:00 local; the sender still applies the client's own notification_prefs on top.
-- Paused clients and former clients get nothing (a 'skipped' history row says why).
--
-- Access
--   coach of the workspace   reads settings, schedules and runs; writes settings and schedules only through
--                            save_automation_setting / save_checkin_schedule (current client, two-step, not paused,
--                            bounds, banned words).
--   client                   never reads settings, schedules or runs; my_automation_nudges() returns only the text of
--                            the nudges they received (for the Today cards).
--   anon / everyone else     nothing. Only the cron job (migration owner) writes runs.
--
-- Deploy before the web (PR 3) and app (PR 4) changes.

set local lock_timeout = '5s';

-- 1. Feel -----------------------------------------------------------------------------------------------------------

alter table public.workout_logs add column feel smallint constraint workout_logs_feel_check check (feel between 1 and 5);

-- Mirrors feelScoreFromNotes (packages/shared/src/insights/feel.ts): the first line exactly "Felt: <word>".
create function private.feel_from_notes(p_notes text) returns smallint
language sql immutable set search_path = '' as $$
  select (case split_part(coalesce(p_notes, ''), E'\n', 1)
    when 'Felt: Easy' then 1 when 'Felt: OK' then 2 when 'Felt: Good' then 3 when 'Felt: Hard' then 4 when 'Felt: Max' then 5
  end)::smallint;
$$;
revoke execute on function private.feel_from_notes(text) from public, anon, authenticated, service_role;

-- Named zz so it runs after workout_logs_touch_updated_at (before triggers fire in name order): the back-fill below
-- puts updated_at back, so the admin "last active" (max updated_at) does not jump for every old log.
create function private.workout_log_feel() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.feel := coalesce(private.feel_from_notes(new.notes), new.feel);
  elsif new.notes is distinct from old.notes then
    new.feel := private.feel_from_notes(new.notes);
  elsif auth.uid() is null and coalesce(current_setting('caltracker.feel_backfill', true), '') = 'on' then
    new.updated_at := old.updated_at;
  end if;
  return new;
end;
$$;
revoke execute on function private.workout_log_feel() from public, anon, authenticated, service_role;
create trigger workout_logs_zz_feel before insert or update on public.workout_logs
  for each row execute function private.workout_log_feel();

-- Back-fill in batches; returns how many logs got a feel. Re-runnable (only rows still null are touched).
create function private.backfill_workout_log_feel(p_batch integer default 1000) returns integer
language plpgsql set search_path = '' as $$
declare
  v_total integer := 0;
  v_n integer;
begin
  perform set_config('caltracker.feel_backfill', 'on', true);
  loop
    update public.workout_logs l set feel = private.feel_from_notes(l.notes)
    where l.id in (select x.id from public.workout_logs x
                   where x.feel is null and x.notes like 'Felt: %' and private.feel_from_notes(x.notes) is not null
                   limit p_batch);
    get diagnostics v_n = row_count;
    v_total := v_total + v_n;
    exit when v_n = 0;
  end loop;
  perform set_config('caltracker.feel_backfill', 'off', true);
  return v_total;
end;
$$;
revoke execute on function private.backfill_workout_log_feel(integer) from public, anon, authenticated, service_role;

select private.backfill_workout_log_feel();

-- 2. Tables ---------------------------------------------------------------------------------------------------------

create table public.automation_settings (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces on delete cascade,
  -- Null = every client of the workspace ("all my clients": per-client sends, never a broadcast).
  client_id uuid references auth.users on delete cascade,
  key text not null constraint automation_settings_key_check
    check (key in ('checkin_reminder', 'missed_session', 'quiet_week', 'rescan')),
  enabled boolean not null default false,
  params jsonb not null default '{}' check (jsonb_typeof(params) = 'object' and pg_column_size(params) <= 1024),
  -- {} = built-in text; else { "title", "body" } (client text: banned words and client topics checked on save).
  wording jsonb not null default '{}' check (jsonb_typeof(wording) = 'object' and pg_column_size(wording) <= 2048),
  updated_by uuid references auth.users on delete set null,
  updated_at timestamptz not null default now(),
  constraint automation_settings_one unique nulls not distinct (workspace_id, client_id, key)
);
create index automation_settings_client_idx on public.automation_settings (client_id);
create index automation_settings_updated_by_idx on public.automation_settings (updated_by);
create index automation_settings_enabled_idx on public.automation_settings (workspace_id, key) where enabled;

create table public.checkin_schedules (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces on delete cascade,
  client_id uuid not null references auth.users on delete cascade,
  -- Deleting the template keeps the schedule; the tick then records 'no_template' until the coach picks another.
  template_id uuid references public.form_templates on delete set null,
  weekday smallint not null check (weekday between 1 and 7), -- ISO: 1 Monday .. 7 Sunday
  -- Outside quiet hours, on the tick's 15 minutes.
  local_time time not null check (local_time between time '08:00' and time '20:45'
    and extract(second from local_time) = 0 and extract(minute from local_time)::integer % 15 = 0),
  every_weeks smallint not null default 1 check (every_weeks between 1 and 4),
  enabled boolean not null default false,
  next_run_at timestamptz,
  last_run_at timestamptz,
  updated_by uuid references auth.users on delete set null,
  updated_at timestamptz not null default now(),
  constraint checkin_schedules_one unique (workspace_id, client_id),
  constraint checkin_schedules_next check (not enabled or next_run_at is not null)
);
create index checkin_schedules_due_idx on public.checkin_schedules (next_run_at) where enabled;
create index checkin_schedules_client_idx on public.checkin_schedules (client_id);
create index checkin_schedules_template_idx on public.checkin_schedules (template_id);
create index checkin_schedules_updated_by_idx on public.checkin_schedules (updated_by);

-- status: done = action taken without a push (card only, or push blocked: see reason); delivered = push queued too;
-- cancelled = no longer needed (form submitted or deleted); skipped = not sent (reason). title/body = the client text sent.
create table public.automation_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces on delete cascade,
  client_id uuid not null references auth.users on delete cascade,
  key text not null constraint automation_runs_key_check
    check (key in ('checkin', 'checkin_reminder', 'missed_session', 'quiet_week', 'rescan')),
  dedupe_key text not null constraint automation_runs_dedupe unique check (char_length(dedupe_key) <= 200),
  status text not null check (status in ('triggered', 'done', 'delivered', 'cancelled', 'skipped')),
  -- error: the tick failed for this client (logged as a warning with the SQL state). Reminders and nudges are tried
  -- again on the next tick; a failed check-in is not (its next_run_at has moved on) and waits for its next run.
  reason text check (reason in ('paused', 'not_client', 'quiet_hours', 'cap', 'submitted', 'no_template', 'no_zone',
    'error')),
  pushed boolean not null default false,
  -- No foreign key: push_outbox rows are cleaned up hourly; this stays as history.
  push_id uuid,
  form_id uuid references public.client_forms on delete set null,
  workout_id uuid references public.workouts on delete set null,
  title text check (char_length(title) <= 60),
  body text check (char_length(body) <= 400),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index automation_runs_client_idx on public.automation_runs (client_id, created_at desc);
create index automation_runs_workspace_idx on public.automation_runs (workspace_id, created_at desc);
create index automation_runs_created_idx on public.automation_runs (created_at);
create index automation_runs_form_idx on public.automation_runs (form_id);
create index automation_runs_workout_idx on public.automation_runs (workout_id);

revoke all on table public.automation_settings, public.checkin_schedules, public.automation_runs
  from public, anon, authenticated;
grant select on public.automation_settings, public.checkin_schedules, public.automation_runs to authenticated;
grant select, insert, update, delete on public.automation_settings, public.checkin_schedules, public.automation_runs
  to service_role;

alter table public.automation_settings enable row level security;
alter table public.checkin_schedules enable row level security;
alter table public.automation_runs enable row level security;

-- Coach of the workspace only; clients read none of it (coach notes about them).
create policy automation_settings_select on public.automation_settings for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[]));
create policy checkin_schedules_select on public.checkin_schedules for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[]));
create policy automation_runs_select on public.automation_runs for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[]));
create policy coach_two_step on public.automation_settings as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));
create policy coach_two_step on public.checkin_schedules as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));
create policy coach_two_step on public.automation_runs as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));

-- 3. Push kinds -----------------------------------------------------------------------------------------------------

alter table public.push_outbox drop constraint push_outbox_type_check;
alter table public.push_outbox add constraint push_outbox_type_check check (type in (
  'workout_assigned', 'workout_changed', 'daily_reminder', 'coach_logged', 'message', 'workout_comment',
  'meal_comment', 'food_targets', 'community_coach_post', 'community_activity', 'test', 'task_due', 'form_request',
  'checkin_sent', 'checkin_reminder', 'nudge'
));
alter table public.notification_prefs drop constraint notification_prefs_disabled_check;
alter table public.notification_prefs add constraint notification_prefs_disabled_check check (disabled <@ array[
  'workout_assigned', 'workout_changed', 'daily_reminder', 'coach_logged', 'still_training', 'message',
  'workout_comment', 'meal_comment', 'food_targets', 'community_coach_post', 'community_activity', 'task_due',
  'form_request', 'checkin_sent', 'checkin_reminder', 'nudge'
]::text[]);

-- 4. Rules shared by the save functions and the tick ----------------------------------------------------------------

-- Defaults and bounds per key (integers [min, max], or "bool"). Mirrored by the Automations page (PR 3).
create function private.automation_defaults(p_key text) returns jsonb
language sql immutable set search_path = '' as $$
  select case p_key
    when 'checkin_reminder' then '{"delay_hours": 24}'::jsonb
    when 'missed_session' then '{"push": false}'::jsonb
    when 'quiet_week' then '{"days": 5, "push": false}'::jsonb
    when 'rescan' then '{"weeks": 4, "push": false}'::jsonb
  end;
$$;
revoke execute on function private.automation_defaults(text) from public, anon, authenticated, service_role;

-- Built-in client text (CLIENT_TEXT in packages/shared/src/insights/wording.ts, PR 1). {workout} is filled in.
create function private.automation_text(p_key text) returns jsonb
language sql immutable set search_path = '' as $$
  select case p_key
    when 'checkin' then '{"title": "Your weekly check-in", "body": "Your coach sent your weekly check-in."}'::jsonb
    when 'checkin_reminder' then '{"title": "Check-in", "body": "Your check-in is waiting whenever you have a minute."}'::jsonb
    when 'missed_session' then jsonb_build_object('title', 'Yesterday''s workout',
      'body', 'Yesterday''s {workout} is still waiting. Want to move it?')
    when 'quiet_week' then jsonb_build_object('title', 'Checking in',
      'body', 'We haven''t seen you in a few days. Anything your coach can help with?')
    when 'rescan' then '{"title": "Time for a new scan", "body": "A fresh scan helps your coach keep your plan on track."}'::jsonb
  end;
$$;
revoke execute on function private.automation_text(text) from public, anon, authenticated, service_role;

-- Raises 22023 (hint bad_key / bad_params / bad_param / out_of_range) unless p_params fits the key.
create function private.automation_check_params(p_key text, p_params jsonb) returns void
language plpgsql immutable set search_path = '' as $$
declare
  v_specs constant jsonb := '{
    "checkin_reminder": {"delay_hours": [12, 72]},
    "missed_session": {"push": "bool"},
    "quiet_week": {"days": [3, 14], "push": "bool"},
    "rescan": {"weeks": [2, 12], "push": "bool"}
  }';
  v_spec jsonb := v_specs -> p_key;
  v_k text;
  v_v jsonb;
begin
  if v_spec is null then
    raise exception 'Unknown automation.' using errcode = '22023', hint = 'bad_key';
  end if;
  if p_params is null or jsonb_typeof(p_params) <> 'object' or pg_column_size(p_params) > 1024 then
    raise exception 'The settings are not valid.' using errcode = '22023', hint = 'bad_params';
  end if;
  for v_k, v_v in select * from jsonb_each(p_params) loop
    if not v_spec ? v_k then
      raise exception 'Unknown setting %.', v_k using errcode = '22023', hint = 'bad_param';
    end if;
    if v_spec -> v_k = '"bool"'::jsonb then
      if jsonb_typeof(v_v) <> 'boolean' then
        raise exception 'Setting % must be on or off.', v_k using errcode = '22023', hint = 'bad_param';
      end if;
    elsif jsonb_typeof(v_v) <> 'number' or (v_v #>> '{}')::numeric <> trunc((v_v #>> '{}')::numeric) then
      raise exception 'Setting % must be a whole number.', v_k using errcode = '22023', hint = 'bad_param';
    elsif (v_v #>> '{}')::numeric < (v_spec -> v_k ->> 0)::numeric or (v_v #>> '{}')::numeric > (v_spec -> v_k ->> 1)::numeric then
      raise exception 'Setting % must be between % and %.', v_k, v_spec -> v_k ->> 0, v_spec -> v_k ->> 1
        using errcode = '22023', hint = 'out_of_range';
    end if;
  end loop;
end;
$$;
revoke execute on function private.automation_check_params(text, jsonb) from public, anon, authenticated, service_role;

-- bannedWordPattern (packages/shared/src/insights/wording.ts): spaces match any whitespace; the last word also matches
-- its endings (s, es, ed, ing, ings); a last word ending in "e" also matches without it (cure -> curing, cured).
create function private.banned_word_pattern(p_word text) returns text
language sql immutable set search_path = '' as $$
  select case when p_head = '' then '' else replace(p_head, ' ', '\s+') || '\s+' end
    || case when right(p_last, 1) = 'e'
         then '(?:' || p_last || '(?:s|d|es|ed|ing|ings)?|' || left(p_last, -1) || '(?:ed|ing|ings))'
         else p_last || '(?:s|es|ed|ing|ings)?' end
  from (select regexp_replace(p_word, '^.* ', '') as p_last,
               coalesce(substring(p_word from '^(.*) [^ ]*$'), '') as p_head) w;
$$;
revoke execute on function private.banned_word_pattern(text) from public, anon, authenticated, service_role;

-- Returns the cleaned wording ({} or {title, body}); raises 22023 (bad_wording / line_long / banned_word / client_topic).
-- Banned words: INSIGHT_BANNED_WORDS (N3 BANNED_WORDS + the A1/I1 words + the #445 health-claim words), in the same
-- order; whole words with endings (banned_word_pattern), any case, curly apostrophe read as '. Client topics:
-- CLIENT_FORBIDDEN_TOPICS (substring), since every A1 text goes to the client.
create function private.automation_check_wording(p_wording jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  v_banned constant text[] := array['fast', 'fasting', 'skip', 'skipping', 'skipped', 'cheat', 'cheating', 'burn off',
    'earn', 'make up for', 'making up for', 'compensate', 'compensating', 'punish', 'punishment', 'bad day', 'guilt',
    'guilty', 'restrict', 'restricting', 'restriction', 'detox', 'cleanse', 'starve', 'starving', 'be good', 'diet',
    'lazy', 'fail', 'failure', 'slacking', 'gave up', 'excuse', 'excuses', 'overweight', 'fat', 'should have',
    'too much', 'disappointing', 'you ate',
    'diagnose', 'diagnosis', 'treat', 'treatment', 'cure', 'rehab', 'rehabilitation', 'fix your', 'safe for'];
  v_topics constant text[] := array['weight', 'weigh', 'body fat', 'kg', 'lbs', 'under-eat', 'eating less',
    'under target', 'below target', 'behind', 'missed', 'miss', 'declin', 'effort', 'sleep', 'heart rate'];
  v_title text;
  v_body text;
  v_text text;
  v_word text;
begin
  if p_wording is null or jsonb_typeof(p_wording) <> 'object' or pg_column_size(p_wording) > 2048 then
    raise exception 'The wording is not valid.' using errcode = '22023', hint = 'bad_wording';
  end if;
  if p_wording = '{}'::jsonb then
    return '{}'::jsonb;
  end if;
  if (select count(*) from jsonb_object_keys(p_wording) k where k not in ('title', 'body')) > 0
     or jsonb_typeof(p_wording -> 'title') is distinct from 'string'
     or jsonb_typeof(p_wording -> 'body') is distinct from 'string' then
    raise exception 'The message needs a title and a text.' using errcode = '22023', hint = 'bad_wording';
  end if;
  v_title := regexp_replace(p_wording ->> 'title', '^[ \t\r\n\f\v]+|[ \t\r\n\f\v]+$', '', 'g');
  v_body := regexp_replace(p_wording ->> 'body', '^[ \t\r\n\f\v]+|[ \t\r\n\f\v]+$', '', 'g');
  if v_title = '' or v_body = '' then
    raise exception 'The message needs a title and a text.' using errcode = '22023', hint = 'bad_wording';
  end if;
  if char_length(v_title) > 60 or char_length(v_body) > 280 then
    raise exception 'That message is too long.' using errcode = '22023', hint = 'line_long';
  end if;
  v_text := lower(replace(v_title || ' ' || v_body, '’', ''''));
  foreach v_word in array v_banned loop
    if v_text ~ ('(^|[^a-z])' || private.banned_word_pattern(v_word) || '($|[^a-z])') then
      raise exception 'Please do not use "%".', v_word using errcode = '22023', hint = 'banned_word';
    end if;
  end loop;
  foreach v_word in array v_topics loop
    if strpos(v_text, v_word) > 0 then
      raise exception 'Client messages stay positive: please leave out "%".', v_word
        using errcode = '22023', hint = 'client_topic';
    end if;
  end loop;
  return jsonb_build_object('title', v_title, 'body', v_body);
end;
$$;
revoke execute on function private.automation_check_wording(jsonb) from public, anon, authenticated, service_role;

-- The setting that applies to one client: their own row, else the workspace row, else off with the defaults.
create function private.automation_effective(p_ws uuid, p_client uuid, p_key text,
  out enabled boolean, out params jsonb, out wording jsonb)
language sql stable set search_path = '' as $$
  select coalesce(s.enabled, false), private.automation_defaults(p_key) || coalesce(s.params, '{}'),
    coalesce(s.wording, '{}')
  from (select 1) one
  left join lateral (
    select a.enabled, a.params, a.wording from public.automation_settings a
    where a.workspace_id = p_ws and a.key = p_key and (a.client_id = p_client or a.client_id is null)
    order by a.client_id nulls last limit 1
  ) s on true;
$$;
revoke execute on function private.automation_effective(uuid, uuid, text) from public, anon, authenticated, service_role;

-- The next local p_weekday at p_time strictly after p_after, plus p_skip_weeks weeks, in p_zone. A time skipped by a
-- DST change runs just after the gap (Postgres reads it with the offset before the change).
create function private.checkin_next_run(p_zone text, p_weekday integer, p_time time, p_after timestamptz,
  p_skip_weeks integer default 0) returns timestamptz
language plpgsql stable set search_path = '' as $$
declare
  v_local timestamp := p_after at time zone p_zone;
  v_day date := v_local::date + ((p_weekday - extract(isodow from v_local)::integer + 7) % 7);
begin
  if ((v_day + p_time) at time zone p_zone) <= p_after then
    v_day := v_day + 7;
  end if;
  return ((v_day + 7 * greatest(p_skip_weeks, 0)) + p_time) at time zone p_zone;
end;
$$;
revoke execute on function private.checkin_next_run(text, integer, time, timestamptz, integer)
  from public, anon, authenticated, service_role;

-- Why an automation push may not go now (null = it may): quiet hours 21:00-08:00 local, or the caps (1 per local day,
-- 3 per 7 days, counted over every automation push to the client).
create function private.automation_push_block(p_client uuid, p_zone text, p_now timestamptz) returns text
language sql stable set search_path = '' as $$
  select case
    when (p_now at time zone p_zone)::time < time '08:00' or (p_now at time zone p_zone)::time >= time '21:00'
      then 'quiet_hours'
    when exists (select 1 from public.automation_runs r
                 where r.client_id = p_client and r.pushed
                   and (r.created_at at time zone p_zone)::date = (p_now at time zone p_zone)::date)
      then 'cap'
    when (select count(*) from public.automation_runs r
          where r.client_id = p_client and r.pushed and r.created_at > p_now - interval '7 days') >= 3
      then 'cap'
  end;
$$;
revoke execute on function private.automation_push_block(uuid, text, timestamptz) from public, anon, authenticated, service_role;

-- 5. Coach writes ---------------------------------------------------------------------------------------------------

-- Turn an automation on or off and set its numbers and wording, for one client (p_client_id) or all of them (null).
-- p_enabled null with a client = remove that client's own row (back to the "all clients" setting).
-- Refuses: 42501 not this coach's current client / two-step / unknown caller; PT429 client paused;
-- 22023 bad input (hints as in automation_check_params / automation_check_wording).
create function public.save_automation_setting(p_workspace_id uuid, p_client_id uuid, p_key text, p_enabled boolean,
  p_params jsonb default '{}', p_wording jsonb default '{}') returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_wording jsonb;
begin
  if v_uid is null or p_workspace_id is null
     or not public.is_coach_of(p_workspace_id)
     or p_workspace_id = any ((select public.coach_locked_workspaces())::uuid[])
     or (p_client_id is not null and not public.is_client_in(p_workspace_id, p_client_id)) then
    raise exception 'You cannot change automations here.' using errcode = '42501';
  end if;
  if p_client_id is not null and private.is_paused(p_workspace_id, p_client_id) then
    raise exception 'client_paused' using errcode = 'PT429', hint = 'client_paused',
      detail = 'This client is paused. Unpause them (or upgrade) to change their automations.';
  end if;
  perform private.automation_check_params(p_key, p_params);
  v_wording := private.automation_check_wording(p_wording);

  if p_enabled is null then
    if p_client_id is null then
      raise exception 'Choose on or off.' using errcode = '22023', hint = 'bad_params';
    end if;
    delete from public.automation_settings
    where workspace_id = p_workspace_id and client_id = p_client_id and key = p_key;
    return;
  end if;

  insert into public.automation_settings (workspace_id, client_id, key, enabled, params, wording, updated_by)
  values (p_workspace_id, p_client_id, p_key, p_enabled, p_params, v_wording, v_uid)
  on conflict on constraint automation_settings_one do update
    set enabled = excluded.enabled, params = excluded.params, wording = excluded.wording,
        updated_by = excluded.updated_by, updated_at = now();
end;
$$;
revoke execute on function public.save_automation_setting(uuid, uuid, text, boolean, jsonb, jsonb) from public, anon;
grant execute on function public.save_automation_setting(uuid, uuid, text, boolean, jsonb, jsonb) to authenticated;

-- Set the client's weekly check-in; returns when it next runs (null when off).
-- Refuses: 42501 as above; PT429 paused; 22023 bad_weekday / bad_time / bad_every / bad_template; 55000 no_zone.
create function public.save_checkin_schedule(p_workspace_id uuid, p_client_id uuid, p_template_id uuid,
  p_weekday integer, p_local_time time, p_every_weeks integer, p_enabled boolean) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_zone text;
  v_next timestamptz;
begin
  if v_uid is null or p_workspace_id is null or p_client_id is null
     or not public.is_coach_of(p_workspace_id)
     or p_workspace_id = any ((select public.coach_locked_workspaces())::uuid[])
     or not public.is_client_in(p_workspace_id, p_client_id) then
    raise exception 'You cannot set check-ins for this client.' using errcode = '42501';
  end if;
  if private.is_paused(p_workspace_id, p_client_id) then
    raise exception 'client_paused' using errcode = 'PT429', hint = 'client_paused',
      detail = 'This client is paused. Unpause them (or upgrade) to change their check-ins.';
  end if;
  if p_weekday is null or p_weekday not between 1 and 7 then
    raise exception 'Choose a day.' using errcode = '22023', hint = 'bad_weekday';
  end if;
  if p_local_time is null or p_local_time not between time '08:00' and time '20:45'
     or extract(second from p_local_time) <> 0 or extract(minute from p_local_time)::integer % 15 <> 0 then
    raise exception 'Choose a time between 8:00 and 20:45, on the quarter hour.' using errcode = '22023', hint = 'bad_time';
  end if;
  if p_every_weeks is null or p_every_weeks not between 1 and 4 then
    raise exception 'Choose every 1 to 4 weeks.' using errcode = '22023', hint = 'bad_every';
  end if;
  if p_template_id is null or not exists (select 1 from public.form_templates t
                                          where t.id = p_template_id and t.workspace_id = p_workspace_id) then
    raise exception 'That form is not in your library.' using errcode = '22023', hint = 'bad_template';
  end if;
  v_zone := public.client_zone(p_client_id, p_workspace_id);
  if coalesce(p_enabled, false) then
    if v_zone is null then
      raise exception 'Set a time zone first.' using errcode = '55000', hint = 'no_zone';
    end if;
    v_next := private.checkin_next_run(v_zone, p_weekday, p_local_time, now());
  end if;

  insert into public.checkin_schedules (workspace_id, client_id, template_id, weekday, local_time, every_weeks, enabled,
    next_run_at, updated_by)
  values (p_workspace_id, p_client_id, p_template_id, p_weekday, p_local_time, p_every_weeks, coalesce(p_enabled, false),
    v_next, v_uid)
  on conflict on constraint checkin_schedules_one do update
    set template_id = excluded.template_id, weekday = excluded.weekday, local_time = excluded.local_time,
        every_weeks = excluded.every_weeks, enabled = excluded.enabled, next_run_at = excluded.next_run_at,
        updated_by = excluded.updated_by, updated_at = now();
  return v_next;
end;
$$;
revoke execute on function public.save_checkin_schedule(uuid, uuid, uuid, integer, time, integer, boolean) from public, anon;
grant execute on function public.save_checkin_schedule(uuid, uuid, uuid, integer, time, integer, boolean) to authenticated;

-- 6. Client read: the nudges they received (Today cards) -----------------------------------------------------------

create function public.my_automation_nudges() returns table (id uuid, key text, title text, body text, workout_id uuid,
  created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.id, r.key, r.title, r.body, r.workout_id, r.created_at
  from public.automation_runs r
  where r.client_id = (select auth.uid())
    and r.key in ('missed_session', 'quiet_week', 'rescan')
    and r.status in ('done', 'delivered')
    and r.created_at > now() - interval '2 days'
    and public.is_client_in(r.workspace_id, r.client_id)
  order by r.created_at desc
  limit 10;
$$;
revoke execute on function public.my_automation_nudges() from public, anon;
grant execute on function public.my_automation_nudges() to authenticated;

-- 7. Auto-cancel: a submitted or deleted check-in takes back its waiting pushes ----------------------------------

create function private.automation_form_closed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  with gone as (
    delete from public.push_outbox o
    where o.user_id = old.client_id and o.sent_at is null and o.type in ('checkin_sent', 'checkin_reminder')
      and o.group_key in ('checkin_sent:' || old.id, 'checkin_reminder:' || old.id)
    returning o.id
  )
  update public.automation_runs r set status = 'cancelled', reason = 'submitted', updated_at = now()
  -- By push id: on a delete the form_id foreign key is already null when this runs.
  -- A submitted form cancels only its reminder (the check-in itself did its job); a deleted one cancels both.
  where (r.key = 'checkin_reminder' or tg_op = 'DELETE') and r.push_id in (select g.id from gone g);
  return null;
end;
$$;
revoke execute on function private.automation_form_closed() from public, anon, authenticated, service_role;
create trigger client_forms_automation_submitted after update of status on public.client_forms
  for each row when (new.status = 'submitted' and old.status is distinct from 'submitted' and old.client_id is not null)
  execute function private.automation_form_closed();
create trigger client_forms_automation_deleted after delete on public.client_forms
  for each row when (old.client_id is not null) execute function private.automation_form_closed();

-- 8. The tick -------------------------------------------------------------------------------------------------------

-- Records one run (dedupe: a second call with the same key does nothing) and, when p_push and allowed, queues the
-- push. Returns the run id, or null when it already ran.
create function private.automation_record(p_ws uuid, p_client uuid, p_key text, p_dedupe text, p_zone text,
  p_now timestamptz, p_push boolean, p_push_type text, p_text jsonb, p_data jsonb, p_form uuid default null,
  p_workout uuid default null, p_skip text default null) returns uuid
language plpgsql set search_path = '' as $$
declare
  v_run uuid;
  v_block text;
  v_push uuid;
begin
  insert into public.automation_runs (workspace_id, client_id, key, dedupe_key, status, reason, form_id, workout_id,
    title, body, created_at, updated_at)
  values (p_ws, p_client, p_key, p_dedupe, case when p_skip is null then 'triggered' else 'skipped' end, p_skip,
    p_form, p_workout, left(p_text ->> 'title', 60), left(p_text ->> 'body', 400), p_now, p_now)
  on conflict on constraint automation_runs_dedupe do nothing
  returning id into v_run;
  if v_run is null or p_skip is not null then
    return v_run;
  end if;
  if p_push then
    v_block := private.automation_push_block(p_client, p_zone, p_now);
    if v_block is null then
      insert into public.push_outbox (user_id, workspace_id, type, group_key, data, not_before)
      values (p_client, p_ws, p_push_type, p_push_type || ':' || coalesce(p_form::text, v_run::text), p_data, p_now)
      returning id into v_push;
    end if;
  end if;
  update public.automation_runs
  set status = case when v_push is null then 'done' else 'delivered' end, reason = v_block,
      pushed = v_push is not null, push_id = v_push
  where id = v_run;
  return v_run;
end;
$$;
revoke execute on function private.automation_record(uuid, uuid, text, text, text, timestamptz, boolean, text, jsonb,
  jsonb, uuid, uuid, text) from public, anon, authenticated, service_role;

-- One client's step failed: a 'skipped / error' run (at most one per client, rule and day; never the real dedupe key,
-- so a reminder or nudge is tried again on the next tick, while a check-in waits for its next scheduled run, as its
-- next_run_at was already moved) and a warning with the SQL state only (no client data in the log).
create function private.automation_error(p_ws uuid, p_client uuid, p_key text, p_now timestamptz, p_state text)
returns void language plpgsql set search_path = '' as $$
begin
  raise warning 'automation_tick: % failed for one client (SQLSTATE %)', p_key, p_state;
  begin
    insert into public.automation_runs (workspace_id, client_id, key, dedupe_key, status, reason, created_at, updated_at)
    values (p_ws, p_client, p_key, 'error:' || p_key || ':' || p_ws || ':' || p_client || ':' || (p_now at time zone 'UTC')::date,
      'skipped', 'error', p_now, p_now)
    on conflict on constraint automation_runs_dedupe do nothing;
  exception when others then
    null; -- the history row is best effort; the tick goes on
  end;
end;
$$;
revoke execute on function private.automation_error(uuid, uuid, text, timestamptz, text)
  from public, anon, authenticated, service_role;

-- Runs from pg_cron as the migration owner; no one signed in may call it. p_now is only for tests.
-- Each client's step runs in its own sub-transaction: one failing row is recorded and skipped, never the whole tick.
create function private.automation_tick(p_now timestamptz default now()) returns jsonb
language plpgsql set search_path = '' as $$
declare
  s record;
  r record;
  c record;
  v_zone text;
  v_next timestamptz;
  v_skip text;
  v_form uuid;
  v_actor uuid;
  v_eff record;
  v_text jsonb;
  v_local timestamp;
  v_dedupe text;
  v_workout uuid;
  v_name text;
  v_last timestamptz;
  v_scan date;
  v_checkins integer := 0;
  v_reminders integer := 0;
  v_nudges integer := 0;
  v_errors integer := 0;
begin
  -- One tick at a time (pg_cron does not overlap a job, but a manual run could).
  if not pg_try_advisory_xact_lock(hashtextextended('automation_tick', 0)) then
    return jsonb_build_object('skipped', true);
  end if;

  -- A1-1 check-ins due. The next run is set first, from now, so a long outage never sends a backlog.
  for s in
    select * from public.checkin_schedules cs where cs.enabled and cs.next_run_at <= p_now
    order by cs.next_run_at for update skip locked
  loop
    v_zone := public.client_zone(s.client_id, s.workspace_id);
    v_next := case when v_zone is not null
      then private.checkin_next_run(v_zone, s.weekday, s.local_time, p_now, s.every_weeks - 1) end;
    update public.checkin_schedules set next_run_at = coalesce(v_next, next_run_at + interval '7 days'), last_run_at = p_now
    where id = s.id;
    begin
    v_dedupe := 'checkin:' || s.id || ':' || (s.next_run_at at time zone coalesce(v_zone, 'UTC'))::date;
    v_skip := case
      when not exists (select 1 from public.workspace_members m
                       where m.workspace_id = s.workspace_id and m.user_id = s.client_id and m.role = 'client')
        then 'not_client'
      when private.is_paused(s.workspace_id, s.client_id) then 'paused'
      when v_zone is null then 'no_zone'
      when s.template_id is null or not exists (select 1 from public.form_templates t
                                                where t.id = s.template_id and t.workspace_id = s.workspace_id)
        then 'no_template'
    end;
    if v_skip is not null then
      perform private.automation_record(s.workspace_id, s.client_id, 'checkin', v_dedupe, v_zone, p_now, false, null,
        null, null, p_skip => v_skip);
      if v_skip = 'not_client' then
        -- A former client: switch the schedule off so it neither logs every week nor resumes silently on re-adding.
        update public.checkin_schedules set enabled = false, next_run_at = null where id = s.id;
      end if;
      continue;
    end if;
    if exists (select 1 from public.automation_runs x where x.dedupe_key = v_dedupe) then
      continue;
    end if;
    -- The coach who set it, else the workspace owner (the form's "from").
    v_actor := coalesce(
      (select m.user_id from public.workspace_members m where m.workspace_id = s.workspace_id
         and m.user_id = s.updated_by and m.role in ('owner', 'staff')),
      (select m.user_id from public.workspace_members m where m.workspace_id = s.workspace_id and m.role = 'owner' limit 1));
    insert into public.client_forms (workspace_id, client_id, filled_by, template_id, created_by)
    values (s.workspace_id, s.client_id, 'client', s.template_id, v_actor)
    returning id into v_form;
    perform private.automation_record(s.workspace_id, s.client_id, 'checkin', v_dedupe, v_zone, p_now, true,
      'checkin_sent', private.automation_text('checkin'),
      jsonb_build_object('actorName', coalesce(private.push_first_name(v_actor), ''), 'formId', v_form), v_form);
    v_checkins := v_checkins + 1;
    exception when others then
      v_errors := v_errors + 1;
      perform private.automation_error(s.workspace_id, s.client_id, 'checkin', p_now, sqlstate);
    end;
  end loop;

  -- A1-2 reminders: a check-in sent by the tick, still not submitted after the delay. Quiet hours wait (no row yet).
  for r in
    select run.workspace_id, run.client_id, run.form_id, run.created_at, f.status as form_status, f.created_by
    from public.automation_runs run
    join public.client_forms f on f.id = run.form_id
    where run.key = 'checkin' and run.status in ('done', 'delivered') and run.created_at > p_now - interval '4 days'
      and not exists (select 1 from public.automation_runs x where x.dedupe_key = 'checkin_reminder:' || run.form_id)
  loop
    begin
    select * into v_eff from private.automation_effective(r.workspace_id, r.client_id, 'checkin_reminder');
    if not v_eff.enabled or r.created_at + make_interval(hours => (v_eff.params ->> 'delay_hours')::integer) > p_now then
      continue;
    end if;
    v_dedupe := 'checkin_reminder:' || r.form_id;
    v_zone := public.client_zone(r.client_id, r.workspace_id);
    v_skip := case
      when r.form_status = 'submitted' then 'submitted'
      when not exists (select 1 from public.workspace_members m
                       where m.workspace_id = r.workspace_id and m.user_id = r.client_id and m.role = 'client')
        then 'not_client'
      when private.is_paused(r.workspace_id, r.client_id) then 'paused'
      when v_zone is null then 'no_zone'
    end;
    if v_skip = 'submitted' then
      insert into public.automation_runs (workspace_id, client_id, key, dedupe_key, status, reason, form_id, created_at,
        updated_at)
      values (r.workspace_id, r.client_id, 'checkin_reminder', v_dedupe, 'cancelled', 'submitted', r.form_id, p_now, p_now)
      on conflict on constraint automation_runs_dedupe do nothing;
      continue;
    elsif v_skip is not null then
      perform private.automation_record(r.workspace_id, r.client_id, 'checkin_reminder', v_dedupe, v_zone, p_now, false,
        null, null, null, r.form_id, p_skip => v_skip);
      continue;
    end if;
    if private.automation_push_block(r.client_id, v_zone, p_now) = 'quiet_hours' then
      continue;
    end if;
    v_text := private.automation_text('checkin_reminder') || v_eff.wording;
    perform private.automation_record(r.workspace_id, r.client_id, 'checkin_reminder', v_dedupe, v_zone, p_now, true,
      'checkin_reminder', v_text,
      jsonb_build_object('actorName', coalesce(private.push_first_name(r.created_by), ''), 'formId', r.form_id,
        'title', v_text ->> 'title', 'body', v_text ->> 'body'), r.form_id);
    v_reminders := v_reminders + 1;
    exception when others then
      v_errors := v_errors + 1;
      perform private.automation_error(r.workspace_id, r.client_id, 'checkin_reminder', p_now, sqlstate);
    end;
  end loop;

  -- A1-3..5 nudges, 9:00-10:00 client time, for current clients with the automation on (client row, else all-clients row).
  for c in
    select m.workspace_id, m.user_id as client_id, m.created_at as joined_at, k.key
    from public.workspace_members m
    cross join unnest(array['missed_session', 'quiet_week', 'rescan']) k(key)
    where m.role = 'client'
      and exists (select 1 from public.automation_settings a
                  where a.workspace_id = m.workspace_id and a.key = k.key and a.enabled
                    and (a.client_id = m.user_id or a.client_id is null))
    order by m.workspace_id, m.user_id, array_position(array['missed_session', 'quiet_week', 'rescan'], k.key)
  loop
    begin
    select * into v_eff from private.automation_effective(c.workspace_id, c.client_id, c.key);
    if not v_eff.enabled then
      continue;
    end if;
    v_zone := public.client_zone(c.client_id, c.workspace_id);
    if v_zone is null then
      continue;
    end if;
    v_local := p_now at time zone v_zone;
    if v_local::time < time '09:00' or v_local::time >= time '10:00' then
      continue;
    end if;
    v_dedupe := null;
    v_workout := null;
    v_text := private.automation_text(c.key) || v_eff.wording;

    if c.key = 'missed_session' then
      -- A workout planned for yesterday with no completed log (a moved one is no longer on yesterday).
      select w.id, w.name into v_workout, v_name
      from public.workouts w
      where w.workspace_id = c.workspace_id and w.client_id = c.client_id and w.scheduled_on = v_local::date - 1
        and not exists (select 1 from public.workout_logs l where l.workout_id = w.id and l.status = 'completed')
      order by w.created_at, w.id limit 1;
      if v_workout is not null then
        v_dedupe := 'missed_session:' || c.workspace_id || ':' || c.client_id || ':' || (v_local::date - 1);
        -- Cut to the saved-text limit once the name is in (a text may hold {workout} more than once).
        v_text := jsonb_set(v_text, '{body}', to_jsonb(left(replace(v_text ->> 'body', '{workout}', v_name), 280)));
      end if;
    elsif c.key = 'quiet_week' then
      v_last := greatest(
        (select max(l.finished_at) from public.workout_logs l
         where l.workspace_id = c.workspace_id and l.client_id = c.client_id and l.status = 'completed'),
        (select max(ml.eaten_at) from public.meals ml where ml.workspace_id = c.workspace_id and ml.client_id = c.client_id),
        c.joined_at);
      if v_last <= p_now - make_interval(days => (v_eff.params ->> 'days')::integer) then
        v_dedupe := 'quiet_week:' || c.workspace_id || ':' || c.client_id || ':' || (v_last at time zone v_zone)::date;
      end if;
    elsif c.key = 'rescan' then
      select max(b.measured_on) into v_scan from public.body_measurements b
      where b.workspace_id = c.workspace_id and b.client_id = c.client_id;
      if v_scan is not null and v_local::date - v_scan >= 7 * (v_eff.params ->> 'weeks')::integer then
        v_dedupe := 'rescan:' || c.workspace_id || ':' || c.client_id || ':' || v_scan;
      end if;
    end if;
    if v_dedupe is null then
      continue;
    end if;

    v_skip := case when private.is_paused(c.workspace_id, c.client_id) then 'paused' end;
    if v_skip is not null then
      perform private.automation_record(c.workspace_id, c.client_id, c.key, v_dedupe, v_zone, p_now, false, null, null,
        null, null, v_workout, v_skip);
      continue;
    end if;
    if private.automation_record(c.workspace_id, c.client_id, c.key, v_dedupe, v_zone, p_now,
         coalesce((v_eff.params ->> 'push')::boolean, false), 'nudge', v_text,
         jsonb_build_object('key', c.key, 'title', v_text ->> 'title', 'body', v_text ->> 'body', 'workoutId', v_workout),
         null, v_workout) is not null then
      v_nudges := v_nudges + 1;
    end if;
    exception when others then
      v_errors := v_errors + 1;
      perform private.automation_error(c.workspace_id, c.client_id, c.key, p_now, sqlstate);
    end;
  end loop;

  return jsonb_build_object('checkins', v_checkins, 'reminders', v_reminders, 'nudges', v_nudges, 'errors', v_errors);
end;
$$;
revoke execute on function private.automation_tick(timestamptz) from public, anon, authenticated, service_role;

select cron.unschedule(jobid) from cron.job where jobname = 'automation-tick';
select cron.schedule('automation-tick', '*/15 * * * *', 'select private.automation_tick()');

-- 9. Retention: runs after 90 days, in a job of its own so a failure here never rolls back the privacy deletes.
-- pg_cron's own log is already pruned by the daily health check (20261204400000), which keeps each job's newest success.

create function private.automation_retention() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_runs integer;
begin
  delete from public.automation_runs r where r.created_at < now() - interval '90 days';
  get diagnostics v_runs = row_count;
  return v_runs;
end;
$$;
revoke execute on function private.automation_retention() from public, anon, authenticated, service_role;

select cron.unschedule(jobid) from cron.job where jobname = 'automation-retention';
select cron.schedule('automation-retention', '25 3 * * *', 'select private.automation_retention()');
