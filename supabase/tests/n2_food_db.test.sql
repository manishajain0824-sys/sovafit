begin;
select plan(99);

-- N2 food database (20261212200000_n2_food_db.sql). Workspace A: coach A, clients A1 and A2. Workspace B: coach B, client B1.
select tests.create_user('n2-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('n2-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('n2-a2@t.local', 'Client A2') as a2 \gset
select tests.create_user('n2-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('n2-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('N2 A', :'coach_a') as ws_a \gset
select tests.create_workspace('N2 B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_b', :'b1');
select gen_random_uuid() as m1, gen_random_uuid() as m_old, gen_random_uuid() as m_a2, gen_random_uuid() as m_b1 \gset

-- Structure
select ok((select bool_and(c.relrowsecurity) from pg_class c
  where c.oid in ('public.foods'::regclass, 'public.food_versions'::regclass, 'public.meal_items'::regclass)),
  'RLS is on for foods, food_versions and meal_items');
select ok(not has_table_privilege('anon', 'public.foods', 'select') and not has_table_privilege('anon', 'public.food_versions', 'select')
  and not has_table_privilege('anon', 'public.meal_items', 'select'), 'anon reads none of them');
select ok(not has_table_privilege('authenticated', 'public.foods', 'insert,update,delete')
  and not has_table_privilege('authenticated', 'public.food_versions', 'insert,update,delete')
  and not has_table_privilege('authenticated', 'public.meal_items', 'insert,update,delete')
  and not has_table_privilege('service_role', 'public.food_versions', 'insert,update,delete'),
  'nobody writes the tables directly');
select ok(not has_function_privilege('anon', 'public.add_meal_items(uuid, jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.update_meal_item(uuid, numeric, text, integer)', 'execute')
  and not has_function_privilege('anon', 'public.delete_meal_item(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.save_custom_food(jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.cache_external_food(jsonb)', 'execute'), 'anon calls none of the functions');
select ok(not has_function_privilege('authenticated', 'public.cache_external_food(jsonb)', 'execute')
  and has_function_privilege('service_role', 'public.cache_external_food(jsonb)', 'execute')
  and has_function_privilege('authenticated', 'public.add_meal_items(uuid, jsonb)', 'execute'),
  'cache_external_food is for the service role only');
select ok((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) from pg_proc p
  where p.oid in ('public.add_meal_items(uuid, jsonb)'::regprocedure, 'public.update_meal_item(uuid, numeric, text, integer)'::regprocedure,
    'public.delete_meal_item(uuid)'::regprocedure, 'public.save_custom_food(jsonb)'::regprocedure,
    'public.cache_external_food(jsonb)'::regprocedure)), 'the functions are security definer with an empty search_path');
select ok(exists (select 1 from pg_policies where tablename = 'foods' and policyname = 'coach_two_step' and permissive = 'RESTRICTIVE')
  and exists (select 1 from pg_policies where tablename = 'meal_items' and policyname = 'coach_two_step' and permissive = 'RESTRICTIVE'),
  'foods and meal_items have the two-step policy');

-- Existing meal without items stays as it is (made as the client, like the app).
select tests.act_as(:'a1');
insert into public.meals (id, workspace_id, eaten_at, eaten_on, name, calories, protein_g)
  values (:'m_old', :'ws_a', now(), current_date, 'Quick', 500, 30);
select tests.act_as(:'a2');
insert into public.meals (id, workspace_id, eaten_at, eaten_on, name, calories) values (:'m_a2', :'ws_a', now(), current_date, 'A2', 100);

-- Service role caches external foods.
reset role;
select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
set local role service_role;
select lives_ok($$select public.cache_external_food('{"kind":"usda","source_id":"12345","name":"Oats, rolled","kcal":379,"protein":13.15,"carbs":67.7,"fat":6.52,"fiber":10.1,"sugar":1,"sat_fat":1.1,"sodium":6,"micros":{"potassium":362,"iron":4.25},"servings":[{"label":"1 cup","grams":81}]}'::jsonb)$$,
  'the service role caches a usda food');
select set_config('app.v1', (select current_version_id::text from public.foods where kind = 'usda' and source_id = '12345'), true);
select is((select count(*)::int from public.food_versions v join public.foods f on f.id = v.food_id where f.source_id = '12345'), 1, 'one version');
select is(public.cache_external_food('{"kind":"usda","source_id":"12345","name":"Oats, rolled","kcal":379,"protein":13.15,"carbs":67.7,"fat":6.52,"fiber":10.1,"sugar":1,"sat_fat":1.1,"sodium":6,"micros":{"potassium":362,"iron":4.25},"servings":[{"label":"1 cup","grams":81}]}'::jsonb),
  current_setting('app.v1')::uuid, 'the same data adds no version');
select isnt(public.cache_external_food('{"kind":"usda","source_id":"12345","name":"Oats, rolled","kcal":380,"protein":13.15,"carbs":67.7,"fat":6.52,"servings":[{"label":"1 cup","grams":81}]}'::jsonb),
  current_setting('app.v1')::uuid, 'changed numbers add a new version');
select is((select count(*)::int from public.food_versions v join public.foods f on f.id = v.food_id where f.source_id = '12345'), 2, 'two versions');
select is((select license from public.food_versions where id = (select current_version_id from public.foods where source_id = '12345')),
  'usda_cc0', 'usda licence recorded');
select throws_ok($$select public.cache_external_food('{"kind":"off","source_id":"12","name":"x","kcal":1,"protein":1,"carbs":1,"fat":1}'::jsonb)$$,
  '22023', null, 'a barcode must be 8 to 14 digits');
select throws_ok($$select public.cache_external_food('{"kind":"usda","source_id":"9","name":"x","kcal":99999,"protein":1,"carbs":1,"fat":1}'::jsonb)$$,
  '22023', null, 'out of range kcal refused');
select throws_ok($$select public.cache_external_food('{"kind":"usda","source_id":"9","name":"x","kcal":"9","protein":1,"carbs":1,"fat":1}'::jsonb)$$,
  '22023', null, 'a number sent as text is refused');
select throws_ok($$select public.cache_external_food('{"kind":"usda","source_id":"9","name":"x","kcal":9,"protein":1,"carbs":1,"fat":1,"micros":{"bad key":1}}'::jsonb)$$,
  '22023', null, 'a bad micronutrient key is refused');
select throws_ok($$select public.cache_external_food('{"kind":"custom","source_id":"9","name":"x","kcal":9,"protein":1,"carbs":1,"fat":1}'::jsonb)$$,
  '22023', null, 'the cache takes usda and off only');
reset role;
select tests.act_as(:'a1');
select throws_ok($$select public.cache_external_food('{"kind":"usda","source_id":"7","name":"x","kcal":9,"protein":1,"carbs":1,"fat":1}'::jsonb)$$,
  '42501', null, 'a client cannot call cache_external_food');
reset role;
select tests.act_as_anon();
select throws_ok($$select public.cache_external_food('{"kind":"usda","source_id":"7","name":"x","kcal":9,"protein":1,"carbs":1,"fat":1}'::jsonb)$$,
  '42501', null, 'anon cannot call cache_external_food');
select throws_ok($$select public.save_custom_food('{}'::jsonb)$$, '42501', null, 'anon cannot save a custom food');
select throws_ok($$select public.add_meal_items(gen_random_uuid(), '[]'::jsonb)$$, '42501', null, 'anon cannot add items');
reset role;

-- Custom foods
select tests.act_as(:'coach_a');
select public.save_custom_food(json_build_object('workspace_id', :'ws_a', 'name', 'Coach shake', 'kcal', 120,
  'protein', 24, 'carbs', 4, 'fat', 1.5, 'servings', json_build_array(json_build_object('label', 'scoop', 'grams', 30)))::jsonb);
select set_config('app.pantry', (select id::text from public.foods where name = 'Coach shake'), true);
select is((select owner_role from public.foods where name = 'Coach shake'), 'coach', 'a coach saves to the pantry');
select tests.act_as(:'a1');
select public.save_custom_food(json_build_object('workspace_id', :'ws_a', 'name', 'A1 bread', 'kcal', 250,
  'protein', 9, 'carbs', 48, 'fat', 3, 'servings', json_build_array(json_build_object('label', 'slice', 'grams', 40)))::jsonb);
select set_config('app.a1food', (select id::text from public.foods where name = 'A1 bread'), true);
select is((select owner_role from public.foods where name = 'A1 bread'), 'client', 'a client saves their own food');
select throws_ok(format($$select public.save_custom_food(json_build_object('workspace_id', %L, 'name', 'x', 'kcal', 1, 'protein', 1, 'carbs', 1, 'fat', 1)::jsonb)$$, :'ws_b'),
  '42501', null, 'a client cannot save into another workspace');
select is((select count(*)::int from public.foods where kind = 'custom'), 2, 'client A1 sees the pantry and their own food');
select is((select count(*)::int from public.food_versions v join public.foods f on f.id = v.food_id where f.kind = 'custom'), 2, 'and their versions');
select is((select count(*)::int from public.foods where kind = 'usda'), 1, 'usda foods are readable by any signed-in user');
select tests.act_as(:'a2');
select is((select count(*)::int from public.foods where name = 'A1 bread'), 0, 'client A2 cannot see A1''s food');
select is((select count(*)::int from public.food_versions where name = 'A1 bread'), 0, 'nor its versions');
select throws_ok(format($$select public.save_custom_food(json_build_object('workspace_id', %L, 'id', %L, 'name', 'hack', 'kcal', 1, 'protein', 1, 'carbs', 1, 'fat', 1)::jsonb)$$, :'ws_a', current_setting('app.a1food')::uuid::text),
  '42501', null, 'A2 cannot edit A1''s food by id') ;
select throws_ok(format($$select public.save_custom_food(json_build_object('workspace_id', %L, 'id', %L, 'name', 'hack', 'kcal', 1, 'protein', 1, 'carbs', 1, 'fat', 1)::jsonb)$$, :'ws_a', current_setting('app.pantry')::uuid::text),
  '42501', null, 'a client cannot edit the coach pantry (even with the pantry food id)');
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.foods where name = 'A1 bread'), 1, 'the coach reads a client''s custom food');
select throws_ok(format($$select public.save_custom_food(json_build_object('workspace_id', %L, 'id', %L, 'name', 'hack', 'kcal', 1, 'protein', 1, 'carbs', 1, 'fat', 1)::jsonb)$$, :'ws_a', current_setting('app.a1food')::uuid::text),
  '42501', null, 'but cannot edit it');
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.foods where kind = 'custom'), 0, 'another workspace''s coach sees no custom foods');
select tests.act_as(:'b1');
select is((select count(*)::int from public.foods where kind = 'custom'), 0, 'another workspace''s client sees no custom foods');
select throws_ok(format($$select public.save_custom_food(json_build_object('workspace_id', %L, 'id', %L, 'name', 'hack', 'kcal', 1, 'protein', 1, 'carbs', 1, 'fat', 1)::jsonb)$$, :'ws_b', current_setting('app.pantry')::uuid::text),
  '42501', null, 'a food id from another workspace is refused');
