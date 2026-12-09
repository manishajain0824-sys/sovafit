-- Workout swap: alternates on program days and the switch for all clients (20261208950000_workout_swap_alternates.sql).
--   * program_workout_alternates: coach-only (RLS); other workspaces' coaches, clients and anon see and write nothing.
--   * swap_alternates / swap_alternate_workout answer only for the caller's own planned program workout.
--   * set_planned_swap: an alternate of that day works with the switch off; anything else still needs it on; another
--     client's workout, a workout that isn't an alternate, or another workspace's workout is refused.
--   * The coach's bell gets one line per swapped workout; Undo removes it.
--   * set_workout_swap_for_all: only a coach of the workspace; new clients follow the default.
begin;
select plan(52);

-- Fixtures (as postgres): workspace A (coach A, Client A, Client B), workspace B (coach B, Client C).
select tests.create_user('wsa-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('wsa-client-a@t.local', 'Client A') as client_a \gset
select tests.create_user('wsa-client-b@t.local', 'Client B') as client_b \gset
select tests.create_user('wsa-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('wsa-client-c@t.local', 'Client C') as client_c \gset
select tests.create_user('wsa-client-d@t.local', 'Client D') as client_d \gset
select tests.create_workspace('WSA Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('WSA Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'client_a');
select tests.add_client(:'ws_a', :'client_b');
select tests.add_client(:'ws_b', :'client_c');
select tests.create_exercise(null, 'WSA Row') as ex \gset
-- Library workouts.
select tests.create_workout(:'ws_a', 'Upper B - Pull', null, null, :'ex') as lib_main \gset
select tests.create_workout(:'ws_a', 'Zone 2 Cardio', null, null, :'ex') as lib_alt1 \gset
select tests.create_workout(:'ws_a', 'Pull - Dumbbells only', null, null, :'ex') as lib_alt2 \gset
select tests.create_workout(:'ws_a', 'Lower - Squat', null, null, :'ex') as lib_other \gset
select tests.create_workout(:'ws_b', 'WSA B library', null, null, :'ex') as lib_b \gset
-- Program (2 weeks) with Upper B on week 1 day 1, assigned to Client A from her today.
insert into public.programs (workspace_id, name, weeks) values (:'ws_a', 'WSA Program', 2) returning id as prog \gset
insert into public.programs (workspace_id, name, weeks) values (:'ws_b', 'WSA B Program', 1) returning id as prog_b \gset
insert into public.program_workouts (program_id, week, day, workout_id) values (:'prog', 1, 1, :'lib_main');
select public.client_today(:'client_a', :'ws_a') as today_a \gset
insert into public.program_assignments (workspace_id, client_id, program_id, program_name, weeks, start_date)
values (:'ws_a', :'client_a', :'prog', 'WSA Program', 2, :'today_a') returning id as asg \gset
select set_config('caltracker.system_write', 'on', true);
insert into public.workouts (workspace_id, client_id, scheduled_on, planned_on, assignment_id, source_workout_id, name)
values (:'ws_a', :'client_a', :'today_a', :'today_a', :'asg', :'lib_main', 'Upper B - Pull') returning id as w_today \gset
select set_config('caltracker.system_write', '', true);
select tests.create_workout(:'ws_a', 'Client A own', :'client_a', (:'today_a')::date + 3, :'ex') as w_own \gset
select tests.create_workout(:'ws_a', 'Client B today', :'client_b', current_date, :'ex') as w_b \gset

create function pg_temp.as_owner() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', '', true);
end;
$$;

-- ---------- Shape and privileges ----------
select ok((select relrowsecurity from pg_class where oid = 'public.program_workout_alternates'::regclass),
  'program_workout_alternates has RLS on');
select table_privs_are('public', 'program_workout_alternates', 'anon', array[]::text[], 'anon has no rights on alternates');
select ok(exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'program_workout_alternates'
  and policyname = 'coach_two_step' and permissive = 'RESTRICTIVE'), 'alternates have the coach two-step policy');
select ok(not has_function_privilege('anon', 'public.swap_alternates(uuid[])', 'execute'), 'anon can''t list alternates');
select ok(not has_function_privilege('anon', 'public.set_workout_swap_for_all(uuid, boolean, boolean)', 'execute'),
  'anon can''t change the switch for all');

-- ---------- The coach adds alternates ----------
select tests.act_as(:'coach_a');
select is(public.set_program_day_alternates(:'prog', 1::smallint, 1::smallint, array[:'lib_alt1', :'lib_alt2']::uuid[], true), 4,
  'the same alternates on day 1 of every week (2 weeks x 2)');
select is(public.set_program_day_alternates(:'prog', 1::smallint, 1::smallint, array[:'lib_alt1', :'lib_alt2', :'lib_alt1']::uuid[]), 2,
  'week 1 only, a repeat counted once');
select results_eq(format($$select week::int, workout_id from public.program_workout_alternates where program_id = %L order by week, position$$, :'prog'),
  format($$values (1, %L::uuid), (1, %L::uuid), (2, %L::uuid), (2, %L::uuid)$$, :'lib_alt1', :'lib_alt2', :'lib_alt1', :'lib_alt2'),
  'week 2 kept its own; week 1 in the order given');
select throws_ok(format($$select public.set_program_day_alternates(%L, 1::smallint, 2::smallint, array[%L]::uuid[])$$, :'prog', :'lib_b'),
  '42501', null, 'another workspace''s workout can''t be an alternate (cross-workspace)');
select throws_ok(format($$select public.set_program_day_alternates(%L, 3::smallint, 1::smallint, array[%L]::uuid[])$$, :'prog', :'lib_alt1'),
  '22023', null, 'a week past the program''s end is refused');
select throws_ok(format($$insert into public.program_workout_alternates (program_id, week, day, workout_id) values (%L, 1, 1, %L)$$, :'prog_b', :'lib_alt1'),
  '42501', null, 'coach A can''t add to workspace B''s program (cross-workspace)');

select tests.act_as(:'coach_b');
select is((select count(*)::int from public.program_workout_alternates where program_id = :'prog'), 0,
  'another workspace''s coach sees none of them (cross-workspace)');
select throws_ok(format($$select public.set_program_day_alternates(%L, 1::smallint, 1::smallint, array[]::uuid[])$$, :'prog'),
  '42501', null, 'another workspace''s coach can''t change them (cross-workspace)');
select is((select count(*)::int from public.swap_alternates(array[:'w_today']::uuid[])), 0,
  'another workspace''s coach gets no swap choices for the client');

select tests.act_as(:'client_a');
select is((select count(*)::int from public.program_workout_alternates), 0, 'a client never reads the table itself');
select throws_ok(format($$insert into public.program_workout_alternates (program_id, week, day, workout_id) values (%L, 1, 2, %L)$$, :'prog', :'lib_alt1'),
  '42501', null, 'a client can''t add alternates');
select throws_ok(format($$select public.set_program_day_alternates(%L, 1::smallint, 1::smallint, array[]::uuid[])$$, :'prog'),
  '42501', null, 'a client can''t change alternates');

-- ---------- The client's choices ----------
select results_eq(format($$select alternate_id, name, exercise_count from public.swap_alternates(array[%L, %L]::uuid[])$$, :'w_today', :'w_b'),
  format($$values (%L::uuid, 'Zone 2 Cardio'::text, 1), (%L::uuid, 'Pull - Dumbbells only'::text, 1)$$, :'lib_alt1', :'lib_alt2'),
  'Client A gets her day''s alternates (and nothing for Client B''s workout)');
select is((public.swap_alternate_workout(:'w_today', :'lib_alt1')) ->> 'name', 'Zone 2 Cardio', 'and an alternate''s workout tree');
select is(jsonb_array_length(public.swap_alternate_workout(:'w_today', :'lib_alt1') -> 'workout_blocks' -> 0 -> 'workout_exercises' -> 0 -> 'workout_sets'), 2,
  'the tree has its sets');
select is(public.swap_alternate_workout(:'w_today', :'lib_other'), null, 'a library workout that isn''t an alternate stays hidden');

select tests.act_as(:'client_b');
select is((select count(*)::int from public.swap_alternates(array[:'w_today']::uuid[])), 0,
  'another client gets nothing for Client A''s workout (cross-client)');
select is(public.swap_alternate_workout(:'w_today', :'lib_alt1'), null, 'nor its alternate''s tree (cross-client)');
select throws_ok(format($$select public.set_planned_swap(%L, 'alternate', %L)$$, :'w_today', :'lib_alt1'),
  '42501', null, 'another client can''t swap Client A''s workout (cross-client)');

select tests.act_as(:'client_c');
select is((select count(*)::int from public.swap_alternates(array[:'w_today']::uuid[])), 0,
  'another workspace''s client gets nothing (cross-workspace)');

-- ---------- Swapping with the switch off (no client_settings row) ----------
select tests.act_as(:'client_a');
select is((public.set_planned_swap(:'w_today', 'alternate', :'lib_alt1')).name, 'Zone 2 Cardio',
  'with the switch off she can still pick the coach''s alternate');
select throws_ok(format($$select public.set_planned_swap(%L, 'alternate', %L)$$, :'w_today', :'lib_other'),
  '42501', null, 'a library workout that isn''t an alternate for that day is refused');
select throws_ok(format($$select public.set_planned_swap(%L, 'alternate', %L)$$, :'w_today', :'lib_b'),
  '42501', null, 'another workspace''s workout is refused (cross-workspace)');
select throws_ok(format($$select public.set_planned_swap(%L, 'coach', %L)$$, :'w_today', :'w_own'),
  '42501', null, 'any other program workout needs the switch on');
select throws_ok(format($$select public.set_planned_swap(%L, 'alternate', %L)$$, :'w_own', :'lib_alt1'),
  '22023', null, 'a workout not planned for today can''t be swapped');

-- ---------- The coach's bell ----------
select pg_temp.as_owner();
select results_eq(format($$select recipient_id, client_id, swap_name from public.coach_notifications where kind = 'workout_swapped' and workout_id = %L$$, :'w_today'),
  format($$values (%L::uuid, %L::uuid, 'Zone 2 Cardio'::text)$$, :'coach_a', :'client_a'),
  'coach A gets one line for the swap');
select tests.act_as(:'client_a');
select lives_ok(format($$select public.set_planned_swap(%L, 'alternate', %L)$$, :'w_today', :'lib_alt2'), 'swapping again');
select pg_temp.as_owner();
select results_eq(format($$select swap_name from public.coach_notifications where kind = 'workout_swapped' and workout_id = %L$$, :'w_today'),
  $$values ('Pull - Dumbbells only'::text)$$, 'updates the same unread line');
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.coach_notifications where kind = 'workout_swapped'), 0,
  'another workspace''s coach gets no line (cross-workspace)');
