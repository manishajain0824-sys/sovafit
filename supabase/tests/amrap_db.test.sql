begin;
select plan(137);

-- AMRAP, database part (plan amrap.md, PR 3): the new columns, their checks and grants, the app level a client's phone
-- reports (profiles.workout_level), clients_needing_update, the plan and log saves (save_workout, apply_log_amrap through
-- save_workout_log / coach_save_workout_log), the content hash, copies, award_inputs and "last time".
-- The paths that copy a plan to a client (assign, program, Live Sync, any time, edit, day copy, invite, swap) are in
-- amrap_paths.test.sql. Fictional people only.

select tests.create_user('am-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('am-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('am-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('am-a2@t.local', 'Client A2') as a2 \gset
select tests.create_user('am-a3@t.local', 'Client A3') as a3 \gset
select tests.create_user('am-a4@t.local', 'Client A4') as a4 \gset
select tests.create_user('am-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('AM Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('AM Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_a', :'a3');
select tests.add_client(:'ws_a', :'a4');
select tests.add_client(:'ws_b', :'b1');
select tests.create_exercise(null, 'AM Pull-up', 'reps') as ex1 \gset
select tests.create_exercise(null, 'AM Push-up', 'reps') as ex2 \gset
select tests.create_exercise(null, 'AM Squat', 'reps') as ex3 \gset

-- a1: an updated phone (level 1). a2: a phone with old code (a push device, no level). a3: never used an app.
-- a4: logged a workout once (an app), no level. b1: another workspace's client, on an old phone.
insert into public.push_devices (token, user_id, app_version) values
  (repeat('a1', 32), :'a1', '1.0.0'), (repeat('a2', 32), :'a2', '1.0.0'), (repeat('b1', 32), :'b1', '1.0.0');
update public.profiles set workout_level = 1 where id = :'a1';
select tests.create_log(:'ws_a', :'a4') as a4_log \gset

-- A coach's workout doc: one block of two exercises with one set each (reps per round p_reps).
-- p_amrap is the block's "amrap" (p_key false: a doc from before AMRAP, with no key at all).
create function tests.am_wdoc(p_id uuid, p_block uuid, p_amrap jsonb, p_key boolean default true, p_reps int default 10,
  p_kind text default 'superset', p_set_extra jsonb default '{}', p_ex_extra jsonb default '{}', p_more_sets boolean default false)
returns jsonb language sql as $$
  select jsonb_build_object('id', p_id, 'name', 'AM workout', 'notes', null,
    'blocks', jsonb_build_array(jsonb_build_object('id', p_block, 'kind', p_kind,
      'exercises', (select jsonb_agg(jsonb_build_object('id', md5(p_block::text || n)::uuid,
          'exerciseId', (select e.id from public.exercises e where e.name = case n when 1 then 'AM Pull-up' else 'AM Push-up' end),
          'exerciseName', 'x', 'trackingType', 'reps', 'note', null, 'eachSide', false,
          'sets', jsonb_build_array(jsonb_build_object('id', md5(p_block::text || n || 's')::uuid, 'setType', 'normal',
              'targetRepsMin', p_reps, 'targetRepsMax', p_reps, 'targetWeightKg', null, 'targetDurationS', null,
              'targetDistanceM', null, 'toFailure', false, 'restSeconds', 0, 'note', null) || p_set_extra)
            || case when p_more_sets then jsonb_build_array(jsonb_build_object('id', md5(p_block::text || n || 't')::uuid,
              'setType', 'normal', 'targetRepsMin', p_reps, 'targetRepsMax', p_reps, 'targetWeightKg', null,
              'targetDurationS', null, 'targetDistanceM', null, 'toFailure', false, 'restSeconds', 0, 'note', null))
              else '[]'::jsonb end) || p_ex_extra order by n)
        from generate_series(1, 2) n))
      || case when p_key then jsonb_build_object('amrap', p_amrap) else '{}'::jsonb end));
$$;

-- An AMRAP clock with p_laps rounds of 10 + 10, one a minute (a 10-minute AMRAP: 600000 ms).
create function tests.am_state(p_laps int) returns jsonb language sql as $$
  select jsonb_build_object('startedAt', 1767000000000::bigint, 'runAt', null, 'bankedMs', p_laps * 60000,
    'laps', coalesce((select jsonb_agg(jsonb_build_object('ms', i * 60000, 'reps', jsonb_build_array(10, 10)) order by i)
      from generate_series(1, p_laps) i), '[]'::jsonb),
    'roundReps', null, 'endedAt', null, 'savedAt', null);
$$;
create function tests.am_score(p_laps int) returns jsonb language sql as $$
  select jsonb_build_object('seconds', 600, 'name', 'Cindy', 'rounds', p_laps, 'state', tests.am_state(p_laps));
$$;

-- A log doc: one block of the two exercises, one done set each (p_target: the plan's reps per round).
create function tests.am_ldoc(p_id uuid, p_rev int, p_amrap jsonb, p_key boolean default true, p_target int default 10,
  p_kind text default 'superset', p_more_sets boolean default false)
returns jsonb language sql as $$
  select jsonb_build_object('id', p_id, 'workoutId', null, 'name', 'AM log', 'status', 'in_progress',
    'startedAt', now() - interval '20 minutes', 'finishedAt', null, 'lastActivityAt', now() - interval '1 minute',
    'autoFinished', false, 'revision', p_rev, 'notes', null,
    'blocks', jsonb_build_array(jsonb_build_object('id', md5(p_id::text || 'b')::uuid, 'kind', p_kind,
      'sectionId', null, 'pickedExerciseId', null,
      'exercises', (select jsonb_agg(jsonb_build_object('id', md5(p_id::text || n)::uuid,
          'exerciseId', (select e.id from public.exercises e where e.name = case n when 1 then 'AM Pull-up' else 'AM Push-up' end),
          'exerciseName', 'x', 'trackingType', 'reps', 'plannedWorkoutExerciseId', null, 'swappedFromExerciseId', null,
          'note', null,
          'sets', (select jsonb_agg(jsonb_build_object('id', md5(p_id::text || n || 's' || k)::uuid, 'setType', 'normal',
              'target', jsonb_build_object('repsMin', p_target, 'repsMax', p_target, 'weightKg', null, 'durationS', null,
                'distanceM', null, 'toFailure', false, 'restSeconds', null),
              'actualReps', 20, 'actualWeightKg', null, 'actualDurationS', null, 'actualDistanceM', null,
              'completedAt', case when p_kind = 'choice' then 'null'::jsonb else to_jsonb(now() - interval '2 minutes') end)
              order by k)
            from generate_series(1, case when p_more_sets then 2 else 1 end) k)) order by n)
        from generate_series(1, 2) n))
      || case when p_key then jsonb_build_object('amrap', p_amrap) else '{}'::jsonb end));
$$;

-- The SQLSTATE and hint of a statement's error ('ok' when it runs).
create function tests.am_err(p_sql text) returns text language plpgsql as $$
declare
  v_state text;
  v_hint text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint;
  return v_state || ' ' || coalesce(nullif(v_hint, ''), '-');
end;
$$;
grant execute on all functions in schema tests to authenticated, anon;

\set w '5a000000-0000-4000-8000-000000000001'
\set wb '5a000000-0000-4000-8000-0000000000b1'
\set l1 '5a000000-0000-4000-8000-000000000101'
\set l2 '5a000000-0000-4000-8000-000000000102'

-- ---------- Structure ----------
select col_type_is('public', 'workout_blocks', 'amrap_seconds', 'integer', 'workout_blocks.amrap_seconds');
select col_type_is('public', 'workout_blocks', 'amrap_name', 'text', 'workout_blocks.amrap_name');
select col_type_is('public', 'log_blocks', 'amrap_seconds', 'integer', 'log_blocks.amrap_seconds');
select col_type_is('public', 'log_blocks', 'amrap_name', 'text', 'log_blocks.amrap_name');
select col_type_is('public', 'log_blocks', 'amrap_rounds', 'smallint', 'log_blocks.amrap_rounds');
select col_type_is('public', 'log_blocks', 'amrap_state', 'jsonb', 'log_blocks.amrap_state');
select col_type_is('public', 'profiles', 'workout_level', 'smallint', 'profiles.workout_level');
select col_is_null('public', 'profiles', 'workout_level', 'workout_level is nullable (no level reported)');
select col_not_null('public', 'app_config', 'amrap_enabled', 'app_config.amrap_enabled is not null');
select col_default_is('public', 'app_config', 'amrap_enabled', 'false', '… and off by default');
select ok(exists (select 1 from pg_indexes where schemaname = 'public' and tablename = 'log_blocks'
    and indexdef ilike '%(client_id)%where (amrap_seconds is not null)%'),
  'a partial index finds a client''s AMRAP scores');
select is((select count(*)::int from public.workout_blocks where amrap_seconds is not null or amrap_name is not null)
    + (select count(*)::int from public.log_blocks where amrap_seconds is not null or amrap_rounds is not null
      or amrap_state is not null), 0, 'no existing block is touched');

-- Column checks.
select tests.create_workout(:'ws_a', 'AM Plain') as plain \gset
select throws_ok(format('update public.workout_blocks set amrap_seconds = 59 where workout_id = %L', :'plain'), '23514', null,
  'an AMRAP lasts at least a minute');
select throws_ok(format('update public.workout_blocks set amrap_seconds = 7201 where workout_id = %L', :'plain'), '23514', null,
  '… and at most two hours');
select throws_ok(format('update public.workout_blocks set amrap_name = %L where workout_id = %L', 'Cindy', :'plain'), '23514', null,
  'a name needs a time');
select throws_ok(format('update public.workout_blocks set amrap_seconds = 600, amrap_name = %L where workout_id = %L',
    repeat('x', 101), :'plain'), '23514', null, 'a name is at most 100 characters');
select throws_ok(format('update public.workout_blocks set amrap_seconds = 600, kind = %L where workout_id = %L', 'choice', :'plain'),
  '23514', null, 'a pick-one group is never an AMRAP');
select throws_ok(format('update public.log_blocks set amrap_seconds = 600, amrap_rounds = 501 where log_id = %L', :'a4_log'),
  '23514', null, 'rounds are 0 to 500');
select throws_ok(format('update public.log_blocks set amrap_seconds = 600, amrap_state = %L where log_id = %L', '[]', :'a4_log'),
  '23514', null, 'the clock is an object');
select throws_ok(format('update public.log_blocks set amrap_seconds = 600, amrap_state = %L where log_id = %L',
    jsonb_build_object('laps', (select jsonb_agg(jsonb_build_object('ms', null, 'reps', jsonb_build_array(1)))
      from generate_series(1, 501))), :'a4_log'),
  '23514', null, 'the clock keeps at most 500 rounds');
select throws_ok(format('update public.log_blocks set amrap_seconds = 600, amrap_state = %L where log_id = %L',
    jsonb_build_object('laps', '[]'::jsonb, 'pad', repeat('x', 41000)), :'a4_log'),
  '23514', null, 'the clock is at most 40 KB of text');
select throws_ok(format('update public.log_blocks set amrap_rounds = 3 where log_id = %L', :'a4_log'), '23514', null,
  'a score needs a time');

-- ---------- Grants ----------
select ok(has_column_privilege('authenticated', 'public.workout_blocks', 'amrap_seconds', 'insert')
  and has_column_privilege('authenticated', 'public.workout_blocks', 'amrap_name', 'insert')
  and has_column_privilege('authenticated', 'public.workout_blocks', 'amrap_seconds', 'update')
  and has_column_privilege('authenticated', 'public.workout_blocks', 'amrap_name', 'update'),
  'coaches can write the plan''s AMRAP columns (save_workout runs as the coach; policies still apply)');
select ok(not has_any_column_privilege('anon', 'public.workout_blocks', 'select,insert,update')
  and not has_any_column_privilege('anon', 'public.log_blocks', 'select,insert,update'),
  'anon has nothing on either block table');
select ok(not has_table_privilege('authenticated', 'public.log_blocks', 'insert')
  and not has_column_privilege('authenticated', 'public.log_blocks', 'amrap_rounds', 'update')
  and not has_column_privilege('authenticated', 'public.log_blocks', 'amrap_state', 'update'),
  'log blocks stay write-only through the save functions');
select ok(has_column_privilege('authenticated', 'public.profiles', 'workout_level', 'update')
  and not has_column_privilege('authenticated', 'public.profiles', 'workout_level', 'select')
  and not has_column_privilege('anon', 'public.profiles', 'workout_level', 'update'),
  'workout_level: signed-in users may write (own row, profiles_update_own), nobody reads it directly');
select ok(has_column_privilege('anon', 'public.app_config', 'amrap_enabled', 'select')
  and has_column_privilege('authenticated', 'public.app_config', 'amrap_enabled', 'select')
  and not has_column_privilege('authenticated', 'public.app_config', 'amrap_enabled', 'update'),
  'everyone reads the switch; nobody signed in changes it');
select ok(not has_function_privilege('authenticated', 'private.apply_log_amrap(uuid, uuid, jsonb)', 'execute')
  and not has_function_privilege('anon', 'private.apply_log_amrap(uuid, uuid, jsonb)', 'execute')
  and not has_function_privilege('service_role', 'private.apply_log_amrap(uuid, uuid, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'private.client_needs_update(uuid)', 'execute')
  and not has_function_privilege('anon', 'private.client_needs_update(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'private.amrap_client_check()', 'execute'),
  'nobody calls the private AMRAP functions');
select ok(has_function_privilege('authenticated', 'public.clients_needing_update(uuid, uuid[])', 'execute')
  and not has_function_privilege('anon', 'public.clients_needing_update(uuid, uuid[])', 'execute'),
  'clients_needing_update: signed-in only');
select is((select count(*)::int from unnest(array[
      'private.amrap_whole(jsonb, numeric, numeric)', 'private.amrap_trim(text)', 'private.amrap_name_ok(jsonb)',
      'private.amrap_reps_ok(jsonb, integer)', 'private.client_needs_update(uuid)', 'private.amrap_client_check()',
      'private.apply_log_amrap(uuid, uuid, jsonb)', 'public.clients_needing_update(uuid, uuid[])']) f,
    unnest(array['service_role', 'anon']) r
    where has_function_privilege(r, f, 'execute')), 0,
  'service_role (and anon) can call none of the AMRAP helpers, nor clients_needing_update (fix round 1)');
select tests.act_as(:'a1');
select throws_ok(format('select private.apply_log_amrap(%L, %L, %L)', :'a4_log', :'a1', '[]'), '42501', null,
  'a client cannot call apply_log_amrap');
reset role;

-- ---------- workout_level ----------
select tests.act_as(:'a2');
select lives_ok(format('update public.profiles set workout_level = 1 where id = %L', :'a2'), 'a client sets their own level');
update public.profiles set workout_level = 5 where id = :'a1';
select throws_ok(format('select workout_level from public.profiles where id = %L', :'a2'), '42501', null,
  '… and cannot read it back directly (the phone writes with return=minimal)');
select throws_ok(format('update public.profiles set workout_level = 101 where id = %L', :'a2'), '23514', null,
  'a level is 0 to 100');
select tests.act_as(:'coach_a');
update public.profiles set workout_level = 7 where id = :'a2';
select tests.act_as_anon();
select throws_ok(format('update public.profiles set workout_level = 7 where id = %L', :'a2'), '42501', null,
  'anon cannot set a level');
reset role;
select is((select string_agg(workout_level::text, ',') from public.profiles where id in (:'a1', :'a2')), '1,1',
  'only one''s own row changes: another client''s and a coach''s writes change nothing');
update public.profiles set workout_level = null where id = :'a2';

-- ---------- clients_needing_update ----------
select tests.act_as(:'coach_a');
select results_eq(format('select * from public.clients_needing_update(%L, array[%L, %L, %L, %L, %L, %L, %L]::uuid[]) x order by 1',
    :'ws_a', :'a1', :'a2', :'a3', :'a4', :'b1', :'coach_b', gen_random_uuid()),
  format('select unnest(array[%L, %L]::uuid[]) order by 1', :'a2', :'a4'),
  'the coach learns which of their clients need to update (a phone or a log of their own, and no level)');
select tests.act_as(:'coach_b');
select throws_ok(format('select * from public.clients_needing_update(%L, array[%L]::uuid[])', :'ws_a', :'a2'), '42501', null,
  'another workspace''s coach is refused');
select is((select count(*)::int from public.clients_needing_update(:'ws_b', array[:'a2', :'a4', :'b1']::uuid[])), 1,
  '… and asking about someone else''s clients in their own workspace reveals nothing (only their own b1)');
select tests.act_as(:'a2');
select throws_ok(format('select * from public.clients_needing_update(%L, array[%L]::uuid[])', :'ws_a', :'a2'), '42501', null,
  'a client is refused');
select tests.act_as_anon();
select throws_ok(format('select * from public.clients_needing_update(%L, array[%L]::uuid[])', :'ws_a', :'a2'), '42501', null,
  'anon is refused');
reset role;

-- ---------- save_workout ----------
select tests.act_as(:'coach_a');
select is(public.save_workout(:'ws_a', tests.am_wdoc(:'w', :'wb', '{"seconds": 600, "name": "  Cindy  "}')), :'w'::uuid,
  'a coach saves an AMRAP');
select is((select amrap_seconds || ' ' || amrap_name || ' ' || kind from public.workout_blocks where id = :'wb'),
  '600 Cindy superset', 'its time and trimmed name are stored on the block');
select public.save_workout(:'ws_a', tests.am_wdoc(:'w', :'wb', null, false) || '{"notes": "old tab"}');
select is((select amrap_seconds || ' ' || amrap_name from public.workout_blocks where id = :'wb'), '600 Cindy',
  'a doc from before AMRAP (no key) keeps it');
select public.save_workout(:'ws_a', tests.am_wdoc(:'w', :'wb', '{"seconds": 900, "name": null}'));
select is((select amrap_seconds || ' ' || coalesce(amrap_name, 'none') from public.workout_blocks where id = :'wb'), '900 none',
  'a new time and no name');
select public.save_workout(:'ws_a', tests.am_wdoc(:'w', :'wb', 'null'));
select is((select coalesce(amrap_seconds::text, 'none') from public.workout_blocks where id = :'wb'), 'none',
  'null turns it back into a normal block');
select public.save_workout(:'ws_a', tests.am_wdoc(:'w', :'wb', '{"seconds": 600, "name": "Cindy"}'));
select is(tests.am_err(format('select public.save_workout(%L, %L)', :'ws_a', tests.am_wdoc(:'w', :'wb', '{"seconds": 30, "name": null}'))),
  '23514 -', 'a time under a minute is refused');
select is(tests.am_err(format('select public.save_workout(%L, %L)', :'ws_a', tests.am_wdoc(:'w', :'wb', '{"seconds": 600.5, "name": null}'))),
  '23514 -', 'a time that is not whole seconds is refused');
select is(tests.am_err(format('select public.save_workout(%L, %L)', :'ws_a', tests.am_wdoc(:'w', :'wb', '{"seconds": 600, "name": "   "}'))),
  '23514 -', 'a blank name is refused');
select is(tests.am_err(format('select public.save_workout(%L, %L)', :'ws_a', tests.am_wdoc(:'w', :'wb', '{"name": "Cindy"}'))),
  '23514 -', 'an AMRAP without a time is refused');
select is(tests.am_err(format('select public.save_workout(%L, %L)', :'ws_a', tests.am_wdoc(:'w', :'wb', '"600"'))),
  '23514 -', 'an AMRAP that is not an object is refused');
select is(tests.am_err(format('select public.save_workout(%L, %L)', :'ws_a',
    tests.am_wdoc(:'w', :'wb', '{"seconds": 600, "name": null}', true, 10, 'choice'))),
  '23514 -', 'a pick-one group can''t be an AMRAP');
select is(tests.am_err(format('select public.save_workout(%L, %L)', :'ws_a', tests.am_wdoc(:'w', :'wb', '{"seconds": 600, "name": null}', true, 101))),
  '23514 -', 'reps per round over 100 are refused');
select is(tests.am_err(format('select public.save_workout(%L, %L)', :'ws_a',
    tests.am_wdoc(:'w', :'wb', '{"seconds": 600, "name": null}', true, 10, 'superset', '{"targetRepsMax": 12}'))),
  '23514 -', 'a rep range is refused');
select is(tests.am_err(format('select public.save_workout(%L, %L)', :'ws_a',
    tests.am_wdoc(:'w', :'wb', '{"seconds": 600, "name": null}', true, 10, 'superset', '{"targetRepsMin": null, "targetRepsMax": null}'))),
  '23514 -', 'an exercise without reps per round is refused');
select is(tests.am_err(format('select public.save_workout(%L, %L)', :'ws_a',
    tests.am_wdoc(:'w', :'wb', '{"seconds": 600, "name": null}', true, 10, 'superset', '{}', '{}', true))),
  '23514 -', 'a second set is refused');
select is(tests.am_err(format('select public.save_workout(%L, %L)', :'ws_a',
    tests.am_wdoc(:'w', :'wb', null, false, 10, 'superset', '{}', '{}', true))),
  '23514 -', '… also from an old tab that keeps the AMRAP (no key)');
select is(tests.am_err(format('select public.save_workout(%L, %L)', :'ws_a',
    jsonb_set(tests.am_wdoc(:'w', :'wb', '{"seconds": 600, "name": null}'), '{blocks,0,exercises,0,substitutes}',
      jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'exerciseId', :'ex3',
        'note', null, 'sets', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'setType', 'normal'))))))),
  '23514 -', 'substitutes are refused');
select is((select amrap_seconds || ' ' || amrap_name from public.workout_blocks where id = :'wb'), '600 Cindy',
  'a refused save changes nothing');
-- Nine exercises.
select is(tests.am_err(format('select public.save_workout(%L, %L)', :'ws_a',
    jsonb_set(tests.am_wdoc(:'w', :'wb', '{"seconds": 600, "name": null}'), '{blocks,0,exercises}',
      (select jsonb_agg(jsonb_set(jsonb_set(tests.am_wdoc(:'w', :'wb', null) #> '{blocks,0,exercises,0}', '{id}',
          to_jsonb(gen_random_uuid())), '{sets,0,id}', to_jsonb(gen_random_uuid())))
        from generate_series(1, 9))))),
  '23514 -', 'an AMRAP holds at most 8 exercises');

-- Cross-workspace and cross-client: the new columns are under the existing policies.
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.workout_blocks where id = :'wb'), 0, 'another workspace''s coach can''t see the block');
update public.workout_blocks set amrap_seconds = 1200 where id = :'wb';
select tests.act_as(:'a1');
update public.workout_blocks set amrap_seconds = 1200 where id = :'wb';
select tests.act_as_anon();
select throws_ok(format('select amrap_seconds from public.workout_blocks where id = %L', :'wb'), '42501', null,
  'anon can''t read a plan''s AMRAP');
