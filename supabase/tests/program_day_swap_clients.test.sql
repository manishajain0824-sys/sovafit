-- Planner whole-day swap (20261217500000_swap_program_days.sql) as clients with the program see it, after Live Sync
-- and the deferred drop-swaps trigger have run (pg_temp.commit_triggers() fires them as a commit would).
--   * A day after today is re-copied: the client gets the other day's workout, and a planned swap on the old copy goes.
--   * Today's copy stays as the client has it. Its planned alternate swap survives while that alternate is still offered
--     for the workout the client holds (its alternates moved with it); it goes, with its unread bell line, once the
--     coach removes that alternate.
--   * Today gets nothing added beside the kept copy (20261217600000): the client has one workout today.
--   * Logs are never changed.
begin;
select plan(20);

create function pg_temp.commit_triggers() returns void language plpgsql as $$
begin
  set constraints all immediate;
  set constraints all deferred;
end;
$$;

select tests.create_user('pdc-coach@t.local', 'PDC Coach') as coach \gset
select tests.create_user('pdc-keep@t.local', 'PDC Keep') as c_keep \gset
select tests.create_user('pdc-drop@t.local', 'PDC Drop') as c_drop \gset
select tests.create_user('pdc-done@t.local', 'PDC Done') as c_done \gset
select tests.create_workspace('PDC Workspace', :'coach') as ws \gset
select tests.add_client(:'ws', :'c_keep');
select tests.add_client(:'ws', :'c_drop');
select tests.add_client(:'ws', :'c_done');
select tests.create_exercise(null, 'PDC Squat') as ex \gset
select tests.create_workout(:'ws', 'PDC Push', null, null, :'ex') as w_push \gset
select tests.create_workout(:'ws', 'PDC Core', null, null, :'ex') as w_core \gset
select tests.create_workout(:'ws', 'PDC Legs', null, null, :'ex') as w_legs \gset
select tests.create_workout(:'ws', 'PDC Pull', null, null, :'ex') as w_pull \gset
select tests.create_workout(:'ws', 'PDC Only Push', null, null, :'ex') as alt_push \gset
select tests.create_workout(:'ws', 'PDC Shared', null, null, :'ex') as alt_both \gset
select tests.create_workout(:'ws', 'PDC Only Core', null, null, :'ex') as alt_core \gset

-- Day 1 (today) Push, day 2 Core, day 4 Legs, day 6 Pull. "Shared" is an alternate on days 1 and 6.
insert into public.programs (workspace_id, name, weeks, live_sync) values (:'ws', 'PDC Program', 1, true)
returning id as prog \gset
insert into public.program_workouts (program_id, week, day, position, workout_id) values
  (:'prog', 1, 1, 0, :'w_push'), (:'prog', 1, 2, 0, :'w_core'), (:'prog', 1, 4, 0, :'w_legs'), (:'prog', 1, 6, 0, :'w_pull');
insert into public.program_workout_alternates (program_id, week, day, position, workout_id) values
  (:'prog', 1, 1, 0, :'alt_push'), (:'prog', 1, 1, 1, :'alt_both'), (:'prog', 1, 2, 0, :'alt_core'),
  (:'prog', 1, 6, 0, :'alt_both');

select public.client_today(:'c_keep', :'ws') as today \gset
select gen_random_uuid() as asg_keep, gen_random_uuid() as asg_drop, gen_random_uuid() as asg_done \gset
select tests.act_as(:'coach');
select public.assign_program(:'asg_keep', :'prog', :'c_keep', :'today'::date);
select public.assign_program(:'asg_drop', :'prog', :'c_drop', :'today'::date);
select public.assign_program(:'asg_done', :'prog', :'c_done', :'today'::date);
reset role;
select pg_temp.commit_triggers();

create function pg_temp.days(a uuid) returns text[] language sql as $$
  select array_agg((w.planned_on - a2.start_date + 1) || ' ' || replace(w.name, 'PDC ', '') order by w.planned_on, w.name)
  from public.workouts w join public.program_assignments a2 on a2.id = w.assignment_id where w.assignment_id = a $$;
create function pg_temp.copy_of(a uuid, lib uuid) returns uuid language sql as $$
  select w.id from public.workouts w where w.assignment_id = a and w.source_workout_id = lib $$;
create function pg_temp.bells(w uuid) returns integer language sql as $$
  select count(*)::int from public.coach_notifications n
  where n.kind = 'workout_swapped' and n.read_at is null and n.workout_id = w $$;

