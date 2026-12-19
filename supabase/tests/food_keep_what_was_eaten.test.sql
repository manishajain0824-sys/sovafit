begin;
select plan(33);

-- 20261219900000_food_keep_what_was_eaten.sql
select tests.create_user('fk-coach@t.local', 'Coach') as coach \gset
select tests.create_user('fk-c1@t.local', 'Client 1') as c1 \gset
select tests.create_user('fk-c2@t.local', 'Client 2') as c2 \gset
select tests.create_workspace('FK', :'coach') as ws \gset
select tests.add_client(:'ws', :'c1');
select tests.add_client(:'ws', :'c2');

-- Structure
select has_column('public', 'meals', 'meal_type', 'meals has meal_type');
select has_column('public', 'meals', 'sugar_g', 'meals keep sugar');
select has_column('public', 'meal_items', 'sodium_mg', 'items keep sodium');
select ok(has_column_privilege('authenticated', 'public.meals', 'meal_type', 'insert')
  and has_column_privilege('authenticated', 'public.meals', 'meal_type', 'update'), 'a client can set meal_type');
select ok(not has_column_privilege('authenticated', 'public.meals', 'sugar_g', 'update')
  and not has_column_privilege('authenticated', 'public.meals', 'sodium_mg', 'insert')
  and not has_column_privilege('authenticated', 'public.meal_items', 'sugar_g', 'insert'), 'the totals and item numbers are not client-writable');
select ok(not has_function_privilege('authenticated', 'private.meal_type_for_minutes(integer)', 'execute'), 'helpers are not callable by clients');
select ok(not has_function_privilege('authenticated', 'private.food_step2_backfill()', 'execute') and not has_function_privilege('anon', 'private.food_step2_backfill()', 'execute')
  and not has_function_privilege('service_role', 'private.food_step2_backfill()', 'execute'), 'clients cannot run the one-time backfill');

-- meal_type rule (04-11 breakfast, 11-15 lunch, 15-17 snack, 17-22 dinner, else snack)
select is(array(select private.meal_type_for_minutes(m) from unnest(array[239, 240, 659, 660, 899, 900, 1019, 1020, 1319, 1320]) m),
  array['snack', 'breakfast', 'breakfast', 'lunch', 'lunch', 'snack', 'snack', 'dinner', 'dinner', 'snack'], 'the 11:00 rule at every edge');
select is(private.local_minutes('2026-11-19 05:30:00+00', 'Asia/Kolkata'), 11 * 60, '05:30 UTC is 11:00 in India');
select is(private.local_minutes('2026-11-19 05:30:00+00', 'Not/AZone'), null, 'an unknown zone gives null, not an error');

-- Custom food checks (new versions only; sources are exempt)
select tests.act_as(:'c1');
select lives_ok(format($$select public.save_custom_food(json_build_object('workspace_id', %L, 'name', 'Oats mix', 'kcal', 380,
  'protein', 12, 'carbs', 60, 'fat', 8, 'sugar', 10, 'sat_fat', 2)::jsonb)$$, :'ws'), 'a possible food saves');
select throws_ok(format($$select public.save_custom_food(json_build_object('workspace_id', %L, 'name', 'Too much', 'kcal', 900,
  'protein', 50, 'carbs', 40, 'fat', 30)::jsonb)$$, :'ws'), '23514', null, 'protein + carbs + fat over 100 g is refused');
select throws_ok(format($$select public.save_custom_food(json_build_object('workspace_id', %L, 'name', 'Odd fat', 'kcal', 200,
  'protein', 5, 'carbs', 20, 'fat', 5, 'sat_fat', 6)::jsonb)$$, :'ws'), '23514', null, 'saturated fat over the fat is refused');
select throws_ok(format($$select public.save_custom_food(json_build_object('workspace_id', %L, 'name', 'Odd sugar', 'kcal', 200,
  'protein', 5, 'carbs', 20, 'fat', 5, 'sugar', 21)::jsonb)$$, :'ws'), '23514', null, 'sugar over the carbs is refused');
select lives_ok(format($$select public.save_custom_food(json_build_object('workspace_id', %L, 'name', 'Blank micros', 'kcal', 200,
  'protein', 5, 'carbs', 20, 'fat', 5)::jsonb)$$, :'ws'), 'unknown sugar and saturated fat are not checked');
reset role;
select lives_ok($$with f as (insert into public.foods (kind, source_id, name) values ('usda', 'fk-1', 'Source food') returning id)
  insert into public.food_versions (food_id, name, kcal, protein_g, carbs_g, fat_g, sugar_g, sat_fat_g)
  select id, 'Source food', 500, 60, 50, 20, 60, 30 from f$$, 'a USDA / OFF source version is exempt');

-- Items take sugar, sat fat and sodium from the version; meals sum them; unknown stays unknown
reset role;
select set_config('app.ver', (select current_version_id::text from public.foods where name = 'Oats mix'), true);
select set_config('app.ver0', (select current_version_id::text from public.foods where name = 'Blank micros'), true);
insert into public.food_versions (food_id, name, kcal, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sat_fat_g, sodium_mg)
  select food_id, 'Salty', 100, 5, 10, 2, 1, 4, 1, 400 from public.food_versions where id = current_setting('app.ver')::uuid;
insert into public.meals (id, workspace_id, client_id, eaten_at, eaten_on, name, calories)
  values ('00000000-0000-4000-8000-0000000000a1', :'ws', :'c1', '2026-11-19 07:00:00+00', '2026-11-19', 'Test', 0);