reset role;
select is((select amrap_seconds from public.workout_blocks where id = :'wb'), 600,
  'neither another workspace''s coach nor a client can change it');

-- ---------- Content hash ----------
-- The previous version (20261202120100), to prove a workout without an AMRAP hashes exactly as before.
create function pg_temp.old_hash(p_workout uuid) returns text language sql stable as $$
  select md5(jsonb_build_array(w.name, w.notes, (
    select coalesce(jsonb_agg(jsonb_build_array(b.position, b.kind, b.section_id, b.section_name, (
      select coalesce(jsonb_agg(jsonb_build_array(e.position, e.exercise_id, e.note, (
        select coalesce(jsonb_agg(jsonb_build_array(s.position, s.set_type, s.target_reps_min, s.target_reps_max,
          s.target_weight_kg, s.target_duration_s, s.target_distance_m, s.to_failure, s.rest_seconds, s.note)
          || case when s.target_incline_pct is not null or s.target_level is not null
               then jsonb_build_array(s.target_incline_pct, s.target_level) else '[]'::jsonb end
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
select is(public.workout_content_hash(:'plain'), pg_temp.old_hash(:'plain'),
  'a workout without an AMRAP hashes exactly as before (no client copy looks out of date)');
update public.workout_blocks set amrap_seconds = 600 where workout_id = :'plain';
select isnt(public.workout_content_hash(:'plain'), pg_temp.old_hash(:'plain'), 'an AMRAP time changes the hash (Live Sync sends it)');
select public.workout_content_hash(:'plain') as h600 \gset
update public.workout_blocks set amrap_name = 'Cindy' where workout_id = :'plain';
select isnt(public.workout_content_hash(:'plain'), :'h600', '… and so does its name');

-- ---------- Copies ----------
select tests.create_workout(:'ws_a', 'AM copy target') as target \gset
delete from public.workout_blocks where workout_id = :'target';
select public.copy_workout_children(:'w', :'target');
select is((select amrap_seconds || ' ' || amrap_name from public.workout_blocks where workout_id = :'target'), '600 Cindy',
  'copy_workout_children (assign, program, Live Sync, any time, day copy, invite) copies the AMRAP');

-- ---------- Log saves ----------
select tests.act_as(:'a1');
select is(public.save_workout_log(tests.am_ldoc(:'l1', 1, tests.am_score(2) || '{"name": " Cindy "}')) ->> 'applied', 'true',
  'a client saves an AMRAP score with its clock');
reset role;
select is((select amrap_seconds || ' ' || amrap_name || ' ' || amrap_rounds || ' ' || jsonb_array_length(amrap_state -> 'laps')
    from public.log_blocks where log_id = :'l1'), '600 Cindy 2 2', 'time, name, rounds and laps are stored');
select tests.act_as(:'a1');
select is(public.save_workout_log(tests.am_ldoc(:'l1', 2, null, false)) ->> 'applied', 'true', 'an old app''s save (no key) is accepted');
select is(public.save_workout_log(tests.am_ldoc(:'l1', 3, 'null')) ->> 'applied', 'true', '… and a save with a null AMRAP');
reset role;
select is((select amrap_rounds || ' ' || jsonb_array_length(amrap_state -> 'laps') from public.log_blocks where log_id = :'l1'),
  '2 2', 'both keep the stored score and clock');
select tests.act_as(:'a1');
select is(public.save_workout_log(tests.am_ldoc(:'l1', 4, tests.am_score(3) || '{"state": null, "rounds": 7}')) ->> 'applied',
  'true', 'a score without a clock (logged in person) takes any rounds');
select is(public.save_workout_log(tests.am_ldoc(:'l1', 5, jsonb_set(tests.am_score(0) || '{"rounds": null}', '{state,startedAt}', 'null')))
    ->> 'applied', 'true',
  'an AMRAP not started yet (rounds null, no laps) is accepted');
select is(public.save_workout_log(tests.am_ldoc(:'l1', 6, jsonb_set(tests.am_score(3), '{state,extra}', '"x"'))) ->> 'applied',
  'true', 'a clock with a key this database doesn''t know is accepted');
reset role;
select is((select amrap_rounds || ' ' || coalesce(amrap_state ->> 'extra', 'dropped') from public.log_blocks where log_id = :'l1'),
  '3 dropped', '… and stored without it');
select tests.act_as(:'a1');
-- Refused, and nothing of the save is kept.
select throws_ok(format('select public.save_workout_log(%L)', tests.am_ldoc(:'l1', 7, tests.am_score(3) || '{"rounds": 4}')),
  '23514', null, 'rounds that don''t match the laps are refused');
select throws_ok(format('select public.save_workout_log(%L)', tests.am_ldoc(:'l1', 7, tests.am_score(3) || '{"rounds": null}')),
  '23514', null, 'a started clock without rounds is refused');
select throws_ok(format('select public.save_workout_log(%L)', tests.am_ldoc(:'l1', 7, tests.am_score(3) || '{"state": null, "rounds": 501}')),
  '23514', null, 'more than 500 rounds are refused');
select throws_ok(format('select public.save_workout_log(%L)', tests.am_ldoc(:'l1', 7, tests.am_score(3) || '{"state": null, "rounds": -1}')),
  '23514', null, 'negative rounds are refused');
select throws_ok(format('select public.save_workout_log(%L)', tests.am_ldoc(:'l1', 7, jsonb_set(tests.am_score(3), '{state}', '[1]'))),
  '23514', null, 'a clock that is not an object is refused');
select throws_ok(format('select public.save_workout_log(%L)', tests.am_ldoc(:'l1', 7, tests.am_score(3) #- '{state,bankedMs}')),
  '23514', null, 'a clock without its running time is refused');
select throws_ok(format('select public.save_workout_log(%L)', tests.am_ldoc(:'l1', 7, jsonb_set(tests.am_score(3), '{state,bankedMs}', '600001'))),
  '23514', null, 'a clock past the end is refused');
select throws_ok(format('select public.save_workout_log(%L)', tests.am_ldoc(:'l1', 7, jsonb_set(tests.am_score(3), '{state,laps,1,reps}', '[10, 0]'))),
  '23514', null, 'a round with 0 reps for an exercise is refused');
select throws_ok(format('select public.save_workout_log(%L)', tests.am_ldoc(:'l1', 7, jsonb_set(tests.am_score(3), '{state,laps,1,reps}', '[10, 101]'))),
  '23514', null, 'a round with more than 100 reps for an exercise is refused');
select throws_ok(format('select public.save_workout_log(%L)', tests.am_ldoc(:'l1', 7, jsonb_set(tests.am_score(3), '{state,laps,1,reps}', '[10, 2.5]'))),
  '23514', null, 'reps that are not whole numbers are refused');
select throws_ok(format('select public.save_workout_log(%L)', tests.am_ldoc(:'l1', 7, jsonb_set(tests.am_score(3), '{state,laps,1,reps}', '[10]'))),
  '23514', null, 'a round without one number per exercise is refused');
select throws_ok(format('select public.save_workout_log(%L)', tests.am_ldoc(:'l1', 7, jsonb_set(tests.am_score(3), '{state,roundReps}', '[10, 10, 10]'))),
  '23514', null, 'reps per round without one number per exercise are refused');
select throws_ok(format('select public.save_workout_log(%L)', tests.am_ldoc(:'l1', 7, jsonb_set(tests.am_score(3), '{state,laps,2,ms}', '60000'))),
  '23514', null, 'round times that don''t rise are refused');
select throws_ok(format('select public.save_workout_log(%L)', tests.am_ldoc(:'l1', 7, jsonb_set(tests.am_score(3), '{state,laps,2,ms}', '600001'))),
  '23514', null, 'a round time past the end is refused');
select throws_ok(format('select public.save_workout_log(%L)', tests.am_ldoc(:'l1', 7, jsonb_set(tests.am_score(3), '{state,laps,0,ms}', 'null'))),
  '23514', null, 'a round added by hand before a timed one is refused');
select throws_ok(format('select public.save_workout_log(%L)', tests.am_ldoc(:'l1', 7,
    jsonb_set(jsonb_set(tests.am_score(1) || '{"rounds": 2}', '{state,laps}', '[{"ms": null, "reps": [10, 10]}, {"ms": null, "reps": [10, 10]}]'),
      '{state,startedAt}', 'null'))),
  '23514', null, '… and a clock that never started has no rounds');
select throws_ok(format('select public.save_workout_log(%L)', tests.am_ldoc(:'l1', 7, jsonb_set(tests.am_score(0), '{state,startedAt}', '-1'))),
  '23514', null, 'a start time before 1970 is refused');
select throws_ok(format('select public.save_workout_log(%L)', tests.am_ldoc(:'l1', 7, tests.am_score(3) || '{"seconds": 7201}')),
  '23514', null, 'a time over two hours is refused');
select throws_ok(format('select public.save_workout_log(%L)', tests.am_ldoc(:'l1', 7, tests.am_score(3) || '{"name": ""}')),
  '23514', null, 'a blank name is refused');
select throws_ok(format('select public.save_workout_log(%L)', tests.am_ldoc(:'l1', 7, tests.am_score(3), true, 101)),
  '23514', null, 'plan reps per round over 100 are refused (review 28 Dec)');
select throws_ok(format('select public.save_workout_log(%L)', tests.am_ldoc(:'l1', 7, tests.am_score(3), true, 10, 'superset', true)),
  '23514', null, 'an AMRAP exercise with two sets is refused');
select throws_ok(format('select public.save_workout_log(%L)', tests.am_ldoc(:'l1', 7, tests.am_score(0), true, 10, 'choice')),
  '23514', null, 'a pick-one group can''t be an AMRAP');
select throws_ok(format('select public.save_workout_log(%L)', tests.am_ldoc(:'l1', 7, '"x"')),
  '23514', null, 'an AMRAP that is not an object is refused');
select throws_ok(format('select public.save_workout_log(%L)', tests.am_ldoc(:'l1', 7, jsonb_set(tests.am_score(1), '{state,laps}',
    (select jsonb_agg(jsonb_build_object('ms', null, 'reps', jsonb_build_array(1, 1))) from generate_series(1, 501))) || '{"rounds": 501}')),
  '23514', null, 'more than 500 laps are refused');
reset role;
select is((select l.revision || ' ' || b.amrap_rounds from public.workout_logs l join public.log_blocks b on b.log_id = l.id
    where l.id = :'l1'), '6 3', 'a refused save keeps nothing (the log and score stay as they were)');
select tests.act_as(:'a1');
select is(public.save_workout_log(tests.am_ldoc(:'l1', 6, tests.am_score(5))) ->> 'applied', 'false', 'a stale save is not applied');
reset role;
select is((select amrap_rounds from public.log_blocks where log_id = :'l1'), 3::smallint, '… and doesn''t touch the score');

-- Cross-client, cross-workspace and anon on the stored score.
select tests.act_as(:'a2');
select is((select count(*)::int from public.log_blocks where log_id = :'l1'), 0, 'another client can''t see the score');
select throws_ok(format('update public.log_blocks set amrap_rounds = 9 where log_id = %L', :'l1'), '42501', null,
  '… or write it');
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.log_blocks where log_id = :'l1'), 0, 'another workspace''s coach can''t see it');
select tests.act_as(:'a1');
select throws_ok(format('update public.log_blocks set amrap_rounds = 9 where log_id = %L', :'l1'), '42501', null,
  'the client writes it only through the save');
select tests.act_as(:'coach_a');
select is((select amrap_rounds from public.log_blocks where log_id = :'l1'), 3::smallint, 'their coach reads it');
select tests.act_as_anon();
select throws_ok(format('select amrap_rounds from public.log_blocks where log_id = %L', :'l1'), '42501', null,
  'anon can''t read it');
reset role;

-- ---------- The coach logs (take over, hand back) ----------
select tests.act_as(:'coach_a');
select is(public.take_over_workout_log(:'l1') ->> 'status', 'in_progress', 'the coach takes over');
select is(public.coach_save_workout_log(:'a1', tests.am_ldoc(:'l1', 20, tests.am_score(4))) ->> 'applied', 'true',
  'a coach''s save with a clock is accepted');
reset role;
select is((select amrap_rounds || ' ' || jsonb_array_length(amrap_state -> 'laps') from public.log_blocks where log_id = :'l1'),
  '4 4', 'it is stored');
select tests.act_as(:'a1');
select is(public.save_workout_log(tests.am_ldoc(:'l1', 21, tests.am_score(1))) ->> 'loggedByOther', 'true',
  'the client''s phone, while the coach holds it, is not applied');
select tests.act_as(:'coach_b');
select throws_ok(format('select public.coach_save_workout_log(%L, %L)', :'a1', tests.am_ldoc(:'l1', 22, tests.am_score(1))),
  '42501', null, 'another workspace''s coach is refused');
select tests.act_as(:'coach_a');
select ok((public.hand_back_workout_log(:'l1') ->> 'revision')::int > 20, 'the coach hands it back');
select is(public.coach_save_workout_log(:'a1', tests.am_ldoc(:'l1', 5000, tests.am_score(1))) ->> 'loggedByOther', 'true',
  'after the hand back the coach''s page is not applied');
reset role;
select is((select amrap_rounds || ' ' || jsonb_array_length(amrap_state -> 'laps') from public.log_blocks where log_id = :'l1'),
  '4 4', 'the coach''s score stays through the take over and the hand back');
select tests.act_as(:'a1');
select is(public.save_workout_log(tests.am_ldoc(:'l1', 6000, null, false)) ->> 'applied', 'true',
  'the client''s old app saves again (no key)');
reset role;
select is((select amrap_rounds from public.log_blocks where log_id = :'l1'), 4::smallint, '… and keeps it');

-- ---------- award_inputs and "last time" ----------
select tests.create_log(:'ws_a', :'a1') as a1_plain_log \gset
select tests.act_as(:'a1');
select is(public.save_workout_log(tests.am_ldoc(:'l1', 6001, tests.am_score(4)) || jsonb_build_object('status', 'completed',
    'finishedAt', now())) ->> 'applied', 'true', 'the client finishes');
reset role;
select is((select b -> 'amrap_seconds' || (b -> 'amrap_rounds') from jsonb_array_elements(public.award_inputs(:'l1') -> 'logs') l,
    jsonb_array_elements(l -> 'log_blocks') b where l ->> 'id' = :'l1'), '[600, 4]'::jsonb, 'award_inputs carries the AMRAP');
select is((select count(*)::int from jsonb_array_elements(public.award_inputs(:'l1') -> 'logs') l,
    jsonb_array_elements(l -> 'log_blocks') b where b ? 'amrap_seconds' and l ->> 'id' <> :'l1'), 0,
  '… and a normal block''s data is exactly as before (no AMRAP keys)');
select is((select array_agg(k order by k) from jsonb_array_elements(public.award_inputs(:'l1') -> 'logs') l,
    jsonb_array_elements(l -> 'log_blocks') b, jsonb_object_keys(b) k where l ->> 'id' = :'l1' and k like 'amrap%'),
  array['amrap_name', 'amrap_rounds', 'amrap_seconds'],
  'award_inputs sends an AMRAP''s name, rounds and time only, never its clock (fix round 1)');
select tests.act_as(:'a1');
select is((select count(*)::int from public.last_results(array[:'ex1', :'ex2']::uuid[])), 0,
  '"Last time" skips AMRAP sets (pull-ups would say 20 a set)');
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.coach_last_results(:'a1', array[:'ex1', :'ex2']::uuid[])), 0,
  '… on the coach''s page too');
reset role;

-- correct_workout_log (20270101050000): a coach can't change an AMRAP's totals; its rounds would say something else.
select s.id as am_set from public.log_sets s where s.log_id = :'l1' order by s.id limit 1 \gset
select s.id as plain_set from public.log_sets s where s.log_id = :'a1_plain_log' and s.completed_at is not null limit 1 \gset
select actual_reps as am_before from public.log_sets where id = :'am_set' \gset
select tests.act_as(:'coach_a');
select throws_ok(format('select public.correct_workout_log(%L, %L::jsonb)', :'l1',
    jsonb_build_array(jsonb_build_object('id', :'am_set', 'actualReps', 99))),
  '23514', 'An AMRAP''s reps can''t be corrected here.', 'a coach can''t correct an AMRAP''s reps');
select is(public.correct_workout_log(:'a1_plain_log', jsonb_build_array(jsonb_build_object('id', :'plain_set', 'actualReps', 7))), 1,
  '… an ordinary set is corrected as before');
select tests.act_as(:'coach_b');
select throws_ok(format('select public.correct_workout_log(%L, %L::jsonb)', :'l1',
    jsonb_build_array(jsonb_build_object('id', :'am_set', 'actualReps', 99))),
  '42501', null, 'another workspace''s coach is refused before anything is said about the log');
select tests.act_as(:'a2');
select throws_ok(format('select public.correct_workout_log(%L, %L::jsonb)', :'l1',
    jsonb_build_array(jsonb_build_object('id', :'am_set', 'actualReps', 99))), '42501', null, '… and another client');
select tests.act_as(:'a1');
select throws_ok(format('select public.correct_workout_log(%L, %L::jsonb)', :'l1',
    jsonb_build_array(jsonb_build_object('id', :'am_set', 'actualReps', 99))), '42501', null, '… and the client themselves');
select tests.act_as_anon();
select throws_ok(format('select public.correct_workout_log(%L, %L::jsonb)', :'l1', '[]'), '42501', null, '… and anon');
reset role;
select is((select actual_reps from public.log_sets where id = :'am_set'), :'am_before'::smallint, 'the AMRAP''s reps are unchanged');
select is((select corrected_at from public.workout_logs where id = :'l1'), null, '… and the log isn''t marked corrected');

-- progression_history (automatic progression) skips AMRAP sets too: l1 (completed, an AMRAP of ex1 and ex2) is a1's
-- only finished history of them. With its AMRAP taken off, the same log counts: the filter is what hides it.
select gen_random_uuid() as am_prog \gset
select gen_random_uuid() as am_asg \gset
insert into public.programs (id, workspace_id, name, weeks, live_sync) values (:'am_prog', :'ws_a', 'AM Prog', 4, false);
insert into public.program_assignments (id, workspace_id, client_id, program_id, program_name, weeks, start_date)
  values (:'am_asg', :'ws_a', :'a1', :'am_prog', 'AM Prog', 4, current_date);
select tests.create_workout(:'ws_a', 'AM Prog day', :'a1', current_date, :'ex1') as am_pw \gset
update public.workouts set assignment_id = :'am_asg' where id = :'am_pw';
select tests.act_as(:'a1');
select is((select count(*)::int from public.progression_history(:'am_pw', array[:'ex1', :'ex2']::uuid[])), 0,
  'progression_history skips AMRAP sets (fix round 1)');
reset role;
update public.log_blocks set amrap_seconds = null, amrap_name = null, amrap_rounds = null, amrap_state = null
  where log_id = :'l1';
select tests.act_as(:'a1');
select ok((select count(*)::int from public.progression_history(:'am_pw', array[:'ex1', :'ex2']::uuid[])) > 0,
  '… while the same sets outside an AMRAP count');
reset role;

-- The largest valid clock (fix round 1): a 2-hour AMRAP of 8 exercises, 500 rounds of 100 reps each, every time set.
-- It must fit the 40 KB check with Postgres's own text form (spaces after ":" and ","), not only JSON.stringify's.
select array_agg(tests.create_exercise(null, 'AM Big ' || i, 'reps') order by i)::text as big_ex
  from generate_series(1, 8) i \gset
\set l3 '5a000000-0000-4000-8000-000000000103'
select jsonb_build_object('seconds', 7200, 'name', 'Big', 'rounds', 500, 'state', jsonb_build_object(
    'startedAt', 1798000000000::bigint, 'runAt', null, 'bankedMs', 7200000,
    'laps', (select jsonb_agg(jsonb_build_object('ms', i * 14399, 'reps', to_jsonb(array_fill(100, array[8]))) order by i)
      from generate_series(1, 500) i),
    'roundReps', to_jsonb(array_fill(100, array[8])), 'endedAt', 1798007200000::bigint,
    'savedAt', 1798007210000::bigint)) as big_score \gset
select jsonb_set(tests.am_ldoc(:'l3', 1, :'big_score'::jsonb), '{blocks,0,exercises}',
    (select jsonb_agg(jsonb_set(jsonb_set(jsonb_set(tests.am_ldoc(:'l3', 1, null) #> '{blocks,0,exercises,0}',
        '{id}', to_jsonb(md5(:'l3' || 'e' || u.i)::uuid)), '{exerciseId}', to_jsonb(u.x)),
        '{sets,0,id}', to_jsonb(md5(:'l3' || 's' || u.i)::uuid)) order by u.i)
      from unnest(:'big_ex'::uuid[]) with ordinality u(x, i))) as big_doc \gset
select tests.act_as(:'a3');
select is(public.save_workout_log(:'big_doc'::jsonb) ->> 'applied', 'true',
  'the largest valid AMRAP clock (8 exercises, 500 rounds) is accepted');
reset role;
select is((select amrap_rounds || ' ' || jsonb_array_length(amrap_state -> 'laps') || ' '
      || (octet_length(amrap_state::text) < 40960)
    from public.log_blocks where log_id = :'l3'), '500 500 true',
  '… and stored whole, under the 40 KB limit');

select * from finish();
rollback;
