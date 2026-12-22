-- Meal type everywhere, DB part (MJ 19 Dec: the meal's stored type wins; plan: ~/sovafit-ops/plans/meal-type-everywhere.md).
--
-- 1. A meal logged from a plan row gets that slot's type (Breakfast/Lunch/Dinner/Snack -> breakfast/...), so a plan
--    "Lunch" logged at 10:40 stays Lunch. Same function signatures; only the new meal's type is added (an existing type
--    is kept).
-- 2. Stale types: an older app that moves a meal's time without sending meal_type would leave the stored type behind,
--    and the stored type now wins. Two before-update triggers go by the UPDATE's column list, not by comparing values
--    (comparing cannot tell "sent Lunch again" from "not sent"):
--      meals_a_type_sent     BEFORE UPDATE OF meal_type: fires only when meal_type is in the SET list (even to the same
--                            value) and marks this row in a transaction-local setting.
--      meals_b_type_rederive BEFORE UPDATE (runs after a_ by name): when eaten_at moved, the row has a stored type and
--                            it was not marked, the type is re-derived from the new time on the client's clock (null if
--                            the zone is unknown, so readers fall back to the time rule). It always clears the mark.
-- 3. Existing rows: the types #646 stored were only worked out from the time of day, so they can be wrong (a time moved
--    later by an older app, or a profile still on the default UTC). They are set back to null, so every reader keeps
--    going by the time exactly as today (a swapped meal keeps the chosen item's id, not its slot, so plan links are
--    not used). New plan-row logs still get their slot's type. Nothing reads meals.meal_type yet and no shipped app sends it; the update does not touch
--    updated_at (meals_before_write is switched off around it, as #646 did) and no table notifies on meals.
-- 4. lock_timeout: a plain SET (not SET LOCAL: the migration runner does not always wrap a file in a transaction, and
--    SET LOCAL then does nothing), reset at the end.
-- Deploy: BEFORE the app/web change that makes the stored type win. Nothing changes for rows nobody edits.

set lock_timeout = '5s';

-- 3. Existing rows (before the triggers exist, so they cannot interfere).
create function private.meal_type_reset_backfill() returns void
language plpgsql security definer set search_path = '' as $$
begin
  alter table public.meals disable trigger meals_before_write;
  update public.meals set meal_type = null where meal_type is not null;
  alter table public.meals enable trigger meals_before_write;
end;
$$;
revoke all on function private.meal_type_reset_backfill() from public, anon, authenticated, service_role;
-- Run now. The function is kept (callable by nobody) so the pgTAP files can prove what it does.
select private.meal_type_reset_backfill();

create function private.meals_type_sent() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('private.meal_type_sent', new.id::text, true);
  return new;
end;
$$;

create function private.meals_type_rederive() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_sent boolean := coalesce(nullif(current_setting('private.meal_type_sent', true), ''), '') = new.id::text;
  v_zone text;
  v_new integer;
  v_old integer;
begin
  if v_sent then
    perform set_config('private.meal_type_sent', '', true);
    return new;
  end if;
  if new.eaten_at is distinct from old.eaten_at and old.meal_type is not null then
    -- The client's OWN zone only (client_zone would fall back to the coach's). A profile still on the default 'UTC'
    -- cannot be told from a real one, so it counts as unknown: the type goes null and readers use the time rule.
    select coalesce(p.time_zone, 'UTC') into v_zone from public.profiles p where p.id = new.client_id;
    v_zone := coalesce(v_zone, 'UTC');
    v_new := private.local_minutes(new.eaten_at, v_zone);
    v_old := private.local_minutes(old.eaten_at, v_zone);
    -- Only when the clock minute really moved (seconds-only or day-only changes keep the type: an older app rounds
    -- the time to the minute on every edit). Then: a known zone re-derives; unknown (still the default 'UTC', which
    -- cannot be told from a real one) goes null so readers use the time rule.
    if v_new is distinct from v_old then
      new.meal_type := case when v_zone = 'UTC' then null else private.meal_type_for_minutes(v_new) end;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.meals_type_sent() from public, anon, authenticated;
revoke all on function private.meals_type_rederive() from public, anon, authenticated;

create trigger meals_a_type_sent before update of meal_type on public.meals
  for each row execute function private.meals_type_sent();
