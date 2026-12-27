begin;
select plan(171);

-- N2 recipes (20261218450000_n2_recipes.sql). Workspace A: coach A, clients A1, A2, A3. Workspace B: coach B, client B1.
select tests.create_user('rc-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('rc-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('rc-a2@t.local', 'Client A2') as a2 \gset
select tests.create_user('rc-a3@t.local', 'Client A3') as a3 \gset
select tests.create_user('rc-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('rc-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('RC A', :'coach_a') as ws_a \gset
select tests.create_workspace('RC B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_a', :'a3');
select tests.add_client(:'ws_b', :'b1');
select gen_random_uuid() as r_photo, gen_random_uuid() as r_orphan, gen_random_uuid() as p1, gen_random_uuid() as p2,
  gen_random_uuid() as m1, gen_random_uuid() as m_b1, gen_random_uuid() as r_new \gset

-- ---------------------------------------------------------------------------------------------------------------
-- Structure
-- ---------------------------------------------------------------------------------------------------------------
select ok((select bool_and(c.relrowsecurity) from pg_class c where c.oid in ('public.recipes'::regclass,
  'public.recipe_versions'::regclass, 'public.recipe_ingredients'::regclass, 'public.recipe_shares'::regclass)),
  'RLS is on for the four recipe tables');
select ok(not has_table_privilege('anon', 'public.recipes', 'select') and not has_table_privilege('anon', 'public.recipe_versions', 'select')
  and not has_table_privilege('anon', 'public.recipe_ingredients', 'select') and not has_table_privilege('anon', 'public.recipe_shares', 'select'),
  'anon reads none of them');
select ok(not has_table_privilege('authenticated', 'public.recipes', 'insert,update,delete')
  and not has_table_privilege('authenticated', 'public.recipe_versions', 'insert,update,delete')
  and not has_table_privilege('authenticated', 'public.recipe_ingredients', 'insert,update,delete')
  and not has_table_privilege('authenticated', 'public.recipe_shares', 'insert,update,delete')
  and not has_table_privilege('service_role', 'public.recipe_versions', 'insert,update,delete')
  and not has_table_privilege('service_role', 'public.recipe_shares', 'insert,update,delete'),
  'nobody writes the tables directly');
select ok((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) from pg_proc p
  where p.oid in ('public.save_recipe(jsonb, jsonb)'::regprocedure, 'public.share_recipe(uuid, uuid[])'::regprocedure,
    'public.unshare_recipe(uuid, uuid[])'::regprocedure, 'public.can_access_recipe_photo(text, boolean)'::regprocedure,
    'public.add_meal_items(uuid, jsonb)'::regprocedure, 'public.update_meal_item(uuid, numeric, text, integer)'::regprocedure,
    'private.recipe_share_add(uuid, uuid[], uuid)'::regprocedure)),
  'the functions are security definer with an empty search_path');
select ok(not has_function_privilege('anon', 'public.save_recipe(jsonb, jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.share_recipe(uuid, uuid[])', 'execute')
  and not has_function_privilege('anon', 'public.unshare_recipe(uuid, uuid[])', 'execute')
  and not has_function_privilege('anon', 'public.can_access_recipe_photo(text, boolean)', 'execute')
  and not has_function_privilege('service_role', 'public.save_recipe(jsonb, jsonb)', 'execute')
  and not has_function_privilege('service_role', 'public.share_recipe(uuid, uuid[])', 'execute')
  and not has_function_privilege('public', 'public.unshare_recipe(uuid, uuid[])', 'execute')
  and has_function_privilege('authenticated', 'public.share_recipe(uuid, uuid[])', 'execute'),
  'only signed-in users call the recipe functions');
select ok(not has_function_privilege('authenticated', 'private.recipe_share_add(uuid, uuid[], uuid)', 'execute')
  and not has_function_privilege('authenticated', 'private.recipe_item_values(uuid, text, numeric)', 'execute')
  and not has_function_privilege('service_role', 'private.recipe_share_add(uuid, uuid[], uuid)', 'execute'),
  'nobody calls the private helpers');
select ok(exists (select 1 from pg_policies where tablename = 'recipes' and policyname = 'coach_two_step' and permissive = 'RESTRICTIVE')
  and exists (select 1 from pg_policies where tablename = 'recipe_shares' and policyname = 'coach_two_step' and permissive = 'RESTRICTIVE'),
  'recipes and recipe_shares have the two-step policy');
select is((select row(public, file_size_limit, allowed_mime_types)::text from storage.buckets where id = 'recipe-photos'),
  row(false, 204800::bigint, array['image/webp', 'image/jpeg'])::text, 'recipe-photos is private, 200 KB, WebP and JPEG');

-- ---------------------------------------------------------------------------------------------------------------
-- Foods to cook with: two usda foods (service role), coach A pantry, A1's own food, coach B pantry.
-- ---------------------------------------------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
set local role service_role;
select public.cache_external_food('{"kind":"usda","source_id":"880001","name":"RC oats","kcal":379,"protein":13.15,"carbs":67.7,"fat":6.52,"fiber":10.1,"sugar":1,"sat_fat":1.1,"sodium":6,"micros":{"potassium":362,"iron":4.25},"servings":[{"label":"1 cup","grams":81}]}'::jsonb) as oats \gset
select public.cache_external_food('{"kind":"usda","source_id":"880002","name":"RC milk","kcal":61,"protein":3.2,"carbs":4.8,"fat":3.3,"sugar":5,"sat_fat":1.9,"sodium":43,"micros":{"calcium":113}}'::jsonb) as milk \gset
reset role;
select tests.act_as(:'coach_a');
select public.save_custom_food(json_build_object('workspace_id', :'ws_a', 'name', 'RC pantry whey', 'kcal', 400, 'protein', 80,
  'carbs', 8, 'fat', 6)::jsonb) as pantry \gset
select tests.act_as(:'a1');
select public.save_custom_food(json_build_object('workspace_id', :'ws_a', 'name', 'RC A1 granola', 'kcal', 450, 'protein', 10,
  'carbs', 60, 'fat', 18)::jsonb) as a1food \gset
select tests.act_as(:'coach_b');
select public.save_custom_food(json_build_object('workspace_id', :'ws_b', 'name', 'RC B pantry', 'kcal', 100, 'protein', 1,
  'carbs', 1, 'fat', 1)::jsonb) as bpantry \gset

select set_config('app.ings', format('[{"food_version_id":"%s","serving_label":"1 cup","quantity":2},{"food_version_id":"%s","serving_label":"g","quantity":250}]', :'oats', :'milk'), true);

-- ---------------------------------------------------------------------------------------------------------------
-- save_recipe (coach) and the shared-package numbers
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'coach_a');
select (public.save_recipe(json_build_object('workspace_id', :'ws_a', 'name', 'Overnight oats', 'yield_servings', 3,
  'how_to', '1. Mix. 2. Chill.')::jsonb, current_setting('app.ings')::jsonb)) ->> 'recipe_id' as r1 \gset
