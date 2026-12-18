-- Energy loop E6 (plan: sovafit-ops/plans/nutrition/energy-loop-build-order-2026-12-17.md, "### E6"). Coach-only alerts for a
-- zigzag plan whose higher days follow the client's scheduled workouts (high_days_from = 'scheduled', E3). Ships alone, after
-- E3 (this migration extends E3's constraints, defaults and param checks). Additive; deploy before the web bell lines (E7).
--
--   high_day_moved    the CLIENT moved a workout that sat on a higher day (swap_workout_days or a direct move), today or later.
--                     The coach's own moves (Live Sync, the calendar) never alert. Lines: workout_id, on_date (new day),
--                     from_date (old day). At most one per coach per client per client-local day.
--   high_day_missed   a higher day's workout has no completed log by the client's next local midnight (a discarded or
--                     unfinished log counts as not logged). Lines: workout_id, on_date (the missed day). One per coach per
--                     client per missed day. Written by private.energy_day_sweep(), hourly on pg_cron.
--   automation_settings keys 'high_day_moved' and 'high_day_missed' (coach-only, ON unless a row switches them off, no push).
--
-- Nothing here is shown to or sent to a client: no client text, no push. Coach-facing wording is neutral ("not logged").
-- $0: three small functions, one trigger, one hourly pg_cron job; no Edge Function, no storage.

set local lock_timeout = '5s';

-- 1. Automation keys ----------------------------------------------------------------------------------------------------
-- The key check is extended from whatever it is now (E3's 'extra_workout_day' stays). Defaults and param specs are E3's
-- functions plus the two new keys.

do $$
declare
  v_def text;
begin
  select substring(pg_get_constraintdef(oid) from '^CHECK (.*)$') into v_def from pg_constraint
  where conrelid = 'public.automation_settings'::regclass and conname = 'automation_settings_key_check';
  if v_def is null then
    raise exception 'automation_settings_key_check not found';
  end if;
  execute 'alter table public.automation_settings drop constraint automation_settings_key_check';
  execute format('alter table public.automation_settings add constraint automation_settings_key_check '
    || 'check (%s or key in (%L, %L))', v_def, 'high_day_moved', 'high_day_missed');
end;
$$;

create or replace function private.automation_defaults(p_key text) returns jsonb
language sql immutable set search_path = '' as $$
  select case p_key
    when 'checkin_reminder' then '{"delay_hours": 24}'::jsonb
    when 'missed_session' then '{"push": false}'::jsonb
    when 'quiet_week' then '{"days": 5, "push": false}'::jsonb
    when 'rescan' then '{"weeks": 4, "push": false}'::jsonb
    when 'extra_workout_day' then '{"push": false}'::jsonb
    when 'high_day_moved' then '{"push": false}'::jsonb
    when 'high_day_missed' then '{"push": false}'::jsonb
  end;
$$;

create or replace function private.automation_check_params(p_key text, p_params jsonb) returns void
language plpgsql immutable set search_path = '' as $$
declare
  v_specs constant jsonb := '{
    "checkin_reminder": {"delay_hours": [12, 72]},
    "missed_session": {"push": "bool"},
    "quiet_week": {"days": [3, 14], "push": "bool"},
    "rescan": {"weeks": [2, 12], "push": "bool"},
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
end;
$$;

-- 2. Coach bell kinds ---------------------------------------------------------------------------------------------------
-- New column from_date (high_day_moved only). Kind and one-source checks are extended from whatever they are now: every
-- existing kind must also have from_date null; the two new kinds each carry workout_id + on_date and nothing else.

alter table public.coach_notifications add column from_date date;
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
    || 'check (%s or kind in (%L, %L))', v_kind, 'high_day_moved', 'high_day_missed');
  execute format('alter table public.coach_notifications add constraint coach_notifications_one_source check ('
    || '(%s and from_date is null) '
    || 'or (kind = %L and workout_id is not null and on_date is not null and from_date is not null '
    || 'and num_nonnulls(metric_key, value, body_metric_id, measurement_id, log_id, goal_change_id, plan_choice_id, swap_name) = 0) '
    || 'or (kind = %L and workout_id is not null and on_date is not null and from_date is null '
    || 'and num_nonnulls(metric_key, value, body_metric_id, measurement_id, log_id, goal_change_id, plan_choice_id, swap_name) = 0))',
    v_src, 'high_day_moved', 'high_day_missed');
end;
$$;
-- De-dupe: E3's unique index coach_notifications_extra_day_uniq (recipient_id, client_id, kind, on_date where on_date is
-- not null) already covers these kinds: one missed line per client per missed day. Moves are held to one per client-local
-- day in the trigger below.

