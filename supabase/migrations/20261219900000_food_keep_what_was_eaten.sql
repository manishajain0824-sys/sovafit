-- Food step 2 ("keep what was eaten"): plans/food-logging-robust.md, owner decisions 19 Dec.
--   1. meals.meal_type: the meal the client chose (breakfast, lunch, dinner, snack). Null = not recorded (old rows the
--      backfill cannot place, or a client that does not send it yet). Existing rows are filled from the client's local
--      time at the 11:00 rule (same as packages/shared food/meal-type.ts: 04-11 breakfast, 11-15 lunch, 17-22 dinner,
--      else snack), using profiles.time_zone.
--   2. meal_items and meals keep sugar, saturated fat and sodium (fibre was already on items; meals gain it too). Items
--      take them from the food version x grams, in one trigger, so every way of adding or changing an item stays
--      right. Null = not known (an unknown value is never turned into 0). Meal totals are the sums of their items.
--   3. Custom foods cannot be saved with impossible numbers: protein + carbs + fat <= 100 g per 100 g, saturated fat
--      <= fat, sugar <= carbs. Foods from USDA / Open Food Facts are exempt (their source data is not ours to refuse).
--   Old rows are never refused by a new rule: the checks run on new versions only.
-- Deploy: before the app change that sends meal_type. Nothing here changes what the current app sends.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------------------------------------------
-- 1. meal_type
-- ---------------------------------------------------------------------------------------------------------------
alter table public.meals add column meal_type text check (meal_type in ('breakfast', 'lunch', 'dinner', 'snack'));
grant insert (meal_type), update (meal_type) on public.meals to authenticated;

-- Minutes after local midnight for an instant in a named time zone; null when the zone name is not one Postgres knows.
create function private.local_minutes(p_at timestamptz, p_zone text) returns integer
language plpgsql stable set search_path = '' as $$
begin
  return extract(hour from (p_at at time zone p_zone))::integer * 60 + extract(minute from (p_at at time zone p_zone))::integer;
exception when others then
  return null;
end;
$$;
revoke all on function private.local_minutes(timestamptz, text) from public, anon, authenticated;

-- The one rule, in SQL, for the backfill only (the app uses mealTypeForMinutes in packages/shared).
-- The local calendar day of an instant in a named zone; null for an unknown zone.
create function private.local_date(p_at timestamptz, p_zone text) returns date
language plpgsql stable set search_path = '' as $$
begin
  return (p_at at time zone p_zone)::date;
exception when others then
  return null;
end;
$$;
revoke all on function private.local_date(timestamptz, text) from public, anon, authenticated;

create function private.meal_type_for_minutes(p_minutes integer) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_minutes is null then null
    when p_minutes >= 240 and p_minutes < 660 then 'breakfast'
    when p_minutes >= 660 and p_minutes < 900 then 'lunch'
    when p_minutes >= 1020 and p_minutes < 1320 then 'dinner'
    else 'snack' end;
$$;
revoke all on function private.meal_type_for_minutes(integer) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- 2. Sugar, saturated fat, sodium on items; fibre, sugar, saturated fat, sodium on meals
-- ---------------------------------------------------------------------------------------------------------------
alter table public.meal_items
  add column sugar_g numeric(5, 1) check (sugar_g between 0 and 1000),
  add column sat_fat_g numeric(5, 1) check (sat_fat_g between 0 and 1000),
  add column sodium_mg numeric(7, 0) check (sodium_mg between 0 and 1000000);

alter table public.meals
  add column fiber_g numeric(5, 1) check (fiber_g between 0 and 1000),
  add column sugar_g numeric(5, 1) check (sugar_g between 0 and 1000),
  add column sat_fat_g numeric(5, 1) check (sat_fat_g between 0 and 1000),
  add column sodium_mg numeric(7, 0) check (sodium_mg between 0 and 1000000);

