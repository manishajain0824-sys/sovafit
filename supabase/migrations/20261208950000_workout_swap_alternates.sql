-- Workout swap: alternates on program days, and the switch for one or all clients (head coach, 8 Dec 2026; mockup
-- sovafit-ops/mockups/luis-dec8/swap.html). Builds on 20261129100000_workout_swap.sql and 20261202200000_planned_swaps.sql.
--
-- What the client may swap today's workout for:
--   switch on  (client_settings.allow_workout_swap)  the coach's alternates for that program day, then any workout in
--                                                    their program (and, as before, a past workout or their own build)
--   switch off                                       only the coach's alternates for that program day
-- No alternates and the switch off: no Swap button. A swap replaces today only (days are never traded); the planned
-- workout stays, marked "Swapped", and the coach gets a line in the bell.
--
-- 1. program_workout_alternates: library workouts the client may do instead on a program day (week, day). Coach-only,
--    like program_workouts; clients never read it directly (only through swap_alternates / swap_alternate_workout,
--    which answer only for the caller's own planned workout of that program day).
-- 2. set_program_day_alternates: the coach's one call that replaces a day's alternates (or that day in every week).
-- 3. workspaces.new_clients_can_swap + set_workout_swap_for_all: "Apply to all clients…", and the default for new
--    clients (a trigger adds their client_settings row when they join).
-- 4. planned_swaps.source_kind 'alternate' (source_id = the library workout). set_planned_swap accepts it whatever the
--    switch says, but only for an alternate of that planned workout's program day; every other kind still needs the
--    switch on. Switching swapping off keeps alternate swaps (they never needed it).
-- 5. The coach's bell: coach_notifications kind 'workout_swapped' (the planned workout, and the name swapped to). One
--    unread line per planned workout and coach; swapping again moves it to the top; Undo removes it.
-- 6. apply_log_swap (the log done instead): also stores the swap when the switch is off but the client's planned swap
--    of that workout is an alternate.
-- 7. duplicate_program copies the alternates too.
--
-- Older builds: they never read the new table or call the new functions; their swaps work as before.

set local lock_timeout = '5s';

-- 1. program_workout_alternates ------------------------------------------------------------------------------------------

create table public.program_workout_alternates (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.programs on delete cascade,
  workspace_id uuid not null references public.workspaces on delete cascade, -- copied from the program by a trigger
  week smallint not null check (week between 1 and 52),
  day smallint not null check (day between 1 and 7),
  position smallint not null default 0,
  -- Deleting a library workout removes it as an alternate; the program stays.
  workout_id uuid not null references public.workouts on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint program_workout_alternates_once unique (program_id, week, day, workout_id)
);
create index program_workout_alternates_workout_id_idx on public.program_workout_alternates (workout_id);
create index program_workout_alternates_workspace_id_idx on public.program_workout_alternates (workspace_id);

create trigger program_workout_alternates_inherit_owner before insert on public.program_workout_alternates
  for each row execute function public.inherit_program_owner();
create trigger program_workout_alternates_touch before update on public.program_workout_alternates
  for each row execute function public.touch_updated_at();

revoke all on table public.program_workout_alternates from anon, authenticated, service_role;
grant select, delete on public.program_workout_alternates to authenticated;
grant insert (id, program_id, week, day, position, workout_id) on public.program_workout_alternates to authenticated;
grant update (position) on public.program_workout_alternates to authenticated;
grant select, insert, update, delete on public.program_workout_alternates to service_role;

alter table public.program_workout_alternates enable row level security;

create policy program_workout_alternates_select on public.program_workout_alternates for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[]));
create policy program_workout_alternates_insert on public.program_workout_alternates for insert to authenticated
  with check (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    and public.is_library_workout_of(workout_id, workspace_id));
create policy program_workout_alternates_update on public.program_workout_alternates for update to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[]))
  with check (workspace_id = any ((select public.my_coach_workspaces())::uuid[]));
