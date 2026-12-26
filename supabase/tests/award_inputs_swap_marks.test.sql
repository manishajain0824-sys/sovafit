-- award_inputs says which ticked sets were done on another exercise before a free swap (20261224150000): `swapped_from`
-- cut down to its marks. The snapshot comes from the client's app, so a mark is sent only when it matches the row: that
-- set, its tick time, another exercise. Nothing else in it is passed on.
begin;
select plan(22);

select tests.create_user('sm-coach@t.local', 'Coach') as coach \gset
select tests.create_user('sm-coach2@t.local', 'Coach 2') as coach2 \gset
select tests.create_user('sm-1@t.local', 'Client 1') as c1 \gset
select tests.create_user('sm-2@t.local', 'Client 2') as c2 \gset
select tests.create_user('sm-3@t.local', 'Client 3') as c3 \gset
select tests.create_workspace('SM Workspace', :'coach') as ws \gset
select tests.create_workspace('SM Workspace 2', :'coach2') as ws2 \gset
select tests.add_client(:'ws', :'c1');
select tests.add_client(:'ws', :'c2');
select tests.add_client(:'ws2', :'c3');
select tests.create_exercise(null, 'SM Squat') as ex_a \gset
select tests.create_log(:'ws', :'c1') as l1 \gset
select tests.create_log(:'ws', :'c2') as l2 \gset
select tests.create_log(:'ws2', :'c3') as l3 \gset

create function tests.sm_row(p_log uuid) returns uuid language sql as $$
  select e.id from public.log_exercises e join public.log_blocks b on b.id = e.block_id where b.log_id = p_log $$;
create function tests.sm_set(p_log uuid, p_position int) returns uuid language sql as $$
  select s.id from public.log_sets s where s.log_exercise_id = tests.sm_row(p_log) and s.position = p_position $$;
