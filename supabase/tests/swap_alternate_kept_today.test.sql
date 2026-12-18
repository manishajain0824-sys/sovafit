-- Today's kept copy keeps the alternates of the workout it holds when a coach moves or removes its program day.
--   * Program starts today; day 1 main1+alt1, day 2 main2+alt2. The client holds main1 today and swapped to alt1.
--   * The coach trades day 1 and 2: Live Sync keeps today's copy (main1), so it must still offer alt1, not alt2,
--     and the stored alt1 swap survives.
--   * The coach removes main1 from the week: nothing is offered. An unchanged day offers its own alternates.
--   * Another client of the workspace and a client of another workspace get nothing and can't swap.
begin;
select plan(17);

select tests.create_user('sak-coach-a@t.local', 'SAK Coach A') as coach_a \gset
select tests.create_user('sak-client-a@t.local', 'SAK Client A') as client_a \gset
select tests.create_user('sak-client-b@t.local', 'SAK Client B') as client_b \gset
select tests.create_user('sak-coach-b@t.local', 'SAK Coach B') as coach_b \gset
select tests.create_user('sak-client-c@t.local', 'SAK Client C') as client_c \gset
select tests.create_workspace('SAK Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('SAK Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'client_a');
select tests.add_client(:'ws_a', :'client_b');
select tests.add_client(:'ws_b', :'client_c');
select tests.create_exercise(null, 'SAK Row') as ex \gset
select tests.create_workout(:'ws_a', 'SAK Day 1 main', null, null, :'ex') as main1 \gset
select tests.create_workout(:'ws_a', 'SAK Day 2 main', null, null, :'ex') as main2 \gset
select tests.create_workout(:'ws_a', 'SAK Day 1 alt', null, null, :'ex') as alt1 \gset
select tests.create_workout(:'ws_a', 'SAK Day 2 alt', null, null, :'ex') as alt2 \gset
insert into public.programs (workspace_id, name, weeks) values (:'ws_a', 'SAK Program', 1) returning id as prog \gset
insert into public.program_workouts (program_id, week, day, position, workout_id)
values (:'prog', 1, 1, 0, :'main1'), (:'prog', 1, 2, 0, :'main2');
insert into public.program_workout_alternates (program_id, week, day, position, workout_id)
values (:'prog', 1, 1, 0, :'alt1'), (:'prog', 1, 2, 0, :'alt2');
select public.client_today(:'client_a', :'ws_a') as today \gset
insert into public.program_assignments (workspace_id, client_id, program_id, program_name, weeks, start_date)
values (:'ws_a', :'client_a', :'prog', 'SAK Program', 1, :'today') returning id as asg \gset
select set_config('caltracker.system_write', 'on', true);
insert into public.workouts (workspace_id, client_id, scheduled_on, planned_on, assignment_id, source_workout_id, name)
values (:'ws_a', :'client_a', :'today', :'today', :'asg', :'main1', 'SAK Day 1 main') returning id as w \gset
select set_config('caltracker.system_write', '', true);

-- ---------- Unchanged day (regression) ----------
select tests.act_as(:'client_a');
select results_eq(format($$select alternate_id from public.swap_alternates(array[%L]::uuid[])$$, :'w'),
  format($$values (%L::uuid)$$, :'alt1'), 'an unchanged day offers its own alternate');
select is((public.set_planned_swap(:'w', 'alternate', :'alt1')).name, 'SAK Day 1 alt', 'she swaps to it');

-- ---------- The coach trades the days; today's copy is kept ----------
select tests.act_as(:'coach_a');
select is(public.swap_program_days(:'prog', 1::smallint, 1::smallint, 2::smallint), 2, 'the coach trades day 1 and day 2');
set constraints all immediate;
set constraints all deferred;

select tests.act_as(:'client_a');
select is((select source_workout_id from public.workouts where id = :'w'), :'main1'::uuid, 'today''s copy is kept as main1');
select is((select count(*)::int from public.planned_swaps where workout_id = :'w'), 1, 'her planned alternate swap survives');
select results_eq(format($$select alternate_id from public.swap_alternates(array[%L]::uuid[])$$, :'w'),
  format($$values (%L::uuid)$$, :'alt1'), 'it still offers the alternate of main1, not the one now on its date');
select isnt(public.swap_alternate_workout(:'w', :'alt1'), null, 'alt1 has a tree');
select is(public.swap_alternate_workout(:'w', :'alt2'), null, 'alt2 has none');
select throws_ok(format($$select public.set_planned_swap(%L, 'alternate', %L)$$, :'w', :'alt2'),
  '42501', null, 'alt2 is refused');
select is((public.set_planned_swap(:'w', 'alternate', :'alt1')).name, 'SAK Day 1 alt', 'alt1 is accepted');

-- ---------- Other clients ----------
select tests.act_as(:'client_b');
select is((select count(*)::int from public.swap_alternates(array[:'w']::uuid[])), 0, 'another client of the workspace gets nothing (cross-client)');
select throws_ok(format($$select public.set_planned_swap(%L, 'alternate', %L)$$, :'w', :'alt1'),
  '42501', null, 'and can''t swap her workout');
select tests.act_as(:'client_c');
select is((select count(*)::int from public.swap_alternates(array[:'w']::uuid[])), 0, 'a client of another workspace gets nothing (cross-workspace)');
select throws_ok(format($$select public.set_planned_swap(%L, 'alternate', %L)$$, :'w', :'alt1'),
  '42501', null, 'and can''t swap it either');

-- ---------- The coach removes main1 from the week; today's copy is kept ----------
select tests.act_as(:'coach_a');
delete from public.program_workouts where program_id = :'prog' and workout_id = :'main1';
select tests.act_as(:'client_a');
select is((select count(*)::int from public.swap_alternates(array[:'w']::uuid[])), 0, 'a workout no longer in the week offers no alternates');
select throws_ok(format($$select public.set_planned_swap(%L, 'alternate', %L)$$, :'w', :'alt2'),
  '42501', null, 'and the alternate of the other day is refused');

select * from finish();
rollback;
