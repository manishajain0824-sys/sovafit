begin;
select plan(191);

-- N4 meal plans (20261218460000_n4_meal_plans.sql). Workspace A: coach A, clients A1, A2, A3 (paused), A5 (parity
-- fixture). Workspace B: coach B, client B1.
select tests.create_user('mp-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('mp-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('mp-a2@t.local', 'Client A2') as a2 \gset
select tests.create_user('mp-a3@t.local', 'Client A3') as a3 \gset
select tests.create_user('mp-a5@t.local', 'Client A5') as a5 \gset
select tests.create_user('mp-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('mp-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('MP A', :'coach_a') as ws_a \gset
select tests.create_workspace('MP B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_a', :'a3');
select tests.add_client(:'ws_a', :'a5');
select tests.add_client(:'ws_b', :'b1');
select extract(isodow from current_date)::int as dow, extract(isodow from current_date + 1)::int as dow1,
  gen_random_uuid() as m1, gen_random_uuid() as m2, gen_random_uuid() as m3, gen_random_uuid() as m4,
  gen_random_uuid() as m5, gen_random_uuid() as m6 \gset

-- ---------------------------------------------------------------------------------------------------------------
-- Structure
-- ---------------------------------------------------------------------------------------------------------------
select ok((select bool_and(c.relrowsecurity) from pg_class c where c.oid in ('public.meal_plans'::regclass,
  'public.meal_plan_versions'::regclass, 'public.meal_plan_items'::regclass, 'public.client_meal_plans'::regclass,
  'public.client_meal_plan_days'::regclass, 'public.client_meal_plan_choices'::regclass)), 'RLS is on for the six meal plan tables');
select ok(not (select bool_or(has_table_privilege('anon', t, 'select')) from unnest(array['public.meal_plans',
  'public.meal_plan_versions', 'public.meal_plan_items', 'public.client_meal_plans', 'public.client_meal_plan_days',
  'public.client_meal_plan_choices']) t), 'anon reads none of them');
select ok(not (select bool_or(has_table_privilege(r, t, 'insert') or has_table_privilege(r, t, 'update')
    or has_table_privilege(r, t, 'delete'))
  from unnest(array['public.meal_plans', 'public.meal_plan_versions', 'public.meal_plan_items', 'public.client_meal_plans',
    'public.client_meal_plan_days', 'public.client_meal_plan_choices']) t, unnest(array['authenticated', 'service_role']) r),
  'nobody writes the tables directly');
select ok(not has_column_privilege('authenticated', 'public.meals', 'plan_item_id', 'insert')
  and not has_column_privilege('authenticated', 'public.meals', 'plan_item_id', 'update')
  and not has_column_privilege('authenticated', 'public.meals', 'plan_assignment_id', 'insert')
  and not has_column_privilege('authenticated', 'public.meals', 'plan_assignment_id', 'update'),
  'clients cannot set the plan link on a meal');
select ok((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) from pg_proc p
  where p.oid in ('public.save_meal_plan(jsonb)'::regprocedure, 'public.assign_meal_plan(uuid, uuid[], date, integer)'::regprocedure,
    'public.end_meal_plan(uuid, date)'::regprocedure, 'public.set_meal_plan_day(uuid, date, text, jsonb)'::regprocedure,
    'public.log_planned_item(uuid, uuid, date, uuid, timestamptz, text)'::regprocedure,
    'public.swap_planned_item(uuid, date, text, uuid)'::regprocedure,
    'public.meal_plan_recipe_book(uuid)'::regprocedure,
    'public.pick_from_recipe_book(uuid, date, uuid, jsonb)'::regprocedure,
    'public.clear_meal_plan_choice(uuid, date, text)'::regprocedure,
    'private.meal_plan_log_picks(uuid, public.client_meal_plans, date, text, uuid, jsonb, timestamptz)'::regprocedure,
    'private.planned_vs_eaten(uuid, uuid, date, date)'::regprocedure, 'private.meal_plan_log(uuid, public.client_meal_plans, date, jsonb, text, timestamptz)'::regprocedure)),
  'the functions are security definer with an empty search_path');
select ok((select bool_and(not has_function_privilege('anon', f, 'execute') and not has_function_privilege('service_role', f, 'execute')
    and has_function_privilege('authenticated', f, 'execute'))
  from unnest(array['public.save_meal_plan(jsonb)', 'public.assign_meal_plan(uuid, uuid[], date, integer)',
    'public.end_meal_plan(uuid, date)', 'public.set_meal_plan_day(uuid, date, text, jsonb)',
    'public.log_planned_item(uuid, uuid, date, uuid, timestamptz, text)', 'public.swap_planned_item(uuid, date, text, uuid)',
    'public.meal_plan_recipe_book(uuid)', 'public.pick_from_recipe_book(uuid, date, uuid, jsonb)',
    'public.clear_meal_plan_choice(uuid, date, text)']) f),
  'only signed-in users call the meal plan functions');
select ok((select bool_and(not has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('service_role', f, 'execute')
    and not has_function_privilege('anon', f, 'execute'))
  from unnest(array['private.planned_vs_eaten(uuid, uuid, date, date)',
    'private.meal_plan_log(uuid, public.client_meal_plans, date, jsonb, text, timestamptz)',
    'private.meal_plan_build_item(uuid, jsonb, boolean)', 'private.meal_plan_share_recipes(uuid[], uuid[], uuid)',
    'private.meal_plan_my_assignment(uuid, date, boolean)', 'private.meal_plan_existing(uuid, uuid)',
    'private.meal_plan_log_picks(uuid, public.client_meal_plans, date, text, uuid, jsonb, timestamptz)',
    'private.meal_plan_check_picks(uuid, jsonb)',
    'private.meal_plan_day_items(public.client_meal_plans, date)']) f),
  'nobody calls the private helpers (planned_vs_eaten included)');
select is((select count(*)::int from pg_policies where policyname = 'coach_two_step' and permissive = 'RESTRICTIVE'
  and tablename in ('meal_plans', 'meal_plan_versions', 'meal_plan_items', 'client_meal_plans', 'client_meal_plan_days',
    'client_meal_plan_choices')), 6, 'all six have the two-step policy');
select ok(pg_get_constraintdef((select oid from pg_constraint where conname = 'coach_notifications_kind_check'
  and conrelid = 'public.coach_notifications'::regclass)) like '%workout_swapped%meal_plan_swapped%',
  'the bell keeps its kinds and adds meal_plan_swapped');

-- ---------------------------------------------------------------------------------------------------------------
-- Fixtures: a usda food, coach pantries, recipes (A: r1 in the plan, r2 for a day change, r3 book only; B: rb),
-- coach meals.
-- ---------------------------------------------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
set local role service_role;
select public.cache_external_food('{"kind":"usda","source_id":"880101","name":"MP oats","kcal":379,"protein":13.15,"carbs":67.7,"fat":6.52,"fiber":10.1,"servings":[{"label":"1 cup","grams":81}]}'::jsonb) as oats \gset
reset role;
select tests.act_as(:'coach_b');
select public.save_custom_food(json_build_object('workspace_id', :'ws_b', 'name', 'MP B pantry', 'kcal', 100, 'protein', 1,
  'carbs', 1, 'fat', 1)::jsonb) as bpantry \gset
select (public.save_recipe(json_build_object('workspace_id', :'ws_b', 'name', 'B stew', 'yield_servings', 1)::jsonb,
  format('[{"food_version_id":"%s","serving_label":"1 cup","quantity":1}]', :'oats')::jsonb)) ->> 'version_id' as rbv \gset
select recipe_id as rb from public.recipe_versions where id = :'rbv' \gset
select tests.act_as(:'coach_a');
select (public.save_recipe(json_build_object('workspace_id', :'ws_a', 'name', 'Chicken bowl', 'yield_servings', 2)::jsonb,
  format('[{"food_version_id":"%s","serving_label":"1 cup","quantity":4}]', :'oats')::jsonb)) ->> 'version_id' as r1v \gset
select (public.save_recipe(json_build_object('workspace_id', :'ws_a', 'name', 'Dal', 'yield_servings', 1)::jsonb,
  format('[{"food_version_id":"%s","serving_label":"1 cup","quantity":2}]', :'oats')::jsonb)) ->> 'version_id' as r2v \gset
select (public.save_recipe(json_build_object('workspace_id', :'ws_a', 'name', 'Paneer wrap', 'yield_servings', 1)::jsonb,
  format('[{"food_version_id":"%s","serving_label":"1 cup","quantity":1}]', :'oats')::jsonb)) ->> 'version_id' as r3v \gset
select recipe_id as r1 from public.recipe_versions where id = :'r1v' \gset
select recipe_id as r2 from public.recipe_versions where id = :'r2v' \gset
select recipe_id as r3 from public.recipe_versions where id = :'r3v' \gset
reset role;
insert into public.coach_meals (workspace_id, name, calories, protein_g, carbs_g, fat_g) values (:'ws_a', 'Egg toast', 350, 20, 30, 15)
returning id as cm1 \gset
insert into public.coach_meals (workspace_id, name, calories) values (:'ws_b', 'B meal', 350) returning id as cmb \gset
-- A1's own recipe (not in any book).
select tests.act_as(:'a1');
select (public.save_recipe(json_build_object('workspace_id', :'ws_a', 'name', 'A1 own', 'yield_servings', 1)::jsonb,
  format('[{"food_version_id":"%s","serving_label":"1 cup","quantity":1}]', :'oats')::jsonb)) ->> 'recipe_id' as a1r \gset
select current_version_id as a1rv from public.recipes where id = :'a1r' \gset

-- Plan P1 items: every day, Breakfast = oats or (alt 0) Egg toast, Lunch = Chicken bowl, Dinner = a quick line,
-- Snack = "pick from recipe book" (budget 300 / 20 / 30 / 10). Client-sent numbers on a food item are ignored.
select set_config('app.p1', (select jsonb_agg(x)::text from generate_series(1, 7) d, lateral (values
  (jsonb_build_object('week', 1, 'day', d, 'slot', 'Breakfast', 'position', 0, 'alt_group', 0, 'kind', 'food',
    'food_version_id', :'oats', 'serving_label', '1 cup', 'quantity', 1, 'kcal', 9999)),
  (jsonb_build_object('week', 1, 'day', d, 'slot', 'Breakfast', 'position', 1, 'alt_group', 0, 'kind', 'coach_meal',
    'coach_meal_id', :'cm1')),
  (jsonb_build_object('week', 1, 'day', d, 'slot', 'Lunch', 'position', 0, 'kind', 'recipe', 'recipe_version_id', :'r1v',
    'serving_label', '1 serving', 'quantity', 1)),
  (jsonb_build_object('week', 1, 'day', d, 'slot', 'Dinner', 'position', 0, 'kind', 'quick', 'name', 'Rice and greens',
    'kcal', 650, 'protein', 45, 'carbs', 70, 'fat', 15)),
  (jsonb_build_object('week', 1, 'day', d, 'slot', 'Snack', 'position', 0, 'kind', 'pick', 'kcal', 300, 'protein', 20,
    'carbs', 30, 'fat', 10))) v(x)), true);

-- ---------------------------------------------------------------------------------------------------------------
-- save_meal_plan
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'coach_a');
select (r ->> 'plan_id') as p1, (r ->> 'version_id') as p1v1 from (select public.save_meal_plan(json_build_object(
  'workspace_id', :'ws_a', 'name', 'Lean week', 'note', 'Drink water', 'cycle_weeks', 1,
  'items', current_setting('app.p1')::jsonb)::jsonb) r) x \gset
