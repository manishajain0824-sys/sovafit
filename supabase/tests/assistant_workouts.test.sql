begin;
select plan(39);

-- 20261231250000_assistant_workouts.sql: what the Confirm press of Sova's workout card writes, as the coach. All or
-- nothing; never for another workspace's client or exercise, a client who turned Sova off, or a day that has passed.

select ok((select p.proconfig = array['search_path=""'] and not p.prosecdef from pg_proc p
  where p.oid = 'public.assistant_create_workout(uuid,jsonb,date,jsonb)'::regprocedure), 'runs as the caller, with a fixed search path');
select ok(has_function_privilege('authenticated', 'public.assistant_create_workout(uuid,jsonb,date,jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.assistant_create_workout(uuid,jsonb,date,jsonb)', 'execute')
  and not has_function_privilege('service_role', 'public.assistant_create_workout(uuid,jsonb,date,jsonb)', 'execute'), 'signed-in users only');

select tests.create_user('aw-coach@t.local', 'Ann Coach') as coach_a \gset
select tests.create_user('aw-coach-b@t.local', 'Bob Coach') as coach_b \gset
select tests.create_user('aw-plain@t.local', 'Cat Coach') as coach_c \gset
select tests.create_user('aw-jo@t.local', 'Jo One') as c_1 \gset
select tests.create_user('aw-kit@t.local', 'Kit Two') as c_2 \gset
select tests.create_user('aw-off@t.local', 'Fay Off') as c_off \gset
select tests.create_user('aw-bea@t.local', 'Bea Other') as c_b \gset
select tests.create_workspace('AW A', :'coach_a') as ws_a \gset
select tests.create_workspace('AW B', :'coach_b') as ws_b \gset
select tests.create_workspace('AW C', :'coach_c') as ws_c \gset
select tests.add_client(:'ws_a', u::uuid) from unnest(array[:'c_1', :'c_2', :'c_off']) as u;
select tests.add_client(:'ws_b', :'c_b');
-- Coach A is also coach B's client, so row-level security alone lets A read B's own exercises.
select tests.add_client(:'ws_b', :'coach_a');
insert into public.assistant_access (workspace_id, coach_id) values (:'ws_a', :'coach_a'), (:'ws_b', :'coach_b');
select tests.create_exercise(null, 'AW built-in') as ex_builtin \gset
select tests.create_exercise(:'ws_a', 'AW own') as ex_own \gset
select tests.create_exercise(:'ws_b', 'AW theirs') as ex_theirs \gset

-- One workout document with the given exercises, one straight block each.
create function pg_temp.doc(p_id uuid, p_name text, variadic p_ex uuid[]) returns jsonb language sql volatile as $$
  select jsonb_build_object('id', p_id, 'name', p_name, 'notes', 'Keep it easy', 'sections', '[]'::jsonb, 'blocks',
    (select jsonb_agg(jsonb_build_object('id', gen_random_uuid(), 'sectionId', null, 'kind', 'straight', 'exercises', jsonb_build_array(
      jsonb_build_object('id', gen_random_uuid(), 'exerciseId', x, 'exerciseName', 'x', 'trackingType', 'weight_reps', 'note', null,
        'eachSide', false, 'weightPerSide', false, 'tempo', null, 'substitutes', '[]'::jsonb, 'sets', jsonb_build_array(
          jsonb_build_object('id', gen_random_uuid(), 'setType', 'normal', 'targetRepsMin', 8, 'targetRepsMax', 8, 'targetWeightKg', 40,
            'targetDurationS', null, 'targetDistanceM', null, 'toFailure', false, 'restSeconds', 90, 'note', null)))))) from unnest(p_ex) as x));
$$;
create function pg_temp.to_one(p_client uuid, p_new uuid) returns jsonb language sql immutable as $$
  select jsonb_build_array(jsonb_build_object('client_id', p_client, 'new_id', p_new));
$$;
create function pg_temp.call(p_ws uuid, p_doc jsonb, p_date date, p_targets jsonb) returns text language sql immutable as $$
  select format('select public.assistant_create_workout(%L, %L::jsonb, %L, %L::jsonb)', p_ws, p_doc, p_date, p_targets);
