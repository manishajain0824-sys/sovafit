begin;
select plan(23);

-- Measurements choice for distance exercises (20261208500000): a coach can pick Weight / Reps / Time / Distance for
-- any non-cardio workout exercise (Suitcase Carry: Time instead of Distance), saved by save_workout and carried into
-- the client's log by save_workout_log, with older builds' log saves guarded. Fictional people only.
select tests.create_user('mc-coach@t.local', 'MC Coach') as coach \gset
select tests.create_user('mc-client@t.local', 'MC Client') as client \gset
select tests.create_user('mc-other@t.local', 'MC Other Coach') as other \gset
select tests.create_workspace('MC Workspace', :'coach') as ws \gset
select tests.create_workspace('MC Other', :'other') as ws2 \gset
select tests.add_client(:'ws', :'client');
-- Suitcase Carry as in the library: tracking_type distance (older builds), tracking_type_v2 weight_distance.
select tests.create_exercise(null, 'MC Carry', 'distance') as carry \gset
update public.exercises set tracking_type_v2 = 'weight_distance' where id = :'carry';
select tests.create_exercise(null, 'MC Bench') as bench \gset
select tests.create_exercise(null, 'MC Treadmill', 'distance') as tread \gset
update public.exercises set tracking_type_v2 = 'cardio_incline' where id = :'tread';

-- ---------- Constraints ----------
select tests.create_workout(:'ws', 'MC Plain', ex => :'bench') as wp \gset
select id as wpe from public.workout_exercises where workout_id = :'wp' \gset
select lives_ok(format($$update public.workout_exercises set tracking_type = 'distance' where id = %L$$, :'wpe'),
  'a workout exercise can measure distance');
select lives_ok(format($$update public.workout_exercises set tracking_type = 'weight_distance' where id = %L$$, :'wpe'),
  '… or weight and distance');
select throws_ok(format($$update public.workout_exercises set tracking_type = 'cardio' where id = %L$$, :'wpe'),
  '23514', null, 'a cardio type is never a pick on a workout exercise');
select throws_ok(format($$insert into public.exercise_prefs (workspace_id, exercise_id, tracking_type)
    values (%L, %L, 'cardio_level')$$, :'ws', :'bench'),
  '23514', null, '… nor a remembered choice');
select lives_ok(format($$insert into public.exercise_prefs (workspace_id, exercise_id, tracking_type)
    values (%L, %L, 'distance')$$, :'ws', :'bench'), 'a remembered choice can be distance');
delete from public.exercise_prefs where workspace_id = :'ws';

