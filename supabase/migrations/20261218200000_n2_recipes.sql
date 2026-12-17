-- N2 recipes (plan: sovafit-ops/plans/nutrition/n2-plan.md, PR 5; owner decisions in n4-plan.md, 17 Dec 2026).
-- Additive only: four new tables, a new private bucket, new functions, add_meal_items / update_meal_item replaced with the
-- same signatures and grants (recipe items allowed), one foreign key added on meal_items.recipe_version_id (every
-- existing row has it null: add_meal_items refused recipes until now).
--
--  recipes            a coach recipe (the workspace pantry: any coach of the workspace edits it, clients see it ONLY
--                     when shared with them) or a client's own recipe (owner edits, coach reads, nobody else).
--  recipe_ingredients the current ingredient list (food version + serving + amount; grams and name worked out here).
--  recipe_versions    immutable per-serving and per-100 g numbers, written by save_recipe. Logged items point here, so
--                     editing, unsharing or deleting a recipe never changes what a client already logged.
--  recipe_shares      which clients see a coach recipe (owner decision: picked clients only). N4 meal plans will add
--                     shares through private.recipe_share_add when a plan is assigned.
--  recipe-photos      private bucket, {workspace}/{recipe}-{photo}.{webp|jpg} (+ -thumb), access by can_access_recipe_photo.
--
-- Nobody writes the tables directly (no insert/update/delete grant): save_recipe, share_recipe and unshare_recipe
-- (SECURITY DEFINER, empty search_path) do every change. Deploy BEFORE the web (PR 6) and app (PR 7) changes.
-- Free tier ($0): rows are small (recipe ~1 KB, version ~0.6 KB, ingredient ~0.2 KB, share ~0.1 KB): 50 recipes x 3
-- versions x 15 ingredients per coach is well under 1 MB. Photos: 200 KB cap per file (~170 KB with the thumb),
-- 50 recipes ≈ 9 MB per coach of the 1 GB storage; lists use thumbs only (egress). No cron, push, edge function or API.
-- Numbers follow recipeTotals / recipeSnapshot in packages/shared/src/nutrition/food-nutrients.ts (pgTAP checks a fixture).

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------------------
create table public.recipes (
  -- May be made on the device/browser so the photo path can include it before the row exists.
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces on delete cascade,
  -- Set null (not cascade) when the account goes: shared coach recipes and logged items stay usable.
  owner_id uuid references auth.users on delete set null,
  owner_role text not null check (owner_role in ('coach', 'client')),
  -- Same limit as meals.name.
  name text not null check (char_length(name) between 1 and 40 and name = btrim(name)),
  yield_servings numeric(5, 2) not null check (yield_servings between 1 and 100),
  cooked_weight_g numeric(8, 1) check (cooked_weight_g is null or cooked_weight_g between 1 and 100000),
  how_to text not null default '' check (char_length(how_to) <= 4000),
  -- Optional short intro shown under the name (owner, 17 Dec 2026). Null when empty; 500 = RECIPE_DESCRIPTION_MAX.
  description text check (description is null or (char_length(description) between 1 and 500 and description = btrim(description))),
  -- Allowed values (meal, diet, protein source, dish type) and the max of 12 = RECIPE_CATEGORIES /
  -- MAX_RECIPE_CATEGORIES in packages/shared/src/nutrition/recipe-categories.ts. To add one (e.g. pork): extend that list, this check and the
  -- same list in save_recipe (a new migration replaces both).
  categories text[] not null default '{}'
    check (cardinality(categories) <= 12 and categories <@ array['breakfast', 'lunch', 'dinner', 'snack', 'vegetarian', 'vegan', 'keto', 'gluten_free', 'dairy_free',
      'chicken', 'turkey', 'beef', 'fish', 'eggs', 'soup', 'salad', 'pasta', 'bowl', 'wraps', 'tacos', 'burgers', 'pizza',
      'shakes', 'desserts']::text[]),
  prep_minutes smallint check (prep_minutes is null or prep_minutes between 0 and 1440),
  cook_minutes smallint check (cook_minutes is null or cook_minutes between 0 and 1440),
  photo_path text,
  photo_thumb_path text,
  photo_width integer check (photo_width between 1 and 1600),
  photo_height integer check (photo_height between 1 and 1600),
  current_version_id uuid,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((photo_path is null) = (photo_thumb_path is null)),
  check ((photo_width is null) = (photo_height is null)),
  check ((photo_path is null) = (photo_width is null)),
  check (photo_path is null
    or photo_path ~ ('^' || workspace_id::text || '/' || id::text
      || '-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg)$')),
  check (photo_thumb_path is null
    or photo_thumb_path = regexp_replace(photo_path, '\.(webp|jpg)$', '-thumb.\1'))
);
create index recipes_workspace_idx on public.recipes (workspace_id, owner_role) where deleted_at is null;
create index recipes_owner_idx on public.recipes (owner_id);

create table public.recipe_versions (
  id uuid primary key default gen_random_uuid(),
  recipe_id uuid not null references public.recipes on delete cascade,
  -- As it was when the version was made (items copy it).
  name text not null check (char_length(name) between 1 and 40),
  yield_servings numeric(5, 2) not null check (yield_servings between 1 and 100),
  total_grams numeric(9, 1) not null check (total_grams > 0 and total_grams <= 300000),
  grams_per_serving numeric(7, 1) not null check (grams_per_serving > 0 and grams_per_serving <= 5000),
  -- One serving (recipeTotals.perServing: kcal whole, the rest 1 decimal, micros 2).
  kcal numeric(7, 0) not null check (kcal >= 0),
  protein_g numeric(8, 1) not null check (protein_g >= 0),
  carbs_g numeric(8, 1) not null check (carbs_g >= 0),
  fat_g numeric(8, 1) not null check (fat_g >= 0),
  fiber_g numeric(8, 1) not null check (fiber_g >= 0),
  sugar_g numeric(8, 1) not null check (sugar_g >= 0),
  sat_fat_g numeric(8, 1) not null check (sat_fat_g >= 0),
  sodium_mg numeric(10, 1) not null check (sodium_mg >= 0),
  micros jsonb not null default '{}' check (jsonb_typeof(micros) = 'object' and pg_column_size(micros) <= 2500),
  -- Per 100 g of the finished dish (recipeSnapshot.per100g); a logged amount is scaled from these, like a food.
  kcal_100g numeric(8, 2) not null check (kcal_100g between 0 and 1000),
  protein_100g numeric(8, 2) not null check (protein_100g between 0 and 100),
  carbs_100g numeric(8, 2) not null check (carbs_100g between 0 and 100),
  fat_100g numeric(8, 2) not null check (fat_100g between 0 and 100),
  fiber_100g numeric(8, 2) not null check (fiber_100g between 0 and 100),
  sugar_100g numeric(8, 2) not null check (sugar_100g between 0 and 100),
  sat_fat_100g numeric(8, 2) not null check (sat_fat_100g between 0 and 100),
  sodium_100g numeric(9, 2) not null check (sodium_100g between 0 and 40000),
  micros_100g jsonb not null default '{}' check (jsonb_typeof(micros_100g) = 'object' and pg_column_size(micros_100g) <= 2500),
  created_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now()
);
create index recipe_versions_recipe_idx on public.recipe_versions (recipe_id, created_at desc);
create index recipe_versions_created_by_idx on public.recipe_versions (created_by);

