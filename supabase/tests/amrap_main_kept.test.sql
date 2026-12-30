begin;
select plan(10);

-- AMRAP (20261229400200) replaces three functions that main changed after AMRAP was first written. This proves main's
-- behaviour is kept with AMRAP on top:
--   private.save_workout_log_as   rest day's link to an added workout (20261229130000) runs in the same save as AMRAP's
--   last_results / coach_last_results   keep the plan weight column (20261229140000) and skip an AMRAP's sets
-- Fictional people only.

select tests.create_user('amk-coach@t.local', 'AMK Coach') as coach \gset
select tests.create_user('amk-client@t.local', 'AMK Client') as client \gset
select tests.create_workspace('AMK Workspace', :'coach') as ws \gset
select tests.add_client(:'ws', :'client');
update public.profiles set workout_level = 1, time_zone = 'UTC' where id = :'client';
select tests.create_exercise(null, 'AMK Pull-up', 'reps') as ex1 \gset
select tests.create_exercise(null, 'AMK Push-up', 'reps') as ex2 \gset

-- A log doc: one superset block of the two exercises, one done set each, with an AMRAP score of p_laps rounds.
create function tests.amk_doc(p_id uuid, p_ex1 uuid, p_ex2 uuid, p_laps int, p_extra jsonb default '{}') returns jsonb
language sql as $$
  select jsonb_build_object('id', p_id, 'workoutId', null, 'name', 'AMK log', 'status', 'in_progress',
    'startedAt', now() - interval '20 minutes', 'finishedAt', null, 'lastActivityAt', now() - interval '1 minute',
    'autoFinished', false, 'revision', 1, 'notes', null,
    'blocks', jsonb_build_array(jsonb_build_object('id', md5(p_id::text || 'b')::uuid, 'kind', 'superset',
      'sectionId', null, 'pickedExerciseId', null,
      'exercises', (select jsonb_agg(jsonb_build_object('id', md5(p_id::text || n)::uuid,
          'exerciseId', case n when 1 then p_ex1 else p_ex2 end,
          'exerciseName', 'x', 'trackingType', 'reps', 'plannedWorkoutExerciseId', null, 'swappedFromExerciseId', null,
          'note', null,
          'sets', jsonb_build_array(jsonb_build_object('id', md5(p_id::text || n || 's')::uuid, 'setType', 'normal',
              'target', jsonb_build_object('repsMin', 10, 'repsMax', 10, 'weightKg', null, 'durationS', null,
                'distanceM', null, 'toFailure', false, 'restSeconds', null),
              'actualReps', 20, 'actualWeightKg', null, 'actualDurationS', null, 'actualDistanceM', null,
              'completedAt', to_jsonb(now() - interval '2 minutes')))) order by n)
        from generate_series(1, 2) n),
      'amrap', jsonb_build_object('seconds', 600, 'name', 'Cindy', 'rounds', p_laps,
        'state', jsonb_build_object('startedAt', 1767000000000::bigint, 'runAt', null, 'bankedMs', p_laps * 60000,
          'laps', (select jsonb_agg(jsonb_build_object('ms', i * 60000, 'reps', jsonb_build_array(10, 10)) order by i)
            from generate_series(1, p_laps) i),
          'roundReps', null, 'endedAt', null, 'savedAt', null)))))
    || p_extra;
$$;
-- "reps weight" of the client's last time with an exercise: the client's own read, or their coach's.
create function tests.amk_last(p_ex uuid) returns text language sql as $$
  select string_agg(actual_reps || ' ' || coalesce(target_weight_kg::int::text, '-'), ', ')
  from public.last_results(array[p_ex]);
$$;
create function tests.amk_coach_last(p_client uuid, p_ex uuid) returns text language sql as $$
  select string_agg(actual_reps || ' ' || coalesce(target_weight_kg::int::text, '-'), ', ')
  from public.coach_last_results(p_client, array[p_ex]);
$$;
grant execute on all functions in schema tests to authenticated, anon;

