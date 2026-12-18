-- Live Sync adds nothing to today while today's workout is one the program no longer has there
-- (20261217600000_live_sync_no_add_beside_kept.sql). pg_temp.commit_triggers() runs the queued sync as a commit would.
begin;
select plan(4);

create function pg_temp.commit_triggers() returns void language plpgsql as $$
begin
  set constraints all immediate;
  set constraints all deferred;
end;
$$;

select tests.create_user('nab-coach@t.local', 'NAB Coach') as coach \gset
select tests.create_user('nab-client@t.local', 'NAB Client') as c1 \gset
select tests.create_workspace('NAB Workspace', :'coach') as ws \gset
select tests.add_client(:'ws', :'c1');
select tests.create_exercise(null, 'NAB Squat') as ex \gset
select tests.create_workout(:'ws', 'A', null, null, :'ex') as a \gset
select tests.create_workout(:'ws', 'B', null, null, :'ex') as b \gset
select tests.create_workout(:'ws', 'C', null, null, :'ex') as c \gset
select tests.create_workout(:'ws', 'D', null, null, :'ex') as d \gset
select tests.create_workout(:'ws', 'E', null, null, :'ex') as e \gset

-- Today (day 1): A. Day 3: B. Day 5: C.
insert into public.programs (workspace_id, name, weeks, live_sync) values (:'ws', 'NAB Program', 1, true)
returning id as prog \gset
insert into public.program_workouts (program_id, week, day, position, workout_id) values
  (:'prog', 1, 1, 0, :'a'), (:'prog', 1, 3, 0, :'b'), (:'prog', 1, 5, 0, :'c');
select public.client_today(:'c1', :'ws') as today \gset
select gen_random_uuid() as asg \gset
select tests.act_as(:'coach');
select public.assign_program(:'asg', :'prog', :'c1', :'today'::date);
reset role;
select pg_temp.commit_triggers();

create function pg_temp.days(x uuid) returns text[] language sql as $$
  select array_agg((w.planned_on - p.start_date + 1) || ' ' || w.name order by w.planned_on, w.name)
  from public.workouts w join public.program_assignments p on p.id = w.assignment_id where w.assignment_id = x $$;

-- A slot on today replaced
select tests.act_as(:'coach');
delete from public.program_workouts where program_id = :'prog' and day = 1;
insert into public.program_workouts (program_id, week, day, position, workout_id) values (:'prog', 1, 1, 0, :'d');
reset role;
select pg_temp.commit_triggers();
select is(pg_temp.days(:'asg'), array['1 A', '3 B', '5 C'], 'replacing today''s slot leaves today as it was');

-- A pure addition on today (D is back to A first, so nothing is being replaced)
select tests.act_as(:'coach');
delete from public.program_workouts where program_id = :'prog' and day = 1;
insert into public.program_workouts (program_id, week, day, position, workout_id) values (:'prog', 1, 1, 0, :'a');
insert into public.program_workouts (program_id, week, day, position, workout_id) values (:'prog', 1, 1, 1, :'e');
reset role;
select pg_temp.commit_triggers();
select is(pg_temp.days(:'asg'), array['1 A', '1 E', '3 B', '5 C'], 'a second workout added to today still appears');

-- An untouched future day is still replaced
select tests.act_as(:'coach');
insert into public.program_workouts (program_id, week, day, position, workout_id) values (:'prog', 1, 6, 0, :'a');
reset role;
select pg_temp.commit_triggers();
select tests.act_as(:'coach');
delete from public.program_workouts where program_id = :'prog' and day = 6;
insert into public.program_workouts (program_id, week, day, position, workout_id) values (:'prog', 1, 6, 0, :'b');
reset role;
select pg_temp.commit_triggers();
select is(pg_temp.days(:'asg'), array['1 A', '1 E', '3 B', '5 C', '6 B'], 'an untouched future copy is replaced');

-- Today's workout moved to tomorrow, then today's slot replaced: today is empty, so it gets the new one
select tests.act_as(:'coach');
update public.workouts set scheduled_on = :'today'::date + 1
where assignment_id = :'asg' and planned_on = :'today'::date;
delete from public.program_workouts where program_id = :'prog' and day = 1;
insert into public.program_workouts (program_id, week, day, position, workout_id) values (:'prog', 1, 1, 0, :'d');
reset role;
select pg_temp.commit_triggers();
select is(pg_temp.days(:'asg'), array['1 A', '1 D', '1 E', '3 B', '5 C', '6 B'],
  'a workout moved off today does not block today''s new one');

select * from finish();
rollback;