select is((select count(*)::int from public.meal_plan_items where version_id = :'p1v1'), 35, 'a coach saves a plan: 35 items');
select is((select grams::text || ':' || kcal::text from public.meal_plan_items where version_id = :'p1v1' and kind = 'food' limit 1),
  '81.0:307', 'food grams and numbers come from the food (the sent 9999 is ignored)');
select is((select name || ':' || kcal::text from public.meal_plan_items where version_id = :'p1v1' and kind = 'coach_meal' limit 1),
  'Egg toast:350', 'a coach meal is a snapshot of its name and numbers');
select is((select name from public.meal_plan_items where version_id = :'p1v1' and kind = 'pick' limit 1),
  'Pick from recipe book', 'a pick slot gets a default name');
select is((select (totals -> '1-1' ->> 'kcal')::numeric from public.meal_plan_versions where id = :'p1v1'),
  (select sum(kcal) from public.meal_plan_items where version_id = :'p1v1' and day = 1 and kind <> 'coach_meal'),
  'day totals count the first "or" option only (countedItems)');
select is((public.save_meal_plan(json_build_object('workspace_id', :'ws_a', 'id', :'p1', 'name', 'Lean week 2')::jsonb)) ->> 'version_id',
  :'p1v1', 'renaming without items keeps the version');
select (public.save_meal_plan(json_build_object('workspace_id', :'ws_a', 'id', :'p1', 'name', 'Lean week', 'cycle_weeks', 1,
  'items', current_setting('app.p1')::jsonb)::jsonb)) ->> 'version_id' as p1v \gset
select isnt(:'p1v'::uuid, :'p1v1'::uuid, 'saving items makes a new version');
select is((select count(*)::int from public.meal_plan_items where version_id = :'p1v1'), 35, 'the old version is untouched');
select is((select current_version_id from public.meal_plans where id = :'p1'), :'p1v'::uuid, 'the plan points at the new version');
-- Plan P2 (no pick slot) stays in the library unassigned for now.
select (public.save_meal_plan(json_build_object('workspace_id', :'ws_a', 'name', 'Library only', 'cycle_weeks', 1,
  'items', (select jsonb_agg(jsonb_build_object('week', 1, 'day', d, 'slot', 'Lunch', 'position', 0, 'kind', 'quick',
    'name', 'Soup', 'kcal', 400, 'protein', 20, 'carbs', 40, 'fat', 10)) from generate_series(1, 7) d))::jsonb)) ->> 'plan_id' as p2 \gset
select current_version_id as p2v from public.meal_plans where id = :'p2' \gset

-- Input and access refusals
select throws_ok(format($$select public.save_meal_plan(json_build_object('workspace_id', %L, 'name', 'Detox week', 'cycle_weeks', 1, 'items', '[]'::jsonb)::jsonb)$$, :'ws_a'),
  '22023', 'Please do not use "detox".', 'banned words in the name are refused');
select throws_ok(format($$select public.save_meal_plan(json_build_object('workspace_id', %L, 'name', 'X', 'cycle_weeks', 1, 'items',
  '[{"week":1,"day":1,"slot":"Lunch","position":0,"kind":"quick","name":"Cheat meal","kcal":500,"protein":1,"carbs":1,"fat":1}]'::jsonb)::jsonb)$$, :'ws_a'),
  '22023', 'Please do not use "cheat".', 'banned words in a quick line are refused');
select throws_ok(format($$select public.save_meal_plan(json_build_object('workspace_id', %L, 'name', 'X', 'cycle_weeks', 1, 'items',
  (select jsonb_agg(jsonb_build_object('week',1,'day',1,'slot','Lunch','position',p,'alt_group',0,'kind','quick','name','Q','kcal',1,'protein',0,'carbs',0,'fat',0)) from generate_series(0,3) p))::jsonb)$$, :'ws_a'),
  '22023', 'Offer at most 3 choices in one meal.', 'at most 3 "or" choices');