select current_version_id as r1v1 from public.recipes where id = :'r1' \gset
select is((select owner_role || ':' || owner_id::text from public.recipes where id = :'r1'), 'coach:' || :'coach_a', 'a coach saves a coach recipe');
select is((select array_agg(grams order by position)::text from public.recipe_ingredients where recipe_id = :'r1'), '{162.0,250.0}',
  'ingredient grams come from the food servings');
-- Fixture: recipeTotals / recipeSnapshot (packages/shared/src/nutrition/food-nutrients.ts) for the same ingredients.
select is((select jsonb_build_object('gps', grams_per_serving, 'total', total_grams, 'kcal', kcal, 'p', protein_g, 'c', carbs_g,
    'f', fat_g, 'fiber', fiber_g, 'sugar', sugar_g, 'sat', sat_fat_g, 'na', sodium_mg, 'micros', micros)
  from public.recipe_versions where id = :'r1v1'),
  '{"gps":137.3,"total":412,"kcal":255,"p":9.8,"c":40.6,"f":6.3,"fiber":5.5,"sugar":4.7,"sat":2.2,"na":39.1,"micros":{"potassium":195.48,"iron":2.3,"calcium":94.17}}'::jsonb,
  'per-serving numbers match recipeTotals');
select is((select jsonb_build_object('kcal', kcal_100g, 'p', protein_100g, 'c', carbs_100g, 'f', fat_100g, 'fiber', fiber_100g,
    'sugar', sugar_100g, 'sat', sat_fat_100g, 'na', sodium_100g, 'micros', micros_100g)
  from public.recipe_versions where id = :'r1v1'),
  '{"kcal":185.92,"p":7.11,"c":29.54,"f":4.56,"fiber":3.98,"sugar":3.42,"sat":1.58,"na":28.45,"micros":{"potassium":142.34,"iron":1.672,"calcium":68.568}}'::jsonb,
  'per-100 g numbers match recipeSnapshot');
select is((public.save_recipe(json_build_object('workspace_id', :'ws_a', 'id', :'r1', 'name', 'Overnight oats', 'yield_servings', 3,
  'how_to', 'New steps only')::jsonb, current_setting('app.ings')::jsonb)) ->> 'version_id', :'r1v1',
  'changing only the steps adds no version');
select (public.save_recipe(json_build_object('workspace_id', :'ws_a', 'id', :'r1', 'name', 'Overnight oats', 'yield_servings', 3,
  'cooked_weight_g', 600)::jsonb, current_setting('app.ings')::jsonb)) ->> 'version_id' as r1v2 \gset
select isnt(:'r1v2'::uuid, :'r1v1'::uuid, 'a new cooked weight adds a version');
select is((select jsonb_build_object('gps', grams_per_serving, 'kcal', kcal, 'kcal100', kcal_100g, 'c100', carbs_100g, 'iron100', micros_100g -> 'iron')
  from public.recipe_versions where id = :'r1v2'),
  '{"gps":200,"kcal":255,"kcal100":127.67,"c100":20.28,"iron100":1.148}'::jsonb, 'cooked weight numbers match recipeSnapshot');
select is((select grams_per_serving from public.recipe_versions where id = :'r1v1'), 137.3, 'the old version is unchanged');
select is((select current_version_id from public.recipes where id = :'r1'), :'r1v2'::uuid, 'the recipe points at the new version');
select is((select count(*)::int from public.recipe_versions where recipe_id = :'r1'), 2, 'two versions');

-- Input checks
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'name', 'x', 'yield_servings', 1)::jsonb, '[]'::jsonb)$$, :'ws_a'),
  '22023', null, 'a recipe needs ingredients');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'name', 'x', 'yield_servings', 0)::jsonb, %L::jsonb)$$,
  :'ws_a', current_setting('app.ings')), '22023', null, 'servings must be at least 1');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'name', repeat('x', 41), 'yield_servings', 1)::jsonb, %L::jsonb)$$,
  :'ws_a', current_setting('app.ings')), '22023', null, 'the name is at most 40 characters');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'name', 'x', 'yield_servings', '2')::jsonb, %L::jsonb)$$,
  :'ws_a', current_setting('app.ings')), '22023', null, 'servings sent as text are refused');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'name', 'x', 'yield_servings', 1, 'cooked_weight_g', 20)::jsonb, %L::jsonb)$$,
  :'ws_a', current_setting('app.ings')), '22023', null, 'a cooked weight too low for the ingredients is refused');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'name', 'x', 'yield_servings', 1)::jsonb,
  jsonb_build_array(jsonb_build_object('food_version_id', %L, 'serving_label', 'g', 'quantity', 6000)))$$, :'ws_a', :'oats'),
  '22023', null, 'an ingredient over 5000 g is refused');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'name', 'x', 'yield_servings', 1)::jsonb,
  (select jsonb_agg(jsonb_build_object('food_version_id', %L, 'serving_label', 'g', 'quantity', 1)) from generate_series(1, 61)))$$, :'ws_a', :'oats'),
  '22023', null, 'at most 60 ingredients');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'name', 'x', 'yield_servings', 1)::jsonb,
  jsonb_build_array(jsonb_build_object('food_version_id', %L, 'serving_label', 'g', 'quantity', 100)))$$, :'ws_a', :'a1food'),
  '42501', null, 'a coach recipe cannot use a client''s own food');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'name', 'x', 'yield_servings', 1)::jsonb,
  jsonb_build_array(jsonb_build_object('food_version_id', %L, 'serving_label', 'g', 'quantity', 100)))$$, :'ws_a', :'bpantry'),
  '42501', null, 'nor another workspace''s pantry food');
