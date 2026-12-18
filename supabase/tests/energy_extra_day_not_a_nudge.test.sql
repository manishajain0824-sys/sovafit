-- Energy loop follow-up: the extra-workout-day alert is a coach bell only. The automation tick never writes a run
-- (nudge or push) for it, and my_automation_nudges() never returns it, even with the coach's setting switched on with push.
begin;
select plan(11);

create function tests.xd_err(p_sql text) returns text language plpgsql as $$
declare
  v_state text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics v_state = returned_sqlstate;
  return v_state;
end;
$$;
grant execute on function tests.xd_err(text) to anon, authenticated;

select tests.create_user('xd-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('xd-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('xd-a2@t.local', 'Client A2') as a2 \gset
select tests.create_user('xd-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('xd-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('XD Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('XD Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_b', :'b1');
update public.profiles set time_zone = 'UTC' where id in (:'coach_a', :'a1', :'a2', :'coach_b', :'b1');
insert into public.nutrition_targets (workspace_id, client_id, calories, protein_g, carbs_g, fat_g) values
  (:'ws_a', :'a1', 2400, 150, 250, 70), (:'ws_a', :'a2', 2400, 150, 250, 70), (:'ws_b', :'b1', 2400, 150, 250, 70);

-- Zigzag plans whose fixed higher days are never the log day, so finishing an unplanned workout is an extra day.
select ((now() - interval '10 minutes') at time zone 'UTC')::date as logday \gset
select extract(isodow from :'logday'::date)::int as dow \gset
select jsonb_build_array((:dow % 7) + 1, ((:dow + 1) % 7) + 1, ((:dow + 2) % 7) + 1)::text as highs_not_log \gset
insert into public.nutrition_week_plans (workspace_id, client_id, effective_from, pattern, high_days, extra_protein_g, extra_carbs_g, extra_fat_g,
  high_days_from, manual_high_dates)
select w, c, current_date - 1, 'zigzag', array(select jsonb_array_elements_text(:'highs_not_log'::jsonb)::smallint), 0, 60, 0, 'weekdays', '{}'
from (values (:'ws_a'::uuid, :'a1'::uuid), (:'ws_a'::uuid, :'a2'::uuid), (:'ws_b'::uuid, :'b1'::uuid)) v(w, c);
-- The coach has the alert on, with push asked for: the tick must still ignore it.
insert into public.automation_settings (workspace_id, client_id, key, enabled, params)
values (:'ws_a', null, 'extra_workout_day', true, '{"push": true}');

select tests.create_log(:'ws_a', :'a1') as l_a1 \gset
select tests.create_log(:'ws_a', :'a2') as l_a2 \gset
select tests.create_log(:'ws_b', :'b1') as l_b1 \gset

select ok(exists (select 1 from public.coach_notifications where kind = 'extra_workout_day' and client_id = :'a1'),
  'the bell is written for client a1 (the alert is live)');
select ok(exists (select 1 from public.coach_notifications where kind = 'extra_workout_day' and client_id = :'a2'),
  'the bell is written for client a2 (the alert is live)');

-- A client-facing run can never carry the kind.
select is(tests.xd_err(format($$insert into public.automation_runs (workspace_id, client_id, key, dedupe_key, status)
  values (%L, %L, 'extra_workout_day', 'xd-direct', 'done')$$, :'ws_a', :'a1')), '23514',
  'an automation run cannot have the extra_workout_day key');

-- The tick, at 09:30 UTC (inside the nudge window), leaves it alone.
select is(private.automation_tick((current_date + time '09:30') at time zone 'UTC') ->> 'errors', '0', 'the tick runs clean');
select is((select count(*)::int from public.automation_runs where key = 'extra_workout_day'), 0,
  'the tick wrote no nudge or push run for extra_workout_day');
select is((select count(*)::int from public.automation_runs where key = 'extra_workout_day' and pushed), 0,
  'and no push for it');
select is((select count(*)::int from public.automation_runs
  where key not in ('checkin', 'checkin_reminder', 'missed_session', 'quiet_week', 'rescan')), 0,
  'every run the tick wrote is one of the client-facing kinds');

-- Client reads
select tests.act_as(:'a1');
select is((select count(*)::int from public.my_automation_nudges() where key = 'extra_workout_day'), 0,
  'client a1 is shown no extra_workout_day nudge');
select is((select count(*)::int from public.my_automation_nudges() where key not in ('missed_session', 'quiet_week', 'rescan')), 0,
  'client a1 only ever sees the three nudge kinds');
select tests.act_as(:'a2');
select is((select count(*)::int from public.my_automation_nudges() where key = 'extra_workout_day'), 0,
  'client a2 is shown none either (and never a1''s)');
select tests.act_as(:'b1');
select is((select count(*)::int from public.my_automation_nudges() where key = 'extra_workout_day'), 0,
  'a client of another workspace is shown none');

select * from finish();
rollback;
