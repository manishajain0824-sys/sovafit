begin;
select plan(46);

-- 20261224060000_meal_nutrients_kept.sql: a meal made of foods keeps an unknown fiber unknown and copies added sugars;
-- a logged recipe keeps all five label numbers, unknown when one ingredient does not know it.
select tests.create_user('mn-coach@t.local', 'Coach') as coach \gset
select tests.create_user('mn-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('mn-a2@t.local', 'Client A2') as a2 \gset
select tests.create_user('mn-b1@t.local', 'Client B1') as b1 \gset
select tests.create_user('mn-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_workspace('MN', :'coach') as ws \gset
select tests.create_workspace('MN B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws', :'a1');
select tests.add_client(:'ws', :'a2');
select tests.add_client(:'ws_b', :'b1');
select gen_random_uuid() as m1, gen_random_uuid() as m2, gen_random_uuid() as m3, gen_random_uuid() as m4, gen_random_uuid() as m5,
  gen_random_uuid() as m6, gen_random_uuid() as m7, gen_random_uuid() as m8 \gset

-- The new helper is private; the changed functions keep their security.
select ok(not has_function_privilege('authenticated', 'private.added_sugar_100g(jsonb, numeric)', 'execute')
  and not has_function_privilege('anon', 'private.added_sugar_100g(jsonb, numeric)', 'execute')
  and not has_function_privilege('service_role', 'private.added_sugar_100g(jsonb, numeric)', 'execute')
  and not has_function_privilege('authenticated', 'private.food_unknown_nutrients(public.food_versions)', 'execute')
  and not has_function_privilege('anon', 'private.recipe_unknown_nutrients(public.recipe_versions)', 'execute')
  and not has_function_privilege('authenticated', 'private.recipe_unknown_nutrients(public.recipe_versions)', 'execute')
  and not has_function_privilege('service_role', 'private.recipe_unknown_nutrients(public.recipe_versions)', 'execute'), 'nobody calls the helpers');
select ok(not has_function_privilege('authenticated', 'private.food_item_values(uuid, text, numeric)', 'execute')
  and not has_function_privilege('authenticated', 'private.recipe_item_values(uuid, text, numeric)', 'execute')
  and not has_function_privilege('authenticated', 'public.meal_items_sum()', 'execute')
  and not has_function_privilege('authenticated', 'public.meal_items_micros()', 'execute')
  and not has_function_privilege('anon', 'public.save_recipe(jsonb, jsonb)', 'execute')
  and has_function_privilege('authenticated', 'public.save_recipe(jsonb, jsonb)', 'execute'), 'the changed functions keep their grants');
select ok((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) from pg_proc p where p.oid in
  ('public.save_recipe(jsonb, jsonb)'::regprocedure, 'public.meal_items_sum()'::regprocedure, 'public.meal_items_micros()'::regprocedure)),
  'they stay security definer with an empty search_path');
select ok(not has_table_privilege('authenticated', 'public.meal_items', 'insert,update')
  and not has_column_privilege('authenticated', 'public.meal_items', 'added_sugar_g', 'update')
  and not has_column_privilege('authenticated', 'public.recipe_versions', 'unknown_nutrients', 'update'), 'clients cannot write the new columns');
select is(private.added_sugar_100g('{"addedSugar":4}', 10), 4::numeric, 'known');
select is(private.added_sugar_100g('{"addedSugar":0}', 10), 0::numeric, 'a known 0 stays 0');
select is(private.added_sugar_100g('{}', 10), null, 'missing is unknown');
select is(private.added_sugar_100g('{"addedSugar":12}', 10), null, 'more than the sugars is unknown');
select is(private.added_sugar_100g('{"addedSugar":500}', null), null, 'over 100 g is unknown');

-- Foods: everything known / nothing known / known zeros / added sugars but no sugars / a little sugar.
reset role;
select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
set local role service_role;
select public.cache_external_food('{"kind":"usda","source_id":"990001","name":"MN bar","kcal":400,"protein":10,"carbs":60,"fat":10,"fiber":5,"sugar":20,"micros":{"addedSugar":12},"servings":[{"label":"1 bar","grams":50}]}'::jsonb) as bar \gset
select public.cache_external_food('{"kind":"usda","source_id":"990002","name":"MN blank","kcal":100,"protein":1,"carbs":20,"fat":1}'::jsonb) as blank \gset
select public.cache_external_food('{"kind":"usda","source_id":"990003","name":"MN zero","kcal":100,"protein":20,"carbs":0,"fat":1,"fiber":0,"sugar":0,"micros":{"addedSugar":0}}'::jsonb) as zero \gset
select public.cache_external_food('{"kind":"usda","source_id":"990004","name":"MN only added","kcal":100,"protein":1,"carbs":20,"fat":1,"micros":{"addedSugar":8}}'::jsonb) as only_added \gset
select public.cache_external_food('{"kind":"usda","source_id":"990005","name":"MN little","kcal":100,"protein":1,"carbs":20,"fat":1,"fiber":1,"sugar":1,"micros":{"addedSugar":0}}'::jsonb) as little \gset
reset role;

-- Log
select tests.act_as(:'a1');
select public.add_food_to_new_meal(:'m1', :'ws', now(), current_date, format('[{"food_version_id":"%s","serving_label":"1 bar","quantity":2}]', :'bar')::jsonb);
select is((select row(fiber_g, sugar_g, added_sugar_g)::text from public.meal_items where meal_id = :'m1'), '(5.0,20.0,12.0)', 'log: known numbers reach the item');
select is((select row(fiber_g, sugar_g, added_sugar_g)::text from public.meals where id = :'m1'), '(5.0,20.0,12.0)', 'log: and the meal');
select public.add_food_to_new_meal(:'m2', :'ws', now(), current_date, format('[{"food_version_id":"%s","serving_label":"100 g","quantity":1}]', :'blank')::jsonb);
select is((select row(fiber_g, added_sugar_g, kcal)::text from public.meal_items where meal_id = :'m2'), '(,,100)', 'log: unknown stays unknown on the item');
select is((select row(fiber_g, added_sugar_g, calories)::text from public.meals where id = :'m2'), '(,,100)', 'log: and on the meal, calories as before');
select public.add_food_to_new_meal(:'m3', :'ws', now(), current_date, format('[{"food_version_id":"%s","serving_label":"100 g","quantity":1}]', :'zero')::jsonb);
select is((select row(fiber_g, added_sugar_g)::text from public.meals where id = :'m3'), '(0.0,0.0)', 'log: a known 0 stays 0');

-- Several foods: the known ones are added up; the items show which one is unknown.
select public.add_meal_items(:'m1', format('[{"food_version_id":"%s","serving_label":"100 g","quantity":1}]', :'blank')::jsonb);
select is((select row(fiber_g, added_sugar_g, calories)::text from public.meals where id = :'m1'), '(5.0,12.0,500)', 'the meal adds up what is known');
select is((select count(*)::int from public.meal_items where meal_id = :'m1' and fiber_g is null and added_sugar_g is null), 1, 'the unknown food is visible on its item');

-- Added sugars without known sugars, next to a food with a little sugar: logging must not break.
select public.add_food_to_new_meal(:'m4', :'ws', now(), current_date, format('[{"food_version_id":"%s","serving_label":"100 g","quantity":1}]', :'only_added')::jsonb);
select is((select row(sugar_g, added_sugar_g)::text from public.meals where id = :'m4'), '(,8.0)', 'added sugars show without known sugars');
select lives_ok(format($$select public.add_meal_items(%L, '[{"food_version_id":"%s","serving_label":"100 g","quantity":1}]'::jsonb)$$, :'m4', :'little'),
  'a food with less sugar can still be added');
select is((select row(sugar_g, added_sugar_g)::text from public.meals where id = :'m4'), '(1.0,)', 'then the added total is unknown, never more than the sugars');

-- Edit
select id as i1 from public.meal_items where meal_id = :'m1' and food_version_id = :'bar' \gset
select id as i2 from public.meal_items where meal_id = :'m2' \gset
select public.update_meal_item(:'i1', 1);
select is((select row(fiber_g, added_sugar_g)::text from public.meal_items where id = :'i1'), '(2.5,6.0)', 'edit: numbers follow the amount');
select is((select added_sugar_g from public.meals where id = :'m1'), 6.0, 'edit: and the meal');
select public.update_meal_item(:'i2', 3);
select is((select row(fiber_g, added_sugar_g, kcal)::text from public.meal_items where id = :'i2'), '(,,300)', 'edit: unknown stays unknown');
update public.meals set added_sugar_g = 1, fiber_g = 1 where id = :'m1';
select is((select row(fiber_g, added_sugar_g)::text from public.meals where id = :'m1'), '(2.5,6.0)', 'a client cannot overwrite the totals of a meal made of foods');

-- Recipe: each of the five numbers known (100 g full + 100 g zeros), unknown (blank only) and mixed (full + blank).
reset role;
select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
set local role service_role;
select public.cache_external_food('{"kind":"usda","source_id":"990006","name":"MN full","kcal":400,"protein":10,"carbs":60,"fat":10,"fiber":5,"sugar":20,"sat_fat":4,"sodium":300,"micros":{"addedSugar":12}}'::jsonb) as full_food \gset
select public.cache_external_food('{"kind":"usda","source_id":"990007","name":"MN nil","kcal":100,"protein":20,"carbs":0,"fat":1,"fiber":0,"sugar":0,"sat_fat":0,"sodium":0,"micros":{"addedSugar":0}}'::jsonb) as nil \gset
select public.cache_external_food('{"kind":"usda","source_id":"990008","name":"MN syrup","kcal":300,"protein":0,"carbs":80,"fat":0,"fiber":0,"sugar":33.33,"sat_fat":0,"sodium":0,"micros":{"addedSugar":33.33}}'::jsonb) as syrup \gset
reset role;
select tests.act_as(:'a1');
create function pg_temp.rec(p_ws uuid, p_name text, variadic p_foods uuid[]) returns uuid language sql as $$
  select (public.save_recipe(json_build_object('workspace_id', p_ws, 'name', p_name, 'yield_servings', 1)::jsonb,
    (select jsonb_agg(jsonb_build_object('food_version_id', f, 'serving_label', 'g', 'quantity', 100) order by o) from unnest(p_foods) with ordinality x(f, o))) ->> 'version_id')::uuid;
$$;
create function pg_temp.log(p_ws uuid, p_meal uuid, p_rv uuid) returns text language sql as $$
  select public.add_food_to_new_meal(p_meal, p_ws, now(), current_date, jsonb_build_array(jsonb_build_object('recipe_version_id', p_rv, 'serving_label', '1 serving', 'quantity', 1)));
  select row(fiber_g, sugar_g, added_sugar_g, sat_fat_g, sodium_mg)::text from public.meal_items where meal_id = p_meal order by position desc limit 1;
$$;
select pg_temp.rec(:'ws', 'MN known', :'full_food', :'nil') as rk \gset
select pg_temp.rec(:'ws', 'MN unknown', :'blank') as ru \gset
select pg_temp.rec(:'ws', 'MN mixed', :'full_food', :'blank') as rm \gset
select pg_temp.rec(:'ws', 'MN part', :'bar', :'nil') as rp \gset
select pg_temp.rec(:'ws', 'MN syrup', :'syrup') as rs \gset
select is((select unknown_nutrients from public.recipe_versions where id = :'rk'), '{}'::text[], 'recipe: nothing unknown');
select is((select unknown_nutrients from public.recipe_versions where id = :'rm'), '{addedSugar,fiber,satFat,sodium,sugar}'::text[], 'recipe: one blank food is enough');
select is((select unknown_nutrients from public.recipe_versions where id = :'rp'), '{satFat,sodium}'::text[], 'recipe: each number on its own');
select is((select fiber_g from public.recipe_versions where id = :'rm'), 5::numeric, 'recipe: its own numbers are as before (installed apps read them)');
select is(pg_temp.log(:'ws', :'m5', :'rk'), '(5.0,20.0,12.0,4.0,300)', 'recipe: all known, all five reach the item');
select is((select row(fiber_g, sugar_g, added_sugar_g, sat_fat_g, sodium_mg)::text from public.meals where id = :'m5'), '(5.0,20.0,12.0,4.0,300)', 'recipe: and the meal');
select is(pg_temp.log(:'ws', gen_random_uuid(), :'ru'), '(,,,,)', 'recipe: all unknown, all five unknown');
select is(pg_temp.log(:'ws', :'m6', :'rm'), '(,,,,)', 'recipe: mixed is unknown, never a part sum');
select is(pg_temp.log(:'ws', gen_random_uuid(), :'rp'), '(5.0,20.0,12.0,,)', 'recipe: only the numbers a food lacks are unknown');
select is(pg_temp.rec(:'ws', 'MN nil', :'nil') is not null and pg_temp.log(:'ws', gen_random_uuid(), pg_temp.rec(:'ws', 'MN nil 2', :'nil')) = '(0.0,0.0,0.0,0.0,0)', true, 'recipe: a real 0 stays 0');
select id as i5 from public.meal_items where meal_id = :'m5' \gset
select public.update_meal_item(:'i5', 2);
select is((select row(fiber_g, sugar_g, added_sugar_g, sat_fat_g, sodium_mg)::text from public.meals where id = :'m5'), '(10.0,40.0,24.0,8.0,600)', 'recipe: an edit follows the amount');
select id as i6 from public.meal_items where meal_id = :'m6' \gset
select public.update_meal_item(:'i6', 2);
select is((select row(fiber_g, sugar_g, added_sugar_g, sat_fat_g, sodium_mg)::text from public.meals where id = :'m6'), '(,,,,)', 'recipe: an edit keeps unknown');
select gen_random_uuid() as ms \gset
select public.add_food_to_new_meal(:'ms', :'ws', now(), current_date, format('[{"recipe_version_id":"%s","serving_label":"g","quantity":1000}]', :'rs')::jsonb);
select ok((select added_sugar_g = sugar_g and sugar_g > 0 from public.meals where id = :'ms'), 'recipe: rounding never makes the added sugars more than the sugars');

-- Versions from before the note: the current one is read from its ingredients, an earlier one cannot be told.
reset role;
alter table public.recipe_versions disable trigger recipe_versions_immutable;
update public.recipe_versions set unknown_nutrients = null where id in (:'rk', :'rm');
alter table public.recipe_versions enable trigger recipe_versions_immutable;
select tests.act_as(:'a1');
select is(pg_temp.log(:'ws', gen_random_uuid(), :'rk'), '(5.0,20.0,12.0,4.0,300)', 'older recipe, all known');
select is(pg_temp.log(:'ws', gen_random_uuid(), :'rm'), '(,,,,)', 'older recipe, mixed');
select recipe_id as rkid from public.recipe_versions where id = :'rk' \gset
select public.save_recipe(json_build_object('workspace_id', :'ws', 'id', :'rkid', 'name', 'MN known', 'yield_servings', 2)::jsonb,
  format('[{"food_version_id":"%s","serving_label":"g","quantity":100}]', :'full_food')::jsonb) is not null as resaved \gset
select is(pg_temp.log(:'ws', gen_random_uuid(), :'rk'), '(,,,,)', 'a replaced version without a note is not guessed');

-- Plan and swap
select tests.act_as(:'coach');
select public.save_meal_plan(json_build_object('workspace_id', :'ws', 'name', 'MN plan', 'cycle_weeks', 1, 'items',
  (select jsonb_agg(jsonb_build_object('week', 1, 'day', d, 'slot', s.slot, 'position', 0, 'kind', 'food', 'food_version_id', s.v,
    'serving_label', '100 g', 'quantity', 1)) from generate_series(1, 7) d,
    (values ('Lunch', :'blank'), ('Dinner', :'bar')) s(slot, v)))::jsonb) ->> 'plan_id' as p \gset
select current_version_id as pv from public.meal_plans where id = :'p' \gset
select ok((select bool_and(fiber_g is null) from public.meal_plan_items where version_id = :'pv' and slot = 'Lunch'), 'plan: unknown fiber stays unknown');
select is((select max(fiber_g) from public.meal_plan_items where version_id = :'pv' and slot = 'Dinner'), 5::numeric, 'plan: known fiber is kept');
select public.assign_meal_plan(:'p', array[:'a1']::uuid[], current_date, 1) -> 'assignments' -> 0 ->> 'assignment_id' as asg \gset
reset role;
update public.profiles set time_zone = 'Etc/UTC' where id = :'a1';
select tests.act_as(:'a1');
select id as pl from public.meal_plan_items where version_id = :'pv' and slot = 'Lunch' and day = 1 \gset
select id as pd from public.meal_plan_items where version_id = :'pv' and slot = 'Dinner' and day = 1 \gset
select id as today_lunch from public.meal_plan_items where version_id = :'pv' and slot = 'Lunch' and day = extract(isodow from current_date) \gset
select public.log_planned_item(:'m7', :'asg', current_date, :'today_lunch', now(), 'Lunch');
select is((select row(fiber_g, added_sugar_g, calories)::text from public.meals where id = :'m7'), '(,,100)', 'plan: a logged planned food keeps unknown');
select public.swap_planned_item(:'asg', current_date, 'Dinner', :'pl');
select public.log_planned_item(:'m8', :'asg', current_date, :'pl', now(), 'Dinner');
select is((select row(fiber_g, added_sugar_g, calories)::text from public.meals where id = :'m8'), '(,,100)', 'swap: a swapped-in food keeps unknown');

-- Other clients, other workspaces
select tests.act_as(:'a2');
select is((select count(*)::int from public.meal_items where meal_id = :'m1'), 0, 'another client does not see the items');
select throws_ok(format('select public.update_meal_item(%L, 1)', :'i1'), '42501', null, 'another client cannot change them');
select tests.act_as(:'b1');
select is((select count(*)::int from public.meal_items) + (select count(*)::int from public.recipe_versions), 0, 'another workspace sees nothing');

select * from finish();
rollback;
