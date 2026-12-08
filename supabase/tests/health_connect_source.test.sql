begin;
select plan(27);

-- Health Connect as a Metrics source (migration 20261208410000_health_connect_source.sql): body_metrics accepts
-- source 'health_connect' under the same rules as Apple Health, and sync_health_metrics imports either source.
-- The old sync_apple_health_metrics is unchanged (body_metrics.test.sql keeps covering it).

select tests.create_user('hc-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('hc-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('hc-a2@t.local', 'Client A2') as a2 \gset
select tests.create_user('hc-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('hc-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('HC Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('HC Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_b', :'b1');

-- ---------- Structure ----------
select is((select prosecdef from pg_proc where oid = 'public.sync_health_metrics(uuid, text, jsonb)'::regprocedure), false,
  'sync_health_metrics is security invoker');
select ok(not has_function_privilege('anon', 'public.sync_health_metrics(uuid, text, jsonb)', 'execute')
  and has_function_privilege('authenticated', 'public.sync_health_metrics(uuid, text, jsonb)', 'execute'),
  'anon cannot sync; a signed-in user can call it (RLS decides the rows)');
select ok(has_function_privilege('authenticated', 'public.sync_apple_health_metrics(uuid, jsonb)', 'execute'),
  'the old Apple Health sync is still there for installed iPhone apps');
select is((select count(*)::int from pg_constraint where conrelid = 'public.body_metrics'::regclass and not convalidated), 0,
  'every body_metrics constraint is validated');

-- ---------- Client imports from Health Connect ----------
select tests.act_as(:'a1');
select is(public.sync_health_metrics(:'ws_a', 'health_connect', jsonb_build_array(
  jsonb_build_object('external_id', 'hc-1', 'metric_key', 'weight_kg', 'value', 79.1, 'measured_on', '2026-10-20',
    'measured_at', '2026-10-20T07:00:00Z'),
  jsonb_build_object('external_id', 'daily:steps_count:2026-10-20', 'metric_key', 'steps_count', 'value', 8123,
    'measured_on', '2026-10-20'))),
  2, 'the first Health Connect sync adds two readings');
select is((select source from public.body_metrics where external_id = 'hc-1'), 'health_connect', 'tagged health_connect');
select is((select entered_by_role || '/' || entered_by::text from public.body_metrics where external_id = 'hc-1'),
  'client/' || :'a1', 'Health Connect imports are the client''s own');
select is(public.sync_health_metrics(:'ws_a', 'health_connect', jsonb_build_array(
  jsonb_build_object('external_id', 'hc-1', 'metric_key', 'weight_kg', 'value', 79.1, 'measured_on', '2026-10-20',
    'measured_at', '2026-10-20T07:00:00Z'),
  jsonb_build_object('external_id', 'daily:steps_count:2026-10-20', 'metric_key', 'steps_count', 'value', 9000,
    'measured_on', '2026-10-20'))),
  1, 'a re-sync changes only the reading that changed');
select is((select count(*)::int from public.body_metrics where source = 'health_connect'), 2, 're-syncing never duplicates');
-- The same id from Apple Health is a different row (the unique key includes the source).
select is(public.sync_health_metrics(:'ws_a', 'apple_health', jsonb_build_array(
  jsonb_build_object('external_id', 'hc-1', 'metric_key', 'weight_kg', 'value', 79, 'measured_on', '2026-10-20'))),
  1, 'sync_health_metrics also imports Apple Health readings');
select is((select count(*)::int from public.body_metrics where external_id = 'hc-1'), 2,
  'the same id from the two sources gives two rows');
select is((select count(*)::int from public.metric_entries where source = 'health_connect' and client_id = :'a1'), 2,
  'the client sees their Health Connect readings in metric_entries');

select throws_ok(format($$select public.sync_health_metrics(%L, 'health_connect', jsonb_build_array(jsonb_build_object(
  'external_id', 'hc-2', 'metric_key', 'smm_kg', 'value', 30, 'measured_on', '2026-10-20')))$$, :'ws_a'),
  '23514', null, 'Health Connect cannot bring skeletal muscle mass');
select throws_ok(format($$select public.sync_health_metrics(%L, 'health_connect', jsonb_build_array(jsonb_build_object(
  'external_id', 'hc-3', 'metric_key', 'waist_cm', 'value', 80, 'measured_on', '2026-10-20')))$$, :'ws_a'),
  '23514', null, 'Health Connect has no waist circumference');
select throws_ok(format($$select public.sync_health_metrics(%L, 'manual', jsonb_build_array(jsonb_build_object(
  'external_id', 'hc-4', 'metric_key', 'weight_kg', 'value', 70, 'measured_on', '2026-10-20')))$$, :'ws_a'),
  '22023', null, 'only a device source can be named');
select throws_ok(format($$insert into public.body_metrics (workspace_id, client_id, metric_key, value, measured_on,
  source, entered_by_role) values (%L, %L, 'weight_kg', 70, '2026-10-20', 'health_connect', 'client')$$, :'ws_a', :'a1'),
  '23514', null, 'a Health Connect row needs its record id');
select throws_ok(format($$insert into public.body_metrics (workspace_id, client_id, metric_key, value, measured_on,
  source, entered_by_role) values (%L, %L, 'steps_count', 500, '2026-10-20', 'manual', 'client')$$, :'ws_a', :'a1'),
  '23514', null, 'steps still cannot be typed in');
select throws_ok(format($$insert into public.body_metrics (workspace_id, client_id, metric_key, value, measured_on,
  source, entered_by_role, external_id) values (%L, %L, 'weight_kg', 70, '2026-10-20', 'google_fit', 'client', 'g-1')$$, :'ws_a', :'a1'),
  '23514', null, 'an unknown source is refused');
select throws_ok(format($$select public.sync_health_metrics(%L, 'health_connect', jsonb_build_array(jsonb_build_object(
  'external_id', 'hc-5', 'metric_key', 'weight_kg', 'value', 70, 'measured_on', '2026-10-20')))$$, :'ws_b'),
  '42501', null, 'a client cannot sync into another workspace');
reset role;

-- ---------- Coach and other clients ----------
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.metric_entries where source = 'health_connect' and client_id = :'a1'), 2,
  'the coach sees the client''s Health Connect readings');
select throws_ok(format($$select public.sync_health_metrics(%L, 'health_connect', jsonb_build_array(jsonb_build_object(
  'external_id', 'hc-6', 'metric_key', 'weight_kg', 'value', 70, 'measured_on', '2026-10-20')))$$, :'ws_a'),
  '42501', null, 'a coach cannot import Health Connect data');
select throws_ok(format($$insert into public.body_metrics (workspace_id, client_id, metric_key, value, measured_on,
  source, entered_by_role, external_id) values (%L, %L, 'weight_kg', 80, '2026-10-10', 'health_connect', 'coach', 'x')$$, :'ws_a', :'a1'),
  '42501', null, 'a coach cannot add Health Connect rows');
reset role;

select tests.act_as(:'coach_b');
select is((select count(*)::int from public.metric_entries where source = 'health_connect'), 0,
  'another workspace''s coach sees no Health Connect readings');
reset role;

select tests.act_as(:'a2');
select is((select count(*)::int from public.metric_entries where source = 'health_connect'), 0,
  'another client of the same coach sees none of A1''s readings');
select is_empty($$delete from public.body_metrics where source = 'health_connect' returning id$$,
  'another client cannot delete A1''s readings');
reset role;

-- Turning the import off and removing what came in: the client deletes their own Health Connect rows.
select tests.act_as(:'a1');
select lives_ok(format($$delete from public.body_metrics where workspace_id = %L and source = 'health_connect'$$, :'ws_a'),
  'the client deletes their Health Connect readings');
select is((select count(*)::int from public.body_metrics where source = 'health_connect'), 0,
  'none are left');
reset role;

select * from finish();
rollback;
