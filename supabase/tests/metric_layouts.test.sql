begin;
select plan(69);

-- Metrics tab layouts and custom metrics (migration 20261128110000_metric_layouts.sql): metric_layouts (the coach's
-- default and per-client layouts), custom:<uuid> keys in body_metrics, and custom scan values in metric_entries.

select tests.create_user('ml-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('ml-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('ml-a2@t.local', 'Client A2') as a2 \gset
select tests.create_user('ml-a3@t.local', 'Client A3') as a3 \gset
select tests.create_user('ml-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('ml-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('ML Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('ML Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_a', :'a3');
select tests.add_client(:'ws_b', :'b1');
insert into public.custom_metrics (workspace_id, name, unit_label, min, max, decimals)
values (:'ws_a', 'Hip', 'cm', 40, 200, 1) returning id as hip \gset
insert into public.custom_metrics (workspace_id, name, unit_label, min, max, archived_at)
values (:'ws_a', 'Neck', 'cm', 20, 80, now()) returning id as neck \gset
insert into public.custom_metrics (workspace_id, name, unit_label, min, max)
values (:'ws_b', 'Calf', 'cm', 20, 80) returning id as calf \gset

-- ---------- Structure ----------
select ok((select relrowsecurity from pg_class where oid = 'public.metric_layouts'::regclass), 'metric_layouts has RLS on');
select table_privs_are('public', 'metric_layouts', 'anon', array[]::text[], 'anon has no rights on metric_layouts');
select ok(not has_column_privilege('authenticated', 'public.metric_layouts', 'workspace_id', 'update')
  and not has_column_privilege('authenticated', 'public.metric_layouts', 'client_id', 'update')
  and not has_column_privilege('authenticated', 'public.metric_layouts', 'updated_by', 'insert')
  and has_column_privilege('authenticated', 'public.metric_layouts', 'tile_order', 'update'),
  'only the order and hidden tiles change after insert');
select ok(not has_function_privilege('anon', 'public.save_metric_layout(uuid, text[], text[], uuid)', 'execute'),
  'anon cannot save a layout');
select is((select prosecdef from pg_proc where oid = 'public.save_metric_layout(uuid, text[], text[], uuid)'::regprocedure), false,
  'save_metric_layout is security invoker');
select ok(has_column_privilege('authenticated', 'public.custom_metrics', 'decimals', 'insert')
  and has_column_privilege('authenticated', 'public.custom_metrics', 'decimals', 'update'), 'coaches can set a metric''s decimals');
select is((select decimals from public.custom_metrics where id = :'neck'), 1::smallint, 'decimals defaults to 1');
select ok(has_column_privilege('authenticated', 'public.custom_metrics', 'kind', 'insert')
  and has_column_privilege('authenticated', 'public.custom_metrics', 'kind', 'update'), 'coaches can set a metric''s kind');
select is((select kind from public.custom_metrics where id = :'neck'), 'number', 'an existing measure is a number');

-- ---------- The coach saves layouts ----------
select tests.act_as(:'coach_a');
select lives_ok(format($$select public.save_metric_layout(%L, array['body_fat_pct', 'weight_kg', %L], array['vo2_max'], null)$$,
  :'ws_a', 'custom:' || :'hip'), 'the coach saves his default layout');
select lives_ok(format($$select public.save_metric_layout(%L, array['weight_kg'], '{}', null)$$, :'ws_a'),
  'saving again replaces it');
select is((select count(*)::int from public.metric_layouts where workspace_id = :'ws_a' and client_id is null), 1,
  'there is one default row');
select is((select tile_order from public.metric_layouts where client_id is null), array['weight_kg'], 'with the new order');
select is((select updated_by from public.metric_layouts where client_id is null), :'coach_a'::uuid, 'updated_by is the coach');
select lives_ok(format($$select public.save_metric_layout(%L, array['waist_cm'], array['weight_kg'], %L)$$, :'ws_a', :'a1'),
  'the coach saves a layout for one client');
select is((select count(*)::int from public.metric_layouts where workspace_id = :'ws_a'), 2, 'the coach reads both rows');
select throws_ok(format($$insert into public.metric_layouts (workspace_id, client_id) values (%L, %L)$$, :'ws_a', :'a1'),
  '23505', null, 'one layout per client');
select throws_ok(format($$insert into public.metric_layouts (workspace_id) values (%L)$$, :'ws_a'),
  '23505', null, 'one default per workspace');
select throws_ok(format($$select public.save_metric_layout(%L, array['steps'], '{}', null)$$, :'ws_a'),
  '23514', null, 'an unknown key is refused');
select throws_ok(format($$select public.save_metric_layout(%L, array['weight_kg', 'weight_kg'], '{}', null)$$, :'ws_a'),
  '23514', null, 'a repeated key is refused');
select throws_ok(format($$select public.save_metric_layout(%L, '{}', array['custom:nope'], null)$$, :'ws_a'),
  '23514', null, 'a malformed custom key is refused');
select throws_ok(format($$update public.metric_layouts set client_id = null where client_id = %L$$, :'a1'),
  '42501', null, 'a layout can''t be moved to another client');

-- Cross-workspace and cross-client
select throws_ok(format($$select public.save_metric_layout(%L, '{}', '{}', null)$$, :'ws_b'),
  '42501', null, 'the coach can''t save another workspace''s default');
select throws_ok(format($$select public.save_metric_layout(%L, '{}', '{}', %L)$$, :'ws_a', :'b1'),
  '42501', null, 'or a layout for another workspace''s client in his own workspace');
select throws_ok(format($$select public.save_metric_layout(%L, '{}', '{}', %L)$$, :'ws_b', :'b1'),
  '42501', null, 'or for another workspace''s client in that workspace');
reset role;

select tests.act_as(:'coach_b');
select lives_ok(format($$select public.save_metric_layout(%L, array['waist_cm'], '{}', null)$$, :'ws_b'),
  'coach B saves his own default');
select is((select count(*)::int from public.metric_layouts where workspace_id = :'ws_a'), 0,
  'coach B sees none of workspace A''s layouts');
select is_empty(format($$update public.metric_layouts set hidden = array['weight_kg'] where workspace_id = %L returning 1$$, :'ws_a'),
  'coach B changes none of them');
select is_empty(format($$delete from public.metric_layouts where workspace_id = %L returning 1$$, :'ws_a'),
  'or deletes them');
reset role;

-- Clients: nothing, not even their own layout.
select tests.act_as(:'a1');
select is((select count(*)::int from public.metric_layouts), 0, 'a client sees no layouts (also not his own)');
select throws_ok(format($$select public.save_metric_layout(%L, '{}', '{}', %L)$$, :'ws_a', :'a1'),
  '42501', null, 'a client can''t save his own layout');
select is_empty(format($$delete from public.metric_layouts where client_id = %L returning 1$$, :'a1'),
  'or delete it');
reset role;
select tests.act_as(:'b1');
select is((select count(*)::int from public.metric_layouts), 0, 'another workspace''s client sees nothing');
reset role;

-- Delete: the coach goes back to the default for a client.
select tests.act_as(:'coach_a');
select results_eq(format($$delete from public.metric_layouts where client_id = %L returning client_id$$, :'a1'),
  format($$values (%L::uuid)$$, :'a1'), 'the coach deletes the client''s own layout');

-- A removed client: their old layout row can't be saved or changed any more, and no new one can be made.
select lives_ok(format($$select public.save_metric_layout(%L, array['waist_cm'], '{}', %L)$$, :'ws_a', :'a2'),
  'the coach saves a layout for A2');
select lives_ok(format($$select public.remove_client(%L, %L)$$, :'ws_a', :'a2'), 'then removes A2');
select throws_ok(format($$select public.save_metric_layout(%L, array['weight_kg'], '{}', %L)$$, :'ws_a', :'a2'),
  '42501', null, 'saving the removed client''s layout is refused');
select throws_ok(format($$update public.metric_layouts set hidden = array['weight_kg'] where client_id = %L$$, :'a2'),
  '42501', null, 'changing it directly is refused');
select lives_ok(format($$delete from public.metric_layouts where client_id = %L$$, :'a2'), 'the coach can still delete it');
select throws_ok(format($$insert into public.metric_layouts (workspace_id, client_id) values (%L, %L)$$, :'ws_a', :'a2'),
  '42501', null, 'and can''t make a new one for the removed client');
reset role;

-- ---------- Custom metrics in body_metrics ----------
select tests.act_as(:'coach_a');
select lives_ok(format($$insert into public.body_metrics (workspace_id, client_id, metric_key, value, measured_on, source,
  entered_by_role) values (%L, %L, %L, 98.5, current_date, 'manual', 'coach')$$, :'ws_a', :'a1', 'custom:' || :'hip'),
  'the coach logs a custom metric');
select throws_ok(format($$insert into public.body_metrics (workspace_id, client_id, metric_key, value, measured_on, source,
  entered_by_role) values (%L, %L, %L, 250, current_date, 'manual', 'coach')$$, :'ws_a', :'a1', 'custom:' || :'hip'),
  '23514', null, 'a value outside the metric''s range is refused');
select throws_ok(format($$insert into public.body_metrics (workspace_id, client_id, metric_key, value, measured_on, source,
  entered_by_role) values (%L, %L, %L, 40, current_date, 'manual', 'coach')$$, :'ws_a', :'a1', 'custom:' || :'neck'),
  '23514', null, 'an archived metric takes no new values');
select throws_ok(format($$insert into public.body_metrics (workspace_id, client_id, metric_key, value, measured_on, source,
  entered_by_role) values (%L, %L, %L, 40, current_date, 'manual', 'coach')$$, :'ws_a', :'a1', 'custom:' || :'calf'),
  '23514', null, 'another workspace''s custom metric is refused');
select throws_ok(format($$insert into public.body_metrics (workspace_id, client_id, metric_key, value, measured_on, source,
  entered_by_role) values (%L, %L, %L, 40, current_date, 'manual', 'coach')$$, :'ws_a', :'a1', 'custom:' || gen_random_uuid()),
  '23514', null, 'a custom key with no metric is refused');
select throws_ok(format($$insert into public.body_metrics (workspace_id, client_id, metric_key, value, measured_on, source,
  entered_by_role) values (%L, %L, 'custom:nope', 40, current_date, 'manual', 'coach')$$, :'ws_a', :'a1'),
  '23514', null, 'a malformed custom key is a check failure (not a failed uuid cast)');
select lives_ok(format($$update public.body_metrics set value = 99 where metric_key = %L$$, 'custom:' || :'hip'),
  'the coach corrects his custom entry');
reset role;

select tests.act_as(:'a1');
select throws_ok(format($$select public.sync_apple_health_metrics(%L, jsonb_build_array(jsonb_build_object('external_id', 'x1',
  'metric_key', %L, 'value', 90, 'measured_on', current_date)))$$, :'ws_a', 'custom:' || :'hip'),
  '42501', null, 'Apple Health can''t import a custom metric');
select throws_ok(format($$insert into public.body_metrics (workspace_id, client_id, metric_key, value, measured_on, source,
  entered_by_role) values (%L, %L, %L, 97, current_date, 'manual', 'client')$$, :'ws_a', :'a1', 'custom:' || :'hip'),
  '42501', null, 'a client can''t log a custom metric for himself (clients only log their weight)');
select throws_ok(format($$insert into public.body_metrics (workspace_id, client_id, metric_key, value, measured_on, source,
  entered_by_role) values (%L, %L, %L, 97, current_date, 'manual', 'client')$$, :'ws_a', :'a3', 'custom:' || :'hip'),
  '42501', null, 'or for another client of the same workspace');
select throws_ok(format($$insert into public.body_metrics (workspace_id, client_id, metric_key, value, measured_on, source,
  entered_by_role) values (%L, %L, %L, 97, current_date, 'manual', 'coach')$$, :'ws_a', :'a1', 'custom:' || :'hip'),
  '42501', null, 'or pass it off as the coach''s');
reset role;

select tests.act_as(:'b1');
select throws_ok(format($$insert into public.body_metrics (workspace_id, client_id, metric_key, value, measured_on, source,
  entered_by_role) values (%L, %L, %L, 40, current_date, 'manual', 'client')$$, :'ws_b', :'b1', 'custom:' || :'hip'),
  '42501', null, 'a client can''t log another workspace''s custom metric in his own');
reset role;

-- ---------- metric_entries passes custom scan values through ----------
select tests.act_as(:'coach_a');
select public.save_body_measurement(jsonb_build_object('workspace_id', :'ws_a', 'client_id', :'a1',
  'measured_on', current_date - 3, 'values', jsonb_build_object('weight_kg', 80, 'custom:' || :'hip', 101)))
  as scan \gset
select is((select value from public.metric_entries where id = :'scan' and metric_key = 'custom:' || :'hip'), 101::numeric,
  'a custom value from a scan is in metric_entries');
select is((select source from public.metric_entries where id = :'scan' and metric_key = 'custom:' || :'hip'), 'inbody_scan',
  'as an InBody scan value');
select is((select count(*)::int from public.metric_entries where metric_key = 'custom:' || :'hip'), 2,
  'the coach sees the scan value and the logged one');

-- ---------- A metric with values keeps its unit, and its range only widens past them ----------
select throws_ok(format($$update public.custom_metrics set unit_label = 'in' where id = %L$$, :'hip'),
  '23514', null, 'the unit of a metric with values can''t change');
select throws_ok(format($$update public.custom_metrics set max = 100 where id = %L$$, :'hip'),
  '23514', null, 'narrowing the range past a scan value (101) is refused');
select throws_ok(format($$update public.custom_metrics set min = 99.5 where id = %L$$, :'hip'),
  '23514', null, 'narrowing it past a logged value (99) is refused');
select lives_ok(format($$update public.custom_metrics set min = 50, max = 150, name = 'Hips', decimals = 2 where id = %L$$, :'hip'),
  'narrowing that strands nothing, a new name and decimals are fine');
select lives_ok(format($$update public.custom_metrics set min = 0, max = 300 where id = %L$$, :'hip'), 'widening is fine');
select lives_ok(format($$update public.custom_metrics set unit_label = 'in' where id = %L$$, :'neck'),
  'a metric without values can change its unit');
select throws_ok(format($$update public.custom_metrics set decimals = 3 where id = %L$$, :'neck'),
  '23514', null, 'decimals go up to 2');
select throws_ok(format($$update public.custom_metrics set kind = 'length', unit_label = 'cm' where id = %L$$, :'hip'),
  '23514', null, 'the kind of a metric with values can''t change');
select lives_ok(format($$update public.custom_metrics set kind = 'length', unit_label = 'cm' where id = %L$$, :'neck'),
  'a metric without values can change its kind');
select throws_ok(format($$insert into public.custom_metrics (workspace_id, name, unit_label, min, max, kind)
  values (%L, 'Arm', 'in', 10, 60, 'length')$$, :'ws_a'), '23514', null, 'a length is stored in cm (its label is cm)');
select throws_ok(format($$insert into public.custom_metrics (workspace_id, name, unit_label, min, max, kind)
  values (%L, 'Water', '%%', 0, 120, 'percent')$$, :'ws_a'), '23514', null, 'a percent stays within 0-100');
select lives_ok(format($$insert into public.custom_metrics (workspace_id, name, unit_label, min, max, kind)
  values (%L, 'Lean leg', 'kg', 1, 50, 'weight'), (%L, 'Water', '%%', 20, 80, 'percent')$$, :'ws_a', :'ws_a'),
  'weight in kg and a percent in range are fine');
select throws_ok(format($$insert into public.custom_metrics (workspace_id, name, min, max, kind) values (%L, 'Odd', 1, 2, 'volume')$$, :'ws_a'),
  '23514', null, 'an unknown kind is refused');
reset role;
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.metric_entries where client_id = :'a1'), 0, 'coach B sees none of them');
reset role;

select * from finish();
rollback;
