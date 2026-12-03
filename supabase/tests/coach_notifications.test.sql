begin;
select plan(57);

-- Coach notifications (20261202130300_coach_notifications.sql): a value the client types in (or a weigh-in) puts one
-- bell line per coach of the workspace; a change to a still-unread line updates it. Apple Health imports and coach edits
-- add nothing. Each coach reads and marks only their own lines, and can keep both to one workspace.

select tests.create_user('cn-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('cn-coach-a2@t.local', 'Coach A2') as coach_a2 \gset
select tests.create_user('cn-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('cn-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('cn-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('CN Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('CN Workspace B', :'coach_b') as ws_b \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws_a', :'coach_a2', 'staff');
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_b', :'b1');
select tests.act_as(:'a1');
insert into public.custom_metrics (workspace_id, client_id, name, kind, unit_label, min, max)
values (:'ws_a', :'a1', 'Hips', 'length', 'cm', 1, 300) returning id as hips_m \gset
reset role;
select gen_random_uuid() as hips, gen_random_uuid() as c_row \gset

-- ---------- Structure ----------
select has_table('public', 'coach_notifications', 'coach_notifications exists');
select ok(not has_table_privilege('anon', 'public.coach_notifications', 'select')
  and not has_table_privilege('anon', 'public.coach_notifications', 'update')
  and not has_table_privilege('anon', 'public.coach_notifications', 'insert'), 'anon has no access');
select ok(has_table_privilege('authenticated', 'public.coach_notifications', 'select')
  and not has_table_privilege('authenticated', 'public.coach_notifications', 'insert')
  and not has_table_privilege('authenticated', 'public.coach_notifications', 'delete')
  and has_column_privilege('authenticated', 'public.coach_notifications', 'read_at', 'update')
  and not has_column_privilege('authenticated', 'public.coach_notifications', 'value', 'update')
  and not has_column_privilege('authenticated', 'public.coach_notifications', 'recipient_id', 'update'),
  'authenticated reads and sets read_at only');
select ok(exists (select 1 from pg_policy where polrelid = 'public.coach_notifications'::regclass
  and polname = 'coach_two_step' and not polpermissive), 'coach_two_step is restrictive');
select ok(not has_function_privilege('anon', 'public.mark_coach_notifications_read(uuid[], uuid, uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.mark_coach_notifications_read(uuid[], uuid, uuid)', 'execute'),
  'only signed-in users mark lines read');
select ok(not has_function_privilege('anon', 'public.unread_notification_client_ids(uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.unread_notification_client_ids(uuid)', 'execute'),
  'only signed-in users list unread clients');
select ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public'
  and tablename = 'coach_notifications'), 'coach_notifications is in the realtime publication');

-- ---------- What notifies ----------
select tests.act_as(:'a1');
insert into public.body_metrics (id, workspace_id, client_id, metric_key, value, measured_on, source, entered_by_role)
values (:'hips', :'ws_a', :'a1', 'custom:' || :'hips_m', 38.2, current_date, 'manual', 'client');
reset role;
select is((select count(*)::int from public.coach_notifications where client_id = :'a1'), 2,
  'every coach of the workspace is told');
select results_eq($$select recipient_id, kind, metric_key, value, body_metric_id, measurement_id, workspace_id
  from public.coach_notifications order by recipient_id$$,
  format($$select * from (values (%L::uuid, 'metric_logged', %L, 38.2::numeric, %L::uuid, null::uuid, %L::uuid),
    (%L::uuid, 'metric_logged', %L, 38.2::numeric, %L::uuid, null::uuid, %L::uuid)) v order by 1$$,
    :'coach_a', 'custom:' || :'hips_m', :'hips', :'ws_a', :'coach_a2', 'custom:' || :'hips_m', :'hips', :'ws_a'),
  'a logged line names the metric, value and row');

select tests.act_as(:'a1');
update public.body_metrics set value = 38.4 where id = :'hips';
reset role;
select is((select count(*)::int from public.coach_notifications where client_id = :'a1' and read_at is null), 2,
  'an unread line is updated, not duplicated');
select ok((select bool_and(value = 38.4 and kind = 'metric_logged') from public.coach_notifications),
  'the unread line carries the new value and stays "logged"');

select tests.act_as(:'a1');
update public.body_metrics set value = 38.4 where id = :'hips';
update public.body_metrics set measured_at = now() where id = :'hips';
reset role;
select is((select count(*)::int from public.coach_notifications), 2, 'an update that keeps value and date adds nothing');

select tests.act_as(:'a1');
select public.sync_apple_health_metrics(:'ws_a', jsonb_build_array(
  jsonb_build_object('external_id', 'cn-hk-1', 'metric_key', 'weight_kg', 'value', 80, 'measured_on', current_date)));
select public.sync_apple_health_metrics(:'ws_a', jsonb_build_array(
  jsonb_build_object('external_id', 'cn-hk-1', 'metric_key', 'weight_kg', 'value', 81, 'measured_on', current_date)));
reset role;
select is((select count(*)::int from public.body_metrics where external_id = 'cn-hk-1' and value = 81), 1,
  'the Apple Health import and re-sync happened');
select is((select count(*)::int from public.coach_notifications), 2, 'Apple Health imports never notify');

select tests.act_as(:'coach_a');
update public.body_metrics set value = 38.6 where id = :'hips';
reset role;
select is((select value from public.body_metrics where id = :'hips'), 38.6, 'the coach edited the client''s value');
select ok((select count(*) = 2 and bool_and(value = 38.4) from public.coach_notifications),
  'a coach editing a client''s value adds no line');

select tests.act_as(:'coach_a');
insert into public.body_metrics (id, workspace_id, client_id, metric_key, value, measured_on, source, entered_by_role)
values (:'c_row', :'ws_a', :'a1', 'waist_cm', 80, current_date, 'manual', 'coach');
select public.save_body_measurement(jsonb_build_object('workspace_id', :'ws_a', 'client_id', :'a1',
  'measured_on', current_date, 'values', jsonb_build_object('weight_kg', 79)));
reset role;
select is((select count(*)::int from public.coach_notifications), 2, 'a coach''s own entries notify nobody');

select tests.act_as(:'a1');
select public.save_body_measurement(jsonb_build_object('workspace_id', :'ws_a', 'client_id', :'a1',
  'measured_on', current_date, 'values', jsonb_build_object('weight_kg', 80))) as weigh_in \gset
reset role;
select is((select count(*)::int from public.coach_notifications), 4, 'a weigh-in notifies too');
select ok((select count(*) = 2 and bool_and(kind = 'metric_logged' and metric_key = 'weight_kg' and value = 80
    and body_metric_id is null)
  from public.coach_notifications where measurement_id = :'weigh_in'), 'the weigh-in line points at the measurement');

-- Re-saving the weigh-in with a new weight (save_body_measurement updates the value row in place).
select tests.act_as(:'a1');
select public.save_body_measurement(jsonb_build_object('id', :'weigh_in', 'workspace_id', :'ws_a', 'client_id', :'a1',
  'measured_on', current_date, 'values', jsonb_build_object('weight_kg', 81)));
reset role;
select ok((select count(*) = 2 and bool_and(kind = 'metric_logged' and value = 81 and read_at is null)
  from public.coach_notifications where measurement_id = :'weigh_in'), 'a changed weigh-in updates the unread lines');
select tests.act_as(:'a1');
select public.save_body_measurement(jsonb_build_object('id', :'weigh_in', 'workspace_id', :'ws_a', 'client_id', :'a1',
  'measured_on', current_date, 'values', jsonb_build_object('weight_kg', 81)));
reset role;
select is((select count(*)::int from public.coach_notifications), 4, 're-saving the same weight adds nothing');

select tests.act_as(:'b1');
insert into public.body_metrics (workspace_id, client_id, metric_key, value, measured_on, source, entered_by_role)
values (:'ws_b', :'b1', 'waist_cm', 70, current_date, 'manual', 'client');
reset role;
select is((select recipient_id from public.coach_notifications where client_id = :'b1'), :'coach_b'::uuid,
  'only the client''s own workspace hears of it');

-- ---------- Who sees and marks what ----------
select id as a2_line from public.coach_notifications where recipient_id = :'coach_a2' and measurement_id = :'weigh_in' \gset
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.coach_notifications), 2, 'a coach sees only their own lines');
select is((select count(*)::int from public.coach_notifications where client_id = :'b1'), 0,
  'a coach sees nothing of another workspace');
