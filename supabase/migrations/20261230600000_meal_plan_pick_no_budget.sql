-- Client picks have no budget (30 Dec 2026): a pick may be saved with 0 kcal. The client chooses against what is left of the
-- day goal, worked out in the app. Nothing already saved changes: plans with a budget keep their numbers, and a budget sent by
-- an older screen is still accepted. Deploy before the web change (it sends 0).

set local lock_timeout = '5s';

-- The unnamed check (kind <> 'pick' or kcal > 0) from n4_meal_plans; its generated name is looked up, not guessed.
do $$
declare c text;
begin
  select conname into strict c from pg_catalog.pg_constraint
    where conrelid = 'public.meal_plan_items'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) like '%''pick''%kcal > %';
  execute format('alter table public.meal_plan_items drop constraint %I', c);
end $$;

-- As n4_meal_plans, without the "a pick needs more than 0 kcal" rule.
create or replace function private.meal_plan_build_item(p_ws uuid, p_item jsonb, p_with_place boolean) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  c_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  v_kind text;
  v_vals jsonb;
  v_ref uuid;
  v_cm public.coach_meals;
  v_name text;
  v_out jsonb;
  k text;
begin
  if p_item is null or jsonb_typeof(p_item) <> 'object' or jsonb_typeof(p_item -> 'kind') is distinct from 'string'
     or jsonb_typeof(p_item -> 'slot') is distinct from 'string' or jsonb_typeof(p_item -> 'position') is distinct from 'number' then
    raise exception 'Every item needs a kind, a meal and a place.' using errcode = '22023';
  end if;
  v_kind := p_item ->> 'kind';
  if (p_item ->> 'slot') not in ('Breakfast', 'Lunch', 'Dinner', 'Snack')
     or (p_item ->> 'position')::numeric not between 0 and 9 or (p_item ->> 'position')::numeric <> trunc((p_item ->> 'position')::numeric)
     or (p_item ? 'alt_group' and jsonb_typeof(p_item -> 'alt_group') <> 'null'
       and (jsonb_typeof(p_item -> 'alt_group') <> 'number' or (p_item ->> 'alt_group')::numeric not between 0 and 9
         or (p_item ->> 'alt_group')::numeric <> trunc((p_item ->> 'alt_group')::numeric))) then
    raise exception 'An item has a meal or place that is not valid.' using errcode = '22023';
  end if;
  v_out := jsonb_build_object('kind', v_kind, 'slot', p_item ->> 'slot', 'position', (p_item ->> 'position')::integer,
    'alt_group', case when jsonb_typeof(p_item -> 'alt_group') = 'number' then (p_item ->> 'alt_group')::integer end);
  if p_with_place then
    if jsonb_typeof(p_item -> 'week') is distinct from 'number' or jsonb_typeof(p_item -> 'day') is distinct from 'number'
       or (p_item ->> 'week')::numeric not in (1, 2, 3, 4) or (p_item ->> 'day')::numeric not in (1, 2, 3, 4, 5, 6, 7) then
      raise exception 'An item has a week or day that is not valid.' using errcode = '22023';
    end if;
    v_out := v_out || jsonb_build_object('week', (p_item ->> 'week')::integer, 'day', (p_item ->> 'day')::integer);
  end if;

  if v_kind in ('food', 'recipe') then
    k := case v_kind when 'food' then 'food_version_id' else 'recipe_version_id' end;
    if jsonb_typeof(p_item -> k) is distinct from 'string' or (p_item ->> k) !~ c_uuid
       or jsonb_typeof(p_item -> 'serving_label') is distinct from 'string'
       or jsonb_typeof(p_item -> 'quantity') is distinct from 'number' then
      raise exception 'A food item needs a food, serving and amount.' using errcode = '22023';
    end if;
    v_ref := (p_item ->> k)::uuid;
    if v_kind = 'food' then
      if not exists (select 1 from public.food_versions fv join public.foods f on f.id = fv.food_id
          where fv.id = v_ref and f.deleted_at is null
            and (f.kind in ('usda', 'off', 'ref') or (f.workspace_id = p_ws and f.owner_role = 'coach'))) then
        raise exception 'You cannot use this food.' using errcode = '42501';
      end if;
      v_vals := private.food_item_values(v_ref, p_item ->> 'serving_label', (p_item ->> 'quantity')::numeric);
    else
      if not exists (select 1 from public.recipe_versions rv join public.recipes r on r.id = rv.recipe_id
          where rv.id = v_ref and r.workspace_id = p_ws and r.owner_role = 'coach' and r.deleted_at is null) then
        raise exception 'You cannot use this recipe.' using errcode = '42501';
      end if;
      v_vals := private.recipe_item_values(v_ref, p_item ->> 'serving_label', (p_item ->> 'quantity')::numeric);
    end if;
    return v_out || jsonb_build_object(k, v_ref, 'serving_label', btrim(p_item ->> 'serving_label'),
      'quantity', round((p_item ->> 'quantity')::numeric, 2), 'grams', (v_vals ->> 'grams')::numeric,
      'name', left(v_vals ->> 'name', 120), 'brand', v_vals ->> 'brand',
      'kcal', (v_vals ->> 'kcal')::numeric, 'protein', (v_vals ->> 'protein')::numeric,
      'carbs', (v_vals ->> 'carbs')::numeric, 'fat', (v_vals ->> 'fat')::numeric, 'fiber', (v_vals ->> 'fiber')::numeric);
  elsif v_kind = 'coach_meal' then
    if jsonb_typeof(p_item -> 'coach_meal_id') is distinct from 'string' or (p_item ->> 'coach_meal_id') !~ c_uuid then
      raise exception 'A coach meal item needs the meal.' using errcode = '22023';
    end if;
    select * into v_cm from public.coach_meals where id = (p_item ->> 'coach_meal_id')::uuid and workspace_id = p_ws
      and deleted_at is null;
    if not found then
      raise exception 'You cannot use this meal.' using errcode = '42501';
    end if;
    return v_out || jsonb_build_object('coach_meal_id', v_cm.id, 'name', v_cm.name, 'kcal', coalesce(v_cm.calories, 0),
      'protein', coalesce(v_cm.protein_g, 0), 'carbs', coalesce(v_cm.carbs_g, 0), 'fat', coalesce(v_cm.fat_g, 0));
  elsif v_kind in ('quick', 'pick') then
    v_name := btrim(coalesce(p_item ->> 'name', case when v_kind = 'pick' then 'Pick from recipe book' end));
    if jsonb_typeof(coalesce(p_item -> 'name', '""')) <> 'string' or char_length(coalesce(v_name, '')) not between 1 and 40
       or jsonb_typeof(p_item -> 'kcal') is distinct from 'number' or jsonb_typeof(p_item -> 'protein') is distinct from 'number'
       or jsonb_typeof(p_item -> 'carbs') is distinct from 'number' or jsonb_typeof(p_item -> 'fat') is distinct from 'number'
       or (p_item ->> 'kcal')::numeric not between 0 and 10000 or (p_item ->> 'protein')::numeric not between 0 and 1000
       or (p_item ->> 'carbs')::numeric not between 0 and 1000 or (p_item ->> 'fat')::numeric not between 0 and 1000 then
      raise exception 'A line needs a name (up to 40 characters) and amounts.' using errcode = '22023';
    end if;
    if private.meal_plan_banned_word(v_name) is not null then
      raise exception 'Please do not use "%".', private.meal_plan_banned_word(v_name) using errcode = '22023', hint = 'banned_word';
    end if;
    return v_out || jsonb_build_object('name', v_name, 'kcal', round((p_item ->> 'kcal')::numeric),
      'protein', round((p_item ->> 'protein')::numeric, 1), 'carbs', round((p_item ->> 'carbs')::numeric, 1),
      'fat', round((p_item ->> 'fat')::numeric, 1));
  end if;
  raise exception 'Unknown item kind.' using errcode = '22023';
end;
$$;
