begin;
select plan(61);

-- Coach Home redesign (migration 20261203500000_coach_home.sql): each coach's own Home layout (coach_home_prefs,
-- save_coach_home_prefs) and the Client overview numbers (coach_home_overview).

-- Fixtures (as postgres): workspace A (owner Luca, staff Sam, clients Cora, Maya and Leo, Leo paused); workspace B
-- (owner Rafe, client Ivy).
select tests.create_user('ch-luca@t.local', 'Coach Luca') as luca \gset
select tests.create_user('ch-sam@t.local', 'Sam Staff') as sam \gset
select tests.create_user('ch-cora@t.local', 'Cora Lane') as cora \gset
select tests.create_user('ch-maya@t.local', 'Maya Reyes') as maya \gset
select tests.create_user('ch-leo@t.local', 'Leo Park') as leo \gset
select tests.create_user('ch-rafe@t.local', 'Rafe Doran') as rafe \gset
select tests.create_user('ch-ivy@t.local', 'Ivy Marsh') as ivy \gset
select tests.create_workspace('CH Workspace A', :'luca') as ws_a \gset
select tests.create_workspace('CH Workspace B', :'rafe') as ws_b \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws_a', :'sam', 'staff');
select tests.add_client(:'ws_a', :'cora');
select tests.add_client(:'ws_a', :'maya');
select tests.add_client(:'ws_a', :'leo');
select tests.add_client(:'ws_b', :'ivy');
select ((now() at time zone 'UTC')::date) as today \gset

create function pg_temp.as_owner() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', '', true);
end;
$$;

-- ======================================================================================================================
-- 1. coach_home_prefs
-- ======================================================================================================================

select ok((select relrowsecurity from pg_class where oid = 'public.coach_home_prefs'::regclass), 'coach_home_prefs has RLS on');
select table_privs_are('public', 'coach_home_prefs', 'anon', array[]::text[], 'anon has no rights on coach_home_prefs');
select table_privs_are('public', 'coach_home_prefs', 'service_role', array['SELECT', 'INSERT', 'UPDATE', 'DELETE'],
  'service_role has exactly select/insert/update/delete');
select ok(not has_column_privilege('authenticated', 'public.coach_home_prefs', 'coach_id', 'insert')
  and not has_column_privilege('authenticated', 'public.coach_home_prefs', 'coach_id', 'update')
  and not has_column_privilege('authenticated', 'public.coach_home_prefs', 'workspace_id', 'update'),
  'nobody sets coach_id, or moves a row to another workspace');
select is((select count(*)::int from pg_policies where tablename = 'coach_home_prefs' and policyname = 'coach_two_step' and permissive = 'RESTRICTIVE'),
  1, 'the coach two-step restrictive policy is on');

-- ---------- The owner saves his layout ----------
select tests.act_as(:'luca');
select lives_ok(format($$select public.save_coach_home_prefs(%L, array['overview','search','quick'], array['pinned'], array['activity'], '30d', null, null)$$, :'ws_a'),
  'the owner saves his layout');
select results_eq('select section_order, hidden, collapsed, period from public.coach_home_prefs',
  $$values (array['overview','search','quick']::text[], array['pinned']::text[], array['activity']::text[], '30d'::public.coach_home_period)$$,
  'he reads it back');
select is((select coach_id from public.coach_home_prefs), :'luca'::uuid, 'the row is his (coach_id defaults to him)');
select lives_ok(format($$select public.save_coach_home_prefs(%L, array['search'], '{}', '{}', 'custom', %L::date - 29, %L::date)$$, :'ws_a', :'today', :'today'),
  'saving again replaces it (custom range)');
select results_eq('select count(*)::int, max(period), max(period_to - period_from) from public.coach_home_prefs',
  $$values (1, 'custom'::public.coach_home_period, 29)$$, 'still one row, now the custom range');
select throws_ok(format($$update public.coach_home_prefs set coach_id = %L$$, :'sam'), '42501', null, 'he can''t hand his row to someone else');
select throws_ok(format($$insert into public.coach_home_prefs (coach_id, workspace_id) values (%L, %L)$$, :'sam', :'ws_a'), '42501', null,
  'or write a row for another coach');

-- ---------- Bad values ----------
select throws_ok(format($$select public.save_coach_home_prefs(%L, array['Bad Key'], '{}', '{}', '7d', null, null)$$, :'ws_a'), '23514', null,
  'a section key must be a short lowercase word');