create trigger meals_b_type_rederive before update on public.meals
  for each row execute function private.meals_type_rederive();

create or replace function private.meal_plan_log(p_meal_id uuid, p_a public.client_meal_plans, p_day date, p_item jsonb,
  p_slot text, p_eaten_at timestamptz) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_at timestamptz;
  v_cm uuid;
begin
  v_at := coalesce(p_eaten_at, (p_day::timestamp + make_interval(mins => case p_slot when 'Breakfast' then 480
    when 'Lunch' then 750 when 'Dinner' then 1140 else 930 end))
    at time zone coalesce(public.client_zone(v_uid, p_a.workspace_id), 'UTC'));
  -- Today's later meal logged early stays within what meals accept (now + 1 day).
  v_at := least(v_at, now() + interval '23 hours');
  if p_item ->> 'kind' in ('food', 'recipe') then
    perform public.add_food_to_new_meal(p_meal_id, p_a.workspace_id, v_at, p_day, jsonb_build_array(
      jsonb_strip_nulls(jsonb_build_object('food_version_id', p_item -> 'food_version_id',
        'recipe_version_id', p_item -> 'recipe_version_id', 'serving_label', p_item -> 'serving_label',
        'quantity', p_item -> 'quantity'))));
    update public.meals set plan_item_id = (p_item ->> 'id')::uuid, plan_assignment_id = p_a.id,
      meal_type = coalesce(meal_type, case when p_slot in ('Breakfast', 'Lunch', 'Dinner', 'Snack') then lower(p_slot) end) where id = p_meal_id;
  elsif p_item ->> 'kind' in ('coach_meal', 'quick') then
    select id into v_cm from public.coach_meals where id = (p_item ->> 'coach_meal_id')::uuid
      and workspace_id = p_a.workspace_id and deleted_at is null;
    insert into public.meals (id, workspace_id, client_id, eaten_at, eaten_on, name, calories, protein_g, carbs_g, fat_g,
      coach_meal_id, plan_item_id, plan_assignment_id, meal_type)
    values (p_meal_id, p_a.workspace_id, v_uid, v_at, p_day, left(p_item ->> 'name', 40), (p_item ->> 'kcal')::numeric,
      (p_item ->> 'protein')::numeric, (p_item ->> 'carbs')::numeric, (p_item ->> 'fat')::numeric, v_cm,
      (p_item ->> 'id')::uuid, p_a.id,
      case when p_slot in ('Breakfast', 'Lunch', 'Dinner', 'Snack') then lower(p_slot) end);
  else
    raise exception 'Pick from the recipe book for this meal.' using errcode = '22023';
  end if;
  return p_meal_id;
end;
$$;

create or replace function private.meal_plan_log_picks(p_meal_id uuid, p_a public.client_meal_plans, p_day date, p_slot text,
  p_plan_item_id uuid, p_picks jsonb, p_eaten_at timestamptz) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_picks jsonb := private.meal_plan_check_picks(p_a.workspace_id, p_picks);
  p jsonb;
  v_lines jsonb := '[]';
  v_at timestamptz;
begin
  for p in select value from jsonb_array_elements(v_picks) loop
    perform private.recipe_share_add((p ->> 'recipe_id')::uuid, array[v_uid], p_a.assigned_by);
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('recipe_version_id',
      (select current_version_id from public.recipes where id = (p ->> 'recipe_id')::uuid),
      'serving_label', '1 serving', 'quantity', (p ->> 'servings')::numeric));
  end loop;
  v_at := coalesce(p_eaten_at, (p_day::timestamp + make_interval(mins => case p_slot when 'Breakfast' then 480
    when 'Lunch' then 750 when 'Dinner' then 1140 else 930 end))
    at time zone coalesce(public.client_zone(v_uid, p_a.workspace_id), 'UTC'));
  v_at := least(v_at, now() + interval '23 hours');
  perform public.add_food_to_new_meal(p_meal_id, p_a.workspace_id, v_at, p_day, v_lines);
  update public.meals set plan_item_id = p_plan_item_id, plan_assignment_id = p_a.id,
    meal_type = coalesce(meal_type, case when p_slot in ('Breakfast', 'Lunch', 'Dinner', 'Snack') then lower(p_slot) end) where id = p_meal_id;
  return p_meal_id;
end;
$$;

reset lock_timeout;
