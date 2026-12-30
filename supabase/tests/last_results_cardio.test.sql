begin;
select plan(7);

-- last_results (20261202120300): the same rows and columns as before, plus each set's done incline and level as the
-- last two columns, so a build that doesn't know them is unaffected. Fictional people only.
select tests.create_user('lr-coach@t.local', 'LR Coach') as coach \gset
select tests.create_user('lr-client@t.local', 'LR Client') as client \gset
select tests.create_user('lr-other@t.local', 'LR Other') as other \gset
select tests.create_workspace('LR Workspace', :'coach') as ws \gset
select tests.add_client(:'ws', :'client');
select tests.add_client(:'ws', :'other');

select is(pg_get_function_result('public.last_results(uuid[])'::regprocedure),
  'TABLE(exercise_id uuid, finished_at timestamp with time zone, set_type set_type, actual_reps smallint, '
  || 'actual_weight_kg numeric, actual_duration_s integer, actual_distance_m numeric, "position" smallint, '
  || 'actual_incline_pct numeric, actual_level smallint, target_weight_kg numeric)',
  'the old columns keep their order; incline, level and the plan weight come last');
select ok(not has_function_privilege('anon', 'public.last_results(uuid[])', 'execute'), 'anon cannot call it');
select ok(has_function_privilege('authenticated', 'public.last_results(uuid[])', 'execute'), 'signed-in users can');

select tests.create_log(:'ws', :'client') as log \gset
select le.exercise_id as ex from public.log_exercises le where le.log_id = :'log' \gset
update public.log_sets set actual_incline_pct = 5.5, actual_level = 8, actual_duration_s = 1800
where log_id = :'log' and completed_at is not null;

select tests.act_as(:'client');
select is((select count(*)::int from public.last_results(array[:'ex'::uuid])), 1, 'the done set comes back');
select is((select actual_incline_pct::text || ' ' || actual_level || ' ' || actual_duration_s
    from public.last_results(array[:'ex'::uuid])), '5.5 8 1800', '… with its incline and level');
select is((select actual_reps::int from public.last_results(array[:'ex'::uuid])), 8, '… and its other numbers as before');
reset role;

select tests.act_as(:'other');
select is((select count(*)::int from public.last_results(array[:'ex'::uuid])), 0, 'another client gets nothing');
reset role;

select * from finish();
rollback;
