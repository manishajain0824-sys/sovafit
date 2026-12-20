begin;
select plan(23);

-- Saved serving per person and food (20261220700000_user_food_servings.sql): owner-only; logging accepts the caller's own label.
select tests.create_user('ufs-coach@t.local', 'Coach') as coach \gset
select tests.create_user('ufs-a@t.local', 'Client A') as a \gset
select tests.create_user('ufs-b@t.local', 'Client B') as b \gset
select tests.create_workspace('UFS', :'coach') as ws \gset
select tests.add_client(:'ws', :'a');
select tests.add_client(:'ws', :'b');
select tests.create_user('ufs-o@t.local', 'Outsider') as o \gset
select tests.create_user('ufs-ocoach@t.local', 'Other coach') as ocoach \gset
select tests.create_workspace('UFS2', :'ocoach') as ws2 \gset
select tests.add_client(:'ws2', :'o');
insert into public.foods (kind, workspace_id, owner_id, owner_role, name) values ('custom', :'ws', :'b', 'client', 'B private') returning id as f_priv \gset
insert into public.foods (kind, source_id, name) values ('off', 'ufs-1', 'Milk Bikis') returning id as f_off \gset
insert into public.food_versions (food_id, name, kcal, protein_g, carbs_g, fat_g, servings) values (:'f_off', 'Milk Bikis', 500, 7, 75, 18, '[]'::jsonb) returning id as v_off \gset
update public.foods set current_version_id = :'v_off' where id = :'f_off';
insert into public.foods (kind, source_id, name) values ('usda', 'ufs-2', 'Other usda') returning id as f_usda \gset

select ok((select relrowsecurity from pg_class where oid = 'public.user_food_servings'::regclass), 'RLS is on');
select ok(not has_table_privilege('anon', 'public.user_food_servings', 'select,insert,update,delete')
  and not has_table_privilege('service_role', 'public.user_food_servings', 'select'), 'anon and service role have no access');

select tests.act_as(:'a');
select gen_random_uuid() as m1, gen_random_uuid() as m2, gen_random_uuid() as m3 \gset
select throws_ok(format($$select public.add_food_to_new_meal(%L, %L, now(), current_date, json_build_array(json_build_object('food_version_id', %L, 'serving_label', 'Packet (34 g)', 'quantity', 1))::jsonb)$$, :'m1', :'ws', :'v_off'), '22023', null, 'before saving, the label is refused');
select lives_ok(format($$insert into public.user_food_servings (user_id, food_id, label, grams) values (%L, %L, 'Packet (34 g)', 34)$$, :'a', :'f_off'), 'A saves a packet serving');
select lives_ok(format($$select public.add_food_to_new_meal(%L, %L, now(), current_date, json_build_array(json_build_object('food_version_id', %L, 'serving_label', 'Packet (34 g)', 'quantity', 1))::jsonb)$$, :'m1', :'ws', :'v_off'), 'after saving, the label logs');
select is((select kcal from public.meal_items where meal_id = :'m1'), 170::numeric, '1 packet of 34 g at 500 kcal/100 g logs 170 kcal');
select lives_ok(format($$select public.add_meal_items(%L, json_build_array(json_build_object('food_version_id', %L, 'serving_label', 'packet (34 g)', 'quantity', 2))::jsonb)$$, :'m1', :'v_off'), 'the label matches without case');
select is((select max(grams) from public.meal_items where meal_id = :'m1'), 68.0, 'and the amount multiplies');
select throws_ok(format($$insert into public.user_food_servings (user_id, food_id, label, grams) values (%L, %L, 'x', 34)$$, :'a', :'f_off'), '23505', null, 'one saved serving per food');
select throws_ok(format($$insert into public.user_food_servings (user_id, food_id, label, grams) values (%L, %L, 'x', 0)$$, :'a', :'f_usda'), '23514', null, 'weight must be above 0');
select throws_ok(format($$insert into public.user_food_servings (user_id, food_id, label, grams) values (%L, %L, 'x', 5)$$, :'b', :'f_off'), '42501', null, 'A cannot save one for B');
select throws_ok(format($$insert into public.user_food_servings (user_id, food_id, label, grams) values (%L, %L, 'x', 5)$$, :'a', :'f_priv'), '42501', null, 'A cannot save one on B''s private food');

select throws_ok(format($$update public.user_food_servings set user_id = %L$$, :'b'), '42501', null, 'A cannot hand a row to B (update with-check)');
select throws_ok(format($$update public.user_food_servings set food_id = %L$$, :'f_priv'), '42501', null, 'nor point it at B''s private food');

select tests.act_as(:'b');
select is((select count(*)::int from public.user_food_servings), 0, 'B sees none of A''s');
select throws_ok(format($$select public.add_food_to_new_meal(%L, %L, now(), current_date, json_build_array(json_build_object('food_version_id', %L, 'serving_label', 'Packet (34 g)', 'quantity', 1))::jsonb)$$, :'m2', :'ws', :'v_off'), '22023', null, 'and A''s label does not work for B');
with u as (update public.user_food_servings set grams = 1 returning 1)
select is((select count(*)::int from u), 0, 'B cannot change A''s');
with d as (delete from public.user_food_servings returning 1)
select is((select count(*)::int from d), 0, 'B cannot delete A''s');

select tests.act_as(:'o');
select is((select count(*)::int from public.user_food_servings), 0, 'a client of another workspace sees none');

select tests.act_as(:'coach');
select is((select count(*)::int from public.user_food_servings), 0, 'the coach sees none');

-- The cap: 500 per person (filled as the migration owner, then B tries a 501st).
reset role;
insert into public.foods (kind, source_id, name) select 'usda', 'cap-' || g, 'Cap ' || g from generate_series(1, 500) g;
insert into public.user_food_servings (user_id, food_id, label, grams)
  select :'b', id, 'Packet (5 g)', 5 from public.foods where source_id like 'cap-%';
select tests.act_as(:'b');
select throws_ok(format($$insert into public.user_food_servings (user_id, food_id, label, grams) values (%L, %L, 'Packet (5 g)', 5)$$, :'b', :'f_off'), '54000', null, 'the 501st saved serving is refused');
select lives_ok(format($$insert into public.user_food_servings (user_id, food_id, label, grams) values (%L, (select food_id from public.user_food_servings where user_id = %L limit 1), 'Packet (6 g)', 6) on conflict (user_id, food_id) do update set grams = 6, label = 'Packet (6 g)'$$, :'b', :'b'), 'changing an existing one still works at the cap');
select is((select count(*)::int from public.user_food_servings), 500, 'B holds exactly 500');

select * from finish();
rollback;
