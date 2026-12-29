begin;
select plan(14);

-- last_results and coach_last_results (20261228210000): each set also brings the plan weight it had in that session,
-- as the last column, with the same reach as before. Fictional people only.
select tests.create_user('pw-coach@t.local', 'PW Coach') as coach \gset
select tests.create_user('pw-client@t.local', 'PW Client') as client \gset
select tests.create_user('pw-other@t.local', 'PW Other') as other \gset
select tests.create_user('pw-coach-b@t.local', 'PW Coach B') as coach_b \gset
select tests.create_workspace('PW Workspace', :'coach') as ws \gset
select tests.create_workspace('PW Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws', :'client');
select tests.add_client(:'ws', :'other');

select is(pg_get_function_result('public.coach_last_results(uuid, uuid[])'::regprocedure),
  'TABLE(exercise_id uuid, finished_at timestamp with time zone, set_type set_type, actual_reps smallint, '
  || 'actual_weight_kg numeric, actual_duration_s integer, actual_distance_m numeric, "position" smallint, '
  || 'target_weight_kg numeric)', 'the coach read ends with the plan weight');
select ok((select bool_and(not p.prosecdef and p.proconfig @> array['search_path=""']) from pg_proc p
  where p.oid in ('public.last_results(uuid[])'::regprocedure, 'public.coach_last_results(uuid, uuid[])'::regprocedure)),
  'both are still security invoker with an empty search_path');
select ok(not has_function_privilege('anon', 'public.last_results(uuid[])', 'execute')
  and not has_function_privilege('anon', 'public.coach_last_results(uuid, uuid[])', 'execute'), 'anon can call neither');
select ok(has_function_privilege('authenticated', 'public.last_results(uuid[])', 'execute')
  and has_function_privilege('authenticated', 'public.coach_last_results(uuid, uuid[])', 'execute'), 'signed-in users can call both');

select tests.create_log(:'ws', :'client') as log \gset
select le.exercise_id as ex from public.log_exercises le where le.log_id = :'log' \gset
update public.log_sets set actual_weight_kg = 50 where log_id = :'log' and completed_at is not null;

select tests.act_as(:'client');
select is((select actual_weight_kg::int || ' ' || target_weight_kg::int from public.last_results(array[:'ex'::uuid])), '50 60',
  'the client gets what was lifted and what was planned');
reset role;
select tests.act_as(:'coach');
select is((select actual_weight_kg::int || ' ' || target_weight_kg::int
  from public.coach_last_results(:'client', array[:'ex'::uuid])), '50 60', '… and so does their coach');
reset role;

update public.log_sets set target_weight_kg = null where log_id = :'log';
select tests.act_as(:'client');
select ok((select target_weight_kg is null from public.last_results(array[:'ex'::uuid])), 'no plan weight then comes back empty');
reset role;

select tests.act_as(:'other');
select is((select count(*)::int from public.last_results(array[:'ex'::uuid])), 0, 'another client gets nothing');
select is((select count(*)::int from public.coach_last_results(:'client', array[:'ex'::uuid])), 0,
  '… also by naming the client');
reset role;
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.coach_last_results(:'client', array[:'ex'::uuid])), 0,
  'another workspace''s coach gets nothing');
select is((select count(*)::int from public.last_results(array[:'ex'::uuid])), 0, '… also through the client read');
reset role;

select is((select count(*)::int from pg_proc where proname in ('last_results', 'coach_last_results')), 2, 'no old copy is left');
select ok(not has_function_privilege('public', 'public.last_results(uuid[])', 'execute'), 'PUBLIC cannot call last_results');
select ok(not has_function_privilege('public', 'public.coach_last_results(uuid, uuid[])', 'execute'),
  'PUBLIC cannot call coach_last_results');

select * from finish();
rollback;