select throws_ok(format($$insert into public.coach_notifications (workspace_id, recipient_id, client_id, kind,
  metric_key, value, body_metric_id) values (%L, %L, %L, 'metric_logged', 'waist_cm', 1, %L)$$,
  :'ws_a', :'coach_a', :'a1', :'hips'), '42501', null, 'nobody inserts by hand');
select throws_ok($$update public.coach_notifications set value = 1$$, '42501', null, 'a line''s value is not editable');
select throws_ok($$delete from public.coach_notifications$$, '42501', null, 'nobody deletes by hand');
select is_empty(format($$update public.coach_notifications set read_at = now() where id = %L returning id$$, :'a2_line'),
  'a coach cannot mark another coach''s line');
select is(public.mark_coach_notifications_read(array[:'a2_line']::uuid[], null), 0,
  'nor through the function');
select is(public.mark_coach_notifications_read(null, :'a1'), 2, 'marking a client''s lines read');
select is(public.mark_coach_notifications_read(null, :'a1'), 0, 'read lines are not counted again');
reset role;

select tests.act_as(:'coach_a2');
select is((select count(*)::int from public.coach_notifications where read_at is null), 2,
  'another coach''s read state is separate');
select is(public.mark_coach_notifications_read(array[:'a2_line']::uuid[], null), 1, 'marking one line read by id');
reset role;

