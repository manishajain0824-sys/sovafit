-- "Last time" and the suggested weights leave out sets done on another exercise before a swap (20261224190000):
-- last_results (the client), coach_last_results (their coach) and progression_history (both). Marks are written as the app
-- writes them; a mark holds only for that set, at its tick time, naming another exercise than the row's.
begin;
select plan(52);

select tests.create_user('lt-coach@t.local', 'Coach') as coach \gset
select tests.create_user('lt-coach2@t.local', 'Coach 2') as coach2 \gset
select tests.create_user('lt-1@t.local', 'Client 1') as c1 \gset
select tests.create_user('lt-2@t.local', 'Client 2') as c2 \gset
select tests.create_user('lt-3@t.local', 'Client 3') as c3 \gset
select tests.create_workspace('LT Workspace', :'coach') as ws \gset
select tests.create_workspace('LT Workspace 2', :'coach2') as ws2 \gset
select tests.add_client(:'ws', :'c1');
select tests.add_client(:'ws', :'c2');
select tests.add_client(:'ws2', :'c3');
select tests.create_exercise(null, 'LT Squat') as a \gset
select tests.create_exercise(null, 'LT Leg Press') as b \gset
select gen_random_uuid() as prog \gset
select gen_random_uuid() as asg \gset
insert into public.programs (id, workspace_id, name, weeks, live_sync) values (:'prog', :'ws', 'P', 4, false);
insert into public.program_assignments (id, workspace_id, client_id, program_id, program_name, weeks, start_date)
  values (:'asg', :'ws', :'c1', :'prog', 'P', 4, '2026-11-01');
select tests.create_workout(:'ws', 'Today', :'c1', '2026-11-10', :'b') as w \gset
update public.workouts set assignment_id = :'asg' where id = :'w';

-- A finished workout with one exercise: a done set per weight, 10 reps each. Returns the log.
create function tests.lt_log(ws uuid, client uuid, ex uuid, finished timestamptz, kgs numeric[]) returns uuid language plpgsql as $$
declare l uuid; b uuid; le uuid;
begin
  insert into public.workout_logs (workspace_id, client_id, name, status, started_at, finished_at, last_activity_at, logged_by)
  values (ws, client, 'Log', 'completed', finished - interval '1 hour', finished, finished, client) returning id into l;
  insert into public.log_blocks (log_id, position, kind) values (l, 0, 'straight') returning id into b;
  insert into public.log_exercises (block_id, position, exercise_id) values (b, 0, ex) returning id into le;
  insert into public.log_sets (log_exercise_id, position, set_type, target_reps_min, target_reps_max, actual_reps, actual_weight_kg, completed_at)
  select le, k.n - 1, 'normal', 8, 10, 10, k.kg, date_trunc('milliseconds', finished) - interval '10 minutes'
  from unnest(kgs) with ordinality k(kg, n);
  return l;
end;
$$;
create function tests.lt_set(p_log uuid, p_position int) returns uuid language sql as $$
  select s.id from public.log_sets s where s.log_id = p_log and s.position = p_position $$;