select throws_ok($$update public.foods set name = 'x'$$, '42501', null, 'no direct update of foods');
select throws_ok($$insert into public.foods (kind, source_id, name) values ('usda', '1', 'x')$$, '42501', null, 'no direct insert of foods');

-- Editing a custom food adds a version; old versions stay.
select tests.act_as(:'a1');
select set_config('app.a1v1', (select current_version_id::text from public.foods where id = current_setting('app.a1food')::uuid), true);
select isnt(public.save_custom_food(json_build_object('workspace_id', :'ws_a', 'id', current_setting('app.a1food'), 'name', 'A1 bread', 'kcal', 260,
  'protein', 9, 'carbs', 48, 'fat', 3, 'servings', json_build_array(json_build_object('label', 'slice', 'grams', 40)))::jsonb),
  current_setting('app.a1v1')::uuid, 'an edit makes a new version');
select is((select kcal from public.food_versions where id = current_setting('app.a1v1')::uuid), 250.0, 'the old version is unchanged');
select throws_ok(format($$update public.food_versions set kcal = 1 where id = %L$$, current_setting('app.a1v1')), '42501', null, 'versions cannot be updated by a client');
reset role;
select throws_ok(format($$update public.food_versions set kcal = 1 where id = %L$$, current_setting('app.a1v1')), '42501', null,
  'versions cannot be updated, not even by the owner role');