-- A change after the coach read the line: a new "changed" line for that coach; the other coach's unread line updates.
select tests.act_as(:'a1');
update public.body_metrics set value = 38.8 where id = :'hips';
reset role;
select results_eq(format($$select kind, value, read_at is null from public.coach_notifications
  where recipient_id = %L and body_metric_id = %L order by kind desc$$, :'coach_a', :'hips'),
  $$values ('metric_logged', 38.4::numeric, false), ('metric_changed', 38.8::numeric, true)$$,
  'a change after reading adds a "changed" line');
select results_eq(format($$select kind, value, read_at is null from public.coach_notifications
  where recipient_id = %L and body_metric_id = %L$$, :'coach_a2', :'hips'),
  $$values ('metric_logged', 38.8::numeric, true)$$, 'a still-unread line just takes the new value');

-- A date-only change: no line added or touched (it would read "changed Hips to <the same value>").
-- ctid changes when a row is updated, even inside this one transaction.
select array_agg(ctid::text || ':' || value::text order by id) as before_date from public.coach_notifications \gset
select tests.act_as(:'a1');
update public.body_metrics set measured_on = current_date - 1 where id = :'hips';
reset role;
select is((select array_agg(ctid::text || ':' || value::text order by id) from public.coach_notifications),
  :'before_date'::text[], 'a date-only change adds and updates nothing');

-- a1 now has two unread lines for coach_a (Hips changed, and a new Waist), still listed once.
select tests.act_as(:'a1');
insert into public.body_metrics (workspace_id, client_id, metric_key, value, measured_on, source, entered_by_role)
values (:'ws_a', :'a1', 'waist_cm', 81, current_date, 'manual', 'client');
reset role;
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.coach_notifications where client_id = :'a1' and read_at is null), 2,
  'coach_a has two unread lines about a1');
select results_eq($$select * from public.unread_notification_client_ids()$$, format('values (%L::uuid)', :'a1'),
  'a coach lists each client with unread lines once');
reset role;
select tests.act_as(:'coach_b');
select results_eq($$select b1 from (select * from public.unread_notification_client_ids()) t(b1)$$,
  format('values (%L::uuid)', :'b1'), 'coach_b lists only their own unread clients (none of ws_a)');
