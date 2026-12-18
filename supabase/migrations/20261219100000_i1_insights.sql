-- Ecosystem I1 (plan ~/sovafit-ops/plans/ecosystem/a1-i1-plan.md, PR 5; owner decisions 15 Dec 2026). Additive only.
--
--   client_insights        coach-only conclusions of the nightly rules (I1-1..I1-8 + the Training / rest suggestion):
--                          status, data sufficiency, evidence, period, and dedupe (one open row per client, rule and
--                          period key; a worse value updates it; a closed one can come back only after 14 days).
--   client_weekly_drafts   I1-10: the weekly check-in draft, made Sunday 18:00 coach time. NEVER sent by the system:
--                          only act_on_weekly_draft(..., 'send') by a coach of the client sends it (owner Q5).
--   coach_notifications    two bell kinds: 'insight' (insight_id) and 'weekly_draft' (draft_id). No coach push and no
--                          email (owner Q6): the web bell and the Insights page only.
--   automation_settings    the I1 rules become ready-made automations (all OFF until a coach switches them on). The
--                          nightly job only looks at workspaces and clients with a rule switched on.
--   insights-run           Edge Function, called by pg_cron through public.insights_dispatch (pg_net + Vault secrets
--                          insights_run_url / insights_run_secret, as push_dispatch does). It reads with
--                          insights_clients / insights_inputs, runs the shared rule functions (packages/shared/src/
--                          insights: one source of truth for volume, day targets and wording) and writes only through
--                          upsert_client_insights / save_weekly_drafts.
--
-- Access
--   coach of the workspace   reads insights and drafts (two-step lock applies); changes them only through
--                            act_on_insight / act_on_weekly_draft (current client, not paused).
--   client                   never reads insights or drafts (coach notes about them); receives only a draft the coach
--                            sent, as an ordinary chat message.
--   service_role             (the Edge Function) the read and write functions above; no direct table writes.
--   anon / everyone else     nothing.
--
-- Deploy: this migration, then the insights-run function and its secrets (INSIGHTS_RUN_SECRET + the two Vault
-- secrets), then the coach web (PR 6). Until a coach switches a rule on, the jobs make no calls at all.

set local lock_timeout = '5s';

-- 1. The I1 rules as automations (default OFF) -----------------------------------------------------------------------

-- Extended from whatever the check is now (never a fixed key list: E3 and E6 add keys of their own).
do $$
declare
  v_def text;
  v_keys text;
begin
  select substring(pg_get_constraintdef(oid) from '^CHECK (.*)$') into v_def from pg_constraint
  where conrelid = 'public.automation_settings'::regclass and conname = 'automation_settings_key_check';
  if v_def is null then
    raise exception 'automation_settings_key_check not found';
  end if;
  select string_agg(quote_literal(k), ', ') into v_keys from unnest(array['weekday_misses', 'harder_same_load',
    'lower_output_intake', 'protein_under', 'logging_dropped', 'weight_vs_plan', 'sleep_shift', 'new_scan',
    'training_rest_suggestion', 'checkin_draft', 'training_day']) k;
  execute 'alter table public.automation_settings drop constraint automation_settings_key_check';
  execute format('alter table public.automation_settings add constraint automation_settings_key_check '
    || 'check (%s or key in (%s))', v_def, v_keys);
end;
$$;

-- Superset of 20261214700000 and of the E3 and E6 keys (extra_workout_day, high_day_moved, high_day_missed; a key whose
-- check is not installed yet is simply unreachable): the A1 keys are unchanged. I1 numbers mirror the shared rule options (rules.ts).
create or replace function private.automation_defaults(p_key text) returns jsonb
language sql immutable set search_path = '' as $$
  select case p_key
    when 'checkin_reminder' then '{"delay_hours": 24}'::jsonb
    when 'missed_session' then '{"push": false}'::jsonb
    when 'quiet_week' then '{"days": 5, "push": false}'::jsonb
    when 'rescan' then '{"weeks": 4, "push": false}'::jsonb
    when 'weekday_misses' then '{"misses": 4, "window": 5}'::jsonb
    when 'harder_same_load' then '{"steps": 2, "sessions": 2}'::jsonb
    when 'lower_output_intake' then '{"output_pct": 80, "intake_pct": 85, "logged_days": 4}'::jsonb
    when 'protein_under' then '{"pct": 80, "days": 4, "client_card": false}'::jsonb
    when 'logging_dropped' then '{}'::jsonb
    when 'weight_vs_plan' then '{"share_pct": 25}'::jsonb
    when 'sleep_shift' then '{"hours": 1}'::jsonb
    when 'new_scan' then '{}'::jsonb
    when 'training_rest_suggestion' then '{"per_week": 3}'::jsonb
    when 'checkin_draft' then '{}'::jsonb
    when 'training_day' then '{}'::jsonb
    when 'extra_workout_day' then '{"push": false}'::jsonb
    when 'high_day_moved' then '{"push": false}'::jsonb
    when 'high_day_missed' then '{"push": false}'::jsonb
  end;
$$;
revoke execute on function private.automation_defaults(text) from public, anon, authenticated, service_role;