select lives_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'name', 'Shake', 'yield_servings', 1)::jsonb,
  jsonb_build_array(jsonb_build_object('food_version_id', %L, 'serving_label', 'g', 'quantity', 30)))$$, :'ws_a', :'pantry'),
  'a coach recipe can use the coach pantry');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'name', 'x', 'yield_servings', 1)::jsonb, %L::jsonb)$$,
  :'ws_b', current_setting('app.ings')), '42501', null, 'coach A cannot save into workspace B');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'id', %L, 'name', 'x', 'yield_servings', 1,
  'photo', json_build_object('path', %L, 'thumb_path', %L, 'width', 10, 'height', 10))::jsonb, %L::jsonb)$$,
  :'ws_a', :'r_new', :'ws_b' || '/' || :'r_new' || '-' || :'p1' || '.webp', :'ws_b' || '/' || :'r_new' || '-' || :'p1' || '-thumb.webp',
  current_setting('app.ings')), '23514', null, 'a photo in another workspace''s folder is refused');

-- save_recipe (client): own recipe, own food; nobody else edits it.
select tests.act_as(:'a1');
select (public.save_recipe(json_build_object('workspace_id', :'ws_a', 'name', 'A1 bowl', 'yield_servings', 2)::jsonb,
  jsonb_build_array(jsonb_build_object('food_version_id', :'a1food', 'serving_label', 'g', 'quantity', 100),
    jsonb_build_object('food_version_id', :'pantry', 'serving_label', 'g', 'quantity', 30)))) ->> 'recipe_id' as ra1 \gset
select is((select owner_role from public.recipes where id = :'ra1'), 'client', 'a client saves their own recipe with their own food');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'id', %L, 'name', 'hack', 'yield_servings', 1)::jsonb, %L::jsonb)$$,
  :'ws_a', :'r1', current_setting('app.ings')), '42501', null, 'a client cannot edit a coach recipe');
select throws_ok(format($$select public.share_recipe(%L, array[%L]::uuid[])$$, :'r1', :'a1'), '42501', null, 'a client cannot share');
select throws_ok(format($$select public.unshare_recipe(%L, array[%L]::uuid[])$$, :'r1', :'a1'), '42501', null, 'a client cannot unshare');
select tests.act_as(:'a2');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'id', %L, 'name', 'hack', 'yield_servings', 1)::jsonb, %L::jsonb)$$,
  :'ws_a', :'ra1', current_setting('app.ings')), '42501', null, 'A2 cannot edit A1''s recipe');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'name', 'x', 'yield_servings', 1)::jsonb,
  jsonb_build_array(jsonb_build_object('food_version_id', %L, 'serving_label', 'g', 'quantity', 100)))$$, :'ws_a', :'a1food'),
  '42501', null, 'A2 cannot cook with A1''s food');
select tests.act_as(:'coach_a');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'id', %L, 'name', 'hack', 'yield_servings', 1)::jsonb, %L::jsonb)$$,
  :'ws_a', :'ra1', current_setting('app.ings')), '42501', null, 'the coach cannot edit a client''s recipe');
select throws_ok(format($$select public.share_recipe(%L, array[%L]::uuid[])$$, :'ra1', :'a2'), '42501', null,
  'a client''s own recipe cannot be shared');
select tests.act_as(:'coach_b');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'id', %L, 'name', 'hack', 'yield_servings', 1)::jsonb, %L::jsonb)$$,
  :'ws_b', :'r1', current_setting('app.ings')), '42501', null, 'coach B cannot edit A''s recipe through workspace B');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'id', %L, 'name', 'hack', 'yield_servings', 1)::jsonb, %L::jsonb)$$,
  :'ws_a', :'r1', current_setting('app.ings')), '42501', null, 'nor through workspace A');
reset role;
select tests.act_as_anon();
select throws_ok($$select public.save_recipe('{}'::jsonb, '[]'::jsonb)$$, '42501', null, 'anon cannot save a recipe');
reset role;

-- ---------------------------------------------------------------------------------------------------------------
-- Visibility before any share (cross-client and cross-workspace)
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'a1');
select is((select count(*)::int from public.recipes where owner_role = 'coach'), 0, 'an unshared client sees no coach recipe');
select is((select count(*)::int from public.recipe_versions where recipe_id = :'r1'), 0, 'nor its versions');
select is((select count(*)::int from public.recipe_ingredients where recipe_id = :'r1'), 0, 'nor its ingredients');
select is((select count(*)::int from public.recipes where id = :'ra1'), 1, 'A1 sees their own recipe');
insert into public.meals (id, workspace_id, eaten_at, eaten_on, name, calories) values (:'m1', :'ws_a', now(), current_date, 'Breakfast', 0);
select throws_ok(format($$select public.add_meal_items(%L, jsonb_build_array(jsonb_build_object('recipe_version_id', %L, 'serving_label', '1 serving', 'quantity', 1)))$$,
  :'m1', :'r1v2'), '42501', null, 'an unshared client cannot log a coach recipe');
