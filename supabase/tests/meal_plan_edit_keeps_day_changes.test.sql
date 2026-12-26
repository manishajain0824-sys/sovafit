begin;
select plan(37);

-- 20261224065000: giving a client the same plan again (what saving a changed plan does) keeps the coach's day changes and
-- the client's own choices from the start date on. dN = today + N.
select tests.create_user('ck-coach@t.local', 'Coach') as coach \gset
select tests.create_user('ck-a@t.local', 'Client A') as a \gset
select tests.create_user('ck-b@t.local', 'Client B') as b \gset
select tests.create_user('ck-c@t.local', 'Client C') as c \gset
select tests.create_user('ck-d@t.local', 'Client D') as d \gset
select tests.create_user('ck-e@t.local', 'Client E') as e \gset
select tests.create_workspace('CK', :'coach') as ws \gset
select tests.create_user('ck-coach2@t.local', 'Coach of another workspace') as coach2 \gset
select tests.create_workspace('CK other', :'coach2') as ws2 \gset
select tests.add_client(:'ws', x) from unnest(array[:'a', :'b', :'c', :'d', :'e']::uuid[]) x;

-- One day of a plan: quick lines and a recipe book item. p_drop = weekday without Snack, p_rice = weekday with Rice for Breakfast.
create function pg_temp.items(p_lunch text, p_drop int, p_rice int) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('week', 1, 'day', d, 'slot', s, 'position', 0, 'kind', case s when 'Snack' then 'pick' else 'quick' end,
    'name', case s when 'Breakfast' then case when d = p_rice then 'Rice' else 'Oats' end when 'Lunch' then p_lunch
      when 'Dinner' then 'Rice' else 'Pick from recipe book' end, 'kcal', 400, 'protein', 20, 'carbs', 40, 'fat', 10))
  from generate_series(1, 7) d, unnest(array['Breakfast', 'Lunch', 'Dinner', 'Snack']) s where not (s = 'Snack' and d = p_drop);
$$;
create function pg_temp.dow(n int) returns int language sql as $$ select extract(isodow from current_date + n)::int $$;
create function pg_temp.assign(p uuid, who uuid, n int, w int) returns uuid language sql as $$
  select (public.assign_meal_plan(p, array[who], current_date + n, w) -> 'assignments' -> 0 ->> 'assignment_id')::uuid $$;
create function pg_temp.line(n text) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('kind', 'quick', 'position', 0, 'name', n, 'kcal', 500, 'protein', 30, 'carbs', 50, 'fat', 10)) $$;

reset role;
select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
set local role service_role;
select public.cache_external_food('{"kind":"usda","source_id":"880177","name":"CK oats","kcal":379,"protein":13,"carbs":67,"fat":6,"servings":[{"label":"1 cup","grams":81}]}'::jsonb) as oats \gset
reset role;
select tests.act_as(:'coach');
select (public.save_recipe(json_build_object('workspace_id', :'ws', 'name', 'Dal', 'yield_servings', 1)::jsonb,
  format('[{"food_version_id":"%s","serving_label":"1 cup","quantity":1}]', :'oats')::jsonb)) ->> 'version_id' as rv \gset
select recipe_id as r from public.recipe_versions where id = :'rv' \gset
select set_config('app.picks', format('[{"recipe_id":"%s","servings":1}]', :'r'), true);

select (public.save_meal_plan(jsonb_build_object('workspace_id', :'ws', 'name', 'P', 'cycle_weeks', 1,
  'items', pg_temp.items('Soup', 0, 0)))) ->> 'plan_id' as p \gset
select current_version_id as v1 from public.meal_plans where id = :'p' \gset
select (public.save_meal_plan(jsonb_build_object('workspace_id', :'ws', 'name', 'Other', 'cycle_weeks', 1,
  'items', pg_temp.items('Soup', 0, 0)))) ->> 'plan_id' as q \gset