select throws_ok(format($$select public.save_meal_plan(json_build_object('workspace_id', %L, 'name', 'X', 'cycle_weeks', 1, 'items',
  '[{"week":1,"day":1,"slot":"Lunch","position":0,"kind":"quick","name":"A","kcal":1,"protein":0,"carbs":0,"fat":0},{"week":1,"day":1,"slot":"Lunch","position":0,"kind":"quick","name":"B","kcal":1,"protein":0,"carbs":0,"fat":0}]'::jsonb)::jsonb)$$, :'ws_a'),
  '22023', 'Two items share one place in a meal.', 'one item per place');
select throws_ok(format($$select public.save_meal_plan(json_build_object('workspace_id', %L, 'name', 'X', 'cycle_weeks', 1, 'items',
  '[{"week":2,"day":1,"slot":"Lunch","position":0,"kind":"quick","name":"A","kcal":1,"protein":0,"carbs":0,"fat":0}]'::jsonb)::jsonb)$$, :'ws_a'),
  '22023', 'An item is in a week after the cycle.', 'items stay within the cycle');
select throws_ok(format($$select public.save_meal_plan(json_build_object('workspace_id', %L, 'name', 'X', 'cycle_weeks', 1, 'items',
  '[{"week":1,"day":1,"slot":"Snack","position":0,"kind":"pick","kcal":0,"protein":0,"carbs":0,"fat":0}]'::jsonb)::jsonb)$$, :'ws_a'),
  '22023', null, 'a pick slot needs a kcal budget');
select throws_ok(format($$select public.save_meal_plan(json_build_object('workspace_id', %L, 'name', 'X', 'cycle_weeks', 1, 'items',
  '[{"week":1,"day":1,"slot":"Brunch","position":0,"kind":"quick","name":"A","kcal":1,"protein":0,"carbs":0,"fat":0}]'::jsonb)::jsonb)$$, :'ws_a'),
  '22023', null, 'only the four meals');
select throws_ok(format($$select public.save_meal_plan(json_build_object('workspace_id', %L, 'name', 'X', 'cycle_weeks', 1, 'items',
  json_build_array(json_build_object('week',1,'day',1,'slot','Lunch','position',0,'kind','food','food_version_id',%L,'serving_label','g','quantity',100)))::jsonb)$$,
  :'ws_a', :'bpantry'), '42501', null, 'another workspace''s pantry food is refused');
select throws_ok(format($$select public.save_meal_plan(json_build_object('workspace_id', %L, 'name', 'X', 'cycle_weeks', 1, 'items',
  json_build_array(json_build_object('week',1,'day',1,'slot','Lunch','position',0,'kind','recipe','recipe_version_id',%L,'serving_label','1 serving','quantity',1)))::jsonb)$$,
  :'ws_a', :'rbv'), '42501', null, 'another workspace''s recipe is refused');
select throws_ok(format($$select public.save_meal_plan(json_build_object('workspace_id', %L, 'name', 'X', 'cycle_weeks', 1, 'items',
  json_build_array(json_build_object('week',1,'day',1,'slot','Lunch','position',0,'kind','recipe','recipe_version_id',%L,'serving_label','1 serving','quantity',1)))::jsonb)$$,
  :'ws_a', :'a1rv'), '42501', null, 'a client''s own recipe is refused');
select throws_ok(format($$select public.save_meal_plan(json_build_object('workspace_id', %L, 'name', 'X', 'cycle_weeks', 1, 'items',
  json_build_array(json_build_object('week',1,'day',1,'slot','Lunch','position',0,'kind','coach_meal','coach_meal_id',%L)))::jsonb)$$,
  :'ws_a', :'cmb'), '42501', null, 'another workspace''s coach meal is refused');
select tests.act_as(:'coach_b');
select throws_ok(format($$select public.save_meal_plan(json_build_object('workspace_id', %L, 'name', 'X', 'cycle_weeks', 1, 'items', '[]'::jsonb)::jsonb)$$, :'ws_a'),
  '42501', null, 'coach B cannot save into workspace A');
select throws_ok(format($$select public.save_meal_plan(json_build_object('workspace_id', %L, 'id', %L, 'name', 'Hijack', 'cycle_weeks', 1, 'items', '[]'::jsonb)::jsonb)$$, :'ws_b', :'p1'),
  '42501', null, 'coach B cannot take over plan P1 through their own workspace');
select (public.save_meal_plan(json_build_object('workspace_id', :'ws_b', 'name', 'B plan', 'cycle_weeks', 1, 'items',
  json_build_array(json_build_object('week', 1, 'day', :dow, 'slot', 'Breakfast', 'position', 0, 'kind', 'quick', 'name', 'B toast',
    'kcal', 300, 'protein', 10, 'carbs', 40, 'fat', 8)))::jsonb)) ->> 'version_id' as pbv \gset
select id as pb_item from public.meal_plan_items where version_id = :'pbv' \gset
select is((select count(*)::int from public.meal_plans where id = :'p1') + (select count(*)::int from public.meal_plan_versions where plan_id = :'p1')
  + (select count(*)::int from public.meal_plan_items where version_id = :'p1v'), 0, 'coach B reads nothing of workspace A''s plans');
select tests.act_as(:'a1');
select throws_ok(format($$select public.save_meal_plan(json_build_object('workspace_id', %L, 'name', 'Mine', 'cycle_weeks', 1, 'items', '[]'::jsonb)::jsonb)$$, :'ws_a'),
  '42501', null, 'a client cannot save plans');
select is((select count(*)::int from public.meal_plans) + (select count(*)::int from public.meal_plan_versions)
  + (select count(*)::int from public.meal_plan_items), 0, 'a client reads no plan before one is assigned');
select tests.act_as_anon();
select throws_ok(format($$select public.save_meal_plan(json_build_object('workspace_id', %L, 'name', 'X', 'cycle_weeks', 1, 'items', '[]'::jsonb)::jsonb)$$, :'ws_a'),
  '42501', null, 'anon cannot call it');

-- Versions and items never change.
reset role;
select throws_ok(format('update public.meal_plan_versions set cycle_weeks = 2 where id = %L', :'p1v'), '42501', null, 'a version cannot be changed');
select throws_ok(format('delete from public.meal_plan_items where version_id = %L', :'p1v'), '42501', null, 'items cannot be deleted');
select throws_ok(format('update public.meal_plan_items set kcal = 1 where version_id = %L', :'p1v'), '42501', null, 'items cannot be changed');

-- ---------------------------------------------------------------------------------------------------------------
-- assign_meal_plan
-- ---------------------------------------------------------------------------------------------------------------
insert into public.nutrition_targets (workspace_id, client_id, calories, min_calories) values (:'ws_a', :'a1', 2200, 3000);
insert into public.paused_clients (workspace_id, user_id) values (:'ws_a', :'a3');
select tests.act_as(:'coach_b');
select throws_ok(format('select public.assign_meal_plan(%L, array[%L]::uuid[], current_date, 2)', :'p1', :'a1'), '42501', null,
  'coach B cannot assign plan P1');
select tests.act_as(:'coach_a');
select throws_ok(format('select public.assign_meal_plan(%L, array[%L]::uuid[], current_date, 2)', :'p1', :'b1'), '42501', null,
  'a client of another workspace cannot be given the plan');
select throws_ok(format('select public.assign_meal_plan(%L, array[%L, %L]::uuid[], current_date, 2)', :'p1', :'a2', :'a3'), 'PT429', 'client_paused',
  'a paused client is refused (all or nothing)');
select throws_ok(format('select public.assign_meal_plan(%L, array[%L]::uuid[], current_date, 27)', :'p1', :'a1'), '22023', null, 'at most 26 weeks');
select throws_ok(format('select public.assign_meal_plan(%L, array[%L]::uuid[], current_date - 5, 2)', :'p1', :'a1'), '22023', null,
  'no start in the past');
select throws_ok(format('select public.assign_meal_plan(%L, array[%L, %L]::uuid[], current_date, 2)', :'p1', :'a1', :'a1'), '22023', null,
  'no client twice');