create or replace function private.automation_check_params(p_key text, p_params jsonb) returns void
language plpgsql immutable set search_path = '' as $$
declare
  v_specs constant jsonb := '{
    "checkin_reminder": {"delay_hours": [12, 72]},
    "missed_session": {"push": "bool"},
    "quiet_week": {"days": [3, 14], "push": "bool"},
    "rescan": {"weeks": [2, 12], "push": "bool"},
    "weekday_misses": {"misses": [3, 5], "window": [4, 6]},
    "harder_same_load": {"steps": [1, 3], "sessions": [2, 3]},
    "lower_output_intake": {"output_pct": [50, 95], "intake_pct": [50, 95], "logged_days": [3, 7]},
    "protein_under": {"pct": [50, 95], "days": [3, 7], "client_card": "bool"},
    "logging_dropped": {},
    "weight_vs_plan": {"share_pct": [10, 50]},
    "sleep_shift": {"hours": [1, 3]},
    "new_scan": {},
    "training_rest_suggestion": {"per_week": [2, 5]},
    "checkin_draft": {},
    "training_day": {},
    "extra_workout_day": {"push": "bool"},
    "high_day_moved": {"push": "bool"},
    "high_day_missed": {"push": "bool"}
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
  -- "4 of the last 5": the misses can never be more than the window.
  if p_key = 'weekday_misses'
     and ((private.automation_defaults(p_key) || p_params) ->> 'misses')::integer
         > ((private.automation_defaults(p_key) || p_params) ->> 'window')::integer then
    raise exception 'Misses cannot be more than the sessions looked at.' using errcode = '22023', hint = 'out_of_range';
  end if;
end;
$$;
revoke execute on function private.automation_check_params(text, jsonb) from public, anon, authenticated, service_role;

-- The I1 keys, and which run nightly (the rest: the weekly draft).
create function private.insight_rule_keys() returns text[]
language sql immutable set search_path = '' as $$
  select array['weekday_misses', 'harder_same_load', 'lower_output_intake', 'protein_under', 'logging_dropped',
    'weight_vs_plan', 'sleep_shift', 'new_scan', 'training_rest_suggestion'];
$$;
revoke execute on function private.insight_rule_keys() from public, anon, authenticated, service_role;

create function private.insight_category(p_rule text) returns text
language sql immutable set search_path = '' as $$
  select case p_rule
    when 'weekday_misses' then 'attendance'
    when 'harder_same_load' then 'effort'
    when 'lower_output_intake' then 'combined'
    when 'protein_under' then 'nutrition'
    when 'logging_dropped' then 'logging'
    when 'weight_vs_plan' then 'progress'
    when 'sleep_shift' then 'recovery'
    when 'new_scan' then 'body'
    when 'training_rest_suggestion' then 'effort'
  end;
$$;
revoke execute on function private.insight_category(text) from public, anon, authenticated, service_role;

-- 2. Tables ---------------------------------------------------------------------------------------------------------

create table public.client_insights (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces on delete cascade,
  client_id uuid not null references auth.users on delete cascade,
  rule_key text not null constraint client_insights_rule_check check (rule_key in ('weekday_misses',
    'harder_same_load', 'lower_output_intake', 'protein_under', 'logging_dropped', 'weight_vs_plan', 'sleep_shift',
    'new_scan', 'training_rest_suggestion')),
  category text not null check (category in ('attendance', 'effort', 'combined', 'nutrition', 'logging', 'progress',
    'recovery', 'body')),
  status text not null default 'new' check (status in ('new', 'needs_review', 'reviewed', 'monitoring', 'resolved',
    'dismissed')),
  sufficiency text not null check (sufficiency in ('enough', 'limited', 'not_enough')),
  -- Dedupe: one open row per (workspace, client, rule, period_key). The key is the rule's "same thing" (a weekday,
  -- a planned workout, an ISO week, a scan date, or 'current' for rolling windows).
  period_key text not null check (char_length(period_key) between 1 and 64),
  period_start date not null,
  period_end date not null,
  -- Larger = worse; a later run updates the open row only when it is worse (or the data became sufficient).
  severity numeric not null default 0 check (severity between 0 and 1000000),
  title text not null check (char_length(title) between 1 and 80),
  summary text not null check (char_length(summary) between 1 and 600),
  evidence jsonb not null default '{}' check (jsonb_typeof(evidence) = 'object' and pg_column_size(evidence) <= 4096),
  coach_note text check (char_length(coach_note) <= 500),
  dismiss_reason text check (char_length(dismiss_reason) <= 200),
  -- [{ "action", "by", "at" }], newest last, at most 20 (older ones drop off).
  actions jsonb not null default '[]' check (jsonb_typeof(actions) = 'array' and jsonb_array_length(actions) <= 20),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  times_updated integer not null default 0,
  resolved_at timestamptz,
  updated_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint client_insights_period check (period_end >= period_start),
  constraint client_insights_category check (category = private.insight_category(rule_key)),
  constraint client_insights_closed check ((status in ('resolved', 'dismissed')) = (resolved_at is not null))
);
create unique index client_insights_open_one on public.client_insights (workspace_id, client_id, rule_key, period_key)
  where status not in ('resolved', 'dismissed');
create index client_insights_workspace_idx on public.client_insights (workspace_id, last_seen_at desc);
create index client_insights_client_idx on public.client_insights (client_id, last_seen_at desc);
create index client_insights_updated_by_idx on public.client_insights (updated_by);
create index client_insights_resolved_idx on public.client_insights (resolved_at) where resolved_at is not null;