select tests.act_as(:'a2');
select is((select count(*)::int from public.recipes), 0, 'A2 sees neither the coach recipe nor A1''s recipe');
select is((select count(*)::int from public.recipe_ingredients), 0, 'nor any ingredients');
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.recipes where id in (:'r1', :'ra1')), 2, 'coach A reads the coach recipe and A1''s recipe');
select is((select count(*)::int from public.recipe_versions where recipe_id = :'ra1'), 1, 'and the client recipe''s version');
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.recipes where workspace_id = :'ws_a'), 0, 'coach B sees no recipe of workspace A');
select is((select count(*)::int from public.recipe_versions where recipe_id in (:'r1', :'ra1')), 0, 'nor their versions');
select tests.act_as(:'b1');
select is((select count(*)::int from public.recipes where workspace_id = :'ws_a'), 0, 'client B1 sees no recipe of workspace A');

-- ---------------------------------------------------------------------------------------------------------------
-- Sharing
-- ---------------------------------------------------------------------------------------------------------------
select throws_ok(format($$select public.share_recipe(%L, array[%L]::uuid[])$$, :'r1', :'b1'), '42501', null, 'B1 cannot share A''s recipe');
select tests.act_as(:'coach_b');
select throws_ok(format($$select public.share_recipe(%L, array[%L]::uuid[])$$, :'r1', :'b1'), '42501', null,
  'coach B cannot share A''s recipe');
select throws_ok(format($$select public.unshare_recipe(%L, array[%L]::uuid[])$$, :'r1', :'a1'), '42501', null,
  'coach B cannot unshare A''s recipe');
select tests.act_as(:'coach_a');
select throws_ok(format($$select public.share_recipe(%L, array[%L, %L]::uuid[])$$, :'r1', :'a1', :'b1'), '42501', null,
  'sharing with a client of another workspace is refused');
select throws_ok(format($$select public.share_recipe(%L, array[%L]::uuid[])$$, :'r1', :'coach_b'), '42501', null,
  'sharing with a non-client is refused');
select is((select count(*)::int from public.recipe_shares where recipe_id = :'r1'), 0, 'a refused share shares with nobody (all or nothing)');
select throws_ok(format($$select public.share_recipe(%L, array_fill(%L::uuid, array[201]))$$, :'r1', :'a1'), '22023', null, 'at most 200 per call');
select throws_ok(format($$select public.share_recipe(%L, array[]::uuid[])$$, :'r1'), '22023', null, 'at least one client');
select is(public.share_recipe(:'r1', array[:'a1', :'a3']::uuid[]), 2, 'coach A shares with A1 and A3');
select is(public.share_recipe(:'r1', array[:'a1']::uuid[]), 0, 'sharing again adds nothing');
select is((select shared_by from public.recipe_shares where recipe_id = :'r1' and client_id = :'a1'), :'coach_a'::uuid, 'who shared is kept');

select tests.act_as(:'a1');
select is((select count(*)::int from public.recipes where id = :'r1'), 1, 'a shared client sees the recipe');
select is((select count(*)::int from public.recipe_versions where recipe_id = :'r1'), 2, 'and its versions');
select is((select count(*)::int from public.recipe_ingredients where recipe_id = :'r1'), 2, 'and its ingredients');
select is((select count(*)::int from public.recipe_shares), 1, 'A1 sees only their own share');
select tests.act_as(:'a2');
select is((select count(*)::int from public.recipes where id = :'r1'), 0, 'an unshared client still sees nothing');
select is((select count(*)::int from public.recipe_shares), 0, 'nor anyone''s shares');
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.recipe_shares where workspace_id = :'ws_a'), 0, 'coach B sees no shares of workspace A');
select tests.act_as(:'b1');
insert into public.meals (id, workspace_id, eaten_at, eaten_on, name, calories) values (:'m_b1', :'ws_b', now(), current_date, 'B', 0);
select throws_ok(format($$select public.add_meal_items(%L, jsonb_build_array(jsonb_build_object('recipe_version_id', %L, 'serving_label', '1 serving', 'quantity', 1)))$$,
  :'m_b1', :'r1v2'), '42501', null, 'a client of another workspace cannot log the recipe');

-- Logging a shared recipe: numbers from the version (1.5 servings of 200 g = 300 g).
select tests.act_as(:'a1');
select (public.add_meal_items(:'m1', jsonb_build_array(jsonb_build_object('recipe_version_id', :'r1v2', 'serving_label', '1 serving',
  'quantity', 1.5))))[1] as item1 \gset
select is((select jsonb_build_object('g', grams, 'kcal', kcal, 'p', protein_g, 'c', carbs_g, 'f', fat_g, 'fiber', fiber_g, 'name', name,
    'rv', recipe_version_id, 'fv', food_version_id) from public.meal_items where id = :'item1'),
  jsonb_build_object('g', 300, 'kcal', 383, 'p', 14.6, 'c', 60.8, 'f', 9.4, 'fiber', null, 'name', 'Overnight oats', 'rv', :'r1v2', 'fv', null),
  'a logged recipe copies the numbers of 1.5 servings (scaleNutrients of recipeSnapshot); fiber is unknown because the milk''s is');
select is((select calories from public.meals where id = :'m1'), 383::numeric, 'the meal total follows the item');
select throws_ok(format($$select public.add_meal_items(%L, jsonb_build_array(jsonb_build_object('recipe_version_id', %L, 'food_version_id', %L, 'serving_label', 'g', 'quantity', 1)))$$,
  :'m1', :'r1v2', :'oats'), '22023', null, 'an item cannot name a food and a recipe');
select throws_ok(format($$select public.add_meal_items(%L, jsonb_build_array(jsonb_build_object('recipe_version_id', %L, 'serving_label', '1 cup', 'quantity', 1)))$$,
  :'m1', :'r1v2'), '22023', null, 'a recipe has no such serving');
select throws_ok(format($$select public.add_meal_items(%L, jsonb_build_array(jsonb_build_object('recipe_version_id', %L, 'serving_label', 'g', 'quantity', 100)))$$,
  :'m1', :'ra1'), '42501', null, 'a recipe id is not a version id');
select lives_ok(format($$select public.add_meal_items(%L, jsonb_build_array(jsonb_build_object('recipe_version_id', (select current_version_id from public.recipes where id = %L), 'serving_label', '100 g', 'quantity', 1)))$$,
  :'m1', :'ra1'), 'a client logs their own recipe');
