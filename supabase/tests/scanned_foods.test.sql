begin;
select plan(17);

-- Scanned foods (20261222300000_scanned_foods.sql): owner-only, any readable food, 500 cap.
select tests.create_user('sf-coach@t.local', 'Coach') as coach \gset
select tests.create_user('sf-a@t.local', 'Client A') as a \gset
select tests.create_user('sf-b@t.local', 'Client B') as b \gset
select tests.create_workspace('SF', :'coach') as ws \gset
select tests.add_client(:'ws', :'a');
select tests.add_client(:'ws', :'b');
select tests.create_user('sf-o@t.local', 'Outsider') as o \gset
select tests.create_user('sf-ocoach@t.local', 'Other coach') as ocoach \gset
select tests.create_workspace('SF2', :'ocoach') as ws2 \gset
select tests.add_client(:'ws2', :'o');
insert into public.foods (kind, workspace_id, owner_id, owner_role, name) values ('custom', :'ws', :'b', 'client', 'B private') returning id as f_priv \gset
insert into public.foods (kind, source_id, name) values ('off', '5000000000017', 'Scanned off') returning id as f_off \gset
insert into public.foods (kind, source_id, name) values ('usda', 'sf-1', 'Scanned usda') returning id as f_usda \gset

select ok((select relrowsecurity from pg_class where oid = 'public.scanned_foods'::regclass), 'RLS is on');
select ok(not has_table_privilege('anon', 'public.scanned_foods', 'select,insert,update,delete')
  and not has_table_privilege('service_role', 'public.scanned_foods', 'select'), 'anon and service role have no access');

select tests.act_as(:'a');
select lives_ok(format($$insert into public.scanned_foods (user_id, food_id) values (%L, %L)$$, :'a', :'f_off'), 'A keeps a scanned food');
select lives_ok(format($$insert into public.scanned_foods (user_id, food_id) values (%L, %L)$$, :'a', :'f_usda'), 'and another');
select throws_ok(format($$insert into public.scanned_foods (user_id, food_id) values (%L, %L)$$, :'a', :'f_off'), '23505', null, 'one row per food');
select throws_ok(format($$insert into public.scanned_foods (user_id, food_id) values (%L, %L)$$, :'b', :'f_off'), '42501', null, 'A cannot keep one for B');
select lives_ok($$update public.scanned_foods set created_at = now()$$, 'a re-scan bumps the time');
select is((select count(*)::int from public.scanned_foods), 2, 'A reads both');
select throws_ok(format($$insert into public.scanned_foods (user_id, food_id) values (%L, %L)$$, :'a', :'f_priv'), '42501', null, 'A cannot keep B''s private food');

select tests.act_as(:'o');
select throws_ok(format($$insert into public.scanned_foods (user_id, food_id) values (%L, %L)$$, :'o', :'f_priv'), '42501', null, 'a client of another workspace cannot keep it either');
select is((select count(*)::int from public.scanned_foods), 0, 'and reads none of A''s');

select tests.act_as(:'b');
select is((select count(*)::int from public.scanned_foods), 0, 'B sees none of A''s');
with d as (delete from public.scanned_foods returning 1)
select is((select count(*)::int from d), 0, 'B cannot delete A''s');

select tests.act_as(:'coach');
select is((select count(*)::int from public.scanned_foods), 0, 'the coach sees none');

select tests.act_as(:'a');
with d as (delete from public.scanned_foods returning 1)
select is((select count(*)::int from d), 2, 'A removes hers');

-- The cap: 500 per person (as the migration owner, then as B).
reset role;
insert into public.foods (kind, source_id, name) select 'usda', 'sfcap-' || g, 'Cap ' || g from generate_series(1, 500) g;
insert into public.scanned_foods (user_id, food_id) select :'b', id from public.foods where source_id like 'sfcap-%';
select tests.act_as(:'b');
select throws_ok(format($$insert into public.scanned_foods (user_id, food_id) values (%L, %L)$$, :'b', :'f_usda'), '54000', null, 'the 501st scanned food is refused');
select lives_ok(format($$update public.scanned_foods set created_at = now() where user_id = %L$$, :'b'), 'a kept food can still be re-scanned at the cap');

select * from finish();
rollback;
