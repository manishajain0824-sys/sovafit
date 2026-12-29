-- Trade two days' workouts (20261210100000_swap_workout_days.sql, Luis #50).
--   * swap_workout_days(day_a, day_b) trades the caller's own workouts of the two days, atomically; a rest day on one
--     side moves the other day's workouts there.
--   * Refused: signed out, same day, no workout either day, a past day, a day with a started/done/swapped workout, the
--     coach's switch off. Never touches another client's workouts, other workspaces, or library workouts.
--   * Workouts the client added to those days (client_added_workouts) move too; a day with only an added one can be traded.
--   * A moved workout loses its planned swap, is marked customised, and keeps planned_on (its program day).
begin;
select plan(46);

select tests.create_user('sd-coach@t.local', 'SD Coach') as coach \gset
select tests.create_user('sd-cleo@t.local', 'SD Cleo') as cleo \gset
select tests.create_user('sd-dev@t.local', 'SD Dev') as dev \gset
select tests.create_workspace('SD Workspace', :'coach') as ws \gset
-- A client belongs to one workspace at a time (one_workspace_per_client), so a mixed-workspace trade can't be built;
-- the nearest case is a workspace she has LEFT: her old workout there is not hers to move any more.
select tests.create_user('sd-coach3@t.local', 'SD Coach 3') as coach3 \gset
select tests.create_workspace('SD Workspace 3', :'coach3') as ws3 \gset
select tests.add_client(:'ws3', :'cleo');
select tests.create_exercise(null, 'SD Left Squat') as ex3 \gset
select tests.create_workout(:'ws3', 'SD Left WS', :'cleo', public.client_today(:'cleo', :'ws3') + 22, :'ex3') as w_ws3 \gset
delete from public.workspace_members where workspace_id = :'ws3' and user_id = :'cleo';
select tests.add_client(:'ws', :'cleo');

select tests.add_client(:'ws', :'dev');
select public.client_today(:'cleo', :'ws') as today \gset
select tests.create_exercise(null, 'SD Squat') as ex \gset
select tests.create_workout(:'ws', 'SD Chest', :'cleo', :'today'::date + 1, :'ex') as w_chest \gset
select tests.create_workout(:'ws', 'SD Legs', :'cleo', :'today'::date + 3, :'ex') as w_legs \gset
select tests.create_workout(:'ws', 'SD Back', :'cleo', :'today'::date + 5, :'ex') as w_back \gset
select tests.create_workout(:'ws', 'SD Today', :'cleo', :'today', :'ex') as w_today \gset
select tests.create_workout(:'ws', 'SD Missed', :'cleo', :'today'::date - 2, :'ex') as w_past \gset
select tests.create_workout(:'ws', 'SD Dev legs', :'dev', :'today'::date + 3, :'ex') as w_dev \gset
select tests.create_workout(:'ws', 'SD Library', null, null, :'ex') as w_lib \gset
select tests.create_workout(:'ws', 'SD Home', :'cleo', :'today'::date + 21, :'ex') as w_home \gset
select tests.create_log(:'ws', :'cleo', :'w_today', 'in_progress') as log_today \gset
select tests.create_workout(:'ws', 'SD Done', :'cleo', :'today'::date + 10, :'ex') as w_done \gset
select tests.create_workout(:'ws', 'SD Swapped', :'cleo', :'today'::date + 11, :'ex') as w_swapped \gset
select tests.create_workout(:'ws', 'SD Discarded', :'cleo', :'today'::date + 12, :'ex') as w_disc \gset
select tests.create_log(:'ws', :'cleo', :'w_done', 'completed') as log_done \gset
select tests.create_log(:'ws', :'cleo', null, 'completed') as log_swap \gset
select tests.create_log(:'ws', :'cleo', :'w_disc', 'completed') as log_disc \gset
update public.workout_logs set replaces_workout_id = :'w_swapped', swap_kind = 'past' where id = :'log_swap';
update public.workout_logs set status = 'discarded' where id = :'log_disc';
insert into public.client_settings (workspace_id, user_id, allow_workout_swap) values (:'ws', :'cleo', true), (:'ws', :'dev', true);
-- A stored swap on Chest (to be dropped when it moves) and a program day on Chest.
insert into public.planned_swaps (workout_id, workspace_id, client_id, source_kind, source_id, name)
values (:'w_chest', :'ws', :'cleo', 'coach', :'w_back', 'SD Back');
select set_config('caltracker.system_write', 'on', true);
update public.workouts set planned_on = :'today'::date + 1 where id = :'w_chest';
select set_config('caltracker.system_write', '', true);

select ok(not has_function_privilege('anon', 'public.swap_workout_days(date, date)', 'execute'), 'anon can''t run it');
select ok(has_function_privilege('authenticated', 'public.swap_workout_days(date, date)', 'execute'), 'signed-in users can');

