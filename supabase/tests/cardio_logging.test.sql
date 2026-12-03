begin;
select plan(38);

-- Cardio and library fields (20261202120000-20261202120200): the new library columns and their rules, incline and
-- level through save_workout, every copy path, the content hash and the log save, and older builds' saves that don't
-- know them. Fictional people only.
select tests.create_user('cardio-coach@t.local', 'Cardio Coach') as coach \gset
select tests.create_user('cardio-client@t.local', 'Cardio Client') as client \gset
select tests.create_workspace('Cardio Workspace', :'coach') as ws \gset
select tests.add_client(:'ws', :'client');
select tests.create_exercise(null, 'Cardio Treadmill', 'distance') as tread \gset
select tests.create_exercise(:'ws', 'Cardio Custom Bike', 'time') as custom \gset

-- ---------- Structure ----------
select has_column('public', 'exercises', 'tracking_type_v2', 'exercises.tracking_type_v2 exists');
select col_is_null('public', 'exercises', 'tracking_type_v2', 'it is nullable (null: tracking_type)');
select col_is_null('public', 'exercises', 'per_side', 'exercises.per_side is nullable');
select col_is_null('public', 'exercises', 'default_rows', 'exercises.default_rows is nullable');
select col_type_is('public', 'workout_sets', 'target_incline_pct', 'numeric(3,1)', 'incline keeps one decimal');
select col_type_is('public', 'log_sets', 'actual_level', 'smallint', 'level is a whole number');
select ok(exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid
    where t.typname = 'tracking_type' and e.enumlabel = 'weight_distance'),
  'tracking_type knows weight_distance (and the cardio types)');

-- Built-in rows only get library values; nothing else (custom exercises, plans, logs) is touched.
select is((select count(*)::int from public.exercises where source <> 'builtin'
    and (tracking_type_v2 is not null or per_side is not null or default_rows is not null)), 0,
  'no custom exercise has the new library values');

update public.exercises set tracking_type_v2 = 'cardio_incline', per_side = null, default_rows = 1 where id = :'tread';
select is((select tracking_type::text || ' ' || tracking_type_v2::text from public.exercises where id = :'tread'),
  'distance cardio_incline', 'a treadmill keeps tracking_type distance (older builds) next to its cardio type');
select throws_ok($$update public.exercises set tracking_type_v2 = 'reps' where name = 'Cardio Treadmill'$$, '23514', null,
  'tracking_type_v2 holds only the newer types');
select throws_ok($$update public.exercises set per_side = 'arm' where name = 'Cardio Treadmill'$$, '23514', null,
  'per_side is leg or side');
select throws_ok($$update public.exercises set default_rows = 0 where name = 'Cardio Treadmill'$$, '23514', null,
  'default_rows is 1 to 10');
select throws_ok($$update public.exercises set tracking_type = 'cardio' where name = 'Cardio Treadmill'$$, '23514', null,
  'tracking_type itself still holds only the five library kinds');

-- A coach can't set them, not even on a custom exercise (no column grant).
select tests.act_as(:'coach');
select throws_ok(format($$update public.exercises set tracking_type_v2 = 'cardio' where id = %L$$, :'custom'), '42501', null,
  'a coach cannot set tracking_type_v2');
select throws_ok(format($$update public.exercises set per_side = 'leg' where id = %L$$, :'custom'), '42501', null,
  'a coach cannot set per_side');
reset role;

-- ---------- save_workout ----------
\set w 'c4000000-0000-4000-8000-000000000001'
\set s1 'c4000000-0000-4000-8000-000000000501'
create function pg_temp.doc(p_set jsonb) returns jsonb language sql as $$
  select jsonb_build_object('id', 'c4000000-0000-4000-8000-000000000001', 'name', 'Cardio day', 'notes', null,
    'blocks', jsonb_build_array(jsonb_build_object('id', 'c4000000-0000-4000-8000-0000000000b1', 'kind', 'straight',
      'exercises', jsonb_build_array(jsonb_build_object('id', 'c4000000-0000-4000-8000-0000000000e1',
        'exerciseId', (select id from public.exercises where name = 'Cardio Treadmill'), 'exerciseName', 'x',
        'trackingType', 'cardio_incline', 'note', null, 'eachSide', false,
        'sets', jsonb_build_array(jsonb_build_object(
          'id', 'c4000000-0000-4000-8000-000000000501', 'setType', 'normal', 'targetRepsMin', null, 'targetRepsMax', null,
          'targetWeightKg', null, 'targetDurationS', 1800, 'targetDistanceM', 3000, 'toFailure', false,
          'restSeconds', 0, 'note', null) || p_set))))));
$$;
grant execute on function pg_temp.doc(jsonb) to authenticated;

select tests.act_as(:'coach');
select is(public.save_workout(:'ws', pg_temp.doc('{"targetInclinePct": 5.25, "targetLevel": 7}')), :'w'::uuid,
  'save_workout saves a cardio set');
