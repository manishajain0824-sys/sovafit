-- Saving a changed meal plan gives it again to the clients on it (assign_meal_plan). That made a new assignment and left the
-- coach's "Edit a day" changes and the client's own choices behind on the old one. Now they come along when the client gets
-- the SAME plan again. A different plan starts clean, as before. Old rows are never changed or deleted. No table changes.
--
-- Carried over: days from the new start date to the old run's last day, inside the new run.
--   * Day changes (coach): always, as they are, by date. They win over the new version for that slot, also when the new
--     version has nothing there.
--   * Swaps (client): when the slot still has something planned and the chosen meal is still in the plan (the same meal and
--     amount in the new version, or in a carried day change). Dropped when the meal is gone, the slot is empty, or the plan
--     itself now has that meal in that slot.
--   * Recipe book picks (client): when the slot still has a recipe book item that day; otherwise dropped.

set local lock_timeout = '5s';

-- What makes two plan items the same meal: the food / recipe / coach meal, the amount, the name and the numbers.
create function private.meal_plan_item_key(p_item jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object('kind', p_item -> 'kind', 'food_version_id', p_item -> 'food_version_id',
    'recipe_version_id', p_item -> 'recipe_version_id', 'coach_meal_id', p_item -> 'coach_meal_id',
    'serving_label', p_item -> 'serving_label', 'quantity', p_item -> 'quantity', 'name', p_item -> 'name',
    'kcal', p_item -> 'kcal', 'protein', p_item -> 'protein', 'carbs', p_item -> 'carbs', 'fat', p_item -> 'fat'));
$$;
revoke all on function private.meal_plan_item_key(jsonb) from public, anon, authenticated, service_role;