select throws_ok(format($$delete from public.food_versions where id = %L$$, current_setting('app.a1v1')), '42501', null, 'versions cannot be deleted directly');

-- Items
select tests.act_as(:'a1');
insert into public.meals (id, workspace_id, eaten_at, eaten_on, name, calories) values (:'m1', :'ws_a', now(), current_date, 'Lunch', 999);
select set_config('app.oats', (select current_version_id::text from public.foods where source_id = '12345'), true);
select set_config('app.ids', (select public.add_meal_items(:'m1', json_build_array(
  json_build_object('food_version_id', current_setting('app.oats'), 'serving_label', '1 cup', 'quantity', 1.5),
  json_build_object('food_version_id', (select current_version_id from public.foods where id = current_setting('app.a1food')::uuid), 'serving_label', 'slice', 'quantity', 2))::jsonb))::text, true);
select is((select count(*)::int from public.meal_items where meal_id = :'m1'), 2, 'two items added');
select is((select grams from public.meal_items where meal_id = :'m1' and position = 0), 121.5, 'grams = serving grams x quantity (never the caller''s)');
select is((select kcal from public.meal_items where meal_id = :'m1' and position = 0), 462::numeric, 'kcal scaled and rounded (380 x 1.215)');
select is((select name from public.meal_items where meal_id = :'m1' and position = 0), 'Oats, rolled', 'name copied');
select is((select calories from public.meals where id = :'m1'), 462 + 208::numeric, 'meal calories = sum of items (replaces the typed 999)');
select is((select protein_g from public.meals where id = :'m1'), 16.0 + 7.2, 'meal protein = sum of items');
select lives_ok(format($$select public.update_meal_item(%L, 2, '1 cup')$$, (select id from public.meal_items where meal_id = :'m1' and position = 0)), 'update an item amount');
select is((select calories from public.meals where id = :'m1'), 616 + 208::numeric, 'totals follow the update (2 cups = 162 g x 3.8 = 616)');
select lives_ok(format($$select public.delete_meal_item(%L)$$, (select id from public.meal_items where meal_id = :'m1' and position = 1)), 'delete an item');
select is((select calories from public.meals where id = :'m1'), 616::numeric, 'totals follow the delete');
update public.meals set calories = 1 where id = :'m1';
select is((select calories from public.meals where id = :'m1'), 616::numeric, 'a direct edit of totals on a meal with items is ignored');
select is((select calories from public.meals where id = :'m_old'), 500::numeric, 'a meal without items keeps its own totals');
update public.meals set calories = 600 where id = :'m_old';
select is((select calories from public.meals where id = :'m_old'), 600::numeric, 'and can still be edited');
select throws_ok(format($$select public.add_meal_items(%L, json_build_array(json_build_object('food_version_id', %L, 'serving_label', 'nope', 'quantity', 1))::jsonb)$$,
  :'m1', current_setting('app.oats')), '22023', null, 'a serving the food does not have is refused');