-- ---------- 1. One save: AMRAP's score and rest day's link ----------
select gen_random_uuid() as log \gset
select gen_random_uuid() as added \gset
insert into public.client_added_workouts (id, workspace_id, client_id, day, source_kind, name)
values (:'added', :'ws', :'client', current_date, 'blank', 'AMK added');

select tests.act_as(:'client');
select is(public.save_workout_log(tests.amk_doc(:'log', :'ex1', :'ex2', 3, jsonb_build_object('addedWorkoutId', :'added')))
  ->> 'applied', 'true', 'a client''s save with an AMRAP score and an added workout is applied');
reset role;
select is((select amrap_rounds::int from public.log_blocks where log_id = :'log'), 3, '… stores the AMRAP score');
select is((select log_id from public.client_added_workouts where id = :'added'), :'log'::uuid,
  '… and links the added workout to the session (rest day''s step is kept)');

-- ---------- 2. last_results and coach_last_results ----------
select is(pg_get_function_result('public.last_results(uuid[])'::regprocedure),
  'TABLE(exercise_id uuid, finished_at timestamp with time zone, set_type set_type, actual_reps smallint, '
  || 'actual_weight_kg numeric, actual_duration_s integer, actual_distance_m numeric, "position" smallint, '
  || 'actual_incline_pct numeric, actual_level smallint, target_weight_kg numeric)',
  'last_results still ends with the plan weight');
select is(pg_get_function_result('public.coach_last_results(uuid, uuid[])'::regprocedure),
  'TABLE(exercise_id uuid, finished_at timestamp with time zone, set_type set_type, actual_reps smallint, '
  || 'actual_weight_kg numeric, actual_duration_s integer, actual_distance_m numeric, "position" smallint, '
  || 'target_weight_kg numeric)', '… and so does coach_last_results');

-- An older ordinary session (8 reps, plan 60 kg) and a newer one where the same exercise was in an AMRAP (70 reps).
select tests.create_log(:'ws', :'client') as old_log \gset
select le.exercise_id as ex from public.log_exercises le where le.log_id = :'old_log' \gset
select gen_random_uuid() as new_log \gset
insert into public.workout_logs (id, workspace_id, client_id, name, status, started_at, finished_at, last_activity_at,
  logged_by)
values (:'new_log', :'ws', :'client', 'AMK newer', 'completed', now() - interval '30 minutes', now() - interval '1 minute',
  now() - interval '1 minute', :'client');
with b as (insert into public.log_blocks (log_id, position, kind, amrap_seconds) values (:'new_log', 0, 'straight', 600)
  returning id),
e as (insert into public.log_exercises (block_id, position, exercise_id) select b.id, 0, :'ex' from b returning id)
insert into public.log_sets (log_exercise_id, position, set_type, target_reps_min, target_reps_max, actual_reps,
  completed_at)
select e.id, 0, 'normal', 10, 10, 70, now() - interval '2 minutes' from e;

select tests.act_as(:'client');
select is(tests.amk_last(:'ex'), '8 60', 'the client''s last time skips the AMRAP and keeps the plan weight');
reset role;
select tests.act_as(:'coach');
select is(tests.amk_coach_last(:'client', :'ex'), '8 60', '… and so does their coach''s');
reset role;

-- Control: the same newer session without the AMRAP is the last time.
update public.log_blocks set amrap_seconds = null where log_id = :'new_log';
select tests.act_as(:'client');
select is(tests.amk_last(:'ex'), '70 -', 'control: without the AMRAP the newer session is the last time');
reset role;
select tests.act_as(:'coach');
select is(tests.amk_coach_last(:'client', :'ex'), '70 -', '… for the coach too');
reset role;

-- Another workspace's coach still reads nothing (main's reach is kept).
select tests.create_user('amk-coach-b@t.local', 'AMK Coach B') as coach_b \gset
select tests.create_workspace('AMK Workspace B', :'coach_b') as ws_b \gset
select tests.act_as(:'coach_b');
select is(tests.amk_coach_last(:'client', :'ex'), null, 'a coach of another workspace reads nothing');
reset role;

select * from finish();
rollback;
