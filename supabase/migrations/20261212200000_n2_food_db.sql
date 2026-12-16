-- N2 food database (plan: sovafit-ops/plans/nutrition/n2-plan.md, PR 2): a food catalogue with immutable nutrient
-- versions, and items inside a meal. Recipes (tables, versions, shares, photos) come in a later migration (PR 5).
--
--  foods          one row per food: kind usda | off (global cache, written only by cache_external_food) or custom
--                 (a coach's pantry for the workspace, or one client's own foods).
--  food_versions  immutable nutrients per 100 g + serving options. Editing a food or refreshing a cached one adds a version.
--  meal_items     what a client ate in a meal: points at a version and copies name, grams and the core five numbers,
--                 so history never moves. A trigger keeps meals.calories/protein_g/carbs_g/fat_g equal to the item sums.
--
-- Meals without items (photo, quick macros) and coach meals are untouched. Nobody writes these tables directly
-- (no insert/update/delete grant): every change goes through the SECURITY DEFINER functions at the end.
-- Deploy this BEFORE the app and web code that call the functions.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------------------
create table public.foods (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('usda', 'off', 'custom')),
  -- usda: the FDC id, off: the barcode. Null for custom foods.
  source_id text check (source_id is null or char_length(source_id) between 1 and 40),
  workspace_id uuid references public.workspaces on delete cascade,
  -- Set null (not cascade) when the owner's account goes: clients' logged items keep their link to the version.
  owner_id uuid references auth.users on delete set null,
  owner_role text check (owner_role in ('coach', 'client')),
  name text not null check (char_length(name) between 1 and 120 and name = btrim(name)),
  brand text check (brand is null or (char_length(brand) between 1 and 80 and brand = btrim(brand))),
  current_version_id uuid,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  check (
    (kind = 'custom' and source_id is null and workspace_id is not null and owner_role is not null)
    or (kind in ('usda', 'off') and source_id is not null and workspace_id is null and owner_id is null and owner_role is null)
  )
);
create unique index foods_source_idx on public.foods (kind, source_id) where kind in ('usda', 'off');
create index foods_workspace_owner_idx on public.foods (workspace_id, owner_id);
create index foods_owner_idx on public.foods (owner_id);
create index foods_name_idx on public.foods (lower(name) text_pattern_ops) where deleted_at is null;

create table public.food_versions (
  id uuid primary key default gen_random_uuid(),
  food_id uuid not null references public.foods on delete cascade,
  -- Name and brand as they were when this version was made (items copy them from here).
  name text not null check (char_length(name) between 1 and 120),
  brand text check (brand is null or char_length(brand) between 1 and 80),
  -- Per 100 g.
  kcal numeric(6, 1) not null check (kcal between 0 and 1000),
  protein_g numeric(6, 2) not null check (protein_g between 0 and 100),
  carbs_g numeric(6, 2) not null check (carbs_g between 0 and 100),
  fat_g numeric(6, 2) not null check (fat_g between 0 and 100),
  fiber_g numeric(6, 2) not null default 0 check (fiber_g between 0 and 100),
  sugar_g numeric(6, 2) not null default 0 check (sugar_g between 0 and 100),
  sat_fat_g numeric(6, 2) not null default 0 check (sat_fat_g between 0 and 100),
  sodium_mg numeric(8, 1) not null default 0 check (sodium_mg between 0 and 40000),
  -- Curated extra micronutrients, {key: number}; checked by private.food_values.
  micros jsonb not null default '{}' check (jsonb_typeof(micros) = 'object' and pg_column_size(micros) <= 1500),
  -- [{label, grams}], at most 20.
  servings jsonb not null default '[]' check (jsonb_typeof(servings) = 'array' and jsonb_array_length(servings) <= 20
    and pg_column_size(servings) <= 3000),
  source_fetched_at timestamptz,
  license text check (license in ('usda_cc0', 'odbl')),
  created_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now()
);
create index food_versions_food_idx on public.food_versions (food_id, created_at desc);
create index food_versions_created_by_idx on public.food_versions (created_by);

alter table public.foods add constraint foods_current_version_fk
  foreign key (current_version_id) references public.food_versions (id);
