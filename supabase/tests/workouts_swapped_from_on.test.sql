-- workouts.swapped_from_on (20261224065500_workouts_swapped_from_on.sql): the day the CLIENT first swapped a workout from.
--   * Set by the first swap, kept by later ones, cleared when the workout is back on that day (Undo).
--   * Cleared by any other move; never carried by a new row (copies); nobody can write it directly.
--   * Live Sync, customised_at and planned_on behave as before.
begin;
select plan(50);

-- Live Sync runs at commit (a deferred trigger): fire the queued syncs now.
create function tests.sf_flush() returns void language plpgsql as $$
begin
  set constraints public.program_live_sync_queue_run immediate;
  set constraints public.program_live_sync_queue_run deferred;
end;
$$;

select tests.create_user('sf-coach@t.local', 'SF Coach') as coach \gset
select tests.create_user('sf-cleo@t.local', 'SF Cleo') as cleo \gset
select tests.create_user('sf-dev@t.local', 'SF Dev') as dev \gset
select tests.create_user('sf-coach-b@t.local', 'SF Coach B') as coach_b \gset
select tests.create_user('sf-bea@t.local', 'SF Bea') as bea \gset
select tests.create_workspace('SF Workspace', :'coach') as ws \gset
select tests.create_workspace('SF Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws', :'cleo');
select tests.add_client(:'ws', :'dev');
select tests.add_client(:'ws_b', :'bea');
insert into public.client_settings (workspace_id, user_id, allow_workout_swap)
values (:'ws', :'cleo', true), (:'ws', :'dev', true), (:'ws_b', :'bea', true);
select public.client_today(:'cleo', :'ws') as today \gset
select (:'today'::date + 3) as thu, (:'today'::date + 4) as fri, (:'today'::date + 5) as sat, (:'today'::date + 6) as sun \gset
select tests.create_exercise(null, 'SF Squat') as ex \gset

-- Workouts without a program, on Thu, Fri and Sat; the same days for another client and another workspace.
select tests.create_workout(:'ws', 'Thu', :'cleo', :'thu', :'ex') as w_thu \gset
select tests.create_workout(:'ws', 'Fri', :'cleo', :'fri', :'ex') as w_fri \gset
select tests.create_workout(:'ws', 'Sat', :'cleo', :'sat', :'ex') as w_sat \gset
select tests.create_workout(:'ws', 'Dev Thu', :'dev', :'thu', :'ex') as w_dev \gset
select tests.create_workout(:'ws_b', 'Bea Thu', :'bea', :'thu', :'ex') as w_bea \gset

-- Each of Cleo's three workouts as "name day from", days as offsets from Thu.
create function tests.sf_state(p_thu date, p_ids uuid[]) returns text language sql security definer as $$
  select string_agg(w.name || ' ' || (w.scheduled_on - p_thu) || ' ' || coalesce((w.swapped_from_on - p_thu)::text, '-'), ', '
    order by array_position(p_ids, w.id))
  from public.workouts w where w.id = any (p_ids);
$$;
select array[:'w_thu', :'w_fri', :'w_sat']::uuid[] as ids \gset

-- Shape and privileges
select col_type_is('public', 'workouts', 'swapped_from_on', 'date', 'swapped_from_on is a date');
select col_is_null('public', 'workouts', 'swapped_from_on', 'and nullable');
select ok(not has_column_privilege('authenticated', 'public.workouts', 'swapped_from_on', 'update')
  and not has_column_privilege('authenticated', 'public.workouts', 'swapped_from_on', 'insert')
  and not has_column_privilege('anon', 'public.workouts', 'swapped_from_on', 'select'), 'nobody signed in can write it; anon can''t read it');
select ok(has_function_privilege('authenticated', 'public.swap_workout_days(date, date)', 'execute')
  and not has_function_privilege('anon', 'public.swap_workout_days(date, date)', 'execute')
  and not has_function_privilege('service_role', 'public.swap_workout_days(date, date)', 'execute'), 'swap_workout_days keeps its grants');
select ok((select prosecdef and proconfig = array['search_path=""'] from pg_proc
  where oid = 'public.swap_workout_days(date, date)'::regprocedure), 'and its definer rights and search_path');