create policy program_workout_alternates_delete on public.program_workout_alternates for delete to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[]));
create policy coach_two_step on public.program_workout_alternates as restrictive for all to authenticated
  using (workspace_id is null or workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id is null or workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));

comment on table public.program_workout_alternates is
  'Library workouts a client may do instead of the planned one on a program day (week, day). Coach-only.';

-- 2. set_program_day_alternates --------------------------------------------------------------------------------------------

-- Replaces the alternates of (week, day) with p_workout_ids, in that order, or of that day in every week of the program
-- when p_every_week. Returns how many rows it wrote. Security invoker: RLS decides (another workspace's program is not
-- found, and only this workspace's library workouts may be alternates).
create function public.set_program_day_alternates(
  p_program_id uuid, p_week smallint, p_day smallint, p_workout_ids uuid[], p_every_week boolean default false
) returns integer
language plpgsql set search_path = '' as $$
declare
  v_weeks smallint;
  v_written integer;
begin
  select p.weeks into v_weeks from public.programs p where p.id = p_program_id;
  if not found then
    raise exception 'Program not found.' using errcode = '42501';
  end if;
  if p_day is null or p_day not between 1 and 7 or p_week is null or p_week not between 1 and v_weeks then
    raise exception 'Pick a day of this program.' using errcode = '22023';
  end if;
  if coalesce(cardinality(p_workout_ids), 0) > 10 then
    raise exception 'A day can have up to 10 alternates.' using errcode = '22023';
  end if;

  delete from public.program_workout_alternates a
  where a.program_id = p_program_id and a.day = p_day and (p_every_week or a.week = p_week);

  insert into public.program_workout_alternates (program_id, week, day, position, workout_id)
  select p_program_id, wk, p_day, (ids.ord - 1)::smallint, ids.id
  from (select distinct on (u.id) u.id, u.ord from unnest(coalesce(p_workout_ids, '{}'::uuid[])) with ordinality as u(id, ord)
        order by u.id, u.ord) ids
  cross join generate_series(case when p_every_week then 1 else p_week end, case when p_every_week then v_weeks else p_week end) as wk
  where ids.id is not null;
  get diagnostics v_written = row_count;
  return v_written;
end;
$$;
revoke execute on function public.set_program_day_alternates(uuid, smallint, smallint, uuid[], boolean) from public, anon;
grant execute on function public.set_program_day_alternates(uuid, smallint, smallint, uuid[], boolean) to authenticated;

-- 3. The switch for all clients, and for new clients ----------------------------------------------------------------------

alter table public.workspaces add column new_clients_can_swap boolean not null default false;
comment on column public.workspaces.new_clients_can_swap is
  'New clients start with "Clients can swap workouts" on (set by set_workout_swap_for_all).';

-- Sets allow_workout_swap for every current client of p_workspace, and (p_new_clients) the default for new clients.
-- Only a coach of the workspace. Returns how many clients it applies to.
create function public.set_workout_swap_for_all(p_workspace uuid, p_on boolean, p_new_clients boolean default false)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
begin
  if p_workspace is null or p_on is null or not public.is_coach_of(p_workspace) then
    raise exception 'Only a coach of this workspace can change this.' using errcode = '42501';
  end if;
  insert into public.client_settings (workspace_id, user_id, allow_workout_swap)
  select m.workspace_id, m.user_id, p_on
  from public.workspace_members m
  where m.workspace_id = p_workspace and m.role = 'client'
  on conflict (workspace_id, user_id) do update set allow_workout_swap = excluded.allow_workout_swap
    where public.client_settings.allow_workout_swap is distinct from excluded.allow_workout_swap;
  select count(*)::integer into v_count from public.workspace_members m
  where m.workspace_id = p_workspace and m.role = 'client';
  if coalesce(p_new_clients, false) then
    update public.workspaces w set new_clients_can_swap = p_on where w.id = p_workspace;
  end if;
  return v_count;
end;
$$;
revoke execute on function public.set_workout_swap_for_all(uuid, boolean, boolean) from public, anon, service_role;
grant execute on function public.set_workout_swap_for_all(uuid, boolean, boolean) to authenticated;

-- A new client of a workspace whose default is on starts with swapping on (a returning client keeps their row).
create function private.client_settings_default_on_join() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.workspaces w where w.id = new.workspace_id and w.new_clients_can_swap) then
    insert into public.client_settings (workspace_id, user_id, allow_workout_swap)
    values (new.workspace_id, new.user_id, true)
    on conflict (workspace_id, user_id) do nothing;
  end if;
  return null;