$$;
select gen_random_uuid() as w1 \gset
select gen_random_uuid() as n1 \gset
select gen_random_uuid() as n2 \gset
select gen_random_uuid() as n3 \gset
select gen_random_uuid() as n4 \gset
select pg_temp.doc(:'w1', 'Lower body', :'ex_builtin', :'ex_own') as d1 \gset

-- Saves to the library and gives it to the client on the day.
select tests.act_as(:'coach_a');
select is(public.assistant_create_workout(:'ws_a', :'d1', current_date + 2, pg_temp.to_one(:'c_1', :'n1')),
  '{"status": "assigned", "off": []}'::jsonb, 'the coach confirms: assigned');
select results_eq(format('select name, client_id from public.workouts where id = %L', :'w1'), $$values ('Lower body'::text, null::uuid)$$, 'it is in the library');
select results_eq(format('select client_id, scheduled_on, source_workout_id from public.workouts where id = %L', :'n1'),
  format('values (%L::uuid, current_date + 2, %L::uuid)', :'c_1', :'w1'), 'the client has it on that day');
select is((select count(*)::int from public.workout_exercises e join public.workout_blocks b on b.id = e.block_id where b.workout_id = :'n1'), 2, 'with both exercises');
select is((select count(*)::int from public.exercise_prefs where workspace_id = :'ws_a'), 0, 'the draft''s choices are not remembered as the coach''s own');

-- A second press or a retry changes nothing.
select is(public.assistant_create_workout(:'ws_a', :'d1', current_date + 2, pg_temp.to_one(:'c_1', :'n1')) ->> 'status', 'assigned', 'pressing again is fine');
select is((select count(*)::int from public.workouts where workspace_id = :'ws_a'), 2, 'and adds nothing');

-- One more day, one more client, any day: the saved workout is given as it is, never written over.
select is(public.assistant_create_workout(:'ws_a', jsonb_set(:'d1', '{name}', '"Changed"'), null, pg_temp.to_one(:'c_2', :'n2')) ->> 'status', 'assigned', 'another client, any day');
select results_eq(format('select any_time, scheduled_on, name from public.workouts where id = %L', :'n2'), $$values (true, null::date, 'Lower body'::text)$$, 'any day has no date, and the saved workout was not written over');
select is(public.assistant_create_workout(:'ws_a', :'d1', current_date + 4, pg_temp.to_one(:'c_1', :'n3')) ->> 'status', 'assigned', 'another day for the first client');
select is((select count(*)::int from public.workouts where workspace_id = :'ws_a' and client_id is null), 1, 'still one workout in the library');

-- The client sees their own copy, another client does not.
select tests.act_as(:'c_1');
select is((select count(*)::int from public.workouts where id in (:'n1', :'n3')), 2, 'the client sees their workouts');
select tests.act_as(:'c_2');
select is((select count(*)::int from public.workouts where id in (:'n1', :'n3')), 0, 'another client does not');

-- A client who turned Sova off: nothing is written for anyone.
select tests.act_as(:'c_off');
select public.set_my_assistant_choice(:'ws_a', false);
select gen_random_uuid() as w2 \gset
select pg_temp.doc(:'w2', 'Blocked', :'ex_builtin') as d2 \gset
select tests.act_as(:'coach_a');
select is(public.assistant_create_workout(:'ws_a', :'d2', current_date, jsonb_build_array(
    jsonb_build_object('client_id', :'c_1', 'new_id', :'n4'), jsonb_build_object('client_id', :'c_off', 'new_id', gen_random_uuid()))),
  jsonb_build_object('status', 'off', 'off', jsonb_build_array(:'c_off')), 'a switched-off client stops the whole press, by name');
select is((select count(*)::int from public.workouts where id in (:'w2', :'n4')), 0, 'nothing is saved and nobody gets it');

-- Another workspace's client, exercise or workspace.
select throws_ok(pg_temp.call(:'ws_a', :'d2', current_date, pg_temp.to_one(:'c_b', :'n4')), '42501', null, 'another workspace''s client is refused');
select is((select count(*)::int from public.workouts where id = :'w2'), 0, 'and the library save is undone with it');
select throws_ok(pg_temp.call(:'ws_a', :'d2', current_date, pg_temp.to_one(:'coach_b', :'n4')), '42501', null, 'someone who is not a client is refused');
select ok(exists (select 1 from public.exercises where id = :'ex_theirs'), '(this coach can read the other workspace''s exercise as its client)');
select throws_ok(pg_temp.call(:'ws_a', pg_temp.doc(:'w2', 'Theirs', :'ex_builtin', :'ex_theirs'), current_date, pg_temp.to_one(:'c_1', :'n4')), '23503', null,
  'another workspace''s exercise is refused');
