begin;
select plan(19);

-- Admin capabilities (20261217700000_admin_role_caps.sql): the table behind the gate is locked and audited, every
-- admin function uses it, and it fails closed. Who passes each function: admin_caps_matrix.test.sql.

-- ---------- Seed: today's rank rule written out ----------

select results_eq($$select role::text, array_agg(cap order by cap) from private.admin_role_caps group by role order by role::text$$,
  $$values
    ('owner', array['admins.manage','audit.read','audit.read_all','billing.money','billing.status','coaches.manage',
      'email.unmasked','health.read','health.run','invites.manage','logs.read','overview.read','people.act','people.move',
      'people.read','people.view_as','two_step.reset']),
    ('readonly', array['billing.money','billing.status','health.read','logs.read','overview.read','people.read']),
    ('support', array['audit.read','billing.money','billing.status','email.unmasked','health.read','health.run',
      'invites.manage','logs.read','overview.read','people.act','people.move','people.read','people.view_as'])$$,
  'each role holds exactly these capabilities');

-- ---------- Nobody but a migration can read or change the table ----------

select ok((select relrowsecurity from pg_class where oid = 'private.admin_role_caps'::regclass), 'RLS is on');
select is((select count(*)::int from pg_policies where schemaname = 'private' and tablename = 'admin_role_caps'), 0, 'no policies');
select ok(not has_table_privilege(r, 'private.admin_role_caps', 'select, insert, update, delete, truncate'),
  r || ' has no privilege on admin_role_caps')
from unnest(array['anon', 'authenticated', 'service_role']) r;
select ok(not exists (
  select 1 from unnest(array['anon', 'authenticated']) r,
    unnest(array['private.admin_require_cap(text)', 'private.admin_require_cap_for(uuid, text)',
      'private.admin_role_has(public.admin_role, text)']) f
  where has_function_privilege(r, f, 'execute')), 'the gate helpers cannot be called directly');

-- ---------- Every change is audited ----------

select is((select count(*)::int from public.admin_audit_log where action = 'admin.caps_changed'), 0, 'the seed writes no rows');
insert into private.admin_role_caps values ('readonly', 'test.thing');
delete from private.admin_role_caps where cap = 'test.thing';
select results_eq($$select admin_id, details ->> 'role', details ->> 'cap', details ->> 'op' from public.admin_audit_log
    where action = 'admin.caps_changed' order by id$$,
  $$values ('00000000-0000-0000-0000-000000000000'::uuid, 'readonly', 'test.thing', 'insert'),
    ('00000000-0000-0000-0000-000000000000'::uuid, 'readonly', 'test.thing', 'delete')$$,
  'an added and a removed capability are both recorded');

-- ---------- Every admin function goes through the table ----------

select is((select coalesce(array_agg(p.proname::text order by 1), '{}') from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname like 'admin\_%' and p.proname <> 'admin_me'
      and has_function_privilege('authenticated', p.oid, 'execute') and p.prosrc not like '%private.admin_require_cap(''%'),
  '{}'::text[], 'every signed-in admin function asks for a capability');
select is((select coalesce(array_agg(p.oid::regprocedure::text), '{}') from pg_proc p
    where p.prosrc ~ 'private\.admin_require(_owner_id)?\s*\('),
  '{}'::text[], 'nothing calls the rank check any more');
select is((select coalesce(array_agg(distinct m[1]), '{}') from pg_proc p,
    lateral regexp_matches(p.prosrc, 'private\.(?:admin_require_cap(?:_for)?|admin_role_has)\([^'')]*''([a-z_.]+)''', 'g') m
    where not exists (select 1 from private.admin_role_caps c where c.role = 'owner' and c.cap = m[1])),
  '{}'::text[], 'no function asks for a capability that does not exist');

-- ---------- Fails closed, and one coach or client gets nothing about another ----------

select tests.create_user('cap-owner@t.local', 'Ola Owner') as owner \gset
insert into public.admin_users (user_id, role) values (:'owner', 'owner');
select tests.create_user('cap-ann@t.local', 'Ann Coach') as ann \gset
select tests.create_workspace('CAP Ann Fit', :'ann') as ws_a \gset
select tests.create_user('cap-bob@t.local', 'Bob Coach') as bob \gset
select tests.create_workspace('CAP Bob Fit', :'bob') as ws_b \gset
select tests.create_user('cap-sam@t.local', 'Sam Lee') as sam \gset
select tests.create_user('cap-kim@t.local', 'Kim Park') as kim \gset
select tests.add_client(:'ws_a', :'sam');
select tests.add_client(:'ws_b', :'kim');

select tests.act_as_aal(:'owner', 'aal2');
select throws_ok($$select private.admin_require_cap('overview.read')$$, '42501', null, 'the gate is not callable over the API');
reset role;
select throws_ok($$select private.admin_require_cap('no.such_cap')$$, '42501', 'admin: not authorised',
  'an unknown capability is refused, even for an owner');
select throws_ok(format($$select private.admin_require_cap_for(%L, 'no.such_cap')$$, :'owner'), '42501', 'admin: not authorised',
  'also by id');

select tests.act_as_aal(:'ann', 'aal2');
select throws_ok(format('select public.admin_client(%L)', :'kim'), '42501', 'admin: not authorised',
  'a coach cannot open another workspace''s client');
select throws_ok(format('select public.admin_coach(%L)', :'bob'), '42501', 'admin: not authorised',
  'nor another coach');
reset role;
select tests.act_as_aal(:'sam', 'aal2');
select throws_ok(format('select public.admin_client(%L)', :'kim'), '42501', 'admin: not authorised',
  'a client cannot open another client');
select throws_ok(format('select * from public.admin_billing_payments(%L)', :'ws_b'), '42501', 'admin: not authorised',
  'nor another workspace''s payments');
reset role;

select * from finish();
rollback;
