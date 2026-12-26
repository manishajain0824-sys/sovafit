begin;
select plan(17);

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

-- Retry cap (20261222700000): a retry whose keys all exist is not counted against the 30-item cap.
select gen_random_uuid() as m3, gen_random_uuid() as ka, gen_random_uuid() as kb, gen_random_uuid() as kc,
  gen_random_uuid() as kd, gen_random_uuid() as ke \gset
select public.add_food_to_new_meal(:'m3', :'ws', now(), current_date,
  json_build_array(json_build_object('food_version_id', current_setting('app.ver'), 'serving_label', 'slice', 'quantity', 1))::jsonb);
select public.add_meal_items(:'m3', (select jsonb_agg(json_build_object('food_version_id', current_setting('app.ver'),
  'serving_label', 'slice', 'quantity', 1)) from generate_series(1, 24)));
select set_config('app.batch', json_build_array(
  json_build_object('food_version_id', current_setting('app.ver'), 'serving_label', 'slice', 'quantity', 1, 'client_key', :'ka'),
  json_build_object('food_version_id', current_setting('app.ver'), 'serving_label', 'slice', 'quantity', 1, 'client_key', :'kb'),
  json_build_object('food_version_id', current_setting('app.ver'), 'serving_label', 'slice', 'quantity', 1, 'client_key', :'kc'))::text, true);
select set_config('app.ids', public.add_meal_items(:'m3', current_setting('app.batch')::jsonb)::text, true);
select is((select count(*)::int from public.meal_items where meal_id = :'m3'), 28, 'meal at 28 items');
select is(public.add_meal_items(:'m3', current_setting('app.batch')::jsonb)::text, current_setting('app.ids'),
  'retry of 3 existing keys at 28 returns the same ids');
select is((select count(*)::int from public.meal_items where meal_id = :'m3'), 28, 'and inserts nothing');
select throws_ok(format($$select public.add_meal_items(%L, json_build_array(
  json_build_object('food_version_id', %L, 'serving_label', 'slice', 'quantity', 1, 'client_key', %L),
  json_build_object('food_version_id', %L, 'serving_label', 'slice', 'quantity', 1, 'client_key', %L),
  json_build_object('food_version_id', %L, 'serving_label', 'slice', 'quantity', 1, 'client_key', %L),
  json_build_object('food_version_id', %L, 'serving_label', 'slice', 'quantity', 1, 'client_key', %L),
  json_build_object('food_version_id', %L, 'serving_label', 'slice', 'quantity', 1))::jsonb)$$,
  :'m3', current_setting('app.ver'), :'ka', current_setting('app.ver'), :'kb', current_setting('app.ver'), :'kd',
  current_setting('app.ver'), :'ke', current_setting('app.ver')), '54000', null, '2 existing + 3 new at 28 is refused');
select is((select count(*)::int from public.meal_items where meal_id = :'m3'), 28, 'refusal inserts nothing');

-- Mixed call that fits: 2 existing + 2 new at 28 makes exactly 30.
select lives_ok(format($$select public.add_meal_items(%L, json_build_array(
  json_build_object('food_version_id', %L, 'serving_label', 'slice', 'quantity', 1, 'client_key', %L),
  json_build_object('food_version_id', %L, 'serving_label', 'slice', 'quantity', 1, 'client_key', %L),
  json_build_object('food_version_id', %L, 'serving_label', 'slice', 'quantity', 1, 'client_key', %L),
  json_build_object('food_version_id', %L, 'serving_label', 'slice', 'quantity', 1, 'client_key', %L))::jsonb)$$,
  :'m3', current_setting('app.ver'), :'ka', current_setting('app.ver'), :'kb', current_setting('app.ver'), :'kd',
  current_setting('app.ver'), :'ke'), '2 existing + 2 new at 28 fits (30)');
select is((select count(*)::int from public.meal_items where meal_id = :'m3'), 30, 'and adds exactly the 2 new ones');

-- Rate limit: a retry of keys that all exist costs no turn, so it passes at the limit; a new key is refused (PT429).
reset role;
insert into private.rate_counters (key, window_start, hits)
values (private.rate_counter_key('meal_items:' || :'a1', interval '1 minute'), to_timestamp(floor(extract(epoch from now()) / 60) * 60), 120)
on conflict (key, window_start) do update set hits = 120;
select tests.act_as(:'a1');
select lives_ok(format($$select public.add_meal_items(%L, json_build_array(json_build_object('food_version_id', %L, 'serving_label', 'slice', 'quantity', 1, 'client_key', %L))::jsonb)$$,
  :'m1', current_setting('app.ver'), :'k2'), 'a retry of an existing key passes while rate-limited');
select throws_ok(format($$select public.add_meal_items(%L, json_build_array(json_build_object('food_version_id', %L, 'serving_label', 'slice', 'quantity', 1, 'client_key', gen_random_uuid()))::jsonb)$$,
  :'m1', current_setting('app.ver')), 'PT429', null, 'a new key is refused while rate-limited');

select * from finish();
rollback;