select tests.act_as_anon();
select throws_ok(format($$select public.swap_workout_days(%L, %L)$$, :'today'::date + 1, :'today'::date + 3), '42501', null, 'anon is refused');

select tests.act_as(:'cleo');
select throws_ok(format($$select public.swap_workout_days(%L, %L)$$, :'today'::date + 1, :'today'::date + 1), '22023', null, 'the same day twice is refused');
select throws_ok(format($$select public.swap_workout_days(%L, %L)$$, :'today'::date + 8, :'today'::date + 9), '22023', null, 'two rest days: nothing to trade');
select throws_ok(format($$select public.swap_workout_days(%L, %L)$$, :'today'::date - 2, :'today'::date + 1), '22023', null, 'a past day is refused');
select throws_ok(format($$select public.swap_workout_days(%L, %L)$$, :'today', :'today'::date + 1), '22023', null, 'a day with a started workout is refused');

select throws_ok(format($$select public.swap_workout_days(%L, %L)$$, :'today'::date + 10, :'today'::date + 13), '22023', null, 'a day with a completed workout is refused');
select throws_ok(format($$select public.swap_workout_days(%L, %L)$$, :'today'::date + 13, :'today'::date + 11), '22023', null, 'a day whose workout was swapped for a log (replaces_workout_id) is refused');
select throws_ok(format($$select public.swap_workout_days(%L, %L)$$, :'today'::date + 3, :'today'::date - 3), '22023', null, 'a past rest day is no target');
select is((select count(*)::int from public.swap_workout_days(:'today'::date + 12, :'today'::date + 13)), 1, 'a workout with only a discarded log moves');
select ok(pg_get_functiondef('public.swap_workout_days(date, date)'::regprocedure) like '%pg_advisory_xact_lock(hashtext(''swap_workout_days:'' || v_uid::text))%', 'trades by one client are serialised (advisory lock)');

select is((select count(*)::int from public.swap_workout_days(:'today'::date + 1, :'today'::date + 3)), 2, 'Chest and Legs trade places');
select results_eq(format($$select name, scheduled_on from public.workouts where id in (%L, %L) order by name$$, :'w_chest', :'w_legs'),
  format($$values ('SD Chest'::text, %L::date), ('SD Legs'::text, %L::date)$$, :'today'::date + 3, :'today'::date + 1), 'each is on the other''s day');
select is((select count(*)::int from public.planned_swaps where workout_id = :'w_chest'), 0, 'the moved workout lost its planned swap');
select is((select planned_on from public.workouts where id = :'w_chest'), :'today'::date + 1, 'planned_on (the program day) is unchanged');
select ok((select customised_at is not null from public.workouts where id = :'w_chest'), 'the moved copy is marked customised');

select is((select count(*)::int from public.swap_workout_days(:'today'::date + 3, :'today'::date + 6)), 1, 'a rest day: the workout just moves there');
select is((select scheduled_on from public.workouts where id = :'w_chest'), :'today'::date + 6, 'Chest now on the former rest day');

reset role;
select is((select scheduled_on from public.workouts where id = :'w_dev'), :'today'::date + 3, 'another client''s workout of that day is untouched');
select ok((select scheduled_on is null from public.workouts where id = :'w_lib'), 'library workouts are untouched');

select tests.act_as(:'dev');
select is((select count(*)::int from public.swap_workout_days(:'today'::date + 3, :'today'::date + 4)), 1, 'Dev trades only his own');
reset role;
select is((select scheduled_on from public.workouts where id = :'w_back'), :'today'::date + 5, 'Cleo''s workouts are unaffected by Dev');

-- A workspace she has left: its workout is not hers to move, and stays put when its day is traded.
select tests.act_as(:'cleo');
select is((select count(*)::int from public.swap_workout_days(:'today'::date + 21, :'today'::date + 22)), 1,
  'a workout of a workspace she left is not moved (only her own home workout is)');
reset role;
select is((select scheduled_on from public.workouts where id = :'w_ws3'), :'today'::date + 22, 'it stays on its day');

