-- Push deep links: a "workout assigned" push names the workout a tap opens (migration 20261123000100).
begin;
select plan(6);

select (now() at time zone 'UTC')::date as today \gset
select tests.create_user('pdl-coach@t.local', 'Rita Moss') as coach \gset
select tests.create_workspace('Rita Moss Coaching', :'coach') as ws \gset
select tests.create_user('pdl-tom@t.local', 'Tom Vale') as tom \gset
select tests.add_client(:'ws', :'tom');
update public.profiles set time_zone = 'Etc/UTC' where id = :'tom';

select tests.create_workout(:'ws', 'Upper A') as lib \gset
select gen_random_uuid() as prog \gset
insert into public.programs (id, workspace_id, name, weeks, live_sync) values (:'prog', :'ws', 'Base Block', 2, false);
-- Day 1 of each week, so assigning from yesterday puts week 1 in the past and week 2 ahead.
insert into public.program_workouts (program_id, week, day, position, workout_id) values
  (:'prog', 1, 1, 0, :'lib'), (:'prog', 2, 1, 0, :'lib');

-- A single workout: its own id.
select gen_random_uuid() as single \gset
select tests.act_as(:'coach');
select public.schedule_workout(:'single', :'lib', :'tom', (:'today'::date + 3));
reset role;
select is((select data ->> 'workoutId' from public.push_outbox
           where user_id = :'tom' and group_key = 'workout_assigned:' || :'single'),
  :'single', 'a single workout push names that workout');

-- A program from today: its first workout.
select gen_random_uuid() as asg \gset
select tests.act_as(:'coach');
select public.assign_program(:'asg', :'prog', :'tom', :'today');
reset role;
select id as first_w from public.workouts where assignment_id = :'asg' and scheduled_on = :'today' \gset
select is((select data ->> 'workoutId' from public.push_outbox
           where user_id = :'tom' and group_key = 'workout_assigned:' || :'asg'),
  :'first_w', 'a program push names its first workout');
select is((select data ->> 'name' from public.push_outbox
           where user_id = :'tom' and group_key = 'workout_assigned:' || :'asg'),
  'Base Block', 'the program push keeps its name');

-- A program started in the past: its first workout from today on, not one already gone by.
select gen_random_uuid() as asg_past \gset
select tests.act_as(:'coach');
select public.assign_program(:'asg_past', :'prog', :'tom', (:'today'::date - 1));
reset role;
select id as next_w from public.workouts where assignment_id = :'asg_past' and scheduled_on = :'today'::date + 6 \gset
select is((select data ->> 'workoutId' from public.push_outbox
           where user_id = :'tom' and group_key = 'workout_assigned:' || :'asg_past'),
  :'next_w', 'a program started yesterday names its next workout');

-- A push already sent is left as it went out.
update public.push_outbox set sent_at = now(), data = data - 'workoutId'
where user_id = :'tom' and group_key = 'workout_assigned:' || :'asg';
insert into public.workouts (workspace_id, client_id, scheduled_on, name, assignment_id)
values (:'ws', :'tom', :'today', 'Extra', :'asg');
select is((select data ? 'workoutId' from public.push_outbox
           where user_id = :'tom' and group_key = 'workout_assigned:' || :'asg'),
  false, 'a sent push is not changed');

-- The rows still match what the sender accepts: one per assignment.
select is((select count(*)::int from public.push_outbox where user_id = :'tom' and type = 'workout_assigned'), 3,
  'no extra rows are queued');

select * from finish();
rollback;
