-- One recipe list, database part (sovafit-ops/feedback/2026-12-29-one-recipe-list/FABLE-CHECK.md, sections 1, 6, 7).
-- Additive only: nothing is moved, dropped or renamed (old phone builds read coach_meals, coach_meal_log_counts,
-- coach-meal-photos, recipes and recipe_shares directly).
--
--  audience       new column on recipes and coach_meals: 'picked' (only clients with a share row) or 'all' (every
--                 current client of the workspace, new ones too). Defaults equal today's rule: Meals 'all', recipes
--                 'picked'. So with no change by a coach, every client sees exactly what they saw before.
--  shared_all_at  when the item was last set to all clients (the client's "new recipes" line; a share row has its own
--                 created_at). Null for every existing row, so no existing Meal or recipe "rings" anyone.
--  coach_meal_shares  which clients see a 'picked' Meal (same shape as recipe_shares).
--
-- "Can this client see / use it" learns audience in every place it is written: the recipes_select policy,
-- private.recipe_usable_by, public.meal_plan_recipe_book, the coach_meals_select policy and can_access_coach_meal_photo
-- (a Meal photo now follows its Meal, as recipe photos already do). "All clients" = current clients
-- (workspace_members.role = 'client'), exactly as Meals work today; a removed client sees nothing.
--
-- No write grant on the new table or columns: set_recipe_audience, set_coach_meal_audience, share_coach_meal,
-- unshare_coach_meal and share_recipes_and_meals (SECURITY DEFINER, empty search_path) do every change. The restrictive
-- coach_two_step policy does not apply inside a definer function; each checks public.is_coach_of, which includes the
-- two-step (secure session) check. Sharing several (share_recipes_and_meals) only ADDS: it never narrows an item or
-- removes a share.
--
-- Assigning a meal plan (or changing a day of it) shares the plan's Meals with the client (trigger), as plans already
-- share their recipes, so a narrowed Meal in a plan keeps its ingredients for the client's shopping list. Running plans
-- are backfilled the same way (new share rows only; with audience 'all' they change nothing anyone sees).
--
-- Deploy BEFORE the web and phone changes that use it. Free tier ($0): a share row is ~0.1 KB; no cron, push, bucket,
-- edge function or API.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------------------------------------------
-- Constant defaults: no table rewrite, existing rows get the default at once.
alter table public.recipes add column audience text not null default 'picked'
  constraint recipes_audience_check check (audience in ('picked', 'all'));
alter table public.recipes add column shared_all_at timestamptz;
-- A client's own recipe is never given to other clients.
alter table public.recipes add constraint recipes_audience_coach_only check (audience = 'picked' or owner_role = 'coach');

alter table public.coach_meals add column audience text not null default 'all'
  constraint coach_meals_audience_check check (audience in ('picked', 'all'));
alter table public.coach_meals add column shared_all_at timestamptz;

-- ---------------------------------------------------------------------------------------------------------------
-- coach_meal_shares
-- ---------------------------------------------------------------------------------------------------------------
create table public.coach_meal_shares (
  coach_meal_id uuid not null,
  workspace_id uuid not null references public.workspaces on delete cascade,
  client_id uuid not null references auth.users on delete cascade,
  shared_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now(),
  primary key (coach_meal_id, client_id),
  -- Same workspace as the Meal.
  foreign key (workspace_id, coach_meal_id) references public.coach_meals (workspace_id, id) on delete cascade
);
create index coach_meal_shares_meal_idx on public.coach_meal_shares (workspace_id, coach_meal_id);
create index coach_meal_shares_client_idx on public.coach_meal_shares (client_id, workspace_id);
create index coach_meal_shares_shared_by_idx on public.coach_meal_shares (shared_by);

revoke all on table public.coach_meal_shares from anon, authenticated, service_role;
grant select on public.coach_meal_shares to authenticated, service_role;
alter table public.coach_meal_shares enable row level security;

-- The coach sees the workspace's shares; a current client sees only their own.
create policy coach_meal_shares_select on public.coach_meal_shares for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or (client_id = (select auth.uid()) and workspace_id = any ((select public.my_client_workspaces())::uuid[])));
create policy coach_two_step on public.coach_meal_shares as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));