-- Billing: a client paused in a workspace (lock-out on) is refused, with client_paused (the function has no billing
-- check of its own: is_client_in refuses for the caller's paused workspace), and nothing moves.
update public.app_config set billing_enforced = true, billing_lock_min_build = 25, ios_min_build = 25;
insert into public.paused_clients (workspace_id, user_id) values (:'ws', :'cleo') on conflict do nothing;
select tests.act_as(:'cleo');
select throws_ok(format($$select public.swap_workout_days(%L, %L)$$, :'today'::date + 22, :'today'::date + 23), 'PT429', 'client_paused',
  'a client paused in her workspace is refused (client_paused)');
reset role;
select is((select scheduled_on from public.workouts where id = :'w_home'), :'today'::date + 22, 'and nothing moved');
update public.app_config set billing_enforced = false, billing_lock_min_build = null;
delete from public.paused_clients where workspace_id = :'ws' and user_id = :'cleo';

-- Switch off.
select tests.act_as_anon();
reset role;
update public.client_settings set allow_workout_swap = false where user_id = :'cleo';
select tests.act_as(:'cleo');
select throws_ok(format($$select public.swap_workout_days(%L, %L)$$, :'today'::date + 1, :'today'::date + 5), '42501', null, 'with swapping off she can''t trade days');
reset role;
select is((select scheduled_on from public.workouts where id = :'w_legs'), :'today'::date + 1, 'and nothing moved');

-- Workouts the client added to a rest day (20261228230000) move with their day, unless started.
update public.client_settings set allow_workout_swap = true where user_id = :'cleo';
create function tests.sd_add(p_ws uuid, p_client uuid, p_day date, p_name text) returns uuid language sql as $$
  insert into public.client_added_workouts (id, workspace_id, client_id, day, source_kind, name)
  values (gen_random_uuid(), p_ws, p_client, p_day, 'blank', p_name) returning id;
$$;
create function tests.sd_day(p_id uuid) returns date language sql security definer as $$
  select day from public.client_added_workouts where id = p_id;
$$;
select tests.sd_add(:'ws', :'cleo', :'today'::date + 15, 'SD Added') as a1 \gset
select tests.sd_add(:'ws', :'cleo', :'today'::date + 16, 'SD Added 2') as a2 \gset
select tests.sd_add(:'ws', :'dev', :'today'::date + 15, 'SD Dev added') as a_dev \gset
select tests.sd_add(:'ws', :'cleo', :'today'::date + 17, 'SD Started') as a_started \gset
select tests.sd_add(:'ws', :'cleo', :'today'::date + 15, 'SD Removed') as a_removed \gset
update public.client_added_workouts set log_id = gen_random_uuid() where id = :'a_started';
update public.client_added_workouts set removed_at = now() where id = :'a_removed';
select tests.sd_add(:'ws', :'cleo', :'today'::date - 1, 'SD Over') as a_over \gset
select tests.act_as(:'cleo');
select is((select count(*)::int from public.swap_workout_days(:'today'::date + 5, :'today'::date + 15)), 1, 'added on one side: the planned one is returned');
select is(array[tests.sd_day(:'a1'), (select scheduled_on from public.workouts where id = :'w_back')], array[:'today'::date + 5, :'today'::date + 15],
  'and both changed places');
select is((select swapped_from_on from public.workouts where id = :'w_back'), :'today'::date + 5, 'the planned one still remembers the day it was swapped from');
select is((select count(*)::int from public.swap_workout_days(:'today'::date + 5, :'today'::date + 18)), 0, 'only an added one, and a rest day: accepted, no planned workout to return');
select is(tests.sd_day(:'a1'), :'today'::date + 18, 'it moved to the rest day');
select lives_ok(format($$select public.swap_workout_days(%L, %L)$$, :'today'::date + 18, :'today'::date + 16), 'only added ones on both days: accepted');
select is(array[tests.sd_day(:'a1'), tests.sd_day(:'a2')], array[:'today'::date + 16, :'today'::date + 18], 'they changed places');
select is(tests.sd_day(:'a_dev'), :'today'::date + 15, 'another client''s added workout stays');
select is(tests.sd_day(:'a_removed'), :'today'::date + 15, 'a removed one stays');
select throws_ok(format($$select public.swap_workout_days(%L, %L)$$, :'today'::date + 17, :'today'::date + 19), '22023', null, 'a day with only a started one has nothing to trade');
select lives_ok(format($$select public.swap_workout_days(%L, %L)$$, :'today'::date + 16, :'today'::date + 17), 'trading onto its day');
select is(array[tests.sd_day(:'a1'), tests.sd_day(:'a_started')], array[:'today'::date + 17, :'today'::date + 17], 'moves the waiting one, not the started one');
select throws_ok(format($$select public.swap_workout_days(%L, %L)$$, :'today'::date - 1, :'today'::date + 20), '22023', null, 'one from a past day can''t be brought back');
select throws_ok(format($$select public.swap_workout_days(%L, %L)$$, :'today'::date + 18, :'today'::date - 2), '22023', null, 'nor one moved to a past day');

-- The coach plans a workout on the added one's day: allowed, both stay, and a trade moves both.
reset role;
select tests.create_workout(:'ws', 'SD Coach later', :'cleo', :'today'::date + 18, :'ex') as w_later \gset
select is(tests.sd_day(:'a2'), :'today'::date + 18, 'a workout planned on that day afterwards: both are there');
select tests.act_as(:'cleo');
select is((select count(*)::int from public.swap_workout_days(:'today'::date + 18, :'today'::date + 20)), 1, 'the day is traded');
select is(array[tests.sd_day(:'a2'), (select scheduled_on from public.workouts where id = :'w_later')], array[:'today'::date + 20, :'today'::date + 20], 'and both moved');
reset role;

select * from finish();
rollback;