end;
$$;
revoke execute on function private.client_settings_default_on_join() from public, anon, authenticated, service_role;

create trigger workspace_members_swap_default after insert on public.workspace_members
  for each row when (new.role = 'client') execute function private.client_settings_default_on_join();

-- 4. Alternates as a swap -------------------------------------------------------------------------------------------------

alter table public.planned_swaps drop constraint planned_swaps_source_kind;
alter table public.planned_swaps add constraint planned_swaps_source_kind check (source_kind in ('past', 'coach', 'alternate'));
comment on column public.planned_swaps.source_id is
  'workout_logs.id for ''past'', workouts.id for ''coach'' (the client''s own) and ''alternate'' (a library workout). No foreign key on purpose (no new embed path).';

-- The alternates (library workout ids, in order) for a client's planned program workout: its assignment's program, on
-- the program day it was planned for (planned_on, else scheduled_on). Not the planned workout's own library workout.
create function private.workout_alternate_ids(p_workout_id uuid)
returns table (workout_id uuid, pos smallint)
language sql stable security definer set search_path = '' as $$
  select pa.workout_id, pa.position
  from public.workouts w
  join public.program_assignments a on a.id = w.assignment_id and a.workspace_id = w.workspace_id
  join public.program_workout_alternates pa on pa.program_id = a.program_id
    and pa.week = ((coalesce(w.planned_on, w.scheduled_on) - a.start_date) / 7 + 1)
    and pa.day = ((coalesce(w.planned_on, w.scheduled_on) - a.start_date) % 7 + 1)
  join public.workouts lib on lib.id = pa.workout_id and lib.client_id is null and lib.workspace_id = w.workspace_id
  where w.id = p_workout_id and w.client_id is not null
    and coalesce(w.planned_on, w.scheduled_on) >= a.start_date
    and pa.workout_id is distinct from w.source_workout_id
  order by pa.position, pa.workout_id;
$$;
revoke execute on function private.workout_alternate_ids(uuid) from public, anon, authenticated, service_role;

-- The coach's alternates for the caller's own planned workouts among p_workout_ids (at most 60), planned for their
-- today (a day either way, for time zones), with each one's exercise count. Nothing for anyone else's workouts.
create function public.swap_alternates(p_workout_ids uuid[])
returns table (workout_id uuid, alternate_id uuid, name text, exercise_count integer, "position" smallint)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null or p_workout_ids is null or cardinality(p_workout_ids) > 60 then
    return;
  end if;
  return query
  select w.id, lib.id, lib.name,
    (select count(*)::integer from public.workout_exercises e where e.workout_id = lib.id), alt.pos
  from public.workouts w
  cross join lateral private.workout_alternate_ids(w.id) alt
  join public.workouts lib on lib.id = alt.workout_id
  where w.id = any (p_workout_ids) and w.client_id = v_uid
    and public.is_client_in(w.workspace_id, v_uid)
    and w.scheduled_on between public.client_today(v_uid, w.workspace_id) - 1 and public.client_today(v_uid, w.workspace_id) + 1
  order by w.id, alt.pos, lib.id;
end;
$$;
revoke execute on function public.swap_alternates(uuid[]) from public, anon, service_role;
grant execute on function public.swap_alternates(uuid[]) to authenticated;