create table public.client_weekly_drafts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces on delete cascade,
  client_id uuid not null references auth.users on delete cascade,
  week_start date not null check (extract(isodow from week_start) = 1),
  summary jsonb not null default '{}' check (jsonb_typeof(summary) = 'object' and pg_column_size(summary) <= 8192),
  message text not null check (char_length(message) between 1 and 2000),
  status text not null default 'draft' check (status in ('draft', 'sent', 'discarded')),
  message_id uuid references public.messages on delete set null,
  sent_at timestamptz,
  sent_by uuid references auth.users on delete set null,
  edited_at timestamptz,
  edited_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint client_weekly_drafts_one unique (workspace_id, client_id, week_start),
  -- Sent only by a coach pressing Send: act_on_weekly_draft sets all of these together.
  constraint client_weekly_drafts_sent check ((status = 'sent') = (sent_at is not null))
);
create index client_weekly_drafts_client_idx on public.client_weekly_drafts (client_id, week_start desc);
create index client_weekly_drafts_message_idx on public.client_weekly_drafts (message_id);
create index client_weekly_drafts_sent_by_idx on public.client_weekly_drafts (sent_by);
create index client_weekly_drafts_edited_by_idx on public.client_weekly_drafts (edited_by);

revoke all on table public.client_insights, public.client_weekly_drafts from public, anon, authenticated, service_role;
grant select on public.client_insights, public.client_weekly_drafts to authenticated, service_role;

alter table public.client_insights enable row level security;
alter table public.client_weekly_drafts enable row level security;

-- Coach of the workspace only; the client reads none of it.
create policy client_insights_select on public.client_insights for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[]));
create policy client_weekly_drafts_select on public.client_weekly_drafts for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[]));
create policy coach_two_step on public.client_insights as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));
create policy coach_two_step on public.client_weekly_drafts as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));

-- 3. The coach's bell -----------------------------------------------------------------------------------------------

alter table public.coach_notifications
  add column insight_id uuid references public.client_insights on delete cascade,
  add column draft_id uuid references public.client_weekly_drafts on delete cascade;
-- Extend the two checks from whatever they are now (never a fixed kind list: other features add bell kinds, and a
-- fixed list would drop theirs). Old kinds keep their rule and must not carry an insight or a draft.
do $$
declare
  v_kind text;
  v_src text;
begin
  select substring(pg_get_constraintdef(oid) from '^CHECK (.*)$') into v_kind from pg_constraint
  where conrelid = 'public.coach_notifications'::regclass and conname = 'coach_notifications_kind_check';
  select substring(pg_get_constraintdef(oid) from '^CHECK (.*)$') into v_src from pg_constraint
  where conrelid = 'public.coach_notifications'::regclass and conname = 'coach_notifications_one_source';
  if v_kind is null or v_src is null then
    raise exception 'coach_notifications checks not found';
  end if;
  execute 'alter table public.coach_notifications drop constraint coach_notifications_kind_check, '
    || 'drop constraint coach_notifications_one_source';
  execute format('alter table public.coach_notifications add constraint coach_notifications_kind_check '
    || 'check (%s or kind in (%L, %L))', v_kind, 'insight', 'weekly_draft');
  execute format('alter table public.coach_notifications add constraint coach_notifications_one_source check ('
    || '(%s and insight_id is null and draft_id is null) '
    || 'or (kind = %L and insight_id is not null and draft_id is null and log_id is null and metric_key is null '
    || 'and value is null and body_metric_id is null and measurement_id is null and goal_change_id is null '
    || 'and workout_id is null and plan_choice_id is null and swap_name is null and on_date is null) '
    || 'or (kind = %L and draft_id is not null and insight_id is null and log_id is null and metric_key is null '
    || 'and value is null and body_metric_id is null and measurement_id is null and goal_change_id is null '
    || 'and workout_id is null and plan_choice_id is null and swap_name is null and on_date is null))',
    v_src, 'insight', 'weekly_draft');
end;
$$;
create index coach_notifications_insight_idx on public.coach_notifications (insight_id) where insight_id is not null;
create index coach_notifications_draft_idx on public.coach_notifications (draft_id) where draft_id is not null;

-- One unread line per coach (owner or staff) of the workspace for this insight or draft; again: to the top.
create function private.notify_coaches_of_insight(p_ws uuid, p_client uuid, p_insight uuid, p_draft uuid)
returns void language plpgsql set search_path = '' as $$
declare
  v_coach uuid;
  v_kind text := case when p_insight is not null then 'insight' else 'weekly_draft' end;
begin
  for v_coach in
    select m.user_id from public.workspace_members m where m.workspace_id = p_ws and m.role in ('owner', 'staff')
  loop
    update public.coach_notifications n set created_at = now()
    where n.recipient_id = v_coach and n.kind = v_kind and n.read_at is null
      and n.insight_id is not distinct from p_insight and n.draft_id is not distinct from p_draft;
    if not found then
      insert into public.coach_notifications (workspace_id, recipient_id, client_id, kind, insight_id, draft_id)
      values (p_ws, v_coach, p_client, v_kind, p_insight, p_draft);
    end if;
  end loop;
end;
$$;
revoke execute on function private.notify_coaches_of_insight(uuid, uuid, uuid, uuid)
  from public, anon, authenticated, service_role;

-- 4. Reads for the Edge Function (service_role only) -----------------------------------------------------------------

-- The coach's zone: the owner's, else UTC.
create function private.workspace_zone(p_ws uuid) returns text
language plpgsql stable set search_path = '' as $$
declare
  v_zone text;
begin
  select p.time_zone into v_zone from public.workspace_members m join public.profiles p on p.id = m.user_id
  where m.workspace_id = p_ws and m.role = 'owner' and p.time_zone is not null limit 1;
  if v_zone is null then
    return 'UTC';
  end if;
  begin
    perform now() at time zone v_zone;
    return v_zone;
  exception when others then
    return 'UTC';
  end;
end;
$$;
revoke execute on function private.workspace_zone(uuid) from public, anon, authenticated, service_role;