select throws_ok(format($$select public.save_coach_home_prefs(%L, array_fill('a'::text, array[21]), '{}', '{}', '7d', null, null)$$, :'ws_a'), '23514', null,
  'at most 20 keys');
select throws_ok(format($$select public.save_coach_home_prefs(%L, array['search', null], '{}', '{}', '7d', null, null)$$, :'ws_a'), '23514', null,
  'no empty keys');
select throws_ok(format($$select public.save_coach_home_prefs(%L, array['search', ''], '{}', '{}', '7d', null, null)$$, :'ws_a'), '23514', null,
  'no empty-string keys');
select throws_ok(format($$select public.save_coach_home_prefs(%L, '{}', array[''], '{}', '7d', null, null)$$, :'ws_a'), '23514', null,
  'not even a lone empty-string key (it joins to the empty list)');
select throws_ok(format($$select public.save_coach_home_prefs(%L, '{}', '{}', array[''], '7d', null, null)$$, :'ws_a'), '23514', null,
  'in any of the three lists');
select throws_ok(format($$select public.save_coach_home_prefs(%L, '{}', '{}', '{}', 'year', null, null)$$, :'ws_a'), '22P02', null,
  'period is 7d, 30d or custom');
select lives_ok(format($$select public.save_coach_home_prefs(%L, array['search'], '{}', '{}', '7d')$$, :'ws_a'),
  'the dates can be left out for 7 or 30 days');
select throws_ok(format($$select public.save_coach_home_prefs(%L, '{}', '{}', '{}', 'custom', null, null)$$, :'ws_a'), '23514', null,
  'a custom period needs both dates');
select throws_ok(format($$select public.save_coach_home_prefs(%L, '{}', '{}', '{}', 'custom', %L::date, %L::date - 1)$$, :'ws_a', :'today', :'today'), '23514', null,
  'in order');
select throws_ok(format($$select public.save_coach_home_prefs(%L, '{}', '{}', '{}', 'custom', %L::date - 366, %L::date)$$, :'ws_a', :'today', :'today'), '23514', null,
  'and at most 366 days');
select throws_ok(format($$select public.save_coach_home_prefs(%L, '{}', '{}', '{}', '7d', %L::date, %L::date)$$, :'ws_a', :'today', :'today'), '23514', null,
  'dates only with a custom period');

-- ---------- Other coaches of the same workspace ----------
select tests.act_as(:'sam');
select is((select count(*)::int from public.coach_home_prefs), 0, 'the staff coach doesn''t see the owner''s layout');
select lives_ok(format($$select public.save_coach_home_prefs(%L, array['pinned'], '{}', '{}', '7d', null, null)$$, :'ws_a'),
  'and saves his own');
select is((select count(*)::int from public.coach_home_prefs), 1, 'he sees only his own');
select lives_ok(format($$update public.coach_home_prefs set hidden = array['search'] where coach_id = %L$$, :'luca'), 'staff: update of the owner''s row runs');
select lives_ok(format($$delete from public.coach_home_prefs where coach_id = %L$$, :'luca'), 'and delete runs');
select pg_temp.as_owner();
select results_eq(format('select hidden from public.coach_home_prefs where coach_id = %L', :'luca'), $$values ('{}'::text[])$$,
  'but neither changed nor deleted the owner''s row');

-- ---------- Another workspace's coach ----------
select tests.act_as(:'rafe');
select is((select count(*)::int from public.coach_home_prefs), 0, 'another workspace''s coach sees no layouts of A');
select throws_ok(format($$select public.save_coach_home_prefs(%L, '{}', '{}', '{}', '7d', null, null)$$, :'ws_a'), '42501', null,
  'and can''t save one in A');
select lives_ok(format($$delete from public.coach_home_prefs where workspace_id = %L$$, :'ws_a'), 'his delete in A runs');

-- ---------- Clients and anon ----------
select tests.act_as(:'cora');
select is((select count(*)::int from public.coach_home_prefs), 0, 'a client sees no layouts');
select throws_ok(format($$select public.save_coach_home_prefs(%L, '{}', '{}', '{}', '7d', null, null)$$, :'ws_a'), '42501', null,
  'and can''t save one');