insert into public.meal_items (meal_id, workspace_id, client_id, food_version_id, name, serving_label, quantity, grams, kcal, protein_g, carbs_g, fat_g, fiber_g)
  values ('00000000-0000-4000-8000-0000000000a1', :'ws', :'c1', current_setting('app.ver')::uuid, 'Oats mix', '100 g', 2, 200, 760, 24, 120, 16, 0);
select is((select sugar_g from public.meal_items where meal_id = '00000000-0000-4000-8000-0000000000a1'), 20.0, 'item sugar = version x grams');
select is((select sat_fat_g from public.meals where id = '00000000-0000-4000-8000-0000000000a1'), 4.0, 'meal saturated fat = item sum');
insert into public.meal_items (meal_id, workspace_id, client_id, food_version_id, name, serving_label, quantity, grams, kcal, protein_g, carbs_g, fat_g, fiber_g)
  values ('00000000-0000-4000-8000-0000000000a1', :'ws', :'c1', current_setting('app.ver0')::uuid, 'Blank micros', '100 g', 1, 100, 200, 5, 20, 5, 0);
select is((select sodium_mg from public.meal_items where name = 'Blank micros'), null, 'a food with no sodium listed keeps sodium unknown on the item');
select is((select sugar_g from public.meals where id = '00000000-0000-4000-8000-0000000000a1'), 20.0, 'unknown items do not count as 0 and do not hide the known sum');
update public.meal_items set grams = 100 where name = 'Oats mix';
select is((select sugar_g from public.meal_items where name = 'Oats mix'), 10.0, 'changing the grams recomputes the item numbers');
select is((select sugar_g from public.meals where id = '00000000-0000-4000-8000-0000000000a1'), 10.0, 'and the meal total');

-- A client cannot write the totals
select tests.act_as(:'c1');
select throws_ok($$update public.meals set sugar_g = 99 where id = '00000000-0000-4000-8000-0000000000a1'$$, '42501', null, 'a client cannot set the sugar total');

-- Deleting every item resets the totals (calories 0, the rest unknown again)
reset role;
delete from public.meal_items where meal_id = '00000000-0000-4000-8000-0000000000a1';
select is((select calories from public.meals where id = '00000000-0000-4000-8000-0000000000a1'), 0::numeric, 'no items: calories back to 0');
select ok((select sugar_g is null and sat_fat_g is null and sodium_mg is null and fiber_g is null
  from public.meals where id = '00000000-0000-4000-8000-0000000000a1'), 'no items: the unknown totals are null again');

-- meal_type CHECK
select throws_ok($$update public.meals set meal_type = 'brunch' where id = '00000000-0000-4000-8000-0000000000a1'$$, '23514', null, 'meal_type accepts only the four meals');
select lives_ok($$update public.meals set meal_type = 'snack' where id = '00000000-0000-4000-8000-0000000000a1'$$, 'and takes a real one');
select tests.act_as(:'c1');
select lives_ok($$update public.meals set meal_type = 'lunch' where id = '00000000-0000-4000-8000-0000000000a1'$$, 'a client can set the meal_type of their own meal');
reset role;

-- The one-time backfill: sets meal_type only when the zone gives the stored day, and never touches updated_at
insert into public.meals (id, workspace_id, client_id, eaten_at, eaten_on, name, calories, updated_at) values
  ('00000000-0000-4000-8000-0000000000b1', :'ws', :'c1', '2026-11-19 07:00:00+00', '2026-11-19', 'Same day', 0, '2026-01-01 00:00:00+00'),
  ('00000000-0000-4000-8000-0000000000b2', :'ws', :'c1', '2026-11-19 07:00:00+00', '2026-11-18', 'Other zone', 0, '2026-01-01 00:00:00+00');
insert into public.meal_items (meal_id, workspace_id, client_id, food_version_id, name, serving_label, quantity, grams, kcal, protein_g, carbs_g, fat_g, fiber_g)
  values ('00000000-0000-4000-8000-0000000000b1', :'ws', :'c1', current_setting('app.ver')::uuid, 'Oats mix', '100 g', 1, 100, 380, 12, 60, 8, 0);
update public.meal_items set sugar_g = null, sat_fat_g = null, sodium_mg = null where meal_id = '00000000-0000-4000-8000-0000000000b1';
update public.meals set meal_type = null, sugar_g = null where id in ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-0000000000b2');
alter table public.meals disable trigger meals_before_write;
update public.meals set updated_at = '2026-01-01 00:00:00+00' where id in ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-0000000000b2');
alter table public.meals enable trigger meals_before_write;
select set_config('app.before', (select string_agg(updated_at::text, ',' order by id) from public.meals where id in ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-0000000000b2')), true);
select private.food_step2_backfill();
select is((select meal_type from public.meals where id = '00000000-0000-4000-8000-0000000000b1'), 'breakfast', 'backfill: 07:00 on the stored day is breakfast');
select is((select meal_type from public.meals where id = '00000000-0000-4000-8000-0000000000b2'), null, 'backfill: a meal whose day does not match the zone stays null');
select is((select sugar_g from public.meals where id = '00000000-0000-4000-8000-0000000000b1'), 10.0, 'backfill: item and meal sugar are filled');
select is((select string_agg(updated_at::text, ',' order by id) from public.meals where id in ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-0000000000b2')),
  current_setting('app.before'), 'backfill: updated_at is unchanged');
select ok((select count(*) = 2 from pg_trigger where tgname in ('meals_before_write', 'meal_items_sum') and tgenabled = 'O'), 'the two triggers are back on');

select * from finish();
rollback;