select is(tests.sf_state(:'thu', :'ids'), 'Thu 0 -, Fri 1 -, Sat 2 -', 'nothing is swapped to begin with');

-- Thu/Sat, then Thu/Fri, then back
select tests.act_as(:'cleo');
select is((select count(*)::int from public.swap_workout_days(:'thu', :'sat')), 2, 'Cleo swaps Thu and Sat');
select is(tests.sf_state(:'thu', :'ids'), 'Thu 2 0, Fri 1 -, Sat 0 2', 'both remember their first day');
select is((select swapped_from_on from public.workouts where id = :'w_thu'), :'thu'::date, 'the client can read it');
select is((select count(*)::int from public.swap_workout_days(:'thu', :'fri')), 2, 'then Thu and Fri');
select is(tests.sf_state(:'thu', :'ids'), 'Thu 2 0, Fri 0 1, Sat 1 2', 'a second swap keeps the first day; Fri gets its own');
select is((select count(*)::int from public.swap_workout_days(:'thu', :'fri')), 2, 'Thu and Fri back (Undo)');
select is(tests.sf_state(:'thu', :'ids'), 'Thu 2 0, Fri 1 -, Sat 0 2', 'only Fri is back on its first day, so only Fri is cleared');
select is((select count(*)::int from public.swap_workout_days(:'sat', :'thu')), 2, 'Thu and Sat back (Undo)');
select is(tests.sf_state(:'thu', :'ids'), 'Thu 0 -, Fri 1 -, Sat 2 -', 'all are back and cleared');

-- A rest day
select is((select count(*)::int from public.swap_workout_days(:'fri', :'sun')), 1, 'Fri moves to a rest day');
select is(tests.sf_state(:'thu', :'ids'), 'Thu 0 -, Fri 3 1, Sat 2 -', 'it remembers Fri');
select is(coalesce(current_setting('caltracker.client_day_swap', true), ''), '', 'the swap setting is off again');

-- Direct writes
select throws_ok(format($$update public.workouts set swapped_from_on = %L where id = %L$$, :'thu', :'w_sat'), '42501', null, 'the client can''t write it');
select tests.act_as(:'coach');
select throws_ok(format($$update public.workouts set swapped_from_on = null where id = %L$$, :'w_fri'), '42501', null, 'nor can the coach');
select throws_ok(format($$insert into public.workouts (workspace_id, client_id, scheduled_on, name, swapped_from_on) values (%L, %L, %L, 'X', %L)$$,
  :'ws', :'cleo', :'sun', :'thu'), '42501', null, 'not on a new workout either');
update public.workouts set name = 'Fri', notes = 'Go easy' where id = :'w_fri';
select is(tests.sf_state(:'thu', :'ids'), 'Thu 0 -, Fri 3 1, Sat 2 -', 'a coach''s edit that doesn''t move it keeps the value');
reset role;
update public.workouts set swapped_from_on = :'thu' where id = :'w_sat';
update public.workouts set swapped_from_on = null where id = :'w_fri';
select is(tests.sf_state(:'thu', :'ids'), 'Thu 0 -, Fri 3 1, Sat 2 -', 'a direct write by the table owner is reset');
select set_config('caltracker.system_write', 'on', true);
update public.workouts set swapped_from_on = :'thu' where id = :'w_sat';
select set_config('caltracker.system_write', '', true);
select is(tests.sf_state(:'thu', :'ids'), 'Thu 0 -, Fri 3 1, Sat 2 -', 'and so is one in a system write');
insert into public.workouts (workspace_id, client_id, scheduled_on, name, swapped_from_on) values (:'ws', :'cleo', :'sun'::date + 20, 'Direct', :'thu');
select is((select swapped_from_on from public.workouts where client_id = :'cleo' and name = 'Direct'), null::date, 'an insert never carries a value');

-- Copies of a swapped workout
select tests.act_as(:'coach');
select public.copy_client_workout(:'w_fri', gen_random_uuid(), :'cleo', :'sun'::date + 10) as c_same \gset
select public.copy_client_workout(:'w_fri', gen_random_uuid(), :'dev', :'sun'::date + 10) as c_other \gset
select is((select count(*)::int from public.workouts where id in (:'c_same', :'c_other') and swapped_from_on is null), 2,
  'a copy to the same or another client has no value');