-- ---------------------------------------------------------------------------------------------------------------
-- Who sees what (every place the rule is written)
-- ---------------------------------------------------------------------------------------------------------------
-- As in 20261218450000_n2_recipes.sql, plus audience = 'all'.
alter policy recipes_select on public.recipes
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or (deleted_at is null and workspace_id = any ((select public.my_client_workspaces())::uuid[])
      and ((owner_role = 'client' and owner_id = (select auth.uid()))
        or (owner_role = 'coach' and (audience = 'all' or exists (select 1 from public.recipe_shares s
          where s.recipe_id = recipes.id and s.client_id = (select auth.uid())))))));

-- As in 20261218450000_n2_recipes.sql, plus audience = 'all'. (Membership itself is checked by the caller.)
create or replace function private.recipe_usable_by(p_recipe public.recipes, p_ws uuid, p_uid uuid) returns boolean
language sql stable set search_path = '' as $$
  select p_recipe.id is not null and p_recipe.workspace_id = p_ws and p_recipe.deleted_at is null
    and ((p_recipe.owner_role = 'client' and p_recipe.owner_id = p_uid)
      or (p_recipe.owner_role = 'coach' and (p_recipe.audience = 'all' or exists (select 1 from public.recipe_shares s
        where s.recipe_id = p_recipe.id and s.client_id = p_uid))));
$$;

-- As in 20261218460000_n4_meal_plans.sql, with "shared" (and so the photo) true for an all-clients recipe too.
create or replace function public.meal_plan_recipe_book(p_assignment_id uuid) returns table (recipe_id uuid, version_id uuid, name text,
  kcal numeric, protein_g numeric, carbs_g numeric, fat_g numeric, grams_per_serving numeric, categories text[],
  description text, prep_minutes smallint, cook_minutes smallint, shared boolean, photo_thumb_path text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_uid uuid := (select auth.uid());
  v_a public.client_meal_plans;
begin
  select * into v_a from public.client_meal_plans a where a.id = p_assignment_id;
  if v_uid is null or not found or v_a.client_id <> v_uid or not public.is_client_in(v_a.workspace_id, v_uid)
     or not (exists (select 1 from public.meal_plan_items i where i.version_id = v_a.version_id and i.kind = 'pick')
       or exists (select 1 from public.client_meal_plan_days d cross join lateral jsonb_array_elements(d.items) e
         where d.assignment_id = v_a.id and e.value ->> 'kind' = 'pick')) then
    raise exception 'This is not your recipe book.' using errcode = '42501';
  end if;
  return query
  select r.id, rv.id, rv.name, rv.kcal, rv.protein_g, rv.carbs_g, rv.fat_g, rv.grams_per_serving, r.categories,
    r.description, r.prep_minutes, r.cook_minutes, (r.audience = 'all' or s.client_id is not null),
    case when r.audience = 'all' or s.client_id is not null then r.photo_thumb_path end
  from public.recipes r join public.recipe_versions rv on rv.id = r.current_version_id
  left join public.recipe_shares s on s.recipe_id = r.id and s.client_id = v_uid
  where r.workspace_id = v_a.workspace_id and r.owner_role = 'coach' and r.deleted_at is null
  order by rv.name, r.id;
end;
$$;

-- As in 20261130010000_rls_helpers_once_per_query.sql, plus: a client sees a Meal for all clients or shared with them.
alter policy coach_meals_select on public.coach_meals
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or (deleted_at is null and workspace_id = any ((select public.my_client_workspaces())::uuid[])
      and (audience = 'all' or exists (select 1 from public.coach_meal_shares s
        where s.coach_meal_id = coach_meals.id and s.client_id = (select auth.uid())))));