select lives_ok(format($$select public.update_meal_item(%L, 1)$$, :'item1'), 'a logged recipe item can change amount');
select is((select grams::text || '/' || kcal::text from public.meal_items where id = :'item1'), '200.0/255', 'recomputed from its version');
select tests.act_as(:'a2');
select throws_ok(format($$select public.update_meal_item(%L, 2)$$, :'item1'), '42501', null, 'A2 cannot change A1''s recipe item');

-- ---------------------------------------------------------------------------------------------------------------
-- Photos
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'coach_a');
select lives_ok(format($$insert into storage.objects (bucket_id, name) values ('recipe-photos', %L), ('recipe-photos', %L)$$,
  :'ws_a' || '/' || :'r1' || '-' || :'p1' || '.webp', :'ws_a' || '/' || :'r1' || '-' || :'p1' || '-thumb.webp'),
  'coach A uploads a photo for the coach recipe');
select lives_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'id', %L, 'name', 'Overnight oats', 'yield_servings', 3,
  'cooked_weight_g', 600, 'photo', json_build_object('path', %L, 'thumb_path', %L, 'width', 800, 'height', 600))::jsonb, %L::jsonb)$$,
  :'ws_a', :'r1', :'ws_a' || '/' || :'r1' || '-' || :'p1' || '.webp', :'ws_a' || '/' || :'r1' || '-' || :'p1' || '-thumb.webp',
  current_setting('app.ings')), 'and saves it on the recipe');
select is((select current_version_id from public.recipes where id = :'r1'), :'r1v2'::uuid, 'a photo change adds no version');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'id', %L, 'name', 'Overnight oats', 'yield_servings', 3,
  'photo', json_build_object('path', %L, 'thumb_path', %L, 'width', 800, 'height', 600))::jsonb, %L::jsonb)$$,
  :'ws_a', :'r1', :'ws_a' || '/' || :'r1' || '-' || :'p2' || '.webp', :'ws_a' || '/' || :'r1' || '-' || :'p2' || '-thumb.webp',
  current_setting('app.ings')), '23514', null, 'a photo whose file was never uploaded is refused');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'id', %L, 'name', 'Overnight oats', 'yield_servings', 3,
  'photo', json_build_object('path', %L, 'thumb_path', %L, 'width', 800, 'height', 600))::jsonb, %L::jsonb)$$,
  :'ws_a', :'r1', :'ws_a' || '/' || :'r1' || '-' || :'p1' || '.webp', :'ws_a' || '/' || :'r1' || '-' || :'p2' || '-thumb.webp',
  current_setting('app.ings')), '23514', null, 'a missing thumbnail is refused too');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'id', %L, 'name', 'Overnight oats', 'yield_servings', 3,
  'photo', json_build_object('path', %L, 'thumb_path', %L, 'width', 800, 'height', 600))::jsonb, %L::jsonb)$$,
  :'ws_a', :'r1', :'ws_b' || '/' || :'r1' || '-' || :'p1' || '.webp', :'ws_b' || '/' || :'r1' || '-' || :'p1' || '-thumb.webp',
  current_setting('app.ings')), '23514', null, 'another workspace''s folder is still refused');
select lives_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'id', %L, 'name', 'Overnight oats', 'yield_servings', 3,
  'photo', json_build_object('path', %L, 'thumb_path', %L, 'width', 800, 'height', 600))::jsonb, %L::jsonb)$$,
  :'ws_a', :'r1', :'ws_a' || '/' || :'r1' || '-' || :'p1' || '.webp', :'ws_a' || '/' || :'r1' || '-' || :'p1' || '-thumb.webp',
  current_setting('app.ings')), 'an uploaded photo still saves');
-- Existence oracle: another workspace's real file and a missing file give the same error.
select tests.act_as(:'coach_b');
select lives_ok(format($$insert into storage.objects (bucket_id, name) values ('recipe-photos', %L), ('recipe-photos', %L)$$,
  :'ws_b' || '/' || :'r_new' || '-' || :'p1' || '.webp', :'ws_b' || '/' || :'r_new' || '-' || :'p1' || '-thumb.webp'),
  'coach B uploads a real photo into workspace B');
select tests.act_as(:'coach_a');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'id', %L, 'name', 'x', 'yield_servings', 1,
  'photo', json_build_object('path', %L, 'thumb_path', %L, 'width', 10, 'height', 10))::jsonb, %L::jsonb)$$,
  :'ws_a', :'r_new', :'ws_b' || '/' || :'r_new' || '-' || :'p1' || '.webp', :'ws_b' || '/' || :'r_new' || '-' || :'p1' || '-thumb.webp',
  current_setting('app.ings')), '23514', 'The photo is not valid.', 'a real file in another workspace is refused with the generic error');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'id', %L, 'name', 'x', 'yield_servings', 1,
  'photo', json_build_object('path', %L, 'thumb_path', %L, 'width', 10, 'height', 10))::jsonb, %L::jsonb)$$,
  :'ws_a', :'r_new', :'ws_b' || '/' || :'r_new' || '-' || :'p2' || '.webp', :'ws_b' || '/' || :'r_new' || '-' || :'p2' || '-thumb.webp',
  current_setting('app.ings')), '23514', 'The photo is not valid.', 'and a missing file there gives the identical error');
select tests.act_as(:'a1');
select is((select count(*)::int from storage.objects where bucket_id = 'recipe-photos'), 2, 'a shared client reads the recipe photo');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('recipe-photos', %L)$$,
  :'ws_a' || '/' || :'r1' || '-' || :'p2' || '.webp'), '42501', null, 'a client cannot upload a coach recipe photo');
select ok(not public.can_access_recipe_photo(:'ws_a' || '/' || :'r1' || '-' || :'p1' || '.webp', true), 'nor delete one');
select lives_ok(format($$insert into storage.objects (bucket_id, name) values ('recipe-photos', %L)$$,
  :'ws_a' || '/' || :'ra1' || '-' || :'p1' || '.webp'), 'A1 uploads a photo for their own recipe');