-- One alternate as a workout tree (the shape of WORKOUT_TREE_SELECT in packages/shared), for its card and to start it.
-- Only when p_alternate_id is an alternate of the caller's own planned workout p_workout_id, planned for their today (a
-- day either way, as set_planned_swap); null otherwise.
create function public.swap_alternate_workout(p_workout_id uuid, p_alternate_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_tree jsonb;
begin
  if v_uid is null or not exists (
    select 1 from public.workouts w
    where w.id = p_workout_id and w.client_id = v_uid and public.is_client_in(w.workspace_id, v_uid)
      and w.scheduled_on between public.client_today(v_uid, w.workspace_id) - 1 and public.client_today(v_uid, w.workspace_id) + 1
  ) or not exists (select 1 from private.workout_alternate_ids(p_workout_id) a where a.workout_id = p_alternate_id) then
    return null;
  end if;
  select jsonb_build_object('id', w.id, 'name', w.name, 'notes', w.notes, 'client_id', null, 'scheduled_on', null,
    'workout_blocks', coalesce((
      select jsonb_agg(to_jsonb(b) - 'workspace_id' - 'client_id' || jsonb_build_object('workout_exercises', coalesce((
        select jsonb_agg(to_jsonb(e) - 'workspace_id' - 'client_id' || jsonb_build_object(
          'exercises', (select jsonb_build_object('name', x.name, 'tracking_type', x.tracking_type,
              'tracking_type_v2', x.tracking_type_v2, 'per_side', x.per_side)
            from public.exercises x where x.id = e.exercise_id),
          'workout_substitutes', coalesce((
            select jsonb_agg(to_jsonb(s) - 'workspace_id' - 'client_id' || jsonb_build_object(
              'exercises', (select jsonb_build_object('name', x.name, 'tracking_type', x.tracking_type,
                  'tracking_type_v2', x.tracking_type_v2)
                from public.exercises x where x.id = s.exercise_id)) order by s.position)
            from public.workout_substitutes s where s.workout_exercise_id = e.id), '[]'::jsonb),
          'workout_sets', coalesce((
            select jsonb_agg(to_jsonb(t) - 'workspace_id' - 'client_id' order by t.position)
            from public.workout_sets t where t.workout_exercise_id = e.id), '[]'::jsonb)) order by e.position)
        from public.workout_exercises e where e.block_id = b.id), '[]'::jsonb)) order by b.position)
      from public.workout_blocks b where b.workout_id = w.id), '[]'::jsonb))
  into v_tree
  from public.workouts w where w.id = p_alternate_id and w.client_id is null;
  return v_tree;
end;
$$;
revoke execute on function public.swap_alternate_workout(uuid, uuid) from public, anon, service_role;
grant execute on function public.swap_alternate_workout(uuid, uuid) to authenticated;

-- The caller's today as the server counts it (client_today: their time zone), for the phone's "From your program", so
-- the phone and the swap checks agree on the day. Null unless the caller is a client of p_workspace.
create function public.my_client_today(p_workspace uuid) returns date
language sql stable security definer set search_path = '' as $$
  select case when public.is_client_in(p_workspace, (select auth.uid()))
    then public.client_today((select auth.uid()), p_workspace) end;
$$;
revoke execute on function public.my_client_today(uuid) from public, anon, service_role;
grant execute on function public.my_client_today(uuid) to authenticated;

-- 5. The coach's bell ---------------------------------------------------------------------------------------------------

alter table public.coach_notifications
  drop constraint coach_notifications_kind_check,
  drop constraint coach_notifications_one_source,
  add column workout_id uuid references public.workouts on delete cascade,
  add column swap_name text check (char_length(swap_name) <= 200);
alter table public.coach_notifications
  add constraint coach_notifications_kind_check
    check (kind in ('metric_logged', 'metric_changed', 'hand_back_request', 'nutrition_goal_changed', 'workout_swapped')),
  add constraint coach_notifications_one_source check (
    (kind in ('metric_logged', 'metric_changed') and metric_key is not null and value is not null and log_id is null
      and goal_change_id is null and workout_id is null and num_nonnulls(body_metric_id, measurement_id) = 1)
    or (kind = 'hand_back_request' and log_id is not null and metric_key is null and value is null
      and body_metric_id is null and measurement_id is null and goal_change_id is null and workout_id is null)
    or (kind = 'nutrition_goal_changed' and goal_change_id is not null and log_id is null and metric_key is null
      and value is null and body_metric_id is null and measurement_id is null and workout_id is null)
    or (kind = 'workout_swapped' and workout_id is not null and swap_name is not null and log_id is null
      and metric_key is null and value is null and body_metric_id is null and measurement_id is null
      and goal_change_id is null)
  );
create index coach_notifications_workout_idx on public.coach_notifications (workout_id) where workout_id is not null;

-- One unread line per coach (owner or staff) of the workspace for this planned workout; again: new name, to the top.
create function private.notify_coaches_of_swap(p_workspace uuid, p_client uuid, p_workout_id uuid, p_name text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_coach uuid;
begin
  for v_coach in
    select wm.user_id from public.workspace_members wm where wm.workspace_id = p_workspace and wm.role in ('owner', 'staff')
  loop
    update public.coach_notifications n set swap_name = left(p_name, 200), created_at = now()
    where n.recipient_id = v_coach and n.kind = 'workout_swapped' and n.workout_id = p_workout_id and n.read_at is null;
    if not found then
      insert into public.coach_notifications (workspace_id, recipient_id, client_id, kind, workout_id, swap_name)
      values (p_workspace, v_coach, p_client, 'workout_swapped', p_workout_id, left(p_name, 200));
    end if;
  end loop;
end;
$$;
revoke execute on function private.notify_coaches_of_swap(uuid, uuid, uuid, text) from public, anon, authenticated, service_role;

-- set_planned_swap (from 20261202200000): 'alternate' added, the switch checked per kind, and the coach's bell.
create or replace function public.set_planned_swap(p_workout_id uuid, p_source_kind text, p_source_id uuid)
returns public.planned_swaps
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_planned public.workouts%rowtype;
  v_name text;
  v_today date;
  v_allowed boolean;
  v_row public.planned_swaps;
begin
  if v_uid is null then
    raise exception 'Sign in to swap a workout' using errcode = '42501';
  end if;
  if p_source_kind is null or p_source_kind not in ('past', 'coach', 'alternate') or p_source_id is null then
    raise exception 'Choose a workout to swap in' using errcode = '22023';
  end if;

  select * into v_planned from public.workouts w where w.id = p_workout_id;
  if not found or v_planned.client_id is distinct from v_uid
      or not public.is_client_in(v_planned.workspace_id, v_uid) then
    raise exception 'That workout isn''t yours to swap' using errcode = '42501';
  end if;
  -- for share: a coach switching swapping off waits for this swap to be stored, and the trigger then removes it.
  select s.allow_workout_swap into v_allowed from public.client_settings s
  where s.workspace_id = v_planned.workspace_id and s.user_id = v_uid
  for share;
  -- An alternate the coach added for this day needs no switch; anything else does.
  if p_source_kind <> 'alternate' and v_allowed is not true then
    raise exception 'Your coach hasn''t turned on swapping' using errcode = '42501';
  end if;
  v_today := public.client_today(v_uid, v_planned.workspace_id);
  if v_planned.scheduled_on not between v_today - 1 and v_today + 1 then
    raise exception 'Only today''s workout can be swapped' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.workout_logs l
    where (l.workout_id = p_workout_id or l.replaces_workout_id = p_workout_id) and l.status <> 'discarded'
  ) then
    raise exception 'This workout was already started or swapped' using errcode = '22023';
  end if;

  if p_source_kind = 'past' then
    select l.name into v_name from public.workout_logs l
    where l.id = p_source_id and l.client_id = v_uid and l.workspace_id = v_planned.workspace_id
      and l.status = 'completed';
  elsif p_source_kind = 'coach' then
    if p_source_id = p_workout_id then
      raise exception 'A workout can''t be swapped for itself' using errcode = '22023';
    end if;
    select w.name into v_name from public.workouts w
    where w.id = p_source_id and w.client_id = v_uid and w.workspace_id = v_planned.workspace_id;
  else
    select w.name into v_name from public.workouts w
    where w.id = p_source_id and w.client_id is null and w.workspace_id = v_planned.workspace_id
      and exists (select 1 from private.workout_alternate_ids(p_workout_id) a where a.workout_id = p_source_id);
  end if;
  if v_name is null then
    raise exception 'That workout isn''t yours to swap in' using errcode = '42501';
  end if;

  insert into public.planned_swaps (workout_id, workspace_id, client_id, source_kind, source_id, name)
  values (p_workout_id, v_planned.workspace_id, v_uid, p_source_kind, p_source_id, v_name)
  on conflict (workout_id) do update
    set workspace_id = excluded.workspace_id, client_id = excluded.client_id, source_kind = excluded.source_kind,
      source_id = excluded.source_id, name = excluded.name
  returning * into v_row;

  perform private.notify_coaches_of_swap(v_planned.workspace_id, v_uid, p_workout_id, v_name);
  return v_row;
end;
$$;
revoke execute on function public.set_planned_swap(uuid, text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.set_planned_swap(uuid, text, uuid) to authenticated;

-- clear_planned_swap (from 20261202200000): Undo also takes the swap's unread line out of the coach's bell.
create or replace function public.clear_planned_swap(p_workout_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in to undo a swap' using errcode = '42501';
  end if;
  delete from public.planned_swaps s where s.workout_id = p_workout_id and s.client_id = (select auth.uid());
  if found then
    delete from public.coach_notifications n
    where n.kind = 'workout_swapped' and n.workout_id = p_workout_id and n.client_id = (select auth.uid())
      and n.read_at is null;
  end if;
end;
$$;
revoke execute on function public.clear_planned_swap(uuid) from public, anon, authenticated, service_role;
grant execute on function public.clear_planned_swap(uuid) to authenticated;

-- Swapping switched off: the client's planned swaps that needed it go, with their unread bell lines; alternate swaps
-- stay.
create or replace function private.drop_planned_swaps_when_off() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  with dropped as (
    delete from public.planned_swaps s
    where s.workspace_id = new.workspace_id and s.client_id = new.user_id and s.source_kind <> 'alternate'
    returning s.workout_id
  )
  delete from public.coach_notifications n
  where n.kind = 'workout_swapped' and n.read_at is null and n.workout_id in (select d.workout_id from dropped d);
  return null;
end;
$$;

-- 1. An alternate removed (by the coach, or its library workout deleted): a planned swap to it that is no longer an
-- alternate of its day goes, with its unread bell line, so today's card falls back to the planned workout. Deferred to
-- the end of the transaction, so set_program_day_alternates' delete-then-insert of the same alternates keeps them.
create function private.drop_swaps_of_removed_alternate() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  with dropped as (
    delete from public.planned_swaps s
    where s.source_kind = 'alternate' and s.source_id = old.workout_id and s.workspace_id = old.workspace_id
      and not exists (select 1 from private.workout_alternate_ids(s.workout_id) a where a.workout_id = s.source_id)
    returning s.workout_id
  )
  delete from public.coach_notifications n
  where n.kind = 'workout_swapped' and n.read_at is null and n.workout_id in (select d.workout_id from dropped d);
  return null;
end;
$$;
revoke execute on function private.drop_swaps_of_removed_alternate() from public, anon, authenticated, service_role;

create constraint trigger program_workout_alternates_drop_swaps after delete on public.program_workout_alternates
  deferrable initially deferred
  for each row execute function private.drop_swaps_of_removed_alternate();

-- 6. apply_log_swap (from 20261129100000): an alternate swap is kept with the switch off. -----------------------------------

create or replace function private.apply_log_swap(p_log_id uuid, p_client uuid, p_swap jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_log public.workout_logs%rowtype;
  v_target uuid;
  v_kind text;
  v_ok boolean := false;
begin
  select * into v_log from public.workout_logs l where l.id = p_log_id and l.client_id = p_client;
  if not found then
    return;
  end if;
  if jsonb_typeof(p_swap) = 'object' and jsonb_typeof(p_swap -> 'replacesWorkoutId') = 'string'
      and public.uuid_text_ok(p_swap ->> 'replacesWorkoutId') and p_swap ->> 'kind' in ('past', 'own') then
    v_target := (p_swap ->> 'replacesWorkoutId')::uuid;
    v_kind := p_swap ->> 'kind';
  end if;
  -- The same swap as stored stays, whatever today is now.
  if v_target is not null and v_target = v_log.replaces_workout_id and v_kind = v_log.swap_kind then
    return;
  end if;
  if v_target is not null and v_log.workout_id is null then
    v_ok := exists (
      select 1 from public.workouts w
      where w.id = v_target and w.client_id = p_client and w.workspace_id = v_log.workspace_id
        and w.scheduled_on between public.client_today(p_client, v_log.workspace_id) - 1
          and public.client_today(p_client, v_log.workspace_id) + 1
    ) and (
      exists (
        select 1 from public.client_settings s
        where s.workspace_id = v_log.workspace_id and s.user_id = p_client and s.allow_workout_swap
      )
      -- The coach's alternate for that day, chosen through set_planned_swap (which checked it), done as written: the
      -- log's exercises come from that alternate (planned_workout_exercise_id points into it), not any other workout.
      or v_kind = 'past' and exists (
        select 1 from public.planned_swaps ps
        join public.log_blocks lb on lb.log_id = p_log_id
        join public.log_exercises le on le.block_id = lb.id
        join public.workout_exercises we on we.id = le.planned_workout_exercise_id
        where ps.workout_id = v_target and ps.client_id = p_client and ps.source_kind = 'alternate'
          and we.workout_id = ps.source_id
      )
    );
  end if;
  update public.workout_logs l
  set replaces_workout_id = case when v_ok then v_target end, swap_kind = case when v_ok then v_kind end
  where l.id = p_log_id
    and (l.replaces_workout_id, l.swap_kind) is distinct from (case when v_ok then v_target end, case when v_ok then v_kind end);
end;
$$;

-- 7. duplicate_program (from 20261106002000) copies the alternates too. -----------------------------------------------------

create or replace function public.duplicate_program(p_new_id uuid, p_program_id uuid, p_name text) returns uuid
language plpgsql set search_path = '' as $$
begin
  insert into public.programs (id, workspace_id, name, description, weeks)
  select p_new_id, p.workspace_id, btrim(p_name), p.description, p.weeks
  from public.programs p
  where p.id = p_program_id;
  if not found then
    raise exception 'Program not found.' using errcode = '42501';
  end if;
  -- workspace_id comes from the new program (trigger inherit_program_owner).
  insert into public.program_workouts (id, program_id, week, day, position, workout_id)
  select gen_random_uuid(), p_new_id, pw.week, pw.day, pw.position, pw.workout_id
  from public.program_workouts pw
  where pw.program_id = p_program_id;
  insert into public.program_workout_alternates (program_id, week, day, position, workout_id)
  select p_new_id, pa.week, pa.day, pa.position, pa.workout_id
  from public.program_workout_alternates pa
  where pa.program_id = p_program_id;
  return p_new_id;
end;
$$;