select public.assign_meal_plan(:'p1', array[:'a1', :'a2']::uuid[], current_date, 2) as asg \gset
select is(jsonb_array_length(:'asg'::jsonb -> 'assignments'), 2, 'two clients assigned');
select is((select jsonb_array_length(a -> 'below_minimum') from jsonb_array_elements(:'asg'::jsonb -> 'assignments') a
  where a ->> 'client_id' = :'a1'), 7, 'below the client''s minimum only warns (all 7 days listed), never blocks');
select is((select jsonb_array_length(a -> 'below_minimum') from jsonb_array_elements(:'asg'::jsonb -> 'assignments') a
  where a ->> 'client_id' = :'a2'), 0, 'no minimum, no warning');
select is((:'asg'::jsonb ->> 'shared')::int, 2, 'the plan''s recipe is shared with both clients');
select a ->> 'assignment_id' as asg_a1 from jsonb_array_elements(:'asg'::jsonb -> 'assignments') a where a ->> 'client_id' = :'a1' \gset
select a ->> 'assignment_id' as asg_a2 from jsonb_array_elements(:'asg'::jsonb -> 'assignments') a where a ->> 'client_id' = :'a2' \gset
select is((select array_agg(client_id order by client_id) from public.recipe_shares where recipe_id = :'r1'),
  (select array_agg(x order by x) from unnest(array[:'a1', :'a2']::uuid[]) x), 'shared with the assigned clients only');
select is((select count(*)::int from public.recipe_shares where recipe_id in (:'r2', :'r3')), 0, 'recipes not in the plan stay unshared');
select is((select (ends_on - starts_on)::int from public.client_meal_plans where id = :'asg_a1'), 13, 'two weeks: 14 days');
-- Again from next week: the first ends the day before; the share is not made twice.
select public.assign_meal_plan(:'p1', array[:'a1']::uuid[], current_date + 7, 1) as asg2 \gset
select is((:'asg2'::jsonb ->> 'shared')::int, 0, 'sharing again adds no rows (idempotent per client + recipe)');
select is((select count(*)::int from public.recipe_shares where recipe_id = :'r1' and client_id = :'a1'), 1, 'one share row');
select is((select status || ':' || (ends_on - current_date)::text from public.client_meal_plans where id = :'asg_a1'), 'ended:6',
  'the overlapping assignment ends the day before');
select is((select count(*)::int from public.client_meal_plans where client_id = :'a1' and status = 'active'), 1, 'one active assignment');
-- P2 to A2 after A1's plan ends (no overlap, no pick slot).
select (public.assign_meal_plan(:'p2', array[:'a2']::uuid[], current_date + 14, 1)) -> 'assignments' -> 0 ->> 'assignment_id' as asg_p2 \gset
select is((select status from public.client_meal_plans where id = :'asg_a2'), 'active', 'a later plan does not cut one that ends before');

-- Reads after assigning
select tests.act_as(:'a1');
select is((select count(*)::int from public.client_meal_plans), 2, 'A1 reads their own two assignments');
select is((select array_agg(name) from public.meal_plans), array['Lean week'], 'A1 reads the assigned plan, not the library');
select is((select count(*)::int from public.meal_plan_items where version_id = :'p1v'), 35, 'A1 reads the assigned version''s items');
select is((select count(*)::int from public.meal_plan_items where version_id in (:'p1v1', :'p2v')), 0,
  'A1 reads no unassigned version');
select throws_ok(format('insert into public.client_meal_plans (workspace_id, client_id, plan_id, version_id, starts_on, ends_on) values (%L, %L, %L, %L, current_date, current_date)',
  :'ws_a', :'a1', :'p2', :'p2v'), '42501', null, 'a client cannot write an assignment');
select throws_ok(format('update public.meals set plan_item_id = gen_random_uuid() where client_id = %L', :'a1'), '42501', null,
  'a client cannot set a plan link');
select tests.act_as(:'a2');
select is((select count(*)::int from public.client_meal_plans where client_id = :'a1'), 0, 'A2 cannot read A1''s assignments');
select is((select count(*)::int from public.meal_plan_versions where id = :'pbv') + (select count(*)::int from public.meal_plan_items where version_id = :'pbv'),
  0, 'A2 reads no version or item of workspace B''s plan (cross-workspace)');
select tests.act_as(:'b1');
select is((select count(*)::int from public.client_meal_plans) + (select count(*)::int from public.meal_plans)
  + (select count(*)::int from public.meal_plan_items), 0, 'B1 reads nothing');
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.client_meal_plans where workspace_id = :'ws_a'), 0, 'coach B reads no assignment of A');
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.client_meal_plans where workspace_id = :'ws_a'), 4, 'coach A reads all four');