select throws_ok(format($$select public.add_meal_items(%L, json_build_array(json_build_object('food_version_id', %L, 'serving_label', 'g', 'quantity', 99999))::jsonb)$$,
  :'m1', current_setting('app.oats')), '22023', null, 'too large an amount is refused');
select throws_ok(format($$select public.add_meal_items(%L, json_build_array(json_build_object('recipe_version_id', gen_random_uuid(), 'serving_label', 'g', 'quantity', 1))::jsonb)$$,
  :'m1'), '42501', null, 'an unknown recipe version is refused (recipes: 20261218450000_n2_recipes.sql)');
select throws_ok($$update public.meal_items set quantity = 99$$, '42501', null, 'no direct update of items');
select throws_ok($$delete from public.meal_items$$, '42501', null, 'no direct delete of items');

-- Other clients and workspaces
select tests.act_as(:'a2');
select throws_ok(format($$select public.add_meal_items(%L, json_build_array(json_build_object('food_version_id', %L, 'serving_label', 'g', 'quantity', 5))::jsonb)$$,
  :'m1', current_setting('app.oats')), '42501', null, 'A2 cannot add to A1''s meal');
select throws_ok(format($$select public.add_meal_items(%L, json_build_array(json_build_object('food_version_id', %L, 'serving_label', 'g', 'quantity', 5))::jsonb)$$,
  :'m_a2', current_setting('app.a1v1')), '42501', null, 'A2 cannot use A1''s custom food');