select is((select target_incline_pct from public.workout_sets where id = :'s1'), 5.3::numeric(3,1),
  'incline reads back, rounded to one decimal');
select is((select target_level from public.workout_sets where id = :'s1'), 7::smallint, 'level reads back');
select is((select tracking_type from public.workout_exercises where block_id = 'c4000000-0000-4000-8000-0000000000b1'),
  null, 'a cardio type in the doc is stored as "the library kind" (null), never on the workout exercise');
-- A tab opened before cardio (no incline or level key) keeps the set's values.
select public.save_workout(:'ws', pg_temp.doc('{}') || '{"notes": "old tab"}');
select is((select target_incline_pct::text || ' ' || target_level from public.workout_sets where id = :'s1'), '5.3 7',
  'a doc without the keys keeps incline and level');
select public.save_workout(:'ws', pg_temp.doc('{"targetInclinePct": 99, "targetLevel": "high"}'));
select is((select coalesce(target_incline_pct::text, 'none') || ' ' || coalesce(target_level::text, 'none')
    from public.workout_sets where id = :'s1'), 'none none', 'values out of range are stored as none, not refused');
select public.save_workout(:'ws', pg_temp.doc('{"targetInclinePct": 12, "targetLevel": null}'));
select is((select coalesce(target_incline_pct::text, 'none') || ' ' || coalesce(target_level::text, 'none')
    from public.workout_sets where id = :'s1'), '12.0 none', 'a null clears');
reset role;

-- ---------- Copies ----------
select tests.create_workout(:'ws', 'Cardio copy', :'client', current_date) as target \gset
delete from public.workout_blocks where workout_id = :'target';
select public.copy_workout_children(:'w', :'target');
select is((select s.target_incline_pct from public.workout_sets s where s.workout_id = :'target'), 12.0::numeric(3,1),
  'copy_workout_children (assignment, Live Sync, invite plans) copies the incline');
update public.workout_sets set target_level = 4 where id = :'s1';
delete from public.workout_blocks where workout_id = :'target';
select public.copy_workout_children(:'w', :'target');
select is((select s.target_level from public.workout_sets s where s.workout_id = :'target'), 4::smallint,
  '… and the level');

-- ---------- Content hash ----------
-- The previous version (20261121007000), to prove a workout without incline or level hashes exactly as before.
create function pg_temp.old_hash(p_workout uuid) returns text language sql stable as $$
  select md5(jsonb_build_array(w.name, w.notes, (
    select coalesce(jsonb_agg(jsonb_build_array(b.position, b.kind, b.section_id, b.section_name, (
      select coalesce(jsonb_agg(jsonb_build_array(e.position, e.exercise_id, e.note, (
        select coalesce(jsonb_agg(jsonb_build_array(s.position, s.set_type, s.target_reps_min, s.target_reps_max,
          s.target_weight_kg, s.target_duration_s, s.target_distance_m, s.to_failure, s.rest_seconds, s.note)
          order by s.position), '[]'::jsonb)
        from public.workout_sets s where s.workout_exercise_id = e.id
      ), (
        select coalesce(jsonb_agg(jsonb_build_array(x.position, x.exercise_id, x.note, x.sets) order by x.position),
          '[]'::jsonb)
        from public.workout_substitutes x where x.workout_exercise_id = e.id
      ) || case when e.tracking_type is not null or e.each_side or e.tempo is not null
           then jsonb_build_array(e.tracking_type, e.each_side, e.tempo) else '[]'::jsonb end
      || case when e.weight_per_side then jsonb_build_array('weight_per_side') else '[]'::jsonb end
      ) order by e.position), '[]'::jsonb)
      from public.workout_exercises e where e.block_id = b.id
    )) order by b.position), '[]'::jsonb)
    from public.workout_blocks b where b.workout_id = w.id
  ))::text)
  from public.workouts w where w.id = p_workout;
$$;
select tests.create_workout(:'ws', 'Cardio hash') as wh \gset
select is(public.workout_content_hash(:'wh'), pg_temp.old_hash(:'wh'),
  'a workout without incline or level hashes exactly as before (no client copy looks out of date)');
update public.workout_sets set target_incline_pct = 3 where workout_id = :'wh' and position = 0;
select isnt(public.workout_content_hash(:'wh'), pg_temp.old_hash(:'wh'), 'an incline changes the hash (Live Sync sends it)');
update public.workout_sets set target_incline_pct = null, target_level = 6 where workout_id = :'wh' and position = 0;
select isnt(public.workout_content_hash(:'wh'), pg_temp.old_hash(:'wh'), '… and so does a level');