create index foods_current_version_idx on public.foods (current_version_id);

-- Versions never change. Updates are refused (except the account-deletion set-null of created_by); a delete is allowed only as part of a cascade (pg_trigger_depth > 0),
-- so removing a workspace or account still works. Nobody has a delete grant anyway.
create function public.food_versions_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if pg_trigger_depth() = 1 then
      raise exception 'A food version cannot be changed.' using errcode = '42501';
    end if;
    return old;
  end if;
  -- The one allowed update: created_by set to null by the cascade when the author's account is deleted.
  if pg_trigger_depth() > 1 and new.created_by is null
     and to_jsonb(new) - 'created_by' = to_jsonb(old) - 'created_by' then
    return new;
  end if;
  raise exception 'A food version cannot be changed.' using errcode = '42501';
end;
$$;
create trigger food_versions_immutable before update or delete on public.food_versions
  for each row execute function public.food_versions_immutable();

create table public.meal_items (
  id uuid primary key default gen_random_uuid(),
  meal_id uuid not null references public.meals on delete cascade,
  workspace_id uuid not null references public.workspaces on delete cascade,
  client_id uuid not null references auth.users on delete cascade,
  position smallint not null default 0 check (position between 0 and 99),
  -- Exactly one of the two. No foreign key on recipe_version_id yet: recipes arrive in a later migration (which adds
  -- the key) and add_meal_items refuses recipe items until then. NO ACTION (not cascade): a used version cannot go,
  -- except together with its meal (same statement).
  food_version_id uuid references public.food_versions,
  recipe_version_id uuid,
  name text not null check (char_length(name) between 1 and 120),
  brand text check (brand is null or char_length(brand) between 1 and 80),
  serving_label text not null check (char_length(serving_label) between 1 and 40),
  quantity numeric(8, 2) not null check (quantity > 0 and quantity <= 10000),
  grams numeric(7, 1) not null check (grams > 0 and grams <= 5000),
  kcal numeric(5, 0) not null check (kcal between 0 and 10000),
  protein_g numeric(5, 1) not null check (protein_g between 0 and 1000),
  carbs_g numeric(5, 1) not null check (carbs_g between 0 and 1000),
  fat_g numeric(5, 1) not null check (fat_g between 0 and 1000),
  fiber_g numeric(5, 1) not null check (fiber_g between 0 and 1000),
  created_at timestamptz not null default now(),
  check (num_nonnulls(food_version_id, recipe_version_id) = 1)
);
create index meal_items_meal_idx on public.meal_items (meal_id, position);
create index meal_items_client_idx on public.meal_items (client_id);
create index meal_items_workspace_client_idx on public.meal_items (workspace_id, client_id);
create index meal_items_food_version_idx on public.meal_items (food_version_id);

-- ---------------------------------------------------------------------------------------------------------------
-- Meal totals: meals.calories/protein_g/carbs_g/fat_g = sum of the items (so targets, coach views and the rest keep
-- working unchanged). With no items left the totals are 0 (a meal must keep at least one number).
-- ---------------------------------------------------------------------------------------------------------------
create function public.meal_items_sum() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_meal uuid := case when tg_op = 'DELETE' then old.meal_id else new.meal_id end;
begin
  update public.meals m set
    calories = (select coalesce(sum(i.kcal), 0) from public.meal_items i where i.meal_id = v_meal),
    protein_g = (select coalesce(sum(i.protein_g), 0) from public.meal_items i where i.meal_id = v_meal),
    carbs_g = (select coalesce(sum(i.carbs_g), 0) from public.meal_items i where i.meal_id = v_meal),
    fat_g = (select coalesce(sum(i.fat_g), 0) from public.meal_items i where i.meal_id = v_meal)
  where m.id = v_meal;
  return null;
end;
$$;
create trigger meal_items_sum after insert or update or delete on public.meal_items
  for each row execute function public.meal_items_sum();

-- A meal that has items keeps the item sums: a direct edit of the four totals (depth 1 = the client's own update, not
-- the sum trigger above, which runs one level deeper) is ignored.
create function public.meals_keep_item_sums() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if pg_trigger_depth() = 1 and exists (select 1 from public.meal_items i where i.meal_id = new.id) then
    new.calories := old.calories;
    new.protein_g := old.protein_g;
    new.carbs_g := old.carbs_g;
    new.fat_g := old.fat_g;
  end if;
  return new;