-- ---------------------------------------------------------------------------------------------------------------
-- set_meal_plan_day (tomorrow's Dinner for A1)
-- ---------------------------------------------------------------------------------------------------------------
select set_config('app.r2item', json_build_array(json_build_object('kind', 'recipe', 'recipe_version_id', :'r2v',
  'serving_label', '1 serving', 'quantity', 1, 'position', 0))::text, true);
select tests.act_as(:'coach_b');
select throws_ok(format('select public.set_meal_plan_day(%L, current_date + 1, %L, %L::jsonb)', :'asg_a1', 'Dinner', current_setting('app.r2item')),
  '42501', null, 'coach B cannot change A1''s day');
select tests.act_as(:'a1');
select throws_ok(format('select public.set_meal_plan_day(%L, current_date + 1, %L, %L::jsonb)', :'asg_a1', 'Dinner', current_setting('app.r2item')),
  '42501', null, 'a client cannot change their own plan');
select tests.act_as(:'coach_a');
select throws_ok(format('select public.set_meal_plan_day(%L, current_date + 20, %L, %L::jsonb)', :'asg_a1', 'Dinner', current_setting('app.r2item')),
  '22023', null, 'only days inside the assignment');
select is(jsonb_array_length(public.set_meal_plan_day(:'asg_a1', current_date + 1, 'Dinner', current_setting('app.r2item')::jsonb)), 1,
  'the coach changes one slot of one day');
select is((select array_agg(client_id) from public.recipe_shares where recipe_id = :'r2'), array[:'a1']::uuid[],
  'a recipe in a day change is shared with that client only');
select (items -> 0 ->> 'id') as ov_item from public.client_meal_plan_days where assignment_id = :'asg_a1' \gset
select is(public.set_meal_plan_day(:'asg_a1', current_date + 1, 'Lunch', '[]'::jsonb), '[]'::jsonb, '[] clears a slot');
select is((select cleared from public.client_meal_plan_days where assignment_id = :'asg_a1' and slot = 'Lunch'), true, 'stored as cleared');
select is(public.set_meal_plan_day(:'asg_a1', current_date + 1, 'Lunch', null), null, 'null puts the plan back');
select is((select count(*)::int from public.client_meal_plan_days where assignment_id = :'asg_a1'), 1, 'only the Dinner change remains');
select tests.act_as(:'a2');
select is((select count(*)::int from public.client_meal_plan_days), 0, 'A2 cannot read A1''s day changes');
select tests.act_as(:'a1');
select is((select count(*)::int from public.client_meal_plan_days), 1, 'A1 reads their own day change');

-- ---------------------------------------------------------------------------------------------------------------
-- log_planned_item (A1, today; never a future day)
-- ---------------------------------------------------------------------------------------------------------------
reset role;
select id as lunch_item from public.meal_plan_items where version_id = :'p1v' and day = :dow and slot = 'Lunch' \gset
select id as dinner_item from public.meal_plan_items where version_id = :'p1v' and day = :dow and slot = 'Dinner' \gset
select id as snack_item from public.meal_plan_items where version_id = :'p1v' and day = :dow and slot = 'Snack' \gset
select id as other_day_lunch from public.meal_plan_items where version_id = :'p1v' and day = (:dow % 7) + 1 and slot = 'Lunch' \gset
select id as snack_item5 from public.meal_plan_items where version_id = :'p1v' and day = extract(isodow from current_date + 5)::int
  and slot = 'Snack' \gset
select id as p2_item from public.meal_plan_items where version_id = :'p2v' limit 1 \gset
-- A1's clock is known (UTC under another name), so "today" is the database's today, not the lenient UTC + 1.
update public.profiles set time_zone = 'Etc/UTC' where id = :'a1';
select tests.act_as(:'a1');
select is(public.log_planned_item(:'m1', :'asg_a1', current_date, :'lunch_item'), :'m1'::uuid, '"Log this" makes the meal');
select is((select plan_item_id::text || ':' || plan_assignment_id::text from public.meals where id = :'m1'), :'lunch_item' || ':' || :'asg_a1',
  'the meal is linked to the plan item');
select is((select recipe_version_id from public.meal_items where meal_id = :'m1'), :'r1v'::uuid, 'with the planned recipe');
select is(public.log_planned_item(:'m1', :'asg_a1', current_date, :'lunch_item'), :'m1'::uuid, 'a repeat returns the same meal');
select is((select count(*)::int from public.meal_items where meal_id = :'m1'), 1, 'and adds nothing (idempotent)');
select is((select meal_type from public.meals where id = :'m1'), 'lunch', 'a food / recipe logged from a Lunch plan row is stored as lunch (whatever the time)');
-- A Lunch plan row eaten at 10:40 (UTC clock): stays Lunch.
select public.log_planned_item(gen_random_uuid(), :'asg_a1', current_date, :'lunch_item', current_date + time '10:40', 'Lunch') as m_early \gset
select is((select meal_type from public.meals where id = :'m_early'), 'lunch', 'a Lunch plan row logged at 10:40 is stored as lunch, not breakfast');
-- The one-off reset: a wrong stored type on a plan-linked meal goes back to its slot; one with no plan link goes null.
reset role;
update public.meals set meal_type = 'snack' where id = :'m1';
select private.meal_type_reset_backfill();
select is((select meal_type from public.meals where id = :'m1'), 'lunch', 'the reset gives a plan-linked meal its slot''s type');
select is((select count(*)::int from public.meals where meal_type is not null and plan_item_id is null), 0, 'and no meal without a plan link keeps a type');
select tests.act_as(:'a1');
select public.log_planned_item(:'m2', :'asg_a1', current_date, :'dinner_item') as m2_ret \gset
select is((select calories || ':' || name from public.meals where id = :'m2_ret'),
  '650:Rice and greens', 'a quick line logs a named meal with its numbers');
select is((select meal_type from public.meals where id = :'m2_ret'), 'dinner', 'a quick line logged from a Dinner plan row is stored as dinner');
select throws_ok(format('select public.log_planned_item(%L, %L, current_date, %L)', :'m3', :'asg_a1', :'other_day_lunch'), '42501', null,
  'an item of another day is refused');
select throws_ok(format('select public.log_planned_item(%L, %L, current_date, %L)', :'m3', :'asg_a1', :'pb_item'), '42501', null,
  'an item of coach B''s plan is refused');
select throws_ok(format('select public.log_planned_item(%L, %L, current_date, %L)', :'m3', :'asg_a1', :'snack_item'), '22023', null,
  'a pick slot is logged only after picking from the recipe book');
select throws_ok(format('select public.log_planned_item(%L, %L, current_date + 1, %L)', :'m3', :'asg_a1', :'ov_item'), '22023', null,
  'a future day (tomorrow too) cannot be logged');
select throws_ok(format('select public.log_planned_item(%L, %L, current_date + 5, %L)', :'m3', :'asg_a1', :'lunch_item'), '22023', null,
  'nor any later day');
select throws_ok(format('select public.log_planned_item(%L, %L, current_date, %L, null, %L)', :'m3', :'asg_a1', :'lunch_item', 'Dinner'),
  '42501', null, 'with a slot, the item must be planned (or chosen) in that slot');
select throws_ok(format('select public.log_planned_item(%L, %L, current_date, %L)', :'m1', :'asg_a1', :'dinner_item'), '42501', null,
  'a meal id already used for another item is refused');
select tests.act_as(:'coach_a');
select is(jsonb_array_length(public.set_meal_plan_day(:'asg_a1', current_date, 'Breakfast', current_setting('app.r2item')::jsonb)), 1,
  'the coach changes today''s Breakfast');
select (items -> 0 ->> 'id') as ov_today from public.client_meal_plan_days where assignment_id = :'asg_a1' and day = current_date \gset
select tests.act_as(:'a1');
select is(public.log_planned_item(:'m3', :'asg_a1', current_date, :'ov_today'), :'m3'::uuid, 'a coach''s day-change item can be logged');
select tests.act_as(:'a2');
select throws_ok(format('select public.log_planned_item(%L, %L, current_date, %L)', :'m4', :'asg_a1', :'lunch_item'), '42501', null,
  'A2 cannot log on A1''s plan');
select tests.act_as(:'b1');
select throws_ok(format('select public.log_planned_item(%L, %L, current_date, %L)', :'m4', :'asg_a1', :'lunch_item'), '42501', null,
  'B1 cannot log on A1''s plan');
select tests.act_as(:'coach_a');
select throws_ok(format('select public.log_planned_item(%L, %L, current_date, %L)', :'m4', :'asg_a1', :'lunch_item'), '42501', null,
  'the coach cannot log for the client');

-- ---------------------------------------------------------------------------------------------------------------
-- swap_planned_item: the client's choice for one slot of one day of the plan (past, today or future; no meal is
-- logged). Any meal of the same plan; one bell line per swapped slot; undo or change any time.
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'a1');
select count(*)::int as a1_meals from public.meals where client_id = :'a1' \gset
select public.swap_planned_item(:'asg_a1', current_date, 'Breakfast', :'dinner_item') as c1 \gset
select ok(:'c1'::uuid is not null, 'a swap stores the client''s choice');
select is((select kind || ':' || slot || ':' || plan_item_id::text || ':' || (item ->> 'name') from public.client_meal_plan_choices
  where id = :'c1'), 'swap:Breakfast:' || :'dinner_item' || ':Rice and greens', 'for that day and slot, with the chosen meal');
select is((select count(*)::int from public.meals where client_id = :'a1'), :a1_meals, 'a swap logs no meal');
select is(public.swap_planned_item(:'asg_a1', current_date, 'Breakfast', :'dinner_item'), :'c1'::uuid, 'a repeat returns the same choice');
select public.swap_planned_item(:'asg_a1', current_date + 3, 'Lunch', :'other_day_lunch') as c3 \gset
select is((select day - current_date from public.client_meal_plan_choices where id = :'c3'), 3,
  'a future day can be swapped (any meal of the plan, from another day too)');
select is(public.swap_planned_item(:'asg_a1', current_date + 3, 'Lunch', :'dinner_item'), :'c3'::uuid, 'changing a swap keeps one choice');
select is((select plan_item_id from public.client_meal_plan_choices where id = :'c3'), :'dinner_item'::uuid, 'now the new meal');
select ok(public.swap_planned_item(:'asg_a1', current_date + 1, 'Dinner', :'lunch_item') is not null,
  'a day with a coach''s change can be swapped too');
select throws_ok(format('select public.log_planned_item(%L, %L, current_date + 3, %L, null, %L)', :'m5', :'asg_a1', :'dinner_item', 'Lunch'),
  '22023', null, 'a swapped future day still cannot be logged');
select is(public.log_planned_item(:'m4', :'asg_a1', current_date, :'dinner_item', null, 'Breakfast'), :'m4'::uuid,
  '"Log this" on a swapped slot logs the chosen meal');
select is((select plan_item_id::text || ':' || name || ':' || to_char(eaten_at at time zone 'UTC', 'HH24:MI') from public.meals where id = :'m4'),
  :'dinner_item' || ':Rice and greens:08:00', 'linked to the chosen item, at the slot''s usual time');