-- The current, not paused clients with at least one rule of p_job switched on ('nightly' = the I1 rules, 'draft' =
-- the weekly draft), each with their zone, local today, first name and the effective numbers of each rule that is on.
create function public.insights_clients(p_workspace_id uuid, p_job text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_keys text[];
  c record;
  k text;
  v_eff record;
  v_rules jsonb;
  v_zone text;
  v_out jsonb := '[]'::jsonb;
begin
  if (select auth.uid()) is not null then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  v_keys := case p_job when 'nightly' then private.insight_rule_keys() when 'draft' then array['checkin_draft'] end;
  if v_keys is null then
    raise exception 'insights_clients: unknown job' using errcode = '22023';
  end if;
  for c in
    select m.user_id as client_id, m.created_at, p.first_name
    from public.workspace_members m left join public.profiles p on p.id = m.user_id
    where m.workspace_id = p_workspace_id and m.role = 'client'
      and not private.is_paused(p_workspace_id, m.user_id)
      and exists (select 1 from public.automation_settings a
                  where a.workspace_id = p_workspace_id and a.enabled and a.key = any (v_keys)
                    and (a.client_id = m.user_id or a.client_id is null))
    order by m.user_id
  loop
    v_rules := '{}'::jsonb;
    foreach k in array v_keys loop
      select * into v_eff from private.automation_effective(p_workspace_id, c.client_id, k);
      if v_eff.enabled then
        v_rules := v_rules || jsonb_build_object(k, v_eff.params);
      end if;
    end loop;
    if v_rules = '{}'::jsonb then
      continue;
    end if;
    v_zone := coalesce(public.client_zone(c.client_id, p_workspace_id), private.workspace_zone(p_workspace_id));
    v_out := v_out || jsonb_build_object('client_id', c.client_id, 'first_name', coalesce(c.first_name, ''),
      'zone', v_zone, 'today', (now() at time zone v_zone)::date, 'joined', (c.created_at at time zone v_zone)::date,
      'rules', v_rules);
  end loop;
  return jsonb_build_object('workspace_id', p_workspace_id, 'zone', private.workspace_zone(p_workspace_id),
    'coach_today', (now() at time zone private.workspace_zone(p_workspace_id))::date, 'clients', v_out);
end;
$$;
revoke execute on function public.insights_clients(uuid, text) from public, anon, authenticated;
grant execute on function public.insights_clients(uuid, text) to service_role;

-- The raw rows the rules need, for up to 25 clients, from p_from to p_to (local dates; at most 70 days). Volume, day
-- targets and every rule are computed in the Edge Function with the shared functions; this only reads.
create function public.insights_inputs(p_workspace_id uuid, p_client_ids uuid[], p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_client uuid;
  v_zone text;
  v_out jsonb := '[]'::jsonb;
begin
  if (select auth.uid()) is not null then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_client_ids is null or cardinality(p_client_ids) > 25 or p_from is null or p_to is null or p_to < p_from
     or p_to - p_from > 70 then
    raise exception 'insights_inputs: bad range' using errcode = '22023';
  end if;
  foreach v_client in array p_client_ids loop
    -- Current clients of this workspace only.
    if not exists (select 1 from public.workspace_members m
                   where m.workspace_id = p_workspace_id and m.user_id = v_client and m.role = 'client') then
      continue;
    end if;
    v_zone := coalesce(public.client_zone(v_client, p_workspace_id), private.workspace_zone(p_workspace_id));
    v_out := v_out || jsonb_build_object(
      'client_id', v_client,
      'scheduled', coalesce((
        select jsonb_agg(jsonb_build_object('d', w.scheduled_on, 'src', w.source_workout_id, 'name', w.name,
          'done', exists (select 1 from public.workout_logs l where l.workout_id = w.id and l.status = 'completed'))
          order by w.scheduled_on, w.id)
        from public.workouts w
        where w.workspace_id = p_workspace_id and w.client_id = v_client
          and w.scheduled_on between p_from and p_to), '[]'::jsonb),
      'logs', coalesce((
        select jsonb_agg(jsonb_build_object('id', l.id, 'd', (l.finished_at at time zone v_zone)::date, 'feel', l.feel,
          'src', w.source_workout_id, 'name', coalesce(w.name, l.name),
          'sets', coalesce((
            select jsonb_agg(jsonb_build_array(coalesce(e.name, ''), le.tracking_type, coalesce(le.weight_per_side, false),
              s.actual_weight_kg, s.actual_reps) order by le.position, s.position)
            from public.log_sets s
            join public.log_exercises le on le.id = s.log_exercise_id
            left join public.exercises e on e.id = le.exercise_id
            where s.log_id = l.id and s.completed_at is not null), '[]'::jsonb))
          order by l.finished_at, l.id)
        from public.workout_logs l left join public.workouts w on w.id = l.workout_id
        where l.workspace_id = p_workspace_id and l.client_id = v_client and l.status = 'completed'
          and l.finished_at is not null
          and (l.finished_at at time zone v_zone)::date between p_from and p_to), '[]'::jsonb),
      -- One row per logged day. A day whose meals carry no number keeps null (logged, no number), never 0.
      'meals', coalesce((
        select jsonb_agg(jsonb_build_object('d', x.d, 'kcal', x.kcal, 'p', x.p) order by x.d)
        from (select ml.eaten_on as d, sum(ml.calories) as kcal, sum(ml.protein_g) as p
              from public.meals ml
              where ml.workspace_id = p_workspace_id and ml.client_id = v_client
                and ml.eaten_on between p_from and p_to
              group by ml.eaten_on) x), '[]'::jsonb),
      'first_meal', (select min(ml.eaten_on) from public.meals ml
                     where ml.workspace_id = p_workspace_id and ml.client_id = v_client),
      'target', (select jsonb_build_object('calories', t.calories, 'protein', t.protein_g, 'carbs', t.carbs_g,
                   'fat', t.fat_g, 'min_calories', t.min_calories)
                 from public.nutrition_targets t where t.workspace_id = p_workspace_id and t.client_id = v_client),
      'week_plans', coalesce((
        select jsonb_agg(to_jsonb(wp) - 'id' - 'workspace_id' - 'client_id' - 'note' - 'created_by' - 'updated_by'
          order by wp.effective_from)
        from public.nutrition_week_plans wp where wp.workspace_id = p_workspace_id and wp.client_id = v_client),
        '[]'::jsonb),
      'goal', (select jsonb_build_object('direction', nc.direction, 'rate_lb_week', nc.rate_lb_week)
               from public.nutrition_calculations nc
               where nc.workspace_id = p_workspace_id and nc.client_id = v_client and nc.sent
               order by nc.created_at desc limit 1),
      'weights', coalesce((
        select jsonb_agg(jsonb_build_object('d', b.measured_on, 'kg', b.value) order by b.measured_on, b.measured_at)
        from public.body_metrics b
        where b.workspace_id = p_workspace_id and b.client_id = v_client and b.metric_key = 'weight_kg'
          and b.measured_on between p_from and p_to), '[]'::jsonb),
      'sleep', coalesce((
        select jsonb_agg(jsonb_build_object('d', b.measured_on, 'h', b.value) order by b.measured_on, b.measured_at)
        from public.body_metrics b
        where b.workspace_id = p_workspace_id and b.client_id = v_client and b.metric_key = 'sleep_hours'
          and b.measured_on between p_from and p_to), '[]'::jsonb),
      'last_scan', (select max(bm.measured_on) from public.body_measurements bm
                    where bm.workspace_id = p_workspace_id and bm.client_id = v_client),
      'prs', coalesce((
        select jsonb_agg((pr.achieved_at at time zone v_zone)::date order by pr.achieved_at)
        from public.personal_records pr
        where pr.workspace_id = p_workspace_id and pr.client_id = v_client
          and (pr.achieved_at at time zone v_zone)::date between p_from and p_to), '[]'::jsonb),
      'open_insights', (select count(*) from public.client_insights i
                        where i.workspace_id = p_workspace_id and i.client_id = v_client
                          and i.status not in ('resolved', 'dismissed'))
    );
  end loop;
  return v_out;
end;
$$;
revoke execute on function public.insights_inputs(uuid, uuid[], date, date) from public, anon, authenticated;
grant execute on function public.insights_inputs(uuid, uuid[], date, date) to service_role;

-- 5. System writes (service_role only) -------------------------------------------------------------------------------

-- Saves the rule results of one workspace. p_items: [{ client_id, rule_key, period_key, period_start, period_end,
-- sufficiency, severity, title, summary, evidence }]. Per item: skipped unless the client is a current, not paused
-- client and the rule is on for them; a new open row is inserted (bell line), a worse result updates the open row
-- (bell line again; a reviewed or monitored one goes back to needs_review), a same-or-better one only touches
-- last_seen_at, and a row closed in the last 14 days keeps it quiet. One bad item never stops the others.
create function public.upsert_client_insights(p_workspace_id uuid, p_items jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  it jsonb;
  v_client uuid;
  v_rule text;
  v_key text;
  v_sev numeric;
  v_suff text;
  v_row public.client_insights;
  v_id uuid;
  v_inserted integer := 0;
  v_updated integer := 0;
  v_unchanged integer := 0;
  v_skipped integer := 0;
  v_errors integer := 0;
begin
  if (select auth.uid()) is not null then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_workspace_id is null or p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 500 then
    raise exception 'upsert_client_insights: bad input' using errcode = '22023';
  end if;
  -- One writer per workspace at a time (a manual run next to the cron run).
  perform pg_advisory_xact_lock(hashtextextended('client_insights:' || p_workspace_id, 0));

  for it in select * from jsonb_array_elements(p_items) loop
    begin
      v_client := (it ->> 'client_id')::uuid;
      v_rule := it ->> 'rule_key';
      v_key := it ->> 'period_key';
      v_sev := coalesce((it ->> 'severity')::numeric, 0);
      v_suff := it ->> 'sufficiency';
      if v_client is null or not (v_rule = any (private.insight_rule_keys()))
         or not exists (select 1 from public.workspace_members m
                        where m.workspace_id = p_workspace_id and m.user_id = v_client and m.role = 'client')
         or private.is_paused(p_workspace_id, v_client)
         or not (select e.enabled from private.automation_effective(p_workspace_id, v_client, v_rule) e) then
        v_skipped := v_skipped + 1;
        continue;
      end if;

      select * into v_row from public.client_insights i
      where i.workspace_id = p_workspace_id and i.client_id = v_client and i.rule_key = v_rule and i.period_key = v_key
        and i.status not in ('resolved', 'dismissed')
      for update;

      if found then
        if v_sev > v_row.severity or (v_row.sufficiency = 'not_enough' and v_suff <> 'not_enough') then
          update public.client_insights set
            severity = v_sev, sufficiency = v_suff, title = it ->> 'title', summary = it ->> 'summary',
            evidence = coalesce(it -> 'evidence', '{}'::jsonb),
            period_start = least(period_start, (it ->> 'period_start')::date),
            period_end = greatest(period_end, (it ->> 'period_end')::date),
            times_updated = times_updated + 1, last_seen_at = now(), updated_at = now(),
            status = case when status in ('reviewed', 'monitoring') then 'needs_review' else status end
          where id = v_row.id;
          perform private.notify_coaches_of_insight(p_workspace_id, v_client, v_row.id, null);
          v_updated := v_updated + 1;
        else
          update public.client_insights set last_seen_at = now() where id = v_row.id;
          v_unchanged := v_unchanged + 1;
        end if;
        continue;
      end if;

      if exists (select 1 from public.client_insights i
                 where i.workspace_id = p_workspace_id and i.client_id = v_client and i.rule_key = v_rule
                   and i.period_key = v_key and i.resolved_at > now() - interval '14 days') then
        v_unchanged := v_unchanged + 1;
        continue;
      end if;

      insert into public.client_insights (workspace_id, client_id, rule_key, category, sufficiency, period_key,
        period_start, period_end, severity, title, summary, evidence)
      values (p_workspace_id, v_client, v_rule, private.insight_category(v_rule), v_suff, v_key,
        (it ->> 'period_start')::date, (it ->> 'period_end')::date, v_sev, it ->> 'title', it ->> 'summary',
        coalesce(it -> 'evidence', '{}'::jsonb))
      returning id into v_id;
      perform private.notify_coaches_of_insight(p_workspace_id, v_client, v_id, null);
      v_inserted := v_inserted + 1;
    exception when others then
      v_errors := v_errors + 1;
      raise warning 'upsert_client_insights: one item failed (SQLSTATE %)', sqlstate;
    end;
  end loop;
  return jsonb_build_object('inserted', v_inserted, 'updated', v_updated, 'unchanged', v_unchanged,
    'skipped', v_skipped, 'errors', v_errors);
end;
$$;
revoke execute on function public.upsert_client_insights(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.upsert_client_insights(uuid, jsonb) to service_role;

-- Saves the weekly drafts of one workspace: [{ client_id, week_start, summary, message }]. Only ever inserts a
-- 'draft' (one per client and week); an existing row of that week, whatever its status, is left alone, so a coach's
-- edit, a discard or a sent draft is never touched. Never sends anything: no message, no push.
create function public.save_weekly_drafts(p_workspace_id uuid, p_items jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  it jsonb;
  v_client uuid;
  v_id uuid;
  v_inserted integer := 0;
  v_skipped integer := 0;
  v_errors integer := 0;
begin
  if (select auth.uid()) is not null then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_workspace_id is null or p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 500 then
    raise exception 'save_weekly_drafts: bad input' using errcode = '22023';
  end if;
  for it in select * from jsonb_array_elements(p_items) loop
    begin
      v_client := (it ->> 'client_id')::uuid;
      if v_client is null
         or not exists (select 1 from public.workspace_members m
                        where m.workspace_id = p_workspace_id and m.user_id = v_client and m.role = 'client')
         or private.is_paused(p_workspace_id, v_client)
         or not (select e.enabled from private.automation_effective(p_workspace_id, v_client, 'checkin_draft') e) then
        v_skipped := v_skipped + 1;
        continue;
      end if;
      v_id := null;
      insert into public.client_weekly_drafts (workspace_id, client_id, week_start, summary, message)
      values (p_workspace_id, v_client, (it ->> 'week_start')::date, coalesce(it -> 'summary', '{}'::jsonb),
        left(btrim(it ->> 'message'), 2000))
      on conflict on constraint client_weekly_drafts_one do nothing
      returning id into v_id;
      if v_id is null then
        v_skipped := v_skipped + 1;
        continue;
      end if;
      perform private.notify_coaches_of_insight(p_workspace_id, v_client, null, v_id);
      v_inserted := v_inserted + 1;
    exception when others then
      v_errors := v_errors + 1;
      raise warning 'save_weekly_drafts: one item failed (SQLSTATE %)', sqlstate;
    end;
  end loop;
  return jsonb_build_object('inserted', v_inserted, 'skipped', v_skipped, 'errors', v_errors);
end;
$$;
revoke execute on function public.save_weekly_drafts(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.save_weekly_drafts(uuid, jsonb) to service_role;

-- 6. Coach actions ---------------------------------------------------------------------------------------------------

-- The coach's checks for one insight or draft row (raises; returns nothing).
-- 42501 unknown row, not a coach of it, two-step lock, or no longer a client; PT429 client paused.
create function private.insight_coach_check(p_ws uuid, p_client uuid) returns void
language plpgsql stable set search_path = '' as $$
begin
  if p_ws is null or (select auth.uid()) is null
     or not public.is_coach_of(p_ws)
     or p_ws = any ((select public.coach_locked_workspaces())::uuid[])
     or not public.is_client_in(p_ws, p_client) then
    raise exception 'You cannot change this.' using errcode = '42501';
  end if;
  if private.is_paused(p_ws, p_client) then
    raise exception 'client_paused' using errcode = 'PT429', hint = 'client_paused',
      detail = 'This client is paused. Unpause them (or upgrade) to act on their insights.';
  end if;
end;
$$;
revoke execute on function private.insight_coach_check(uuid, uuid) from public, anon, authenticated, service_role;

-- Act on an insight. p_action:
--   message | send_form | schedule_checkin | open_calendar | review_targets   recorded; new / needs_review -> reviewed
--   reviewed | monitor                                                        status reviewed / monitoring
--   note      p_note = the private note (<= 500; empty clears it)
--   resolve   closed; dismiss: closed with an optional reason (p_note, <= 200)
--   reopen    a closed row back to needs_review (refused while another open row has the same key)
-- Returns the new status. Refuses: 42501 / PT429 as insight_coach_check; 22023 bad_action / note_long; 55000
-- already_open / not_closed / closed.
create function public.act_on_insight(p_insight_id uuid, p_action text, p_note text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.client_insights;
  v_status text;
  v_ws uuid;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  -- Authorise before locking: a caller who is not this workspace's coach (two-step done) never locks or learns the row.
  select i.workspace_id into v_ws from public.client_insights i where i.id = p_insight_id;
  if v_ws is null or not public.is_coach_of(v_ws) then
    raise exception 'You cannot change this.' using errcode = '42501';
  end if;
  select * into v_row from public.client_insights i where i.id = p_insight_id for update;
  perform private.insight_coach_check(v_row.workspace_id, v_row.client_id);
  if p_action is null or p_action not in ('message', 'send_form', 'schedule_checkin', 'open_calendar', 'review_targets',
      'reviewed', 'monitor', 'note', 'resolve', 'dismiss', 'reopen') then
    raise exception 'Unknown action.' using errcode = '22023', hint = 'bad_action';
  end if;
  if (p_action = 'note' and char_length(v_note) > 500) or (p_action = 'dismiss' and char_length(v_note) > 200) then
    raise exception 'That note is too long.' using errcode = '22023', hint = 'note_long';
  end if;
  if p_action = 'reopen' then
    if v_row.status not in ('resolved', 'dismissed') then
      raise exception 'This insight is open.' using errcode = '55000', hint = 'not_closed';
    end if;
    if exists (select 1 from public.client_insights i
               where i.workspace_id = v_row.workspace_id and i.client_id = v_row.client_id
                 and i.rule_key = v_row.rule_key and i.period_key = v_row.period_key
                 and i.status not in ('resolved', 'dismissed')) then
      raise exception 'A newer insight is already open.' using errcode = '55000', hint = 'already_open';
    end if;
  elsif v_row.status in ('resolved', 'dismissed') and p_action <> 'note' then
    raise exception 'This insight is closed. Reopen it first.' using errcode = '55000', hint = 'closed';
  end if;

  v_status := case p_action
    when 'reviewed' then 'reviewed'
    when 'monitor' then 'monitoring'
    when 'resolve' then 'resolved'
    when 'dismiss' then 'dismissed'
    when 'reopen' then 'needs_review'
    when 'note' then v_row.status
    else case when v_row.status in ('new', 'needs_review') then 'reviewed' else v_row.status end
  end;

  update public.client_insights i set
    status = v_status,
    resolved_at = case when v_status in ('resolved', 'dismissed') then coalesce(i.resolved_at, now()) end,
    coach_note = case when p_action = 'note' then v_note else i.coach_note end,
    dismiss_reason = case when p_action = 'dismiss' then v_note when p_action = 'reopen' then null
                          else i.dismiss_reason end,
    actions = (select coalesce(jsonb_agg(a.e order by a.o), '[]'::jsonb)
               from jsonb_array_elements(i.actions) with ordinality a(e, o)
               where a.o > jsonb_array_length(i.actions) - 19)
      || jsonb_build_array(jsonb_build_object('action', p_action, 'by', v_uid, 'at', now())),
    updated_by = v_uid, updated_at = now()
  where i.id = v_row.id;
  return v_status;
end;
$$;
revoke execute on function public.act_on_insight(uuid, text, text) from public, anon;
grant execute on function public.act_on_insight(uuid, text, text) to authenticated;

-- Act on a weekly draft: 'save' (keep the edited text), 'discard', or 'send' (the coach's Send button: the text goes
-- to the client as an ordinary chat message from this coach, with that message's own push). Only a 'draft' can be
-- changed. Returns the message id on 'send', else null. Refuses: 42501 / PT429 as insight_coach_check (and 42501 when
-- the coach may not post in the client's chat); 22023 bad_action / bad_message; 55000 not_draft.
create function public.act_on_weekly_draft(p_draft_id uuid, p_action text, p_message text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.client_weekly_drafts;
  v_text text := btrim(coalesce(p_message, ''));
  v_conv uuid;
  v_msg uuid;
begin
  select * into v_row from public.client_weekly_drafts d where d.id = p_draft_id for update;
  perform private.insight_coach_check(v_row.workspace_id, v_row.client_id);
  if p_action is null or p_action not in ('save', 'discard', 'send') then
    raise exception 'Unknown action.' using errcode = '22023', hint = 'bad_action';
  end if;
  if v_row.status <> 'draft' then
    raise exception 'This draft was already sent or discarded.' using errcode = '55000', hint = 'not_draft';
  end if;
  if p_action = 'discard' then
    update public.client_weekly_drafts set status = 'discarded', edited_by = v_uid, edited_at = now(), updated_at = now()
    where id = v_row.id;
    return null;
  end if;
  if p_message is null then
    v_text := v_row.message;
  end if;
  if v_text = '' or char_length(v_text) > 2000 then
    raise exception 'Write a message of up to 2,000 characters.' using errcode = '22023', hint = 'bad_message';
  end if;
  if p_action = 'save' then
    update public.client_weekly_drafts set message = v_text, edited_by = v_uid, edited_at = now(), updated_at = now()
    where id = v_row.id;
    return null;
  end if;

  -- Send: the client's chat in this workspace, with the same check the messages policy uses.
  insert into public.conversations (workspace_id, client_id) values (v_row.workspace_id, v_row.client_id)
  on conflict (workspace_id, client_id) do nothing;
  select c.id into v_conv from public.conversations c
  where c.workspace_id = v_row.workspace_id and c.client_id = v_row.client_id;
  if not public.can_post_to_conversation(v_conv) then
    raise exception 'You cannot message this client.' using errcode = '42501';
  end if;
  insert into public.messages (conversation_id, workspace_id, sender_id, body)
  values (v_conv, v_row.workspace_id, v_uid, v_text)
  returning id into v_msg;
  update public.client_weekly_drafts set status = 'sent', message = v_text, message_id = v_msg, sent_at = now(),
    sent_by = v_uid, updated_at = now()
  where id = v_row.id;
  return v_msg;
end;
$$;
revoke execute on function public.act_on_weekly_draft(uuid, text, text) from public, anon;
grant execute on function public.act_on_weekly_draft(uuid, text, text) to authenticated;

-- 6b. The client's own I1 card switches (PR7 mobile) -----------------------------------------------------------------
-- Clients cannot read automation_settings (coach-only RLS). This answers only "may my app show the card", for the
-- caller as a client, from the effective setting (their own row, else the all-clients row):
--   protein_ideas: protein_under is on and its client_card param is true.   training_day: training_day is on.
-- Only the caller's own current, not-paused, not-locked client memberships count; never another person's settings,
-- the numbers, the wording or the coach's insights. Anyone else (a coach, a former client) gets both false.
create function public.my_i1_card_switches() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_protein boolean := false;
  v_training boolean := false;
  v_ws uuid;
begin
  if v_uid is null then
    return jsonb_build_object('protein_ideas', false, 'training_day', false);
  end if;
  for v_ws in
    select m.workspace_id from public.workspace_members m
    where m.user_id = v_uid and m.role = 'client'
      and not (m.workspace_id = any (coalesce((select public.my_locked_workspaces()), '{}'::uuid[])))
  loop
    continue when not public.is_client_in(v_ws, v_uid) or private.is_paused(v_ws, v_uid);
    v_protein := v_protein or coalesce((select e.enabled and coalesce((e.params ->> 'client_card')::boolean, false)
      from private.automation_effective(v_ws, v_uid, 'protein_under') e), false);
    v_training := v_training or coalesce((select e.enabled
      from private.automation_effective(v_ws, v_uid, 'training_day') e), false);
  end loop;
  return jsonb_build_object('protein_ideas', v_protein, 'training_day', v_training);
end;
$$;
revoke execute on function public.my_i1_card_switches() from public, anon, service_role;
grant execute on function public.my_i1_card_switches() to authenticated;

-- 7. Dispatcher and cron ---------------------------------------------------------------------------------------------

-- Posts { job, workspace_id } to the insights-run Edge Function once per workspace that has a rule of that job on:
--   'nightly'  every such workspace (cron insights-nightly, 02:33 UTC).
--   'draft'    those whose coach's local time is Sunday 18:00-18:59 (cron insights-weekly-draft, hourly on Sunday and
--              Monday UTC so every zone's Sunday evening is covered).
-- Nothing switched on: returns 0 without a call (and without needing the Vault secrets). Otherwise missing secrets fail
-- loudly in cron.job_run_details, like push_dispatch. Returns how many calls were queued.
create function public.insights_dispatch(p_job text, p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_url text;
  v_secret text;
  v_keys text[];
  v_ws uuid[];
  w uuid;
begin
  v_keys := case p_job when 'nightly' then private.insight_rule_keys() when 'draft' then array['checkin_draft'] end;
  if v_keys is null then
    raise exception 'insights_dispatch: unknown job %', coalesce(p_job, '(null)') using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct a.workspace_id), '{}') into v_ws
  from public.automation_settings a
  where a.enabled and a.key = any (v_keys)
    and (p_job = 'nightly'
         or (extract(isodow from p_now at time zone private.workspace_zone(a.workspace_id)) = 7
             and extract(hour from p_now at time zone private.workspace_zone(a.workspace_id)) = 18));
  if cardinality(v_ws) = 0 then
    return 0;
  end if;
  select s.decrypted_secret into v_url from vault.decrypted_secrets s where s.name = 'insights_run_url';
  select s.decrypted_secret into v_secret from vault.decrypted_secrets s where s.name = 'insights_run_secret';
  if coalesce(v_url, '') = '' or coalesce(v_secret, '') = '' then
    raise exception 'insights_dispatch: create the Vault secrets insights_run_url and insights_run_secret '
      '(docs/runbooks/staging.md)' using errcode = '55000';
  end if;
  foreach w in array v_ws loop
    perform net.http_post(
      url := v_url,
      body := jsonb_build_object('job', p_job, 'workspace_id', w),
      headers := jsonb_build_object('content-type', 'application/json', 'x-insights-secret', v_secret),
      timeout_milliseconds := 55000
    );
  end loop;
  return cardinality(v_ws);
end;
$$;
revoke execute on function public.insights_dispatch(text, timestamptz) from public, anon, authenticated, service_role;

-- Retention: closed insights after 180 days, drafts after 26 weeks (sent ones live on as chat messages).
create function private.insights_retention() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_a integer;
  v_b integer;
begin
  delete from public.client_insights i where i.resolved_at < now() - interval '180 days';
  get diagnostics v_a = row_count;
  delete from public.client_weekly_drafts d where d.week_start < (now() at time zone 'UTC')::date - 182;
  get diagnostics v_b = row_count;
  return v_a + v_b;
end;
$$;
revoke execute on function private.insights_retention() from public, anon, authenticated, service_role;

select cron.unschedule(jobid) from cron.job where jobname in ('insights-nightly', 'insights-weekly-draft',
  'insights-retention');
select cron.schedule('insights-nightly', '33 2 * * *', 'select public.insights_dispatch(''nightly'')');
select cron.schedule('insights-weekly-draft', '47 * * * 0,1', 'select public.insights_dispatch(''draft'')');
select cron.schedule('insights-retention', '29 3 * * *', 'select private.insights_retention()');
