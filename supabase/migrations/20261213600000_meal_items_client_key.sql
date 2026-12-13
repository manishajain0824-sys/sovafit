-- Add-food idempotency key (food logging robustness). A retry after a reply lost post-commit must not add the food twice.
-- Each item of add_meal_items / add_food_to_new_meal may carry "client_key" (a uuid made on the phone once per add);
-- an item whose key is already on that meal is returned, not inserted again. Additive: a nullable column, a partial
-- unique index (also stops two racing repeats) and add_meal_items replaced with the same signature and grants
-- (20261213300000_regional_food_db.sql body; the changed lines are marked "added"). Items without a key behave as before.
alter table public.meal_items add column client_key uuid;
create unique index meal_items_meal_client_key on public.meal_items (meal_id, client_key) where client_key is not null;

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
    -- added: an item with a client_key already on this meal is a repeat of an earlier try (reply lost): return it, add nothing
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
    v_ver := (it ->> 'food_version_id')::uuid;
    if not exists (select 1 from public.food_versions fv join public.foods f on f.id = fv.food_id
      where fv.id = v_ver and f.deleted_at is null
        and (f.kind in ('usda', 'off', 'ref') -- changed: + 'ref'
          or (f.workspace_id = v_meal.workspace_id and (f.owner_role = 'coach' or f.owner_id = v_uid)))) then
      raise exception 'You cannot use this food.' using errcode = '42501';
    end if;
    v_vals := private.food_item_values(v_ver, it ->> 'serving_label', (it ->> 'quantity')::numeric);
    insert into public.meal_items (meal_id, workspace_id, client_id, position, food_version_id, name, brand, serving_label,
      quantity, grams, kcal, protein_g, carbs_g, fat_g, fiber_g, client_key)
    values (p_meal_id, v_meal.workspace_id, v_uid, v_pos, v_ver, v_vals ->> 'name', v_vals ->> 'brand',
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

