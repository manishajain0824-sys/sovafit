-- Clients add their own InBody scan; an InBody scan task is completed by saving the scan; the coach chooses which
-- InBody fields the scan form shows (20261205300000_client_inbody_scan.sql).
begin;
select plan(54);

select tests.create_user('cis-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('cis-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('cis-a2@t.local', 'Client A2') as a2 \gset
select tests.create_user('cis-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('cis-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('CIS Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('CIS Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_b', :'b1');
select gen_random_uuid() as s1, gen_random_uuid() as s2, gen_random_uuid() as s3, gen_random_uuid() as s4,
  gen_random_uuid() as w1 \gset

-- Tasks (as postgres): an InBody scan task for A1, a daily one, one for A2 and one in workspace B.
insert into public.client_tasks (workspace_id, client_id, title, kind) values (:'ws_a', :'a1', 'InBody scan', 'inbody_scan')
  returning id as t_a1 \gset
insert into public.client_tasks (workspace_id, client_id, title, kind, repeat, due_on)
  values (:'ws_a', :'a1', 'Weekly scan', 'inbody_scan', 'weekly', current_date - 7) returning id as t_weekly \gset
insert into public.client_tasks (workspace_id, client_id, title) values (:'ws_a', :'a2', 'InBody') returning id as t_a2 \gset
insert into public.client_tasks (workspace_id, client_id, title) values (:'ws_b', :'b1', 'InBody') returning id as t_b1 \gset
insert into public.client_tasks (workspace_id, client_id, title) values (:'ws_a', :'a1', 'Stretch daily') returning id as t_todo \gset
insert into public.custom_metrics (workspace_id, name, min, max) values (:'ws_a', 'Waist', 15, 80) returning id as cm_all \gset
insert into public.custom_metrics (workspace_id, client_id, name, min, max) values (:'ws_a', :'a2', 'Neck', 5, 30)
  returning id as cm_a2 \gset

-- ---------- The one-time update of old tasks (the migration's statement, again, with billing enforced and no user) ----------
update public.app_config set billing_enforced = true;
insert into public.client_tasks (workspace_id, client_id, title) values
  (:'ws_a', :'a1', 'INBODY Scan'), (:'ws_a', :'a1', 'Book your InBody appointment');
select lives_ok($$update public.client_tasks set kind = 'inbody_scan'
  where kind = 'general' and lower(trim(title)) in ('inbody scan', 'inbody')$$,
  'the migration''s update of old tasks runs with no signed-in user (billing guard and touch triggers allow it)');
select is((select kind from public.client_tasks where title = 'INBODY Scan'), 'inbody_scan', 'a to-do titled "InBody scan" became a scan task');
select is((select kind from public.client_tasks where title = 'Book your InBody appointment'), 'general',
  'a to-do that only mentions InBody keeps its tick');
update public.app_config set billing_enforced = false;

-- ---------- Structure ----------
select has_column('public', 'client_tasks', 'kind', 'client_tasks has kind');
select is((select kind from public.client_tasks where id = :'t_todo'), 'general', 'a task is a to-do by default');
select throws_ok(format($$insert into public.client_tasks (workspace_id, client_id, title, kind) values (%L, %L, 'x', 'form')$$,
  :'ws_a', :'a1'), '23514', null, 'an unknown task kind is refused');
select ok((select relrowsecurity from pg_class where oid = 'public.scan_field_settings'::regclass), 'scan_field_settings has RLS');
select ok(not has_table_privilege('anon', 'public.scan_field_settings', 'select')
  and not has_table_privilege('authenticated', 'public.scan_field_settings', 'delete'),
  'anon reads no field settings; nobody signed in deletes them');

-- ---------- The client saves a full scan ----------
select tests.act_as(:'a1');
select is(public.save_body_measurement(jsonb_build_object('id', :'s1', 'workspace_id', :'ws_a', 'client_id', :'a1',
  'measured_on', current_date::text, 'values', jsonb_build_object('weight_kg', 80.5, 'body_fat_pct', 21.3, 'smm_kg', 35.2,
  'visceral_fat', 7, 'bmr_kcal', 1650, 'inbody_score', 78, 'seg_lean_trunk_kg', 25.4), 'task_id', :'t_a1')),
  :'s1'::uuid, 'a client saves an InBody scan with the sheet values');
select is((select source || '/' || (entered_by = :'a1')::text || '/' || (client_id = :'a1')::text
  from public.body_measurements where id = :'s1'), 'client/true/true', 'the scan is the client''s own: source client');
select is((select count(*)::int from public.body_measurement_values where measurement_id = :'s1'), 7, 'all seven values are saved');
select is((select count(*)::int from public.client_task_completions where task_id = :'t_a1'), 1,
  'saving with task_id completes the task');
select is((select completed_by from public.client_task_completions where task_id = :'t_a1'), :'a1'::uuid,
  'the completion is the client''s');
select is((select string_agg(distinct source, ',') from public.metric_entries where id = :'s1'), 'inbody_scan',
  'metric_entries shows a client''s scan as an InBody scan');

-- The same scan sent again (a retry) is a no-op; any change is refused.
select is(public.save_body_measurement(jsonb_build_object('id', :'s1', 'workspace_id', :'ws_a', 'client_id', :'a1',
  'measured_on', current_date::text, 'values', jsonb_build_object('weight_kg', 80.5, 'body_fat_pct', 21.3, 'smm_kg', 35.2,
  'visceral_fat', 7, 'bmr_kcal', 1650, 'inbody_score', 78, 'seg_lean_trunk_kg', 25.4), 'task_id', :'t_a1')),
  :'s1'::uuid, 'a retry of the same scan returns it');
select is((select count(*)::int from public.client_task_completions where task_id = :'t_a1'), 1, 'and the task stays done once');
select throws_ok(format($$select public.save_body_measurement(jsonb_build_object('id', %L, 'workspace_id', %L,
  'client_id', %L, 'measured_on', current_date::text, 'values', jsonb_build_object('weight_kg', 80.5)))$$, :'s1', :'ws_a', :'a1'),
  '42501', 'Add a new scan instead.', 'a client cannot change (or strip) their scan');
select throws_ok(format($$select public.save_body_measurement(jsonb_build_object('id', %L, 'workspace_id', %L,
  'client_id', %L, 'measured_on', current_date::text, 'values', jsonb_build_object('weight_kg', 81, 'body_fat_pct', 21.3,
  'smm_kg', 35.2, 'visceral_fat', 7, 'bmr_kcal', 1650, 'inbody_score', 78, 'seg_lean_trunk_kg', 25.4)))$$,
  :'s1', :'ws_a', :'a1'),
  '42501', 'Add a new scan instead.', 'a client cannot change a value of their scan');

-- Weigh-ins work as before, but cannot be turned into a scan.
select lives_ok(format($$select public.save_body_measurement(jsonb_build_object('id', %L, 'workspace_id', %L,
  'client_id', %L, 'measured_on', current_date::text, 'values', jsonb_build_object('weight_kg', 79)))$$, :'w1', :'ws_a', :'a1'),
  'a client logs a weigh-in');
select lives_ok(format($$select public.save_body_measurement(jsonb_build_object('id', %L, 'workspace_id', %L,
  'client_id', %L, 'measured_on', current_date::text, 'values', jsonb_build_object('weight_kg', 78.8)))$$, :'w1', :'ws_a', :'a1'),
  'and edits it');
select throws_ok(format($$select public.save_body_measurement(jsonb_build_object('id', %L, 'workspace_id', %L,
  'client_id', %L, 'measured_on', current_date::text, 'values', jsonb_build_object('weight_kg', 79, 'body_fat_pct', 20)))$$,
  :'w1', :'ws_a', :'a1'), '42501', 'Add a new scan instead.', 'a weigh-in cannot be turned into a scan');
select is((select string_agg(distinct source, ',') from public.metric_entries where id = :'w1'), 'manual',
  'a weigh-in stays a manual entry');

-- Checks that still hold for clients.
select throws_ok(format($$select public.save_body_measurement(jsonb_build_object('workspace_id', %L, 'client_id', %L,
  'measured_on', current_date::text, 'values', jsonb_build_object('body_fat_pct', 80)))$$, :'ws_a', :'a1'),
  '23514', null, 'client values are range checked');
select throws_ok(format($$select public.save_body_measurement(jsonb_build_object('workspace_id', %L, 'client_id', %L,
  'measured_on', current_date::text, 'values', jsonb_build_object('body_fat_pct', 20, 'custom:' || %L, 30)))$$, :'ws_a', :'a1', :'cm_all'),
  '42501', 'Custom measures are not part of a scan.', 'a client''s scan takes no custom measure (they are not on the scan form)');
select throws_ok(format($$select public.save_body_measurement(jsonb_build_object('workspace_id', %L, 'client_id', %L,
  'measured_on', current_date::text, 'attachment_path', %L, 'values', jsonb_build_object('body_fat_pct', 20)))$$,
  :'ws_a', :'a1', :'ws_a' || '/' || :'a1' || '/' || gen_random_uuid() || '.jpg'),
  '42501', null, 'a client still cannot attach a printout');
select throws_ok(format($$select public.save_body_measurement(jsonb_build_object('workspace_id', %L, 'client_id', %L,
  'measured_on', current_date::text, 'values', jsonb_build_object('body_fat_pct', 20)))$$, :'ws_a', :'a2'),
  '42501', null, 'a client cannot save a scan for another client');
select throws_ok(format($$select public.save_body_measurement(jsonb_build_object('workspace_id', %L, 'client_id', %L,
  'measured_on', current_date::text, 'values', jsonb_build_object('body_fat_pct', 20)))$$, :'ws_b', :'a1'),
  '42501', null, 'a client cannot save a scan into another workspace');
select throws_ok(format($$select public.save_body_measurement(jsonb_build_object('workspace_id', %L, 'client_id', %L,
  'measured_on', current_date::text, 'values', jsonb_build_object('body_fat_pct', 20), 'task_id', %L))$$, :'ws_a', :'a1', :'t_a2'),
  '42501', 'task not found', 'a client cannot complete another client''s task with a scan');
select throws_ok(format($$select public.save_body_measurement(jsonb_build_object('workspace_id', %L, 'client_id', %L,
  'measured_on', current_date::text, 'values', jsonb_build_object('body_fat_pct', 20), 'task_id', %L))$$, :'ws_a', :'a1', :'t_b1'),
  '42501', 'task not found', 'nor a task of another workspace');
select throws_ok(format($$select public.save_body_measurement(jsonb_build_object('workspace_id', %L, 'client_id', %L,
  'measured_on', current_date::text, 'values', jsonb_build_object('body_fat_pct', 20), 'task_id', %L))$$, :'ws_a', :'a1', :'t_todo'),
  '42501', 'task not found', 'a scan cannot complete the client''s own ordinary to-do');
select is((select count(*)::int from public.client_task_completions where task_id in (:'t_a2', :'t_b1', :'t_todo')), 0,
  'nothing was completed (and those refused saves added no scan)');
select throws_ok(format($$select public.save_body_measurement(jsonb_build_object('workspace_id', %L, 'client_id', %L,
  'measured_on', current_date::text, 'values', jsonb_build_object('body_fat_pct', 20), 'task_id', %L,
  'task_occurred_on', (current_date - 3)::text))$$, :'ws_a', :'a1', :'t_weekly'),
  '22023', null, 'a repeating task needs one of its occurrences');
select lives_ok(format($$select public.save_body_measurement(jsonb_build_object('id', %L, 'workspace_id', %L, 'client_id', %L,
  'measured_on', current_date::text, 'values', jsonb_build_object('body_fat_pct', 20), 'task_id', %L,
  'task_occurred_on', current_date::text))$$, :'s2', :'ws_a', :'a1', :'t_weekly'),
  'a scan completes this week''s occurrence of a weekly task');
select is((select occurred_on from public.client_task_completions where task_id = :'t_weekly'), current_date,
  'for that occurrence');

-- Rate limit: three new scans a day (s1 and s2 so far), weigh-ins not counted.
select lives_ok(format($$select public.save_body_measurement(jsonb_build_object('id', %L, 'workspace_id', %L, 'client_id', %L,
  'measured_on', current_date::text, 'values', jsonb_build_object('bmi', 24)))$$, :'s3', :'ws_a', :'a1'), 'the third scan of the day');
select throws_ok(format($$select public.save_body_measurement(jsonb_build_object('id', %L, 'workspace_id', %L, 'client_id', %L,
  'measured_on', current_date::text, 'values', jsonb_build_object('bmi', 24)))$$, :'s4', :'ws_a', :'a1'),
  'PT429', 'scan_limit', 'a fourth scan the same day is refused');
select lives_ok(format($$select public.save_body_measurement(jsonb_build_object('workspace_id', %L, 'client_id', %L,
  'measured_on', current_date::text, 'values', jsonb_build_object('weight_kg', 79.2)))$$, :'ws_a', :'a1'),
  'weigh-ins are not limited');
reset role;

-- ---------- Others ----------
select tests.act_as(:'a2');
select is((select count(*)::int from public.body_measurements where id = :'s1'), 0, 'another client does not see the scan');
reset role;
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.body_measurements where id = :'s1'), 0, 'another workspace''s coach does not see it');
reset role;
select tests.act_as(:'coach_a');
select is((select source from public.body_measurements where id = :'s1'), 'client', 'the coach sees the client''s scan, marked client');
select throws_ok(format($$select public.save_body_measurement(jsonb_build_object('id', %L, 'workspace_id', %L, 'client_id', %L,
  'measured_on', current_date::text, 'values', jsonb_build_object('weight_kg', 70)))$$, :'s1', :'ws_a', :'a1'),
  '42501', 'Add a new scan instead.', 'the coach cannot change a client''s scan');
select throws_ok(format($$select public.save_body_measurement(jsonb_build_object('workspace_id', %L, 'client_id', %L,
  'measured_on', current_date::text, 'values', jsonb_build_object('weight_kg', 70), 'task_id', %L))$$, :'ws_a', :'a1', :'t_a1'),
  '42501', null, 'only the client completes a task with a scan');
reset role;

-- ---------- A client's own metric (created_by_role 'client') is not part of a scan ----------
-- Made by the client themself (the write trigger sets created_by_role from the caller).
select tests.act_as(:'a1');
insert into public.custom_metrics (workspace_id, client_id, name, min, max)
  values (:'ws_a', :'a1', 'My hips', 1, 300) returning id as cm_own \gset
reset role;
select gen_random_uuid() as c1, gen_random_uuid() as c2 \gset
-- An older coach scan that already holds a value of it (as postgres).
insert into public.body_measurements (id, workspace_id, client_id, measured_on, entered_by, source)
  values (:'c2', :'ws_a', :'a1', current_date - 2, :'coach_a', 'coach');
insert into public.body_measurement_values (measurement_id, metric_key, value)
  values (:'c2', 'weight_kg', 80), (:'c2', 'custom:' || :'cm_own', 101);
select tests.act_as(:'coach_a');
select throws_ok(format($$select public.save_body_measurement(jsonb_build_object('id', %L, 'workspace_id', %L, 'client_id', %L,
  'measured_on', current_date::text, 'values', jsonb_build_object('weight_kg', 80, 'custom:' || %L, 100)))$$, :'c1', :'ws_a', :'a1', :'cm_own'),
  '23514', 'A client''s own metric is not part of a scan.', 'a new scan takes no value of a client-made metric, not even from the coach');
select lives_ok(format($$select public.save_body_measurement(jsonb_build_object('id', %L, 'workspace_id', %L, 'client_id', %L,
  'measured_on', (current_date - 2)::text, 'values', jsonb_build_object('weight_kg', 79, 'custom:' || %L, 101)))$$, :'c2', :'ws_a', :'a1', :'cm_own'),
  'a value already on the scan passes through the coach''s edit');
select lives_ok(format($$select public.save_body_measurement(jsonb_build_object('id', %L, 'workspace_id', %L, 'client_id', %L,
  'measured_on', (current_date - 2)::text, 'values', jsonb_build_object('weight_kg', 78)))$$, :'c2', :'ws_a', :'a1'),
  'an edit that leaves it out saves');
select is((select created_by_role from public.custom_metrics where id = :'cm_own') || ' ' ||
  (select value from public.body_measurement_values where measurement_id = :'c2' and metric_key = 'custom:' || :'cm_own')::text,
  'client 101', 'and keeps it (never removed by being left out)');
reset role;

-- ---------- Scan field settings ----------
select tests.act_as(:'coach_a');
select lives_ok(format($$insert into public.scan_field_settings (workspace_id, fields) values (%L, array['weight_kg', 'bfm_kg'])$$,
  :'ws_a'), 'the coach chooses the InBody fields');
select lives_ok(format($$update public.scan_field_settings set fields = array['weight_kg', 'seg_lean_ra_kg'] where workspace_id = %L$$,
  :'ws_a'), 'and changes them');
select throws_ok(format($$update public.scan_field_settings set fields = array['shoe_size'] where workspace_id = %L$$, :'ws_a'),
  '23514', null, 'only InBody sheet keys');
select throws_ok(format($$insert into public.scan_field_settings (workspace_id, fields) values (%L, array['weight_kg'])$$, :'ws_b'),
  '42501', null, 'not for another workspace');
reset role;
select tests.act_as(:'a1');
select is((select fields from public.scan_field_settings where workspace_id = :'ws_a'), array['weight_kg', 'seg_lean_ra_kg'],
  'a client reads their workspace''s choice');
update public.scan_field_settings set fields = array['weight_kg'] where workspace_id = :'ws_a';
select is((select fields from public.scan_field_settings where workspace_id = :'ws_a'), array['weight_kg', 'seg_lean_ra_kg'],
  'a client cannot change it');
reset role;
select tests.act_as(:'b1');
select is((select count(*)::int from public.scan_field_settings), 0, 'another workspace''s client reads nothing');
reset role;

-- ---------- Paused, locked-out client ----------
update public.app_config set billing_enforced = true, billing_lock_min_build = 30, ios_min_build = 30;
insert into public.paused_clients (workspace_id, user_id) values (:'ws_a', :'a2') on conflict do nothing;
select tests.act_as(:'a2');
select throws_ok(format($$select public.save_body_measurement(jsonb_build_object('workspace_id', %L, 'client_id', %L,
  'measured_on', current_date::text, 'values', jsonb_build_object('body_fat_pct', 20)))$$, :'ws_a', :'a2'),
  'PT429', null, 'a paused, locked-out client cannot save a scan');
reset role;

select * from finish();
rollback;