select id as rice1 from public.meal_plan_items where version_id = :'v1' and slot = 'Dinner' and day = pg_temp.dow(3) \gset
select id as soup1 from public.meal_plan_items where version_id = :'v1' and slot = 'Lunch' and day = pg_temp.dow(3) \gset
select id as pick5 from public.meal_plan_items where version_id = :'v1' and slot = 'Snack' and day = pg_temp.dow(5) \gset
select id as pick9 from public.meal_plan_items where version_id = :'v1' and slot = 'Snack' and day = pg_temp.dow(9) \gset

select pg_temp.assign(:'p', :'a', 0, 2) as a1 \gset
select pg_temp.assign(:'p', :'b', 0, 2) as b1 \gset
select pg_temp.assign(:'p', :'c', 0, 1) as c1 \gset
select pg_temp.assign(:'p', :'c', 7, 1) as c2 \gset
select pg_temp.assign(:'p', :'d', 0, 1) as d1 \gset
select public.set_meal_plan_day(:'a1', current_date, 'Dinner', pg_temp.line('Today only'));
select public.set_meal_plan_day(:'a1', current_date + 2, 'Dinner', pg_temp.line('Fish')) -> 0 ->> 'id' as fish \gset
select public.set_meal_plan_day(:'a1', current_date + 1, 'Lunch', '[]'::jsonb);
select public.set_meal_plan_day(:'a1', current_date + 9, 'Lunch', pg_temp.line('Late lunch'));
select public.set_meal_plan_day(:'b1', current_date + 4, 'Dinner', pg_temp.line('B fish'));
select public.set_meal_plan_day(:'c1', current_date + 2, 'Dinner', pg_temp.line('C run 1'));
select public.set_meal_plan_day(:'c2', current_date + 8, 'Dinner', pg_temp.line('C run 2'));
select tests.act_as(:'a');
select public.swap_planned_item(:'a1', current_date + 3, 'Breakfast', :'rice1');
select public.swap_planned_item(:'a1', current_date + 4, 'Breakfast', :'soup1');
select public.swap_planned_item(:'a1', current_date + 6, 'Breakfast', :'fish');
select public.swap_planned_item(:'a1', current_date + 8, 'Breakfast', :'rice1');
select public.pick_from_recipe_book(:'a1', current_date + 5, :'pick5', current_setting('app.picks')::jsonb);
select public.pick_from_recipe_book(:'a1', current_date + 9, :'pick9', current_setting('app.picks')::jsonb);
select tests.act_as(:'d');
select public.swap_planned_item(:'d1', current_date, 'Breakfast', :'rice1');

-- The coach saves changed meals: Soup becomes Stew, no Snack on d9's weekday (d2), Rice for Breakfast on d8's weekday (d1).
select tests.act_as(:'coach');
select (public.save_meal_plan(jsonb_build_object('workspace_id', :'ws', 'id', :'p', 'name', 'P', 'cycle_weeks', 1,
  'items', pg_temp.items('Stew', pg_temp.dow(9), pg_temp.dow(8))))) ->> 'version_id' as v2 \gset
select isnt(:'v2'::uuid, :'v1'::uuid, 'changed meals make a new version');
select count(*)::int as bells from public.coach_notifications where client_id = :'a' \gset
select pg_temp.assign(:'p', :'a', 1, 2) as a2 \gset

select is((select items -> 0 ->> 'name' from public.client_meal_plan_days where assignment_id = :'a2' and day = current_date + 2 and slot = 'Dinner'),
  'Fish', 'a day change from the start date on is kept');
select is((select items -> 0 ->> 'id' from public.client_meal_plan_days where assignment_id = :'a2' and day = current_date + 2 and slot = 'Dinner'),
  :'fish', 'with the same item id');
select is((select updated_by from public.client_meal_plan_days where assignment_id = :'a2' and day = current_date + 2 and slot = 'Dinner'),
  :'coach'::uuid, 'and who made it');
select is((select cleared from public.client_meal_plan_days where assignment_id = :'a2' and day = current_date + 1 and slot = 'Lunch'),
  true, 'a cleared meal stays cleared, on the start date too');