select tests.act_as_anon();
select throws_ok('select count(*) from public.coach_home_prefs', '42501', null, 'anon can''t read coach_home_prefs');
select throws_ok(format($$select public.save_coach_home_prefs(%L, '{}', '{}', '{}', '7d', null, null)$$, :'ws_a'), '42501', null,
  'or call save_coach_home_prefs');

-- ---------- A coach without a vouched session (two-step not done) ----------
select tests.act_as_session(:'luca', gen_random_uuid(), 'aal1');
select is((select count(*)::int from public.coach_home_prefs), 0, 'an unvouched session doesn''t see his own layout');
select throws_ok(format($$select public.save_coach_home_prefs(%L, array['search'], '{}', '{}', '7d', null, null)$$, :'ws_a'), '42501', null,
  'and can''t save it');
select lives_ok(format($$delete from public.coach_home_prefs where coach_id = %L$$, :'luca'), 'his delete runs');
select pg_temp.as_owner();
select is((select count(*)::int from public.coach_home_prefs), 2, 'nobody else''s writes or deletes removed a row');

-- ---------- Leaving the workspace ----------
delete from public.workspace_members where workspace_id = :'ws_a' and user_id = :'sam';
select is((select count(*)::int from public.coach_home_prefs where coach_id = :'sam'), 0, 'a coach removed from the workspace loses his layout there');
select is((select count(*)::int from public.coach_home_prefs where coach_id = :'luca'), 1, 'the owner keeps his');

-- ======================================================================================================================
-- 2. coach_home_overview
-- ======================================================================================================================

-- Period: today - 6 .. today + 3 (UTC). Due = before today, or today when done; future days never.
-- Cora: w1 (-3, done), w2 (-2, not done), w3 (today, not done: not due), w4 (today, done), w5 (+2: never due),
--       w6 (-10: outside the period, done).
-- Maya: w7 (-1, swapped for a done workout: done), w8 (-1, own log in progress and a done swap: not done).
-- Leo (paused after his data is in): w9 (-1, done) is left out.
select tests.create_workout(:'ws_a', 'Upper Body', :'cora', :'today'::date - 3) as w1 \gset
select tests.create_workout(:'ws_a', 'Lower Strength', :'cora', :'today'::date - 2) as w2 \gset
select tests.create_workout(:'ws_a', 'Knee strengthening', :'cora', :'today'::date) as w3 \gset
select tests.create_workout(:'ws_a', 'Push Day', :'cora', :'today'::date) as w4 \gset
select tests.create_workout(:'ws_a', 'Pull Day', :'cora', :'today'::date + 2) as w5 \gset
select tests.create_workout(:'ws_a', 'Old Day', :'cora', :'today'::date - 10) as w6 \gset
select tests.create_workout(:'ws_a', 'Legs', :'maya', :'today'::date - 1) as w7 \gset
select tests.create_workout(:'ws_a', 'Arms', :'maya', :'today'::date - 1) as w8 \gset
select tests.create_workout(:'ws_a', 'Core', :'leo', :'today'::date - 1) as w9 \gset
select tests.create_workout(:'ws_b', 'Other', :'ivy', :'today'::date - 1) as wb \gset
select tests.create_log(:'ws_a', :'cora', :'w1') as l1 \gset
select tests.create_log(:'ws_a', :'cora', :'w4') as l4 \gset
select tests.create_log(:'ws_a', :'cora', :'w6') as l6 \gset
select tests.create_log(:'ws_a', :'maya', null) as l7 \gset
update public.workout_logs set replaces_workout_id = :'w7', swap_kind = 'past' where id = :'l7';
select tests.create_log(:'ws_a', :'maya', :'w8', 'in_progress') as l8 \gset
select tests.create_log(:'ws_a', :'maya', null) as l8s \gset
update public.workout_logs set replaces_workout_id = :'w8', swap_kind = 'own' where id = :'l8s';
select tests.create_log(:'ws_a', :'leo', :'w9') as l9 \gset
select tests.create_log(:'ws_b', :'ivy', :'wb') as lb \gset

