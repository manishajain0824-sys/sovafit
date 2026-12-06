begin;
select plan(49);

-- Custom metric scope (20261203100000_custom_metric_scope.sql): a custom metric is for all clients (client_id null)
-- or for one client; a client adds, renames and removes their own; names clash only within what one client sees.

select tests.create_user('cms-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('cms-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('cms-a2@t.local', 'Client A2') as a2 \gset
select tests.create_user('cms-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('cms-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('CMS Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('CMS Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_b', :'b1');
insert into public.custom_metrics (workspace_id, name, kind, unit_label, min, max)
values (:'ws_a', 'All m', 'number', '', 1, 100) returning id as all_m \gset
insert into public.custom_metrics (workspace_id, client_id, name, kind, unit_label, min, max)
values (:'ws_a', :'a1', 'Biceps A1', 'length', 'cm', 1, 100) returning id as a1_coach \gset
insert into public.custom_metrics (workspace_id, name, kind, unit_label, min, max)
values (:'ws_b', 'B m', 'number', '', 1, 100);
insert into public.custom_metrics (workspace_id, client_id, name, kind, unit_label, min, max)
values (:'ws_a', :'a2', 'Calf A2', 'number', '', 1, 100);

-- ---------- Structure ----------
select has_column('public', 'custom_metrics', 'client_id', 'custom_metrics has client_id');
select ok(not has_column_privilege('authenticated', 'public.custom_metrics', 'client_id', 'update')
  and not has_column_privilege('authenticated', 'public.custom_metrics', 'created_by_role', 'insert')
  and not has_column_privilege('authenticated', 'public.custom_metrics', 'created_by_role', 'update')
  and not has_column_privilege('authenticated', 'public.custom_metrics', 'created_by', 'insert')
  and not has_column_privilege('authenticated', 'public.custom_metrics', 'created_by', 'update')
  and has_column_privilege('authenticated', 'public.custom_metrics', 'client_id', 'insert'),
  'scope and creator are not writable by hand after insert');
select throws_ok(format($$insert into public.custom_metrics (workspace_id, name, min, max, created_by_role)
  values (%L, 'Client made', 1, 5, 'client')$$, :'ws_a'), '23514', null, 'a client-made metric always has a client');

-- ---------- Inserts: created_by_role comes from the trigger, not the caller ----------
select tests.act_as(:'a1');
select lives_ok(format($$insert into public.custom_metrics (workspace_id, client_id, name, kind, unit_label, min, max)
  values (%L, %L, 'Hips', 'length', 'cm', 1, 300)$$, :'ws_a', :'a1'), 'a client adds a metric for themselves');
select is((select created_by_role from public.custom_metrics where name = 'Hips'), 'client', 'marked client-made');
select is((select created_by from public.custom_metrics where name = 'Hips'), :'a1'::uuid, 'with the client as creator');
select throws_ok(format($$insert into public.custom_metrics (workspace_id, client_id, name, min, max)
  values (%L, %L, 'Calf', 1, 100)$$, :'ws_a', :'a2'), '42501', null, 'a client cannot add a metric for another client');
select throws_ok(format($$insert into public.custom_metrics (workspace_id, name, min, max)
  values (%L, 'Calf', 1, 100)$$, :'ws_a'), '42501', null, 'a client cannot add an all-client metric');
select throws_ok(format($$insert into public.custom_metrics (workspace_id, client_id, name, min, max)
  values (%L, %L, 'B m', 1, 100)$$, :'ws_b', :'a1'), '42501', null,
  'a client cannot add a metric in another workspace (not even learning its names)');
reset role;
select id as a1_own from public.custom_metrics where name = 'Hips' \gset

select tests.act_as(:'coach_a');
select lives_ok(format($$insert into public.custom_metrics (workspace_id, client_id, name, min, max)
  values (%L, %L, 'Waist A2', 1, 100)$$, :'ws_a', :'a2'), 'the coach adds a metric for one client');
select is((select created_by_role from public.custom_metrics where name = 'Waist A2'), 'coach', 'marked coach-made');
select throws_ok(format($$insert into public.custom_metrics (workspace_id, client_id, name, min, max)
  values (%L, %L, 'Calf', 1, 100)$$, :'ws_a', :'b1'), '42501', null,
  'the coach cannot add a metric for another workspace''s client');
reset role;
select tests.act_as(:'coach_b');
select throws_ok(format($$insert into public.custom_metrics (workspace_id, name, min, max)
  values (%L, 'Calf', 1, 100)$$, :'ws_a'), '42501', null, 'coach_b cannot add a metric to ws_a');
reset role;
delete from public.custom_metrics where name = 'Waist A2';

-- ---------- Visibility ----------
select tests.act_as(:'a1');
select results_eq($$select name from public.custom_metrics order by name$$,
  $$values ('All m'), ('Biceps A1'), ('Hips')$$,
  'a1 sees all-client, their coach''s one-client and their own metrics');
reset role;
select tests.act_as(:'a2');
select is((select count(*)::int from public.custom_metrics where client_id = :'a1'), 0, 'a2 never sees a1''s metrics');
reset role;
select tests.act_as(:'b1');
select is((select count(*)::int from public.custom_metrics where workspace_id = :'ws_a'), 0, 'b1 sees nothing of ws_a');
reset role;
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.custom_metrics where workspace_id = :'ws_a'), 4, 'the coach sees every metric of ws_a');
reset role;
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.custom_metrics where workspace_id = :'ws_a'), 0, 'coach_b sees nothing of ws_a');
select is_empty(format($$update public.custom_metrics set name = 'Hacked' where id = %L returning id$$, :'a1_own'),
  'coach_b cannot rename ws_a''s metrics');