-- The coach's move
update public.workouts set scheduled_on = :'sun'::date + 1 where id = :'w_fri';
select is(tests.sf_state(:'thu', :'ids'), 'Thu 0 -, Fri 4 -, Sat 2 -', 'a coach''s move clears it');
select tests.act_as(:'cleo');
select public.swap_workout_days(:'sun'::date + 1, :'sun');
select is(tests.sf_state(:'thu', :'ids'), 'Thu 0 -, Fri 3 4, Sat 2 -', 'a swap after it starts from the coach''s day');
reset role;
select set_config('caltracker.system_write', 'on', true);
update public.workouts set scheduled_on = :'fri' where id = :'w_fri';
select set_config('caltracker.system_write', '', true);
select is(tests.sf_state(:'thu', :'ids'), 'Thu 0 -, Fri 1 -, Sat 2 -', 'a move by a system write clears it');

-- A refused swap changes nothing
select tests.act_as(:'cleo');
select throws_ok(format($$select public.swap_workout_days(%L, %L)$$, :'thu', :'today'::date - 1), '22023', null, 'a past day is refused');
select is(tests.sf_state(:'thu', :'ids'), 'Thu 0 -, Fri 1 -, Sat 2 -', 'and no value is set');

-- Other people's workouts
reset role;
select is(tests.sf_state(:'thu', array[:'w_dev', :'w_bea']::uuid[]), 'Dev Thu 0 -, Bea Thu 0 -', 'another client''s and another workspace''s workouts are untouched');
select tests.act_as(:'dev');
select is((select count(*)::int from public.workouts where id = :'w_thu'), 0, 'another client can''t see Cleo''s workout');
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.workouts where id = :'w_thu'), 0, 'nor can another workspace''s coach');
reset role;

-- A program with Live Sync: days 1 and 3, assigned to Cleo far enough out to have the days to itself.
select (:'today'::date + 40) as p1, (:'today'::date + 41) as p2, (:'today'::date + 42) as p3 \gset
select tests.create_workout(:'ws', 'SF Lib', null, null, :'ex') as lib \gset
select tests.create_workout(:'ws', 'SF Lib 2', null, null, :'ex') as lib2 \gset
insert into public.programs (workspace_id, name, weeks, live_sync) values (:'ws', 'SF Program', 1, true) returning id as prog \gset
insert into public.program_workouts (program_id, week, day, workout_id) values (:'prog', 1, 1, :'lib'), (:'prog', 1, 3, :'lib');
select tests.act_as(:'coach');
select public.assign_program(gen_random_uuid(), :'prog', :'cleo', :'p1') as asg \gset
reset role;
select tests.sf_flush();
select id as copy1, source_hash as hash1 from public.workouts where assignment_id = :'asg' and planned_on = :'p1' \gset
select id as copy3 from public.workouts where assignment_id = :'asg' and planned_on = :'p3' \gset
select is((select count(*)::int from public.workouts where assignment_id = :'asg' and swapped_from_on is null), 2, 'assigned copies start without a value');

select tests.act_as(:'cleo');
select public.swap_workout_days(:'p1', :'p2');
reset role;
select is((select swapped_from_on from public.workouts where id = :'copy1'), :'p1'::date, 'a swapped program copy remembers its day');
select ok((select planned_on = :'p1' and source_hash = :'hash1' and customised_at is not null from public.workouts where id = :'copy1'),
  'planned_on and source_hash are unchanged and it is customised, as before');
select ok((select customised_at is null from public.workouts where id = :'copy3'), 'the copy that stayed is not customised');

-- The coach renames the library workout and adds a program day: only untouched copies follow.
select tests.act_as(:'coach');
update public.workouts set name = 'SF Lib v2' where id = :'lib';
insert into public.program_workouts (program_id, week, day, workout_id) values (:'prog', 1, 5, :'lib2');
reset role;
select tests.sf_flush();
select results_eq(format($$select name, scheduled_on, swapped_from_on from public.workouts where id = %L$$, :'copy1'),
  format($$values ('SF Lib'::text, %L::date, %L::date)$$, :'p2', :'p1'), 'Live Sync leaves the swapped copy, its day and its value alone');
