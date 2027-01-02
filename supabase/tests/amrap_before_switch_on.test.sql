begin;
select plan(43);

-- AMRAP, before the switch goes on (20270101050000): the shape of an AMRAP block is checked on the plan tables
-- themselves, so a coach's direct write can't skip it; Live Sync may refresh an AMRAP a client on an old phone already
-- has. correct_workout_log's part is in amrap_db.test.sql. Fictional people only.

-- Runs a statement, then what waits for commit (the shape check, Live Sync) as a commit would: the SQLSTATE and the
-- hint or message of an error ('ok' when there is none). Everything it did is undone on an error.
create function tests.sw_try(p_sql text) returns text language plpgsql as $$
declare
  v_state text;
  v_hint text;
  v_msg text;
begin
  execute p_sql;
  -- As at commit: Live Sync first, while the shape checks of what it writes still wait; then those.
  set constraints public.program_live_sync_queue_run immediate;
  set constraints all immediate;
  set constraints all deferred;
  return 'ok';
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint, v_msg = message_text;
  return v_state || ' ' || coalesce(nullif(v_hint, ''), v_msg);
end;
$$;

-- A coach's workout doc: p_kinds has one block per entry, true = an AMRAP; two exercises with one set of 10 each.
create function tests.sw_doc(p_id uuid, p_name text, p_amraps boolean[]) returns jsonb language sql as $$
  select jsonb_build_object('id', p_id, 'name', p_name, 'notes', null, 'blocks', (select jsonb_agg(
    jsonb_build_object('id', md5(p_id::text || i)::uuid, 'kind', 'superset',
      'amrap', case when p_amraps[i] then '{"seconds": 600, "name": "Cindy"}'::jsonb end,
      'exercises', (select jsonb_agg(jsonb_build_object('id', md5(p_id::text || i || '-' || n)::uuid,
          'exerciseId', (select e.id from public.exercises e where e.name = 'SW ' || n), 'exerciseName', 'x',
          'trackingType', 'reps', 'note', null, 'eachSide', false,
          'sets', jsonb_build_array(jsonb_build_object('id', md5(p_id::text || i || '-' || n || 's')::uuid,
            'setType', 'normal', 'targetRepsMin', 10, 'targetRepsMax', 10, 'targetWeightKg', null, 'targetDurationS', null,
            'targetDistanceM', null, 'toFailure', false, 'restSeconds', 0, 'note', null))) order by n)
        from generate_series(1, 2) n)) order by i) from generate_subscripts(p_amraps, 1) i));
$$;
grant execute on all functions in schema tests to authenticated, anon;

