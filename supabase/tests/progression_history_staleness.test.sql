-- progression_history ignores sessions finished more than 8 weeks ago (20261214300000_progression_history_staleness.sql).
begin;
select plan(5);

select tests.create_user('ps-coach@t.local', 'Coach') as coach \gset
select tests.create_user('ps-c1@t.local', 'Client') as c1 \gset
select tests.create_workspace('PS Workspace', :'coach') as ws \gset
select tests.add_client(:'ws', :'c1');
select tests.create_exercise(null, 'PS Curl') as curl \gset
select gen_random_uuid() as prog \gset
select gen_random_uuid() as asg \gset
insert into public.programs (id, workspace_id, name, weeks, live_sync) values (:'prog', :'ws', 'P', 4, false);
insert into public.program_assignments (id, workspace_id, client_id, program_id, program_name, weeks, start_date)
  values (:'asg', :'ws', :'c1', :'prog', 'P', 4, '2026-11-01');
select tests.create_workout(:'ws', 'Today', :'c1', '2026-11-10', :'curl') as w \gset
update public.workouts set assignment_id = :'asg' where id = :'w';

create function tests.ps_log(ws uuid, client uuid, ex uuid, finished timestamptz, kg numeric) returns void language plpgsql as $$
declare l uuid; b uuid; le uuid;
begin
  insert into public.workout_logs (workspace_id, client_id, name, status, started_at, finished_at, last_activity_at, logged_by)
  values (ws, client, 'Log', 'completed', finished - interval '1 hour', finished, finished, client) returning id into l;
  insert into public.log_blocks (log_id, position, kind) values (l, 0, 'straight') returning id into b;
  insert into public.log_exercises (block_id, position, exercise_id) values (b, 0, ex) returning id into le;
  insert into public.log_sets (log_exercise_id, position, set_type, target_reps_min, target_reps_max, actual_reps,
    actual_weight_kg, completed_at) values (le, 0, 'normal', 8, 10, 10, kg, finished);
end;
$$;

select tests.ps_log(:'ws', :'c1', :'curl', now() - interval '2 days', 20);
select tests.ps_log(:'ws', :'c1', :'curl', now() - interval '7 weeks', 18);
select tests.ps_log(:'ws', :'c1', :'curl', now() - interval '9 weeks', 15);
select tests.ps_log(:'ws', :'c1', :'curl', now() - interval '6 months', 10);

select tests.act_as(:'c1');
select is((select array_agg(actual_weight_kg::int order by session) from public.progression_history(:'w', array[:'curl']::uuid[])),
  array[20, 18], 'only sessions from the last 8 weeks count; a 9-week-old and a 6-month-old one are left out');
select is((select max(session) from public.progression_history(:'w', array[:'curl']::uuid[])), 2,
  'sessions are numbered over the fresh ones only');
reset role;

-- Only stale history: nothing at all.
delete from public.workout_logs where finished_at > now() - interval '8 weeks';
select tests.act_as(:'c1');
select is((select count(*)::int from public.progression_history(:'w', array[:'curl']::uuid[])), 0,
  'with only stale history there are no rows (no suggestion)');
reset role;

select is((select prosecdef from pg_proc where oid = 'public.progression_history(uuid, uuid[])'::regprocedure), true,
  'still security definer');
select ok(not has_function_privilege('anon', 'public.progression_history(uuid, uuid[])', 'execute')
  and has_function_privilege('authenticated', 'public.progression_history(uuid, uuid[])', 'execute'),
  'grants unchanged: authenticated only');

select * from finish();
rollback;