-- Item values from the food version x grams (rounded like the other numbers: 1 decimal, sodium whole mg). A recipe item
-- has no version of its own numbers for these yet, so they stay null.
create function public.meal_items_micros() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v public.food_versions;
begin
  if new.food_version_id is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.food_version_id is not distinct from old.food_version_id and new.grams is not distinct from old.grams then
    return new;
  end if;
  select * into v from public.food_versions where id = new.food_version_id;
  new.sugar_g := round(v.sugar_g * new.grams / 100, 1);
  new.sat_fat_g := round(v.sat_fat_g * new.grams / 100, 1);
  new.sodium_mg := round(v.sodium_mg * new.grams / 100, 0);
  return new;
end;
$$;
revoke all on function public.meal_items_micros() from public, anon, authenticated;
create trigger meal_items_micros before insert or update on public.meal_items
  for each row execute function public.meal_items_micros();

-- Meal totals: the sums of the items. sum() of all-null is null, so "not known" stays "not known".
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
    sodium_mg = (select sum(i.sodium_mg) from public.meal_items i where i.meal_id = v_meal)
  where m.id = v_meal;
  return null;
end;
$$;

-- The client cannot write the new totals (no column grant), and a direct edit of the item-backed totals stays ignored.
create or replace function public.meals_keep_item_sums() returns trigger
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

-- ---------------------------------------------------------------------------------------------------------------
-- 3. Impossible numbers on custom foods (new versions only)
-- ---------------------------------------------------------------------------------------------------------------
create function public.food_versions_sane() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.foods f where f.id = new.food_id and f.kind = 'custom') then
    return new;
  end if;
  if new.protein_g + new.carbs_g + new.fat_g > 100 then
    raise exception 'Protein, carbs and fat cannot add up to more than 100 g per 100 g.' using errcode = '23514';
  end if;
  if new.sat_fat_g is not null and new.sat_fat_g > new.fat_g then
    raise exception 'Saturated fat cannot be more than the fat.' using errcode = '23514';
  end if;
  if new.sugar_g is not null and new.sugar_g > new.carbs_g then
    raise exception 'Sugar cannot be more than the carbs.' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.food_versions_sane() from public, anon, authenticated;
create trigger food_versions_sane before insert on public.food_versions
  for each row execute function public.food_versions_sane();

-- ---------------------------------------------------------------------------------------------------------------
-- Backfills. The two triggers that touch updated_at are switched off around them (and back on after), so no existing
-- meal looks "edited" and the admin last-sync time does not jump to the deploy time.
--   meal_type: only where the client's current zone (profiles.time_zone) gives the stored local day; a meal logged in
--   another zone (travel, a zone never set) stays null rather than be guessed wrong.
-- ---------------------------------------------------------------------------------------------------------------
create function private.food_step2_backfill() returns void
language plpgsql security definer set search_path = '' as $$
begin
  alter table public.meals disable trigger meals_before_write;
  alter table public.meal_items disable trigger meal_items_sum;

  update public.meals m
  set meal_type = private.meal_type_for_minutes(private.local_minutes(m.eaten_at, p.time_zone))
  from public.profiles p
  where p.id = m.client_id and m.meal_type is null
    and private.local_date(m.eaten_at, p.time_zone) = m.eaten_on;

  update public.meal_items i set
    sugar_g = round(v.sugar_g * i.grams / 100, 1),
    sat_fat_g = round(v.sat_fat_g * i.grams / 100, 1),
    sodium_mg = round(v.sodium_mg * i.grams / 100, 0)
  from public.food_versions v
  where v.id = i.food_version_id;

  update public.meals m set
    fiber_g = s.fiber, sugar_g = s.sugar, sat_fat_g = s.sat_fat, sodium_mg = s.sodium
  from (select meal_id, sum(fiber_g) as fiber, sum(sugar_g) as sugar, sum(sat_fat_g) as sat_fat, sum(sodium_mg) as sodium
    from public.meal_items group by meal_id) s
  where s.meal_id = m.id;

  alter table public.meal_items enable trigger meal_items_sum;
  alter table public.meals enable trigger meals_before_write;
end;
$$;
revoke all on function private.food_step2_backfill() from public, anon, authenticated, service_role;

-- One-time: run now (kept so the pgTAP file can prove it leaves updated_at alone).
select private.food_step2_backfill();