select is((select count(*)::int from public.client_meal_plan_days where assignment_id = :'a2'), 3, 'a change before the start date is not copied');
select is((select count(*)::int from public.client_meal_plan_days where assignment_id = :'a1'), 4, 'the old day changes are untouched');
select is((select version_id || ':' || slot from public.meal_plan_items where id = (select plan_item_id from public.client_meal_plan_choices
  where assignment_id = :'a2' and day = current_date + 3)), :'v2' || ':Dinner', 'a swap points to the same meal in the new version');
select is((select (item ->> 'id')::uuid = plan_item_id and item ->> 'name' = 'Rice' from public.client_meal_plan_choices
  where assignment_id = :'a2' and day = current_date + 3), true, 'and shows that meal');
select is((select count(*)::int from public.client_meal_plan_choices where assignment_id = :'a2' and day = current_date + 4), 0,
  'a swap to a meal the plan no longer has is dropped');
select is((select plan_item_id from public.client_meal_plan_choices where assignment_id = :'a2' and day = current_date + 6), :'fish'::uuid,
  'a swap to a meal from a kept day change is kept');
select is((select count(*)::int from public.client_meal_plan_choices where assignment_id = :'a2' and day = current_date + 8), 0,
  'a swap to what the plan now has in that slot is not needed');
select is((select i.version_id || ':' || i.day from public.client_meal_plan_choices c join public.meal_plan_items i on i.id = c.plan_item_id
  where c.assignment_id = :'a2' and c.day = current_date + 5 and c.kind = 'pick'), :'v2' || ':' || pg_temp.dow(5), 'recipe book picks move to the new pick item');
select is((select picks from public.client_meal_plan_choices where assignment_id = :'a2' and day = current_date + 5),
  (select picks from public.client_meal_plan_choices where assignment_id = :'a1' and day = current_date + 5), 'with the same picks');
select is((select count(*)::int from public.client_meal_plan_choices where assignment_id = :'a2' and day = current_date + 9), 0,
  'picks for a slot the plan no longer has are dropped');
select is((select count(*)::int from public.client_meal_plan_choices where assignment_id = :'a1'), 6, 'the old choices are untouched');
select is((select count(*)::int from public.coach_notifications where client_id = :'a'), :bells, 'no new bell line');

-- Access
select tests.act_as(:'a');
select is((select count(*)::int from public.client_meal_plan_days where assignment_id = :'a2'), 3, 'the client reads their kept day changes');
select tests.act_as(:'b');
select is((select count(*)::int from public.client_meal_plan_days where assignment_id = :'a2')
  + (select count(*)::int from public.client_meal_plan_choices where assignment_id = :'a2'), 0, 'another client does not');
select tests.act_as(:'coach2');
select is((select count(*)::int from public.client_meal_plan_days where assignment_id = :'a2')
  + (select count(*)::int from public.client_meal_plan_choices where assignment_id = :'a2'), 0, 'nor does a coach of another workspace');
select tests.act_as(:'coach');
select is((select count(*)::int from public.client_meal_plan_choices where assignment_id = :'a2'), 3, 'their own coach reads the kept choices');
reset role;
select ok(not has_function_privilege(r, 'private.meal_plan_carry_over(uuid, jsonb)', 'execute')
  and not has_function_privilege(r, 'private.meal_plan_item_key(jsonb)', 'execute'), r || ' cannot call the helpers')
from unnest(array['authenticated', 'service_role']) r;

-- Another start date and a shorter run, from the copied rows: only d2 to d8.
select tests.act_as(:'coach');
select pg_temp.assign(:'p', :'a', 2, 1) as a3 \gset
select is((select array_agg(day - current_date order by day) from public.client_meal_plan_days where assignment_id = :'a3'), array[2],
  'a shorter run takes only its own days');
-- Ended early by the coach: what was planned after that day does not come back.
select public.end_meal_plan(:'a3', current_date + 3);
select pg_temp.assign(:'p', :'a', 2, 2) as a4 \gset
select is((select max(day) - current_date from public.client_meal_plan_choices where assignment_id = :'a4'), 3,
  'nothing past an earlier end comes back');

