begin;
select plan(14);

-- Food favourites (20261213900000_food_favourites.sql): owner-only, any readable food, serving checks.
select tests.create_user('ff-coach@t.local', 'Coach') as coach \gset
select tests.create_user('ff-a@t.local', 'Client A') as a \gset
select tests.create_user('ff-b@t.local', 'Client B') as b \gset
select tests.create_workspace('FF', :'coach') as ws \gset
select tests.add_client(:'ws', :'a');
select tests.add_client(:'ws', :'b');
insert into public.foods (kind, source_id, name) values ('usda', 'ff-1', 'Fav usda') returning id as f_usda \gset
insert into public.foods (kind, source_id, name) values ('ref', 'sov-in:ff-dal', 'Fav ref') returning id as f_ref \gset

select ok((select relrowsecurity from pg_class where oid = 'public.food_favourites'::regclass), 'RLS is on');
select ok(not has_table_privilege('anon', 'public.food_favourites', 'select,insert,update,delete')
  and not has_table_privilege('service_role', 'public.food_favourites', 'select'), 'anon and service role have no access');

select tests.act_as(:'a');
select lives_ok(format($$insert into public.food_favourites (user_id, food_id, serving_label, quantity) values (%L, %L, '100 g', 1.5)$$, :'a', :'f_usda'), 'A favourites a USDA food');
select lives_ok(format($$insert into public.food_favourites (user_id, food_id, serving_label, quantity) values (%L, %L, '1 bowl', 1)$$, :'a', :'f_ref'), 'and a regional food');
select throws_ok(format($$insert into public.food_favourites (user_id, food_id, serving_label, quantity) values (%L, %L, '100 g', 1)$$, :'a', :'f_usda'), '23505', null, 'one favourite per food');
select throws_ok(format($$insert into public.food_favourites (user_id, food_id, serving_label, quantity) values (%L, %L, '100 g', 0)$$, :'a', :'f_usda'), '23514', null, 'amount must be above 0');
select throws_ok(format($$insert into public.food_favourites (user_id, food_id, serving_label, quantity) values (%L, %L, '100 g', 1)$$, :'b', :'f_ref'), '42501', null, 'A cannot save one for B');
select lives_ok($$update public.food_favourites set quantity = 2$$, 'A changes the saved amount');
select is((select count(*)::int from public.food_favourites), 2, 'A reads both');

select tests.act_as(:'b');
select is((select count(*)::int from public.food_favourites), 0, 'B sees none of A''s');
with u as (update public.food_favourites set quantity = 9 returning 1)
select is((select count(*)::int from u), 0, 'B cannot change A''s');
with d as (delete from public.food_favourites returning 1)
select is((select count(*)::int from d), 0, 'B cannot delete A''s');

select tests.act_as(:'coach');
select is((select count(*)::int from public.food_favourites), 0, 'the coach sees none');

select tests.act_as(:'a');
with d as (delete from public.food_favourites returning 1)
select is((select count(*)::int from d), 2, 'A removes hers');

select * from finish();
rollback;
