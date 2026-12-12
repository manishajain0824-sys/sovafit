-- N2: make a meal and its first items in ONE transaction (the app used insert meal, then add_meal_items, then a cleanup
-- delete, so a dropped connection in between left an empty 0 kcal meal). Any refusal below rolls the new meal back too.
-- p_meal_id is made on the phone: a repeat finds its meal (own meals only) and just adds the items, like add_meal_items.
-- Same checks as add_meal_items (it is called from here, so ownership, food access, limits and rate limit are shared).
-- 42501 not allowed, 22023 bad input, PT429 too many calls, 54000 too many items. Returns the meal id.
create function public.add_food_to_new_meal(p_meal_id uuid, p_workspace_id uuid, p_eaten_at timestamptz, p_eaten_on date,
  p_items jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_owner uuid;
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if p_meal_id is null or p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) not between 1 and 30 then
    raise exception 'Add 1 to 30 items.' using errcode = '22023';
  end if;
  select client_id into v_owner from public.meals where id = p_meal_id for update;
  if found then
    if v_owner <> v_uid then
      raise exception 'You cannot add to this meal.' using errcode = '42501';
    end if;
  else
    if p_workspace_id is null or p_eaten_at is null or p_eaten_on is null
       or not public.is_client_in(p_workspace_id, v_uid) then
      raise exception 'You cannot add to this meal.' using errcode = '42501';
    end if;
    insert into public.meals (id, workspace_id, client_id, eaten_at, eaten_on, name, note, calories, protein_g, carbs_g, fat_g)
    values (p_meal_id, p_workspace_id, v_uid, p_eaten_at, p_eaten_on, null, '', 0, 0, 0, 0);
  end if;
  perform public.add_meal_items(p_meal_id, p_items);
  return p_meal_id;
end;
$$;

revoke execute on function public.add_food_to_new_meal(uuid, uuid, timestamptz, date, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.add_food_to_new_meal(uuid, uuid, timestamptz, date, jsonb) to authenticated;
