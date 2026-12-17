-- Planner whole-day swap (20261217500000_swap_program_days.sql, painter P14a).
--   * swap_program_days(program, week, a, b) trades the two days' workouts and alternates in one call; ids, positions
--     and workouts are kept; other weeks and days are untouched; a rest day on either side works.
--   * Security invoker with a fixed search_path; execute for authenticated only (not anon, not service_role).
--   * Refused: anon, another workspace's coach, a client of the workspace, the coach before two-step (coach_two_step),
--     a = b, a day outside 1-7, a week outside the program, nulls. Refusals move nothing.
--   * Live Sync is queued once per program, not once per moved row.
begin;
select plan(44);

-- Fixtures (as postgres): workspace A (coach A, client A), workspace B (coach B).
select tests.create_user('pds-coach-a@t.local', 'PDS Coach A') as coach_a \gset
select tests.create_user('pds-client-a@t.local', 'PDS Client A') as client_a \gset
select tests.create_user('pds-coach-b@t.local', 'PDS Coach B') as coach_b \gset
select tests.create_workspace('PDS Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('PDS Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'client_a');
select tests.create_exercise(null, 'PDS Squat') as ex \gset
select tests.create_workout(:'ws_a', 'PDS Push', null, null, :'ex') as w_push \gset
select tests.create_workout(:'ws_a', 'PDS Core', null, null, :'ex') as w_core \gset
select tests.create_workout(:'ws_a', 'PDS Legs', null, null, :'ex') as w_legs \gset
select tests.create_workout(:'ws_a', 'PDS Alt X', null, null, :'ex') as w_x \gset
select tests.create_workout(:'ws_a', 'PDS Alt Y', null, null, :'ex') as w_y \gset
select tests.create_workout(:'ws_a', 'PDS Alt Z', null, null, :'ex') as w_z \gset
select tests.create_workout(:'ws_b', 'PDS B lib', null, null, :'ex') as w_b \gset
-- Program A (2 weeks, Live Sync on): week 1 day 1 = Push (0) + Core (1), day 3 = Legs; week 2 day 1 = Push.
insert into public.programs (workspace_id, name, weeks, live_sync) values (:'ws_a', 'PDS Program', 2, true)
returning id as prog \gset
insert into public.programs (workspace_id, name, weeks) values (:'ws_b', 'PDS B Program', 1) returning id as prog_b \gset
insert into public.program_workouts (program_id, week, day, position, workout_id) values (:'prog', 1, 1, 0, :'w_push')
returning id as s_push \gset
insert into public.program_workouts (program_id, week, day, position, workout_id) values (:'prog', 1, 1, 1, :'w_core')
returning id as s_core \gset
insert into public.program_workouts (program_id, week, day, position, workout_id) values (:'prog', 1, 3, 0, :'w_legs')
returning id as s_legs \gset
insert into public.program_workouts (program_id, week, day, position, workout_id) values (:'prog', 2, 1, 0, :'w_push')
returning id as s_w2 \gset
insert into public.program_workouts (program_id, week, day, position, workout_id) values (:'prog_b', 1, 1, 0, :'w_b'),
  (:'prog_b', 1, 2, 0, :'w_b');
-- Alternates: week 1 day 1 = X; day 3 = Y (0), Z (1); week 2 day 3 = Y.
insert into public.program_workout_alternates (program_id, week, day, position, workout_id) values (:'prog', 1, 1, 0, :'w_x')
returning id as a_x \gset
insert into public.program_workout_alternates (program_id, week, day, position, workout_id) values (:'prog', 1, 3, 0, :'w_y')
returning id as a_y \gset
insert into public.program_workout_alternates (program_id, week, day, position, workout_id) values (:'prog', 1, 3, 1, :'w_z')
returning id as a_z \gset
insert into public.program_workout_alternates (program_id, week, day, position, workout_id) values (:'prog', 2, 3, 0, :'w_y')
returning id as a_w2 \gset

-- The layout as (day, position, workout) rows, for comparing before and after.
create function pg_temp.slots(p uuid, wk int) returns setof text language sql as $$
  select pw.day || ':' || pw.position || ':' || pw.workout_id from public.program_workouts pw
  where pw.program_id = p and pw.week = wk order by 1 $$;
create function pg_temp.alts(p uuid, wk int) returns setof text language sql as $$
  select a.day || ':' || a.position || ':' || a.workout_id || ':' || a.id from public.program_workout_alternates a
  where a.program_id = p and a.week = wk order by 1 $$;

-- ---------- Shape and grants ----------
select has_function('public', 'swap_program_days', array['uuid', 'smallint', 'smallint', 'smallint'], 'swap_program_days exists');
select ok(not (select prosecdef from pg_proc where oid = 'public.swap_program_days(uuid, smallint, smallint, smallint)'::regprocedure),
  'it is security invoker (RLS decides)');
