-- Swap today's workout without starting it (head coach's request, 2026-12-02; spec
-- docs/superpowers/specs/2026-12-02-swap-without-start-design.md). Builds on 20261129100000_workout_swap.sql.
--
-- Picking a workout in "Swap today's workout" no longer starts it: it only changes what today's card shows. The choice
-- is stored here at once, so the coach site shows "Swapped A for B" before the client trains, and it survives a
-- reinstall or a second device. When the client then starts and saves it, the log records the swap as before
-- (workout_logs.replaces_workout_id + swap_kind); this table only holds the swap not done yet.
--
-- planned_swaps: one row per planned workout swapped (workout_id is the key: a swap is for one planned workout on one
-- day). source_kind 'past' = a completed log of the client's (source_id = workout_logs.id), 'coach' = a workout from
-- their coach (source_id = workouts.id). source_id has no foreign key on purpose, like replaces_workout_id: no new
-- embed path between workouts and workout_logs. name is the chosen workout's name, copied when the swap is made.
--
--   the client                 reads their own rows while they are a client (my_client_workspaces); writes only
--                              through set_planned_swap / clear_planned_swap, never directly.
--   the client's coach         reads them (my_coach_workspaces); never writes.
-- (The once-per-query set helpers of 20261130010000_rls_helpers_once_per_query.sql, as client_settings now uses.)
--   everyone else              nothing: other clients, other workspaces' coaches, anon.
--
-- set_planned_swap refuses (42501 not yours / not allowed, 22023 wrong day or state) unless the workout is the caller's
-- own planned workout, in a workspace they are a client of, planned for their today (a day either way, for time
-- zones), their coach allows swapping, and it was neither started nor already swapped (no non-discarded log of it, and
-- no non-discarded log done instead of it). The source must be the caller's own completed log, or own workout other
-- than this one, in the same workspace.
--
-- The coach switching swapping off removes that client's planned swaps in that workspace, and moving a planned workout
-- to another day (or client) removes its planned swap.
--
-- Older builds never read this table or call these functions; they keep today's behaviour.

create table public.planned_swaps (
  workout_id uuid primary key references public.workouts on delete cascade,
  workspace_id uuid not null references public.workspaces on delete cascade,
  client_id uuid not null references auth.users on delete cascade,
  source_kind text not null constraint planned_swaps_source_kind check (source_kind in ('past', 'coach')),
  source_id uuid not null,
  name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index planned_swaps_client_id_idx on public.planned_swaps (client_id);
create index planned_swaps_workspace_id_idx on public.planned_swaps (workspace_id);

create trigger planned_swaps_touch before update on public.planned_swaps
  for each row execute function public.touch_updated_at();

revoke all on table public.planned_swaps from anon, authenticated, service_role;
grant select on public.planned_swaps to authenticated;
grant select, insert, update, delete on public.planned_swaps to service_role;

alter table public.planned_swaps enable row level security;

create policy planned_swaps_select on public.planned_swaps for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or (client_id = (select auth.uid()) and workspace_id = any ((select public.my_client_workspaces())::uuid[])));
-- Coach two-step (20261121010000_coach_db_enforcement.sql), like every other table with a workspace_id.
create policy coach_two_step on public.planned_swaps as restrictive for all to authenticated
  using (workspace_id is null or workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id is null or workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));

comment on table public.planned_swaps is
  'A swap the client chose for a planned workout (workout_id) and hasn''t done yet. Written only by set_planned_swap / clear_planned_swap.';
comment on column public.planned_swaps.source_id is
  'workout_logs.id for ''past'', workouts.id for ''coach''. No foreign key on purpose (no new embed path).';

-- set_planned_swap ---------------------------------------------------------------------------------------------------

create function public.set_planned_swap(p_workout_id uuid, p_source_kind text, p_source_id uuid)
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
  if p_source_kind is null or p_source_kind not in ('past', 'coach') or p_source_id is null then
    raise exception 'Choose a workout to swap in' using errcode = '22023';
  end if;

  select * into v_planned from public.workouts w where w.id = p_workout_id;
  if not found or v_planned.client_id is distinct from v_uid
      or not public.is_client_in(v_planned.workspace_id, v_uid) then
    raise exception 'That workout isn''t yours to swap' using errcode = '42501';
  end if;
  -- for share: a coach switching swapping off waits for this swap to be stored, and the trigger below then removes it.
  select s.allow_workout_swap into v_allowed from public.client_settings s
  where s.workspace_id = v_planned.workspace_id and s.user_id = v_uid
  for share;
  if v_allowed is not true then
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
  else
    if p_source_id = p_workout_id then
      raise exception 'A workout can''t be swapped for itself' using errcode = '22023';
    end if;
    select w.name into v_name from public.workouts w
    where w.id = p_source_id and w.client_id = v_uid and w.workspace_id = v_planned.workspace_id;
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
  return v_row;
end;
$$;
revoke execute on function public.set_planned_swap(uuid, text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.set_planned_swap(uuid, text, uuid) to authenticated;

-- clear_planned_swap: removes the caller's own swap of that workout (undo); a no-op when there is none. ---------------

create function public.clear_planned_swap(p_workout_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in to undo a swap' using errcode = '42501';
  end if;
  delete from public.planned_swaps s where s.workout_id = p_workout_id and s.client_id = (select auth.uid());
end;
$$;
revoke execute on function public.clear_planned_swap(uuid) from public, anon, authenticated, service_role;
grant execute on function public.clear_planned_swap(uuid) to authenticated;

-- Swapping switched off: the client's planned swaps in that workspace go. ----------------------------------------------

create function private.drop_planned_swaps_when_off() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.planned_swaps s where s.workspace_id = new.workspace_id and s.client_id = new.user_id;
  return null;
end;
$$;
revoke execute on function private.drop_planned_swaps_when_off() from public, anon, authenticated, service_role;

create trigger client_settings_drop_planned_swaps after update of allow_workout_swap on public.client_settings
  for each row when (old.allow_workout_swap and not new.allow_workout_swap)
  execute function private.drop_planned_swaps_when_off();

-- The planned workout moved to another day (or client): its planned swap goes. A swap is for one planned workout on one
-- day, so it must not follow the workout to a new day (the coach's "Move" on the calendar changes scheduled_on).
-- --------------------------------------------------------------------------------------------------------------------

create function private.drop_planned_swap_when_moved() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.planned_swaps s where s.workout_id = new.id;
  return null;
end;
$$;
revoke execute on function private.drop_planned_swap_when_moved() from public, anon, authenticated, service_role;

create trigger workouts_drop_planned_swap after update of scheduled_on, client_id on public.workouts
  for each row when (old.scheduled_on is distinct from new.scheduled_on or old.client_id is distinct from new.client_id)
  execute function private.drop_planned_swap_when_moved();