select is((select count(*)::int from public.meal_items), 0, 'A2 reads none of A1''s items');
select tests.act_as(:'b1');
select throws_ok(format($$select public.add_meal_items(%L, json_build_array(json_build_object('food_version_id', %L, 'serving_label', 'g', 'quantity', 5))::jsonb)$$,
  :'m1', current_setting('app.oats')), '42501', null, 'another workspace''s client cannot add to the meal');
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.meal_items), 0, 'another workspace''s coach reads no items');
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.meal_items), 1, 'the coach reads the workspace''s items');
select throws_ok(format($$select public.delete_meal_item(%L)$$, (select id from public.meal_items limit 1)), '42501', null, 'a coach cannot delete a client''s item');

-- Other client / workspace cannot change or delete A1's items (A1's meal is still there here).
select set_config('app.item', (select id::text from public.meal_items limit 1), true);
select tests.act_as(:'a2');
select throws_ok(format($$select public.update_meal_item(%L, 3)$$, current_setting('app.item')), '42501', null, 'A2 cannot update A1''s item');
select throws_ok(format($$select public.delete_meal_item(%L)$$, current_setting('app.item')), '42501', null, 'A2 cannot delete A1''s item');
select tests.act_as(:'b1');
select throws_ok(format($$select public.update_meal_item(%L, 3)$$, current_setting('app.item')), '42501', null, 'B1 cannot update A1''s item');
select throws_ok(format($$select public.delete_meal_item(%L)$$, current_setting('app.item')), '42501', null, 'B1 cannot delete A1''s item');

-- Deleting the meal removes its items; deleting the workspace works with versions in use.
select tests.act_as(:'a1');
delete from public.meals where id = :'m1';
select is((select count(*)::int from public.meal_items where meal_id = :'m1'), 0, 'deleting a meal removes its items');
-- An item that points at a coach pantry version, then the account and workspace go.
select tests.act_as(:'a2');
select lives_ok(format($$select public.add_meal_items(%L, json_build_array(json_build_object('food_version_id', (select current_version_id from public.foods where name = 'Coach shake'), 'serving_label', 'scoop', 'quantity', 2))::jsonb)$$, :'m_a2'),
  'A2 logs the pantry food');
select is((select calories from public.meals where id = :'m_a2'), 72::numeric, 'and the meal total is the item (60 g at 120 kcal per 100 g)') ;
-- add_food_to_new_meal: one transaction for the meal and its items
select tests.act_as(:'a1');
select gen_random_uuid() as m_new, gen_random_uuid() as m_empty, gen_random_uuid() as m_bad \gset
select is(public.add_food_to_new_meal(:'m_new', :'ws_a', now(), current_date,
  json_build_array(json_build_object('food_version_id', current_setting('app.oats'), 'serving_label', '1 cup', 'quantity', 1))::jsonb),
  :'m_new'::uuid, 'creates the meal and returns its id');
select is((select count(*)::int from public.meal_items where meal_id = :'m_new'), 1, 'the item is in the new meal');
select is((select calories from public.meals where id = :'m_new'), 308::numeric, 'new meal calories come from the items via the trigger');
select lives_ok(format($$select public.add_food_to_new_meal(%L, %L, now(), current_date, json_build_array(json_build_object('food_version_id', %L, 'serving_label', '1 cup', 'quantity', 1))::jsonb)$$,
  :'m_new', :'ws_a', current_setting('app.oats')), 'a repeat with the same id reuses the own meal');
select is((select count(*)::int from public.meal_items where meal_id = :'m_new'), 2, 'the repeat added to the same meal');
select throws_ok(format($$select public.add_food_to_new_meal(%L, %L, now(), current_date, '[]'::jsonb)$$, :'m_empty', :'ws_a'),
  '22023', null, 'empty items are refused');