reset role;

-- ---------- Rename / archive ----------
select tests.act_as(:'a1');
select lives_ok(format($$update public.custom_metrics set name = 'Hip' where id = %L$$, :'a1_own'),
  'a client renames their own metric');
select is((select name from public.custom_metrics where id = :'a1_own'), 'Hip', 'the new name is saved');
select is_empty(format($$update public.custom_metrics set name = 'Hacked' where id = %L returning id$$, :'a1_coach'),
  'a client cannot rename the coach''s metric');
select is_empty(format($$update public.custom_metrics set name = 'Hacked' where id = %L returning id$$, :'all_m'),
  'a client cannot rename an all-client metric');
select throws_ok(format($$update public.custom_metrics set client_id = null where id = %L$$, :'a1_own'),
  '42501', null, 'a client cannot widen their metric to all clients by hand');
select lives_ok(format($$update public.custom_metrics set archived_at = now() where id = %L$$, :'a1_own'),
  'a client removes (archives) their own metric');
reset role;
select tests.act_as(:'a2');
select is_empty(format($$update public.custom_metrics set name = 'Hacked' where id = %L returning id$$, :'a1_own'),
  'another client cannot rename a1''s metric');
reset role;
select tests.act_as(:'coach_a');
select lives_ok(format($$update public.custom_metrics set name = 'Hips' where id = %L$$, :'a1_own'),
  'the coach renames a client''s metric');
select is((select created_by_role from public.custom_metrics where id = :'a1_own'), 'client',
  'it stays client-made after the coach edits it');
reset role;

-- ---------- Names ----------
select tests.act_as(:'a1');
select lives_ok(format($$insert into public.custom_metrics (workspace_id, client_id, name, min, max)
  values (%L, %L, 'Hips', 1, 300)$$, :'ws_a', :'a1'), 'an archived name is free again');
select throws_ok(format($$update public.custom_metrics set archived_at = null where id = %L$$, :'a1_own'),
  '23505', null, 'un-archiving re-checks the name');
select throws_ok(format($$insert into public.custom_metrics (workspace_id, client_id, name, min, max)
  values (%L, %L, 'ALL M', 1, 5)$$, :'ws_a', :'a1'), '23505', null,
  'a client''s name may not match an all-client metric (ignoring case)');
reset role;
select tests.act_as(:'a2');
select lives_ok(format($$insert into public.custom_metrics (workspace_id, client_id, name, min, max)
  values (%L, %L, 'Hips', 1, 300)$$, :'ws_a', :'a2'), 'two clients may each have their own Hips');
reset role;
-- A refused insert never says whether a name it can't see exists (42501, not 23505).
select tests.act_as(:'a1');
select throws_ok(format($$insert into public.custom_metrics (workspace_id, name, min, max)
  values (%L, 'Calf A2', 1, 5)$$, :'ws_a'), '42501', null,
  'an all-client insert by a client named after another client''s coach-made metric is refused, not a clash');
select throws_ok(format($$insert into public.custom_metrics (workspace_id, name, min, max)
  values (%L, 'Hips', 1, 5)$$, :'ws_a'), '42501', null,
  'an all-client insert by a client named after another client''s own metric is refused, not a clash');
select throws_ok(format($$insert into public.custom_metrics (workspace_id, client_id, name, min, max)
  values (%L, %L, 'Hips', 1, 5)$$, :'ws_a', :'a2'), '42501', null,
  'an insert for another client with that client''s name is refused, not a clash');