select throws_ok(pg_temp.call(:'ws_a', jsonb_set(:'d2', '{blocks,0,exercises,0,substitutes}', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'exerciseId', :'ex_theirs', 'note', null))),
  current_date, pg_temp.to_one(:'c_1', :'n4')), '23503', null, 'as a substitute too');
select throws_ok(pg_temp.call(:'ws_a', pg_temp.doc(:'w2', 'Made up', gen_random_uuid()), current_date, pg_temp.to_one(:'c_1', :'n4')), '23503', null,
  'a made-up exercise is refused');
select throws_ok(pg_temp.call(:'ws_b', :'d2', current_date, pg_temp.to_one(:'c_b', :'n4')), '42501', 'no_access', 'another workspace is refused');
select throws_ok(pg_temp.call(:'ws_b', pg_temp.doc(:'w2', 'Built-ins only', :'ex_builtin'), current_date, pg_temp.to_one(:'c_1', :'n4')), '42501', 'no_access',
  'the workspace check alone refuses a draft of built-in exercises');

-- Bad calls.
select throws_ok(pg_temp.call(:'ws_a', :'d2', current_date - 2, pg_temp.to_one(:'c_1', :'n4')), '22023', null, 'a day that has passed is refused');
select throws_ok(pg_temp.call(:'ws_a', :'d2', current_date, '[]'), '22023', null, 'nobody chosen is refused');
select throws_ok(pg_temp.call(:'ws_a', :'d2', current_date, jsonb_build_array(
    jsonb_build_object('client_id', :'c_1', 'new_id', :'n4'), jsonb_build_object('client_id', :'c_1', 'new_id', gen_random_uuid()))), '22023', null, 'the same client twice is refused');
select throws_ok(pg_temp.call(:'ws_a', :'d2', current_date, jsonb_build_array(jsonb_build_object('client_id', :'c_1'))), '22023', null, 'a client without an id for the copy is refused');
select throws_ok(pg_temp.call(:'ws_a', :'d2', current_date, null), '22004', null, 'no list at all is refused');
select throws_ok(pg_temp.call(:'ws_a', :'d2', current_date + 1, pg_temp.to_one(:'c_2', :'n1')), '23505', null, 'an id already used for another copy is refused');
select is((select count(*)::int from public.workouts where id = :'w2'), 0, 'none of these saved anything');

-- Who may press Confirm.
select tests.act_as(:'coach_b');
select throws_ok(pg_temp.call(:'ws_a', :'d2', current_date, pg_temp.to_one(:'c_1', :'n4')), '42501', 'no_access', 'another coach is refused');
select throws_ok(pg_temp.call(:'ws_b', :'d1', current_date, pg_temp.to_one(:'c_b', :'n4')), null, null, 'and cannot take over a workout id of the first coach');
select tests.act_as(:'coach_c');
select throws_ok(pg_temp.call(:'ws_c', :'d2', current_date, pg_temp.to_one(:'c_1', :'n4')), '42501', 'no_access', 'a coach without Sova is refused');
select tests.act_as(:'c_1');
select throws_ok(pg_temp.call(:'ws_a', :'d2', current_date, pg_temp.to_one(:'c_1', :'n4')), '42501', 'no_access', 'a client is refused');
select tests.act_as_anon();
select throws_ok(pg_temp.call(:'ws_a', :'d2', current_date, pg_temp.to_one(:'c_1', :'n4')), '42501', null, 'signed out is refused');

reset role;
delete from public.coach_secure_sessions where user_id = :'coach_a';
select set_config('request.jwt.claims', json_build_object('sub', :'coach_a', 'role', 'authenticated', 'aal', 'aal1', 'session_id', gen_random_uuid())::text, true);
set local role authenticated;
select throws_ok(pg_temp.call(:'ws_a', :'d2', current_date, pg_temp.to_one(:'c_1', :'n4')), '42501', 'no_access', 'a password-only coach session is refused');

select * from finish();
rollback;