-- 3. Helpers (nobody can call them; they run as their owner) -------------------------------------------------------------

-- Is this alert on? The client's own row first, else the workspace row, else ON.
create function private.energy_alert_on(p_ws uuid, p_client uuid, p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select a.enabled from public.automation_settings a
    where a.workspace_id = p_ws and a.key = p_key and (a.client_id = p_client or a.client_id is null)
    order by a.client_id nulls last limit 1), true);
$$;
revoke execute on function private.energy_alert_on(uuid, uuid, text) from public, anon, authenticated, service_role;

-- Is the plan in effect on p_day a zigzag whose higher days follow the scheduled workouts?
create function private.energy_scheduled_plan(p_ws uuid, p_client uuid, p_day date) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select p.pattern = 'zigzag' and p.high_days_from = 'scheduled'
    from public.nutrition_week_plans p
    where p.workspace_id = p_ws and p.client_id = p_client and p.effective_from <= p_day
    order by p.effective_from desc limit 1), false);
$$;
revoke execute on function private.energy_scheduled_plan(uuid, uuid, date) from public, anon, authenticated, service_role;

-- Is p_day one of the earliest 3 distinct scheduled workout dates of its ISO week (Monday first)? For a move, p_also is the
-- day the workout left and p_exclude is the moved workout (so the week is judged as it was, apart from a second workout
-- moved in the same swap, which already sits on its new day: the check is then approximate, never wider than the week).
create function private.energy_is_high_scheduled_day(p_ws uuid, p_client uuid, p_day date, p_also date default null,
  p_exclude uuid default null)
returns boolean
language sql stable security definer set search_path = '' as $$
  select p_day in (
    select d from (
      select w.scheduled_on d from public.workouts w
      where w.workspace_id = p_ws and w.client_id = p_client and w.id is distinct from p_exclude
        and w.scheduled_on between (p_day - (extract(isodow from p_day)::integer - 1))
          and (p_day - (extract(isodow from p_day)::integer - 1)) + 6
      union
      select p_also where p_also between (p_day - (extract(isodow from p_day)::integer - 1))
          and (p_day - (extract(isodow from p_day)::integer - 1)) + 6
      order by d limit 3
    ) t);
$$;
revoke execute on function private.energy_is_high_scheduled_day(uuid, uuid, date, date, uuid)
  from public, anon, authenticated, service_role;

-- 4. Moved: the client moved a higher day's workout ---------------------------------------------------------------------

create function private.notify_high_day_moved() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_today date;
  v_zone text;
  v_coach uuid;
begin
  -- Never block the client's move.
  begin
    -- Only the client's own move alerts (a coach, Live Sync, a service job: no alert).
    if new.client_id is not null and old.scheduled_on is not null and new.scheduled_on is not null
       and (select auth.uid()) = new.client_id
       and old.scheduled_on is distinct from new.scheduled_on then
      v_zone := coalesce(public.client_zone(new.client_id, new.workspace_id), 'UTC');
      v_today := (now() at time zone v_zone)::date;
      if old.scheduled_on >= v_today
         and private.energy_alert_on(new.workspace_id, new.client_id, 'high_day_moved')
         and not private.is_paused(new.workspace_id, new.client_id)
         and private.energy_scheduled_plan(new.workspace_id, new.client_id, old.scheduled_on)
         and private.energy_is_high_scheduled_day(new.workspace_id, new.client_id, old.scheduled_on,
           old.scheduled_on, new.id) then
        for v_coach in
          select wm.user_id from public.workspace_members wm
          where wm.workspace_id = new.workspace_id and wm.role in ('owner', 'staff')
        loop
          -- One line per coach per client per client-local day.
          if not exists (select 1 from public.coach_notifications n
              where n.recipient_id = v_coach and n.client_id = new.client_id and n.kind = 'high_day_moved'
                and (n.created_at at time zone v_zone)::date = v_today) then
            insert into public.coach_notifications (workspace_id, recipient_id, client_id, kind, workout_id, on_date, from_date)
            values (new.workspace_id, v_coach, new.client_id, 'high_day_moved', new.id, new.scheduled_on, old.scheduled_on)
            on conflict (recipient_id, client_id, kind, on_date) where on_date is not null do nothing;
          end if;
        end loop;
      end if;
    end if;
  exception when others then
    raise warning 'energy alert (moved) failed: %', sqlstate;
  end;
  return null;
