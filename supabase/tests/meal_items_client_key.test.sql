begin;
select plan(8);

-- Add-food idempotency key (20261213600000_meal_items_client_key.sql). One client, one custom food.
select tests.create_user('ck-coach@t.local', 'Coach CK') as coach \gset
select tests.create_user('ck-a1@t.local', 'Client CK') as a1 \gset
select tests.create_workspace('CK A', :'coach') as ws \gset
select tests.add_client(:'ws', :'a1');
select gen_random_uuid() as m1, gen_random_uuid() as m2, gen_random_uuid() as k1, gen_random_uuid() as k2 \gset

select tests.act_as(:'a1');
select set_config('app.ver', public.save_custom_food(json_build_object('workspace_id', :'ws', 'name', 'CK bread', 'kcal', 250,
  'protein', 8, 'carbs', 45, 'fat', 3, 'servings', json_build_array(json_build_object('label', 'slice', 'grams', 40)))::jsonb)::text, true);

select is(public.add_food_to_new_meal(:'m1', :'ws', now(), current_date,
  json_build_array(json_build_object('food_version_id', current_setting('app.ver'), 'serving_label', 'slice', 'quantity', 2, 'client_key', :'k1'))::jsonb),
  :'m1'::uuid, 'first add with a key makes the meal');
select is((select count(*)::int from public.meal_items where meal_id = :'m1'), 1, 'one item');
select lives_ok(format($$select public.add_food_to_new_meal(%L, %L, now(), current_date, json_build_array(json_build_object('food_version_id', %L, 'serving_label', 'slice', 'quantity', 2, 'client_key', %L))::jsonb)$$,
  :'m1', :'ws', current_setting('app.ver'), :'k1'), 'a repeat with the same key succeeds');
select is((select count(*)::int from public.meal_items where meal_id = :'m1'), 1, 'and adds nothing');
select lives_ok(format($$select public.add_meal_items(%L, json_build_array(json_build_object('food_version_id', %L, 'serving_label', 'slice', 'quantity', 1, 'client_key', %L))::jsonb)$$,
  :'m1', current_setting('app.ver'), :'k2'), 'a new key adds');
select is((select count(*)::int from public.meal_items where meal_id = :'m1'), 2, 'two items now');
select lives_ok(format($$select public.add_meal_items(%L, json_build_array(json_build_object('food_version_id', %L, 'serving_label', 'slice', 'quantity', 1))::jsonb)$$,
  :'m1', current_setting('app.ver')), 'items without a key still add every time');
select throws_ok(format($$select public.add_meal_items(%L, json_build_array(json_build_object('food_version_id', %L, 'serving_label', 'slice', 'quantity', 1, 'client_key', 'nope'))::jsonb)$$,
  :'m1', current_setting('app.ver')), '22023', null, 'a key that is not a uuid is refused');

select * from finish();
rollback;