select is((select meal_type from public.meals where id = :'m4'), 'breakfast', 'the slot given when logging decides the stored type');
select is(public.log_planned_item(:'m4', :'asg_a1', current_date, :'dinner_item', null, 'Breakfast'), :'m4'::uuid, 'a repeat returns the same meal');
select public.swap_planned_item(:'asg_a1', current_date, 'Lunch', :'other_day_lunch') as c_lunch \gset
select is(public.swap_planned_item(:'asg_a1', current_date, 'Lunch', :'lunch_item'), null::uuid, 'choosing the planned meal again undoes the swap');
select is((select count(*)::int from public.client_meal_plan_choices where id = :'c_lunch'), 0, 'the choice is gone');
select throws_ok(format('select public.swap_planned_item(%L, current_date, %L, %L)', :'asg_a1', 'Breakfast', :'p2_item'), '42501', null,
  'an item of another plan is refused');
select throws_ok(format('select public.swap_planned_item(%L, current_date, %L, %L)', :'asg_a1', 'Breakfast', :'pb_item'), '42501', null,
  'an item of another workspace''s plan is refused');
select throws_ok(format('select public.swap_planned_item(%L, current_date, %L, %L)', :'asg_a1', 'Breakfast', :'snack_item'), '22023', null,
  'a pick slot cannot be swapped in');
select throws_ok(format('select public.swap_planned_item(%L, current_date + 7, %L, %L)', :'asg_a1', 'Lunch', :'dinner_item'), '22023', null,
  'only days of that plan');
select throws_ok(format('select public.swap_planned_item(%L, current_date, %L, %L)', :'asg_a1', 'Brunch', :'dinner_item'), '22023', null,
  'only the four meals');
select tests.act_as(:'a2');
select throws_ok(format('select public.swap_planned_item(%L, current_date, %L, %L)', :'asg_a1', 'Breakfast', :'dinner_item'), '42501', null,
  'A2 cannot swap on A1''s plan');
select throws_ok(format('select public.clear_meal_plan_choice(%L, current_date, %L)', :'asg_a1', 'Breakfast'), '42501', null,
  'A2 cannot undo A1''s swap');
select throws_ok(format('select public.swap_planned_item(%L, current_date + 14, %L, %L)', :'asg_p2', 'Lunch', :'dinner_item'), '42501', null,
  'A2 cannot swap in an item of a plan they do not have');
select is((select count(*)::int from public.client_meal_plan_choices), 0, 'A2 reads none of A1''s choices');
select tests.act_as(:'b1');
select throws_ok(format('select public.swap_planned_item(%L, current_date, %L, %L)', :'asg_a1', 'Breakfast', :'dinner_item'), '42501', null,
  'B1 cannot swap on A1''s plan');
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.client_meal_plan_choices) + (select count(*)::int from public.coach_notifications
  where kind = 'meal_plan_swapped'), 0, 'coach B sees no choice and no line');
select tests.act_as(:'coach_a');
select throws_ok(format('select public.swap_planned_item(%L, current_date, %L, %L)', :'asg_a1', 'Breakfast', :'dinner_item'), '42501', null,
  'the coach cannot swap for the client');
select is((select count(*)::int from public.client_meal_plan_choices where assignment_id = :'asg_a1'), 3, 'coach A sees A1''s three swaps');
select is((select count(*)::int from public.coach_notifications where kind = 'meal_plan_swapped' and client_id = :'a1'), 3,
  'one bell line per swapped slot (repeats, changes and undos add none)');
select is((select swap_name from public.coach_notifications where plan_choice_id = :'c3'), 'Lunch: Rice and greens',
  'a changed swap updates its line');
select tests.act_as(:'a1');
select lives_ok(format('select public.clear_meal_plan_choice(%L, current_date + 3, %L)', :'asg_a1', 'Lunch'), 'the client undoes a swap');
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.coach_notifications where plan_choice_id = :'c3'), 0, 'its bell line goes with it');
select lives_ok(format('select public.set_meal_plan_day(%L, current_date + 1, %L, null)', :'asg_a1', 'Dinner'), 'the coach resets a slot');
select is((select count(*)::int from public.client_meal_plan_choices where assignment_id = :'asg_a1' and day = current_date + 1), 0,
  'which clears the client''s choice for that slot');
-- Put tomorrow's Dinner change back for the rest of the file.
select (public.set_meal_plan_day(:'asg_a1', current_date + 1, 'Dinner', current_setting('app.r2item')::jsonb)) -> 0 ->> 'id' as ov_item \gset

-- ---------------------------------------------------------------------------------------------------------------
-- Recipe book and picks (A1's Snack: the picks are stored as the slot's choice; "Log this" logs them, today or past)
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'a1');
select is((select array_agg(name || ':' || shared::text || ':' || (photo_thumb_path is null)::text order by name)
  from public.meal_plan_recipe_book(:'asg_a1')),
  array['Chicken bowl:true:true', 'Dal:true:true', 'Paneer wrap:false:true'],
  'the book: every live coach recipe of the workspace (shared or not), no other workspace''s, no client''s own');
reset role;
update public.recipes set prep_minutes = 10, cook_minutes = null, description = 'Slow lentils' where name = 'Dal';
select tests.act_as(:'a1');
select is((select array_agg(name || ':' || coalesce(prep_minutes::text, '-') || ':' || coalesce(cook_minutes::text, '-') order by name)
  from public.meal_plan_recipe_book(:'asg_a1')),
  array['Chicken bowl:-:-', 'Dal:10:-', 'Paneer wrap:-:-'], 'the book carries prep and cook minutes for the time filters');
select is((select array_agg(name || ':' || coalesce(description, '-') order by name) from public.meal_plan_recipe_book(:'asg_a1')),
  array['Chicken bowl:-', 'Dal:Slow lentils', 'Paneer wrap:-'], 'the book carries the recipe description (null when none)');
select is((select pg_typeof(description)::text from public.meal_plan_recipe_book(:'asg_a1') limit 1), 'text', 'description is a text column');
select is((select count(*)::int from public.recipes where id = :'r3'), 0, 'an unshared book recipe stays hidden from the table');
select tests.act_as(:'a2');
select throws_ok(format('select * from public.meal_plan_recipe_book(%L)', :'asg_a1'), '42501', null, 'A2 cannot open A1''s book');
select throws_ok(format('select * from public.meal_plan_recipe_book(%L)', :'asg_p2'), '42501', null, 'no book without a pick slot');
select tests.act_as(:'b1');
select throws_ok(format('select * from public.meal_plan_recipe_book(%L)', :'asg_a1'), '42501', null, 'B1 cannot open it');
select tests.act_as(:'a1');
select set_config('app.picks', json_build_array(json_build_object('recipe_id', :'r3', 'servings', 1.5))::text, true);
select count(*)::int as a1_meals from public.meals where client_id = :'a1' \gset
select public.pick_from_recipe_book(:'asg_a1', current_date, :'snack_item', current_setting('app.picks')::jsonb) as c_pick \gset
select is((select kind || ':' || slot || ':' || (picks -> 0 ->> 'servings') from public.client_meal_plan_choices where id = :'c_pick'),
  'pick:Snack:1.50', 'a client''s picks are stored for the slot');
select is((select count(*)::int from public.meals where client_id = :'a1'), :a1_meals, 'picking logs no meal');
select is((select array_agg(client_id) from public.recipe_shares where recipe_id = :'r3'), array[:'a1']::uuid[],
  'picking a coach recipe shares it with that client only');
select is(public.pick_from_recipe_book(:'asg_a1', current_date, :'snack_item', current_setting('app.picks')::jsonb), :'c_pick'::uuid,
  'a repeat returns the same choice');
