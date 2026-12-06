-- Swap today's workout (20261129100000_workout_swap.sql).
--   * client_settings: one row per client, allow_workout_swap off by default. The client's coach reads and changes it;
--     the client reads their own; other clients, other workspaces' coaches and anon see and change nothing.
--   * workout_logs.replaces_workout_id / swap_kind: a log the client started instead of today's planned workout. The
--     save's optional "swap" key sets it, only for the client's own planned workout of today and only while their
--     coach allows swapping; anything else is stored as none (never a refused save). A save without the key (every
--     older build, and the coach website) keeps what is stored, and the old unplanned path is never blocked.
begin;
select plan(46);

-- Fixtures (as postgres): workspace A (owner Ana, client Cleo, client Dev), workspace B (owner Ben, client Bea).
select tests.create_user('ws-owner-a@t.local', 'Ana Coach') as coach_a \gset
select tests.create_user('ws-cleo@t.local', 'Cleo Client') as cleo \gset
select tests.create_user('ws-dev@t.local', 'Dev Client') as dev \gset
select tests.create_user('ws-owner-b@t.local', 'Ben Coach') as coach_b \gset
select tests.create_user('ws-bea@t.local', 'Bea Client') as bea \gset
select tests.create_workspace('WS Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('WS Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'cleo');
select tests.add_client(:'ws_a', :'dev');
select tests.add_client(:'ws_b', :'bea');
select tests.create_exercise(null, 'WS Squat') as ex \gset
select tests.create_workout(:'ws_a', 'WS Today', :'cleo', current_date, :'ex') as w_today \gset
select tests.create_workout(:'ws_a', 'WS Last week', :'cleo', current_date - 5, :'ex') as w_old \gset
select tests.create_workout(:'ws_a', 'WS Dev today', :'dev', current_date, :'ex') as w_dev \gset

-- A one-exercise unplanned doc; `swap` is the "swap" key's value, or the key is left out ('absent').
create function pg_temp.ws_doc(id uuid, revision int, exercise_id uuid, swap jsonb, workout_id uuid default null)
returns jsonb language sql as $$
  select jsonb_build_object('id', id, 'workoutId', workout_id, 'name', 'Monday Upper', 'status', 'in_progress',
    'startedAt', now() - interval '30 minutes', 'finishedAt', null,
    'lastActivityAt', now() - interval '1 minute', 'autoFinished', false, 'revision', revision, 'notes', null,
    'blocks', jsonb_build_array(jsonb_build_object('id', ('7c' || substr(id::text, 3))::uuid, 'kind', 'straight',
      'exercises', jsonb_build_array(jsonb_build_object('id', ('7e' || substr(id::text, 3))::uuid,
        'exerciseId', exercise_id, 'exerciseName', 'X', 'trackingType', 'weight_reps', 'plannedWorkoutExerciseId', null,
        'swappedFromExerciseId', null, 'note', null,
        'sets', jsonb_build_array(jsonb_build_object('id', ('75' || substr(id::text, 3))::uuid, 'setType', 'normal',
          'target', jsonb_build_object('repsMin', 5, 'repsMax', 5, 'weightKg', null, 'durationS', null,
            'distanceM', null, 'toFailure', false, 'restSeconds', 90),
          'actualReps', null, 'actualWeightKg', null, 'actualDurationS', null, 'actualDistanceM', null,
          'completedAt', null)))))))
    || case when swap = '"absent"'::jsonb then '{}'::jsonb else jsonb_build_object('swap', swap) end;
$$;
create function pg_temp.swap_of(w uuid, kind text) returns jsonb language sql as $$
  select jsonb_build_object('replacesWorkoutId', w, 'kind', kind);
$$;
create function pg_temp.as_owner() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', '', true);
end;
$$;

\set l1 '6f000000-0000-4000-8000-000000000001'
\set l2 '6f000000-0000-4000-8000-000000000002'
\set l3 '6f000000-0000-4000-8000-000000000003'
\set l4 '6f000000-0000-4000-8000-000000000004'
\set l5 '6f000000-0000-4000-8000-000000000005'
\set l6 '6f000000-0000-4000-8000-000000000006'
\set l7 '6f000000-0000-4000-8000-000000000007'

-- ---------- client_settings: shape and privileges ----------
select ok((select relrowsecurity from pg_class where oid = 'public.client_settings'::regclass), 'client_settings has RLS on');
select col_default_is('public', 'client_settings', 'allow_workout_swap', 'false', 'swapping is off by default');
select col_not_null('public', 'client_settings', 'allow_workout_swap', 'allow_workout_swap is never null');
select table_privs_are('public', 'client_settings', 'anon', array[]::text[], 'anon has no rights on client_settings');
select ok(not has_table_privilege('authenticated', 'public.client_settings', 'delete'), 'nobody signed in deletes settings');
select ok(not has_column_privilege('authenticated', 'public.client_settings', 'workspace_id', 'update')
  and not has_column_privilege('authenticated', 'public.client_settings', 'user_id', 'update'),
  'a row can''t be moved to another client or workspace');
