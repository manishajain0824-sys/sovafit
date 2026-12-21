-- Food notes, nutrition screen 4 (plan: docs/superpowers/plans/2026-12-20-food-notes.md). Additive only; deploy BEFORE
-- the app / web change that reads it.
--
--   client_food_notes        one row per (workspace, client): the client's diet, foods they can't eat or would leave out,
--                            proteins and meals they enjoy (fixed keys), up to 5 own items for diet / can't eat / leave
--                            out, and the weeknight cooking time. Allergy answers are health information, so the access
--                            follows client_flags: the client writes only through save_my_food_notes /
--                            clear_my_food_notes, the workspace's coaches (owner and staff, two-step) only read and mark
--                            the notes seen. Nobody writes the table directly. Not in supabase_realtime.
--   leave trigger            a client leaving the workspace takes their notes with them (a re-invite starts empty).
--
-- The allowed keys and the own-item limits are mirrored in packages/shared (food notes, App PR) with a comment in both
-- places. Adding a key later needs a migration that extends the CHECK below and the shared list together.
--
-- $0: one small row per client; no cron, no Edge Function, no storage.

set local lock_timeout = '5s';

-- 1. Helpers for the checks (immutable, not callable by users) -------------------------------------------------------

-- Fixed keys: no nulls, no duplicates (each column's CHECK also limits the values to its list).
create function private.food_note_keys_ok(p text[]) returns boolean
language sql immutable set search_path = '' as $$
  select p is not null and array_position(p, null) is null
    and (select count(distinct x) from unnest(p) x) = cardinality(p);
$$;

-- The client's own words: at most 5 (FOOD_NOTE_OWN_MAX), each trimmed, 1-40 characters (FOOD_NOTE_OWN_LENGTH), no
-- control characters, no case-insensitive duplicates.
create function private.food_note_own_ok(p text[]) returns boolean
language sql immutable set search_path = '' as $$
  select p is not null and cardinality(p) <= 5 and array_position(p, null) is null
    and not exists (
      select 1 from unnest(p) x
      where x <> pg_catalog.btrim(x) or pg_catalog.char_length(x) not between 1 and 40 or x ~ '[[:cntrl:]]')
    and (select count(distinct pg_catalog.lower(x)) from unnest(p) x) = cardinality(p);
$$;

revoke execute on function private.food_note_keys_ok(text[]), private.food_note_own_ok(text[]) from public, anon, authenticated;

-- 2. Table -------------------------------------------------------------------------------------------------------------

create table public.client_food_notes (
  workspace_id uuid not null references public.workspaces on delete cascade,
  client_id uuid not null references auth.users on delete cascade,
  diet text[] not null default '{}'
    check (private.food_note_keys_ok(diet) and diet <@ array['vegetarian', 'vegan', 'jain', 'halal']::text[]),
  cannot_eat text[] not null default '{}'
    check (private.food_note_keys_ok(cannot_eat) and cannot_eat <@ array['peanuts', 'tree_nuts', 'fish', 'shellfish', 'soy',
      'eggs', 'dairy', 'gluten', 'sesame', 'pork', 'beef', 'lamb', 'chicken']::text[]),
  leave_out text[] not null default '{}'
    check (private.food_note_keys_ok(leave_out) and leave_out <@ array['mushrooms', 'onion_garlic', 'spicy', 'olives']::text[]),
  like_proteins text[] not null default '{}'
    check (private.food_note_keys_ok(like_proteins) and like_proteins <@ array['chicken', 'eggs', 'fish', 'beef', 'tofu',
      'beans_lentils', 'yogurt_cheese', 'nuts_seeds']::text[]),
  like_meals text[] not null default '{}'
    check (private.food_note_keys_ok(like_meals) and like_meals <@ array['rice_dishes', 'noodles_pasta', 'wraps_sandwiches',
      'salads', 'soups_stews', 'stir_fries', 'grills_roasts', 'smoothies']::text[]),
  diet_own text[] not null default '{}' check (private.food_note_own_ok(diet_own)),
  cannot_eat_own text[] not null default '{}' check (private.food_note_own_ok(cannot_eat_own)),
  leave_out_own text[] not null default '{}' check (private.food_note_own_ok(leave_out_own)),
  -- 45 = "45 min +"; null = not answered.
  weeknight_minutes smallint check (weeknight_minutes in (15, 30, 45)),
  updated_at timestamptz not null default now(),
  coach_seen_at timestamptz,
  primary key (workspace_id, client_id)
);
create index client_food_notes_client_idx on public.client_food_notes (client_id);
-- Home > Needs attention: the workspace's notes the coach hasn't opened yet.
create index client_food_notes_unseen_idx on public.client_food_notes (workspace_id, updated_at desc)
  where coach_seen_at is null;

-- service_role is revoked on purpose: no server code, Edge Function or cron reads or writes food notes. Cascades and the
-- leave trigger (security definer, owner rights) still delete rows. A later feature that needs server access adds a
-- narrow grant in its own migration.
revoke all on table public.client_food_notes from public, anon, authenticated, service_role;
grant select on table public.client_food_notes to authenticated;

alter table public.client_food_notes enable row level security;
-- The client (while a client there, not paused) and the workspace's coaches, while the person is still a client of it.
-- The coach branch is a plain exists on workspace_members (not is_client_in): it hides a past client's notes even if a
-- row were left behind, needs no extra definer call per row, and keeps showing a paused client's notes to the coach.
create policy client_food_notes_select on public.client_food_notes for select to authenticated
  using (
    (client_id = (select auth.uid()) and workspace_id = any ((select public.my_client_workspaces())::uuid[]))
    or (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
      and exists (
        select 1 from public.workspace_members m
        where m.workspace_id = client_food_notes.workspace_id and m.user_id = client_food_notes.client_id
          and m.role = 'client'))
  );
create policy coach_two_step on public.client_food_notes as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));