select is((select count(*)::int from public.recipe_shares where recipe_id = :'r3'), 1, 'still one share (idempotent)');
select is((select count(*)::int from public.recipes where id = :'r3'), 1, 'the picked recipe is now readable');
select ok(public.pick_from_recipe_book(:'asg_a1', current_date + 5, :'snack_item5', current_setting('app.picks')::jsonb) is not null,
  'a future day can be picked');
select throws_ok(format('select public.log_planned_item(%L, %L, current_date + 5, %L)', :'m6', :'asg_a1', :'snack_item5'), '22023', null,
  'a picked future day cannot be logged');
select is(public.log_planned_item(:'m5', :'asg_a1', current_date, :'snack_item'), :'m5'::uuid, '"Log this" logs today''s picks');
select is((select meal_type from public.meals where id = :'m5'), 'snack', 'picks logged from a Snack plan row are stored as snack');
select is((select quantity::text || ':' || recipe_version_id::text from public.meal_items where meal_id = :'m5'), '1.50:' || :'r3v',
  '1.5 servings of the current version');
select is((select plan_item_id from public.meals where id = :'m5'), :'snack_item'::uuid, 'linked to the pick slot (as planned)');
select is(public.log_planned_item(:'m5', :'asg_a1', current_date, :'snack_item'), :'m5'::uuid, 'a repeat returns the same meal');
select is((select count(*)::int from public.meal_items where meal_id = :'m5'), 1, 'and adds nothing');
select throws_ok(format('select public.pick_from_recipe_book(%L, current_date, %L, %L::jsonb)', :'asg_a1', :'snack_item',
  json_build_array(json_build_object('recipe_id', :'rb', 'servings', 1))), '42501', null, 'another workspace''s recipe is not in the book');
select throws_ok(format('select public.pick_from_recipe_book(%L, current_date, %L, %L::jsonb)', :'asg_a1', :'snack_item',
  json_build_array(json_build_object('recipe_id', :'a1r', 'servings', 1))), '42501', null, 'a client''s own recipe is not in the book');
select throws_ok(format('select public.pick_from_recipe_book(%L, current_date, %L, %L::jsonb)', :'asg_a1', :'lunch_item',
  current_setting('app.picks')), '42501', null, 'only a pick slot takes picks');
select throws_ok(format('select public.pick_from_recipe_book(%L, current_date + 5, %L, %L::jsonb)', :'asg_a1', :'snack_item',
  current_setting('app.picks')), '42501', null, 'only the pick slot planned that day');
select throws_ok(format('select public.pick_from_recipe_book(%L, current_date, %L, %L::jsonb)', :'asg_a1', :'snack_item', '[]'),
  '22023', null, 'at least one pick');
select throws_ok(format('select public.pick_from_recipe_book(%L, current_date, %L, %L::jsonb)', :'asg_a1', :'snack_item',
  (select jsonb_agg(jsonb_build_object('recipe_id', :'r3', 'servings', 1)) from generate_series(1, 6))), '22023', null, 'at most five picks');
select throws_ok(format('select public.pick_from_recipe_book(%L, current_date, %L, %L::jsonb)', :'asg_a1', :'snack_item',
  json_build_array(json_build_object('recipe_id', :'r3', 'servings', 21))), '22023', null, 'servings 0.25 to 20');
select tests.act_as(:'a2');
select throws_ok(format('select public.pick_from_recipe_book(%L, current_date, %L, %L::jsonb)', :'asg_a1', :'snack_item',
  current_setting('app.picks')), '42501', null, 'A2 cannot pick on A1''s plan');
select tests.act_as(:'b1');
select throws_ok(format('select public.pick_from_recipe_book(%L, current_date, %L, %L::jsonb)', :'asg_a1', :'snack_item',
  current_setting('app.picks')), '42501', null, 'B1 cannot pick on A1''s plan');
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.coach_notifications where kind = 'meal_plan_swapped' and client_id = :'a1'), 1,
  'picks add no bell line');

-- ---------------------------------------------------------------------------------------------------------------
-- end_meal_plan
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'coach_b');
select throws_ok(format('select public.end_meal_plan(%L, current_date)', :'asg_a2'), '42501', null, 'coach B cannot end it');
select tests.act_as(:'a2');
select throws_ok(format('select public.end_meal_plan(%L, current_date)', :'asg_a2'), '42501', null, 'the client cannot end it');
select tests.act_as(:'coach_a');
select throws_ok(format('select public.end_meal_plan(%L, current_date - 3)', :'asg_a2'), '22023', null, 'past days stay as planned');
select lives_ok(format('select public.end_meal_plan(%L, current_date)', :'asg_a2'), 'the coach ends a plan');
select is((select status || ':' || (ends_on = current_date)::text from public.client_meal_plans where id = :'asg_a2'), 'ended:true',
  'it stops after the last day');
select tests.act_as(:'a2');
select throws_ok(format('select public.log_planned_item(gen_random_uuid(), %L, current_date + 1, %L)', :'asg_a2', :'lunch_item'), '22023', null,
  'nothing to log after the end');

-- A former client loses read; the coach keeps it.
reset role;
delete from public.workspace_members where workspace_id = :'ws_a' and user_id = :'a2';
select tests.act_as(:'a2');
select is((select count(*)::int from public.client_meal_plans) + (select count(*)::int from public.meal_plan_items), 0,
  'a former client reads nothing');
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.client_meal_plans where client_id = :'a2'), 2, 'the coach keeps the history');

-- ---------------------------------------------------------------------------------------------------------------
-- planned_vs_eaten: parity with plannedVsEaten / fitCheck / mealTypeForTime (same fixture and expected values as
-- packages/shared/test/food/meal-plan-parity.test.ts). A5, no time zone (UTC), plan from Monday 2026-12-14, 2-week cycle.
-- ---------------------------------------------------------------------------------------------------------------
reset role;
select '00000000-0000-4000-8000-0000000000a1' as pp, '00000000-0000-4000-8000-0000000000a2' as ppv,
  '00000000-0000-4000-8000-0000000000a3' as pa,
  '00000000-0000-4000-8000-000000000001' as i1, '00000000-0000-4000-8000-000000000002' as i2,
  '00000000-0000-4000-8000-000000000003' as i3, '00000000-0000-4000-8000-000000000004' as i4,
  '00000000-0000-4000-8000-000000000005' as i5, '00000000-0000-4000-8000-000000000006' as i6,
  '00000000-0000-4000-8000-000000000007' as i7, '00000000-0000-4000-8000-0000000000f1' as o1 \gset
insert into public.meal_plans (id, workspace_id, name, cycle_weeks) values (:'pp', :'ws_a', 'Parity', 2);
insert into public.meal_plan_versions (id, plan_id, workspace_id, cycle_weeks) values (:'ppv', :'pp', :'ws_a', 2);
insert into public.meal_plan_items (id, version_id, workspace_id, week, day, slot, position, alt_group, kind, name, kcal, protein_g, carbs_g, fat_g) values
  (:'i1', :'ppv', :'ws_a', 1, 1, 'Breakfast', 0, 0, 'quick', 'Oats', 300, 20, 40, 8),
  (:'i2', :'ppv', :'ws_a', 1, 1, 'Breakfast', 1, 0, 'quick', 'Eggs', 400, 10, 5, 30),
  (:'i3', :'ppv', :'ws_a', 1, 1, 'Lunch', 0, null, 'quick', 'Bowl', 600, 40, 60, 15),
  (:'i4', :'ppv', :'ws_a', 1, 1, 'Lunch', 1, null, 'quick', 'Fruit', 150, 5.5, 30, 1),
  (:'i5', :'ppv', :'ws_a', 1, 1, 'Dinner', 0, null, 'quick', 'Fish', 700, 45, 50, 25),
  (:'i6', :'ppv', :'ws_a', 1, 2, 'Lunch', 0, null, 'quick', 'Wrap', 500, 30, 50, 15),
  (:'i7', :'ppv', :'ws_a', 2, 1, 'Breakfast', 0, null, 'quick', 'Toast', 250, 12, 35, 6);