select ok((select proconfig from pg_proc where oid = 'public.swap_program_days(uuid, smallint, smallint, smallint)'::regprocedure)
  @> array['search_path=""'], 'search_path is fixed to empty');
select ok(not has_function_privilege('anon', 'public.swap_program_days(uuid, smallint, smallint, smallint)', 'execute'),
  'anon can''t run it');
select ok(not has_function_privilege('service_role', 'public.swap_program_days(uuid, smallint, smallint, smallint)', 'execute'),
  'service_role (bypasses RLS) can''t run it');
select ok(not has_function_privilege('public', 'public.swap_program_days(uuid, smallint, smallint, smallint)', 'execute'),
  'PUBLIC has no execute');
select ok(has_function_privilege('authenticated', 'public.swap_program_days(uuid, smallint, smallint, smallint)', 'execute'),
  'signed-in users can');
select ok(not has_column_privilege('authenticated', 'public.program_workout_alternates', 'day', 'update'),
  'alternates still grant no update of day (no grant widening)');
select ok(not has_column_privilege('authenticated', 'public.program_workouts', 'workout_id', 'update'),
  'program_workouts still grant no update of workout_id');
select ok(pg_get_functiondef('public.swap_program_days(uuid, smallint, smallint, smallint)'::regprocedure)
  like '%pg_advisory_xact_lock(pg_catalog.hashtext(''swap_program_days:'' || p_program_id::text))%',
  'swaps of one program are serialised (advisory lock)');

-- ---------- Refused ----------
select tests.act_as_anon();
select throws_ok(format($$select public.swap_program_days(%L, 1::smallint, 1::smallint, 3::smallint)$$, :'prog'),
  '42501', null, 'anon is refused');
select tests.act_as(:'coach_b');
select throws_ok(format($$select public.swap_program_days(%L, 1::smallint, 1::smallint, 3::smallint)$$, :'prog'),
  '42501', 'Program not found.', 'another workspace''s coach is refused (cross-workspace)');
select tests.act_as(:'client_a');
select throws_ok(format($$select public.swap_program_days(%L, 1::smallint, 1::smallint, 3::smallint)$$, :'prog'),
  '42501', 'Program not found.', 'a client of the workspace is refused');
select tests.act_as_session(:'coach_a', gen_random_uuid(), 'aal1');
select throws_ok(format($$select public.swap_program_days(%L, 1::smallint, 1::smallint, 3::smallint)$$, :'prog'),
  '42501', 'Program not found.', 'the program''s own coach before two-step is refused (coach_two_step)');
select tests.act_as(:'coach_a');
select throws_ok(format($$select public.swap_program_days(%L, 1::smallint, 1::smallint, 2::smallint)$$, :'prog_b'),
  '42501', 'Program not found.', 'coach A can''t swap workspace B''s program');
select throws_ok($$select public.swap_program_days(null, 1::smallint, 1::smallint, 3::smallint)$$,
  '42501', 'Program not found.', 'a null program is refused');
select throws_ok(format($$select public.swap_program_days(%L, 1::smallint, 2::smallint, 3::smallint)$$, gen_random_uuid()),
  '42501', 'Program not found.', 'an unknown program is refused');
select throws_ok(format($$select public.swap_program_days(%L, 1::smallint, 3::smallint, 3::smallint)$$, :'prog'),
  '22023', 'Pick two different days.', 'the same day twice is refused');
select throws_ok(format($$select public.swap_program_days(%L, 1::smallint, 0::smallint, 3::smallint)$$, :'prog'),
  '22023', null, 'day 0 is refused');
select throws_ok(format($$select public.swap_program_days(%L, 1::smallint, 1::smallint, 8::smallint)$$, :'prog'),
  '22023', null, 'day 8 is refused');
select throws_ok(format($$select public.swap_program_days(%L, 3::smallint, 1::smallint, 3::smallint)$$, :'prog'),
  '22023', null, 'a week past the program''s length is refused');
select throws_ok(format($$select public.swap_program_days(%L, 0::smallint, 1::smallint, 3::smallint)$$, :'prog'),
  '22023', null, 'week 0 is refused');
select throws_ok(format($$select public.swap_program_days(%L, null, 1::smallint, 3::smallint)$$, :'prog'),
  '22023', null, 'a null week is refused');
select throws_ok(format($$select public.swap_program_days(%L, 1::smallint, null, 3::smallint)$$, :'prog'),
  '22023', null, 'a null day is refused');

