-- Saved serving per person and food: the weight on a packet ("Packet (34 g)") for a food that came with no serving of its own.
-- Additive (one new table; one function replaced with an extra fallback). Deploy BEFORE the app change that reads or writes it.
--   label   shown as the serving chip and sent when logging (same limit as meal_items.serving_label).
--   grams   the weight of one serving.
-- Owner-only, like food_favourites: a coach never sees it. Only for a food the person can already read (foods RLS runs in
-- the check). One row per person and food. Goes with the account (cascade) and with the food if it is ever hard-deleted.
create table public.user_food_servings (
  user_id uuid not null references auth.users on delete cascade,
  food_id uuid not null references public.foods on delete cascade,
  label text not null check (char_length(label) between 1 and 40),
  grams numeric(7, 1) not null check (grams > 0 and grams <= 5000),
  updated_at timestamptz not null default now(),
  primary key (user_id, food_id)
);
create index user_food_servings_food_idx on public.user_food_servings (food_id);
revoke all on table public.user_food_servings from anon, authenticated, service_role;
grant select, insert, update, delete on public.user_food_servings to authenticated;
alter table public.user_food_servings enable row level security;
create policy user_food_servings_select on public.user_food_servings for select to authenticated
  using (user_id = (select auth.uid()));
create policy user_food_servings_insert on public.user_food_servings for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.foods f where f.id = user_food_servings.food_id));
create policy user_food_servings_update on public.user_food_servings for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and exists (select 1 from public.foods f where f.id = user_food_servings.food_id));
create policy user_food_servings_delete on public.user_food_servings for delete to authenticated
  using (user_id = (select auth.uid()));

-- Logging accepts the caller's saved serving: private.food_item_values (unchanged except the extra fallback, after the
-- food's own servings and the built-in 100 g / g / oz). Only the signed-in caller's own row counts, so one person's
-- packet weight never changes what another logs.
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
    select u.grams into v_unit from public.user_food_servings u
      where u.user_id = (select auth.uid()) and u.food_id = v.food_id and lower(u.label) = lower(btrim(p_serving_label));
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
revoke execute on function private.food_item_values(uuid, text, numeric) from public, anon, authenticated, service_role;

-- At most 500 saved servings per person (a new food only: changing an existing one still works at the cap).
create function private.user_food_servings_cap() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.user_food_servings s where s.user_id = new.user_id and s.food_id = new.food_id)
     and (select count(*) from public.user_food_servings s where s.user_id = new.user_id) >= 500 then
    raise exception 'too many saved servings' using errcode = '54000';
  end if;
  return new;
end;
$$;
revoke execute on function private.user_food_servings_cap() from public, anon, authenticated, service_role;
create trigger user_food_servings_cap before insert on public.user_food_servings
  for each row execute function private.user_food_servings_cap();
