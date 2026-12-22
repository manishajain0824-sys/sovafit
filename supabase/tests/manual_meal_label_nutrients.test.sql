begin;
select plan(10);

select tests.create_user('ml-coach@t.local', 'Coach ML') as coach \gset
select tests.create_user('ml-a1@t.local', 'Client ML1') as a1 \gset
select tests.create_user('ml-a2@t.local', 'Client ML2') as a2 \gset
select tests.create_user('ml-b1@t.local', 'Client ML3') as b1 \gset
select tests.create_workspace('ML A', :'coach') as ws \gset
select tests.add_client(:'ws', :'a1');
select tests.add_client(:'ws', :'a2');
select tests.create_user('ml-coach2@t.local', 'Coach ML2') as coach2 \gset
select tests.create_workspace('ML B', :'coach2') as ws2 \gset
select tests.add_client(:'ws2', :'b1');
select gen_random_uuid() as m1, gen_random_uuid() as m2, gen_random_uuid() as m3 \gset

select tests.act_as(:'a1');
select lives_ok(format($$insert into public.meals (id, workspace_id, eaten_at, eaten_on, name, calories, protein_g, carbs_g, fat_g, fiber_g, sugar_g, added_sugar_g, sat_fat_g, sodium_mg)
  values (%L, %L, now(), current_date, 'Label meal', 300, 10, 40, 8, 5.5, 12, 7, 2.5, 410)$$, :'m1', :'ws'), 'client inserts a manual meal with the 5 values');
select is((select (fiber_g, sugar_g, added_sugar_g, sat_fat_g, sodium_mg)::text from public.meals where id = :'m1'), '(5.5,12.0,7.0,2.5,410)', 'values kept');
select lives_ok(format($$update public.meals set fiber_g = 6, sugar_g = 9, added_sugar_g = 3, sat_fat_g = 1, sodium_mg = 100 where id = %L$$, :'m1'), 'client updates own manual meal');
select is((select (fiber_g, sugar_g, added_sugar_g, sat_fat_g, sodium_mg)::text from public.meals where id = :'m1'), '(6.0,9.0,3.0,1.0,100)', 'update kept');
select throws_ok(format($$update public.meals set added_sugar_g = 20 where id = %L$$, :'m1'), '23514', null, 'added sugar above sugar refused');
select throws_ok(format($$update public.meals set added_sugar_g = -1 where id = %L$$, :'m1'), '23514', null, 'negative refused');
select lives_ok(format($$update public.meals set sugar_g = null, added_sugar_g = 4 where id = %L$$, :'m1'), 'added sugar alone is fine when sugar is unknown');

-- another client in the same workspace, and another workspace, cannot change it
select tests.act_as(:'a2');
update public.meals set sodium_mg = 9999 where id = :'m1';
select tests.act_as(:'b1');
update public.meals set sodium_mg = 9999 where id = :'m1';
reset role;
select is((select sodium_mg from public.meals where id = :'m1'), 100::numeric, 'other client / workspace cannot edit (RLS)');
select tests.act_as(:'b1');
select throws_ok(format($$insert into public.meals (id, workspace_id, eaten_at, eaten_on, name, calories, protein_g, carbs_g, fat_g, sodium_mg)
  values (%L, %L, now(), current_date, 'x', 1, 0, 0, 0, 5)$$, :'m2', :'ws'), '42501', null, 'cannot insert into another workspace');

-- item-backed meal ignores direct edits
select tests.act_as(:'a1');
select set_config('app.ver', public.save_custom_food(json_build_object('workspace_id', :'ws', 'name', 'ML bread', 'kcal', 250,
  'protein', 8, 'carbs', 45, 'fat', 3, 'servings', json_build_array(json_build_object('label', 'slice', 'grams', 40)))::jsonb)::text, true);
select public.add_food_to_new_meal(:'m3', :'ws', now(), current_date,
  json_build_array(json_build_object('food_version_id', current_setting('app.ver'), 'serving_label', 'slice', 'quantity', 2))::jsonb);
update public.meals set sodium_mg = 5555, fiber_g = 99, sugar_g = 99, added_sugar_g = 50, sat_fat_g = 99 where id = :'m3';
select ok((select sodium_mg is distinct from 5555 and added_sugar_g is null and fiber_g is distinct from 99 and sat_fat_g is distinct from 99 and sugar_g is distinct from 99 from public.meals where id = :'m3'), 'item-backed meal ignores direct edits');
select * from finish();
rollback;