select lives_ok(format($$insert into storage.objects (bucket_id, name) values ('recipe-photos', %L)$$,
  :'ws_a' || '/' || :'r_orphan' || '-' || :'p1' || '.webp'), 'A1 uploads a photo before saving a new recipe');
select tests.act_as(:'a2');
select is((select count(*)::int from storage.objects where bucket_id = 'recipe-photos'), 0, 'an unshared client reads no recipe photo');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('recipe-photos', %L)$$,
  :'ws_a' || '/' || :'ra1' || '-' || :'p2' || '.webp'), '42501', null, 'A2 cannot upload to A1''s recipe');
select tests.act_as(:'coach_a');
select is((select count(*)::int from storage.objects where bucket_id = 'recipe-photos'), 4, 'the coach reads every recipe photo of the workspace');
select ok(not public.can_access_recipe_photo(:'ws_a' || '/' || :'ra1' || '-' || :'p1' || '.webp', true), 'but cannot delete a client''s recipe photo');
select ok(not public.can_access_recipe_photo(:'ws_b' || '/' || :'r1' || '-' || :'p1' || '.webp', false), 'a recipe id under another workspace folder is refused');
select ok(not public.can_access_recipe_photo('../' || :'r1' || '.webp', false), 'a malformed name is never readable');
select tests.act_as(:'coach_b');
select is((select count(*)::int from storage.objects where bucket_id = 'recipe-photos' and name like :'ws_a' || '/%'), 0, 'coach B reads no photo of workspace A');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('recipe-photos', %L)$$,
  :'ws_a' || '/' || :'r_photo' || '-' || :'p1' || '.webp'), '42501', null, 'coach B cannot upload into workspace A');
select tests.act_as(:'b1');
select is((select count(*)::int from storage.objects where bucket_id = 'recipe-photos'), 0, 'client B1 reads no photo of workspace A');

-- ---------------------------------------------------------------------------------------------------------------
-- Removing a share (and a client): the recipe goes, logged items stay.
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'coach_a');
select is(public.unshare_recipe(:'r1', array[:'a1']::uuid[]), 1, 'coach A removes the share');
select tests.act_as(:'a1');
select is((select count(*)::int from public.recipes where id = :'r1'), 0, 'the recipe is hidden again');
select is((select count(*)::int from public.recipe_versions where recipe_id = :'r1'), 0, 'with its versions');
select ok(not public.can_access_recipe_photo(:'ws_a' || '/' || :'r1' || '-' || :'p1' || '.webp', false), 'and its photo');
select is((select grams::text || '/' || kcal::text || '/' || recipe_version_id::text from public.meal_items where id = :'item1'),
  '200.0/255/' || :'r1v2', 'the logged item stays exactly as it was');
select is((select calories from public.meals where id = :'m1'), (select sum(kcal) from public.meal_items where meal_id = :'m1'), 'and so does the meal total');
select throws_ok(format($$select public.add_meal_items(%L, jsonb_build_array(jsonb_build_object('recipe_version_id', %L, 'serving_label', '1 serving', 'quantity', 1)))$$,
  :'m1', :'r1v2'), '42501', null, 'it cannot be logged again');
select lives_ok(format($$select public.update_meal_item(%L, 1.5)$$, :'item1'), 'the client can still fix the amount of the logged item');

-- A removed client loses access even with a share row.
reset role;
delete from public.workspace_members where workspace_id = :'ws_a' and user_id = :'a3';
select tests.act_as(:'a3');
select is((select count(*)::int from public.recipes), 0, 'a removed client sees no recipe');
select tests.act_as(:'coach_a');
select throws_ok(format($$select public.share_recipe(%L, array[%L]::uuid[])$$, :'r1', :'a3'), '42501', null, 'a removed client cannot be shared with');
select is(public.unshare_recipe(:'r1', array[:'a3']::uuid[]), 1, 'but their old share can be removed');

-- Deleting a recipe hides it from shared clients; logged items stay.
select is(public.share_recipe(:'r1', array[:'a1']::uuid[]), 1, 'shared again');
select lives_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'id', %L, 'delete', true)::jsonb, null)$$, :'ws_a', :'r1'),
  'coach A deletes the recipe');
select throws_ok(format($$select public.share_recipe(%L, array[%L]::uuid[])$$, :'r1', :'a2'), '42501', null, 'a deleted recipe cannot be shared');
select is((select count(*)::int from public.recipes where id = :'r1'), 1, 'the coach still sees a deleted recipe');
select tests.act_as(:'a1');
select is((select count(*)::int from public.recipes where id = :'r1'), 0, 'a shared client no longer sees a deleted recipe');
select is((select count(*)::int from public.meal_items where id = :'item1'), 1, 'the logged item stays');

-- ---------------------------------------------------------------------------------------------------------------
-- Versions never change
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'coach_a');
select throws_ok(format($$update public.recipe_versions set kcal = 1 where id = %L$$, :'r1v1'), '42501', null, 'a coach cannot update a version');
select throws_ok(format($$insert into public.recipe_shares (recipe_id, workspace_id, client_id) values (%L, %L, %L)$$, :'r1', :'ws_a', :'a2'),
  '42501', null, 'no direct insert of a share');
reset role;
select throws_ok(format($$update public.recipe_versions set kcal = 1 where id = %L$$, :'r1v1'), '42501', null,
  'a version cannot be updated, not even by the owner role');
select throws_ok(format($$delete from public.recipe_versions where id = %L$$, :'r1v1'), '42501', null, 'nor deleted directly');
select throws_ok(format($$delete from public.recipes where id = %L$$, :'r1'), '23503', null,
  'a recipe whose version was logged cannot be hard-deleted');
select is((select kcal from public.recipe_versions where id = :'r1v1'), 255::numeric, 'the first version is unchanged');