-- Meal photos, {workspace}/{meal}-{photo}.{webp|jpg} (+ -thumb). Write: unchanged (a coach of the workspace). Read:
--  a coach of the workspace; or a current client who may see that Meal (for all clients or shared with them; a removed
--  Meal's photo stays readable, as before, for a Meal still logged in their history). A photo uploaded before its Meal
--  is saved: the coach only. A Meal id of another workspace, or a malformed name: false.
create or replace function public.can_access_coach_meal_photo(p_name text, p_write boolean) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_ws uuid;
  v_meal public.coach_meals;
begin
  if p_name is null or p_name !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(-thumb)?\.(webp|jpg)$' then
    return false;
  end if;
  v_ws := split_part(p_name, '/', 1)::uuid;
  if p_write then
    return public.is_coach_of(v_ws);
  end if;
  if public.is_coach_of(v_ws) then
    return true;
  end if;
  if v_uid is null or not public.is_client_in(v_ws, v_uid) then
    return false;
  end if;
  select * into v_meal from public.coach_meals where id = substr(split_part(p_name, '/', 2), 1, 36)::uuid;
  return found and v_meal.workspace_id = v_ws
    and (v_meal.audience = 'all' or exists (select 1 from public.coach_meal_shares s
      where s.coach_meal_id = v_meal.id and s.client_id = v_uid));
end;
$$;
revoke execute on function public.can_access_coach_meal_photo(text, boolean) from public, anon, authenticated, service_role;
grant execute on function public.can_access_coach_meal_photo(text, boolean) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- Private helper: share Meals (like private.recipe_share_add). Does NOT check the caller. All or nothing: a Meal that
-- is not live, or any id that is not a current client of the Meal's workspace, is 42501. Returns how many are new.
-- ---------------------------------------------------------------------------------------------------------------
create function private.coach_meal_share_add(p_meal_id uuid, p_client_ids uuid[], p_by uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_meal public.coach_meals;
  v_n integer;
begin
  if p_client_ids is null or cardinality(p_client_ids) not between 1 and 200 or array_position(p_client_ids, null) is not null then
    raise exception 'Pick 1 to 200 clients.' using errcode = '22023';
  end if;
  select * into v_meal from public.coach_meals where id = p_meal_id for update;
  if not found or v_meal.deleted_at is not null then
    raise exception 'This meal cannot be shared.' using errcode = '42501';
  end if;
  if exists (select 1 from unnest(p_client_ids) c(id) where not exists (select 1 from public.workspace_members m
      where m.workspace_id = v_meal.workspace_id and m.user_id = c.id and m.role = 'client')) then
    raise exception 'Every person must be a client of this workspace.' using errcode = '42501';
  end if;
  insert into public.coach_meal_shares (coach_meal_id, workspace_id, client_id, shared_by)
  select v_meal.id, v_meal.workspace_id, c.id, p_by from (select distinct unnest(p_client_ids) as id) c
  on conflict (coach_meal_id, client_id) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke execute on function private.coach_meal_share_add(uuid, uuid[], uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- Coach functions
-- ---------------------------------------------------------------------------------------------------------------
-- set_recipe_audience(recipe, 'picked' | 'all'): a coach of the workspace, a live coach recipe. 'all' records the time
-- the first time (setting all again keeps it: nobody is told twice); 'picked' clears it, and from then on only clients
-- with a share row see it (the app shares with the ticked clients first, then calls this). 42501 / 22023 / PT429.
create function public.set_recipe_audience(p_recipe_id uuid, p_audience text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_r public.recipes;
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  select * into v_r from public.recipes where id = p_recipe_id for update;
  if not found or v_r.owner_role <> 'coach' or v_r.deleted_at is not null or not public.is_coach_of(v_r.workspace_id) then
    raise exception 'You cannot change this recipe.' using errcode = '42501';
  end if;
  if p_audience is null or p_audience not in ('picked', 'all') then
    raise exception 'Pick all clients or picked clients.' using errcode = '22023';
  end if;
  if not private.rate_take('recipe_share:' || v_uid::text, interval '1 minute', 30) then
    raise exception 'rate_limited' using errcode = 'PT429', hint = 'Too many changes. Try again in a minute.';
  end if;
  update public.recipes set audience = p_audience,
    shared_all_at = case when p_audience = 'all' then coalesce(shared_all_at, now()) end
  where id = v_r.id and audience is distinct from p_audience;
end;
$$;

-- set_coach_meal_audience(meal, 'picked' | 'all'): the same for a Meal (removed ones too, so a coach can tidy them).
create function public.set_coach_meal_audience(p_meal_id uuid, p_audience text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_m public.coach_meals;
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  select * into v_m from public.coach_meals where id = p_meal_id for update;
  if not found or not public.is_coach_of(v_m.workspace_id) then
    raise exception 'You cannot change this meal.' using errcode = '42501';
  end if;
  if p_audience is null or p_audience not in ('picked', 'all') then
    raise exception 'Pick all clients or picked clients.' using errcode = '22023';
  end if;
  if not private.rate_take('recipe_share:' || v_uid::text, interval '1 minute', 30) then
    raise exception 'rate_limited' using errcode = 'PT429', hint = 'Too many changes. Try again in a minute.';
  end if;
  update public.coach_meals set audience = p_audience,
    shared_all_at = case when p_audience = 'all' then coalesce(shared_all_at, now()) end
  where id = v_m.id and audience is distinct from p_audience;
end;
$$;

-- share_coach_meal / unshare_coach_meal: as share_recipe / unshare_recipe, for a Meal. Share: 1 to 200 current clients
-- of its workspace, all or nothing, returns how many are new. Unshare: removes shares (former clients too), returns how
-- many; logged meals keep their link. 42501 / 22023 / PT429.
create function public.share_coach_meal(p_meal_id uuid, p_client_ids uuid[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_ws uuid;
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  select workspace_id into v_ws from public.coach_meals where id = p_meal_id;
  if v_ws is null or not public.is_coach_of(v_ws) then
    raise exception 'You cannot share this meal.' using errcode = '42501';
  end if;
  if not private.rate_take('recipe_share:' || v_uid::text, interval '1 minute', 30) then
    raise exception 'rate_limited' using errcode = 'PT429', hint = 'Too many changes. Try again in a minute.';
  end if;
  return private.coach_meal_share_add(p_meal_id, p_client_ids, v_uid);
end;
$$;

create function public.unshare_coach_meal(p_meal_id uuid, p_client_ids uuid[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_ws uuid;
  v_n integer;
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  select workspace_id into v_ws from public.coach_meals where id = p_meal_id;
  if v_ws is null or not public.is_coach_of(v_ws) then
    raise exception 'You cannot change this meal.' using errcode = '42501';
  end if;
  if p_client_ids is null or cardinality(p_client_ids) not between 1 and 200 or array_position(p_client_ids, null) is not null then
    raise exception 'Pick 1 to 200 clients.' using errcode = '22023';
  end if;
  delete from public.coach_meal_shares where coach_meal_id = p_meal_id and workspace_id = v_ws and client_id = any (p_client_ids);
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- share_recipes_and_meals(recipes, meals, clients, all): the "Choose several" sheet. ADD ONLY: shares every chosen item
-- with every chosen client and, with p_all, sets every chosen item to all clients; it never narrows an item or removes
-- a share. 1 to 100 items, all live coach items of ONE workspace the caller coaches; 0 to 200 current clients of it
-- (at least 1 unless p_all). All or nothing. Returns {shares_added, set_to_all}. 42501 / 22023 / PT429.
create function public.share_recipes_and_meals(p_recipe_ids uuid[], p_meal_ids uuid[], p_client_ids uuid[], p_all boolean)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_recipes uuid[] := coalesce(p_recipe_ids, '{}');
  v_meals uuid[] := coalesce(p_meal_ids, '{}');
  v_clients uuid[] := coalesce(p_client_ids, '{}');
  v_ws uuid[];
  v_id uuid;
  v_added integer := 0;
  v_n integer;
  v_all integer := 0;
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if p_all is null or cardinality(v_recipes) + cardinality(v_meals) not between 1 and 100
     or array_position(v_recipes, null) is not null or array_position(v_meals, null) is not null
     or cardinality(v_clients) > 200 or array_position(v_clients, null) is not null
     or (not p_all and cardinality(v_clients) = 0) then
    raise exception 'Pick 1 to 100 recipes and 1 to 200 clients (or all clients).' using errcode = '22023';
  end if;
  -- Every item exists, is a live coach item, and all are in one workspace the caller coaches.
  if (select count(*) from public.recipes r where r.id = any (v_recipes) and r.owner_role = 'coach' and r.deleted_at is null)
       <> (select count(distinct x) from unnest(v_recipes) x)
     or (select count(*) from public.coach_meals m where m.id = any (v_meals) and m.deleted_at is null)
       <> (select count(distinct x) from unnest(v_meals) x) then
    raise exception 'You cannot share these recipes.' using errcode = '42501';
  end if;
  select array_agg(distinct w) into v_ws from (
    select r.workspace_id as w from public.recipes r where r.id = any (v_recipes)
    union select m.workspace_id from public.coach_meals m where m.id = any (v_meals)) x;
  if cardinality(v_ws) <> 1 or not public.is_coach_of(v_ws[1]) then
    raise exception 'You cannot share these recipes.' using errcode = '42501';
  end if;
  if not private.rate_take('recipe_share:' || v_uid::text, interval '1 minute', 30) then
    raise exception 'rate_limited' using errcode = 'PT429', hint = 'Too many changes. Try again in a minute.';
  end if;
  if cardinality(v_clients) > 0 then
    -- The helpers check every client (42501) and roll the whole call back on the first refusal.
    for v_id in select distinct x from unnest(v_recipes) x loop
      v_added := v_added + private.recipe_share_add(v_id, v_clients, v_uid);
    end loop;
    for v_id in select distinct x from unnest(v_meals) x loop
      v_added := v_added + private.coach_meal_share_add(v_id, v_clients, v_uid);
    end loop;
  end if;
  if p_all then
    update public.recipes set audience = 'all', shared_all_at = coalesce(shared_all_at, now())
    where id = any (v_recipes) and audience <> 'all';
    get diagnostics v_n = row_count;
    v_all := v_n;
    update public.coach_meals set audience = 'all', shared_all_at = coalesce(shared_all_at, now())
    where id = any (v_meals) and audience <> 'all';
    get diagnostics v_n = row_count;
    v_all := v_all + v_n;
  end if;
  return jsonb_build_object('shares_added', v_added, 'set_to_all', v_all);
end;
$$;

revoke execute on function public.set_recipe_audience(uuid, text), public.set_coach_meal_audience(uuid, text),
  public.share_coach_meal(uuid, uuid[]), public.unshare_coach_meal(uuid, uuid[]),
  public.share_recipes_and_meals(uuid[], uuid[], uuid[], boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.set_recipe_audience(uuid, text), public.set_coach_meal_audience(uuid, text),
  public.share_coach_meal(uuid, uuid[]), public.unshare_coach_meal(uuid, uuid[]),
  public.share_recipes_and_meals(uuid[], uuid[], uuid[], boolean)
  to authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- Meal plans share their Meals (as private.meal_plan_share_recipes does for recipes). Only live Meals of the plan's
-- workspace, only to a current client; already shared ones are skipped. Never refuses: a plan always saves.
-- ---------------------------------------------------------------------------------------------------------------
create function private.meal_plan_share_meals() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_row jsonb := to_jsonb(new);
  v_a public.client_meal_plans;
  v_version uuid;
  v_items jsonb := '[]';
begin
  -- One function for both tables; fields are read through jsonb so neither row type needs the other's columns.
  if tg_table_name = 'client_meal_plans' then
    v_a := jsonb_populate_record(null::public.client_meal_plans, v_row);
    v_version := v_a.version_id;
  else
    select * into v_a from public.client_meal_plans where id = (v_row ->> 'assignment_id')::uuid;
    v_items := coalesce(v_row -> 'items', '[]');
  end if;
  if v_a.id is null or not exists (select 1 from public.workspace_members m
      where m.workspace_id = v_a.workspace_id and m.user_id = v_a.client_id and m.role = 'client') then
    return null;
  end if;
  insert into public.coach_meal_shares (coach_meal_id, workspace_id, client_id, shared_by)
  select c.id, c.workspace_id, v_a.client_id, v_a.assigned_by
  from public.coach_meals c
  where c.workspace_id = v_a.workspace_id and c.deleted_at is null
    and c.id in (
      select i.coach_meal_id from public.meal_plan_items i
      where i.version_id = v_version and i.kind = 'coach_meal'
      union
      select (e.value ->> 'coach_meal_id')::uuid from jsonb_array_elements(v_items) e
      where e.value ->> 'kind' = 'coach_meal'
        and e.value ->> 'coach_meal_id' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
  on conflict (coach_meal_id, client_id) do nothing;
  return null;
end;
$$;
revoke execute on function private.meal_plan_share_meals() from public, anon, authenticated, service_role;

create trigger client_meal_plans_share_meals after insert on public.client_meal_plans
  for each row execute function private.meal_plan_share_meals();
create trigger client_meal_plan_days_share_meals after insert or update of items on public.client_meal_plan_days
  for each row execute function private.meal_plan_share_meals();

-- Backfill: plans still running (or starting later) share their Meals now, so narrowing one later keeps it for them.
insert into public.coach_meal_shares (coach_meal_id, workspace_id, client_id, shared_by)
select distinct c.id, c.workspace_id, a.client_id, a.assigned_by
from public.client_meal_plans a
join public.workspace_members wm on wm.workspace_id = a.workspace_id and wm.user_id = a.client_id and wm.role = 'client'
join lateral (
  select i.coach_meal_id as id from public.meal_plan_items i where i.version_id = a.version_id and i.kind = 'coach_meal'
  union
  select (e.value ->> 'coach_meal_id')::uuid from public.client_meal_plan_days d cross join lateral jsonb_array_elements(d.items) e
  where d.assignment_id = a.id and e.value ->> 'kind' = 'coach_meal'
    and e.value ->> 'coach_meal_id' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
) p on true
join public.coach_meals c on c.id = p.id and c.workspace_id = a.workspace_id and c.deleted_at is null
where a.ends_on >= current_date
on conflict (coach_meal_id, client_id) do nothing;