select ok(exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'client_settings'
  and policyname = 'coach_two_step' and permissive = 'RESTRICTIVE'), 'client_settings has the coach two-step policy');

-- ---------- The coach turns swapping on for Cleo ----------
select tests.act_as(:'coach_a');
select lives_ok(format($$insert into public.client_settings (workspace_id, user_id, allow_workout_swap) values (%L, %L, true)
  on conflict (workspace_id, user_id) do update set allow_workout_swap = excluded.allow_workout_swap$$, :'ws_a', :'cleo'),
  'the coach turns swapping on for his client');
select is((select allow_workout_swap from public.client_settings where user_id = :'cleo'), true, 'the coach reads it back');
select lives_ok(format($$update public.client_settings set allow_workout_swap = false where user_id = %L$$, :'cleo'),
  'the coach turns it off again');
select lives_ok(format($$update public.client_settings set allow_workout_swap = true where user_id = %L$$, :'cleo'),
  'and on');
select throws_ok(format($$insert into public.client_settings (workspace_id, user_id, allow_workout_swap) values (%L, %L, true)$$,
  :'ws_a', :'bea'), '42501', null, 'the coach can''t add a setting for another workspace''s client');
select throws_ok(format($$insert into public.client_settings (workspace_id, user_id, allow_workout_swap) values (%L, %L, true)$$,
  :'ws_b', :'bea'), '42501', null, 'or a row in another workspace');
select throws_ok(format($$insert into public.client_settings (workspace_id, user_id, allow_workout_swap) values (%L, %L, true)$$,
  :'ws_a', :'coach_a'), '42501', null, 'or for someone who isn''t a client');

-- ---------- Cross-workspace: coach B ----------
select pg_temp.as_owner();
insert into public.client_settings (workspace_id, user_id, allow_workout_swap) values (:'ws_b', :'bea', false);
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.client_settings where workspace_id = :'ws_a'), 0,
  'another workspace''s coach reads none of workspace A''s settings');
update public.client_settings set allow_workout_swap = false where user_id = :'cleo';
select pg_temp.as_owner();
select is((select allow_workout_swap from public.client_settings where user_id = :'cleo'), true,
  'and changes none of them');
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.client_settings), 1, 'he reads his own client''s');

-- ---------- The clients ----------
select tests.act_as(:'cleo');
select is((select allow_workout_swap from public.client_settings where user_id = :'cleo'), true, 'Cleo reads her own setting');
select is((select count(*)::int from public.client_settings), 1, 'and only hers');
update public.client_settings set allow_workout_swap = false where user_id = :'cleo';
select pg_temp.as_owner();
select is((select allow_workout_swap from public.client_settings where user_id = :'cleo'), true,
  'a client can''t change her own setting');
select tests.act_as(:'cleo');
select throws_ok(format($$insert into public.client_settings (workspace_id, user_id, allow_workout_swap) values (%L, %L, true)$$,
  :'ws_a', :'dev'), '42501', null, 'a client can''t turn it on for another client');
select tests.act_as(:'dev');
select is((select count(*)::int from public.client_settings), 0, 'another client of the same coach reads nothing (cross-client)');
select tests.act_as(:'bea');
select is((select count(*)::int from public.client_settings where workspace_id = :'ws_a'), 0,
  'another workspace''s client reads nothing (cross-workspace)');
select tests.act_as_anon();
select throws_ok('select count(*) from public.client_settings', '42501', null, 'anon can''t read settings');

-- ---------- workout_logs: the swap columns ----------
select pg_temp.as_owner();
select has_column('public', 'workout_logs', 'replaces_workout_id', 'a log can say which planned workout it replaced');
select has_column('public', 'workout_logs', 'swap_kind', 'and how (a past workout or built their own)');
-- No foreign key to workouts: a second one would make every workouts <-> workout_logs embed ambiguous for the
-- builds already on phones (fetchLogsForDays embeds workouts!inner).
select is((select count(*)::int from pg_constraint where conrelid = 'public.workout_logs'::regclass and contype = 'f'
  and confrelid = 'public.workouts'::regclass), 1, 'workout_logs still has exactly one foreign key to workouts');

-- Cleo swaps today's workout for a past one.
select tests.act_as(:'cleo');
select is(public.save_workout_log(pg_temp.ws_doc(:'l1', 1, :'ex', pg_temp.swap_of(:'w_today', 'past')))->>'applied', 'true',
  'the swapped-in workout saves');
select pg_temp.as_owner();
select results_eq(format($$select replaces_workout_id, swap_kind, workout_id from public.workout_logs where id = %L$$, :'l1'),
  format($$values (%L::uuid, 'past'::text, null::uuid)$$, :'w_today'),
  'it records the planned workout it replaced, and stays unplanned');
select is((select scheduled_on from public.workouts where id = :'w_today'), current_date, 'the planned workout stays on its day');