alter table public.recipes add constraint recipes_current_version_fk
  foreign key (current_version_id) references public.recipe_versions (id);
create index recipes_current_version_idx on public.recipes (current_version_id);

-- Same rule as food_versions: never changed; deleted only by a cascade (workspace or recipe hard delete); the only
-- update allowed is the account-deletion set-null of created_by.
create function public.recipe_versions_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if pg_trigger_depth() = 1 then
      raise exception 'A recipe version cannot be changed.' using errcode = '42501';
    end if;
    return old;
  end if;
  if pg_trigger_depth() > 1 and new.created_by is null
     and to_jsonb(new) - 'created_by' = to_jsonb(old) - 'created_by' then
    return new;
  end if;
  raise exception 'A recipe version cannot be changed.' using errcode = '42501';
end;
$$;
create trigger recipe_versions_immutable before update or delete on public.recipe_versions
  for each row execute function public.recipe_versions_immutable();

create table public.recipe_ingredients (
  id uuid primary key default gen_random_uuid(),
  recipe_id uuid not null references public.recipes on delete cascade,
  position smallint not null check (position between 0 and 59),
  -- NO ACTION: a food version used here cannot go (except with its food/workspace in one statement).
  food_version_id uuid not null references public.food_versions,
  name text not null check (char_length(name) between 1 and 120),
  brand text check (brand is null or char_length(brand) between 1 and 80),
  serving_label text not null check (char_length(serving_label) between 1 and 40),
  quantity numeric(8, 2) not null check (quantity > 0 and quantity <= 10000),
  grams numeric(7, 1) not null check (grams > 0 and grams <= 5000),
  unique (recipe_id, position)
);
create index recipe_ingredients_food_version_idx on public.recipe_ingredients (food_version_id);

create table public.recipe_shares (
  recipe_id uuid not null references public.recipes on delete cascade,
  workspace_id uuid not null references public.workspaces on delete cascade,
  client_id uuid not null references auth.users on delete cascade,
  shared_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now(),
  primary key (recipe_id, client_id)
);
create index recipe_shares_client_idx on public.recipe_shares (client_id, workspace_id);
create index recipe_shares_workspace_idx on public.recipe_shares (workspace_id);
create index recipe_shares_shared_by_idx on public.recipe_shares (shared_by);

-- Logged recipe items: the key that 20261212200000_n2_food_db.sql left for this migration. NO ACTION, like food items.
-- NOT VALID + VALIDATE keeps the strong lock short (every existing row is null).
alter table public.meal_items add constraint meal_items_recipe_version_fk
  foreign key (recipe_version_id) references public.recipe_versions (id) not valid;
alter table public.meal_items validate constraint meal_items_recipe_version_fk;
create index meal_items_recipe_version_idx on public.meal_items (recipe_version_id) where recipe_version_id is not null;

-- ---------------------------------------------------------------------------------------------------------------
-- Privileges and RLS: read only; no write grant on any of the four.
-- ---------------------------------------------------------------------------------------------------------------
revoke all on table public.recipes, public.recipe_versions, public.recipe_ingredients, public.recipe_shares
  from anon, authenticated, service_role;
grant select on public.recipes, public.recipe_versions, public.recipe_ingredients, public.recipe_shares
  to authenticated, service_role;

alter table public.recipes enable row level security;
alter table public.recipe_versions enable row level security;
alter table public.recipe_ingredients enable row level security;
alter table public.recipe_shares enable row level security;

-- Recipes: a coach of the workspace reads all (removed ones too; clients' recipes read-only). A current client reads
-- their own live recipes and the live coach recipes shared with them; nothing else.
create policy recipes_select on public.recipes for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or (deleted_at is null and workspace_id = any ((select public.my_client_workspaces())::uuid[])
      and ((owner_role = 'client' and owner_id = (select auth.uid()))
        or (owner_role = 'coach' and exists (select 1 from public.recipe_shares s
          where s.recipe_id = recipes.id and s.client_id = (select auth.uid()))))));
-- Versions and ingredients are visible with their recipe (the subquery runs the recipes policy as the caller).
create policy recipe_versions_select on public.recipe_versions for select to authenticated
  using (exists (select 1 from public.recipes r where r.id = recipe_versions.recipe_id));
create policy recipe_ingredients_select on public.recipe_ingredients for select to authenticated
  using (exists (select 1 from public.recipes r where r.id = recipe_ingredients.recipe_id));
-- Shares: the coach sees the workspace's; a current client sees only their own (the bell reads created_at).
create policy recipe_shares_select on public.recipe_shares for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or (client_id = (select auth.uid()) and workspace_id = any ((select public.my_client_workspaces())::uuid[])));

create policy coach_two_step on public.recipes as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));
create policy coach_two_step on public.recipe_shares as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));

-- ---------------------------------------------------------------------------------------------------------------
-- Private helpers (no one can call them; the functions below run as their owner).
-- ---------------------------------------------------------------------------------------------------------------

-- Can this user log / read this recipe as a client of the workspace? Own live recipe, or a live coach recipe shared
-- with them. (Membership itself is checked by the caller.)
create function private.recipe_usable_by(p_recipe public.recipes, p_ws uuid, p_uid uuid) returns boolean
language sql stable set search_path = '' as $$
  select p_recipe.id is not null and p_recipe.workspace_id = p_ws and p_recipe.deleted_at is null
    and ((p_recipe.owner_role = 'client' and p_recipe.owner_id = p_uid)
      or (p_recipe.owner_role = 'coach' and exists (select 1 from public.recipe_shares s
        where s.recipe_id = p_recipe.id and s.client_id = p_uid)));
