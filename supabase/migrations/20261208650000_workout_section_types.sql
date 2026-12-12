-- Section types: the coach chooses what the workout builder's "+ Section" menu offers (coach feedback #9, 8 Dec 2026:
-- "Need to be able to add new section types and be able to edit which ones show up here").
--
-- 1. workout_section_types: one row per workspace (a workspace setting, shared by its coaches).
--      names   every section type, in the menu's order (the coach adds, renames and reorders them).
--      hidden  the types switched off: kept in the list but not shown in the menu.
--    No row = the built-in five (Warm-Up, Core, Main, Finisher, Cool-down), all shown: nothing changes for anyone
--    until a coach edits the list. A workout keeps the section names it was built with (they are copied into the
--    workout), so renaming, hiding or removing a type never changes a saved workout.
-- 2. Names: 1 to 40 characters with no spaces at either end (WorkoutSectionDoc's limit), at most 20, none twice
--    (case doesn't count). hidden is a subset of names. Checked by public.section_type_names_valid (a check constraint
--    runs as the writer, so the function is public and granted).
-- 3. Access
--      coaches of the workspace  read and write its row (my_coach_workspaces: a session the coach website vouched
--                                for), plus the coach_two_step restrictive policy.
--      everyone else             nothing: clients, other workspaces, anon.
--    Writes go through save_workout_section_types (security invoker: RLS and the column grants apply).
-- 4. Deleting the workspace deletes the row (admin_coach_delete: workspace_id cascades). No user column, so account
--    deletion has nothing to clear here.

set local lock_timeout = '5s';

create function public.section_type_names_valid(p_names text[]) returns boolean
language sql immutable set search_path = '' as $$
  select p_names is not null
    and cardinality(p_names) <= 20
    and array_position(p_names, null) is null
    and not exists (
      select 1 from unnest(p_names) as n
      where char_length(n) < 1 or char_length(n) > 40 or n <> btrim(n)
    )
    and (select count(distinct lower(n)) from unnest(p_names) as n) = cardinality(p_names);
$$;
revoke execute on function public.section_type_names_valid(text[]) from public, anon;
grant execute on function public.section_type_names_valid(text[]) to authenticated, service_role;

create table public.workout_section_types (
  workspace_id uuid primary key references public.workspaces on delete cascade,
  names text[] not null check (public.section_type_names_valid(names)),
  hidden text[] not null default '{}' check (array_position(hidden, null) is null),
  updated_at timestamptz not null default now(),
  constraint workout_section_types_hidden_known check (hidden <@ names)
);

revoke all on table public.workout_section_types from anon, authenticated, service_role;
grant select, delete on public.workout_section_types to authenticated;
grant insert (workspace_id, names, hidden) on public.workout_section_types to authenticated;
grant update (names, hidden, updated_at) on public.workout_section_types to authenticated;
grant select, insert, update, delete on public.workout_section_types to service_role;

alter table public.workout_section_types enable row level security;

create policy workout_section_types_select on public.workout_section_types for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[]));
create policy workout_section_types_insert on public.workout_section_types for insert to authenticated
  with check (workspace_id = any ((select public.my_coach_workspaces())::uuid[]));
create policy workout_section_types_update on public.workout_section_types for update to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[]))
  with check (workspace_id = any ((select public.my_coach_workspaces())::uuid[]));
create policy workout_section_types_delete on public.workout_section_types for delete to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[]));
-- Coach two-step (20261121010000_coach_db_enforcement.sql), like every other table with a workspace_id.
create policy coach_two_step on public.workout_section_types as restrictive for all to authenticated
  using (workspace_id is null or workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id is null or workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));

-- Save the whole list in one call (insert or replace). Security invoker: only a coach of p_workspace gets past RLS
-- (42501 otherwise); a bad list fails its checks (23514).
create function public.save_workout_section_types(p_workspace uuid, p_names text[], p_hidden text[]) returns void
language sql security invoker set search_path = '' as $$
  insert into public.workout_section_types (workspace_id, names, hidden)
  values (p_workspace, p_names, coalesce(p_hidden, '{}'))
  on conflict (workspace_id) do update set
    names = excluded.names, hidden = excluded.hidden, updated_at = now();
$$;
revoke execute on function public.save_workout_section_types(uuid, text[], text[]) from public, anon;
grant execute on function public.save_workout_section_types(uuid, text[], text[]) to authenticated, service_role;