-- ---------- save_workout ----------
\set w '6c000000-0000-4000-8000-000000000001'
\set e1 '6c000000-0000-4000-8000-0000000000e1'
\set e2 '6c000000-0000-4000-8000-0000000000e2'
\set e3 '6c000000-0000-4000-8000-0000000000e3'
create function pg_temp.doc(p_carry text, p_bench text, p_tread text) returns jsonb language sql as $$
  select jsonb_build_object('id', '6c000000-0000-4000-8000-000000000001', 'name', 'MC Day', 'notes', null,
    'blocks', jsonb_build_array(
      jsonb_build_object('id', '6c000000-0000-4000-8000-0000000000b1', 'kind', 'straight', 'exercises', jsonb_build_array(
        jsonb_build_object('id', '6c000000-0000-4000-8000-0000000000e1', 'exerciseId',
          (select id from public.exercises where name = 'MC Carry'), 'exerciseName', 'x', 'note', null,
          'trackingType', p_carry, 'eachSide', false, 'tempo', null,
          'sets', jsonb_build_array(jsonb_build_object('id', '6c000000-0000-4000-8000-000000000501', 'setType', 'normal',
            'targetRepsMin', null, 'targetRepsMax', null, 'targetWeightKg', 24, 'targetDurationS', 45,
            'targetDistanceM', null, 'toFailure', false, 'restSeconds', 60, 'note', null))))),
      jsonb_build_object('id', '6c000000-0000-4000-8000-0000000000b2', 'kind', 'straight', 'exercises', jsonb_build_array(
        jsonb_build_object('id', '6c000000-0000-4000-8000-0000000000e2', 'exerciseId',
          (select id from public.exercises where name = 'MC Bench'), 'exerciseName', 'y', 'note', null,
          'trackingType', p_bench, 'eachSide', false, 'tempo', null,
          'sets', jsonb_build_array(jsonb_build_object('id', '6c000000-0000-4000-8000-000000000502', 'setType', 'normal',
            'targetRepsMin', null, 'targetRepsMax', null, 'targetWeightKg', 40, 'targetDurationS', null,
            'targetDistanceM', 20, 'toFailure', false, 'restSeconds', 60, 'note', null))))),
      jsonb_build_object('id', '6c000000-0000-4000-8000-0000000000b3', 'kind', 'straight', 'exercises', jsonb_build_array(
        jsonb_build_object('id', '6c000000-0000-4000-8000-0000000000e3', 'exerciseId',
          (select id from public.exercises where name = 'MC Treadmill'), 'exerciseName', 'z', 'note', null,
          'trackingType', p_tread, 'eachSide', false, 'tempo', null,
          'sets', jsonb_build_array(jsonb_build_object('id', '6c000000-0000-4000-8000-000000000503', 'setType', 'normal',
            'targetRepsMin', null, 'targetRepsMax', null, 'targetWeightKg', null, 'targetDurationS', 600,
            'targetDistanceM', null, 'toFailure', false, 'restSeconds', null, 'note', null)))))));
$$;
grant execute on function pg_temp.doc(text, text, text) to authenticated;

select tests.act_as(:'coach');
-- The library kind, as a newer build sends it: stored as null (follows the library), as before.
select is(public.save_workout(:'ws', pg_temp.doc('weight_distance', 'weight_reps', 'cardio_incline')), :'w'::uuid,
  'a workout with the library kinds saves');
select results_eq(format($$select coalesce(tracking_type::text, 'library') from public.workout_exercises
    where id in (%L, %L, %L) order by id$$, :'e1', :'e2', :'e3'),
  $$values ('library'), ('library'), ('library')$$, 'the library kinds are stored as null (unchanged behaviour)');

select public.save_workout(:'ws', pg_temp.doc('weight_time', 'weight_distance', 'time'));
select is((select tracking_type::text from public.workout_exercises where id = :'e1'), 'weight_time',
  'Suitcase Carry: Weight · Time instead of Weight · Distance is saved');
select is((select target_duration_s from public.workout_sets where workout_exercise_id = :'e1'), 45,
  '… with its time target');
select is((select tracking_type::text from public.workout_exercises where id = :'e2'), 'weight_distance',
  'a weight-and-reps exercise can measure weight and distance');
select is((select tracking_type::text from public.workout_exercises where id = :'e3'), null,
  'a cardio exercise keeps its kind whatever the doc says');
select is((select tracking_type::text from public.exercise_prefs where workspace_id = :'ws' and exercise_id = :'carry'),
  'weight_time', 'the choice is remembered for the next time the exercise is added');

select public.save_workout(:'ws', pg_temp.doc('distance', 'reps', 'cardio_incline'));
select is((select tracking_type::text from public.workout_exercises where id = :'e1'), 'distance',
  'Distance alone can be picked for an exercise whose library kind is weight and distance');
select public.save_workout(:'ws', pg_temp.doc('cardio', 'weight_reps', 'cardio_incline'));
select is((select tracking_type::text from public.workout_exercises where id = :'e1'), null,
  'a cardio type is never stored as a pick (it follows the library)');
-- Back to the coach's pick for the log tests.
select public.save_workout(:'ws', pg_temp.doc('weight_time', 'weight_reps', 'cardio_incline'));
reset role;