-- An older build (no "swap" key) keeps the link.
select tests.act_as(:'cleo');
select is(public.save_workout_log(pg_temp.ws_doc(:'l1', 2, :'ex', '"absent"'::jsonb))->>'applied', 'true',
  'a save without the key is applied');
select pg_temp.as_owner();
select is((select replaces_workout_id from public.workout_logs where id = :'l1'), :'w_today'::uuid,
  'and keeps the link');

-- Null clears it.
select tests.act_as(:'cleo');
select public.save_workout_log(pg_temp.ws_doc(:'l1', 3, :'ex', 'null'::jsonb));
select pg_temp.as_owner();
select results_eq(format($$select replaces_workout_id, swap_kind from public.workout_logs where id = %L$$, :'l1'),
  $$values (null::uuid, null::text)$$, 'a swap of null clears it');
select tests.act_as(:'cleo');
select public.save_workout_log(pg_temp.ws_doc(:'l1', 4, :'ex', pg_temp.swap_of(:'w_today', 'own')));
select pg_temp.as_owner();
select is((select swap_kind from public.workout_logs where id = :'l1'), 'own', 'built their own is recorded too');
update public.workout_logs set status = 'discarded' where id = :'l1';

-- Only today's planned workout: another day's is stored as none, the save still applies.
select tests.act_as(:'cleo');
select is(public.save_workout_log(pg_temp.ws_doc(:'l2', 1, :'ex', pg_temp.swap_of(:'w_old', 'past')))->>'applied', 'true',
  'a swap of another day''s workout still saves the workout');
select pg_temp.as_owner();
select is((select replaces_workout_id from public.workout_logs where id = :'l2'), null, 'but records no swap');
update public.workout_logs set status = 'discarded' where id = :'l2';

-- Cross-client: Dev's planned workout can't be named by Cleo.
select tests.act_as(:'cleo');
select is(public.save_workout_log(pg_temp.ws_doc(:'l3', 1, :'ex', pg_temp.swap_of(:'w_dev', 'past')))->>'applied', 'true',
  'naming another client''s workout still saves the workout');
select pg_temp.as_owner();
select is((select replaces_workout_id from public.workout_logs where id = :'l3'), null, 'but never links it (cross-client)');
update public.workout_logs set status = 'discarded' where id = :'l3';

-- Cross-workspace: Bea (allowed in B) can't name workspace A's workout.
select pg_temp.as_owner();
update public.client_settings set allow_workout_swap = true where user_id = :'bea';
select tests.act_as(:'bea');
select is(public.save_workout_log(pg_temp.ws_doc(:'l4', 1, :'ex', pg_temp.swap_of(:'w_today', 'past')))->>'applied', 'true',
  'another workspace''s client saves her own workout');
select pg_temp.as_owner();
select is((select replaces_workout_id from public.workout_logs where id = :'l4'), null, 'but never links workspace A''s workout (cross-workspace)');

-- A kind that isn't known, or a value that isn't an object: none, not refused.
select tests.act_as(:'cleo');
select is(public.save_workout_log(pg_temp.ws_doc(:'l5', 1, :'ex', pg_temp.swap_of(:'w_today', 'teleport')))->>'applied', 'true',
  'an unknown kind still saves');
select public.save_workout_log(pg_temp.ws_doc(:'l5', 2, :'ex', '"junk"'::jsonb));
select pg_temp.as_owner();
select is((select replaces_workout_id from public.workout_logs where id = :'l5'), null, 'and records no swap');
update public.workout_logs set status = 'discarded' where id = :'l5';

-- Switched off by the coach: the link isn't recorded, but the old "log a workout not on the plan" path still works.
select pg_temp.as_owner();
update public.client_settings set allow_workout_swap = false where user_id = :'cleo';
select tests.act_as(:'cleo');
select is(public.save_workout_log(pg_temp.ws_doc(:'l6', 1, :'ex', pg_temp.swap_of(:'w_today', 'own')))->>'applied', 'true',
  'with swapping off the workout still saves');
select pg_temp.as_owner();
select is((select replaces_workout_id from public.workout_logs where id = :'l6'), null, 'but records no swap');
update public.workout_logs set status = 'discarded' where id = :'l6';
select tests.act_as(:'cleo');
select is(public.save_workout_log(pg_temp.ws_doc(:'l7', 1, :'ex', '"absent"'::jsonb))->>'applied', 'true',
  'an older build''s unplanned workout (no key, swapping off) is never blocked');

-- A planned log never carries a swap.
select pg_temp.as_owner();
update public.client_settings set allow_workout_swap = true where user_id = :'cleo';
update public.workout_logs set status = 'discarded' where id = :'l7';
select tests.act_as(:'cleo');
select public.save_workout_log(pg_temp.ws_doc('6f000000-0000-4000-8000-000000000008', 1, :'ex',
  pg_temp.swap_of(:'w_today', 'past'), :'w_today'));
select pg_temp.as_owner();
select is((select replaces_workout_id from public.workout_logs where id = '6f000000-0000-4000-8000-000000000008'), null,
  'a log of the planned workout itself is not a swap');

select * from finish();
rollback;