select tests.act_as(:'client_a');
select is((select count(*)::int from public.coach_notifications), 0, 'the client can''t read the coach''s bell');
select lives_ok(format($$select public.clear_planned_swap(%L)$$, :'w_today'), 'Undo');
select pg_temp.as_owner();
select is((select count(*)::int from public.coach_notifications where kind = 'workout_swapped' and workout_id = :'w_today'), 0,
  'Undo removes the unread line');

-- ---------- The switch for all clients ----------
select tests.act_as(:'coach_b');
select throws_ok(format($$select public.set_workout_swap_for_all(%L, true, true)$$, :'ws_a'),
  '42501', null, 'another workspace''s coach can''t switch it for workspace A (cross-workspace)');
select tests.act_as(:'client_a');
select throws_ok(format($$select public.set_workout_swap_for_all(%L, true, true)$$, :'ws_a'),
  '42501', null, 'a client can''t switch it');
select tests.act_as(:'coach_a');
select is(public.set_workout_swap_for_all(:'ws_a', true, true), 2, 'coach A turns it on for her 2 clients');
select pg_temp.as_owner();
select results_eq(format($$select user_id from public.client_settings where workspace_id = %L and allow_workout_swap order by user_id$$, :'ws_a'),
  format($$select unnest(array[%L, %L]::uuid[]) order by 1$$, :'client_a', :'client_b'), 'both clients are on');
