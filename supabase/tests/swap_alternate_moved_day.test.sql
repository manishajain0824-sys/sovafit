-- A client's alternate swap on a program day the coach moved with swap_program_days (follow-up of #546).
--   * The program starts tomorrow, so day 1 (tomorrow) is inside the swap window and not today (Live Sync keeps today).
--   * Before the move the client swaps her day-1 workout for day 1's alternate.
--   * The coach trades day 1 and day 2. Alternates travel with their day and Live Sync replaces her day-1 copy, so the
--     stored swap goes and the new day-1 workout offers the alternate of the content now on day 1.
--   * She can swap to that alternate; the alternate that moved to day 2 is refused.
--   * Another client of the workspace and a client of another workspace get nothing and can't swap (RLS/permission).
begin;
select plan(11);

select tests.create_user('sam-coach-a@t.local', 'SAM Coach A') as coach_a \gset
select tests.create_user('sam-client-a@t.local', 'SAM Client A') as client_a \gset
select tests.create_user('sam-client-b@t.local', 'SAM Client B') as client_b \gset
select tests.create_user('sam-coach-b@t.local', 'SAM Coach B') as coach_b \gset
select tests.create_user('sam-client-c@t.local', 'SAM Client C') as client_c \gset
select tests.create_workspace('SAM Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('SAM Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'client_a');
select tests.add_client(:'ws_a', :'client_b');
select tests.add_client(:'ws_b', :'client_c');
select tests.create_exercise(null, 'SAM Row') as ex \gset
select tests.create_workout(:'ws_a', 'SAM Day 1 main', null, null, :'ex') as main1 \gset
select tests.create_workout(:'ws_a', 'SAM Day 2 main', null, null, :'ex') as main2 \gset
select tests.create_workout(:'ws_a', 'SAM Day 1 alt', null, null, :'ex') as alt1 \gset
select tests.create_workout(:'ws_a', 'SAM Day 2 alt', null, null, :'ex') as alt2 \gset
insert into public.programs (workspace_id, name, weeks) values (:'ws_a', 'SAM Program', 1) returning id as prog \gset
insert into public.program_workouts (program_id, week, day, position, workout_id)
values (:'prog', 1, 1, 0, :'main1'), (:'prog', 1, 2, 0, :'main2');
insert into public.program_workout_alternates (program_id, week, day, position, workout_id)
values (:'prog', 1, 1, 0, :'alt1'), (:'prog', 1, 2, 0, :'alt2');
select public.client_today(:'client_a', :'ws_a') + 1 as day1 \gset
insert into public.program_assignments (workspace_id, client_id, program_id, program_name, weeks, start_date)
values (:'ws_a', :'client_a', :'prog', 'SAM Program', 1, :'day1') returning id as asg \gset
select set_config('caltracker.system_write', 'on', true);
insert into public.workouts (workspace_id, client_id, scheduled_on, planned_on, assignment_id, source_workout_id, name)
values (:'ws_a', :'client_a', :'day1', :'day1', :'asg', :'main1', 'SAM Day 1 main') returning id as w_old \gset
select set_config('caltracker.system_write', '', true);

-- ---------- Before the move ----------
select tests.act_as(:'client_a');
select is((public.set_planned_swap(:'w_old', 'alternate', :'alt1')).name, 'SAM Day 1 alt', 'day 1 workout swaps to day 1''s alternate');
select is((select count(*)::int from public.planned_swaps where workout_id = :'w_old'), 1, 'and the swap is stored');

-- ---------- The coach moves the day ----------
select tests.act_as(:'coach_a');
select is(public.swap_program_days(:'prog', 1::smallint, 1::smallint, 2::smallint), 2, 'the coach trades day 1 and day 2');
set constraints all immediate;
set constraints all deferred;

-- ---------- The client on the moved day ----------
select tests.act_as(:'client_a');
-- Live Sync replaced her day-1 copy with the new day 1 (main2).
select id as w_new from public.workouts where client_id = :'client_a' and planned_on = :'day1' \gset
select is((select name from public.workouts where id = :'w_new'), 'SAM Day 2 main', 'her day-1 copy now holds the content moved to day 1');
select is((select count(*)::int from public.planned_swaps where workout_id in (:'w_old', :'w_new')), 0, 'the old stored swap is gone');
select results_eq(format($$select alternate_id from public.swap_alternates(array[%L]::uuid[])$$, :'w_new'),
  format($$values (%L::uuid)$$, :'alt2'), 'it offers the alternate that is now on day 1, not the one that left');
select is(public.swap_alternate_workout(:'w_new', :'alt1'), null, 'the alternate that moved to day 2 has no tree here');
select is((public.set_planned_swap(:'w_new', 'alternate', :'alt2')).name, 'SAM Day 2 alt', 'she swaps to the alternate now on day 1');
select throws_ok(format($$select public.set_planned_swap(%L, 'alternate', %L)$$, :'w_new', :'alt1'),
  '42501', null, 'the alternate that moved to day 2 is refused');

-- ---------- Other clients ----------
select tests.act_as(:'client_b');
select throws_ok(format($$select public.set_planned_swap(%L, 'alternate', %L)$$, :'w_new', :'alt2'),
  '42501', null, 'another client of the workspace can''t swap her moved-day workout (cross-client)');
select tests.act_as(:'client_c');
select throws_ok(format($$select public.set_planned_swap(%L, 'alternate', %L)$$, :'w_new', :'alt2'),
  '42501', null, 'a client of another workspace can''t either (cross-workspace)');

select * from finish();
rollback;
