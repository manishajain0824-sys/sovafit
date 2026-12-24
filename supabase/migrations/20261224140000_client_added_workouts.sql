-- A client adds a workout to one of their coming rest days (rest day, part 2). client_added_workouts holds "this client
-- put this workout on this day". It is a note pointing at a workout, not a workout: nothing that reads planned workouts
-- (missed sessions, nudges, reminders, counts, Live Sync, the coach's planner) knows this table, so an added workout can't
-- show as missed or be counted. When the client starts it, it becomes an ordinary client-added log, and log_id names it.
--
--   the client                 reads their own rows while they are a client; adds and removes only through
--                              add_workout_to_rest_day / remove_added_workout, and trades days with swap_workout_days.
--   the client's coach         reads them; moves and removes unstarted ones with move_added_workout / remove_added_workout.
--   everyone else              nothing: other clients, other workspaces' coaches, former clients, anon.
--
-- "Gone the next day" is part of the select policy: an unstarted row is unreadable once its day is over for the client.
-- No job and no deletion. The coach switching swapping off later doesn't remove what was added; only new adds stop.
--
-- Additive: no existing row is changed or deleted. Two existing functions are redefined, both with an unchanged signature
-- and result: swap_workout_days (20261224065500) and private.save_workout_log_as (20261129100000).
-- Deploy after 20261224065500 (its swap_workout_days and column) and 20261224070000 (workouts.any_time), and before the
-- website and the phone update that read it. Older phones and the current website never see the table.

set local lock_timeout = '5s';

-- 1. Table ---------------------------------------------------------------------------------------------------------------

create table public.client_added_workouts (
  id uuid primary key,
  workspace_id uuid not null references public.workspaces on delete cascade,
  client_id uuid not null references auth.users on delete cascade,
  day date not null constraint client_added_workouts_day check (isfinite(day)),
  source_kind text not null constraint client_added_workouts_source_kind check (source_kind in ('past', 'coach', 'blank')),
  source_id uuid,
  name text not null constraint client_added_workouts_name check (char_length(name) between 1 and 100),
  log_id uuid,
  removed_at timestamptz,
  removed_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now(),
  constraint client_added_workouts_source check ((source_kind = 'blank') = (source_id is null)),
  constraint client_added_workouts_removed_unstarted check (removed_at is null or log_id is null)
);
-- Not limited to unremoved rows: the daily limit counts removed ones, and deleting an account looks rows up by client_id.
create index client_added_workouts_client_day_idx on public.client_added_workouts (client_id, day);
create index client_added_workouts_workspace_id_idx on public.client_added_workouts (workspace_id);
-- A session belongs to at most one added workout.
create unique index client_added_workouts_log_id_idx on public.client_added_workouts (log_id) where log_id is not null;

comment on table public.client_added_workouts is
  'A workout a client put on one of their own rest days. A pointer, not a planned workout. Written only by definer functions.';
comment on column public.client_added_workouts.source_id is
  'workout_logs.id for ''past'', workouts.id for ''coach'', null for ''blank''. No foreign key on purpose (no new embed path).';
comment on column public.client_added_workouts.log_id is
  'The session it was started as (workout_logs.id, no foreign key on purpose). Null while waiting; cleared when that session is discarded.';

revoke all on table public.client_added_workouts from public, anon, authenticated, service_role;
grant select on public.client_added_workouts to authenticated;

alter table public.client_added_workouts enable row level security;

-- 2. Who can read what ---------------------------------------------------------------------------------------------------

-- Is this day over for this client? For the select policy, so it must be callable by authenticated. Everyone but the
-- client themselves and a coach of the workspace they are a client of now gets "over", so it says nothing about a
-- stranger's time zone. No is_client_in: that one raises for a paused client, and a policy must not. With no known time
-- zone client_today answers UTC + 1 day, which would hide a row a day early: here it is UTC - 1 day.
create function public.added_day_over(p_client uuid, p_workspace uuid, p_day date) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when (p_client = (select auth.uid()) or public.is_coach_of(p_workspace))
      and exists (
        select 1 from public.workspace_members m
        where m.workspace_id = p_workspace and m.user_id = p_client and m.role = 'client'
      )
      then coalesce(p_day < coalesce((now() at time zone public.client_zone(p_client, p_workspace))::date,
        (now() at time zone 'UTC')::date - 1), true)
    else true
  end;
$$;
revoke execute on function public.added_day_over(uuid, uuid, date) from public, anon, authenticated, service_role;
grant execute on function public.added_day_over(uuid, uuid, date) to authenticated;

create policy client_added_workouts_select on public.client_added_workouts for select to authenticated
  using (
    removed_at is null
    and (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
      or (client_id = (select auth.uid()) and workspace_id = any ((select public.my_client_workspaces())::uuid[])))
    and (log_id is not null or not public.added_day_over(client_id, workspace_id, day))
  );
-- Coach two-step, like every other table with a workspace_id.
create policy coach_two_step on public.client_added_workouts as restrictive for all to authenticated
  using (workspace_id is null or workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id is null or workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));

