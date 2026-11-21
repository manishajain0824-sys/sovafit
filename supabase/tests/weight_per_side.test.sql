begin;
select plan(26);

-- Weight per side (20261121007000): the per-exercise flag flows through save_workout, every copy path
-- (copy_workout_children: assignment, Live Sync, invite plans; copy_workout; copy_client_workout), the content hash,
-- exercise_prefs and the log snapshot, exactly like each_side. Fictional people only.
select tests.create_user('wps-coach@t.local', 'WPS Coach') as coach \gset
select tests.create_user('wps-other@t.local', 'WPS Other Coach') as other \gset
select tests.create_user('wps-client@t.local', 'WPS Client') as client \gset
select tests.create_workspace('WPS Workspace', :'coach') as ws \gset
select tests.create_workspace('WPS Other', :'other') as ws2 \gset
select tests.add_client(:'ws', :'client');
select tests.create_exercise(null, 'WPS Leg Press') as ex \gset
select tests.create_exercise(null, 'WPS Hack Squat') as ex2 \gset

-- ---------- Structure ----------
select col_not_null('public', 'workout_exercises', 'weight_per_side', 'workout_exercises.weight_per_side is not null');
select col_default_is('public', 'workout_exercises', 'weight_per_side', 'false', 'workout_exercises.weight_per_side defaults to false');
select col_default_is('public', 'log_exercises', 'weight_per_side', 'false', 'log_exercises.weight_per_side defaults to false');
select col_default_is('public', 'exercise_prefs', 'weight_per_side', 'false', 'exercise_prefs.weight_per_side defaults to false');
select ok(not exists (select 1 from public.workout_exercises where weight_per_side)
    and not exists (select 1 from public.log_exercises where weight_per_side),
  'existing rows (Each side ticks included) are not migrated');

-- ---------- save_workout ----------
\set w '5f000000-0000-4000-8000-000000000001'
\set e1 '5f000000-0000-4000-8000-0000000000e1'
create function pg_temp.doc(p_ex uuid, p_opts jsonb) returns jsonb language sql as $$
  select jsonb_build_object('id', '5f000000-0000-4000-8000-000000000001', 'name', 'WPS Lower', 'notes', null,
    'blocks', jsonb_build_array(jsonb_build_object('id', '5f000000-0000-4000-8000-0000000000b1', 'kind', 'straight',
      'exercises', jsonb_build_array(jsonb_build_object('id', '5f000000-0000-4000-8000-0000000000e1',
        'exerciseId', p_ex, 'exerciseName', 'x', 'note', null, 'sets', jsonb_build_array(jsonb_build_object(
          'id', '5f000000-0000-4000-8000-000000000501', 'setType', 'normal', 'targetRepsMin', 12, 'targetRepsMax', 12,
          'targetWeightKg', 27.2, 'targetDurationS', null, 'targetDistanceM', null, 'toFailure', false,
          'restSeconds', 90, 'note', null))) || p_opts))));
$$;
grant execute on function pg_temp.doc(uuid, jsonb) to authenticated;

select tests.act_as(:'coach');
select is(public.save_workout(:'ws', pg_temp.doc(:'ex', '{"eachSide":false,"weightPerSide":true}')), :'w'::uuid,
  'save_workout saves Weight per side');
select is((select weight_per_side from public.workout_exercises where id = :'e1'), true, 'it reads back');
select is((select weight_per_side from public.exercise_prefs where workspace_id = :'ws' and exercise_id = :'ex'), true,
  'it is remembered for the exercise (pre-fills the next time it is added)');
-- A doc from before Weight per side (an old open tab: eachSide but no weightPerSide) keeps the row's.
select public.save_workout(:'ws', pg_temp.doc(:'ex', '{"eachSide":true}') || '{"note":"old tab"}');
select is((select weight_per_side from public.workout_exercises where id = :'e1'), true,
  'a doc without weightPerSide leaves it as it was');
select is((select weight_per_side from public.exercise_prefs where workspace_id = :'ws' and exercise_id = :'ex'), true,
  '… and leaves the remembered choice alone');
reset role;

-- ---------- Copies ----------
select tests.create_workout(:'ws', 'WPS Copy', :'client', current_date) as target \gset
delete from public.workout_blocks where workout_id = :'target';
select public.copy_workout_children(:'w', :'target');
select is((select e.weight_per_side from public.workout_exercises e where e.workout_id = :'target'), true,
  'copy_workout_children (assignment, Live Sync, invite plans) copies Weight per side');

\set assigned '5f000000-0000-4000-8000-0000000000a1'
select public.copy_workout(:'w', :'client', current_date + 1, null, :'assigned');
select is((select e.weight_per_side from public.workout_exercises e where e.workout_id = :'assigned'), true,
  'copy_workout (a program day assigned to a client) copies it');

\set copied '5f000000-0000-4000-8000-0000000000c1'
select tests.act_as(:'coach');
select is(public.copy_client_workout(:'target', :'copied', :'client', current_date + 2), :'copied'::uuid,
  'the coach copies the client''s workout to another day');
reset role;
select is((select e.weight_per_side from public.workout_exercises e where e.workout_id = :'copied'), true,
  'copy_client_workout ("Copy to…") copies it');

