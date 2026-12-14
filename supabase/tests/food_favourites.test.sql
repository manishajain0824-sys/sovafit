begin;
select plan(20);

-- Food favourites (20261213900000_food_favourites.sql): owner-only, any readable food, serving checks.
select tests.create_user('ff-coach@t.local', 'Coach') as coach \gset
select tests.create_user('ff-a@t.local', 'Client A') as a \gset
select tests.create_user('ff-b@t.local', 'Client B') as b \gset
select tests.create_workspace('FF', :'coach') as ws \gset
select tests.add_client(:'ws', :'a');
select tests.add_client(:'ws', :'b');
select tests.create_user('ff-o@t.local', 'Outsider') as o \gset
select tests.create_user('ff-ocoach@t.local', 'Other coach') as ocoach \gset
select tests.create_workspace('FF2', :'ocoach') as ws2 \gset
select tests.add_client(:'ws2', :'o');
-- B's private custom food (workspace 1), and the other workspace's coach pantry food.
insert into public.foods (kind, workspace_id, owner_id, owner_role, name) values ('custom', :'ws', :'b', 'client', 'B private') returning id as f_priv \gset
insert into public.foods (kind, workspace_id, owner_id, owner_role, name) values ('custom', :'ws2', :'ocoach', 'coach', 'Other pantry') returning id as f_other \gset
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

select throws_ok(format($$insert into public.food_favourites (user_id, food_id, serving_label, quantity) values (%L, %L, '100 g', 1)$$, :'a', :'f_priv'), '42501', null, 'A cannot favourite B''s private custom food');
select throws_ok(format($$update public.food_favourites set food_id = %L where food_id = %L$$, :'f_priv', :'f_usda'), '42501', null, 'nor point a favourite at it');

select tests.act_as(:'o');
select throws_ok(format($$insert into public.food_favourites (user_id, food_id, serving_label, quantity) values (%L, %L, '100 g', 1)$$, :'o', :'f_priv'), '42501', null, 'a client of another workspace cannot favourite it either');
select is((select count(*)::int from public.food_favourites), 0, 'and reads none of A''s');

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

-- The cap: 500 per person (as the migration owner, then as A).
reset role;
insert into public.foods (kind, source_id, name) select 'usda', 'cap-' || g, 'Cap ' || g from generate_series(1, 500) g;
insert into public.food_favourites (user_id, food_id, serving_label, quantity)
  select :'b', id, '100 g', 1 from public.foods where source_id like 'cap-%';
select tests.act_as(:'b');
select throws_ok(format($$insert into public.food_favourites (user_id, food_id, serving_label, quantity) values (%L, %L, '100 g', 1)$$, :'b', :'f_usda'), '54000', null, 'the 501st favourite is refused');
select lives_ok(format($$insert into public.food_favourites (user_id, food_id, serving_label, quantity) values (%L, (select food_id from public.food_favourites where user_id = %L limit 1), '100 g', 2) on conflict (user_id, food_id) do update set quantity = 2$$, :'b', :'b'), 'saving an existing one again still works at the cap');

select * from finish();
rollback;
