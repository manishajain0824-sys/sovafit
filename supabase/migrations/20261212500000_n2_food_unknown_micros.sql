-- A blank fiber, sugar, saturated fat or sodium is "not known" (null), not 0, so the app can show a dash.
-- Existing rows keep their numbers: a stored 0 may be a real 0. The check constraints accept null as before.
-- A logged meal item still counts unknown fiber as 0 (meal_items.fiber_g stays not null).

alter table public.food_versions
  alter column fiber_g drop not null, alter column fiber_g drop default,
  alter column sugar_g drop not null, alter column sugar_g drop default,
  alter column sat_fat_g drop not null, alter column sat_fat_g drop default,
  alter column sodium_mg drop not null, alter column sodium_mg drop default;

create or replace function private.food_values(p jsonb) returns jsonb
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
    'fiber', round(private.food_num(p, 'fiber', 0, 100, false), 2),
    'sugar', round(private.food_num(p, 'sugar', 0, 100, false), 2),
    'sat_fat', round(private.food_num(p, 'sat_fat', 0, 100, false), 2),
    'sodium', round(private.food_num(p, 'sodium', 0, 40000, false), 1),
    'micros', v_micros, 'servings', v_servings);
end;
$$;

create or replace function private.food_item_values(p_version_id uuid, p_serving_label text, p_quantity numeric)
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
    'fiber', round(coalesce(v.fiber_g, 0) * v_grams / 100, 1));
end;
$$;