-- ---------- Logs ----------
\set ls 'c4000000-0000-4000-8000-00000000a501'
create function pg_temp.log(p_set jsonb, p_target jsonb, p_rev int) returns jsonb language sql as $$
  select jsonb_build_object('id', 'c4000000-0000-4000-8000-00000000a001', 'workoutId', null, 'name', 'Cardio log',
    'status', 'in_progress', 'startedAt', now(), 'finishedAt', null, 'lastActivityAt', now(), 'autoFinished', false,
    'revision', p_rev, 'notes', null, 'blocks', jsonb_build_array(jsonb_build_object(
      'id', 'c4000000-0000-4000-8000-00000000a0b1', 'kind', 'straight', 'sectionId', null, 'pickedExerciseId', null,
      'exercises', jsonb_build_array(jsonb_build_object('id', 'c4000000-0000-4000-8000-00000000a0e1',
        'exerciseId', (select id from public.exercises where name = 'Cardio Treadmill'), 'exerciseName', 'x',
        'trackingType', 'cardio_incline', 'plannedWorkoutExerciseId', null, 'swappedFromExerciseId', null, 'note', null,
        'sets', jsonb_build_array(jsonb_build_object('id', 'c4000000-0000-4000-8000-00000000a501', 'setType', 'normal',
          'target', jsonb_build_object('repsMin', null, 'repsMax', null, 'weightKg', null, 'durationS', 1800,
            'distanceM', 3000, 'toFailure', false, 'restSeconds', null) || p_target,
          'actualReps', null, 'actualWeightKg', null, 'actualDurationS', 1750, 'actualDistanceM', 3100,
          'completedAt', null) || p_set))))));
$$;
grant execute on function pg_temp.log(jsonb, jsonb, int) to authenticated;

select tests.act_as(:'client');
select is(public.save_workout_log(pg_temp.log('{"actualInclinePct": 6, "actualLevel": 9}', '{"inclinePct": 5, "level": 8}', 1))
    ->> 'applied', 'true', 'a newer app saves a cardio log');
select is((select target_incline_pct::text || ' ' || actual_incline_pct || ' ' || target_level || ' ' || actual_level
    from public.log_sets where id = :'ls'), '5.0 6.0 8 9', 'planned and done incline and level are stored');
select is((select actual_duration_s::text || ' ' || actual_distance_m from public.log_sets where id = :'ls'), '1750 3100.00',
  '… with time and distance as before');
select is((select tracking_type from public.log_exercises where id = 'c4000000-0000-4000-8000-00000000a0e1'), null,
  'the log exercise stores no cardio type (it reads the library kind)');
-- Build 19 and older OTA bundles: no incline or level keys at all.
select is(public.save_workout_log(pg_temp.log('{}', '{}', 2)) ->> 'applied', 'true', 'an older build''s save is accepted');
select is((select target_incline_pct::text || ' ' || actual_incline_pct || ' ' || target_level || ' ' || actual_level
    from public.log_sets where id = :'ls'), '5.0 6.0 8 9', '… and keeps the incline and level it doesn''t know');
select is(public.save_workout_log(pg_temp.log('{"actualInclinePct": 55, "actualLevel": -1}', '{"inclinePct": "x"}', 3))
    ->> 'applied', 'true', 'values out of range never refuse the save (the phone would drop the workout)');
select is((select coalesce(target_incline_pct::text, 'none') || ' ' || coalesce(actual_incline_pct::text, 'none') || ' '
    || coalesce(actual_level::text, 'none') from public.log_sets where id = :'ls'), 'none none none', '… they are stored as none');
-- A substitute option or swap snapshot names its type: the newer types are accepted.
select is(public.save_workout_log(jsonb_set(pg_temp.log('{}', '{}', 4), '{blocks,0,exercises,0,substituteOptions}',
    jsonb_build_array(
      jsonb_build_object('substituteId', null, 'exerciseId', (select id from public.exercises where name = 'Cardio Treadmill'),
        'exerciseName', 'x', 'trackingType', 'cardio_incline', 'note', null,
        'sets', jsonb_build_array(jsonb_build_object('setType', 'normal', 'target', jsonb_build_object('durationS', 600)))),
      jsonb_build_object('substituteId', 'c4000000-0000-4000-8000-00000000a5b1',
        'exerciseId', (select id from public.exercises where name = 'Cardio Custom Bike'),
        'exerciseName', 'y', 'trackingType', 'weight_distance', 'note', null,
        'sets', jsonb_build_array(jsonb_build_object('setType', 'normal', 'target', jsonb_build_object('distanceM', 40))))
    ))) ->> 'applied', 'true', 'substitute options with a cardio or weight and distance type are accepted');
reset role;

-- Another client can't write into this log's sets.
select tests.create_user('cardio-other@t.local', 'Other Client') as other \gset
select tests.add_client(:'ws', :'other');
select tests.act_as(:'other');
select throws_ok($$select public.save_workout_log(pg_temp.log('{"actualInclinePct": 1}', '{}', 9))$$, '42501', null,
  'another client cannot save into the log');
reset role;
select is((select actual_incline_pct from public.log_sets where id = :'ls'), null, '… and nothing changed');

select * from finish();
rollback;
