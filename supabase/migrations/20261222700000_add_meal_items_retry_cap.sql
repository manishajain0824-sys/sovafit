-- add_meal_items: the 30-item cap counted a retry's already-saved items, so a retry after a lost reply on a meal near the
-- cap was refused (54000) though nothing new would be inserted. Now only new items count. Body otherwise as in
-- 20261218450000_n2_recipes.sql; same signature and grants (create or replace keeps them). Safe to deploy any time.
create or replace function public.add_meal_items(p_meal_id uuid, p_items jsonb) returns uuid[]
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_meal public.meals;
  v_count integer;
  v_new integer;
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
  select count(*), coalesce(max(position) + 1, 0) into v_count, v_pos from public.meal_items where meal_id = p_meal_id;
  -- Only items that would really be inserted count: a retry whose keys all exist adds nothing (items without a key are new).
  select count(*) into v_new from jsonb_array_elements(p_items) e(value)
  where not (jsonb_typeof(e.value) = 'object' and jsonb_typeof(e.value -> 'client_key') = 'string'
    and (e.value ->> 'client_key') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and exists (select 1 from public.meal_items mi where mi.meal_id = p_meal_id and mi.client_key = (e.value ->> 'client_key')::uuid));
  if v_count + v_new > 30 then
    raise exception 'A meal holds at most 30 items.' using errcode = '54000';
  end if;
  -- A retry that adds nothing new (every key already saved) costs no rate-limit turn.
  if v_new > 0 and not private.rate_take('meal_items:' || v_uid::text, interval '1 minute', 120) then
    raise exception 'rate_limited' using errcode = 'PT429', hint = 'Too many food changes. Try again in a minute.';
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