-- A client only renames or removes: nothing else of their own metric changes.
select throws_ok(format($$update public.custom_metrics set unit_label = 'in' where id = %L$$, :'a1_own'),
  '42501', null, 'a client cannot change their metric''s unit');
select throws_ok(format($$update public.custom_metrics set max = 250 where id = %L$$, :'a1_own'),
  '42501', null, 'a client cannot change their metric''s range');
reset role;
select tests.act_as(:'coach_a');
select lives_ok(format($$update public.custom_metrics set max = 250 where id = %L$$, :'a1_own'),
  'the coach can change a client-made metric''s range');
reset role;
select tests.act_as(:'coach_a');
select throws_ok(format($$insert into public.custom_metrics (workspace_id, name, min, max)
  values (%L, 'hips', 1, 5)$$, :'ws_a'), '23505', null,
  'an all-client name may not match any active metric in the workspace');
select throws_ok(format($$update public.custom_metrics set name = 'Hips' where id = %L$$, :'a1_coach'),
  '23505', null, 'a rename may not clash with the client''s own metric');
select lives_ok(format($$insert into public.custom_metrics (workspace_id, name, min, max)
  values (%L, 'B m', 1, 5)$$, :'ws_a'), 'names of another workspace never clash');
reset role;
-- A client who left the workspace sees nothing of it: their old one-client metrics never block an all-client name.
select tests.create_user('cms-a3@t.local', 'Client A3') as a3 \gset
select tests.add_client(:'ws_a', :'a3');
insert into public.custom_metrics (workspace_id, client_id, name, kind, unit_label, min, max)
values (:'ws_a', :'a3', 'Forearm', 'length', 'cm', 1, 100);
delete from public.workspace_members where workspace_id = :'ws_a' and user_id = :'a3';
select tests.act_as(:'coach_a');
select lives_ok(format($$insert into public.custom_metrics (workspace_id, name, min, max)
  values (%L, 'forearm', 1, 5)$$, :'ws_a'),
  'an all-client name may match a one-client metric of a client no longer in the workspace');
reset role;

-- ---------- Scan form: save_body_measurement refuses another client's one-client metric ----------
select tests.act_as(:'coach_a');
select throws_ok(format($$select public.save_body_measurement(%L::jsonb)$$,
  jsonb_build_object('workspace_id', :'ws_a', 'client_id', :'a2', 'measured_on', '2026-11-30',
    'values', jsonb_build_object('custom:' || :'a1_coach', 30))),
  '23514', null, 'a scan cannot use another client''s one-client metric');
select lives_ok(format($$select public.save_body_measurement(%L::jsonb)$$,
  jsonb_build_object('workspace_id', :'ws_a', 'client_id', :'a1', 'measured_on', '2026-11-30',
    'values', jsonb_build_object('custom:' || :'a1_coach', 30))),
  'a scan uses the client''s own one-client metric');
select lives_ok(format($$select public.save_body_measurement(%L::jsonb)$$,
  jsonb_build_object('workspace_id', :'ws_a', 'client_id', :'a2', 'measured_on', '2026-11-30',
    'values', jsonb_build_object('custom:' || :'all_m', 30))),
  'a scan uses an all-client metric for any client');
reset role;

-- ---------- Billing lock: a paused client adds nothing ----------
select is((select count(*)::int from pg_trigger
  where tgrelid = 'public.custom_metrics'::regclass and tgname = 'billing_client_lock'), 1,
  'custom_metrics has the billing lock guard');
update public.app_config set billing_enforced = true, billing_lock_min_build = 30, ios_min_build = 30;
insert into public.paused_clients (workspace_id, user_id) values (:'ws_a', :'a1') on conflict do nothing;
select tests.act_as(:'a1');
select throws_ok(format($$insert into public.custom_metrics (workspace_id, client_id, name, min, max)
  values (%L, %L, 'Calf', 1, 100)$$, :'ws_a', :'a1'), 'PT429', null, 'a paused client cannot add a metric');
-- A locked-out client reads nothing of the workspace (20261130600000), so RLS hides the row before the guard runs.
select is_empty(format($$update public.custom_metrics set name = 'Hips 2' where id = %L returning id$$, :'a1_own'),
  'a paused client cannot rename their metric');
reset role;
select is((select name from public.custom_metrics where id = :'a1_own'), 'Hips', 'the name is unchanged');

select * from finish();
rollback;
