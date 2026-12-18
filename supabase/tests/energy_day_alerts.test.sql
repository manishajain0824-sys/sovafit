begin;
select plan(47);

-- 'ok', or '<sqlstate>:<hint>' of the error the statement raised (run as the current role).
create function tests.eda_err(p_sql text) returns text language plpgsql as $$
declare
  v_state text;
  v_hint text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint;
  return v_state || ':' || coalesce(v_hint, '');
end;
$$;
grant execute on function tests.eda_err(text) to anon, authenticated;

-- Back to the table owner with nobody signed in.
create function pg_temp.as_owner() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', '', true);
end;
$$;
-- The table owner, but auth.uid() is p_uid (a direct move by that user, as the client's phone or a coach's page would make).
create function pg_temp.uid_is(p_uid uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
end;
$$;

-- Fixtures (as postgres) ------------------------------------------------------------------------------------------------
select tests.create_user('eda-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('eda-staff-a@t.local', 'Staff A') as staff_a \gset
select tests.create_user('eda-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('eda-m1@t.local', 'Mover 1') as m1 \gset
select tests.create_user('eda-m2@t.local', 'Mover 2') as m2 \gset
select tests.create_user('eda-m3@t.local', 'Mover 3') as m3 \gset
select tests.create_user('eda-m4@t.local', 'Mover 4') as m4 \gset
select tests.create_user('eda-m5@t.local', 'Mover 5') as m5 \gset
select tests.create_user('eda-m6@t.local', 'Mover 6') as m6 \gset
select tests.create_user('eda-s1@t.local', 'Sweep 1') as s1 \gset
select tests.create_user('eda-s2@t.local', 'Sweep 2') as s2 \gset
select tests.create_user('eda-s3@t.local', 'Sweep 3') as s3 \gset
select tests.create_user('eda-s4@t.local', 'Sweep 4') as s4 \gset
select tests.create_user('eda-s5@t.local', 'Sweep 5') as s5 \gset
select tests.create_user('eda-s6@t.local', 'Sweep 6') as s6 \gset
select tests.create_user('eda-s7@t.local', 'Sweep 7') as s7 \gset
select tests.create_user('eda-s8@t.local', 'Sweep 8') as s8 \gset
select tests.create_user('eda-s9@t.local', 'Sweep 9') as s9 \gset
select tests.create_user('eda-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('EDA Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('EDA Workspace B', :'coach_b') as ws_b \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws_a', :'staff_a', 'staff');
select tests.add_client(:'ws_a', c) from unnest(array[:'m1', :'m2', :'m3', :'m4', :'m5', :'m6', :'s1', :'s2', :'s3', :'s4', :'s5',
  :'s6', :'s7', :'s8', :'s9']::uuid[]) c;
select tests.add_client(:'ws_b', :'b1');
update public.profiles set time_zone = 'UTC'
where id in (:'coach_a', :'staff_a', :'coach_b', :'m1', :'m2', :'m3', :'m4', :'m5', :'m6', :'s1', :'s2', :'s3', :'s4', :'s7',
  :'s8', :'s9', :'b1');
update public.profiles set time_zone = 'America/Los_Angeles' where id in (:'s5', :'s6');

insert into public.nutrition_targets (workspace_id, client_id, calories, protein_g, carbs_g, fat_g)
select :'ws_a', c, 2400, 150, 250, 70 from unnest(array[:'m1', :'m2', :'m3', :'m4', :'m5', :'m6', :'s1', :'s2', :'s3', :'s4', :'s5',
  :'s6', :'s7', :'s8', :'s9']::uuid[]) c;
insert into public.nutrition_targets (workspace_id, client_id, calories, protein_g, carbs_g, fat_g) values (:'ws_b', :'b1', 2400, 150, 250, 70);
-- Plans: 'scheduled' zigzag for everyone but m5 / s8 (fixed weekdays) and m6 (linear).
insert into public.nutrition_week_plans (workspace_id, client_id, effective_from, pattern, high_days, extra_protein_g, extra_carbs_g,
  extra_fat_g, high_days_from)
select :'ws_a', c, date '2026-01-05', 'zigzag', '{1,2,3}', 0, 60, 0, 'scheduled'
from unnest(array[:'m1', :'m2', :'m3', :'m4', :'s1', :'s2', :'s3', :'s4', :'s5', :'s6', :'s7', :'s9']::uuid[]) c;
insert into public.nutrition_week_plans (workspace_id, client_id, effective_from, pattern, high_days, extra_protein_g, extra_carbs_g,
  extra_fat_g, high_days_from)
select :'ws_a', c, date '2026-01-05', 'zigzag', '{1,2,3}', 0, 60, 0, 'weekdays' from unnest(array[:'m5', :'s8']::uuid[]) c;
insert into public.nutrition_week_plans (workspace_id, client_id, effective_from, pattern) values (:'ws_a', :'m6', date '2026-01-05', 'linear');
insert into public.nutrition_week_plans (workspace_id, client_id, effective_from, pattern, high_days, extra_protein_g, extra_carbs_g,
  extra_fat_g, high_days_from)
values (:'ws_b', :'b1', date '2026-01-05', 'zigzag', '{1,2,3}', 0, 60, 0, 'scheduled');
insert into public.client_settings (workspace_id, user_id, allow_workout_swap)
select :'ws_a', c, true from unnest(array[:'m1', :'m2', :'m3', :'m4', :'m5', :'m6']::uuid[]) c;
-- m4's coach switched the moved alert off; s7's the missed alert; s9 is paused.
insert into public.automation_settings (workspace_id, client_id, key, enabled) values
  (:'ws_a', :'m4', 'high_day_moved', false), (:'ws_a', :'s7', 'high_day_missed', false);
insert into public.paused_clients (workspace_id, user_id) values (:'ws_a', :'s9');

-- Moves: next week (Monday first) is far enough ahead that every day is today or later whatever day the test runs.
select (date_trunc('week', now() at time zone 'UTC')::date + 7) as nmon \gset
-- m1, m3, m4, m5, m6: Mon, Tue, Wed and a fourth, lower day on Thu. m2: Mon, Tue, Wed, Thu (a lower Thursday to move).
select count(tests.create_workout(:'ws_a', 'Day ' || d::text, c, :'nmon'::date + d))
from unnest(array[:'m1', :'m2', :'m3', :'m4', :'m5', :'m6']::uuid[]) c, generate_series(0, 3) d;

-- The workouts that are moved: m1's Monday (a higher day), m2's Thursday (lower), m3's Monday by the coach.
select id as m1_mon from public.workouts where client_id = :'m1' and scheduled_on = :'nmon'::date \gset
select id as m2_thu from public.workouts where client_id = :'m2' and scheduled_on = :'nmon'::date + 3 \gset
select id as m3_mon from public.workouts where client_id = :'m3' and scheduled_on = :'nmon'::date \gset
select id as m4_mon from public.workouts where client_id = :'m4' and scheduled_on = :'nmon'::date \gset
select id as m5_mon from public.workouts where client_id = :'m5' and scheduled_on = :'nmon'::date \gset
select id as m6_mon from public.workouts where client_id = :'m6' and scheduled_on = :'nmon'::date \gset

-- 1. Moved ----------------------------------------------------------------------------------------------------------------
-- m1 swaps Monday with Saturday (a day with no workout): the higher day's workout moves.
select tests.act_as(:'m1');
select is(tests.eda_err(format('select public.swap_workout_days(%L, %L)', :'nmon'::date, :'nmon'::date + 5)), 'ok', 'the client swaps a day');
select pg_temp.as_owner();
select is((select count(*)::int from public.coach_notifications where kind = 'high_day_moved' and client_id = :'m1' and recipient_id = :'coach_a'),
  1, 'a client''s move of a higher day: one line for the owner');
select is((select count(*)::int from public.coach_notifications where kind = 'high_day_moved' and client_id = :'m1' and recipient_id = :'staff_a'),
  1, 'and one for staff');
select is((select on_date::text || '/' || from_date::text from public.coach_notifications
  where kind = 'high_day_moved' and client_id = :'m1' and recipient_id = :'coach_a'),
  (:'nmon'::date + 5)::text || '/' || :'nmon'::date::text, 'the line holds the new and the old day');
select is((select workout_id from public.coach_notifications where kind = 'high_day_moved' and client_id = :'m1' and recipient_id = :'coach_a'),
  :'m1_mon'::uuid, 'and the moved workout');
-- A second move the same day: still one line.
select tests.act_as(:'m1');
select is(tests.eda_err(format('select public.swap_workout_days(%L, %L)', :'nmon'::date + 1, :'nmon'::date + 4)), 'ok', 'a second swap the same day');
select pg_temp.as_owner();
select is((select count(*)::int from public.coach_notifications where kind = 'high_day_moved' and client_id = :'m1' and recipient_id = :'coach_a'),
  1, 'still one line per coach per client per day');

-- A lower day (m2's Thursday, the 4th) moves: no line.
select tests.act_as(:'m2');
select is(tests.eda_err(format('select public.swap_workout_days(%L, %L)', :'nmon'::date + 3, :'nmon'::date + 5)), 'ok', 'm2 moves a lower day');
select pg_temp.as_owner();
select is((select count(*)::int from public.coach_notifications where kind = 'high_day_moved' and client_id = :'m2'), 0, 'a lower day moving: none');

-- The coach moves a higher day (as the coach, or as a service job): no line.
select pg_temp.uid_is(:'coach_a');
update public.workouts set scheduled_on = :'nmon'::date + 6 where id = :'m3_mon';
select pg_temp.as_owner();
update public.workouts set scheduled_on = :'nmon'::date + 5 where id = (select id from public.workouts where client_id = :'m3' and scheduled_on = :'nmon'::date + 1);
select is((select scheduled_on from public.workouts where id = :'m3_mon'), :'nmon'::date + 6, 'the coach''s move went through');
select is((select count(*)::int from public.coach_notifications where kind = 'high_day_moved' and client_id = :'m3'), 0,
  'a coach''s (or a job''s) move of a higher day: none');

-- Switched off for the client / fixed weekdays / linear plan: no line.
select tests.act_as(:'m4');
select is(tests.eda_err(format('select public.swap_workout_days(%L, %L)', :'nmon'::date, :'nmon'::date + 5)), 'ok', 'm4 moves a higher day');
select tests.act_as(:'m5');
select is(tests.eda_err(format('select public.swap_workout_days(%L, %L)', :'nmon'::date, :'nmon'::date + 5)), 'ok', 'm5 (fixed weekdays) moves a day');
select tests.act_as(:'m6');
select is(tests.eda_err(format('select public.swap_workout_days(%L, %L)', :'nmon'::date, :'nmon'::date + 5)), 'ok', 'm6 (linear) moves a day');
select pg_temp.as_owner();
select is((select count(*)::int from public.coach_notifications where kind = 'high_day_moved' and client_id in (:'m4', :'m5', :'m6')), 0,
  'switched off, fixed weekdays, or a linear plan: none');

-- A day in the past is untouched: no line (the client's own move, but of a day before their today).
select tests.create_workout(:'ws_a', 'Old day', :'m1', (now() at time zone 'UTC')::date - 3) as w_old \gset
select pg_temp.uid_is(:'m1');
update public.workouts set scheduled_on = (now() at time zone 'UTC')::date - 2 where id = :'w_old';
select pg_temp.as_owner();
select is((select count(*)::int from public.coach_notifications where kind = 'high_day_moved' and client_id = :'m1'), 2,
  'moving a day that has already passed: no new line');

select (date_trunc('week', now() at time zone 'UTC')::date + 35) as sbase \gset
select (((:'sbase'::date + 4)::timestamp + interval '2 hours') at time zone 'UTC')::text as p2,
  (((:'sbase'::date + 4)::timestamp + interval '3 hours') at time zone 'UTC')::text as p3,
  (((:'sbase'::date + 4)::timestamp + interval '9 hours') at time zone 'UTC')::text as p9 \gset
-- 2. Missed (sweep, hourly) -----------------------------------------------------------------------------------------------
-- sbase is a Monday five weeks ahead (clear of the move fixtures). p_now = that week's Friday 02:00 UTC: yesterday is Thursday
-- for a UTC client, Wednesday in Los Angeles (Thursday 18:00).
-- s1 Thursday (a higher day, nothing logged), s2 done, s3 discarded log, s4 Thursday is the week's 4th day, s5 (LA) Thursday,
-- s6 (LA) Wednesday, s7 switched off, s8 fixed weekdays, s9 paused, b1 in workspace B (Thursday, nothing logged).
select tests.create_workout(:'ws_a', 'S1', :'s1', :'sbase'::date + 3) as ws1 \gset
select tests.create_workout(:'ws_a', 'S2', :'s2', :'sbase'::date + 3) as ws2 \gset
select tests.create_workout(:'ws_a', 'S3', :'s3', :'sbase'::date + 3) as ws3 \gset
select tests.create_workout(:'ws_a', 'S5', :'s5', :'sbase'::date + 3) as ws5 \gset
select tests.create_workout(:'ws_a', 'S6', :'s6', :'sbase'::date + 2) as ws6 \gset
select tests.create_workout(:'ws_a', 'S7', :'s7', :'sbase'::date + 3) as ws7 \gset
select tests.create_workout(:'ws_a', 'S8', :'s8', :'sbase'::date + 3) as ws8 \gset
select tests.create_workout(:'ws_a', 'S9', :'s9', :'sbase'::date + 3) as ws9 \gset
select tests.create_workout(:'ws_b', 'B1', :'b1', :'sbase'::date + 3) as wb1 \gset
select tests.create_workout(:'ws_a', 'S4 Mon', :'s4', :'sbase'::date + 0) as ws4a \gset
select tests.create_workout(:'ws_a', 'S4 Tue', :'s4', :'sbase'::date + 1) as ws4b \gset
select tests.create_workout(:'ws_a', 'S4 Wed', :'s4', :'sbase'::date + 2) as ws4c \gset
select tests.create_workout(:'ws_a', 'S4 Thu', :'s4', :'sbase'::date + 3) as ws4d \gset
select tests.create_log(:'ws_a', :'s2', :'ws2', 'completed') as l2 \gset
select tests.create_log(:'ws_a', :'s3', :'ws3', 'discarded') as l3 \gset

select is(private.energy_day_sweep(:'p2'::timestamptz), 7, 'the first sweep writes 7 lines (2 coaches x s1, s3, s6, and b1''s one coach)');
select is((select count(*)::int from public.coach_notifications where kind = 'high_day_missed' and client_id = :'s1'), 2, 'a higher day with nothing logged: a line for each coach');
select is((select count(*)::int from public.coach_notifications where kind = 'high_day_missed' and client_id = :'s2'), 0, 'a done log: none');
select is((select count(*)::int from public.coach_notifications where kind = 'high_day_missed' and client_id = :'s3'), 2, 'a discarded log counts as not logged');
select is((select count(*)::int from public.coach_notifications where kind = 'high_day_missed' and client_id = :'s4'), 0, 'a lower day (the week''s 4th): none');
select is((select count(*)::int from public.coach_notifications where kind = 'high_day_missed' and client_id = :'s5'), 0, 'before the client''s local midnight: none yet');
select is((select count(*)::int from public.coach_notifications where kind = 'high_day_missed' and client_id = :'s6'), 2, 'the client''s own local yesterday is what counts');
select is((select count(*)::int from public.coach_notifications where kind = 'high_day_missed' and client_id in (:'s7', :'s8', :'s9')), 0,
  'switched off, fixed weekdays, or paused: none');
select is((select count(*)::int from public.coach_notifications where kind = 'high_day_missed' and client_id = :'b1' and recipient_id = :'coach_b'), 1,
  'another workspace''s client: that workspace''s coach only');
select is((select count(*)::int from public.coach_notifications where client_id = :'b1' and recipient_id in (:'coach_a', :'staff_a')), 0,
  'and never workspace A''s coaches');
select is((select on_date::text || '/' || coalesce(from_date::text, '-') || '/' || workout_id::text from public.coach_notifications
  where kind = 'high_day_missed' and client_id = :'s1' and recipient_id = :'coach_a'), (:'sbase'::date + 3)::text || '/-/' || :'ws1', 'the line holds the missed day and the workout');
select is(private.energy_day_sweep(:'p3'::timestamptz), 0, 'the next hour writes nothing new (one line per client per day)');
select is(private.energy_day_sweep(:'p9'::timestamptz), 2, 'after Los Angeles midnight, s5''s missed day appears');
select is(private.energy_day_sweep(:'p9'::timestamptz), 0, 'and only once');

-- Who can see them ------------------------------------------------------------------------------------------------------
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.coach_notifications where kind in ('high_day_moved', 'high_day_missed')), 5,
  'the owner sees their workspace''s lines (1 moved; missed for s1, s3, s5, s6) and none of workspace B''s');
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.coach_notifications where kind in ('high_day_moved', 'high_day_missed')), 1,
  'another workspace''s coach sees only their own client''s line');
select tests.act_as(:'m1');
select is((select count(*)::int from public.coach_notifications where kind in ('high_day_moved', 'high_day_missed')), 0, 'a client sees none');
select tests.act_as_session(:'coach_a', gen_random_uuid());
select is((select count(*)::int from public.coach_notifications where kind in ('high_day_moved', 'high_day_missed')), 0, 'a locked coach session sees none');
select tests.act_as(:'m1');
select is(tests.eda_err(format($$insert into public.coach_notifications (workspace_id, recipient_id, client_id, kind, workout_id, on_date)
  values (%L, %L, %L, 'high_day_missed', %L, current_date)$$, :'ws_a', :'coach_a', :'m1', :'ws1')), '42501:', 'a client cannot write a line');
select tests.act_as(:'coach_a');
select is(tests.eda_err(format($$insert into public.coach_notifications (workspace_id, recipient_id, client_id, kind, workout_id, on_date)
  values (%L, %L, %L, 'high_day_missed', %L, current_date)$$, :'ws_a', :'coach_a', :'s1', :'ws1')), '42501:', 'nor can a coach');
select is(tests.eda_err(format('select private.energy_day_sweep(now())')), '42501:', 'a signed-in user cannot run the sweep');
select pg_temp.as_owner();
select is((select count(*)::int from public.coach_notifications n
  where n.kind in ('high_day_moved', 'high_day_missed')
    and n.recipient_id in (select m.user_id from public.workspace_members m where m.role = 'client')), 0, 'no line is ever for a client');

-- Shape and privileges --------------------------------------------------------------------------------------------------
select is(tests.eda_err(format($$insert into public.coach_notifications (workspace_id, recipient_id, client_id, kind, workout_id, on_date, from_date)
  values (%L, %L, %L, 'high_day_missed', %L, date '2030-01-01', date '2030-01-02')$$, :'ws_a', :'coach_a', :'s1', :'ws1')), '23514:',
  'a missed line cannot carry from_date');
select is(tests.eda_err(format($$insert into public.coach_notifications (workspace_id, recipient_id, client_id, kind, workout_id, on_date)
  values (%L, %L, %L, 'high_day_moved', %L, date '2030-01-01')$$, :'ws_a', :'coach_a', :'s1', :'ws1')), '23514:',
  'a moved line needs from_date');
select is(tests.eda_err(format($$insert into public.coach_notifications (workspace_id, recipient_id, client_id, kind, workout_id, swap_name, from_date)
  values (%L, %L, %L, 'workout_swapped', %L, 'x', date '2030-01-02')$$, :'ws_a', :'coach_a', :'s1', :'ws1')), '23514:',
  'older kinds still cannot carry from_date');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'private' and p.proname in ('energy_day_sweep', 'notify_high_day_moved', 'energy_alert_on', 'energy_scheduled_plan',
    'energy_is_high_scheduled_day') and p.prosecdef and p.proconfig = array['search_path=""']), 5,
  'all five functions are security definer with search_path empty');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'private' and p.proname in ('energy_day_sweep', 'notify_high_day_moved', 'energy_alert_on', 'energy_scheduled_plan',
    'energy_is_high_scheduled_day')
    and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')
      or has_function_privilege('service_role', p.oid, 'execute'))), 0, 'and none of them is callable by anon, signed-in users or the service role');
select is((select schedule from cron.job where jobname = 'energy-day-sweep'), '11 * * * *', 'the sweep runs hourly on pg_cron');

-- Settings keys: coach-only, one optional push flag -----------------------------------------------------------------------
select tests.act_as(:'coach_a');
select is(tests.eda_err(format($$select public.save_automation_setting(%L, %L, 'high_day_moved', false, '{"push": false}')$$, :'ws_a', :'s1')),
  'ok', 'the coach can switch the moved alert off for a client');
select is(tests.eda_err(format($$select public.save_automation_setting(%L, %L, 'high_day_missed', true, '{"days": 3}')$$, :'ws_a', :'s1')),
  '22023:bad_param', 'and no other setting is accepted for the missed alert');
select tests.act_as(:'coach_b');
select isnt(tests.eda_err(format($$select public.save_automation_setting(%L, %L, 'high_day_missed', false, '{"push": false}')$$, :'ws_a', :'s1')),
  'ok', 'another workspace''s coach cannot change them');

select * from finish();
rollback;