-- ---------- Content hash ----------
select tests.create_workout(:'ws', 'WPS Hash', ex => :'ex') as wh \gset
select public.workout_content_hash(:'wh') as h0 \gset
update public.workout_exercises set each_side = true where workout_id = :'wh';
select public.workout_content_hash(:'wh') as h1 \gset
update public.workout_exercises set each_side = false where workout_id = :'wh';
select is(public.workout_content_hash(:'wh'), :'h0', 'a workout without Weight per side hashes as before');
update public.workout_exercises set weight_per_side = true where workout_id = :'wh';
select isnt(public.workout_content_hash(:'wh'), :'h0', 'Weight per side changes the hash (Live Sync sends it)');
select isnt(public.workout_content_hash(:'wh'), :'h1', '… and differently from Each side');

-- ---------- Logs ----------
\set le '5f000000-0000-4000-8000-00000000a0e1'
create function pg_temp.log(p_opts jsonb, p_rev int) returns jsonb language sql as $$
  select jsonb_build_object('id', '5f000000-0000-4000-8000-00000000a001', 'workoutId', null, 'name', 'WPS Log',
    'status', 'in_progress', 'startedAt', now(), 'finishedAt', null, 'lastActivityAt', now(), 'autoFinished', false,
    'revision', p_rev, 'notes', null, 'blocks', jsonb_build_array(jsonb_build_object(
      'id', '5f000000-0000-4000-8000-00000000a0b1', 'kind', 'straight', 'sectionId', null, 'pickedExerciseId', null,
      'exercises', jsonb_build_array(jsonb_build_object('id', '5f000000-0000-4000-8000-00000000a0e1',
        'exerciseId', (select id from public.exercises where name = 'WPS Leg Press'), 'exerciseName', 'x',
        'plannedWorkoutExerciseId', null, 'swappedFromExerciseId', null, 'note', null, 'sets', jsonb_build_array(
          jsonb_build_object('id', '5f000000-0000-4000-8000-00000000a501', 'setType', 'normal', 'target',
            jsonb_build_object('repsMin', 12, 'repsMax', 12, 'weightKg', 27.2, 'durationS', null, 'distanceM', null,
              'toFailure', false, 'restSeconds', 90),
            'actualReps', 12, 'actualWeightKg', 27.2, 'actualDurationS', null, 'actualDistanceM', null,
            'completedAt', null))) || p_opts))));
$$;
grant execute on function pg_temp.log(jsonb, int) to authenticated;

select tests.act_as(:'client');
select public.save_workout_log(pg_temp.log('{"eachSide":false,"weightPerSide":true}', 1));
select is((select weight_per_side from public.log_exercises where id = :'le'), true,
  'a log stores its plan''s Weight per side');
select is((select actual_weight_kg::numeric from public.log_sets where log_exercise_id = :'le'), 27.2::numeric,
  'the per-side weight is stored as logged (no total)');
select public.save_workout_log(pg_temp.log('{"eachSide":false}', 2));
select is((select weight_per_side from public.log_exercises where id = :'le'), true,
  'a save from an older app (no weightPerSide) keeps it');
select public.save_workout_log(pg_temp.log('{"eachSide":false,"weightPerSide":false}', 3));
select is((select weight_per_side from public.log_exercises where id = :'le'), false, 'a newer app''s save sets it');

-- An older build (no "weightPerSide" key) logging the planned exercise: the plan's Weight per side is taken, so the
-- coach still sees "/ side"; a swap or substitute there never keeps it.
\set le2 '5f000000-0000-4000-8000-00000000a0e2'
create function pg_temp.old_log(p_exercise uuid, p_swapped uuid, p_rev int) returns jsonb language sql as $$
  select jsonb_set(jsonb_set(jsonb_set(jsonb_set(pg_temp.log('{"eachSide":false}', p_rev),
    '{blocks,0,exercises,0,id}', to_jsonb('5f000000-0000-4000-8000-00000000a0e2'::text)),
    '{blocks,0,exercises,0,exerciseId}', to_jsonb(p_exercise)),
    '{blocks,0,exercises,0,plannedWorkoutExerciseId}', to_jsonb('5f000000-0000-4000-8000-0000000000e1'::text)),
    '{blocks,0,exercises,0,swappedFromExerciseId}', coalesce(to_jsonb(p_swapped), 'null'::jsonb));
$$;
grant execute on function pg_temp.old_log(uuid, uuid, int) to authenticated;
select public.save_workout_log(pg_temp.old_log(:'ex', null, 4));
select is((select weight_per_side from public.log_exercises where id = :'le2'), true,
  'a log from an older build takes the plan''s Weight per side for the planned exercise');
select public.save_workout_log(pg_temp.old_log(:'ex2', :'ex', 5));
select is((select weight_per_side from public.log_exercises where id = :'le2'), false,
  'an older build''s swap to another exercise does not keep "/ side"');
select public.save_workout_log(pg_temp.old_log(:'ex', null, 6));
select is((select weight_per_side from public.log_exercises where id = :'le2'), true,
  '… and swapping back to the planned exercise takes the plan''s again');
reset role;
-- A new exercise row for another exercise on an older build never inherits it either.
select tests.act_as(:'client');
select public.save_workout_log(jsonb_set(pg_temp.old_log(:'ex2', :'ex', 7), '{blocks,0,exercises,0,id}',
  to_jsonb('5f000000-0000-4000-8000-00000000a0e3'::text)));
select is((select weight_per_side from public.log_exercises where id = '5f000000-0000-4000-8000-00000000a0e3'), false,
  'an older build''s swapped exercise inserted fresh does not inherit the plan''s Weight per side');
reset role;

select tests.act_as(:'other');
select is((select count(*)::int from public.log_exercises where id = :'le'), 0,
  'another workspace''s coach still cannot read the log exercise');
reset role;

select * from finish();
rollback;