end;
$$;
create trigger meals_keep_item_sums before update on public.meals
  for each row execute function public.meals_keep_item_sums();

-- ---------------------------------------------------------------------------------------------------------------
-- Privileges and RLS: read only for signed-in users; no write grant on any of the three.
-- ---------------------------------------------------------------------------------------------------------------
revoke all on table public.foods, public.food_versions, public.meal_items from anon, authenticated, service_role;
grant select on public.foods, public.food_versions, public.meal_items to authenticated;
grant select on public.foods, public.food_versions, public.meal_items to service_role;

alter table public.foods enable row level security;
alter table public.food_versions enable row level security;
alter table public.meal_items enable row level security;

-- Foods: usda/off for every signed-in user. Custom: the coach of the workspace reads every custom food there (the coach's
-- own pantry and clients' foods, read-only); a current client reads the coach pantry and their own foods.
create policy foods_select on public.foods for select to authenticated
  using (kind in ('usda', 'off')
    or workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or (workspace_id = any ((select public.my_client_workspaces())::uuid[])
      and (owner_role = 'coach' or owner_id = (select auth.uid()))));
-- A version is visible with its food (the subquery runs the foods policy as the caller).
create policy food_versions_select on public.food_versions for select to authenticated
  using (exists (select 1 from public.foods f where f.id = food_versions.food_id));
-- Items: like meals. The coach reads the workspace's; a current client reads their own.
create policy meal_items_select on public.meal_items for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or (client_id = (select auth.uid()) and workspace_id = any ((select public.my_client_workspaces())::uuid[])));

-- Coach two-step (20261121010000_coach_db_enforcement.sql), like every other table with a workspace_id.
create policy coach_two_step on public.foods as restrictive for all to authenticated
  using (workspace_id is null or workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id is null or workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));
create policy coach_two_step on public.meal_items as restrictive for all to authenticated
  using (workspace_id is null or workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id is null or workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));

-- ---------------------------------------------------------------------------------------------------------------
-- Private helpers (no one can call them; the functions below run as their owner).
-- ---------------------------------------------------------------------------------------------------------------
-- A bounded number from a jsonb object. Null when absent and not required; 22023 for anything else.
create function private.food_num(p jsonb, p_key text, p_lo numeric, p_hi numeric, p_required boolean)
returns numeric
language plpgsql immutable set search_path = '' as $$
declare
  v numeric;
begin
  if p -> p_key is null or jsonb_typeof(p -> p_key) = 'null' then
    if p_required then
      raise exception '% is required.', p_key using errcode = '22023';
    end if;
    return null;
  end if;
  if jsonb_typeof(p -> p_key) <> 'number' then
    raise exception '% must be a number.', p_key using errcode = '22023';
  end if;
  v := (p ->> p_key)::numeric;
  if v < p_lo or v > p_hi then
    raise exception '% is out of range.', p_key using errcode = '22023';
  end if;
  return v;
end;
$$;