-- A different plan starts clean, and the first plan after it too.
select pg_temp.assign(:'q', :'b', 1, 2) as b2 \gset
select is((select count(*)::int from public.client_meal_plan_days where assignment_id = :'b2'), 0, 'a different plan starts clean');
select pg_temp.assign(:'p', :'b', 1, 2) as b3 \gset
select is((select count(*)::int from public.client_meal_plan_days where assignment_id = :'b3'), 0, 'back to the first plan is a new start');

-- Two runs of the plan (now and next week) replaced by one: both runs' changes are kept.
select pg_temp.assign(:'p', :'c', 1, 2) as c3 \gset
select is((select array_agg(items -> 0 ->> 'name' order by day) from public.client_meal_plan_days where assignment_id = :'c3'),
  array['C run 1', 'C run 2'], 'changes of several runs are kept');

-- From today: the kept swap can be logged.
select pg_temp.assign(:'p', :'d', 0, 1) as d2 \gset
select plan_item_id as dswap from public.client_meal_plan_choices where assignment_id = :'d2' \gset
select tests.act_as(:'d');
select gen_random_uuid() as dm \gset
select is(public.log_planned_item(:'dm', :'d2', current_date, :'dswap', null, 'Breakfast'), :'dm'::uuid, 'a kept swap can be logged');
select is((select name from public.meals where id = :'dm'), 'Rice', 'as the meal the client chose');

-- Given again without a change (same version): the swap keeps its own item, not another day's copy of the same meal.
select id as rice7 from public.meal_plan_items where version_id = :'v2' and slot = 'Dinner' and day = 7 \gset
select public.swap_planned_item(:'d2', current_date + 3, 'Breakfast', :'rice7');
select tests.act_as(:'coach');
select pg_temp.assign(:'p', :'d', 1, 1) as d3 \gset
select is((select plan_item_id from public.client_meal_plan_choices where assignment_id = :'d3' and day = current_date + 3), :'rice7'::uuid,
  'the same version keeps the exact item');

-- A two-week plan (recipe book item in week 1 only) moved by one week: a date falls in the other plan week.
select tests.act_as(:'coach');
select (public.save_meal_plan(jsonb_build_object('workspace_id', :'ws', 'name', 'Two weeks', 'cycle_weeks', 2, 'items',
  pg_temp.items('Soup', 0, 0) || (select jsonb_agg(x || '{"week": 2}') from jsonb_array_elements(pg_temp.items('Soup', 0, 0)) x where x ->> 'slot' <> 'Snack')))) ->> 'plan_id' as t \gset
select pg_temp.assign(:'t', :'e', 0, 4) as e1 \gset
select public.set_meal_plan_day(:'e1', current_date + 14, 'Dinner', pg_temp.line('Fish'));
select i.id as pick14 from public.meal_plan_items i join public.client_meal_plans m on m.version_id = i.version_id
  where m.id = :'e1' and i.slot = 'Snack' and i.day = pg_temp.dow(14) \gset
select tests.act_as(:'e');
select public.pick_from_recipe_book(:'e1', current_date + 14, :'pick14', current_setting('app.picks')::jsonb);
select tests.act_as(:'coach');
select pg_temp.assign(:'t', :'e', 7, 3) as e2 \gset
select is((select items -> 0 ->> 'name' from public.client_meal_plan_days where assignment_id = :'e2' and day = current_date + 14), 'Fish',
  'a day change stays on its date when the plan weeks shift');
select is((select count(*)::int from public.client_meal_plan_choices where assignment_id = :'e2'), 0, 'picks go when that week has no recipe book item');

-- A paused client: refused as before, and nothing changes.
reset role;
insert into public.paused_clients (workspace_id, user_id) values (:'ws', :'c');
select tests.act_as(:'coach');
select throws_ok(format('select public.assign_meal_plan(%L, array[%L]::uuid[], current_date + 2, 2)', :'p', :'c'), 'PT429', 'client_paused', 'a paused client is refused');
select is((select status from public.client_meal_plans where id = :'c3'), 'active', 'their plan stays');
select is((select count(*)::int from public.client_meal_plan_days where assignment_id = :'c3'), 2, 'with its day changes');
select is((select count(*)::int from public.client_meal_plans where client_id = :'c'), 3, 'and no new run');

select * from finish();
rollback;