-- 3. Add -----------------------------------------------------------------------------------------------------------------

-- p_id is made by the phone: the same id again with the same day and source returns the row (a retry). Refusals:
--   42501                      not signed in, or not a client
--   PT429 client_paused        the coach has paused them
--   23505                      the id is used for something else
--   55000 hint removed         the id was added and then removed
--   42501 hint swap_off        the coach hasn't turned on swapping
--   42501 hint source          not their own finished session or their own workout from the last 3 weeks
--   22023 hint day             not between tomorrow and 28 days ahead
--   22023 hint not_empty       the day has a workout, or one they added
--   22023 hint source / name   no usable choice or name
--   54000 hint limit           14 waiting, or 40 added in 24 hours
create function public.add_workout_to_rest_day(p_id uuid, p_day date, p_source_kind text, p_source_id uuid, p_name text)
returns public.client_added_workouts
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_workspaces uuid[];
  v_ws uuid;
  v_today date;
  v_allowed boolean;
  v_name text;
  v_row public.client_added_workouts;
begin
  if v_uid is null then
    raise exception 'Sign in to add a workout' using errcode = '42501';
  end if;
  select array_agg(m.workspace_id) into v_workspaces from public.workspace_members m
  where m.user_id = v_uid and m.role = 'client';
  if coalesce(cardinality(v_workspaces), 0) <> 1 then
    raise exception 'Only a client can add a workout to their own days' using errcode = '42501';
  end if;
  v_ws := v_workspaces[1];
  if not public.is_client_in(v_ws, v_uid) then -- raises client_paused for a paused client
    raise exception 'Only a client can add a workout to their own days' using errcode = '42501';
  end if;
  if p_id is null then
    raise exception 'An id is required' using errcode = '22004';
  end if;
  if p_source_kind is null or p_source_kind not in ('past', 'coach', 'blank')
      or (p_source_kind = 'blank') <> (p_source_id is null) then
    raise exception 'Choose a workout to add' using errcode = '22023', hint = 'source';
  end if;

  -- The lock swap_workout_days takes: two adds, or an add and a day trade, go one after the other.
  perform pg_advisory_xact_lock(hashtext('swap_workout_days:' || v_uid::text));

  select * into v_row from public.client_added_workouts a where a.id = p_id;
  if found then
    if v_row.client_id <> v_uid or v_row.workspace_id <> v_ws or v_row.day is distinct from p_day
        or v_row.source_kind <> p_source_kind or v_row.source_id is distinct from p_source_id then
      raise exception 'This id is already used for something else' using errcode = '23505';
    end if;
    if v_row.removed_at is not null then
      raise exception 'This workout was removed' using errcode = '55000', hint = 'removed';
    end if;
    return v_row;
  end if;

  -- for share: a coach switching swapping off at this moment waits, or is seen here.
  select s.allow_workout_swap into v_allowed from public.client_settings s
  where s.workspace_id = v_ws and s.user_id = v_uid for share;
  if v_allowed is not true then
    raise exception 'Your coach hasn''t turned on swapping' using errcode = '42501', hint = 'swap_off';
  end if;

  v_today := public.client_today(v_uid, v_ws);
  if p_day is null or p_day <= v_today or p_day > v_today + 28 then
    raise exception 'Choose a day in the next 4 weeks' using errcode = '22023', hint = 'day';
  end if;
  if exists (
    select 1 from public.workouts w where w.client_id = v_uid and w.workspace_id = v_ws and w.scheduled_on = p_day
  ) or exists (
    select 1 from public.client_added_workouts a
    where a.client_id = v_uid and a.workspace_id = v_ws and a.day = p_day and a.removed_at is null
  ) then
    raise exception 'That day already has a workout' using errcode = '22023', hint = 'not_empty';
  end if;

  if p_source_kind = 'past' then
    select l.name into v_name from public.workout_logs l
    where l.id = p_source_id and l.client_id = v_uid and l.workspace_id = v_ws and l.status = 'completed';
  elsif p_source_kind = 'coach' then
    select w.name into v_name from public.workouts w
    where w.id = p_source_id and w.client_id = v_uid and w.workspace_id = v_ws and not w.any_time
      and w.scheduled_on between v_today - 21 and v_today;
  else
    v_name := btrim(p_name);
    if v_name is null or char_length(v_name) not between 1 and 100 then
      raise exception 'Give the workout a name of up to 100 characters' using errcode = '22023', hint = 'name';
    end if;
  end if;
  if v_name is null then
    raise exception 'That workout isn''t yours to add' using errcode = '42501', hint = 'source';
  end if;

  if (select count(*) from public.client_added_workouts a
      where a.client_id = v_uid and a.removed_at is null and a.log_id is null and a.day >= v_today) >= 14
    or (select count(*) from public.client_added_workouts a
      where a.client_id = v_uid and a.created_at > now() - interval '24 hours') >= 40 then
    raise exception 'You''ve added too many workouts for now' using errcode = '54000', hint = 'limit';
  end if;

  insert into public.client_added_workouts (id, workspace_id, client_id, day, source_kind, source_id, name)
  values (p_id, v_ws, v_uid, p_day, p_source_kind, p_source_id, v_name)
  returning * into v_row;
  return v_row;