$$;

-- Grams and the core five for `quantity` of a serving of a recipe version: '1 serving' (grams_per_serving), or
-- '100 g', 'g', 'oz' like a food. Scaled from the per-100 g numbers exactly as food_item_values does for foods
-- (= scaleNutrients(recipeSnapshot().per100g, grams) in the shared package).
create function private.recipe_item_values(p_version_id uuid, p_serving_label text, p_quantity numeric)
returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v public.recipe_versions;
  v_unit numeric;
  v_grams numeric;
begin
  select * into v from public.recipe_versions where id = p_version_id;
  if not found then
    raise exception 'This recipe is not available.' using errcode = '22023';
  end if;
  if p_quantity is null or p_quantity <= 0 or p_quantity > 10000 then
    raise exception 'The amount is not valid.' using errcode = '22023';
  end if;
  v_unit := case lower(btrim(p_serving_label))
    when '1 serving' then v.grams_per_serving when 'serving' then v.grams_per_serving
    when '100 g' then 100 when 'g' then 1 when 'oz' then 28.35 end;
  if v_unit is null then
    raise exception 'This recipe has no such serving.' using errcode = '22023';
  end if;
  v_grams := round(v_unit * p_quantity, 1);
  if v_grams <= 0 or v_grams > 5000 then
    raise exception 'The amount is not valid.' using errcode = '22023';
  end if;
  return jsonb_build_object('grams', v_grams, 'name', v.name, 'brand', null,
    'kcal', round(v.kcal_100g * v_grams / 100), 'protein', round(v.protein_100g * v_grams / 100, 1),
    'carbs', round(v.carbs_100g * v_grams / 100, 1), 'fat', round(v.fat_100g * v_grams / 100, 1),
    'fiber', round(v.fiber_100g * v_grams / 100, 1));
end;
$$;