reset role;
select tests.act_as(:'a1');
select is((select count(*)::int from public.unread_notification_client_ids()), 0, 'a client lists no unread clients');
reset role;
select tests.act_as(:'coach_a');
select is(public.mark_coach_notifications_read(), 2, 'marking all of a coach''s lines read');
select is((select count(*)::int from public.unread_notification_client_ids()), 0, 'once read, no client is listed');
reset role;

select tests.act_as(:'coach_b');
select is((select count(*)::int from public.coach_notifications where workspace_id = :'ws_a'), 0,
  'coach_b sees nothing of ws_a');
select is(public.mark_coach_notifications_read(), 1, 'coach_b marks only their own line');
reset role;

select tests.act_as(:'a1');
select is((select count(*)::int from public.coach_notifications), 0, 'a client sees no coach notifications');
select is(public.mark_coach_notifications_read(), 0, 'a client marks nothing');
reset role;

-- Both coaches read the weigh-in line; a new weight then adds a "changed" line for each.
select tests.act_as(:'a1');
select public.save_body_measurement(jsonb_build_object('id', :'weigh_in', 'workspace_id', :'ws_a', 'client_id', :'a1',
  'measured_on', current_date, 'values', jsonb_build_object('weight_kg', 82)));
reset role;
select results_eq(format($$select kind, value, count(*)::int from public.coach_notifications
  where measurement_id = %L and read_at is null group by 1, 2$$, :'weigh_in'),
  $$values ('metric_changed', 82::numeric, 2)$$, 'a weigh-in changed after reading adds a "changed" line per coach');

select tests.act_as_anon();
select throws_ok($$select 1 from public.coach_notifications$$, '42501', null, 'anon cannot read the lines');
reset role;

-- A coach without a vouched session (two-step not done) sees nothing.
select tests.act_as_session(:'coach_a2', gen_random_uuid(), 'aal1');
select is((select count(*)::int from public.coach_notifications), 0, 'a coach without two-step sees nothing');
reset role;

-- A coach removed from the workspace no longer sees its lines.
delete from public.workspace_members where workspace_id = :'ws_a' and user_id = :'coach_a2';
select tests.act_as(:'coach_a2');
select is((select count(*)::int from public.coach_notifications), 0, 'a removed coach sees nothing');
reset role;

-- Deleting the value removes its lines.
delete from public.body_metrics where id = :'hips';
select is((select count(*)::int from public.coach_notifications where client_id = :'a1'), 6,
  'a deleted value takes its lines with it');

-- ---------- A coach of two workspaces ----------
-- coach_a also owns ws_c. Their weigh-in line about a1 (ws_a) is still unread; c1 logs a value in ws_c.
select tests.create_user('cn-c1@t.local', 'Client C1') as c1 \gset
select tests.create_workspace('CN Workspace C', :'coach_a') as ws_c \gset
select tests.add_client(:'ws_c', :'c1');
select tests.act_as(:'c1');
insert into public.body_metrics (workspace_id, client_id, metric_key, value, measured_on, source, entered_by_role)
values (:'ws_c', :'c1', 'waist_cm', 66, current_date, 'manual', 'client');
reset role;
select tests.act_as(:'coach_a');
select results_eq($$select * from public.unread_notification_client_ids() order by 1$$,
  format('select * from (values (%L::uuid), (%L::uuid)) v order by 1', :'a1', :'c1'),
  'without a workspace, unread clients of every workspace are listed');
select results_eq(format('select * from public.unread_notification_client_ids(%L)', :'ws_a'),
  format('values (%L::uuid)', :'a1'), 'unread clients of ws_a only');
select results_eq(format('select * from public.unread_notification_client_ids(%L)', :'ws_c'),
  format('values (%L::uuid)', :'c1'), 'unread clients of ws_c only');
select is(public.mark_coach_notifications_read(p_workspace => :'ws_c'), 1, 'mark all read in ws_c');
select is((select count(*)::int from public.coach_notifications where workspace_id = :'ws_a' and read_at is null), 1,
  'the ws_a line stays unread');
select is_empty(format('select * from public.unread_notification_client_ids(%L)', :'ws_c'),
  'ws_c has no unread clients left');
reset role;

select * from finish();
rollback;