insert into public.client_meal_plans (id, workspace_id, client_id, plan_id, version_id, starts_on, ends_on)
values (:'pa', :'ws_a', :'a5', :'pp', :'ppv', '2026-12-14', '2026-12-27');
insert into public.client_meal_plan_days (assignment_id, workspace_id, day, slot, cleared, items) values
  (:'pa', :'ws_a', '2026-12-15', 'Dinner', false, jsonb_build_array(jsonb_build_object('id', :'o1', 'kind', 'quick', 'position', 0,
    'name', 'Curry', 'kcal', 450, 'protein', 25, 'carbs', 40, 'fat', 18))),
  (:'pa', :'ws_a', '2026-12-15', 'Lunch', true, '[]');
insert into public.meals (workspace_id, client_id, eaten_at, eaten_on, calories, protein_g, plan_item_id, plan_assignment_id) values
  (:'ws_a', :'a5', '2026-12-14 08:00Z', '2026-12-14', 300, 20, :'i1', :'pa'),
  (:'ws_a', :'a5', '2026-12-14 12:30Z', '2026-12-14', 500, 30, :'i6', :'pa'),
  (:'ws_a', :'a5', '2026-12-14 19:00Z', '2026-12-14', 800, 30, null, null),
  (:'ws_a', :'a5', '2026-12-14 16:00Z', '2026-12-14', 200, 5, null, null),
  (:'ws_a', :'a5', '2026-12-15 19:30Z', '2026-12-15', 450, 25, :'o1', :'pa');
select is((select string_agg(format('%s %s %s %s/%s %s/%s', day, slot, state, planned_kcal, planned_protein, eaten_kcal, eaten_protein), ' | ' order by day, case slot when 'Breakfast' then 1 when 'Lunch' then 2 when 'Dinner' then 3 else 4 end)
  from private.planned_vs_eaten(:'ws_a', :'a5', '2026-12-14', '2026-12-21') where day in ('2026-12-14', '2026-12-15', '2026-12-21')),
  '2026-12-14 Breakfast as_planned 300/20.0 300/20.0 | 2026-12-14 Lunch swapped 750/45.5 500/30.0 | '
  || '2026-12-14 Dinner other 700/45.0 800/30.0 | 2026-12-14 Snack free / 200/5.0 | '
  || '2026-12-15 Breakfast free / / | 2026-12-15 Lunch free / / | 2026-12-15 Dinner as_planned 450/25.0 450/25.0 | '
  || '2026-12-15 Snack free / / | '
  || '2026-12-21 Breakfast not_logged 250/12.0 / | 2026-12-21 Lunch free / / | 2026-12-21 Dinner free / / | 2026-12-21 Snack free / /',
  'planned vs eaten matches the shared plannedVsEaten fixture');
select is((select count(*)::int || ':' || count(*) filter (where state = 'free')::int from private.planned_vs_eaten(:'ws_a', :'a5', '2026-12-14', '2026-12-21')
  where day between '2026-12-16' and '2026-12-20'), '20:20', 'days with nothing planned are free days');
select is((select count(*)::int from private.planned_vs_eaten(:'ws_a', :'a5', '2026-12-01', '2026-12-13')), 0, 'no rows outside an assignment');
select throws_ok(format('select * from private.planned_vs_eaten(%L, %L, %L, %L)', :'ws_a', :'a5', '2026-01-01', '2026-12-31'), '22023', null,
  'at most 92 days');
select is((select string_agg(private.meal_plan_fit(p, t)::text, ' ' order by n) from (values (1, 2200::numeric, 2000::numeric),
  (2, 2201, 2000), (3, 1799, 2000), (4, 1500, 2000), (5, null, 2000), (6, 500, null), (7, 500, 0), (8, 1800, 2000)) v(n, p, t)),
  '{"kind": "fits"} {"pct": 11, "kind": "over"} {"pct": 11, "kind": "under"} {"pct": 25, "kind": "under"} {"kind": "free"} {"kind": "fits"} {"kind": "fits"} {"kind": "fits"}',
  'meal_plan_fit matches fitCheck');
select is((select string_agg(private.meal_plan_slot_of(t::timestamptz, null), ' ' order by t) from unnest(array['2026-12-14 03:59Z',
  '2026-12-14 04:00Z', '2026-12-14 11:00Z', '2026-12-14 15:00Z', '2026-12-14 17:00Z', '2026-12-14 22:00Z']) t),
  'Snack Breakfast Lunch Snack Dinner Snack', 'meal_plan_slot_of matches mealTypeForTime');
select is((select string_agg(private.meal_plan_cycle_week('2026-12-16', d::date, 2)::text, ' ' order by n)
  from unnest(array['2026-12-14', '2026-12-20', '2026-12-21', '2026-12-28', '2026-12-13']) with ordinality u(d, n)), '1 1 2 1 2',
  'meal_plan_cycle_week matches cycleWeekOf (Monday-first weeks)');
select is((select string_agg(coalesce(private.meal_plan_banned_word(t), '-'), ' ' order by n) from unnest(array['Detox week',
  'Breakfast', 'Steadfast', 'No skipping']) with ordinality u(t, n)), 'detox - - skipping', 'meal_plan_banned_word matches findBannedWord');

-- A start date is not before today on the client's own clock
reset role;
select public.client_today(:'a1', :'ws_a') as ct \gset
select tests.act_as(:'coach_a');
select throws_ok(format('select public.assign_meal_plan(%L, array[%L]::uuid[], %L::date - 1, 1)', :'p1', :'a1', :'ct'), '22023', null,
  'yesterday (client clock) is refused');
select lives_ok(format('select public.assign_meal_plan(%L, array[%L]::uuid[], %L::date, 1)', :'p1', :'a1', :'ct'),
  'today (client clock) is fine');

-- assign_meal_plan cuts only a running plan that really overlaps the new one
reset role;
select tests.act_as(:'coach_a');
select ends_on as ended_before from public.client_meal_plans where id = :'asg_a1' \gset
select (:'asg2'::jsonb -> 'assignments' -> 0 ->> 'assignment_id') as asg2_id \gset
select public.assign_meal_plan(:'p1', array[:'a1']::uuid[], current_date, 1) as asg3 \gset
select is((select ends_on - current_date from public.client_meal_plans where id = :'asg_a1'), -1, 'an ended assignment whose last day is ahead is cut like any overlapping plan (never ran)');
select is((select status || ':' || (ends_on - current_date)::text from public.client_meal_plans where id = :'asg2_id'), 'active:13',
  'a plan that only starts after the new plan''s last day is left alone');
select public.assign_meal_plan(:'p1', array[:'a1']::uuid[], current_date + 10, 1) as asg4 \gset
select is((select status || ':' || (ends_on - current_date)::text from public.client_meal_plans where id = :'asg2_id'), 'ended:9',
  'a running plan that overlaps the new one still ends the day before it');

-- An ended plan whose last day is still ahead is cut by a new one too (no two plans on the same days)
select (:'asg3'::jsonb -> 'assignments' -> 0 ->> 'assignment_id') as asg3_id \gset
select lives_ok(format('select public.end_meal_plan(%L, %L::date + 4)', :'asg3_id', :'ct'), 'the coach ends a plan early (last day still ahead)');
select public.assign_meal_plan(:'p1', array[:'a1']::uuid[], :'ct'::date + 2, 1) as asg5 \gset
select is((select status || ':' || (ends_on - :'ct'::date)::text from public.client_meal_plans where id = :'asg3_id'), 'ended:1',
  'the ended plan is cut the day before the new one');
select is((select count(*)::int from public.client_meal_plans where client_id = :'a1' and status = 'active' and starts_on <= :'ct'::date + 2 and ends_on >= :'ct'::date + 2),
  1, 'one plan covers that day');

select * from finish();
rollback;