-- ---------------------------------------------------------------------------------------------------------------
-- Categories and prep/cook minutes
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'coach_a');
select (public.save_recipe(json_build_object('workspace_id', :'ws_a', 'name', 'Veg bowl', 'yield_servings', 2,
  'categories', json_build_array('vegetarian', 'vegetarian'), 'prep_minutes', 10, 'cook_minutes', 25)::jsonb,
  current_setting('app.ings')::jsonb)) ->> 'recipe_id' as rcat \gset
select is((select categories::text || prep_minutes || ':' || cook_minutes from public.recipes where id = :'rcat'), '{vegetarian}10:25',
  'categories (deduplicated) and minutes round-trip');
select is((select categories::text from public.recipes where id = :'r1'), '{}', 'a recipe saved without categories has none');
select is((public.save_recipe(json_build_object('workspace_id', :'ws_a', 'name', 'Meal times', 'yield_servings', 1,
  'categories', json_build_array('breakfast', 'lunch', 'dinner', 'snack', 'vegetarian', 'vegan', 'keto', 'gluten_free', 'dairy_free', 'chicken', 'turkey', 'beef'))::jsonb,
  current_setting('app.ings')::jsonb)) ? 'recipe_id', true, 'meal, diet and protein categories are accepted, 12 at most');
select is((select categories::text from public.recipes where name = 'Meal times' and workspace_id = :'ws_a'),
  '{beef,breakfast,chicken,dairy_free,dinner,gluten_free,keto,lunch,snack,turkey,vegan,vegetarian}', 'all twelve are stored');
select is((public.save_recipe(json_build_object('workspace_id', :'ws_a', 'name', 'Dish types', 'yield_servings', 1,
  'categories', json_build_array('fish', 'eggs', 'soup', 'salad', 'pasta', 'bowl', 'wraps', 'tacos', 'burgers', 'pizza', 'shakes', 'desserts'))::jsonb,
  current_setting('app.ings')::jsonb)) ? 'recipe_id', true, 'eggs and every dish type are accepted');
select is((select categories::text from public.recipes where name = 'Dish types' and workspace_id = :'ws_a'),
  '{bowl,burgers,desserts,eggs,fish,pasta,pizza,salad,shakes,soup,tacos,wraps}', 'the dish types are stored');
-- The 20 values added on 24 Dec 2026, through save_recipe and in the table.
select is((public.save_recipe(json_build_object('workspace_id', :'ws_a', 'name', 'New lists 1', 'yield_servings', 1,
  'categories', json_build_array('brunch', 'pre_workout', 'post_workout', 'pork', 'lamb', 'shrimp_seafood', 'paneer', 'tofu_soy', 'lentils_beans', 'yogurt_dairy', 'protein_powder', 'nuts_seeds'))::jsonb,
  current_setting('app.ings')::jsonb)) ? 'recipe_id', true, 'the new meals and protein sources are accepted');
select is((select categories::text from public.recipes where name = 'New lists 1' and workspace_id = :'ws_a'),
  '{brunch,lamb,lentils_beans,nuts_seeds,paneer,pork,post_workout,pre_workout,protein_powder,shrimp_seafood,tofu_soy,yogurt_dairy}', 'the new meals and protein sources are stored');
select is((public.save_recipe(json_build_object('workspace_id', :'ws_a', 'name', 'New lists 2', 'yield_servings', 1,
  'categories', json_build_array('sandwich', 'curry', 'stir_fry', 'rice_dishes', 'oats_porridge', 'eggs_omelettes', 'smoothies', 'baked_goods'))::jsonb,
  current_setting('app.ings')::jsonb)) ? 'recipe_id', true, 'the new dish types are accepted');
select is((select categories::text from public.recipes where name = 'New lists 2' and workspace_id = :'ws_a'),
  '{baked_goods,curry,eggs_omelettes,oats_porridge,rice_dishes,sandwich,smoothies,stir_fry}', 'the new dish types are stored');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'name', 'x', 'yield_servings', 1,
  'categories', json_build_array('breakfast', 'lunch', 'dinner', 'snack', 'vegetarian', 'vegan', 'keto', 'gluten_free', 'dairy_free', 'chicken', 'turkey', 'beef', 'fish'))::jsonb,
  current_setting('app.ings')::jsonb)$$, :'ws_a'), '22023', null, 'more than 12 categories are refused');
select public.save_recipe(json_build_object('workspace_id', :'ws_a', 'id', :'rcat', 'name', 'Veg bowl', 'yield_servings', 2)::jsonb,
  current_setting('app.ings')::jsonb);
select is((select categories::text || prep_minutes || ':' || cook_minutes from public.recipes where id = :'rcat'), '{vegetarian}10:25',
  'leaving them out of a save keeps them');
select public.save_recipe(json_build_object('workspace_id', :'ws_a', 'id', :'rcat', 'name', 'Veg bowl', 'yield_servings', 2,
  'categories', '[]'::json, 'prep_minutes', null, 'cook_minutes', 0)::jsonb, current_setting('app.ings')::jsonb);
select is((select categories::text || coalesce(prep_minutes::text, 'null') || ':' || cook_minutes from public.recipes where id = :'rcat'), '{}null:0',
  'empty list clears categories, null clears prep, 0 is allowed');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'name', 'x', 'yield_servings', 1,
  'categories', json_build_array('venison'))::jsonb, current_setting('app.ings')::jsonb)$$, :'ws_a'), '22023', null, 'an unknown category is refused');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'name', 'x', 'yield_servings', 1,
  'categories', json_build_array('gluten-free'))::jsonb, current_setting('app.ings')::jsonb)$$, :'ws_a'), '22023', null, 'a label spelling is not a category');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'name', 'x', 'yield_servings', 1,
  'categories', 'vegetarian')::jsonb, current_setting('app.ings')::jsonb)$$, :'ws_a'), '22023', null, 'categories must be a list');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'name', 'x', 'yield_servings', 1,
  'prep_minutes', -1)::jsonb, current_setting('app.ings')::jsonb)$$, :'ws_a'), '22023', null, 'negative prep minutes are refused');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'name', 'x', 'yield_servings', 1,
  'cook_minutes', 1441)::jsonb, current_setting('app.ings')::jsonb)$$, :'ws_a'), '22023', null, 'cook minutes over 1440 are refused');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'name', 'x', 'yield_servings', 1,
  'cook_minutes', 1.5)::jsonb, current_setting('app.ings')::jsonb)$$, :'ws_a'), '22023', null, 'part minutes are refused');