select throws_ok(format($$select public.add_food_to_new_meal(%L, %L, now(), current_date, json_build_array(json_build_object('food_version_id', %L, 'serving_label', 'nope', 'quantity', 1))::jsonb)$$,
  :'m_bad', :'ws_a', current_setting('app.oats')), '22023', null, 'a bad serving is refused');
select is((select count(*)::int from public.meals where id in (:'m_empty', :'m_bad')), 0, 'a refusal leaves no empty meal');
select throws_ok(format($$select public.add_food_to_new_meal(%L, %L, now(), current_date, json_build_array(json_build_object('food_version_id', %L, 'serving_label', '1 cup', 'quantity', 1))::jsonb)$$,
  :'m_a2', :'ws_a', current_setting('app.oats')), '42501', null, 'another client''s meal is blocked');
select throws_ok(format($$select public.add_food_to_new_meal(gen_random_uuid(), %L, now(), current_date, json_build_array(json_build_object('food_version_id', %L, 'serving_label', '1 cup', 'quantity', 1))::jsonb)$$,
  :'ws_b', current_setting('app.oats')), '42501', null, 'a workspace the caller is not a client of is blocked');
reset role;
select ok(not has_function_privilege('anon', 'public.add_food_to_new_meal(uuid, uuid, timestamptz, date, jsonb)', 'execute')
  and has_function_privilege('authenticated', 'public.add_food_to_new_meal(uuid, uuid, timestamptz, date, jsonb)', 'execute'),
  'anon cannot call add_food_to_new_meal, signed-in users can');
select ok((select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid = 'public.add_food_to_new_meal(uuid, uuid, timestamptz, date, jsonb)'::regprocedure),
  'add_food_to_new_meal is security definer with an empty search_path');
-- Blank micros stay unknown (null); a typed 0 stays 0; logging such a food keeps its fiber unknown.
select tests.act_as(:'a1');
select gen_random_uuid() as m_blank \gset
insert into public.meals (id, workspace_id, eaten_at, eaten_on, name, calories) values (:'m_blank', :'ws_a', now(), current_date, 'Blank', 0);
select public.save_custom_food(jsonb_build_object('workspace_id', :'ws_a'::uuid, 'name', 'Blank micros', 'kcal', 100,
  'protein', 1, 'carbs', 1, 'fat', 1, 'sugar', 0)) as v_blank \gset
select ok((select fiber_g is null and sat_fat_g is null and sodium_mg is null from public.food_versions where id = :'v_blank'),
  'blank micros are stored as null');
select is((select sugar_g from public.food_versions where id = :'v_blank'), 0.00, 'a typed 0 is stored as 0');
select lives_ok(format($$select public.add_meal_items(%L, jsonb_build_array(jsonb_build_object('food_version_id', %L, 'serving_label', '100 g', 'quantity', 1)))$$,
  :'m_blank', :'v_blank'), 'a food with unknown fiber can be logged');
select is((select fiber_g from public.meal_items where food_version_id = :'v_blank'), null, 'its item keeps an unknown fiber');

-- Account deletion: users who own versions can be deleted; the snapshots keep their content.
reset role;
select set_config('app.a1v2', (select current_version_id::text from public.foods where id = current_setting('app.a1food')::uuid), true);
select set_config('app.pv', (select current_version_id::text from public.foods where id = current_setting('app.pantry')::uuid), true);
select lives_ok(format($$delete from auth.users where id = %L$$, :'a1'), 'a client who owns custom foods can be deleted');
select is((select kcal from public.food_versions where id = current_setting('app.a1v2')::uuid), 260.0, 'the version keeps its content');
select is((select created_by from public.food_versions where id = current_setting('app.a1v2')::uuid), null, 'created_by is cleared');
select lives_ok(format($$delete from auth.users where id = %L$$, :'coach_a'), 'a coach who owns pantry foods can be deleted');
select is((select name from public.food_versions where id = current_setting('app.pv')::uuid), 'Coach shake', 'the pantry version survives');
select throws_ok(format($$update public.food_versions set kcal = 1 where id = %L$$, current_setting('app.pv')), '42501', null, 'versions are still immutable');

select lives_ok(format($$delete from public.workspaces where id = %L$$, :'ws_a'), 'a workspace with custom foods and versions can be deleted');

select * from finish();
rollback;