select is((select count(*)::int from public.workouts where assignment_id = :'asg' and planned_on = :'p1'), 1, 'and adds no second copy for its program day');
select is((select name from public.workouts where assignment_id = :'asg' and planned_on = :'p3'), 'SF Lib v2', 'the untouched copy is updated');
select ok((select count(*) = 1 and bool_and(swapped_from_on is null) from public.workouts where assignment_id = :'asg' and source_workout_id = :'lib2'),
  'the workout Live Sync adds has no value');

-- Assigned again (another client, and the same one later)
select tests.act_as(:'coach');
select public.assign_program(gen_random_uuid(), :'prog', :'dev', :'p1') as asg_dev \gset
select public.assign_program(gen_random_uuid(), :'prog', :'cleo', (:'p1'::date + 30)) as asg_again \gset
reset role;
select tests.sf_flush();
select is((select count(*)::int from public.workouts where assignment_id in (:'asg_dev', :'asg_again') and swapped_from_on is null), 6, 'a program assigned again carries no value');

-- The coach replaces the content on the day the client chose: the workout is still on a swapped day.
select tests.act_as(:'coach');
select public.swap_client_workout(:'copy1', :'lib2');
reset role;
select is((select swapped_from_on from public.workouts where id = :'copy1'), :'p1'::date, 'the coach changing the content, not the day, keeps it');
select tests.act_as(:'cleo');
select public.swap_workout_days(:'p2', :'p1');
reset role;
select is((select swapped_from_on from public.workouts where id = :'copy1'), null::date, 'swapping back clears a program copy too');
-- A day with two workouts trades with a day with one, and back.
select tests.create_workout(:'ws', 'AM', :'cleo', :'today'::date + 90, :'ex') as w_am \gset
select tests.create_workout(:'ws', 'PM', :'cleo', :'today'::date + 90, :'ex') as w_pm \gset
select tests.create_workout(:'ws', 'Solo', :'cleo', :'today'::date + 91, :'ex') as w_solo \gset
select array[:'w_am', :'w_pm', :'w_solo']::uuid[] as two \gset
select tests.act_as(:'cleo');
select public.swap_workout_days(:'today'::date + 90, :'today'::date + 91);
reset role;
select is(tests.sf_state(:'today'::date + 90, :'two'), 'AM 1 0, PM 1 0, Solo 0 1', 'both workouts of a day remember it');

-- An upsert of a swapped workout: its insert half has no value, and its update half keeps the old one.
insert into public.workouts (id, workspace_id, client_id, scheduled_on, name) values (:'w_am', :'ws', :'cleo', :'today'::date + 91, 'AM')
  on conflict (id) do update set name = excluded.name, swapped_from_on = excluded.swapped_from_on;
select is(tests.sf_state(:'today'::date + 90, :'two'), 'AM 1 0, PM 1 0, Solo 0 1', 'an upsert that leaves the day alone keeps the value');
insert into public.workouts (id, workspace_id, client_id, scheduled_on, name) values (:'w_pm', :'ws', :'cleo', :'today'::date + 92, 'PM')
  on conflict (id) do update set scheduled_on = excluded.scheduled_on, swapped_from_on = :'today'::date;
select is(tests.sf_state(:'today'::date + 90, :'two'), 'AM 1 0, PM 2 -, Solo 0 1', 'an upsert that moves it clears the value, whatever it asks for');
select tests.act_as(:'cleo');
select public.swap_workout_days(:'today'::date + 91, :'today'::date + 90);
reset role;
select is(tests.sf_state(:'today'::date + 90, :'two'), 'AM 0 -, PM 2 -, Solo 1 -', 'swapping back clears them');
select is((select count(*)::int from public.workouts where swapped_from_on is not null and client_id in (:'cleo', :'dev', :'bea')), 0, 'nothing is left marked');

select * from finish();
rollback;