reset role;
select throws_ok(format($$update public.recipes set categories = array['breakfast', 'lunch', 'dinner', 'snack', 'vegetarian', 'vegan', 'keto', 'gluten_free', 'dairy_free', 'chicken', 'turkey', 'beef', 'fish'] where id = %L$$, :'rcat'),
  '23514', null, 'the table refuses more than 12 categories');
select throws_ok(format($$update public.recipes set categories = array['venison'] where id = %L$$, :'rcat'), '23514', null,
  'the table refuses an unknown category');
select throws_ok(format($$update public.recipes set prep_minutes = -1 where id = %L$$, :'rcat'), '23514', null, 'the table refuses negative minutes');
select tests.act_as(:'coach_a');
select public.save_recipe(json_build_object('workspace_id', :'ws_a', 'id', :'rcat', 'name', 'Veg bowl', 'yield_servings', 2,
  'categories', json_build_array('vegetarian'), 'prep_minutes', 5)::jsonb, current_setting('app.ings')::jsonb);
select public.share_recipe(:'rcat', array[:'a1']::uuid[]);
select tests.act_as(:'a1');
select is((select categories::text || prep_minutes from public.recipes where id = :'rcat'), '{vegetarian}5', 'a shared client sees the categories');
select tests.act_as(:'a2');
select is((select count(*)::int from public.recipes where id = :'rcat'), 0, 'a client it is not shared with sees nothing');
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.recipes where id = :'rcat'), 0, 'another workspace sees nothing');
select tests.act_as(:'b1');
select is((select count(*)::int from public.recipes where categories <> '{}'), 0, 'nor does a client of another workspace');
reset role;

-- ---------------------------------------------------------------------------------------------------------------
-- Description (optional, up to 500 characters; same RLS as the rest of the recipe)
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'coach_a');
select (public.save_recipe(json_build_object('workspace_id', :'ws_a', 'name', 'Dal bowl', 'yield_servings', 2,
  'description', '  Warm lentils with rice.  ')::jsonb, current_setting('app.ings')::jsonb)) ->> 'recipe_id' as rdesc \gset
select is((select description from public.recipes where id = :'rdesc'), 'Warm lentils with rice.', 'a coach saves a trimmed description');
select is((select description from public.recipes where id = :'rcat'), null, 'a recipe saved without one has none');
select lives_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'id', %L, 'name', 'Dal bowl', 'yield_servings', 2,
  'description', repeat('d', 500))::jsonb, current_setting('app.ings')::jsonb)$$, :'ws_a', :'rdesc'), '500 characters are allowed');
select is((select char_length(description) from public.recipes where id = :'rdesc'), 500, 'and saved');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'id', %L, 'name', 'Dal bowl', 'yield_servings', 2,
  'description', repeat('d', 501))::jsonb, current_setting('app.ings')::jsonb)$$, :'ws_a', :'rdesc'), '22023', null, '501 characters are refused');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'id', %L, 'name', 'Dal bowl', 'yield_servings', 2,
  'description', 5)::jsonb, current_setting('app.ings')::jsonb)$$, :'ws_a', :'rdesc'), '22023', null, 'a non-text description is refused');
select public.save_recipe(json_build_object('workspace_id', :'ws_a', 'id', :'rdesc', 'name', 'Dal bowl', 'yield_servings', 2,
  'description', 'Warm lentils with rice.')::jsonb, current_setting('app.ings')::jsonb);
select public.save_recipe(json_build_object('workspace_id', :'ws_a', 'id', :'rdesc', 'name', 'Dal bowl', 'yield_servings', 2)::jsonb,
  current_setting('app.ings')::jsonb);
select is((select description from public.recipes where id = :'rdesc'), 'Warm lentils with rice.', 'leaving it out keeps the description');
reset role;
select throws_ok(format($$update public.recipes set description = repeat('d', 501) where id = %L$$, :'rdesc'), '23514', null,
  'the table refuses more than 500 characters');
select throws_ok(format($$update public.recipes set description = '' where id = %L$$, :'rdesc'), '23514', null,
  'the table stores no blank description');
select tests.act_as(:'coach_a');
select public.share_recipe(:'rdesc', array[:'a1']::uuid[]);
select tests.act_as(:'a1');
select is((select description from public.recipes where id = :'rdesc'), 'Warm lentils with rice.', 'a shared client reads the description');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'id', %L, 'name', 'Dal bowl', 'yield_servings', 2,
  'description', 'hack')::jsonb, current_setting('app.ings')::jsonb)$$, :'ws_a', :'rdesc'), '42501', null, 'a client cannot change a coach description');
select throws_ok(format($$update public.recipes set description = 'hack' where id = %L$$, :'rdesc'), '42501', null,
  'a client cannot write the column directly');
select tests.act_as(:'a2');
select is((select count(*)::int from public.recipes where description is not null), 0, 'an unshared client reads no description');
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.recipes where id = :'rdesc'), 0, 'another workspace''s coach reads nothing');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'id', %L, 'name', 'Dal bowl', 'yield_servings', 2,
  'description', 'hack')::jsonb, current_setting('app.ings')::jsonb)$$, :'ws_a', :'rdesc'), '42501', null, 'nor writes it');
select tests.act_as(:'b1');
select is((select count(*)::int from public.recipes where id = :'rdesc'), 0, 'nor does a client of another workspace');
reset role;
select is((select description from public.recipes where id = :'rdesc'), 'Warm lentils with rice.', 'the description is unchanged');

select * from finish();
rollback;