select is((select count(*)::int from public.client_settings where workspace_id = :'ws_b'), 0, 'workspace B is untouched');
select tests.add_client(:'ws_a', :'client_d');
select is((select allow_workout_swap from public.client_settings where workspace_id = :'ws_a' and user_id = :'client_d'), true,
  'a new client starts with it on');

-- With the switch on: any program workout; switching off keeps alternate swaps only.
select tests.act_as(:'client_a');
select lives_ok(format($$select public.set_planned_swap(%L, 'coach', %L)$$, :'w_today', :'w_own'), 'with it on, any program workout');
select tests.act_as(:'coach_a');
select is(public.set_workout_swap_for_all(:'ws_a', false), 3, 'coach A turns it off for all 3 clients');
select pg_temp.as_owner();
select is((select count(*)::int from public.planned_swaps where workout_id = :'w_today'), 0, 'a swap that needed the switch goes');
select tests.act_as(:'client_a');
select lives_ok(format($$select public.set_planned_swap(%L, 'alternate', %L)$$, :'w_today', :'lib_alt1'), 'an alternate again');
select tests.act_as(:'coach_a');
select is(public.set_workout_swap_for_all(:'ws_a', false), 3, 'switching it off again');
select pg_temp.as_owner();
select is((select source_kind from public.planned_swaps where workout_id = :'w_today'), 'alternate', 'keeps the alternate swap');

-- The log done instead keeps the swap with the switch off (it was the coach's alternate).
select tests.create_log(:'ws_a', :'client_a', null) as log_alt \gset
select private.apply_log_swap(:'log_alt', :'client_a', jsonb_build_object('replacesWorkoutId', :'w_today', 'kind', 'past'));
select is((select replaces_workout_id from public.workout_logs where id = :'log_alt'), :'w_today'::uuid,
  'the log done instead is marked as the swap');
select tests.create_log(:'ws_a', :'client_a', null) as log_own \gset
select private.apply_log_swap(:'log_own', :'client_a', jsonb_build_object('replacesWorkoutId', :'w_today', 'kind', 'own'));
select is((select replaces_workout_id from public.workout_logs where id = :'log_own'), null,
  'but building their own still needs the switch on');

-- Duplicating the program copies its alternates.
select tests.act_as(:'coach_a');
select public.duplicate_program(gen_random_uuid(), :'prog', 'WSA Copy') as prog_copy \gset
select is((select count(*)::int from public.program_workout_alternates where program_id = :'prog_copy'), 4,
  'a duplicated program keeps its alternates');

select * from finish();
rollback;
