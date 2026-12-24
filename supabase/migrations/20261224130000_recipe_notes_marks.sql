-- Recipe Editor (MJ, 24 Dec 2026): notes, and bold and italic in the instructions.
-- how_to stays plain text, so older apps and the website read it as today. The styles live beside it in how_to_marks:
-- [{"from": 0, "to": 4, "style": "b" | "i"}], counted in characters as char_length counts them (an emoji is 1).
-- Additive: two columns with a default, no row is changed. Deploy BEFORE the app that reads or sends them.
-- save_recipe: the same as 20261224100000 plus the two fields. Still security definer, search_path '', same signature;
-- create or replace keeps the grants. Nothing new is readable: both columns follow the table's RLS and select grant.
set local lock_timeout = '5s';

alter table public.recipes
  add column how_to_marks jsonb not null default '[]'
    check (case when jsonb_typeof(how_to_marks) = 'array' then jsonb_array_length(how_to_marks) <= 500 else false end),
  add column notes text check (char_length(notes) between 1 and 1000);

create or replace function public.save_recipe(p_recipe jsonb, p_ingredients jsonb) returns jsonb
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
  v_notes text;
  v_marks jsonb;
  v_mark jsonb;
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
  v_unknown text[] := '{}'; -- nutrients at least one ingredient does not know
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
  -- Bold and italic: checked against the text sent with them. Omitted (older app, website) keeps the saved ones only
  -- while the text is the same, so bold never lands on other words.
  if p_recipe ? 'how_to_marks' then
    v_marks := '[]';
    if jsonb_typeof(p_recipe -> 'how_to_marks') not in ('array', 'null') then
      raise exception 'The bold and italic text is not valid.' using errcode = '22023';
    end if;
    if jsonb_typeof(p_recipe -> 'how_to_marks') = 'array' then
      if jsonb_array_length(p_recipe -> 'how_to_marks') > 500 then
        raise exception 'The bold and italic text is not valid.' using errcode = '22023';
      end if;
      for v_mark in select value from jsonb_array_elements(p_recipe -> 'how_to_marks') loop
        if (case when jsonb_typeof(v_mark) = 'object' and jsonb_typeof(v_mark -> 'from') = 'number' and jsonb_typeof(v_mark -> 'to') = 'number'
              and v_mark -> 'style' in ('"b"'::jsonb, '"i"'::jsonb)
            then (v_mark ->> 'from')::numeric >= 0 and (v_mark ->> 'from')::numeric < (v_mark ->> 'to')::numeric
              and (v_mark ->> 'to')::numeric <= char_length(v_how)
              and (v_mark ->> 'from')::numeric % 1 = 0 and (v_mark ->> 'to')::numeric % 1 = 0
            else false end) is not true then
          raise exception 'The bold and italic text is not valid.' using errcode = '22023';
        end if;
        v_marks := v_marks || jsonb_build_array(jsonb_build_object('from', (v_mark ->> 'from')::numeric::integer,
          'to', (v_mark ->> 'to')::numeric::integer, 'style', v_mark ->> 'style'));
      end loop;
    end if;
  elsif v_exists and v_recipe.how_to = v_how then
    v_marks := v_recipe.how_to_marks;
  else
    v_marks := '[]';
  end if;
  -- Notes: optional, trimmed, up to 1,000 characters; null or blank clears, omitted keeps (none for a new recipe).
  if p_recipe ? 'notes' then
    if jsonb_typeof(p_recipe -> 'notes') not in ('string', 'null') then
      raise exception 'The notes are not valid.' using errcode = '22023';
    end if;
    v_notes := nullif(btrim(p_recipe ->> 'notes', E' \t\n\r'), '');
    if char_length(v_notes) > 1000 then
      raise exception 'The notes must be 1000 characters or fewer.' using errcode = '22023';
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
    if cardinality(v_cats) > 12 or not v_cats <@ array['breakfast', 'lunch', 'dinner', 'snack', 'brunch', 'pre_workout', 'post_workout',
      'vegetarian', 'vegan', 'keto', 'gluten_free', 'dairy_free',
      'chicken', 'turkey', 'beef', 'fish', 'eggs', 'pork', 'lamb', 'shrimp_seafood', 'paneer',
      'tofu_soy', 'lentils_beans', 'yogurt_dairy', 'protein_powder', 'nuts_seeds',
      'soup', 'salad', 'pasta', 'bowl', 'wraps', 'tacos', 'burgers', 'pizza', 'shakes', 'desserts',
      'sandwich', 'curry', 'stir_fry', 'rice_dishes', 'oats_porridge', 'eggs_omelettes', 'smoothies', 'baked_goods']::text[] then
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
    -- The paths must belong to this workspace and recipe BEFORE storage is looked at, so a real file elsewhere
    -- and a missing file give the same error (no existence oracle across workspaces).
    if v_photo is not null and (v_id is null
        or (v_photo ->> 'path') !~ ('^' || v_ws::text || '/' || v_id::text
          || '-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg)$')
        or (v_photo ->> 'thumb_path') is distinct from regexp_replace(v_photo ->> 'path', '\.(webp|jpg)$', '-thumb.\1')) then
      raise exception 'The photo is not valid.' using errcode = '23514';
    end if;
    -- The files must already be uploaded (photo goes to storage before save_recipe).
    if v_photo is not null and (select count(distinct o.name) from storage.objects o
        where o.bucket_id = 'recipe-photos' and o.name in (v_photo ->> 'path', v_photo ->> 'thumb_path')) < 2 then
      raise exception 'The photo file was not found. Upload it again.' using errcode = '23514';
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
    v_unknown := v_unknown || private.food_unknown_nutrients(v_fv);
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
    'micros_100g', v_m100,
    'unknown_nutrients', (select coalesce(jsonb_agg(distinct u order by u), '[]') from unnest(v_unknown) u));
  if (v_new ->> 'kcal_100g')::numeric > 1000 or (v_new ->> 'protein_100g')::numeric > 100
     or (v_new ->> 'carbs_100g')::numeric > 100 or (v_new ->> 'fat_100g')::numeric > 100
     or (v_new ->> 'fiber_100g')::numeric > 100 or (v_new ->> 'sugar_100g')::numeric > 100
     or (v_new ->> 'sat_fat_100g')::numeric > 100 or (v_new ->> 'sodium_100g')::numeric > 40000 then
    raise exception 'The cooked weight is too low for these ingredients.' using errcode = '22023';
  end if;

  -- Recipe row
  if v_exists then
    update public.recipes set name = v_name, yield_servings = v_yield, cooked_weight_g = v_cooked, how_to = v_how,
      how_to_marks = v_marks, notes = case when p_recipe ? 'notes' then v_notes else notes end,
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
      how_to_marks, notes, description, categories, prep_minutes, cook_minutes, photo_path, photo_thumb_path, photo_width, photo_height)
    values (coalesce(v_id, gen_random_uuid()), v_ws, v_uid, v_role, v_name, v_yield, v_cooked, v_how,
      v_marks, v_notes, v_desc, coalesce(v_cats, '{}'), v_prep, v_cook, v_photo ->> 'path', v_photo ->> 'thumb_path', (v_photo ->> 'width')::integer, (v_photo ->> 'height')::integer)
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

-- A client's account goes: as in 20261218450000, and the notes and styles are cleared with the steps.
create or replace function private.recipes_owner_gone() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.owner_id is null and old.owner_id is not null and new.owner_role = 'client' then
    new.deleted_at := coalesce(new.deleted_at, now());
    new.how_to := '';
    new.how_to_marks := '[]';
    new.notes := null;
    new.description := null;
    new.photo_path := null;
    new.photo_thumb_path := null;
    new.photo_width := null;
    new.photo_height := null;
  end if;
  return new;
end;
$$;