-- PRs: Cora's w1 log broke two records on one exercise (counts once) and one on another; w6's PR is 10 days old;
-- PRs with a bad date (not a date, month 13, 31 February) are skipped without breaking the overview; Leo's and Ivy's never count.
insert into public.awards (log_id, client_id, workspace_id, result) values
  (:'l1', :'cora', :'ws_a', jsonb_build_object('prs', jsonb_build_array(
    jsonb_build_object('logId', :'l1', 'exerciseId', 'e1', 'kind', 'heaviest', 'achievedAt', to_char(now() - interval '2 days', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')),
    jsonb_build_object('logId', :'l1', 'exerciseId', 'e1', 'kind', 'e1rm', 'achievedAt', to_char(now() - interval '2 days', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')),
    jsonb_build_object('logId', :'l1', 'exerciseId', 'e2', 'kind', 'heaviest', 'achievedAt', to_char(now() - interval '2 days', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))))),
  (:'l6', :'cora', :'ws_a', jsonb_build_object('prs', jsonb_build_array(
    jsonb_build_object('logId', :'l6', 'exerciseId', 'e1', 'kind', 'heaviest', 'achievedAt', to_char(now() - interval '10 days', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))))),
  (:'l4', :'cora', :'ws_a', jsonb_build_object('prs', jsonb_build_array(
    jsonb_build_object('logId', :'l4', 'exerciseId', 'e3', 'kind', 'heaviest', 'achievedAt', 'not a date'), 'junk',
    jsonb_build_object('logId', :'l4', 'exerciseId', 'e4', 'kind', 'heaviest', 'achievedAt', to_char(now(), 'YYYY') || '-13-45T99:99'),
    jsonb_build_object('logId', :'l4', 'exerciseId', 'e5', 'kind', 'heaviest', 'achievedAt', to_char(now(), 'YYYY') || '-02-31T10:00:00Z'),
    jsonb_build_object('logId', :'l4', 'exerciseId', 'e6', 'kind', 'heaviest', 'achievedAt', 'nowT00:00')))),
  (:'l7', :'maya', :'ws_a', '{"prs": "not a list"}'),
  (:'l9', :'leo', :'ws_a', jsonb_build_object('prs', jsonb_build_array(
    jsonb_build_object('logId', :'l9', 'exerciseId', 'e1', 'kind', 'heaviest', 'achievedAt', to_char(now() - interval '1 day', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))))),
  (:'lb', :'ivy', :'ws_b', jsonb_build_object('prs', jsonb_build_array(
    jsonb_build_object('logId', :'lb', 'exerciseId', 'e1', 'kind', 'heaviest', 'achievedAt', to_char(now() - interval '1 day', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')))));

-- Forms: sent to Cora (returned), to Maya (not yet), to Cora 40 days ago (returned, outside), to Leo (paused), one the
-- coach filled in for Cora (not sent), and one in B.
select id as tpl_a from public.form_templates where workspace_id = :'ws_a' and ready_made \gset
select id as tpl_b from public.form_templates where workspace_id = :'ws_b' and ready_made \gset
insert into public.client_forms (workspace_id, client_id, template_id) values (:'ws_a', :'cora', :'tpl_a') returning id as f1 \gset
update public.client_forms set status = 'submitted' where id = :'f1';
insert into public.client_forms (workspace_id, client_id, template_id) values (:'ws_a', :'maya', :'tpl_a');
insert into public.client_forms (workspace_id, client_id, template_id) values (:'ws_a', :'cora', :'tpl_a') returning id as f3 \gset
-- (Back-dated before it is submitted: a returned form is locked.)
update public.client_forms set created_at = now() - interval '40 days' where id = :'f3';
update public.client_forms set status = 'submitted' where id = :'f3';
insert into public.client_forms (workspace_id, client_id, template_id) values (:'ws_a', :'leo', :'tpl_a');
insert into public.client_forms (workspace_id, client_id, template_id, filled_by) values (:'ws_a', :'cora', :'tpl_a', 'coach');
insert into public.client_forms (workspace_id, client_id, template_id) values (:'ws_b', :'ivy', :'tpl_b');
insert into public.paused_clients (workspace_id, user_id) values (:'ws_a', :'leo');

select tests.act_as(:'luca');
select results_eq(
  format($$select * from public.coach_home_overview(%L, %L::date - 6, %L::date + 3, 'UTC')$$, :'ws_a', :'today', :'today'),
  $$values (2, 1, 5, 3, 2, 1, 2)$$,
  'the owner gets active 2 (1 paused), 3 of 5 due workouts done, 1 of 2 forms returned, 2 new PRs');
select results_eq(
  format($$select due_workouts, done_workouts, forms_sent, new_prs from public.coach_home_overview(%L, %L::date - 29, %L::date, 'UTC')$$, :'ws_a', :'today', :'today'),
  $$values (6, 4, 2, 3)$$,
  'Last 30 days also counts the older workout and PR');
select results_eq(
  format($$select due_workouts, done_workouts, forms_sent, forms_returned, new_prs from public.coach_home_overview(%L, %L::date + 1, %L::date + 5, 'UTC')$$, :'ws_a', :'today', :'today'),
  $$values (0, 0, 0, 0, 0)$$,
  'a period in the future has nothing due');
select throws_ok(format($$select * from public.coach_home_overview(%L, %L::date, %L::date - 1, 'UTC')$$, :'ws_a', :'today', :'today'), '22023', null,
  'a reversed period is refused');
select throws_ok(format($$select * from public.coach_home_overview(%L, %L::date - 366, %L::date, 'UTC')$$, :'ws_a', :'today', :'today'), '22023', null,
  'a period over 366 days is refused');
select lives_ok(format($$select * from public.coach_home_overview(%L, %L::date - 365, %L::date, 'UTC')$$, :'ws_a', :'today', :'today'),
  '366 days is fine');
select throws_ok(format($$select * from public.coach_home_overview(%L, %L::date - 6, %L::date, 'Nowhere/Town')$$, :'ws_a', :'today', :'today'), '22023', null,
  'an unknown time zone is refused');
select throws_ok(format($$select * from public.coach_home_overview(%L, null, %L::date, 'UTC')$$, :'ws_a', :'today'), '22023', null,
  'a missing date is refused');

-- ---------- Who may ask ----------
select tests.act_as(:'rafe');
select throws_ok(format($$select * from public.coach_home_overview(%L, %L::date - 6, %L::date, 'UTC')$$, :'ws_a', :'today', :'today'), '42501', null,
  'another workspace''s coach can''t read A''s numbers');
select results_eq(
  format($$select active_clients, due_workouts, done_workouts, forms_sent, new_prs from public.coach_home_overview(%L, %L::date - 6, %L::date, 'UTC')$$, :'ws_b', :'today', :'today'),
  $$values (1, 1, 1, 1, 1)$$,
  'and his own numbers hold only B''s data');
select tests.act_as(:'cora');
select throws_ok(format($$select * from public.coach_home_overview(%L, %L::date - 6, %L::date, 'UTC')$$, :'ws_a', :'today', :'today'), '42501', null,
  'a client can''t read them');
select tests.act_as_session(:'luca', gen_random_uuid(), 'aal1');
select throws_ok(format($$select * from public.coach_home_overview(%L, %L::date - 6, %L::date, 'UTC')$$, :'ws_a', :'today', :'today'), '42501', null,
  'nor can the owner without a vouched session');
select tests.act_as_anon();
select throws_ok(format($$select * from public.coach_home_overview(%L, %L::date - 6, %L::date, 'UTC')$$, :'ws_a', :'today', :'today'), '42501', null,
  'nor anon');
select pg_temp.as_owner();

select ok(not has_function_privilege('anon', 'public.coach_home_overview(uuid, date, date, text)', 'execute')
  and not has_function_privilege('anon', 'public.save_coach_home_prefs(uuid, text[], text[], text[], public.coach_home_period, date, date)', 'execute'),
  'anon can''t call either function');
select is((select prosecdef from pg_proc where proname = 'save_coach_home_prefs' and pronamespace = 'public'::regnamespace), false,
  'save_coach_home_prefs runs as the caller (RLS applies)');
select is((select proconfig from pg_proc where proname = 'coach_home_overview' and pronamespace = 'public'::regnamespace), array['search_path=""'],
  'coach_home_overview has an empty search_path');
select ok(pg_get_functiondef('public.coach_home_overview(uuid, date, date, text)'::regprocedure) ~ 'w\.client_id is not null',
  'the overview names client_id is not null, so the partial workouts index applies');
select ok(to_regclass('public.workouts_workspace_calendar_idx') is not null and to_regclass('public.client_forms_sent_idx') is not null
  and to_regclass('public.awards_workspace_created_idx') is not null, 'the overview''s indexes exist');

select * from finish();
rollback;