end;
$$;
revoke execute on function public.add_workout_to_rest_day(uuid, date, text, uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.add_workout_to_rest_day(uuid, date, text, uuid, text) to authenticated;

-- 4. Remove (also Undo) and move -----------------------------------------------------------------------------------------

-- The client who added it, or a coach of the workspace while that person is still a client. Already removed: nothing to
-- do. Started: 22023 hint started. A paused client: PT429, for both.
create function public.remove_added_workout(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.client_added_workouts;
begin
  select * into v_row from public.client_added_workouts a where a.id = p_id;
  if v_uid is null or v_row.id is null or not (v_row.client_id = v_uid or public.is_coach_of(v_row.workspace_id))
      or not public.is_client_in(v_row.workspace_id, v_row.client_id) then
    raise exception 'That workout isn''t yours to remove' using errcode = '42501';
  end if;
  if v_row.client_id <> v_uid and private.is_paused(v_row.workspace_id, v_row.client_id) then
    raise exception 'client_paused' using errcode = 'PT429', hint = 'client_paused',
      detail = 'This client is paused. Unpause them (or upgrade) to edit their training.';
  end if;

  select * into v_row from public.client_added_workouts a where a.id = p_id for update;
  if not found or v_row.removed_at is not null then
    return;
  end if;
  if v_row.log_id is not null then
    raise exception 'This workout was already started' using errcode = '22023', hint = 'started';
  end if;
  update public.client_added_workouts a set removed_at = now(), removed_by = v_uid where a.id = p_id;
end;
$$;
revoke execute on function public.remove_added_workout(uuid) from public, anon, authenticated, service_role;
grant execute on function public.remove_added_workout(uuid) to authenticated;

-- A coach moves an unstarted one to the client's today or later, also onto a day with workouts. It stays client-added.
-- One whose day is over is gone for everyone, so it can't be moved back into view.
create function public.move_added_workout(p_id uuid, p_day date) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.client_added_workouts;
begin
  select * into v_row from public.client_added_workouts a where a.id = p_id;
  if v_row.id is null or not public.is_coach_of(v_row.workspace_id)
      or not public.is_client_in(v_row.workspace_id, v_row.client_id) then
    raise exception 'Only a coach of this workspace can move its clients'' workouts' using errcode = '42501';
  end if;
  if private.is_paused(v_row.workspace_id, v_row.client_id) then
    raise exception 'client_paused' using errcode = 'PT429', hint = 'client_paused',
      detail = 'This client is paused. Unpause them (or upgrade) to edit their training.';
  end if;

  select * into v_row from public.client_added_workouts a where a.id = p_id for update;
  if not found or v_row.removed_at is not null then
    raise exception 'This workout was removed' using errcode = '55000', hint = 'removed';
  end if;
  if v_row.log_id is not null then
    raise exception 'This workout was already started' using errcode = '22023', hint = 'started';
  end if;
  if p_day is null or not isfinite(p_day) or p_day < public.client_today(v_row.client_id, v_row.workspace_id)
      or public.added_day_over(v_row.client_id, v_row.workspace_id, v_row.day) then
    raise exception 'Past days can''t be changed' using errcode = '22023', hint = 'day';
  end if;
  update public.client_added_workouts a set day = p_day where a.id = p_id;
end;
$$;
revoke execute on function public.move_added_workout(uuid, date) from public, anon, authenticated, service_role;
grant execute on function public.move_added_workout(uuid, date) to authenticated;

-- 5. The link to the session ---------------------------------------------------------------------------------------------

-- The log document gains an optional "addedWorkoutId". This never raises: the phone treats a refused save as final and
-- would lose the workout. An id that is badly formed, unknown, someone else's, removed or already started as another
-- session is ignored; the exception block is for anything unforeseen. A discarded session links nothing.
create function private.link_added_workout(p_log_id uuid, p_client uuid, p_added jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if jsonb_typeof(p_added) is distinct from 'string' or not public.uuid_text_ok(p_added #>> '{}') then
    return;
  end if;
  update public.client_added_workouts a
  set log_id = l.id
  from public.workout_logs l
  where a.id = (p_added #>> '{}')::uuid and a.client_id = p_client and a.removed_at is null and a.log_id is null
    and l.id = p_log_id and l.client_id = p_client and l.workspace_id = a.workspace_id and l.status <> 'discarded'
    and not exists (select 1 from public.client_added_workouts o where o.log_id = l.id);
exception when others then
  raise warning 'link_added_workout: % for log %', sqlstate, p_log_id;
end;
$$;
revoke execute on function private.link_added_workout(uuid, uuid, jsonb) from public, anon, authenticated, service_role;

-- As in 20261129100000, plus the last step.
create or replace function private.save_workout_log_as(p_doc jsonb, p_client uuid, p_logger uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  v_result := private.save_workout_log_tree_as(p_doc, p_client, p_logger);
  -- Only the client's own save carries a swap (the coach website never sends one, and would not be the one swapping).
  if coalesce((v_result ->> 'applied')::boolean, false) and p_doc ? 'swap' and p_logger = p_client then
    perform private.apply_log_swap((p_doc ->> 'id')::uuid, p_client, p_doc -> 'swap');
  end if;
  -- The same for a workout the client added to a rest day.
  if coalesce((v_result ->> 'applied')::boolean, false) and p_doc ? 'addedWorkoutId' and p_logger = p_client then
    perform private.link_added_workout((p_doc ->> 'id')::uuid, p_client, p_doc -> 'addedWorkoutId');
  end if;
  return v_result;
end;
$$;
revoke execute on function private.save_workout_log_as(jsonb, uuid, uuid) from public, anon, authenticated, service_role;

-- A discarded session gives its added workout back: it waits again on its day, and after that day it is gone. A trigger,
-- because auto_finish_stale_logs discards without the save function.
create function private.unlink_added_workout() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.client_added_workouts a set log_id = null where a.log_id = new.id;
  return null;
end;
$$;
revoke execute on function private.unlink_added_workout() from public, anon, authenticated, service_role;

create trigger workout_logs_unlink_added after update of status on public.workout_logs
  for each row when (new.status = 'discarded' and old.status is distinct from new.status)
  execute function private.unlink_added_workout();

-- 6. Trading two days ----------------------------------------------------------------------------------------------------

-- swap_workout_days as in 20261224065500 (both caltracker.client_day_swap lines kept), plus the client's own added
-- workouts: unstarted ones move with their day, and a trade where only those exist is accepted. Same switch, past-day and
-- lock rules. Same signature and result: only the coach's planned workouts are returned. Grants are kept.
create or replace function public.swap_workout_days(p_day_a date, p_day_b date)
returns table (workout_id uuid, scheduled_on date)
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_ids uuid[];
  v_added uuid[];
  v_ws uuid;
begin
  if v_uid is null then
    raise exception 'Sign in to swap days' using errcode = '42501';
  end if;
  -- One trade per client at a time: overlapping (A,B) and (B,C) trades would each judge the days before the other
  -- moved anything and could leave B with two days' workouts. Released at the end of the transaction.
  perform pg_advisory_xact_lock(hashtext('swap_workout_days:' || v_uid::text));
  if p_day_a is null or p_day_b is null or p_day_a = p_day_b then
    raise exception 'Choose two different days' using errcode = '22023';
  end if;

  -- Lock the caller's workouts of both days (in id order, so two taps can't deadlock) before judging them.
  select coalesce(array_agg(x.id order by x.id), '{}') into v_ids from (
    select w.id from public.workouts w
    where w.client_id = v_uid and w.scheduled_on in (p_day_a, p_day_b)
      and public.is_client_in(w.workspace_id, v_uid)
    order by w.id for update
  ) x;
  -- And the workouts they added to those days themselves and haven't started. Same lock order everywhere: workouts,
  -- then added ones. A started one is a session, and stays where it is.
  select coalesce(array_agg(x.id order by x.id), '{}') into v_added from (
    select a.id from public.client_added_workouts a
    where a.client_id = v_uid and a.day in (p_day_a, p_day_b) and a.removed_at is null and a.log_id is null
      and public.is_client_in(a.workspace_id, v_uid)
    order by a.id for update
  ) x;
  if cardinality(v_ids) = 0 and cardinality(v_added) = 0 then
    raise exception 'There is no workout on either day' using errcode = '22023';
  end if;

  -- The coach's switch, per workspace involved (alternates need none, but a day trade is a swap of coach workouts).
  for v_ws in
    select w.workspace_id from public.workouts w where w.id = any (v_ids)
    union
    select a.workspace_id from public.client_added_workouts a where a.id = any (v_added)
  loop
    if not coalesce((select s.allow_workout_swap from public.client_settings s
        where s.workspace_id = v_ws and s.user_id = v_uid for share), false) then
      raise exception 'Your coach hasn''t turned on swapping' using errcode = '42501';
    end if;
    if least(p_day_a, p_day_b) < public.client_today(v_uid, v_ws) then
      raise exception 'Past days can''t be changed' using errcode = '22023';
    end if;
  end loop;

  if exists (
    select 1 from public.workout_logs l
    where (l.workout_id = any (v_ids) or l.replaces_workout_id = any (v_ids)) and l.status <> 'discarded'
  ) then
    raise exception 'A workout on one of those days was already started or done' using errcode = '22023';
  end if;

  perform set_config('caltracker.client_day_swap', 'on', true);
  return query
  update public.workouts w
  set scheduled_on = case when w.scheduled_on = p_day_a then p_day_b else p_day_a end
  where w.id = any (v_ids)
  returning w.id, w.scheduled_on;
  perform set_config('caltracker.client_day_swap', '', true);

  update public.client_added_workouts a
  set day = case when a.day = p_day_a then p_day_b else p_day_a end
  where a.id = any (v_added);
end;
$$;