-- The app's mark ("Z", milliseconds) for a set: done on this exercise, at its tick time plus p_off.
create function tests.lt_mark(p_log uuid, p_position int, p_on uuid, p_off interval default '0') returns jsonb language sql as $$
  select jsonb_build_object('setId', s.id, 'exerciseId', p_on,
    'completedAt', to_char((s.completed_at + p_off) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
  from public.log_sets s where s.log_id = p_log and s.position = p_position $$;
-- Saves the row's exercise and swap (p_done null: a swap without marks, by an older build).
create function tests.lt_swap(p_log uuid, p_now uuid, p_from uuid, p_done jsonb) returns void language sql as $$
  update public.log_exercises set exercise_id = p_now, swapped_from = jsonb_build_object('exerciseId', p_from,
      'exerciseName', 'X', 'trackingType', 'weight_reps', 'swappedFromExerciseId', null, 'sets', '[]'::jsonb)
      || case when p_done is null then '{}'::jsonb else jsonb_build_object('done', p_done) end
    where log_id = p_log $$;
-- What each function says about one exercise, as the person signed in.
create function tests.lt_mine(p_ex uuid) returns int[] language sql as $$
  select coalesce(array_agg(r.actual_weight_kg::int order by r.position), '{}') from public.last_results(array[p_ex]) r $$;
create function tests.lt_coach(p_client uuid, p_ex uuid) returns int[] language sql as $$
  select coalesce(array_agg(r.actual_weight_kg::int order by r.position), '{}') from public.coach_last_results(p_client, array[p_ex]) r $$;
-- "session:weight", "session:-" for a set that counts as not done.
create function tests.lt_history(p_workout uuid, p_ex uuid) returns text language sql as $$
  select coalesce(string_agg(r.session || ':' || case when r.completed then r.actual_weight_kg::int::text else '-' end, ' ' order by r.n), '')
  from public.progression_history(p_workout, array[p_ex]) with ordinality
    r(exercise_id, session, set_type, completed, actual_reps, actual_weight_kg, primary_muscles, n) $$;
grant execute on all functions in schema tests to authenticated;

-- Leg press at 40 a week ago, then yesterday's workout: one row, two sets, 100 and 45.
select tests.lt_log(:'ws', :'c1', :'b', now() - interval '7 days', array[40]) as older \gset
select tests.lt_log(:'ws', :'c1', :'b', now() - interval '1 day', array[100, 45]) as l \gset

-- No swap at all.
select tests.act_as(:'c1');
select is(tests.lt_mine(:'b'), array[100, 45], 'no swap: every done set, as before');
select is(tests.lt_history(:'w', :'b'), '1:100 1:45 2:40', 'no swap: the history as before');
reset role;

-- Squat at 100, swapped to leg press, then 45 on the leg press.
select tests.lt_swap(:'l', :'b', :'a', jsonb_build_array(tests.lt_mark(:'l', 0, :'a')));
select tests.act_as(:'c1');
select is(tests.lt_mine(:'b'), array[45], 'swap: last time is only what was done on the new exercise');
select is((select finished_at from public.last_results(array[:'b']::uuid[]) limit 1), (select finished_at from public.workout_logs where id = :'l'),
  'from that same workout');
select is(tests.lt_mine(:'a'), '{}'::int[], 'and it is not last time for the old exercise either (as with bests)');
select is(tests.lt_history(:'w', :'b'), '1:- 1:45 2:40', 'swap: the old exercise’s set keeps its place but is not done');
select is((select count(*)::int from public.progression_history(:'w', array[:'b']::uuid[])
  where not completed and (actual_reps is not null or actual_weight_kg is not null)), 0, 'and none of its numbers are sent');
reset role;
select tests.act_as(:'coach');
select is(tests.lt_coach(:'c1', :'b'), array[45], 'the coach sees the same last time');
select is(tests.lt_history(:'w', :'b'), '1:- 1:45 2:40', 'and the same history');
reset role;

-- Every set was done before the swap.
select tests.lt_swap(:'l', :'b', :'a', jsonb_build_array(tests.lt_mark(:'l', 0, :'a'), tests.lt_mark(:'l', 1, :'a')));
select tests.act_as(:'c1');
select is(tests.lt_mine(:'b'), array[40], 'all sets marked: last time is the older workout');
select is((select finished_at from public.last_results(array[:'b']::uuid[])), (select finished_at from public.workout_logs where id = :'older'),
  'with that workout’s day');
select is(tests.lt_history(:'w', :'b'), '1:40', 'and that workout is the only session');
reset role;
select tests.act_as(:'coach');
select is(tests.lt_coach(:'c1', :'b'), array[40], 'all sets marked: the coach gets the older one too');
reset role;

-- A chain: 100 on the squat, 45 on a third exercise, now the leg press.
select tests.lt_swap(:'l', :'b', :'a', jsonb_build_array(tests.lt_mark(:'l', 0, :'a'), tests.lt_mark(:'l', 1, gen_random_uuid())));
select tests.act_as(:'c1');
select is(tests.lt_mine(:'b'), array[40], 'swapped twice: neither earlier exercise’s set counts');
reset role;

-- Swapped and back with the picker: 100 on the squat (no mark), 45 on the leg press, now the squat again.
select tests.lt_swap(:'l', :'a', :'a', jsonb_build_array(tests.lt_mark(:'l', 1, :'b')));
select tests.act_as(:'c1');
select is(tests.lt_mine(:'a'), array[100], 'swapped back: the set really done on it counts');
select is(tests.lt_mine(:'b'), array[40], 'and the other exercise keeps its own older one');
select is(tests.lt_history(:'w', :'a'), '1:100 1:-', 'the history says the same');
reset role;
select tests.act_as(:'coach');
select is(tests.lt_coach(:'c1', :'a'), array[100], 'and so does the coach’s');
reset role;

-- A mark naming the exercise the row is now.
select tests.lt_swap(:'l', :'a', :'b', jsonb_build_array(tests.lt_mark(:'l', 0, :'a')));
select tests.act_as(:'c1');
select is(tests.lt_mine(:'a'), array[100, 45], 'a set marked as done on this very exercise counts');
reset role;

-- Undo: the snapshot is gone, every tick counts for the original.
update public.log_exercises set swapped_from = null where log_id = :'l';
select tests.act_as(:'c1');
select is(tests.lt_mine(:'a'), array[100, 45], 'Undo: every set counts');
select is(tests.lt_history(:'w', :'a'), '1:100 1:45', 'Undo: in the history too');
reset role;

-- Unknown: a swap without marks counts as before.
select tests.lt_swap(:'l', :'b', :'a', null);
select tests.act_as(:'c1');
select is(tests.lt_mine(:'b'), array[100, 45], 'no marks (older build): as before');
select is(tests.lt_history(:'w', :'b'), '1:100 1:45 2:40', 'no marks: the history as before');
reset role;
select tests.act_as(:'coach');
select is(tests.lt_coach(:'c1', :'b'), array[100, 45], 'no marks: the coach’s as before');
reset role;

-- Ticked again after the swap: the client confirmed it on the new exercise.
select tests.lt_swap(:'l', :'b', :'a', jsonb_build_array(tests.lt_mark(:'l', 0, :'a', '-5 minutes')));
select tests.act_as(:'c1');
select is(tests.lt_mine(:'b'), array[100, 45], 'ticked again since: it counts');
reset role;

-- Malformed marks are skipped, never an error.
select tests.lt_swap(:'l', :'b', :'a', '"x"');
select tests.act_as(:'c1');
select is(tests.lt_mine(:'b'), array[100, 45], 'done that isn’t a list');
reset role;
select tests.lt_swap(:'l', :'b', :'a', jsonb_build_array(1, null, '[]'::jsonb, '{}'::jsonb,
  jsonb_build_object('setId', tests.lt_set(:'l', 0), 'exerciseId', 'nope', 'completedAt', 'nope'),
  jsonb_build_object('setId', tests.lt_set(:'l', 0), 'exerciseId', :'a', 'completedAt', 'nope'),
  jsonb_build_object('setId', tests.lt_set(:'l', 0)), tests.lt_mark(:'l', 1, :'a')));
select tests.act_as(:'c1');
select is(tests.lt_mine(:'b'), array[100], 'malformed marks are skipped, a good one beside them holds');
select is(tests.lt_history(:'w', :'b'), '1:100 1:- 2:40', 'in the history too');
reset role;

-- The same exercise twice in one workout: only the swapped row's set is left out.
select tests.lt_swap(:'l', :'b', :'a', jsonb_build_array(tests.lt_mark(:'l', 0, :'a'), tests.lt_mark(:'l', 1, :'a')));
with b as (insert into public.log_blocks (log_id, position, kind) values (:'l', 1, 'straight') returning id),
  e as (insert into public.log_exercises (block_id, position, exercise_id) select id, 0, :'b'::uuid from b returning id)
insert into public.log_sets (log_exercise_id, position, set_type, actual_reps, actual_weight_kg, completed_at)
  select id, 0, 'normal', 10, 50, now() - interval '1 day' from e;
select tests.act_as(:'c1');
select is(tests.lt_mine(:'b'), array[50], 'the exercise again in the same workout: its own row counts');
select is(tests.lt_history(:'w', :'b'), '1:50 2:40', 'and is the only row of that session');
reset role;

-- Other people. Client 2 (same coach) and client 3 (another workspace) have their own leg press.
select tests.lt_log(:'ws', :'c2', :'b', now() - interval '2 days', array[70]) as l2 \gset
select tests.lt_log(:'ws2', :'c3', :'b', now() - interval '2 days', array[80]) as l3 \gset
select tests.lt_swap(:'l', :'b', :'a', jsonb_build_array(tests.lt_mark(:'l2', 0, :'a'), tests.lt_mark(:'l3', 0, :'a')));
select tests.act_as(:'c2');
select is(tests.lt_mine(:'b'), array[70], 'another client’s marks never touch my sets');
select is(tests.lt_coach(:'c1', :'b'), '{}'::int[], 'a client can’t read another client’s last time');
select is(tests.lt_history(:'w', :'b'), '', 'nor their history');
reset role;
select tests.act_as(:'c3');
select is(tests.lt_mine(:'b'), array[80], 'nor those of a client in another workspace');
select is(tests.lt_coach(:'c1', :'b'), '{}'::int[], 'who can’t read them either');
reset role;
select tests.act_as(:'coach2');
select is(tests.lt_coach(:'c1', :'b'), '{}'::int[], 'another workspace’s coach gets no last time');
select is(tests.lt_history(:'w', :'b'), '', 'and no history');
select is(tests.lt_mine(:'b'), '{}'::int[], 'and none as themselves');
select is(tests.lt_coach(:'c3', :'b'), array[80], 'but their own client’s');
reset role;
select tests.act_as(:'coach');
select is(tests.lt_coach(:'c3', :'b'), '{}'::int[], 'and the first coach not that one');
reset role;

-- A coach who is removed from the workspace reads nothing from then on.
select tests.create_user('lt-staff@t.local', 'Staff') as staff \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws', :'staff', 'staff');
select tests.act_as(:'staff');
select is(tests.lt_coach(:'c2', :'b'), array[70], 'a staff coach reads a client’s last time');
select isnt(tests.lt_history(:'w', :'b'), '', 'and the history');
reset role;
delete from public.workspace_members where workspace_id = :'ws' and user_id = :'staff';
select tests.act_as(:'staff');
select is(tests.lt_coach(:'c2', :'b'), '{}'::int[], 'once removed they get no last time');
select is(tests.lt_history(:'w', :'b'), '', 'and no history');
reset role;

-- Who may call them, and how they run, is unchanged.
select ok(not has_function_privilege('anon', f, 'execute') and has_function_privilege('authenticated', f, 'execute'), f || ': signed-in users only')
from unnest(array['public.last_results(uuid[])', 'public.coach_last_results(uuid, uuid[])', 'public.progression_history(uuid, uuid[])',
  'public.log_set_on_other_exercise(uuid, jsonb, uuid, timestamptz)']) f;
select is((select array_agg(p.prosecdef order by p.proname) from pg_proc p where p.oid in ('public.last_results(uuid[])'::regprocedure,
    'public.coach_last_results(uuid, uuid[])'::regprocedure, 'public.progression_history(uuid, uuid[])'::regprocedure,
    'public.log_set_on_other_exercise(uuid, jsonb, uuid, timestamptz)'::regprocedure)),
  array[false, false, false, true], 'only progression_history is security definer, as before');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proconfig = array['search_path=""']
    and p.proname in ('last_results', 'coach_last_results', 'progression_history', 'log_set_on_other_exercise')), 4, 'all with an empty search_path');
select is(public.log_set_on_other_exercise(:'b', null, gen_random_uuid(), now()), false, 'no snapshot: not another exercise’s');
select is(public.log_set_on_other_exercise(:'b', '{"done": []}', gen_random_uuid(), null), false, 'nor for a set that isn’t ticked');

select * from finish();
rollback;