end;
$$;
revoke execute on function private.notify_high_day_moved() from public, anon, authenticated, service_role;

create trigger workouts_high_day_moved after update of scheduled_on on public.workouts
  for each row when (old.scheduled_on is distinct from new.scheduled_on) execute function private.notify_high_day_moved();

-- 5. Missed: the hourly sweep -------------------------------------------------------------------------------------------
-- Looks only at each client's local "yesterday" (so a day counts as missed from the client's next local midnight), for
-- workouts that were on a higher day and have no completed log (a discarded or unfinished log counts as not logged).
-- Idempotent: the unique index makes a re-run, or the next hour, write nothing new. Each workout is its own block, so one
-- bad row never stops the sweep. Returns the number of lines written (for the test).

create function private.energy_day_sweep(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_zone text;
  v_coach uuid;
  v_n integer := 0;
  v_rows integer;
begin
  for r in
    select w.id, w.workspace_id, w.client_id, w.scheduled_on
    from public.workouts w
    -- "Yesterday" in any time zone lies between UTC date - 2 and UTC date.
    where w.client_id is not null
      and w.scheduled_on between (p_now at time zone 'UTC')::date - 2 and (p_now at time zone 'UTC')::date
      and exists (select 1 from public.workspace_members m
        where m.workspace_id = w.workspace_id and m.user_id = w.client_id and m.role = 'client')
    order by w.scheduled_on, w.id
  loop
    begin
      -- client_zone returns null for UTC or an unknown zone: treat that as UTC (as the moved trigger does).
      v_zone := coalesce(public.client_zone(r.client_id, r.workspace_id), 'UTC');
      if r.scheduled_on <> (p_now at time zone v_zone)::date - 1 then
        continue;
      end if;
      if exists (select 1 from public.workout_logs l where (l.workout_id = r.id or l.replaces_workout_id = r.id) and l.status = 'completed')
         or not private.energy_alert_on(r.workspace_id, r.client_id, 'high_day_missed')
         or private.is_paused(r.workspace_id, r.client_id)
         or not private.energy_scheduled_plan(r.workspace_id, r.client_id, r.scheduled_on)
         or not private.energy_is_high_scheduled_day(r.workspace_id, r.client_id, r.scheduled_on) then
        continue;
      end if;
      for v_coach in
        select wm.user_id from public.workspace_members wm
        where wm.workspace_id = r.workspace_id and wm.role in ('owner', 'staff')
      loop
        insert into public.coach_notifications (workspace_id, recipient_id, client_id, kind, workout_id, on_date)
        values (r.workspace_id, v_coach, r.client_id, 'high_day_missed', r.id, r.scheduled_on)
        on conflict (recipient_id, client_id, kind, on_date) where on_date is not null do nothing;
        get diagnostics v_rows = row_count;
        v_n := v_n + v_rows;
      end loop;
    exception when others then
      raise warning 'energy alert (missed) failed for workout %: %', r.id, sqlstate;
    end;
  end loop;
  return v_n;
end;
$$;
revoke execute on function private.energy_day_sweep(timestamptz) from public, anon, authenticated, service_role;

select cron.unschedule(jobid) from cron.job where jobname = 'energy-day-sweep';
select cron.schedule('energy-day-sweep', '11 * * * *', 'select private.energy_day_sweep()');