-- A mark as the app writes it ("Z", milliseconds).
create function tests.sm_mark(p_set uuid, p_exercise text, p_at timestamptz) returns jsonb language sql as $$
  select jsonb_build_object('setId', p_set, 'exerciseId', p_exercise,
    'completedAt', to_char(p_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) $$;
-- What award_inputs sends for the first log's row once these marks are saved on it.
create function tests.sm_sent(p_log uuid, p_from uuid, p_done jsonb) returns jsonb language plpgsql as $$
begin
  update public.log_exercises set swapped_from = jsonb_build_object('exerciseId', p_from, 'exerciseName', 'SM Squat',
      'trackingType', 'weight_reps', 'swappedFromExerciseId', null, 'substituteId', null, 'cleared', '["weight"]'::jsonb,
      'substituteOptions', '[{"exerciseName":"secret"}]'::jsonb, 'sets', '[{"actualWeightKg":999}]'::jsonb)
      || case when p_done is null then '{}'::jsonb else jsonb_build_object('done', p_done) end
    where id = tests.sm_row(p_log);
  return public.award_inputs(p_log) #> '{logs,0,log_blocks,0,log_exercises,0,swapped_from}';
end; $$;

update public.log_sets set completed_at = '2026-12-24T10:05:00.120Z' where id in (tests.sm_set(:'l1', 0), tests.sm_set(:'l2', 0), tests.sm_set(:'l3', 0));
\set at '''2026-12-24T10:05:00.120Z'''
select tests.sm_set(:'l1', 0) as s0 \gset
select tests.sm_set(:'l1', 1) as s1 \gset
select tests.sm_set(:'l2', 0) as other_client_set \gset
select tests.sm_set(:'l3', 0) as other_ws_set \gset
select e.exercise_id as ex_b from public.log_exercises e where e.id = tests.sm_row(:'l1') \gset

select is(public.award_inputs(:'l1') #> '{logs,0,log_blocks,0,log_exercises,0,swapped_from}', 'null'::jsonb, 'no swap: null');
select is(tests.sm_sent(:'l1', :'ex_a', null), 'null'::jsonb, 'a swap by an older build (no marks): null');
select is(tests.sm_sent(:'l1', :'ex_a', '[]'), 'null'::jsonb, 'a swap before any tick: null');

-- A mark that holds.
select tests.sm_sent(:'l1', :'ex_a', jsonb_build_array(tests.sm_mark(:'s0', :'ex_a', :at) || '{"convertedKg": 999}')) as sent \gset
select is(jsonb_array_length(:'sent'::jsonb -> 'done'), 1, 'a set done before the swap is sent');
select is(:'sent'::jsonb #>> '{done,0,setId}', :'s0', 'with its id');
select is((:'sent'::jsonb #>> '{done,0,completedAt}')::timestamptz, :at::timestamptz, 'and its tick time');
select is(:'sent'::jsonb - 'done', jsonb_build_object('exerciseId', :'ex_a', 'exerciseName', 'SM Squat', 'trackingType', 'weight_reps',
  'swappedFromExerciseId', null, 'sets', '[]'::jsonb), 'the snapshot’s sets, options and other numbers are not passed on');
select ok(not (:'sent'::jsonb #> '{done,0}') ? 'convertedKg', 'nor any number in a mark');

-- Marks that don't match the row.
select is(tests.sm_sent(:'l1', :'ex_a', jsonb_build_array(tests.sm_mark(:'s0', :'ex_a', :at::timestamptz + interval '1 ms'))), 'null'::jsonb,
  'another tick time (ticked again since): not sent');
select is(tests.sm_sent(:'l1', :'ex_a', jsonb_build_array(tests.sm_mark(:'s0', :'ex_b', :at))), 'null'::jsonb,
  'the exercise the row is now: not sent');
select is(tests.sm_sent(:'l1', :'ex_a', jsonb_build_array(tests.sm_mark(:'s1', :'ex_a', :at))), 'null'::jsonb,
  'a set that isn’t ticked: not sent');
select is(tests.sm_sent(:'l1', :'ex_a', jsonb_build_array(tests.sm_mark(:'other_client_set', :'ex_a', :at))), 'null'::jsonb,
  'another client’s set: not sent');
select is(tests.sm_sent(:'l1', :'ex_a', jsonb_build_array(tests.sm_mark(:'other_ws_set', :'ex_a', :at))), 'null'::jsonb,
  'a set in another workspace: not sent');
select is(public.award_inputs(:'l2') #> '{logs,0,log_blocks,0,log_exercises,0,swapped_from}', 'null'::jsonb,
  'the other client’s own award is untouched by it');
select is(public.award_inputs(:'l3') #> '{logs,0,log_blocks,0,log_exercises,0,swapped_from}', 'null'::jsonb,
  'and so is the other workspace’s');

-- Malformed marks never stop an award, and never crowd out a good one.
select lives_ok(format($$ select tests.sm_sent(%L, %L, %L) $$, :'l1', :'ex_a', '"x"'), 'done that isn’t a list');
select is(tests.sm_sent(:'l1', :'ex_a', jsonb_build_array(1, null, '[]'::jsonb, '{}'::jsonb,
    jsonb_build_object('setId', :'s0', 'exerciseId', 'nope', 'completedAt', 'nope'),
    jsonb_build_object('setId', :'s0', 'exerciseId', :'ex_a', 'completedAt', 'nope'),
    jsonb_build_object('setId', :'s0', 'exerciseId', jsonb_build_object('a', 1), 'completedAt', 7),
    jsonb_build_object('setId', :'s0'))), 'null'::jsonb, 'malformed marks are skipped');
select is(jsonb_array_length(tests.sm_sent(:'l1', :'ex_a', (select jsonb_agg(m) from (
    select '{}'::jsonb as m union all select tests.sm_mark(:'s0', :'ex_a', :at) from generate_series(1, 200)) x)) -> 'done'), 1,
  'a set is sent once however often it is named');

-- The award's numbers themselves are the row's, marks or not.
select is(public.award_inputs(:'l1') #> '{logs,0,log_blocks,0,log_exercises,0,log_sets,0,actual_weight_kg}', '60'::jsonb,
  'the set is still sent, with its own number');
select is(public.award_inputs(:'l1') #>> '{logs,0,log_blocks,0,log_exercises,0,exercise_id}', :'ex_b', 'and the row’s own exercise');

-- Who may ask is unchanged.
select ok(not has_function_privilege('authenticated', 'public.award_inputs(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.award_inputs(uuid)', 'execute')
  and has_function_privilege('service_role', 'public.award_inputs(uuid)', 'execute'), 'still service_role only');
select ok((select p.prosecdef and p.proconfig = array['search_path=""'] from pg_proc p where p.oid = 'public.award_inputs(uuid)'::regprocedure),
  'still security definer with an empty search_path');

select * from finish();
rollback;