reset role;
select results_eq(format($$select * from pg_temp.slots(%L, 1)$$, :'prog'),
  format($$values ('1:0:%s'), ('1:1:%s'), ('3:0:%s')$$, :'w_push', :'w_core', :'w_legs'), 'refusals moved nothing');
select results_eq(format($$select * from pg_temp.slots(%L, 1)$$, :'prog_b'),
  format($$values ('1:0:%s'), ('2:0:%s')$$, :'w_b', :'w_b'), 'workspace B''s program is untouched');

-- ---------- Allowed: coach A trades day 1 and day 3 of week 1 ----------
delete from public.program_live_sync_queue where xact = pg_catalog.pg_current_xact_id();
select tests.act_as(:'coach_a');
select is(public.swap_program_days(:'prog', 1::smallint, 1::smallint, 3::smallint), 3, 'three slots move');
reset role;
select results_eq(format($$select * from pg_temp.slots(%L, 1)$$, :'prog'),
  format($$values ('1:0:%s'), ('3:0:%s'), ('3:1:%s')$$, :'w_legs', :'w_push', :'w_core'),
  'day 1 now holds Legs, day 3 Push then Core (positions kept)');
select results_eq(format($$select id from public.program_workouts where program_id = %L and week = 1 and day = 3 order by position$$, :'prog'),
  format($$values (%L::uuid), (%L::uuid)$$, :'s_push', :'s_core'), 'the moved slots keep their ids');
select results_eq(format($$select * from pg_temp.slots(%L, 2)$$, :'prog'),
  format($$values ('1:0:%s')$$, :'w_push'), 'week 2 is untouched');
select results_eq(format($$select * from pg_temp.alts(%L, 1)$$, :'prog'),
  format($$values ('1:0:%s:%s'), ('1:1:%s:%s'), ('3:0:%s:%s')$$, :'w_y', :'a_y', :'w_z', :'a_z', :'w_x', :'a_x'),
  'the alternates trade days too, keeping id and position');
select results_eq(format($$select * from pg_temp.alts(%L, 2)$$, :'prog'),
  format($$values ('3:0:%s:%s')$$, :'w_y', :'a_w2'), 'week 2 alternates are untouched');
select is((select count(*)::int from public.program_workout_alternates a join public.programs p on p.id = a.program_id
  where a.workspace_id <> p.workspace_id), 0, 're-inserted alternates keep their program''s workspace');
select is((select count(*)::int from public.program_live_sync_queue
  where xact = pg_catalog.pg_current_xact_id() and program_id = :'prog'), 1, 'Live Sync is queued once for the program');
select is((select count(*)::int from public.program_live_sync_queue where xact = pg_catalog.pg_current_xact_id()), 1,
  'and for no other program');

-- ---------- Edge cases ----------
select tests.act_as(:'coach_a');
select is(public.swap_program_days(:'prog', 1::smallint, 3::smallint, 5::smallint), 2, 'with a rest day: day 3''s two slots move to day 5');
reset role;
select results_eq(format($$select * from pg_temp.slots(%L, 1)$$, :'prog'),
  format($$values ('1:0:%s'), ('5:0:%s'), ('5:1:%s')$$, :'w_legs', :'w_push', :'w_core'), 'day 3 is now a rest day');
select results_eq(format($$select * from pg_temp.alts(%L, 1)$$, :'prog'),
  format($$values ('1:0:%s:%s'), ('1:1:%s:%s'), ('5:0:%s:%s')$$, :'w_y', :'a_y', :'w_z', :'a_z', :'w_x', :'a_x'),
  'day 3''s alternate moved to day 5 with it');
select tests.act_as(:'coach_a');
select is(public.swap_program_days(:'prog', 2::smallint, 6::smallint, 7::smallint), 0, 'two rest days: nothing moves, no error');
select is(public.swap_program_days(:'prog', 2::smallint, 3::smallint, 4::smallint), 0,
  'a day with only alternates: no slot moves');
reset role;
select results_eq(format($$select * from pg_temp.alts(%L, 2)$$, :'prog'),
  format($$values ('4:0:%s:%s')$$, :'w_y', :'a_w2'), 'but its alternates move');
-- Swapping back restores the original layout.
select tests.act_as(:'coach_a');
select is(public.swap_program_days(:'prog', 1::smallint, 5::smallint, 1::smallint), 3, 'swapping back (b before a works)');
select is(public.swap_program_days(:'prog', 1::smallint, 5::smallint, 3::smallint), 1, 'and Legs back to day 3');
reset role;
select results_eq(format($$select * from pg_temp.slots(%L, 1)$$, :'prog'),
  format($$values ('1:0:%s'), ('1:1:%s'), ('3:0:%s')$$, :'w_push', :'w_core', :'w_legs'), 'the original layout is back');

select * from finish();
rollback;