select pg_temp.copy_of(:'asg_keep', :'w_push') as keep_today, pg_temp.copy_of(:'asg_drop', :'w_push') as drop_today,
  pg_temp.copy_of(:'asg_drop', :'w_core') as drop_tomorrow, pg_temp.copy_of(:'asg_done', :'w_push') as done_today \gset
select tests.create_log(:'ws', :'c_done', :'done_today', 'completed') as done_log \gset
select to_jsonb(l) as log_before from public.workout_logs l where l.id = :'done_log' \gset

select tests.act_as(:'c_keep');
select lives_ok(format($$select public.set_planned_swap(%L, 'alternate', %L)$$, :'keep_today', :'alt_both'),
  'a client swaps today for the alternate both days have');
select tests.act_as(:'c_drop');
select lives_ok(format($$select public.set_planned_swap(%L, 'alternate', %L)$$, :'drop_today', :'alt_push'),
  'another swaps today for an alternate only day 1 has');
select lives_ok(format($$select public.set_planned_swap(%L, 'alternate', %L)$$, :'drop_tomorrow', :'alt_core'),
  'and tomorrow''s for its alternate');
reset role;
select is(pg_temp.bells(:'drop_today') + pg_temp.bells(:'drop_tomorrow'), 2, 'the coach has a line for each');

-- ---------- Trade today (day 1) with day 6 ----------
select tests.act_as(:'coach');
select is(public.swap_program_days(:'prog', 1::smallint, 1::smallint, 6::smallint), 2, 'the coach trades days 1 and 6');
reset role;
select pg_temp.commit_triggers();
select is(pg_temp.days(:'asg_drop'), array['1 Push', '2 Core', '4 Legs', '6 Push'],
  'today keeps Push and gets nothing beside it; day 6 is now Push');
select results_eq(format($$select source_id from public.planned_swaps where workout_id = %L$$, :'keep_today'),
  format($$values (%L::uuid)$$, :'alt_both'), 'the swap whose alternate is on both days survives');
select results_eq(format($$select source_id from public.planned_swaps where workout_id = %L$$, :'drop_today'),
  format($$values (%L::uuid)$$, :'alt_push'), 'a swap whose alternate moved with the kept workout survives');
select is(pg_temp.bells(:'drop_today'), 1, 'and keeps its unread line');

-- ---------- The coach removes that alternate from the day now holding Push (day 6) ----------
select tests.act_as(:'coach');
delete from public.program_workout_alternates
  where program_id = :'prog' and week = 1 and day = 6 and workout_id = :'alt_push';
reset role;
select pg_temp.commit_triggers();
select is((select count(*)::int from public.planned_swaps where workout_id = :'drop_today'), 0,
  'the swap goes once the coach removes its alternate');
select is(pg_temp.bells(:'drop_today'), 0, 'with its unread line');
select results_eq(format($$select source_id from public.planned_swaps where workout_id = %L$$, :'keep_today'),
  format($$values (%L::uuid)$$, :'alt_both'), 'an untouched alternate''s swap stays');
select is(pg_temp.days(:'asg_done'), array['1 Push', '2 Core', '4 Legs', '6 Push'],
  'a client who already logged today gets nothing added to it');
select is((select to_jsonb(l) from public.workout_logs l where l.id = :'done_log'), :'log_before'::jsonb,
  'and the log is unchanged');

-- ---------- Trade tomorrow (day 2) with day 4 ----------
select tests.act_as(:'coach');
select is(public.swap_program_days(:'prog', 1::smallint, 2::smallint, 4::smallint), 2, 'the coach trades days 2 and 4');
reset role;
select pg_temp.commit_triggers();
select is(pg_temp.days(:'asg_drop'), array['1 Push', '2 Legs', '4 Core', '6 Push'],
  'tomorrow is now Legs and day 4 Core');
select is((select count(*)::int from public.workouts where id = :'drop_tomorrow'), 0, 'tomorrow''s old copy is gone');
select is((select count(*)::int from public.planned_swaps where client_id = :'c_drop'), 0,
  'and so is the swap planned on it');
select is((select count(*)::int from public.coach_notifications
  where kind = 'workout_swapped' and read_at is null and client_id = :'c_drop'), 0,
  'leaving the coach no unread line for a swap that no longer exists');
select is((select to_jsonb(l) from public.workout_logs l where l.id = :'done_log'), :'log_before'::jsonb,
  'the earlier log is still unchanged');

select * from finish();
rollback;