-- Copies day changes and choices from earlier runs of the same plan to the new assignment. p_old: [{id, last}], last = the
-- run's last day before it was cut (days past an earlier end never come back). Called only by assign_meal_plan, which has
-- checked the caller and holds the client's meal plan lock. No bell line: the client chose nothing new.
create function private.meal_plan_carry_over(p_new_id uuid, p_old jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_new public.client_meal_plans;
  v_c public.client_meal_plan_choices;
  v_id uuid;
begin
  if jsonb_array_length(p_old) = 0 then
    return;
  end if;
  select * into strict v_new from public.client_meal_plans where id = p_new_id;

  insert into public.client_meal_plan_days (assignment_id, workspace_id, day, slot, cleared, items, updated_by, updated_at)
  select v_new.id, v_new.workspace_id, d.day, d.slot, d.cleared, d.items, d.updated_by, d.updated_at
  from jsonb_array_elements(p_old) o
  join public.client_meal_plans a on a.id = (o ->> 'id')::uuid and a.workspace_id = v_new.workspace_id
    and a.client_id = v_new.client_id and a.plan_id = v_new.plan_id
  join public.client_meal_plan_days d on d.assignment_id = a.id
  where d.day between v_new.starts_on and least(v_new.ends_on, (o ->> 'last')::date)
  order by d.updated_at desc
  on conflict (assignment_id, day, slot) do nothing;

  for v_c in
    select c.* from jsonb_array_elements(p_old) o
    join public.client_meal_plans a on a.id = (o ->> 'id')::uuid and a.workspace_id = v_new.workspace_id
      and a.client_id = v_new.client_id and a.plan_id = v_new.plan_id
    join public.client_meal_plan_choices c on c.assignment_id = a.id
    where c.day between v_new.starts_on and least(v_new.ends_on, (o ->> 'last')::date)
    order by c.updated_at desc
  loop
    v_id := null;
    if v_c.kind = 'pick' then
      select (x ->> 'id')::uuid into v_id from private.meal_plan_day_items(v_new, v_c.day) x
      where x ->> 'slot' = v_c.slot and x ->> 'kind' = 'pick'
      order by (x ->> 'id' = v_c.plan_item_id::text) desc, (x ->> 'position')::integer limit 1;
    elsif exists (select 1 from private.meal_plan_day_items(v_new, v_c.day) x where x ->> 'slot' = v_c.slot)
      and not exists (select 1 from private.meal_plan_day_items(v_new, v_c.day) x where x ->> 'slot' = v_c.slot
        and private.meal_plan_item_key(x) = private.meal_plan_item_key(v_c.item)) then
      -- A meal from a carried day change keeps its id; a meal of the old version gets the id of the same meal in the new one.
      select v_c.plan_item_id into v_id from public.client_meal_plan_days d cross join lateral jsonb_array_elements(d.items) e
      where d.assignment_id = v_new.id and e.value ->> 'id' = v_c.plan_item_id::text limit 1;
      if v_id is null then
        select i.id into v_id from public.meal_plan_items i
        where i.version_id = v_new.version_id and i.kind = v_c.item ->> 'kind' and i.name = v_c.item ->> 'name'
          and private.meal_plan_item_key(jsonb_build_object('kind', i.kind,
          'food_version_id', i.food_version_id, 'recipe_version_id', i.recipe_version_id, 'coach_meal_id', i.coach_meal_id,
          'serving_label', i.serving_label, 'quantity', i.quantity, 'name', i.name, 'kcal', i.kcal, 'protein', i.protein_g,
          'carbs', i.carbs_g, 'fat', i.fat_g)) = private.meal_plan_item_key(v_c.item)
        order by (i.id = v_c.plan_item_id) desc, (i.slot = v_c.item ->> 'slot') desc, i.week, i.day, i.slot, i.position limit 1;
      end if;
    end if;
    if v_id is not null then
      insert into public.client_meal_plan_choices (assignment_id, workspace_id, day, slot, kind, plan_item_id, item, picks,
        created_at, updated_at)
      values (v_new.id, v_new.workspace_id, v_c.day, v_c.slot, v_c.kind, v_id,
        case when v_c.kind = 'swap' then v_c.item || jsonb_build_object('id', v_id) end, v_c.picks, v_c.created_at, v_c.updated_at)
      on conflict (assignment_id, day, slot) do nothing;
    end if;
  end loop;
end;
$$;
revoke all on function private.meal_plan_carry_over(uuid, jsonb) from public, anon, authenticated, service_role;

-- As in 20261222800000_food_review_pass2b.sql, plus v_same and the carry over call.
create or replace function public.assign_meal_plan(p_plan_id uuid, p_client_ids uuid[], p_starts_on date, p_weeks integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_plan public.meal_plans;
  v_ver public.meal_plan_versions;
  v_c uuid;
  v_aid uuid;
  v_out jsonb := '[]';
  v_t public.nutrition_targets;
  v_shared integer;
  v_same jsonb;
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  select * into v_plan from public.meal_plans where id = p_plan_id;
  if not found or not public.is_coach_of(v_plan.workspace_id) then
    raise exception 'You cannot assign this meal plan.' using errcode = '42501';
  end if;
  if v_plan.archived_at is not null or v_plan.current_version_id is null then
    raise exception 'This meal plan cannot be assigned.' using errcode = '22023';
  end if;
  if p_client_ids is null or cardinality(p_client_ids) not between 1 and 50 or array_position(p_client_ids, null) is not null
     or (select count(distinct x) from unnest(p_client_ids) x) <> cardinality(p_client_ids) then
    raise exception 'Pick 1 to 50 clients.' using errcode = '22023';
  end if;
  if p_weeks is null or p_weeks not between 1 and 26 then
    raise exception 'A plan runs 1 to 26 weeks.' using errcode = '22023';
  end if;
  if p_starts_on is null or p_starts_on not between current_date - 1 and current_date + 365 then
    raise exception 'Pick a start date from today.' using errcode = '22023';
  end if;
  foreach v_c in array p_client_ids loop
    if not public.is_client_in(v_plan.workspace_id, v_c) then
      raise exception 'Every person must be a client of this workspace.' using errcode = '42501';
    end if;
    if private.is_paused(v_plan.workspace_id, v_c) then
      raise exception 'client_paused' using errcode = 'PT429', hint = 'client_paused',
        detail = 'This client is paused. Unpause them (or upgrade) to give them a meal plan.';
    end if;
    -- Not before today on the client's own clock (the database's yesterday can still be a client's today). A client
    -- whose clock is unknown keeps the database-date bound above.
    if public.client_zone(v_c, v_plan.workspace_id) is not null and p_starts_on < public.client_today(v_c, v_plan.workspace_id) then
      raise exception 'Pick a start date from today.' using errcode = '22023';
    end if;
  end loop;
  if not private.rate_take('meal_plan_assign:' || v_uid::text, interval '1 minute', 30) then
    raise exception 'rate_limited' using errcode = 'PT429', hint = 'Too many changes. Try again in a minute.';
  end if;
  select * into v_ver from public.meal_plan_versions where id = v_plan.current_version_id;

  foreach v_c in array p_client_ids loop
    perform pg_advisory_xact_lock(hashtextextended('meal_plan:' || v_plan.workspace_id::text || ':' || v_c::text, 0));
    -- The rows the update below cuts that are runs of this same plan, with their last day before the cut. Locked first:
    -- end_meal_plan does not take the lock above and may be changing that last day right now. No key: a client
    -- logging a plan meal at this moment (its foreign-key check) must not wait for this.
    select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'last', r.ends_on)), '[]') into v_same from (
      select id, ends_on from public.client_meal_plans
      where workspace_id = v_plan.workspace_id and client_id = v_c and plan_id = v_plan.id
        and ends_on >= p_starts_on and ends_on >= starts_on and starts_on <= p_starts_on + p_weeks * 7 - 1
      for no key update) r;
    -- Only a plan that really overlaps the new one is cut (an ended plan whose last day is still ahead too), not one that
    -- only starts after the new plan's last day.
    update public.client_meal_plans set status = 'ended', ended_at = coalesce(ended_at, now()),
      ends_on = greatest(starts_on, p_starts_on) - 1
    where workspace_id = v_plan.workspace_id and client_id = v_c
      and ends_on >= p_starts_on and ends_on >= starts_on and starts_on <= p_starts_on + p_weeks * 7 - 1;
    insert into public.client_meal_plans (workspace_id, client_id, plan_id, version_id, starts_on, ends_on, assigned_by)
    values (v_plan.workspace_id, v_c, v_plan.id, v_ver.id, p_starts_on, p_starts_on + p_weeks * 7 - 1, v_uid)
    returning id into v_aid;
    perform private.meal_plan_carry_over(v_aid, v_same);
    select * into v_t from public.nutrition_targets where workspace_id = v_plan.workspace_id and client_id = v_c;
    v_out := v_out || jsonb_build_array(jsonb_build_object('client_id', v_c, 'assignment_id', v_aid,
      'below_minimum', coalesce((select jsonb_agg(e.key order by e.key) from jsonb_each(v_ver.totals) e
        where v_t.min_calories is not null and (e.value ->> 'kcal')::numeric < v_t.min_calories), '[]'),
      'off_target', coalesce((select jsonb_agg(jsonb_build_object('day', e.key) || private.meal_plan_fit((e.value ->> 'kcal')::numeric,
          v_t.calories) order by e.key) from jsonb_each(v_ver.totals) e
        where private.meal_plan_fit((e.value ->> 'kcal')::numeric, v_t.calories) ->> 'kind' in ('under', 'over')), '[]')));
  end loop;
  v_shared := private.meal_plan_share_recipes(
    (select coalesce(array_agg(recipe_version_id), '{}') from public.meal_plan_items where version_id = v_ver.id and recipe_version_id is not null),
    p_client_ids, v_uid);
  return jsonb_build_object('assignments', v_out, 'shared', v_shared);
end;
$$;
