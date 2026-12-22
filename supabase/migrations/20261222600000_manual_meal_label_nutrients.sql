-- Manual meals ("Type calories") can carry the label nutrients: fibre, sugar, added sugar, saturated fat, sodium.
--   * new meals.added_sugar_g (null = not known), never more than sugar_g when both are set.
--   * clients get column grants on those 5 columns. Item-backed meals still ignore direct edits: totals stay the sums
--     of their items (added sugar is not tracked per item, so it is cleared once a meal has items).
-- Additive and non-destructive. Deploy: before the app change that sends these values.

set local lock_timeout = '5s';

alter table public.meals
  add column added_sugar_g numeric(5, 1) check (added_sugar_g between 0 and 1000),
  add constraint meals_added_sugar_le_sugar check (added_sugar_g is null or sugar_g is null or added_sugar_g <= sugar_g) not valid;
alter table public.meals validate constraint meals_added_sugar_le_sugar;

grant insert (fiber_g, sugar_g, added_sugar_g, sat_fat_g, sodium_mg),
  update (fiber_g, sugar_g, added_sugar_g, sat_fat_g, sodium_mg) on public.meals to authenticated;

-- Item sums also clear added sugar (not known per item).
create or replace function public.meal_items_sum() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_meal uuid := case when tg_op = 'DELETE' then old.meal_id else new.meal_id end;
begin
  update public.meals m set
    calories = (select coalesce(sum(i.kcal), 0) from public.meal_items i where i.meal_id = v_meal),
    protein_g = (select coalesce(sum(i.protein_g), 0) from public.meal_items i where i.meal_id = v_meal),
    carbs_g = (select coalesce(sum(i.carbs_g), 0) from public.meal_items i where i.meal_id = v_meal),
    fat_g = (select coalesce(sum(i.fat_g), 0) from public.meal_items i where i.meal_id = v_meal),
    fiber_g = (select sum(i.fiber_g) from public.meal_items i where i.meal_id = v_meal),
    sugar_g = (select sum(i.sugar_g) from public.meal_items i where i.meal_id = v_meal),
    sat_fat_g = (select sum(i.sat_fat_g) from public.meal_items i where i.meal_id = v_meal),
    sodium_mg = (select sum(i.sodium_mg) from public.meal_items i where i.meal_id = v_meal),
    added_sugar_g = null
  where m.id = v_meal;
  return null;
end;
$$;

-- Direct edits of item-backed meals are ignored for all totals, now including the 5 label values.
create or replace function public.meals_keep_item_sums() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if pg_trigger_depth() = 1 and exists (select 1 from public.meal_items i where i.meal_id = new.id) then
    new.calories := old.calories;
    new.protein_g := old.protein_g;
    new.carbs_g := old.carbs_g;
    new.fat_g := old.fat_g;
    -- The label values are client-writable now, so only an edit made as the client role is reverted; the server-side
    -- backfill and service role may still set them.
    if current_setting('role', true) = 'authenticated' then
      new.fiber_g := old.fiber_g;
      new.sugar_g := old.sugar_g;
      new.added_sugar_g := old.added_sugar_g;
      new.sat_fat_g := old.sat_fat_g;
      new.sodium_mg := old.sodium_mg;
    end if;
  end if;
  return new;
end;
$$;