-- ---------- save_workout_log ----------
\set le '6c000000-0000-4000-8000-00000000a0e1'
create function pg_temp.log(p_tt text, p_planned uuid, p_rev int) returns jsonb language sql as $$
  select jsonb_build_object('id', '6c000000-0000-4000-8000-00000000a001', 'workoutId', null, 'name', 'MC log',
    'status', 'in_progress', 'startedAt', now(), 'finishedAt', null, 'lastActivityAt', now(), 'autoFinished', false,
    'revision', p_rev, 'notes', null, 'blocks', jsonb_build_array(jsonb_build_object(
      'id', '6c000000-0000-4000-8000-00000000a0b1', 'kind', 'straight', 'sectionId', null, 'pickedExerciseId', null,
      'exercises', jsonb_build_array(jsonb_build_object('id', '6c000000-0000-4000-8000-00000000a0e1',
        'exerciseId', (select id from public.exercises where name = 'MC Carry'), 'exerciseName', 'x',
        'trackingType', p_tt, 'plannedWorkoutExerciseId', p_planned, 'swappedFromExerciseId', null, 'note', null,
        'eachSide', false, 'tempo', null,
        'sets', jsonb_build_array(jsonb_build_object('id', '6c000000-0000-4000-8000-00000000a501', 'setType', 'normal',
          'target', jsonb_build_object('repsMin', null, 'repsMax', null, 'weightKg', 24, 'durationS', 45,
            'distanceM', null, 'toFailure', false, 'restSeconds', 60),
          'actualReps', null, 'actualWeightKg', 24, 'actualDurationS', 40, 'actualDistanceM', null,
          'completedAt', null)))))));
$$;
grant execute on function pg_temp.log(text, uuid, int) to authenticated;

select tests.act_as(:'client');
select is(public.save_workout_log(pg_temp.log('weight_time', :'e1', 1)) ->> 'applied', 'true',
  'the phone saves a log with the coach''s pick');
select is((select tracking_type::text from public.log_exercises where id = :'le'), 'weight_time',
  '… and the log keeps Weight · Time');
select is(public.save_workout_log(pg_temp.log('weight_distance', :'e1', 2)) ->> 'applied', 'true',
  'a build that shows the library kind saves too');
select is((select tracking_type::text from public.log_exercises where id = :'le'), null,
  '… and its log follows the library, as before');
-- A build from before tracking_type_v2 always sends "distance" for this exercise: not a pick unless planned.
select is(public.save_workout_log(pg_temp.log('distance', :'e1', 3)) ->> 'applied', 'true',
  'a build from before tracking_type_v2 saves');
select is((select tracking_type::text from public.log_exercises where id = :'le'), null,
  '… and its "distance" is not taken as a pick the coach never made');
reset role;

update public.workout_exercises set tracking_type = 'distance' where id = :'e1';
select tests.act_as(:'client');
select public.save_workout_log(pg_temp.log('distance', :'e1', 4));
select is((select tracking_type::text from public.log_exercises where id = :'le'), 'distance',
  'when the coach planned Distance alone, the log keeps it');
reset role;

-- Another workspace's plan with "distance" doesn't count for this client's log.
select tests.create_workout(:'ws2', 'MC Other plan', ex => :'carry') as wo \gset
select id as woe from public.workout_exercises where workout_id = :'wo' \gset
update public.workout_exercises set tracking_type = 'distance' where id = :'woe';
update public.log_exercises set tracking_type = null where id = :'le';
select tests.act_as(:'client');
select public.save_workout_log(pg_temp.log('distance', :'woe', 5));
select is((select tracking_type::text from public.log_exercises where id = :'le'), null,
  'another workspace''s plan never makes an older build''s "distance" a pick');
reset role;

-- Another coach can't save into this workspace's workout.
select tests.act_as(:'other');
select throws_ok(format($$select public.save_workout(%L, pg_temp.doc('weight_time', 'weight_reps', 'cardio'))$$, :'ws'),
  '42501', null, 'a coach of another workspace cannot save this workout');
reset role;

select * from finish();
rollback;