-- Validates untrusted food data and returns it normalised (rounded to the column sizes): the one place bounds live.
-- Keys: name, brand, kcal, protein, carbs, fat, fiber, sugar, sat_fat, sodium, micros {key: number}, servings [{label, grams}].
create function private.food_values(p jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  v_name text := btrim(p ->> 'name');
  v_brand text := nullif(btrim(coalesce(p ->> 'brand', '')), '');
  v_micros jsonb := '{}';
  v_servings jsonb := '[]';
  e record;
  v_label text;
  v_grams numeric;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'The food is not valid.' using errcode = '22023';
  end if;
  if jsonb_typeof(p -> 'name') is distinct from 'string' or v_name is null or char_length(v_name) not between 1 and 120 then
    raise exception 'The name must be 1 to 120 characters.' using errcode = '22023';
  end if;
  if p -> 'brand' is not null and jsonb_typeof(p -> 'brand') not in ('string', 'null') then
    raise exception 'The brand is not valid.' using errcode = '22023';
  end if;
  if v_brand is not null and char_length(v_brand) > 80 then
    raise exception 'The brand must be 80 characters or fewer.' using errcode = '22023';
  end if;
  if p ? 'micros' and jsonb_typeof(p -> 'micros') <> 'null' then
    if jsonb_typeof(p -> 'micros') <> 'object' or (select count(*) from jsonb_object_keys(p -> 'micros')) > 25 then
      raise exception 'The micronutrients are not valid.' using errcode = '22023';
    end if;
    for e in select key, value from jsonb_each(p -> 'micros') loop
      if e.key !~ '^[a-zA-Z][a-zA-Z0-9]{0,29}$' or jsonb_typeof(e.value) <> 'number'
         or (e.value #>> '{}')::numeric not between 0 and 1000000 then
        raise exception 'The micronutrients are not valid.' using errcode = '22023';
      end if;
      v_micros := v_micros || jsonb_build_object(e.key, round((e.value #>> '{}')::numeric, 2));
    end loop;
  end if;
  if p ? 'servings' and jsonb_typeof(p -> 'servings') <> 'null' then
    if jsonb_typeof(p -> 'servings') <> 'array' or jsonb_array_length(p -> 'servings') > 20 then
      raise exception 'At most 20 servings.' using errcode = '22023';
    end if;
    for e in select value from jsonb_array_elements(p -> 'servings') loop
      if jsonb_typeof(e.value) <> 'object' or jsonb_typeof(e.value -> 'label') is distinct from 'string'
         or jsonb_typeof(e.value -> 'grams') is distinct from 'number' then
        raise exception 'A serving needs a label and grams.' using errcode = '22023';
      end if;
      v_label := btrim(e.value ->> 'label');
      v_grams := (e.value ->> 'grams')::numeric;
      if char_length(v_label) not between 1 and 40 or v_grams <= 0 or v_grams > 5000 then
        raise exception 'A serving is not valid.' using errcode = '22023';
      end if;
      v_servings := v_servings || jsonb_build_array(jsonb_build_object('label', v_label, 'grams', round(v_grams, 2)));
    end loop;
  end if;
  return jsonb_build_object(
    'name', v_name, 'brand', v_brand,
    'kcal', round(private.food_num(p, 'kcal', 0, 1000, true), 1),
    'protein', round(private.food_num(p, 'protein', 0, 100, true), 2),
    'carbs', round(private.food_num(p, 'carbs', 0, 100, true), 2),
    'fat', round(private.food_num(p, 'fat', 0, 100, true), 2),
    'fiber', round(coalesce(private.food_num(p, 'fiber', 0, 100, false), 0), 2),
    'sugar', round(coalesce(private.food_num(p, 'sugar', 0, 100, false), 0), 2),
    'sat_fat', round(coalesce(private.food_num(p, 'sat_fat', 0, 100, false), 0), 2),
    'sodium', round(coalesce(private.food_num(p, 'sodium', 0, 40000, false), 0), 1),
    'micros', v_micros, 'servings', v_servings);
end;
$$;

-- The same shape, from a stored version (to see whether a refreshed food actually changed).
create function private.food_version_values(p_version_id uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('name', v.name, 'brand', v.brand, 'kcal', v.kcal, 'protein', v.protein_g, 'carbs', v.carbs_g,
    'fat', v.fat_g, 'fiber', v.fiber_g, 'sugar', v.sugar_g, 'sat_fat', v.sat_fat_g, 'sodium', v.sodium_mg,
    'micros', v.micros, 'servings', v.servings)
  from public.food_versions v where v.id = p_version_id;
$$;

-- Adds a version from normalised values and makes it the food's current one. Returns the version id.
create function private.food_add_version(p_food_id uuid, p_vals jsonb, p_fetched timestamptz, p_license text, p_by uuid)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  insert into public.food_versions (food_id, name, brand, kcal, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sat_fat_g,
    sodium_mg, micros, servings, source_fetched_at, license, created_by)
  values (p_food_id, p_vals ->> 'name', p_vals ->> 'brand', (p_vals ->> 'kcal')::numeric, (p_vals ->> 'protein')::numeric,
    (p_vals ->> 'carbs')::numeric, (p_vals ->> 'fat')::numeric, (p_vals ->> 'fiber')::numeric, (p_vals ->> 'sugar')::numeric,
    (p_vals ->> 'sat_fat')::numeric, (p_vals ->> 'sodium')::numeric, p_vals -> 'micros', p_vals -> 'servings',
    p_fetched, p_license, p_by)
  returning id into v_id;
  update public.foods set current_version_id = v_id, name = p_vals ->> 'name', brand = p_vals ->> 'brand'
  where id = p_food_id;
  return v_id;
end;
$$;

-- Grams and the core five numbers for `quantity` of a serving option, rounded like the shared package
-- (packages/shared/src/nutrition/food-nutrients.ts): grams to 1 decimal, kcal whole, the rest to 1 decimal.
-- Serving options: the version's own, then '100 g', 'g' and 'oz', as servingChoices does.
create function private.food_item_values(p_version_id uuid, p_serving_label text, p_quantity numeric)
returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v public.food_versions;
  v_unit numeric;
  v_grams numeric;
begin
  select * into v from public.food_versions where id = p_version_id;
  if p_quantity is null or p_quantity <= 0 or p_quantity > 10000 then
    raise exception 'The amount is not valid.' using errcode = '22023';
  end if;
  select (s ->> 'grams')::numeric into v_unit from jsonb_array_elements(v.servings) s
    where lower(s ->> 'label') = lower(btrim(p_serving_label)) limit 1;
  if v_unit is null then
    v_unit := case lower(btrim(p_serving_label)) when '100 g' then 100 when 'g' then 1 when 'oz' then 28.35 end;
  end if;
  if v_unit is null then
    raise exception 'This food has no such serving.' using errcode = '22023';
  end if;
  v_grams := round(v_unit * p_quantity, 1);
  if v_grams <= 0 or v_grams > 5000 then
    raise exception 'The amount is not valid.' using errcode = '22023';
  end if;
  return jsonb_build_object('grams', v_grams, 'name', v.name, 'brand', v.brand,
    'kcal', round(v.kcal * v_grams / 100), 'protein', round(v.protein_g * v_grams / 100, 1),
    'carbs', round(v.carbs_g * v_grams / 100, 1), 'fat', round(v.fat_g * v_grams / 100, 1),
    'fiber', round(v.fiber_g * v_grams / 100, 1));
end;
$$;

revoke execute on function public.food_versions_immutable(), public.meal_items_sum(), public.meals_keep_item_sums(),
  private.food_num(jsonb, text, numeric, numeric, boolean), private.food_values(jsonb),
  private.food_version_values(uuid), private.food_add_version(uuid, jsonb, timestamptz, text, uuid),
  private.food_item_values(uuid, text, numeric) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- Functions the apps call
-- ---------------------------------------------------------------------------------------------------------------

-- Adds items to the caller's own meal. p_items: [{food_version_id, serving_label, quantity}] (recipe items come later).
-- The caller must be a current client of the meal's workspace and able to read the food (usda/off, the workspace coach
-- pantry, or their own custom food, not deleted). Grams and nutrients are computed here, never taken from the caller.
-- Returns the new item ids in order. 42501 not allowed, 22023 bad input, PT429 too many calls, 54000 too many items.
create function public.add_meal_items(p_meal_id uuid, p_items jsonb) returns uuid[]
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
    if it ? 'recipe_version_id' and jsonb_typeof(it -> 'recipe_version_id') <> 'null' then
      raise exception 'Recipes are not available yet.' using errcode = '0A000';
    end if;
    if jsonb_typeof(it -> 'food_version_id') is distinct from 'string'
       or (it ->> 'food_version_id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'An item needs a food.' using errcode = '22023';
    end if;
    v_ver := (it ->> 'food_version_id')::uuid;
    if not exists (select 1 from public.food_versions fv join public.foods f on f.id = fv.food_id
      where fv.id = v_ver and f.deleted_at is null
        and (f.kind in ('usda', 'off')
          or (f.workspace_id = v_meal.workspace_id and (f.owner_role = 'coach' or f.owner_id = v_uid)))) then
      raise exception 'You cannot use this food.' using errcode = '42501';
    end if;
    v_vals := private.food_item_values(v_ver, it ->> 'serving_label', (it ->> 'quantity')::numeric);
    insert into public.meal_items (meal_id, workspace_id, client_id, position, food_version_id, name, brand, serving_label,
      quantity, grams, kcal, protein_g, carbs_g, fat_g, fiber_g)
    values (p_meal_id, v_meal.workspace_id, v_uid, v_pos, v_ver, v_vals ->> 'name', v_vals ->> 'brand',
      btrim(it ->> 'serving_label'), (it ->> 'quantity')::numeric, (v_vals ->> 'grams')::numeric,
      (v_vals ->> 'kcal')::numeric, (v_vals ->> 'protein')::numeric, (v_vals ->> 'carbs')::numeric,
      (v_vals ->> 'fat')::numeric, (v_vals ->> 'fiber')::numeric)
    returning id into v_id;
    v_ids := v_ids || v_id;
    v_pos := v_pos + 1;
  end loop;
  return v_ids;
end;
$$;

-- Changes the amount (and optionally the serving and the position) of an item in the caller's own meal; the numbers
-- are recomputed from the item's saved version.
create function public.update_meal_item(p_item_id uuid, p_quantity numeric, p_serving_label text default null,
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
  if v_item.food_version_id is null then
    raise exception 'Recipes are not available yet.' using errcode = '0A000';
  end if;
  if p_position is not null and p_position not between 0 and 99 then
    raise exception 'The position is not valid.' using errcode = '22023';
  end if;
  if not private.rate_take('meal_items:' || v_uid::text, interval '1 minute', 120) then
    raise exception 'rate_limited' using errcode = 'PT429', hint = 'Too many food changes. Try again in a minute.';
  end if;
  v_label := btrim(coalesce(p_serving_label, v_item.serving_label));
  v_vals := private.food_item_values(v_item.food_version_id, v_label, p_quantity);
  update public.meal_items set serving_label = v_label, quantity = p_quantity, grams = (v_vals ->> 'grams')::numeric,
    kcal = (v_vals ->> 'kcal')::numeric, protein_g = (v_vals ->> 'protein')::numeric, carbs_g = (v_vals ->> 'carbs')::numeric,
    fat_g = (v_vals ->> 'fat')::numeric, fiber_g = (v_vals ->> 'fiber')::numeric,
    position = coalesce(p_position, position)
  where id = p_item_id;
end;
$$;

create function public.delete_meal_item(p_item_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_item public.meal_items;
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  select * into v_item from public.meal_items where id = p_item_id for update;
  if not found or v_item.client_id <> v_uid or not public.is_client_in(v_item.workspace_id, v_uid) then
    raise exception 'You cannot delete this item.' using errcode = '42501';
  end if;
  delete from public.meal_items where id = p_item_id;
end;
$$;

-- Saves a custom food and returns its current version id. p_food: {workspace_id, id?, name, brand?, kcal, protein, carbs,
-- fat, fiber?, sugar?, sat_fat?, sodium?, micros?, servings?, delete?}. Without id it makes a new food, with id it adds a
-- version to the caller's food (a coach edits any coach pantry food of the workspace); delete: true hides the food from
-- new searches (logged items keep their version). A coach of the workspace saves to the pantry (clients see it); a current
-- client saves their own. Unchanged data adds no version.
create function public.save_custom_food(p_food jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_ws uuid;
  v_id uuid;
  v_role text;
  v_food public.foods;
  v_vals jsonb;
  v_ver uuid;
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if p_food is null or jsonb_typeof(p_food) <> 'object'
     or (p_food ->> 'workspace_id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or (p_food ? 'id' and jsonb_typeof(p_food -> 'id') <> 'null'
       and (p_food ->> 'id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
    raise exception 'The food is not valid.' using errcode = '22023';
  end if;
  v_ws := (p_food ->> 'workspace_id')::uuid;
  if public.is_coach_of(v_ws) then
    v_role := 'coach';
  elsif public.is_client_in(v_ws, v_uid) then
    v_role := 'client';
  else
    raise exception 'You cannot save foods here.' using errcode = '42501';
  end if;
  if not private.rate_take('custom_food:' || v_uid::text, interval '1 minute', 60) then
    raise exception 'rate_limited' using errcode = 'PT429', hint = 'Too many food changes. Try again in a minute.';
  end if;

  if p_food ? 'id' and jsonb_typeof(p_food -> 'id') <> 'null' then
    select * into v_food from public.foods where id = (p_food ->> 'id')::uuid and kind = 'custom' for update;
    if not found or v_food.workspace_id <> v_ws or v_food.owner_role <> v_role
       or (v_role = 'client' and v_food.owner_id is distinct from v_uid) then
      raise exception 'You cannot change this food.' using errcode = '42501';
    end if;
    v_id := v_food.id;
    if p_food ->> 'delete' = 'true' then
      update public.foods set deleted_at = coalesce(deleted_at, now()) where id = v_id;
      return v_food.current_version_id;
    end if;
  else
    if (select count(*) from public.foods where workspace_id = v_ws and owner_id = v_uid and kind = 'custom'
        and deleted_at is null) >= 1000 then
      raise exception 'You have reached the limit of 1000 custom foods.' using errcode = '54000';
    end if;
  end if;

  v_vals := private.food_values(p_food);
  if v_id is not null then
    if v_food.current_version_id is not null and private.food_version_values(v_food.current_version_id) = v_vals
       and v_food.deleted_at is null then
      return v_food.current_version_id;
    end if;
    update public.foods set deleted_at = null where id = v_id;
  else
    insert into public.foods (kind, workspace_id, owner_id, owner_role, name, brand)
    values ('custom', v_ws, v_uid, v_role, v_vals ->> 'name', v_vals ->> 'brand')
    returning id into v_id;
  end if;
  v_ver := private.food_add_version(v_id, v_vals, null, null, v_uid);
  return v_ver;
end;
$$;

-- Edge function food-search only (service role). p_payload: {kind: usda|off, source_id, fetched_at?, + the food fields of
-- save_custom_food}. Makes the food on first sight, and a new version only when the numbers or servings changed.
-- Returns the current version id. Every field is checked: the data comes from a third party.
create function public.cache_external_food(p_payload jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_kind text;
  v_source text;
  v_food_id uuid;
  v_cur uuid;
  v_vals jsonb;
  v_fetched timestamptz;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' or jsonb_typeof(p_payload -> 'kind') is distinct from 'string'
     or jsonb_typeof(p_payload -> 'source_id') is distinct from 'string' then
    raise exception 'The food is not valid.' using errcode = '22023';
  end if;
  v_kind := p_payload ->> 'kind';
  v_source := btrim(p_payload ->> 'source_id');
  if v_kind not in ('usda', 'off') or v_source !~ '^[0-9A-Za-z]{1,40}$'
     or (v_kind = 'usda' and v_source !~ '^[0-9]{1,12}$') or (v_kind = 'off' and v_source !~ '^[0-9]{8,14}$') then
    raise exception 'The source is not valid.' using errcode = '22023';
  end if;
  v_vals := private.food_values(p_payload);
  v_fetched := case when jsonb_typeof(p_payload -> 'fetched_at') = 'string' then (p_payload ->> 'fetched_at')::timestamptz
    else now() end;

  insert into public.foods (kind, source_id, name, brand) values (v_kind, v_source, v_vals ->> 'name', v_vals ->> 'brand')
  on conflict (kind, source_id) where kind in ('usda', 'off') do nothing;
  select id, current_version_id into v_food_id, v_cur from public.foods
    where kind = v_kind and source_id = v_source for update;
  if v_cur is not null and private.food_version_values(v_cur) = v_vals then
    return v_cur;
  end if;
  return private.food_add_version(v_food_id, v_vals, v_fetched,
    case v_kind when 'usda' then 'usda_cc0' else 'odbl' end, null);
end;
$$;

revoke execute on function public.add_meal_items(uuid, jsonb), public.update_meal_item(uuid, numeric, text, integer),
  public.delete_meal_item(uuid), public.save_custom_food(jsonb), public.cache_external_food(jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.add_meal_items(uuid, jsonb), public.update_meal_item(uuid, numeric, text, integer),
  public.delete_meal_item(uuid), public.save_custom_food(jsonb) to authenticated;
grant execute on function public.cache_external_food(jsonb) to service_role;