-- Shares a coach recipe with clients of its workspace; returns how many shares are new. Does NOT check the caller:
-- public.share_recipe does that, and N4 (assigning a meal plan) will call this after its own coach check, from any
-- context (it reads workspace_members directly, not is_client_in, so it also works without the coach's auth.uid()).
-- All or nothing: any id that is not a client of the workspace (or a recipe that is not a live coach recipe) is 42501.
create function private.recipe_share_add(p_recipe_id uuid, p_client_ids uuid[], p_by uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_recipe public.recipes;
  v_n integer;
begin
  if p_client_ids is null or cardinality(p_client_ids) not between 1 and 200 or array_position(p_client_ids, null) is not null then
    raise exception 'Pick 1 to 200 clients.' using errcode = '22023';
  end if;
  select * into v_recipe from public.recipes where id = p_recipe_id for update;
  if not found or v_recipe.owner_role <> 'coach' or v_recipe.deleted_at is not null then
    raise exception 'This recipe cannot be shared.' using errcode = '42501';
  end if;
  if exists (select 1 from unnest(p_client_ids) c(id) where not exists (select 1 from public.workspace_members m
      where m.workspace_id = v_recipe.workspace_id and m.user_id = c.id and m.role = 'client')) then
    raise exception 'Every person must be a client of this workspace.' using errcode = '42501';
  end if;
  insert into public.recipe_shares (recipe_id, workspace_id, client_id, shared_by)
  select v_recipe.id, v_recipe.workspace_id, c.id, p_by from (select distinct unnest(p_client_ids) as id) c
  on conflict (recipe_id, client_id) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

revoke execute on function public.recipe_versions_immutable(), private.recipe_usable_by(public.recipes, uuid, uuid),
  private.recipe_item_values(uuid, text, numeric), private.recipe_share_add(uuid, uuid[], uuid)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- save_recipe
-- ---------------------------------------------------------------------------------------------------------------
-- p_recipe: {workspace_id, id?, name, yield_servings, cooked_weight_g?, how_to?, description?, categories? text[], prep_minutes?, cook_minutes?, photo? {path, thumb_path, width, height}
--   | null, delete?}. p_ingredients: [{food_version_id, serving_label, quantity}] (1 to 60; ignored for delete).
-- A coach of the workspace saves a coach recipe (any coach edits any coach recipe of the workspace); a current client
-- saves their own. With an id that exists it edits that recipe (same workspace, same owner kind, own if client); with
-- a new id (made on the device so the photo can be uploaded first) or none it creates one. delete: true hides it
-- (logged items keep their version; shares stay but show nothing); saving it again brings it back.
-- Ingredients: usda/off/ref foods, the coach pantry, and (client recipes only) the client's own custom foods.
-- Grams and numbers are worked out here, never taken from the caller. Unchanged numbers add no version.
-- Photo: left out keeps it, null clears it (the app deletes old files, as with coach meals).
-- Returns {recipe_id, version_id}. 42501 not allowed, 22023 bad input, 23514 bad photo path, PT429 too many calls,
-- 54000 too many recipes.
create function public.save_recipe(p_recipe jsonb, p_ingredients jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  v_uid uuid := (select auth.uid());
  v_ws uuid;
  v_role text;
  v_id uuid;
  v_recipe public.recipes;
  v_exists boolean := false;
  v_name text;
  v_yield numeric;
  v_cooked numeric;
  v_how text;
  v_desc text;
  v_cats text[];
  v_prep smallint;
  v_cook smallint;
  v_photo jsonb;
  it jsonb;
  v_ver uuid;
  v_vals jsonb;
  v_fv public.food_versions;
  v_f numeric;
  v_pos integer := 0;
  v_ings jsonb := '[]';
  e record;
  s_kcal numeric := 0; s_protein numeric := 0; s_carbs numeric := 0; s_fat numeric := 0; s_fiber numeric := 0;
  s_sugar numeric := 0; s_sat numeric := 0; s_sodium numeric := 0; s_micros jsonb := '{}'; v_raw numeric := 0;
  v_total_g numeric;
  v_gps numeric;
  v_m100 jsonb := '{}';
  v_mps jsonb := '{}';
  v_new jsonb;
  v_cur jsonb;
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if p_recipe is null or jsonb_typeof(p_recipe) <> 'object' or jsonb_typeof(p_recipe -> 'workspace_id') is distinct from 'string'
     or (p_recipe ->> 'workspace_id') !~ c_uuid
     or (p_recipe ? 'id' and jsonb_typeof(p_recipe -> 'id') <> 'null'
       and (jsonb_typeof(p_recipe -> 'id') <> 'string' or (p_recipe ->> 'id') !~ c_uuid)) then
    raise exception 'The recipe is not valid.' using errcode = '22023';
  end if;
  v_ws := (p_recipe ->> 'workspace_id')::uuid;
  if public.is_coach_of(v_ws) then
    v_role := 'coach';
  elsif public.is_client_in(v_ws, v_uid) then
    v_role := 'client';
  else
    raise exception 'You cannot save recipes here.' using errcode = '42501';
  end if;
  if not private.rate_take('recipe:' || v_uid::text, interval '1 minute', 30) then
    raise exception 'rate_limited' using errcode = 'PT429', hint = 'Too many recipe changes. Try again in a minute.';
  end if;

  v_id := nullif(p_recipe ->> 'id', '')::uuid;
  if v_id is not null then
    select * into v_recipe from public.recipes where id = v_id for update;
    v_exists := found;
  end if;
  if v_exists then
    if v_recipe.workspace_id <> v_ws or v_recipe.owner_role <> v_role
       or (v_role = 'client' and v_recipe.owner_id is distinct from v_uid) then
      raise exception 'You cannot change this recipe.' using errcode = '42501';
    end if;
    if p_recipe -> 'delete' = 'true'::jsonb then
      update public.recipes set deleted_at = coalesce(deleted_at, now()), updated_at = now() where id = v_id;
      return jsonb_build_object('recipe_id', v_id, 'version_id', v_recipe.current_version_id);
    end if;
  else
    if p_recipe -> 'delete' = 'true'::jsonb then
      raise exception 'You cannot change this recipe.' using errcode = '42501';
    end if;
    if (select count(*) from public.recipes r where r.workspace_id = v_ws and r.owner_role = v_role
        and (v_role = 'coach' or r.owner_id = v_uid) and r.deleted_at is null)
       >= (case v_role when 'coach' then 2000 else 300 end) then
      raise exception 'You have reached the recipe limit.' using errcode = '54000';
    end if;
  end if;

  -- Fields
  v_name := btrim(p_recipe ->> 'name');
  if jsonb_typeof(p_recipe -> 'name') is distinct from 'string' or char_length(coalesce(v_name, '')) not between 1 and 40 then
    raise exception 'The name must be 1 to 40 characters.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_recipe -> 'yield_servings') is distinct from 'number'
     or (p_recipe ->> 'yield_servings')::numeric not between 1 and 100 then
    raise exception 'Servings must be 1 to 100.' using errcode = '22023';
  end if;
  v_yield := round((p_recipe ->> 'yield_servings')::numeric, 2);
  if p_recipe ? 'cooked_weight_g' and jsonb_typeof(p_recipe -> 'cooked_weight_g') <> 'null' then
    if jsonb_typeof(p_recipe -> 'cooked_weight_g') <> 'number'
       or (p_recipe ->> 'cooked_weight_g')::numeric not between 1 and 100000 then
      raise exception 'The cooked weight is not valid.' using errcode = '22023';
    end if;
    v_cooked := round((p_recipe ->> 'cooked_weight_g')::numeric, 1);
  end if;
  if p_recipe ? 'how_to' and jsonb_typeof(p_recipe -> 'how_to') not in ('string', 'null') then
    raise exception 'The steps are not valid.' using errcode = '22023';
  end if;
  v_how := coalesce(p_recipe ->> 'how_to', '');
  if char_length(v_how) > 4000 then
    raise exception 'The steps must be 4000 characters or fewer.' using errcode = '22023';
  end if;
  -- Description: optional, trimmed, up to 500 characters; null or blank clears, omitted keeps (none for a new recipe).
  if p_recipe ? 'description' then
    if jsonb_typeof(p_recipe -> 'description') not in ('string', 'null') then
      raise exception 'The description is not valid.' using errcode = '22023';
    end if;
    v_desc := nullif(btrim(p_recipe ->> 'description'), '');
    if char_length(v_desc) > 500 then
      raise exception 'The description must be 500 characters or fewer.' using errcode = '22023';
    end if;
  end if;
  -- Categories: omitted keeps the saved ones (none for a new recipe). Duplicates are dropped.
  if p_recipe ? 'categories' then
    if jsonb_typeof(p_recipe -> 'categories') <> 'array'
       or exists (select 1 from jsonb_array_elements(p_recipe -> 'categories') c where jsonb_typeof(c) <> 'string') then
      raise exception 'The categories are not valid.' using errcode = '22023';
    end if;
    select coalesce(array_agg(distinct c #>> '{}' order by c #>> '{}'), '{}') into v_cats
    from jsonb_array_elements(p_recipe -> 'categories') c;
    if cardinality(v_cats) > 12 or not v_cats <@ array['breakfast', 'lunch', 'dinner', 'snack', 'vegetarian', 'vegan', 'keto', 'gluten_free', 'dairy_free',
      'chicken', 'turkey', 'beef', 'fish', 'eggs', 'soup', 'salad', 'pasta', 'bowl', 'wraps', 'tacos', 'burgers', 'pizza',
      'shakes', 'desserts']::text[] then
      raise exception 'The categories are not valid.' using errcode = '22023';
    end if;
  end if;
  -- Prep and cook minutes: optional, whole minutes 0 to 1440; null or omitted clears (omitted keeps on update).
  if p_recipe ? 'prep_minutes' and jsonb_typeof(p_recipe -> 'prep_minutes') <> 'null' then
    if jsonb_typeof(p_recipe -> 'prep_minutes') <> 'number' or (p_recipe ->> 'prep_minutes')::numeric not between 0 and 1440
       or (p_recipe ->> 'prep_minutes')::numeric <> trunc((p_recipe ->> 'prep_minutes')::numeric) then
      raise exception 'The prep time is not valid.' using errcode = '22023';
    end if;
    v_prep := (p_recipe ->> 'prep_minutes')::smallint;
  end if;
  if p_recipe ? 'cook_minutes' and jsonb_typeof(p_recipe -> 'cook_minutes') <> 'null' then
    if jsonb_typeof(p_recipe -> 'cook_minutes') <> 'number' or (p_recipe ->> 'cook_minutes')::numeric not between 0 and 1440
       or (p_recipe ->> 'cook_minutes')::numeric <> trunc((p_recipe ->> 'cook_minutes')::numeric) then
      raise exception 'The cook time is not valid.' using errcode = '22023';
    end if;
    v_cook := (p_recipe ->> 'cook_minutes')::smallint;
  end if;
  if p_recipe ? 'photo' then
    v_photo := p_recipe -> 'photo';
    if jsonb_typeof(v_photo) = 'null' then
      v_photo := null;
    elsif jsonb_typeof(v_photo) <> 'object' or jsonb_typeof(v_photo -> 'path') is distinct from 'string'
       or jsonb_typeof(v_photo -> 'thumb_path') is distinct from 'string'
       or jsonb_typeof(v_photo -> 'width') is distinct from 'number'
       or jsonb_typeof(v_photo -> 'height') is distinct from 'number' then
      raise exception 'The photo is not valid.' using errcode = '22023';
    end if;
  end if;

  -- Ingredients: checked, grams worked out from the food version, totals summed unrounded (as recipeTotals).
  if p_ingredients is null or jsonb_typeof(p_ingredients) <> 'array' or jsonb_array_length(p_ingredients) not between 1 and 60 then
    raise exception 'Add 1 to 60 ingredients.' using errcode = '22023';
  end if;
  for it in select value from jsonb_array_elements(p_ingredients) loop
    if jsonb_typeof(it) <> 'object' or jsonb_typeof(it -> 'serving_label') is distinct from 'string'
       or jsonb_typeof(it -> 'quantity') is distinct from 'number'
       or jsonb_typeof(it -> 'food_version_id') is distinct from 'string' or (it ->> 'food_version_id') !~ c_uuid then
      raise exception 'An ingredient needs a food, serving and amount.' using errcode = '22023';
    end if;
    v_ver := (it ->> 'food_version_id')::uuid;
    if not exists (select 1 from public.food_versions fv join public.foods f on f.id = fv.food_id
      where fv.id = v_ver and f.deleted_at is null
        and (f.kind in ('usda', 'off', 'ref')
          or (f.workspace_id = v_ws and (f.owner_role = 'coach'
            or (v_role = 'client' and f.owner_role = 'client' and f.owner_id = v_uid))))) then
      raise exception 'You cannot use this food.' using errcode = '42501';
    end if;
    v_vals := private.food_item_values(v_ver, it ->> 'serving_label', (it ->> 'quantity')::numeric);
    select * into v_fv from public.food_versions where id = v_ver;
    v_f := (v_vals ->> 'grams')::numeric / 100;
    s_kcal := s_kcal + v_fv.kcal * v_f;
    s_protein := s_protein + v_fv.protein_g * v_f;
    s_carbs := s_carbs + v_fv.carbs_g * v_f;
    s_fat := s_fat + v_fv.fat_g * v_f;
    s_fiber := s_fiber + coalesce(v_fv.fiber_g, 0) * v_f;
    s_sugar := s_sugar + coalesce(v_fv.sugar_g, 0) * v_f;
    s_sat := s_sat + coalesce(v_fv.sat_fat_g, 0) * v_f;
    s_sodium := s_sodium + coalesce(v_fv.sodium_mg, 0) * v_f;
    for e in select key, value from jsonb_each(v_fv.micros) where jsonb_typeof(value) = 'number' loop
      s_micros := s_micros || jsonb_build_object(e.key,
        coalesce((s_micros ->> e.key)::numeric, 0) + (e.value #>> '{}')::numeric * v_f);
    end loop;
    v_raw := v_raw + (v_vals ->> 'grams')::numeric;
    v_ings := v_ings || jsonb_build_array(jsonb_build_object('position', v_pos, 'food_version_id', v_ver,
      'name', v_vals ->> 'name', 'brand', v_vals ->> 'brand', 'serving_label', btrim(it ->> 'serving_label'),
      'quantity', (it ->> 'quantity')::numeric, 'grams', (v_vals ->> 'grams')::numeric));
    v_pos := v_pos + 1;
  end loop;
  if (select count(*) from jsonb_object_keys(s_micros)) > 40 then
    raise exception 'Too many different micronutrients in this recipe.' using errcode = '22023';
  end if;

  -- Totals (recipeTotals + recipeSnapshot): total rounded, per 100 g from the rounded total, per serving from the sum.
  v_total_g := round(coalesce(v_cooked, v_raw), 1);
  v_gps := round(v_total_g / v_yield, 1);
  if v_gps <= 0 or v_gps > 5000 then
    raise exception 'One serving must weigh up to 5000 g.' using errcode = '22023';
  end if;
  for e in select key, value from jsonb_each(s_micros) loop
    v_mps := v_mps || jsonb_build_object(e.key, round((e.value #>> '{}')::numeric / v_yield, 2));
    v_m100 := v_m100 || jsonb_build_object(e.key, round(round((e.value #>> '{}')::numeric, 2) * 100 / v_total_g, 3));
  end loop;
  v_new := jsonb_build_object('name', v_name, 'yield_servings', v_yield, 'total_grams', v_total_g,
    'grams_per_serving', v_gps,
    'kcal', round(s_kcal / v_yield), 'protein_g', round(s_protein / v_yield, 1), 'carbs_g', round(s_carbs / v_yield, 1),
    'fat_g', round(s_fat / v_yield, 1), 'fiber_g', round(s_fiber / v_yield, 1), 'sugar_g', round(s_sugar / v_yield, 1),
    'sat_fat_g', round(s_sat / v_yield, 1), 'sodium_mg', round(s_sodium / v_yield, 1), 'micros', v_mps,
    'kcal_100g', round(round(s_kcal) * 100 / v_total_g, 2),
    'protein_100g', round(round(s_protein, 1) * 100 / v_total_g, 2),
    'carbs_100g', round(round(s_carbs, 1) * 100 / v_total_g, 2),
    'fat_100g', round(round(s_fat, 1) * 100 / v_total_g, 2),
    'fiber_100g', round(round(s_fiber, 1) * 100 / v_total_g, 2),
    'sugar_100g', round(round(s_sugar, 1) * 100 / v_total_g, 2),
    'sat_fat_100g', round(round(s_sat, 1) * 100 / v_total_g, 2),
    'sodium_100g', round(round(s_sodium, 1) * 100 / v_total_g, 2),
    'micros_100g', v_m100);
  if (v_new ->> 'kcal_100g')::numeric > 1000 or (v_new ->> 'protein_100g')::numeric > 100
     or (v_new ->> 'carbs_100g')::numeric > 100 or (v_new ->> 'fat_100g')::numeric > 100
     or (v_new ->> 'fiber_100g')::numeric > 100 or (v_new ->> 'sugar_100g')::numeric > 100
     or (v_new ->> 'sat_fat_100g')::numeric > 100 or (v_new ->> 'sodium_100g')::numeric > 40000 then
    raise exception 'The cooked weight is too low for these ingredients.' using errcode = '22023';
  end if;

  -- Recipe row
  if v_exists then
    update public.recipes set name = v_name, yield_servings = v_yield, cooked_weight_g = v_cooked, how_to = v_how,
      description = case when p_recipe ? 'description' then v_desc else description end,
      categories = case when p_recipe ? 'categories' then v_cats else categories end,
      prep_minutes = case when p_recipe ? 'prep_minutes' then v_prep else prep_minutes end,
      cook_minutes = case when p_recipe ? 'cook_minutes' then v_cook else cook_minutes end,
      photo_path = case when p_recipe ? 'photo' then v_photo ->> 'path' else photo_path end,
      photo_thumb_path = case when p_recipe ? 'photo' then v_photo ->> 'thumb_path' else photo_thumb_path end,
      photo_width = case when p_recipe ? 'photo' then (v_photo ->> 'width')::integer else photo_width end,
      photo_height = case when p_recipe ? 'photo' then (v_photo ->> 'height')::integer else photo_height end,
      deleted_at = null, updated_at = now()
    where id = v_id;
  else
    insert into public.recipes (id, workspace_id, owner_id, owner_role, name, yield_servings, cooked_weight_g, how_to,
      description, categories, prep_minutes, cook_minutes, photo_path, photo_thumb_path, photo_width, photo_height)
    values (coalesce(v_id, gen_random_uuid()), v_ws, v_uid, v_role, v_name, v_yield, v_cooked, v_how,
      v_desc, coalesce(v_cats, '{}'), v_prep, v_cook, v_photo ->> 'path', v_photo ->> 'thumb_path', (v_photo ->> 'width')::integer, (v_photo ->> 'height')::integer)
    returning * into v_recipe;
    v_id := v_recipe.id;
  end if;

  delete from public.recipe_ingredients where recipe_id = v_id;
  insert into public.recipe_ingredients (recipe_id, position, food_version_id, name, brand, serving_label, quantity, grams)
  select v_id, (x ->> 'position')::smallint, (x ->> 'food_version_id')::uuid, x ->> 'name', x ->> 'brand',
    x ->> 'serving_label', (x ->> 'quantity')::numeric, (x ->> 'grams')::numeric
  from jsonb_array_elements(v_ings) x;

  -- Version: only when the numbers or the name changed.
  if v_recipe.current_version_id is not null then
    select to_jsonb(rv) - array['id', 'recipe_id', 'created_by', 'created_at'] into v_cur
    from public.recipe_versions rv where rv.id = v_recipe.current_version_id;
    if v_cur = v_new then
      return jsonb_build_object('recipe_id', v_id, 'version_id', v_recipe.current_version_id);
    end if;
  end if;
  insert into public.recipe_versions
  select (jsonb_populate_record(null::public.recipe_versions,
    v_new || jsonb_build_object('id', gen_random_uuid(), 'recipe_id', v_id, 'created_by', v_uid, 'created_at', now()))).*
  returning id into v_ver;
  update public.recipes set current_version_id = v_ver where id = v_id;
  return jsonb_build_object('recipe_id', v_id, 'version_id', v_ver);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- share_recipe / unshare_recipe (coach of the recipe's workspace; coach recipes only)
-- ---------------------------------------------------------------------------------------------------------------
-- Shares a live coach recipe with 1 to 200 current clients of its workspace (all or nothing). Returns how many are new
-- (already shared ones are skipped). The client's bell reads recipe_shares.created_at (owner: bell only, no push).
-- 42501 not allowed / not a client, 22023 bad input, PT429 too many calls.
create function public.share_recipe(p_recipe_id uuid, p_client_ids uuid[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_ws uuid;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  select workspace_id into v_ws from public.recipes where id = p_recipe_id and owner_role = 'coach';
  if v_ws is null or not public.is_coach_of(v_ws) then
    raise exception 'You cannot share this recipe.' using errcode = '42501';
  end if;
  if p_client_ids is null or cardinality(p_client_ids) not between 1 and 200 or array_position(p_client_ids, null) is not null then
    raise exception 'Pick 1 to 200 clients.' using errcode = '22023';
  end if;
  foreach v_id in array p_client_ids loop
    if not public.is_client_in(v_ws, v_id) then
      raise exception 'Every person must be a client of this workspace.' using errcode = '42501';
    end if;
  end loop;
  if not private.rate_take('recipe_share:' || v_uid::text, interval '1 minute', 30) then
    raise exception 'rate_limited' using errcode = 'PT429', hint = 'Too many changes. Try again in a minute.';
  end if;
  return private.recipe_share_add(p_recipe_id, p_client_ids, v_uid);
end;
$$;

-- Removes shares (former clients too). The recipe disappears for them; items they already logged stay as they are.
-- Returns how many were removed. 42501 not allowed, 22023 bad input.
create function public.unshare_recipe(p_recipe_id uuid, p_client_ids uuid[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_ws uuid;
  v_n integer;
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  select workspace_id into v_ws from public.recipes where id = p_recipe_id and owner_role = 'coach';
  if v_ws is null or not public.is_coach_of(v_ws) then
    raise exception 'You cannot change this recipe.' using errcode = '42501';
  end if;
  if p_client_ids is null or cardinality(p_client_ids) not between 1 and 200 or array_position(p_client_ids, null) is not null then
    raise exception 'Pick 1 to 200 clients.' using errcode = '22023';
  end if;
  delete from public.recipe_shares where recipe_id = p_recipe_id and workspace_id = v_ws and client_id = any (p_client_ids);
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- add_meal_items / update_meal_item: as in 20261213600000_meal_items_client_key.sql and 20261212200000_n2_food_db.sql,
-- with recipe items allowed (lines marked "recipes"). Same signatures and grants.
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.add_meal_items(p_meal_id uuid, p_items jsonb) returns uuid[]
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_meal public.meals;
  v_count integer;
  v_pos integer;
  v_ids uuid[] := '{}';
  v_id uuid;
  it jsonb;
  v_ver uuid;
  v_vals jsonb;
  v_key uuid;
  v_is_recipe boolean; -- recipes
  v_recipe public.recipes; -- recipes
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 30 then
    raise exception 'Add 1 to 30 items.' using errcode = '22023';
  end if;
  select * into v_meal from public.meals where id = p_meal_id for update;
  if not found or v_meal.client_id <> v_uid or not public.is_client_in(v_meal.workspace_id, v_uid) then
    raise exception 'You cannot add to this meal.' using errcode = '42501';
  end if;
  if not private.rate_take('meal_items:' || v_uid::text, interval '1 minute', 120) then
    raise exception 'rate_limited' using errcode = 'PT429', hint = 'Too many food changes. Try again in a minute.';
  end if;
  select count(*), coalesce(max(position) + 1, 0) into v_count, v_pos from public.meal_items where meal_id = p_meal_id;
  if v_count + jsonb_array_length(p_items) > 30 then
    raise exception 'A meal holds at most 30 items.' using errcode = '54000';
  end if;
  for it in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(it) <> 'object' or jsonb_typeof(it -> 'serving_label') is distinct from 'string'
       or jsonb_typeof(it -> 'quantity') is distinct from 'number' then
      raise exception 'An item needs a food, serving and amount.' using errcode = '22023';
    end if;
    -- recipes: exactly one of food_version_id / recipe_version_id
    v_is_recipe := it ? 'recipe_version_id' and jsonb_typeof(it -> 'recipe_version_id') <> 'null';
    if v_is_recipe then
      if (it ? 'food_version_id' and jsonb_typeof(it -> 'food_version_id') <> 'null')
         or jsonb_typeof(it -> 'recipe_version_id') <> 'string'
         or (it ->> 'recipe_version_id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        raise exception 'An item needs a food.' using errcode = '22023';
      end if;
    elsif jsonb_typeof(it -> 'food_version_id') is distinct from 'string'
       or (it ->> 'food_version_id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'An item needs a food.' using errcode = '22023';
    end if;
    v_key := null;
    if it ? 'client_key' and jsonb_typeof(it -> 'client_key') <> 'null' then
      if jsonb_typeof(it -> 'client_key') <> 'string'
         or (it ->> 'client_key') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        raise exception 'An item key is not valid.' using errcode = '22023';
      end if;
      v_key := (it ->> 'client_key')::uuid;
      select id into v_id from public.meal_items where meal_id = p_meal_id and client_key = v_key;
      if found then
        v_ids := v_ids || v_id;
        continue;
      end if;
    end if;
    if v_is_recipe then -- recipes: own live recipe, or a live coach recipe shared with the caller, in the meal's workspace
      v_ver := (it ->> 'recipe_version_id')::uuid;
      select r.* into v_recipe from public.recipe_versions rv join public.recipes r on r.id = rv.recipe_id where rv.id = v_ver;
      if not found or not private.recipe_usable_by(v_recipe, v_meal.workspace_id, v_uid) then
        raise exception 'You cannot use this recipe.' using errcode = '42501';
      end if;
      v_vals := private.recipe_item_values(v_ver, it ->> 'serving_label', (it ->> 'quantity')::numeric);
    else
      v_ver := (it ->> 'food_version_id')::uuid;
      if not exists (select 1 from public.food_versions fv join public.foods f on f.id = fv.food_id
        where fv.id = v_ver and f.deleted_at is null
          and (f.kind in ('usda', 'off', 'ref')
            or (f.workspace_id = v_meal.workspace_id and (f.owner_role = 'coach' or f.owner_id = v_uid)))) then
        raise exception 'You cannot use this food.' using errcode = '42501';
      end if;
      v_vals := private.food_item_values(v_ver, it ->> 'serving_label', (it ->> 'quantity')::numeric);
    end if;
    insert into public.meal_items (meal_id, workspace_id, client_id, position, food_version_id, recipe_version_id, name,
      brand, serving_label, quantity, grams, kcal, protein_g, carbs_g, fat_g, fiber_g, client_key)
    values (p_meal_id, v_meal.workspace_id, v_uid, v_pos, case when v_is_recipe then null else v_ver end,
      case when v_is_recipe then v_ver end, v_vals ->> 'name', v_vals ->> 'brand',
      btrim(it ->> 'serving_label'), (it ->> 'quantity')::numeric, (v_vals ->> 'grams')::numeric,
      (v_vals ->> 'kcal')::numeric, (v_vals ->> 'protein')::numeric, (v_vals ->> 'carbs')::numeric,
      (v_vals ->> 'fat')::numeric, (v_vals ->> 'fiber')::numeric, v_key)
    returning id into v_id;
    v_ids := v_ids || v_id;
    v_pos := v_pos + 1;
  end loop;
  return v_ids;
end;
$$;

-- Changing the amount of a logged recipe item recomputes from the version it already points at (no share needed:
-- it reveals nothing new and keeps a client's own log editable after an unshare).
create or replace function public.update_meal_item(p_item_id uuid, p_quantity numeric, p_serving_label text default null,
  p_position integer default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_item public.meal_items;
  v_label text;
  v_vals jsonb;
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  select * into v_item from public.meal_items where id = p_item_id for update;
  if not found or v_item.client_id <> v_uid or not public.is_client_in(v_item.workspace_id, v_uid) then
    raise exception 'You cannot change this item.' using errcode = '42501';
  end if;
  if p_position is not null and p_position not between 0 and 99 then
    raise exception 'The position is not valid.' using errcode = '22023';
  end if;
  if not private.rate_take('meal_items:' || v_uid::text, interval '1 minute', 120) then
    raise exception 'rate_limited' using errcode = 'PT429', hint = 'Too many food changes. Try again in a minute.';
  end if;
  v_label := btrim(coalesce(p_serving_label, v_item.serving_label));
  if v_item.recipe_version_id is not null then -- recipes
    v_vals := private.recipe_item_values(v_item.recipe_version_id, v_label, p_quantity);
  else
    v_vals := private.food_item_values(v_item.food_version_id, v_label, p_quantity);
  end if;
  update public.meal_items set serving_label = v_label, quantity = p_quantity, grams = (v_vals ->> 'grams')::numeric,
    kcal = (v_vals ->> 'kcal')::numeric, protein_g = (v_vals ->> 'protein')::numeric, carbs_g = (v_vals ->> 'carbs')::numeric,
    fat_g = (v_vals ->> 'fat')::numeric, fiber_g = (v_vals ->> 'fiber')::numeric,
    position = coalesce(p_position, position)
  where id = p_item_id;
end;
$$;

revoke execute on function public.save_recipe(jsonb, jsonb), public.share_recipe(uuid, uuid[]),
  public.unshare_recipe(uuid, uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.save_recipe(jsonb, jsonb), public.share_recipe(uuid, uuid[]),
  public.unshare_recipe(uuid, uuid[]) to authenticated;
-- create or replace keeps the existing grants of add_meal_items / update_meal_item (authenticated only).

-- ---------------------------------------------------------------------------------------------------------------
-- Storage: recipe-photos, {workspace}/{recipe}-{photo}.{webp|jpg} and {…}-thumb.{ext}. Private.
--  Saved recipe:  read = a coach of the workspace, or a current client who can see the recipe (own, or a live shared
--                 coach recipe); write/delete = a coach for a coach recipe, the owner (current client) for their own.
--  Not saved yet (photo uploaded before save_recipe, like coach meals): write = a coach or current client of the
--                 workspace; read = a coach of the workspace only.
--  A recipe id from another workspace, or a malformed name: false.
-- ---------------------------------------------------------------------------------------------------------------
create function public.can_access_recipe_photo(p_name text, p_write boolean) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_ws uuid;
  v_recipe public.recipes;
begin
  if v_uid is null or p_name is null or p_name !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(-thumb)?\.(webp|jpg)$' then
    return false;
  end if;
  v_ws := split_part(p_name, '/', 1)::uuid;
  select * into v_recipe from public.recipes where id = substr(split_part(p_name, '/', 2), 1, 36)::uuid;
  if not found then
    if p_write then
      return public.is_coach_of(v_ws) or public.is_client_in(v_ws, v_uid);
    end if;
    return public.is_coach_of(v_ws);
  end if;
  if v_recipe.workspace_id <> v_ws then
    return false;
  end if;
  if p_write then
    return (v_recipe.owner_role = 'coach' and public.is_coach_of(v_ws))
      or (v_recipe.owner_role = 'client' and v_recipe.owner_id = v_uid and public.is_client_in(v_ws, v_uid));
  end if;
  return public.is_coach_of(v_ws)
    or (public.is_client_in(v_ws, v_uid) and private.recipe_usable_by(v_recipe, v_ws, v_uid));
end;
$$;
revoke execute on function public.can_access_recipe_photo(text, boolean) from public, anon, authenticated, service_role;
grant execute on function public.can_access_recipe_photo(text, boolean) to authenticated;

-- 200 KB per file: the app sends ~150 KB photos (1600 px max) and ~20 KB thumbs.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('recipe-photos', 'recipe-photos', false, 204800, array['image/webp', 'image/jpeg'])
on conflict (id) do update
  set public = false, file_size_limit = 204800, allowed_mime_types = array['image/webp', 'image/jpeg'];

create policy recipe_photos_select on storage.objects for select to authenticated
  using (bucket_id = 'recipe-photos' and public.can_access_recipe_photo(name, false));
create policy recipe_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'recipe-photos' and public.can_access_recipe_photo(name, true));
create policy recipe_photos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'recipe-photos' and public.can_access_recipe_photo(name, true));

-- ---------------------------------------------------------------------------------------------------------------
-- Account and workspace deletion
-- ---------------------------------------------------------------------------------------------------------------
-- A client's account goes: owner_id is set null by the foreign key (it cannot cascade: coach recipes must outlive a
-- staff coach, and logged items point at versions). For a client's own recipe this trigger also hides it and clears
-- the steps, description and photo, so nothing personal stays visible to the coach (the numbers stay in the versions, like foods).
create function private.recipes_owner_gone() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.owner_id is null and old.owner_id is not null and new.owner_role = 'client' then
    new.deleted_at := coalesce(new.deleted_at, now());
    new.how_to := '';
    new.description := null;
    new.photo_path := null;
    new.photo_thumb_path := null;
    new.photo_width := null;
    new.photo_height := null;
  end if;
  return new;
end;
$$;
revoke execute on function private.recipes_owner_gone() from public, anon, authenticated, service_role;
create trigger recipes_owner_gone before update of owner_id on public.recipes
  for each row execute function private.recipes_owner_gone();

-- The Edge Function deleting an account lists the user's files here: as in 20261214800300_group_chat_deletion.sql,
-- plus the photos of the user's own client recipes (files they uploaded are already caught by owner_id).
create or replace function public.storage_objects_for_user(p_user uuid) returns table (bucket_id text, name text)
language sql stable security definer set search_path = '' as $$
  select o.bucket_id, o.name
  from storage.objects o
  where (o.bucket_id = 'avatars' and split_part(o.name, '/', 1) = p_user::text)
     or (o.bucket_id in ('client-documents', 'scan-attachments', 'meal-photos', 'community-images', 'progress-photos')
         and split_part(o.name, '/', 2) = p_user::text)
     or (o.bucket_id = 'message-images'
         and split_part(o.name, '/', 2) in (select c.id::text from public.conversations c where c.client_id = p_user))
     or (o.bucket_id = 'group-chat-images' and split_part(o.name, '/', 3) = p_user::text)
     or (o.bucket_id = 'recipe-photos'
         and substr(split_part(o.name, '/', 2), 1, 36) in (select r.id::text from public.recipes r
           where r.owner_id = p_user and r.owner_role = 'client'))
     or o.owner_id = p_user::text
     or o.owner = p_user
  order by o.bucket_id, o.name;
$$;
revoke execute on function public.storage_objects_for_user(uuid) from public, anon, authenticated;
grant execute on function public.storage_objects_for_user(uuid) to service_role;

-- Workspace deletion: as in 20261216100000_group_chat_icon.sql, plus recipe-photos (workspace folders).
create or replace function public.admin_coach_delete_files(p_workspace_id uuid, p_user_ids uuid[] default '{}')
returns table (bucket_id text, name text)
language sql stable security definer set search_path = '' as $$
  select o.bucket_id, o.name
  from storage.objects o
  where o.bucket_id in ('client-documents', 'scan-attachments', 'meal-photos', 'community-images', 'message-images',
                        'coach-meal-photos', 'exercise-override-photos', 'coaching-logos', 'progress-photos',
                        'group-chat-images', 'group-chat-icons', 'recipe-photos')
    and split_part(o.name, '/', 1) = p_workspace_id::text
  union
  select o.bucket_id, o.name
  from storage.objects o
  where o.bucket_id = 'exercise-images'
    and split_part(o.name, '/', 1) = 'custom'
    and split_part(o.name, '/', 2) = p_workspace_id::text
  union
  select f.bucket_id, f.name
  from unnest(coalesce(p_user_ids, '{}')) as u(id)
  cross join lateral public.storage_objects_for_user(u.id) f
  order by 1, 2;
$$;
revoke execute on function public.admin_coach_delete_files(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.admin_coach_delete_files(uuid, uuid[]) to service_role;
