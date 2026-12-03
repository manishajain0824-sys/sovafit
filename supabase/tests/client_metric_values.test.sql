begin;
select plan(42);

-- Client metric values (20261202130100_client_metric_values.sql): a client logs values of the custom metrics they see
-- (all-client ones, their coach's one-client ones for them, their own); nobody logs one client's metric on another;
-- the coach changes and deletes every typed value (marked edited_by / edited_by_role) and deletes Apple Health values;
-- a client changes and deletes only their own entries.

select tests.create_user('cmv-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('cmv-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('cmv-a2@t.local', 'Client A2') as a2 \gset
select tests.create_user('cmv-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('cmv-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('CMV Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('CMV Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_b', :'b1');
insert into public.custom_metrics (workspace_id, name, kind, unit_label, min, max)
values (:'ws_a', 'All m', 'number', '', 1, 100) returning id as all_m \gset
insert into public.custom_metrics (workspace_id, client_id, name, kind, unit_label, min, max)
values (:'ws_a', :'a1', 'Biceps A1', 'length', 'cm', 1, 100) returning id as a1_coach \gset
select tests.act_as(:'a1');
insert into public.custom_metrics (workspace_id, client_id, name, kind, unit_label, min, max)
values (:'ws_a', :'a1', 'Hips', 'length', 'cm', 1, 300) returning id as a1_own \gset
reset role;
select tests.act_as(:'a2');
insert into public.custom_metrics (workspace_id, client_id, name, kind, unit_label, min, max)
values (:'ws_a', :'a2', 'Calf', 'number', '', 1, 100) returning id as a2_own \gset
reset role;
select gen_random_uuid() as c_man, gen_random_uuid() as a1_man, gen_random_uuid() as c_man2, gen_random_uuid() as a2_man \gset

-- Rows: a coach-entered value for a1, a value a1 typed, and two of a1's Apple Health imports.
select tests.act_as(:'coach_a');
insert into public.body_metrics (id, workspace_id, client_id, metric_key, value, measured_on, source, entered_by_role)
values (:'c_man', :'ws_a', :'a1', 'custom:' || :'all_m', 10, current_date, 'manual', 'coach');
reset role;
select tests.act_as(:'a1');
insert into public.body_metrics (id, workspace_id, client_id, metric_key, value, measured_on, source, entered_by_role)
values (:'a1_man', :'ws_a', :'a1', 'waist_cm', 80, current_date, 'manual', 'client');
select public.sync_apple_health_metrics(:'ws_a', jsonb_build_array(
  jsonb_build_object('external_id', 'cmv-hk-1', 'metric_key', 'weight_kg', 'value', 80, 'measured_on', current_date),
  jsonb_build_object('external_id', 'cmv-hk-2', 'metric_key', 'resting_hr_bpm', 'value', 60, 'measured_on', current_date)));
reset role;
select id as a1_ah from public.body_metrics where external_id = 'cmv-hk-1' \gset
select id as a1_ah2 from public.body_metrics where external_id = 'cmv-hk-2' \gset

-- ---------- Structure ----------
select has_column('public', 'body_metrics', 'edited_by', 'body_metrics has edited_by');
select has_column('public', 'body_metrics', 'edited_by_role', 'body_metrics has edited_by_role');
select ok(not has_column_privilege('authenticated', 'public.body_metrics', 'edited_by', 'insert')
  and not has_column_privilege('authenticated', 'public.body_metrics', 'edited_by', 'update')
  and not has_column_privilege('authenticated', 'public.body_metrics', 'edited_by_role', 'insert')
  and not has_column_privilege('authenticated', 'public.body_metrics', 'edited_by_role', 'update'),
  'who edited a value is never written by hand');
select ok((select edited_by is null and edited_by_role is null from public.body_metrics where id = :'a1_man'),
  'a new value has no editor');

-- ---------- Client inserts ----------
select tests.act_as(:'a1');
select lives_ok(format($$insert into public.body_metrics (workspace_id, client_id, metric_key, value, measured_on,
  source, entered_by_role) values (%L, %L, %L, 90, current_date, 'manual', 'client')$$, :'ws_a', :'a1', 'custom:' || :'a1_own'),
  'a client logs their own metric');
select lives_ok(format($$insert into public.body_metrics (workspace_id, client_id, metric_key, value, measured_on,
  source, entered_by_role) values (%L, %L, %L, 20, current_date, 'manual', 'client')$$, :'ws_a', :'a1', 'custom:' || :'all_m'),
  'a client logs an all-client metric');
select lives_ok(format($$insert into public.body_metrics (workspace_id, client_id, metric_key, value, measured_on,
  source, entered_by_role) values (%L, %L, %L, 30, current_date, 'manual', 'client')$$, :'ws_a', :'a1', 'custom:' || :'a1_coach'),
  'a client logs their coach''s one-client metric');
select throws_ok(format($$insert into public.body_metrics (workspace_id, client_id, metric_key, value, measured_on,
  source, entered_by_role) values (%L, %L, %L, 30, current_date, 'manual', 'client')$$, :'ws_a', :'a1', 'custom:' || :'a2_own'),
  '23514', null, 'a client cannot log another client''s metric');
select throws_ok(format($$insert into public.body_metrics (workspace_id, client_id, metric_key, value, measured_on,
  source, entered_by_role) values (%L, %L, %L, 500, current_date, 'manual', 'client')$$, :'ws_a', :'a1', 'custom:' || :'a1_own'),
  '23514', null, 'a client''s value stays inside the metric''s range');
select throws_ok(format($$select public.sync_apple_health_metrics(%L, jsonb_build_array(jsonb_build_object(
  'external_id', 'cmv-x', 'metric_key', %L, 'value', 50, 'measured_on', current_date)))$$, :'ws_a', 'custom:' || :'a1_own'),
  '23514', null, 'Apple Health still cannot import a custom metric');
reset role;

-- ---------- Coach inserts ----------
select tests.act_as(:'coach_a');
select throws_ok(format($$insert into public.body_metrics (workspace_id, client_id, metric_key, value, measured_on,
  source, entered_by_role) values (%L, %L, %L, 30, current_date, 'manual', 'coach')$$, :'ws_a', :'a2', 'custom:' || :'a1_coach'),
  '23514', null, 'the coach cannot log a1''s metric on a2');
select throws_ok(format($$insert into public.body_metrics (workspace_id, client_id, metric_key, value, measured_on,
  source, entered_by_role) values (%L, %L, %L, 30, current_date, 'manual', 'coach')$$, :'ws_a', :'a2', 'custom:' || :'a1_own'),
  '23514', null, 'nor a1''s own metric on a2');
select lives_ok(format($$insert into public.body_metrics (workspace_id, client_id, metric_key, value, measured_on,
  source, entered_by_role) values (%L, %L, %L, 95, current_date, 'manual', 'coach')$$, :'ws_a', :'a1', 'custom:' || :'a1_own'),
  'the coach logs a client-made metric for that client');
select lives_ok(format($$insert into public.body_metrics (id, workspace_id, client_id, metric_key, value, measured_on,
  source, entered_by_role) values (%L, %L, %L, %L, 40, current_date, 'manual', 'coach')$$, :'c_man2', :'ws_a', :'a2', 'custom:' || :'all_m'),
  'the coach logs an all-client metric for any client');
reset role;
select tests.act_as(:'b1');
select throws_ok(format($$insert into public.body_metrics (workspace_id, client_id, metric_key, value, measured_on,
  source, entered_by_role) values (%L, %L, %L, 30, current_date, 'manual', 'client')$$, :'ws_b', :'b1', 'custom:' || :'all_m'),
  '23514', null, 'a client cannot log another workspace''s metric');
reset role;

-- ---------- Edits by the client ----------
select tests.act_as(:'a1');
select is_empty(format($$update public.body_metrics set value = 11 where id = %L returning id$$, :'c_man'),
  'a client cannot change the coach''s value');
select is_empty(format($$delete from public.body_metrics where id = %L returning id$$, :'c_man'),
  'a client cannot delete the coach''s value');
select lives_ok(format($$update public.body_metrics set value = 81 where id = %L$$, :'a1_man'),
  'a client changes their own typed value');
select is((select edited_by_role from public.body_metrics where id = :'a1_man'), 'client', 'edited_by_role client');
select is((select edited_by from public.body_metrics where id = :'a1_man'), :'a1'::uuid, 'edited_by is the client');
reset role;

-- ---------- Edits by the coach ----------
select tests.act_as(:'coach_a');
select isnt_empty(format($$update public.body_metrics set value = 82 where id = %L returning id$$, :'a1_man'),
  'the coach changes a client-entered value');
select is((select edited_by from public.body_metrics where id = :'a1_man'), :'coach_a'::uuid, 'edited_by is the coach');
select is((select edited_by_role from public.body_metrics where id = :'a1_man'), 'coach', 'edited_by_role coach');
select is((select entered_by_role || '/' || entered_by::text from public.body_metrics where id = :'a1_man'),
  'client/' || :'a1', 'still the client''s entry');
select is_empty(format($$update public.body_metrics set value = 90 where id = %L returning id$$, :'a1_ah'),
  'the coach cannot change an Apple Health value');
reset role;

-- The client can still change it after the coach did. Saving it unchanged first is not an edit.
select tests.act_as(:'a1');
select isnt_empty(format($$update public.body_metrics set value = value where id = %L returning id$$, :'a1_man'),
  'the client saves the value unchanged');
select is((select edited_by_role || '/' || edited_by::text from public.body_metrics where id = :'a1_man'),
  'coach/' || :'coach_a', 'an update that changes nothing keeps the last editor (the coach)');
select isnt_empty(format($$update public.body_metrics set value = 83 where id = %L returning id$$, :'a1_man'),
  'the client changes their value after the coach edited it');
select is((select edited_by_role from public.body_metrics where id = :'a1_man'), 'client', 'edited_by_role back to client');
reset role;

-- ---------- Cross-workspace / cross-client ----------
select tests.act_as(:'coach_b');
select is_empty(format($$update public.body_metrics set value = 50 where workspace_id = %L returning id$$, :'ws_a'),
  'coach_b changes nothing in ws_a');
select is_empty(format($$delete from public.body_metrics where workspace_id = %L returning id$$, :'ws_a'),
  'coach_b deletes nothing in ws_a');
reset role;
select tests.act_as(:'a2');
select is_empty(format($$update public.body_metrics set value = 50 where client_id = %L returning id$$, :'a1'),
  'a2 changes nothing of a1''s');
select is_empty(format($$delete from public.body_metrics where client_id = %L returning id$$, :'a1'),
  'a2 deletes nothing of a1''s');
reset role;
select tests.act_as(:'a1');
select is_empty(format($$update public.body_metrics set value = 50 where id = %L returning id$$, :'c_man2'),
  'a1 cannot change a value of a2');
reset role;

-- ---------- Apple Health: the sync still updates, the client still deletes ----------
select tests.act_as(:'a1');
select is(public.sync_apple_health_metrics(:'ws_a', jsonb_build_array(
  jsonb_build_object('external_id', 'cmv-hk-2', 'metric_key', 'resting_hr_bpm', 'value', 58, 'measured_on', current_date))),
  1, 'a re-sync still updates the client''s Apple Health value');
reset role;
select is((select value from public.body_metrics where id = :'a1_ah2'), 58::numeric, 'with the new value');
select ok((select edited_by is null and edited_by_role is null from public.body_metrics where id = :'a1_ah2'),
  'a re-sync is an import, not an edit (no editor)');

-- ---------- Deletes ----------
select tests.act_as(:'coach_a');
select isnt_empty(format($$delete from public.body_metrics where id = %L returning id$$, :'a1_ah'),
  'the coach deletes an Apple Health value');
select isnt_empty(format($$delete from public.body_metrics where id = %L returning id$$, :'a1_man'),
  'the coach deletes a client-entered value');
reset role;
select tests.act_as(:'a1');
select isnt_empty(format($$delete from public.body_metrics where id = %L returning id$$, :'a1_ah2'),
  'the client deletes their own Apple Health value');
reset role;

-- ---------- A removed client: the coach still deletes their typed values ----------
select tests.act_as(:'a2');
insert into public.body_metrics (id, workspace_id, client_id, metric_key, value, measured_on, source, entered_by_role)
values (:'a2_man', :'ws_a', :'a2', 'waist_cm', 75, current_date, 'manual', 'client');
reset role;
delete from public.workspace_members where workspace_id = :'ws_a' and user_id = :'a2';
select tests.act_as(:'coach_a');
select is_empty(format($$update public.body_metrics set value = 76 where id = %L returning id$$, :'a2_man'),
  'the coach cannot change a removed client''s value');
select isnt_empty(format($$delete from public.body_metrics where id = %L returning id$$, :'a2_man'),
  'the coach deletes a removed client''s client-entered value');
reset role;

select * from finish();
rollback;