-- 3. Client functions --------------------------------------------------------------------------------------------------

-- Saves the caller's own notes (no client id parameter). Own items are trimmed and de-duplicated (case-insensitive,
-- first spelling kept). Everything empty and no time deletes the row instead. Every save resets coach_seen_at.
-- Refuses: 42501 not signed in / not a client of the workspace; PT429 client_paused (from is_client_in) for a paused
-- client; 22023 (hint bad_food_notes) an unknown or duplicate key, a null, more than 5 own items, an own item blank,
-- over 40 characters or with a control character, a time other than 15 / 30 / 45.
create function public.save_my_food_notes(
  p_workspace_id uuid, p_diet text[], p_diet_own text[], p_cannot_eat text[], p_cannot_eat_own text[],
  p_leave_out text[], p_leave_out_own text[], p_like_proteins text[], p_like_meals text[], p_weeknight_minutes int
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_diet text[] := coalesce(p_diet, '{}');
  v_cannot text[] := coalesce(p_cannot_eat, '{}');
  v_leave text[] := coalesce(p_leave_out, '{}');
  v_proteins text[] := coalesce(p_like_proteins, '{}');
  v_meals text[] := coalesce(p_like_meals, '{}');
  v_diet_own text[];
  v_cannot_own text[];
  v_leave_own text[];
begin
  if v_uid is null or p_workspace_id is null or not public.is_client_in(p_workspace_id, v_uid) then
    raise exception 'You cannot save food notes here.' using errcode = '42501';
  end if;
  if p_weeknight_minutes is not null and p_weeknight_minutes not in (15, 30, 45) then
    raise exception 'The weeknight time must be 15, 30 or 45 minutes.' using errcode = '22023', hint = 'bad_food_notes';
  end if;
  if array_position(p_diet_own, null) is not null or array_position(p_cannot_eat_own, null) is not null
     or array_position(p_leave_out_own, null) is not null then
    raise exception 'The food notes are not valid.' using errcode = '22023', hint = 'bad_food_notes';
  end if;

  -- Trim, then keep the first spelling of each item (case-insensitive), in the order typed.
  select coalesce(array_agg(t.x order by t.n), '{}') into v_diet_own from (
    select distinct on (pg_catalog.lower(pg_catalog.btrim(u.x))) pg_catalog.btrim(u.x) as x, u.n
    from unnest(coalesce(p_diet_own, '{}')) with ordinality u(x, n)
    order by pg_catalog.lower(pg_catalog.btrim(u.x)), u.n) t;
  select coalesce(array_agg(t.x order by t.n), '{}') into v_cannot_own from (
    select distinct on (pg_catalog.lower(pg_catalog.btrim(u.x))) pg_catalog.btrim(u.x) as x, u.n
    from unnest(coalesce(p_cannot_eat_own, '{}')) with ordinality u(x, n)
    order by pg_catalog.lower(pg_catalog.btrim(u.x)), u.n) t;
  select coalesce(array_agg(t.x order by t.n), '{}') into v_leave_own from (
    select distinct on (pg_catalog.lower(pg_catalog.btrim(u.x))) pg_catalog.btrim(u.x) as x, u.n
    from unnest(coalesce(p_leave_out_own, '{}')) with ordinality u(x, n)
    order by pg_catalog.lower(pg_catalog.btrim(u.x)), u.n) t;

  if cardinality(v_diet) = 0 and cardinality(v_diet_own) = 0 and cardinality(v_cannot) = 0 and cardinality(v_cannot_own) = 0
     and cardinality(v_leave) = 0 and cardinality(v_leave_own) = 0 and cardinality(v_proteins) = 0
     and cardinality(v_meals) = 0 and p_weeknight_minutes is null then
    delete from public.client_food_notes where workspace_id = p_workspace_id and client_id = v_uid;
    return;
  end if;

  -- The table's CHECKs are the one list of allowed keys and limits; a violation becomes the client-facing 22023.
  begin
    insert into public.client_food_notes (workspace_id, client_id, diet, diet_own, cannot_eat, cannot_eat_own, leave_out,
      leave_out_own, like_proteins, like_meals, weeknight_minutes, updated_at, coach_seen_at)
    values (p_workspace_id, v_uid, v_diet, v_diet_own, v_cannot, v_cannot_own, v_leave, v_leave_own, v_proteins, v_meals,
      p_weeknight_minutes::smallint, now(), null)
    on conflict (workspace_id, client_id) do update
      set diet = excluded.diet, diet_own = excluded.diet_own, cannot_eat = excluded.cannot_eat,
        cannot_eat_own = excluded.cannot_eat_own, leave_out = excluded.leave_out, leave_out_own = excluded.leave_out_own,
        like_proteins = excluded.like_proteins, like_meals = excluded.like_meals,
        weeknight_minutes = excluded.weeknight_minutes, updated_at = now(), coach_seen_at = null;
  exception when check_violation then
    raise exception 'The food notes are not valid.' using errcode = '22023', hint = 'bad_food_notes';
  end;
end;
$$;
revoke execute on function public.save_my_food_notes(uuid, text[], text[], text[], text[], text[], text[], text[], text[], int)
  from public, anon;
grant execute on function public.save_my_food_notes(uuid, text[], text[], text[], text[], text[], text[], text[], text[], int)
  to authenticated;

-- Deletes the caller's own notes. Refuses like the save (42501, or PT429 client_paused).
create function public.clear_my_food_notes(p_workspace_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null or p_workspace_id is null or not public.is_client_in(p_workspace_id, v_uid) then
    raise exception 'You cannot clear food notes here.' using errcode = '42501';
  end if;
  delete from public.client_food_notes where workspace_id = p_workspace_id and client_id = v_uid;
end;
$$;
revoke execute on function public.clear_my_food_notes(uuid) from public, anon;
grant execute on function public.clear_my_food_notes(uuid) to authenticated;

-- 4. Coach: mark seen --------------------------------------------------------------------------------------------------

-- The only way coach_seen_at changes besides a save resetting it. A coach (owner or staff, two-step) of the workspace,
-- for a current client of it (a paused one too). Refuses 42501 otherwise. No row: nothing happens.
create function public.mark_food_notes_seen(p_workspace_id uuid, p_client_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or p_workspace_id is null or p_client_id is null
     or not public.is_coach_of(p_workspace_id)
     or p_workspace_id = any ((select public.coach_locked_workspaces())::uuid[])
     or not public.is_client_in(p_workspace_id, p_client_id) then
    raise exception 'You cannot open this client''s food notes.' using errcode = '42501';
  end if;
  update public.client_food_notes set coach_seen_at = now()
  where workspace_id = p_workspace_id and client_id = p_client_id;
end;
$$;
revoke execute on function public.mark_food_notes_seen(uuid, uuid) from public, anon;
grant execute on function public.mark_food_notes_seen(uuid, uuid) to authenticated;

-- 5. Leaving -----------------------------------------------------------------------------------------------------------

-- A client leaving the workspace takes their notes with them, and so does a membership that stops being that client's
-- (role changed from client, e.g. to staff, or the row moved to another user / workspace): no hidden row is left behind.
-- Account and workspace deletion remove rows by cascade.
create function private.client_food_notes_member_left() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.client_food_notes n where n.workspace_id = old.workspace_id and n.client_id = old.user_id;
  return null;
end;
$$;
revoke execute on function private.client_food_notes_member_left() from public, anon, authenticated;

create trigger workspace_members_food_notes_left after delete on public.workspace_members
  for each row when (old.role = 'client') execute function private.client_food_notes_member_left();
create trigger workspace_members_food_notes_role_changed after update on public.workspace_members
  for each row when (old.role = 'client'
    and (new.role, new.workspace_id, new.user_id) is distinct from (old.role, old.workspace_id, old.user_id))
  execute function private.client_food_notes_member_left();