select (now() at time zone 'UTC')::date as today \gset
select tests.create_user('sw-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('sw-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('sw-old@t.local', 'Old Phone') as old \gset
select tests.create_user('sw-other@t.local', 'Other Client') as other \gset
select tests.create_workspace('SW Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('SW Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'old');
select tests.add_client(:'ws_a', :'other');
update public.profiles set time_zone = 'Etc/UTC', workout_level = 1 where id in (:'old', :'other');
insert into public.push_devices (token, user_id, app_version) values (repeat('5a', 32), :'old', '1.0.0');
select count(tests.create_exercise(null, 'SW ' || n, 'reps')) from generate_series(1, 9) n;
select id as ex3 from public.exercises where name = 'SW 3' \gset

-- ---------- Structure ----------
select is((select count(*)::int from pg_trigger t where t.tgname like 'workout\_%\_amrap\_shape' and t.tgdeferrable and t.tginitdeferred),
  4, 'the four plan tables check an AMRAP''s shape at commit');
select is((select count(*)::int from unnest(array['private.amrap_block_problem(uuid)', 'private.amrap_shape_check()',
      'private.amrap_client_check()', 'public.live_sync_program(uuid)']) f, unnest(array['authenticated', 'anon']) r
    where has_function_privilege(r, f, 'execute')), 0, 'nobody can call the functions behind it');
select is((select count(*)::int from pg_proc p where p.oid in ('private.amrap_block_problem(uuid)'::regprocedure,
      'private.amrap_shape_check()'::regprocedure) and p.prosecdef and p.proconfig @> array['search_path=""']), 2,
  'both new ones are definer with an empty search_path');

-- ---------- (a) A coach's direct write ----------
select gen_random_uuid() as w \gset
select gen_random_uuid() as wp \gset
select tests.act_as(:'coach_a');
select is(tests.sw_try(format('select public.save_workout(%L, %L)', :'ws_a', tests.sw_doc(:'w', 'SW AMRAP', '{true}'))), 'ok',
  'save_workout: an AMRAP is saved');
select is(tests.sw_try(format('select public.save_workout(%L, %L)', :'ws_a', tests.sw_doc(:'wp', 'SW Plain', '{false}'))), 'ok',
  '… and an ordinary workout');
select id as b from public.workout_blocks where workout_id = :'w' \gset
select id as e1 from public.workout_exercises where block_id = :'b' order by position limit 1 \gset
select id as s1 from public.workout_sets where workout_exercise_id = :'e1' \gset
select id as bp from public.workout_blocks where workout_id = :'wp' \gset
select id as ep1 from public.workout_exercises where block_id = :'bp' order by position limit 1 \gset
select id as sp1 from public.workout_sets where workout_exercise_id = :'ep1' \gset

select is(tests.sw_try(format('update public.workout_blocks set amrap_seconds = 1200, amrap_name = ''Mary'' where id = %L', :'b')),
  'ok', 'direct: a good AMRAP''s time and name can change');
select is(tests.sw_try(format('update public.workout_blocks set amrap_name = ''   '' where id = %L', :'b')),
  '23514 An AMRAP name is 1 to 100 characters.', 'direct: a name of only spaces is refused');
select is(tests.sw_try(format('insert into public.workout_sets (workout_exercise_id, position, target_reps_min, target_reps_max)
    values (%L, 1, 10, 10)', :'e1')), '23514 Each AMRAP exercise has one set.', 'direct: a second set is refused');
select is(tests.sw_try(format('delete from public.workout_sets where id = %L', :'s1')),
  '23514 Each AMRAP exercise has one set.', 'direct: deleting its set is refused');
select is(tests.sw_try(format('update public.workout_sets set target_reps_min = 101, target_reps_max = 101 where id = %L', :'s1')),
  '23514 Set the reps per round (1 to 100).', 'direct: over 100 reps a round is refused');
select is(tests.sw_try(format('update public.workout_sets set target_reps_min = 0, target_reps_max = 0 where id = %L', :'s1'))
    like '23514 %', true, 'direct: 0 reps a round is refused');
select is(tests.sw_try(format('update public.workout_sets set target_reps_max = 12 where id = %L', :'s1')),
  '23514 Set the reps per round (1 to 100).', 'direct: a range of reps is refused');
select is(tests.sw_try(format('update public.workout_sets set target_reps_min = null, target_reps_max = null where id = %L', :'s1')),
  '23514 Set the reps per round (1 to 100).', 'direct: no reps is refused');
select is(tests.sw_try(format('update public.workout_sets set target_reps_min = 12, target_reps_max = 12 where id = %L', :'s1')),
  'ok', 'direct: other reps a round are fine');
select is(tests.sw_try(format('insert into public.workout_exercises (block_id, position, exercise_id)
    select %L, n + 1, e.id from generate_series(3, 9) n join public.exercises e on e.name = ''SW '' || n', :'b')),
  '23514 An AMRAP holds 1 to 8 exercises.', 'direct: nine exercises are refused');
select is(tests.sw_try(format('insert into public.workout_exercises (block_id, position, exercise_id) values (%L, 5, %L)', :'b', :'ex3')),
  '23514 Each AMRAP exercise has one set.', 'direct: an exercise without a set is refused');
select is(tests.sw_try(format('delete from public.workout_exercises where block_id = %L', :'b')),
  '23514 An AMRAP holds 1 to 8 exercises.', 'direct: an AMRAP left without exercises is refused');
select is(tests.sw_try(format('insert into public.workout_substitutes (id, workout_exercise_id, position, exercise_id, sets)
    select gen_random_uuid(), %L, 0, %L, jsonb_build_array(jsonb_build_object(''id'', gen_random_uuid(), ''setType'', ''normal'',
      ''targetRepsMin'', 10, ''targetRepsMax'', 10, ''targetWeightKg'', null, ''targetDurationS'', null, ''targetDistanceM'', null,
      ''toFailure'', false, ''restSeconds'', 0, ''note'', null))', :'e1', :'ex3')),
  '23514 An AMRAP''s exercises can''t have substitutes.', 'direct: a substitute is refused');
select is(tests.sw_try(format('insert into public.workout_blocks (id, workout_id, position, kind, amrap_seconds)
    values (gen_random_uuid(), %L, 5, ''straight'', 600)', :'w')),
  '23514 An AMRAP holds 1 to 8 exercises.', 'direct: an empty AMRAP block is refused');

-- An ordinary block: free until it is turned into an AMRAP.
select is(tests.sw_try(format('insert into public.workout_sets (workout_exercise_id, position, target_reps_min, target_reps_max)
    values (%L, 1, 8, 12)', :'ep1')), 'ok', 'an ordinary block takes a second set with a range');
select is(tests.sw_try(format('update public.workout_blocks set amrap_seconds = 600 where id = %L', :'bp')),
  '23514 Each AMRAP exercise has one set.', 'direct: turning a block of the wrong shape into an AMRAP is refused');
select is((select amrap_seconds from public.workout_blocks where id = :'bp'), null, '… and it stays an ordinary block');
select is(tests.sw_try(format('delete from public.workout_sets where workout_exercise_id = %L and position = 1', :'ep1')), 'ok',
  'an ordinary block''s set is deleted');
select is(tests.sw_try(format('update public.workout_blocks set amrap_seconds = 600 where id = %L', :'bp')), 'ok',
  'direct: a block of the right shape can become an AMRAP');

-- Cross-workspace, cross-client and anon: nobody else reaches the block at all.
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.workout_blocks where id = :'b'), 0, 'another workspace''s coach can''t see the block');
update public.workout_blocks set amrap_seconds = 3000 where id = :'b';
select isnt(tests.sw_try(format('insert into public.workout_exercises (block_id, position, exercise_id) values (%L, 6, %L)', :'b', :'ex3')),
  'ok', '… or add an exercise to it');
select tests.act_as(:'other');
update public.workout_blocks set amrap_seconds = 3000 where id = :'b';
select is((select count(*)::int from public.workout_blocks where id = :'b'), 0, 'a client can''t see the library AMRAP');
select tests.act_as_anon();
select throws_ok(format('update public.workout_blocks set amrap_seconds = 3000 where id = %L', :'b'), '42501', null, 'anon can''t write it');
reset role;
select is((select amrap_seconds from public.workout_blocks where id = :'b'), 1200, 'none of them changed it');

select tests.act_as(:'coach_a');
select is(tests.sw_try(format('delete from public.workouts where id = %L', :'w')), 'ok', 'a workout with an AMRAP can still be deleted whole');

-- ---------- (b) Live Sync with a client who went back to an old phone ----------
select gen_random_uuid() as ls \gset
select gen_random_uuid() as ls2 \gset
select public.save_workout(:'ws_a', tests.sw_doc(:'ls', 'SW Sync', '{true,false}'));
select public.save_workout(:'ws_a', tests.sw_doc(:'ls2', 'SW Sync Two', '{true}'));
insert into public.programs (workspace_id, name, weeks, live_sync) values (:'ws_a', 'SW Program', 1, true) returning id as prog \gset
insert into public.program_workouts (program_id, week, day, position, workout_id) values (:'prog', 1, 1, 0, :'ls');
select is(tests.sw_try(format('select public.assign_program(%L, %L, %L, %L)', gen_random_uuid(), :'prog', :'old', :'today'::date + 1)),
  'ok', 'a client with an up-to-date app gets the program''s AMRAP');
reset role;
select id as copy from public.workouts where client_id = :'old' and source_workout_id = :'ls' \gset
update public.profiles set workout_level = null where id = :'old';

select tests.act_as(:'coach_a');
select is(tests.sw_try(format('select public.save_workout(%L, %L)', :'ws_a', tests.sw_doc(:'ls', 'SW Renamed', '{true,false}'))),
  'ok', 'the coach can still edit that workout when the client''s phone is old');
select is((select w.name || ' ' || count(b.amrap_seconds) || ' of ' || count(*) from public.workouts w
    join public.workout_blocks b on b.workout_id = w.id where w.id = :'copy' group by w.name), 'SW Renamed 1 of 2',
  '… and the client''s copy gets the edit and keeps its AMRAP');
select is(tests.sw_try(format('select public.schedule_workout(%L, %L, %L, %L)', gen_random_uuid(), :'ls2', :'old', :'today'::date + 3)),
  '55000 client_needs_update', 'right after it, a new AMRAP is still refused for that client');
select is(tests.sw_try(format('select public.save_workout(%L, %L)', :'ws_a', tests.sw_doc(:'ls', 'SW Renamed', '{true,true}'))),
  '55000 client_needs_update', '… also a second AMRAP in the same workout');
select is(tests.sw_try(format('insert into public.program_workouts (program_id, week, day, position, workout_id) values (%L, 1, 4, 0, %L)',
    :'prog', :'ls2')), '55000 client_needs_update', '… and an AMRAP on another day of the program');
select is(tests.sw_try(format('select public.save_workout(%L, %L)', :'ws_a', tests.sw_doc(:'ls', 'SW Renamed', '{false,false}'))),
  'ok', 'the coach can take the AMRAP out');
select is((select count(b.amrap_seconds)::int from public.workout_blocks b where b.workout_id = :'copy'), 0, '… of the client''s copy too');
select is(tests.sw_try(format('select public.save_workout(%L, %L)', :'ws_a', tests.sw_doc(:'ls', 'SW Renamed', '{true,false}'))),
  '55000 client_needs_update', '… and then it is a new one again, so refused');
select tests.act_as(:'other');
select is((select count(*)::int from public.workout_blocks where workout_id = :'copy'), 0, 'another client can''t see the copy');
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.workout_blocks where workout_id = :'copy'), 0, '… nor another workspace''s coach');
select tests.act_as(:'old');
select is((select count(*)::int from public.workout_blocks where workout_id = :'copy'), 2, 'the client sees their own copy');
update public.workout_blocks set amrap_seconds = 600 where workout_id = :'copy';
reset role;
select is((select count(b.amrap_seconds)::int from public.workout_blocks b where b.workout_id = :'copy'), 0, '… and can''t make it an AMRAP directly');

select * from finish();
rollback;
