-- Undo of a free swap (20261125100000_log_swap_undo.sql): log_exercises.swapped_from keeps the exercise as it was
-- before the swap.
--   * a save with "swappedFrom" stores it; a save with "swappedFrom": null (an Undo) clears it;
--   * a save without the key (phone build 14 and earlier) keeps what is stored, so the Undo survives the phone;
--   * a value that isn't an object is stored as null instead of refusing the save.
begin;
select plan(9);

select tests.create_user('su-coach@t.local', 'Coach SU') as coach \gset
select tests.create_user('su-client@t.local', 'Client SU') as client \gset
select tests.create_workspace('SU Workspace', :'coach') as ws \gset
select tests.add_client(:'ws', :'client');
select tests.create_exercise(null, 'SU Squat') as ex_a \gset
select tests.create_exercise(null, 'SU Hack Squat') as ex_b \gset
select tests.create_workout(:'ws', 'SU Today', :'client', current_date, :'ex_a') as w \gset

\set l1 '6e000000-0000-4000-8000-000000000001'

-- A one-exercise doc; `sf` is the exercise's "swappedFrom" (omitted when the key is absent: 'absent').
create function tests.su_doc(id uuid, workout_id uuid, revision int, exercise_id uuid, sf jsonb)
returns jsonb language sql as $$
  select jsonb_build_object('id', id, 'workoutId', workout_id, 'name', 'Session', 'status', 'in_progress',
    'startedAt', now() - interval '30 minutes', 'finishedAt', null,
    'lastActivityAt', now() - interval '1 minute', 'autoFinished', false, 'revision', revision, 'notes', null,
    'blocks', jsonb_build_array(jsonb_build_object('id', ('7c' || substr(id::text, 3))::uuid, 'kind', 'straight',
      'exercises', jsonb_build_array(jsonb_build_object('id', ('7e' || substr(id::text, 3))::uuid,
        'exerciseId', exercise_id, 'exerciseName', 'X', 'trackingType', 'weight_reps', 'plannedWorkoutExerciseId', null,
        'swappedFromExerciseId', null, 'note', null,
        'sets', jsonb_build_array(jsonb_build_object('id', ('75' || substr(id::text, 3))::uuid, 'setType', 'normal',
          'target', jsonb_build_object('repsMin', 5, 'repsMax', 5, 'weightKg', 100, 'durationS', null,
            'distanceM', null, 'toFailure', false, 'restSeconds', 90),
          'actualReps', null, 'actualWeightKg', null, 'actualDurationS', null, 'actualDistanceM', null,
          'completedAt', null)))
        || case when sf = '"absent"'::jsonb then '{}'::jsonb else jsonb_build_object('swappedFrom', sf) end))));
$$;

select has_column('public', 'log_exercises', 'swapped_from', 'log_exercises keeps the exercise before a swap');

-- The coach starts the session and swaps Squat for Hack Squat (the snapshot names Squat).
select tests.act_as(:'coach');
select is(public.coach_save_workout_log(:'client', tests.su_doc(:'l1', :'w', 1, :'ex_a', 'null'::jsonb))->>'applied', 'true',
  'the coach starts the session');
select is(public.coach_save_workout_log(:'client', tests.su_doc(:'l1', :'w', 2, :'ex_b',
  jsonb_build_object('exerciseId', :'ex_a', 'exerciseName', 'SU Squat', 'trackingType', 'weight_reps')))->>'applied', 'true',
  'the coach swaps the exercise');
reset role;
select is((select swapped_from ->> 'exerciseName' from public.log_exercises where log_id = :'l1'), 'SU Squat',
  'the swap keeps the exercise it replaced');

-- The client carries on with an older phone build: its saves have no "swappedFrom" key.
select tests.act_as(:'coach');
select public.hand_back_workout_log(:'l1');
select tests.act_as(:'client');
select is(public.save_workout_log(tests.su_doc(:'l1', :'w', 5000, :'ex_b', '"absent"'::jsonb))->>'applied', 'true',
  'an older phone build saves the log');
reset role;
select is((select swapped_from ->> 'exerciseName' from public.log_exercises where log_id = :'l1'), 'SU Squat',
  'a save without the key keeps the snapshot');

-- Something that isn't an object is stored as none, not refused.
select tests.act_as(:'client');
select is(public.save_workout_log(tests.su_doc(:'l1', :'w', 5001, :'ex_b', '"junk"'::jsonb))->>'applied', 'true',
  'a save with an unreadable snapshot is still applied');
reset role;
select is((select swapped_from from public.log_exercises where log_id = :'l1'), null, 'an unreadable snapshot is stored as none');

-- Undo: the key with null clears it.
select tests.act_as(:'client');
select public.save_workout_log(tests.su_doc(:'l1', :'w', 5002, :'ex_b',
  jsonb_build_object('exerciseId', :'ex_a', 'exerciseName', 'SU Squat', 'trackingType', 'weight_reps')));
select public.save_workout_log(tests.su_doc(:'l1', :'w', 5003, :'ex_a', 'null'::jsonb));
reset role;
select is((select swapped_from from public.log_exercises where log_id = :'l1'), null, 'an Undo (null) clears the snapshot');

select * from finish();
rollback;
