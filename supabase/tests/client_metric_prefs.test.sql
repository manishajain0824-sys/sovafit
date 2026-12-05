begin;
select plan(65);

-- Client metric prefs and required metrics (migration 20261205400000_client_metric_prefs.sql): the client's own order
-- and hidden rows, the coach's required set (one client or all), and a client deleting a metric they made.

select tests.create_user('cmp-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('cmp-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('cmp-a2@t.local', 'Client A2') as a2 \gset
select tests.create_user('cmp-a3@t.local', 'Client A3') as a3 \gset
select tests.create_user('cmp-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('cmp-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('CMP Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('CMP Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_a', :'a3');
select tests.add_client(:'ws_b', :'b1');
-- Coach-made: Hip (all clients), Elbow (a1 only), Neck (archived). Workspace B: Calf. a2's own: Toe.
insert into public.custom_metrics (workspace_id, name, unit_label, min, max)
values (:'ws_a', 'Hip', 'cm', 40, 200) returning 'custom:' || id as hip \gset
insert into public.custom_metrics (workspace_id, client_id, name, unit_label, min, max)
values (:'ws_a', :'a1', 'Elbow', 'cm', 10, 80) returning 'custom:' || id as elbow \gset
insert into public.custom_metrics (workspace_id, name, unit_label, min, max, archived_at)
values (:'ws_a', 'Neck', 'cm', 20, 80, now()) returning 'custom:' || id as neck \gset
insert into public.custom_metrics (workspace_id, name, unit_label, min, max)
values (:'ws_b', 'Calf', 'cm', 20, 80) returning 'custom:' || id as calf \gset
insert into public.custom_metrics (workspace_id, client_id, name, unit_label, min, max, created_by_role, created_by)
values (:'ws_a', :'a2', 'Toe', 'cm', 1, 300, 'client', :'a2') returning id as toe_id \gset

-- ---------- Structure ----------
select ok((select relrowsecurity from pg_class where oid = 'public.client_metric_prefs'::regclass), 'client_metric_prefs has RLS on');
select table_privs_are('public', 'client_metric_prefs', 'anon', array[]::text[], 'anon has no rights');
select table_privs_are('public', 'client_metric_prefs', 'authenticated', array['SELECT'], 'signed-in users only read; writes go through the functions');
select ok((select bool_and(prosecdef) from pg_proc where oid in (
    'public.save_my_metric_prefs(uuid, text[], text[])'::regprocedure,
    'public.set_client_required_metrics(uuid, uuid, text[])'::regprocedure,
    'public.set_required_metrics_for_all(uuid, text[])'::regprocedure,
    'public.delete_my_metric(uuid)'::regprocedure)), 'the four functions are security definer');
select ok(not has_function_privilege('anon', 'public.save_my_metric_prefs(uuid, text[], text[])', 'execute')
  and not has_function_privilege('anon', 'public.set_client_required_metrics(uuid, uuid, text[])', 'execute')
  and not has_function_privilege('anon', 'public.set_required_metrics_for_all(uuid, text[])', 'execute')
  and not has_function_privilege('anon', 'public.delete_my_metric(uuid)', 'execute'), 'anon runs none of them');
select ok(not has_function_privilege('authenticated', 'private.put_required_metrics(uuid, uuid, text[])', 'execute')
  and not has_function_privilege('authenticated', 'private.metric_requirable(uuid, uuid, text)', 'execute'), 'the helpers are private');

-- ---------- The client saves their own order and hidden rows ----------
select tests.act_as(:'a1');
select is(public.save_my_metric_prefs(:'ws_a', array['waist_cm', 'weight_kg', :'hip'], array['vo2_max', 'resting_hr_bpm']),
  jsonb_build_object('order', jsonb_build_array('waist_cm', 'weight_kg', :'hip'), 'hidden', '["vo2_max", "resting_hr_bpm"]'::jsonb, 'required', '[]'::jsonb),
  'a client saves their order and hidden rows');
select is((select updated_by from public.client_metric_prefs where client_id = :'a1'), :'a1'::uuid, 'updated_by is the client');
select is((select count(*)::int from public.client_metric_prefs), 1, 'the client reads their own row');
select throws_ok(format($$select public.save_my_metric_prefs(%L, array['steps'], '{}')$$, :'ws_a'), '23514', null, 'an unknown key is refused');
select throws_ok(format($$select public.save_my_metric_prefs(%L, array['weight_kg', 'weight_kg'], '{}')$$, :'ws_a'), '23514', null, 'a repeated key is refused');
select throws_ok(format($$select public.save_my_metric_prefs(%L, '{}', '{}')$$, :'ws_b'), '42501', null, 'not in another workspace');
select throws_ok(format($$update public.client_metric_prefs set required = '{}' where client_id = %L$$, :'a1'), '42501', null,
  'the client can''t write the table (so never `required`)');
select throws_ok(format($$insert into public.client_metric_prefs (workspace_id, client_id, required) values (%L, %L, array['weight_kg'])$$, :'ws_a', :'a2'),
  '42501', null, 'or insert a row');
select throws_ok(format($$delete from public.client_metric_prefs where client_id = %L$$, :'a1'), '42501', null, 'or delete one');
select throws_ok(format($$select public.set_client_required_metrics(%L, %L, array['weight_kg'])$$, :'ws_a', :'a1'), '42501', null,
  'a client can''t set their required metrics');
select throws_ok(format($$select public.set_required_metrics_for_all(%L, array['weight_kg'])$$, :'ws_a'), '42501', null,
  'or everyone''s');
reset role;

select tests.act_as(:'a2');
select is((select count(*)::int from public.client_metric_prefs), 0, 'another client reads nothing of a1''s');
reset role;

-- ---------- The coach sets one client's required metrics ----------
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.client_metric_prefs where client_id = :'a1'), 1, 'the coach reads the client''s prefs');
select lives_ok(format($$select public.set_client_required_metrics(%L, %L, array['vo2_max', %L, %L])$$, :'ws_a', :'a1', :'hip', :'elbow'),
  'the coach requires a built-in, an all-client and a one-client metric');
select is((select required from public.client_metric_prefs where client_id = :'a1'), array['vo2_max', :'hip', :'elbow'], 'saved in order');
select is((select hidden from public.client_metric_prefs where client_id = :'a1'), array['resting_hr_bpm'], 'a required metric is no longer hidden');
select is((select tile_order from public.client_metric_prefs where client_id = :'a1'), array['waist_cm', 'weight_kg', :'hip'], 'the client''s order stays');
select lives_ok(format($$select public.set_client_required_metrics(%L, %L, array['weight_kg'])$$, :'ws_a', :'a3'),
  'a client without a row gets one');
select is((select tile_order from public.client_metric_prefs where client_id = :'a3'), '{}'::text[], 'with the usual order');
select throws_ok(format($$select public.set_client_required_metrics(%L, %L, array[%L])$$, :'ws_a', :'a2', :'elbow'), '23514', null,
  'a metric made for another client can''t be required');
select throws_ok(format($$select public.set_client_required_metrics(%L, %L, array[%L])$$, :'ws_a', :'a2', 'custom:' || :'toe_id'), '23514', null,
  'a client''s own metric can''t be required');
select throws_ok(format($$select public.set_client_required_metrics(%L, %L, array[%L])$$, :'ws_a', :'a2', :'neck'), '23514', null,
  'an archived metric can''t be required');
select throws_ok(format($$select public.set_client_required_metrics(%L, %L, array[%L])$$, :'ws_a', :'a2', :'calf'), '23514', null,
  'another workspace''s metric can''t be required');
select throws_ok(format($$select public.set_client_required_metrics(%L, %L, array['steps'])$$, :'ws_a', :'a2'), '23514', null,
  'an unknown key is refused');
select throws_ok(format($$select public.set_client_required_metrics(%L, %L, array['weight_kg'])$$, :'ws_a', :'b1'), '42501', null,
  'not for another workspace''s client');
select throws_ok(format($$select public.set_client_required_metrics(%L, %L, array['weight_kg'])$$, :'ws_b', :'b1'), '42501', null,
  'not in another workspace');
reset role;

select tests.act_as(:'coach_b');
select is((select count(*)::int from public.client_metric_prefs), 0, 'another workspace''s coach reads nothing');
select throws_ok(format($$select public.set_client_required_metrics(%L, %L, array['weight_kg'])$$, :'ws_a', :'a1'), '42501', null,
  'and can''t set required for a client of workspace A');
select throws_ok(format($$select public.set_required_metrics_for_all(%L, array['weight_kg'])$$, :'ws_a'), '42501', null,
  'or for all of them');
reset role;

-- ---------- The client can't hide a required metric, but moves it ----------
select tests.act_as(:'a1');
select is(public.save_my_metric_prefs(:'ws_a', array['vo2_max', 'waist_cm'], array['vo2_max', 'smm_kg']) -> 'hidden', '["smm_kg"]'::jsonb,
  'a hide of a required metric is dropped');
select is((select tile_order from public.client_metric_prefs where client_id = :'a1'), array['vo2_max', 'waist_cm'], 'a required metric moves');
select is((select required from public.client_metric_prefs where client_id = :'a1'), array['vo2_max', :'hip', :'elbow'], 'required stays');
reset role;
select throws_ok(format($$update public.client_metric_prefs set hidden = array['vo2_max'] where client_id = %L$$, :'a1'), '23514', null,
  'the table never holds a required metric as hidden');

-- ---------- Use for all clients ----------
select tests.act_as(:'coach_a');
select is(public.set_required_metrics_for_all(:'ws_a', array['waist_cm', :'hip', :'elbow']), 3, 'set for the three clients');
select is((select required from public.client_metric_prefs where client_id = :'a1'), array['waist_cm', :'hip', :'elbow'], 'a1 gets all three');
select is((select required from public.client_metric_prefs where client_id = :'a2'), array['waist_cm', :'hip'], 'a2 not a1''s own Elbow');
select throws_ok(format($$select public.set_required_metrics_for_all(%L, array[%L])$$, :'ws_a', 'custom:' || :'toe_id'), '23514', null,
  'a client''s own metric is never required for all');
select throws_ok(format($$select public.set_required_metrics_for_all(%L, array[%L])$$, :'ws_a', :'calf'), '23514', null,
  'nor another workspace''s');
reset role;
select is((select count(*)::int from public.client_metric_prefs where workspace_id = :'ws_b'), 0, 'workspace B is untouched');

-- ---------- A client deletes a metric they made ----------
select tests.act_as(:'a1');
insert into public.custom_metrics (workspace_id, client_id, name, unit_label, min, max) values (:'ws_a', :'a1', 'Wrist', 'cm', 1, 300)
  returning id as wrist_id \gset
insert into public.body_metrics (workspace_id, client_id, metric_key, value, measured_on, source, entered_by_role)
values (:'ws_a', :'a1', 'custom:' || :'wrist_id', 16, current_date, 'manual', 'client'),
  (:'ws_a', :'a1', 'custom:' || :'wrist_id', 16.5, current_date - 1, 'manual', 'client');
select public.save_my_metric_prefs(:'ws_a', array['custom:' || :'wrist_id', 'weight_kg'], array['custom:' || :'wrist_id']);
reset role;
select tests.act_as(:'a2');
select throws_ok(format($$select public.delete_my_metric(%L)$$, :'wrist_id'), '42501', null, 'another client can''t delete it');
reset role;
select tests.act_as(:'coach_a');
select throws_ok(format($$select public.delete_my_metric(%L)$$, :'wrist_id'), '42501', null, 'nor the coach through this function');
reset role;
select tests.act_as(:'a1');
select throws_ok(format($$select public.delete_my_metric(%L)$$, substr(:'elbow', 8)), '42501', null, 'a coach-made metric can''t be deleted by the client');
select throws_ok(format($$select public.delete_my_metric(%L)$$, gen_random_uuid()), '42501', null, 'an unknown id gets the same answer');
select is(public.delete_my_metric(:'wrist_id'), 2, 'the client deletes their metric and its two entries');
reset role;
select is((select count(*)::int from public.custom_metrics where id = :'wrist_id'), 0, 'the metric is gone');
select is((select count(*)::int from public.body_metrics where metric_key = 'custom:' || :'wrist_id'), 0, 'its entries are gone');
select is((select tile_order || hidden from public.client_metric_prefs where client_id = :'a1'), array['weight_kg'],
  'it left the client''s prefs');

-- ---------- delete_my_metric: scans, other clients, layouts and required ----------
-- a1's own Ankle: a body_metrics entry, a value on a1's scan (beside Body fat), in the default layout and a1's layout,
-- and (stale) in a1's required. a3 has a scan of their own. Seeded as the owner, as data the function must clean.
insert into public.custom_metrics (workspace_id, client_id, name, unit_label, min, max, created_by_role, created_by)
values (:'ws_a', :'a1', 'Ankle', 'cm', 1, 300, 'client', :'a1') returning id as ankle_id \gset
insert into public.body_metrics (workspace_id, client_id, metric_key, value, measured_on, source, entered_by_role)
values (:'ws_a', :'a1', 'custom:' || :'ankle_id', 22, current_date, 'manual', 'client');
insert into public.body_measurements (workspace_id, client_id, measured_on, source)
values (:'ws_a', :'a1', current_date - 2, 'coach') returning id as scan_a1 \gset
insert into public.body_measurement_values (measurement_id, metric_key, value)
values (:'scan_a1', 'body_fat_pct', 21), (:'scan_a1', 'custom:' || :'ankle_id', 23);
insert into public.body_measurements (workspace_id, client_id, measured_on, source)
values (:'ws_a', :'a3', current_date - 2, 'coach') returning id as scan_a3 \gset
insert into public.body_measurement_values (measurement_id, metric_key, value) values (:'scan_a3', 'body_fat_pct', 30), (:'scan_a3', :'hip', 99);
insert into public.metric_layouts (workspace_id, client_id) values (:'ws_a', null), (:'ws_a', :'a1') on conflict do nothing;
-- The coach arranges both (the update trigger stamps the coach as updated_by).
select tests.act_as(:'coach_a');
update public.metric_layouts set tile_order = array['weight_kg', 'custom:' || :'ankle_id'], hidden = '{}'
where workspace_id = :'ws_a' and client_id is null;
update public.metric_layouts set tile_order = array['custom:' || :'ankle_id', 'smm_kg'], hidden = array['custom:' || :'ankle_id']
where workspace_id = :'ws_a' and client_id = :'a1';
reset role;
update public.client_metric_prefs set hidden = '{}', required = required || ('custom:' || :'ankle_id') where client_id = :'a1';

select tests.act_as(:'a1');
select is(public.delete_my_metric(:'ankle_id'), 2, 'Ankle goes with its entry and its scan value');
reset role;
select is((select array_agg(metric_key order by metric_key) from public.body_measurement_values where measurement_id = :'scan_a1'),
  array['body_fat_pct'], 'the scan keeps its other values');
select is((select count(*)::int from public.body_measurement_values where measurement_id = :'scan_a3'), 2, 'another client''s scan is untouched');
select is((select tile_order from public.metric_layouts where workspace_id = :'ws_a' and client_id is null), array['weight_kg'],
  'the key leaves the default layout');
select is((select tile_order || hidden from public.metric_layouts where workspace_id = :'ws_a' and client_id = :'a1'), array['smm_kg'],
  'and a1''s layout');
select is((select array_agg(distinct updated_by) from public.metric_layouts where workspace_id = :'ws_a' and (client_id is null or client_id = :'a1')),
  array[:'coach_a']::uuid[], 'the coach stays the layouts'' last author');
select ok(not exists (select 1 from public.client_metric_prefs where client_id = :'a1' and 'custom:' || :'ankle_id' = any (required)),
  'and a1''s required');

-- ---------- A removed client and a paused one ----------
delete from public.workspace_members where workspace_id = :'ws_a' and user_id = :'a2';
select tests.act_as(:'a2');
select is((select count(*)::int from public.client_metric_prefs), 0, 'a removed client reads nothing');
select throws_ok(format($$select public.save_my_metric_prefs(%L, '{}', '{}')$$, :'ws_a'), '42501', null, 'and saves nothing');
reset role;

insert into public.custom_metrics (workspace_id, client_id, name, unit_label, min, max, created_by_role, created_by)
values (:'ws_a', :'a3', 'Shin', 'cm', 1, 300, 'client', :'a3') returning id as shin_id \gset
update public.app_config set billing_enforced = true, billing_lock_min_build = 25, ios_min_build = 25;
insert into public.paused_clients (workspace_id, user_id) values (:'ws_a', :'a3') on conflict do nothing;
select tests.act_as(:'a3');
select throws_ok(format($$select public.save_my_metric_prefs(%L, '{}', '{}')$$, :'ws_a'), 'PT429', 'client_paused',
  'a paused client saves nothing');
select throws_ok(format($$select public.delete_my_metric(%L)$$, :'shin_id'), 'PT429', 'client_paused',
  'nor deletes their metric');
reset role;
select is((select count(*)::int from public.custom_metrics where id = :'shin_id'), 1, 'Shin is still there');

select * from finish();
rollback;
