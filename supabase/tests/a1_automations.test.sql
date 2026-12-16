-- Ecosystem A1 (20261214700000_a1_automations): feel back-fill, settings / schedules / runs access, the save functions'
-- refusals, and the tick (dedupe, paused and former clients, caps and quiet hours, auto-cancel, missed session).
begin;
select plan(111);

create function tests.a1_err(p_sql text) returns text language plpgsql as $$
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
create function tests.a1_set(p_ws uuid, p_client uuid, p_key text, p_enabled boolean, p_params text,
  p_wording text default '{}') returns text language sql as $$
  select tests.a1_err(format('select public.save_automation_setting(%L, %L, %L, %L, %L::jsonb, %L::jsonb)',
    p_ws, p_client, p_key, p_enabled, p_params, p_wording));
$$;
create function tests.a1_sched(p_ws uuid, p_client uuid, p_template uuid, p_weekday integer, p_time text,
  p_every integer) returns text language sql as $$
  select tests.a1_err(format('select public.save_checkin_schedule(%L, %L, %L, %s, %L::time, %s, true)',
    p_ws, p_client, p_template, p_weekday, p_time, p_every));
$$;
grant execute on function tests.a1_err(text), tests.a1_set(uuid, uuid, text, boolean, text, text),
  tests.a1_sched(uuid, uuid, uuid, integer, text, integer) to anon, authenticated;

select tests.create_user('a1-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('a1-c1@t.local', 'Client One') as c1 \gset
select tests.create_user('a1-c2@t.local', 'Client Paused') as c2 \gset
select tests.create_user('a1-c3@t.local', 'Client Former') as c3 \gset
select tests.create_user('a1-c4@t.local', 'Client Missed') as c4 \gset
select tests.create_user('a1-c5@t.local', 'Client Submits') as c5 \gset
select tests.create_user('a1-c6@t.local', 'Client Caps') as c6 \gset
select tests.create_user('a1-c7@t.local', 'Client Long') as c7 \gset
select tests.create_user('a1-c8@t.local', 'Client Broken') as c8 \gset
select tests.create_user('a1-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('a1-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('A1 Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('A1 Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'c1');
select tests.add_client(:'ws_a', :'c2');
select tests.add_client(:'ws_a', :'c3');
select tests.add_client(:'ws_a', :'c4');
select tests.add_client(:'ws_a', :'c5');
select tests.add_client(:'ws_a', :'c6');
select tests.add_client(:'ws_a', :'c7');
select tests.add_client(:'ws_a', :'c8');
select tests.add_client(:'ws_b', :'b1');
update public.profiles set time_zone = 'Europe/London'
where id in (:'coach_a', :'c1', :'c2', :'c3', :'c4', :'c5', :'c6', :'c7', :'c8', :'coach_b', :'b1');
select id as tpl_a from public.form_templates where workspace_id = :'ws_a' limit 1 \gset
select id as tpl_b from public.form_templates where workspace_id = :'ws_b' limit 1 \gset

-- Structure ----------------------------------------------------------------------------------------------------------
select ok((select bool_and(c.relrowsecurity) from pg_class c where c.oid in
  ('public.automation_settings'::regclass, 'public.checkin_schedules'::regclass, 'public.automation_runs'::regclass)),
  'RLS is enabled on the three tables');
select is((select count(*)::int from pg_policies where schemaname = 'public' and policyname = 'coach_two_step'
  and permissive = 'RESTRICTIVE' and tablename in ('automation_settings', 'checkin_schedules', 'automation_runs')), 3,
  'the restrictive two-step policy is on all three');
select ok(not has_table_privilege('anon', 'public.automation_settings', 'select')
  and not has_table_privilege('anon', 'public.checkin_schedules', 'select')
  and not has_table_privilege('anon', 'public.automation_runs', 'select'), 'anon reads nothing');
select ok(not has_table_privilege('authenticated', 'public.automation_settings', 'insert,update,delete')
  and not has_table_privilege('authenticated', 'public.checkin_schedules', 'insert,update,delete')
  and not has_table_privilege('authenticated', 'public.automation_runs', 'insert,update,delete'),
  'signed-in users write nothing directly');
select ok(not has_function_privilege('anon', 'public.save_automation_setting(uuid, uuid, text, boolean, jsonb, jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.save_checkin_schedule(uuid, uuid, uuid, integer, time, integer, boolean)', 'execute')
  and not has_function_privilege('anon', 'public.my_automation_nudges()', 'execute'), 'anon runs none of the functions');
select ok(not has_function_privilege('authenticated', 'private.automation_tick(timestamptz)', 'execute')
  and not has_function_privilege('service_role', 'private.automation_tick(timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'private.automation_retention()', 'execute'),
  'only the cron job runs the tick and the clean-up');
select is((select schedule from cron.job where jobname = 'automation-tick'), '1,16,31,46 * * * *', 'tick every 15 minutes, off the quarter hour');
select is((select schedule || ' ' || command from cron.job where jobname = 'automation-retention'),
  '25 3 * * * select private.automation_retention()', 'the run clean-up is a daily job of its own');
select is((select command from cron.job where jobname = 'privacy-retention'), 'select private.privacy_retention()',
  'privacy-retention is unchanged');
select ok(not exists (select 1 from pg_proc where proname = 'automation_retention' and prosrc like '%job_run_details%'),
  'the clean-up leaves pg_cron''s log to the health check');

-- Feel ---------------------------------------------------------------------------------------------------------------
insert into public.workout_logs (workspace_id, client_id, name, status, finished_at, notes) values
  (:'ws_b', :'b1', 'L1', 'completed', now(), E'Felt: Easy\nnice'),
  (:'ws_b', :'b1', 'L2', 'completed', now(), 'Felt: OK'),
  (:'ws_b', :'b1', 'L3', 'completed', now(), 'Felt: Good'),
  (:'ws_b', :'b1', 'L4', 'completed', now(), E'Felt: Hard\nheavy'),
  (:'ws_b', :'b1', 'L5', 'completed', now(), 'Felt: Max'),
  (:'ws_b', :'b1', 'L6', 'completed', now(), 'Felt: hard'),
  (:'ws_b', :'b1', 'L7', 'completed', now(), E'Just a note\nFelt: Max'),
  (:'ws_b', :'b1', 'L8', 'completed', now(), null);
select is((select feel from public.workout_logs where client_id = :'b1' and name = 'L4'), 4::smallint,
  'a new log gets its feel from the note');
update public.workout_logs set notes = 'Felt: Easy' where client_id = :'b1' and name = 'L4';
select is((select feel from public.workout_logs where client_id = :'b1' and name = 'L4'), 1::smallint,
  'an edited note updates the feel');
update public.workout_logs set notes = E'Felt: Hard\nheavy' where client_id = :'b1' and name = 'L4';
update public.workout_logs set feel = null where client_id = :'b1';
select is(private.backfill_workout_log_feel(2), 5, 'the back-fill (in batches of 2) fills the five feelings');
select is((select array_agg(feel order by name) from public.workout_logs where client_id = :'b1' and name between 'L1' and 'L5'),
  array[1, 2, 3, 4, 5]::smallint[], 'Easy..Max map to 1..5');
select is((select count(*)::int from public.workout_logs where client_id = :'b1' and name in ('L6', 'L7', 'L8') and feel is null), 3,
  'other notes (wrong case, not the first line, none) stay null');
select is(private.backfill_workout_log_feel(), 0, 'running it again changes nothing');
select is(tests.a1_err($$update public.workout_logs set feel = 6 where name = 'L1'$$), '23514:', 'feel stays within 1..5');

-- Settings -----------------------------------------------------------------------------------------------------------
insert into public.paused_clients (workspace_id, user_id) values (:'ws_a', :'c2');
select tests.act_as(:'coach_a');
select is(tests.a1_set(:'ws_a', :'c1', 'quiet_week', true, '{"days": 5, "push": true}'), 'ok', 'coach saves a client setting');
select is(tests.a1_set(:'ws_a', :'c1', 'quiet_week', true, '{"days": 6, "push": true}',
  '{"title": "  Checking in ", "body": "Anything I can help with?"}'), 'ok', 'saving again replaces it');
select is((select params ->> 'days' from public.automation_settings where client_id = :'c1' and key = 'quiet_week'), '6', 'stored');
select is((select wording ->> 'title' from public.automation_settings where client_id = :'c1' and key = 'quiet_week'),
  'Checking in', 'wording is trimmed');
select is(tests.a1_set(:'ws_a', null, 'quiet_week', false, '{}'), 'ok', 'coach saves an all-clients setting');
select is((select count(*)::int from public.automation_settings where workspace_id = :'ws_a' and key = 'quiet_week'), 2,
  'one row per client and one for all clients');
select is(tests.a1_set(:'ws_a', :'c1', 'quiet_week', true, '{"days": 2}'), '22023:out_of_range', 'days below 3 refused');
select is(tests.a1_set(:'ws_a', :'c1', 'quiet_week', true, '{"days": 15}'), '22023:out_of_range', 'days above 14 refused');
select is(tests.a1_set(:'ws_a', :'c1', 'quiet_week', true, '{"days": 5.5}'), '22023:bad_param', 'whole numbers only');
select is(tests.a1_set(:'ws_a', :'c1', 'checkin_reminder', true, '{"delay_hours": 80}'), '22023:out_of_range', 'delay above 72 refused');
select is(tests.a1_set(:'ws_a', :'c1', 'rescan', true, '{"weeks": 1}'), '22023:out_of_range', 'rescan below 2 weeks refused');
select is(tests.a1_set(:'ws_a', :'c1', 'quiet_week', true, '{"push": "yes"}'), '22023:bad_param', 'switches are booleans');
select is(tests.a1_set(:'ws_a', :'c1', 'quiet_week', true, '{"other": 1}'), '22023:bad_param', 'unknown setting refused');
select is(tests.a1_set(:'ws_a', :'c1', 'weight_alert', true, '{}'), '22023:bad_key', 'unknown automation refused');
select is(tests.a1_set(:'ws_a', :'c1', 'quiet_week', true, '{}', '{"title": "Hey", "body": "Don''t be LAZY"}'),
  '22023:banned_word', 'a banned word is refused');
select is(tests.a1_set(:'ws_a', :'c1', 'quiet_week', true, '{}', '{"title": "Hey", "body": "You gave  up?"}'),
  '22023:banned_word', 'a banned phrase is refused whatever the spacing');
select is(tests.a1_set(:'ws_a', :'c1', 'quiet_week', true, '{}', '{"title": "Hey", "body": "No excusing it"}'),
  '22023:banned_word', 'endings of a banned word are refused (excusing)');
select is(tests.a1_set(:'ws_a', :'c1', 'quiet_week', true, '{}', '{"title": "Hey", "body": "This is curing"}'),
  '22023:banned_word', 'a word ending in e also loses it (curing)');
select is(tests.a1_set(:'ws_a', :'c1', 'quiet_week', true, '{}', '{"title": "Hey", "body": "We treated it"}'),
  '22023:banned_word', 'health-claim words are refused (treated)');
select is(tests.a1_set(:'ws_a', :'c1', 'quiet_week', true, '{}', '{"title": "Hey", "body": "Is it safe   for you"}'),
  '22023:banned_word', 'a health-claim phrase is refused whatever the spacing');
select is(tests.a1_set(:'ws_a', :'c1', 'quiet_week', true, '{"days": 6, "push": true}', '{"title": "Hey", "body": "Prehab warm-up, treaty, secure"}'),
  'ok', 'other words that only contain a banned one are fine');
select is(tests.a1_set(:'ws_a', :'c1', 'quiet_week', true, '{}', '{"title": "Hey", "body": "It fail today"}'),
  '22023:banned_word', 'fail is refused');
select is(tests.a1_set(:'ws_a', :'c1', 'quiet_week', true, '{}', '{"title": "Hey", "body": "It fails today"}'),
  '22023:banned_word', 'fails is refused');
select is(tests.a1_set(:'ws_a', :'c1', 'quiet_week', true, '{}', '{"title": "Hey", "body": "It failed today"}'),
  '22023:banned_word', 'failed is refused');
select is(tests.a1_set(:'ws_a', :'c1', 'quiet_week', true, '{}', '{"title": "Hey", "body": "It failing today"}'),
  '22023:banned_word', 'failing is refused');
select is(tests.a1_set(:'ws_a', :'c1', 'quiet_week', true, '{}', '{"title": "Hey", "body": "It failure today"}'),
  '22023:banned_word', 'failure is refused');
select is(tests.a1_set(:'ws_a', :'c1', 'quiet_week', true, '{"days": 6, "push": true}', '{"title": "Hey", "body": "A failsafe failover plan"}'),
  'ok', 'failsafe and failover are fine');
select is(tests.a1_set(:'ws_a', :'c1', 'quiet_week', true, '{}', '{"title": "Hey", "body": "How is your weight?"}'),
  '22023:client_topic', 'a weight mention in client text is refused');
select is(tests.a1_set(:'ws_a', :'c1', 'missed_session', true, '{}', '{"title": "Hey", "body": "You missed it"}'),
  '22023:client_topic', 'a "missed" count in client text is refused');
select is(tests.a1_set(:'ws_a', :'c1', 'quiet_week', true, '{}', '{"title": "", "body": "x"}'), '22023:bad_wording', 'empty title refused');
select is(tests.a1_set(:'ws_a', :'c1', 'quiet_week', true, '{}', format('{"title": "a", "body": "%s"}', repeat('x', 281))),
  '22023:line_long', 'long text refused');
select is(tests.a1_set(:'ws_a', :'c2', 'quiet_week', true, '{}'), 'PT429:client_paused', 'paused client refused');
select is(tests.a1_set(:'ws_a', :'b1', 'quiet_week', true, '{}'), '42501:', 'another workspace''s client refused');
select is(tests.a1_set(:'ws_b', :'b1', 'quiet_week', true, '{}'), '42501:', 'another workspace refused');

-- Schedules
select is(tests.a1_sched(:'ws_a', :'c1', :'tpl_a', 2, '09:00', 1), 'ok', 'coach saves a weekly check-in');
select ok((select next_run_at is not null and enabled from public.checkin_schedules where client_id = :'c1'), 'it has a next run');
select is(tests.a1_sched(:'ws_a', :'c1', :'tpl_b', 2, '09:00', 1), '22023:bad_template', 'another workspace''s form refused');
select is(tests.a1_sched(:'ws_a', :'c1', :'tpl_a', 8, '09:00', 1), '22023:bad_weekday', 'weekday 8 refused');
select is(tests.a1_sched(:'ws_a', :'c1', :'tpl_a', 2, '22:00', 1), '22023:bad_time', 'quiet-hours time refused');
select is(tests.a1_sched(:'ws_a', :'c1', :'tpl_a', 2, '09:10', 1), '22023:bad_time', 'off-quarter time refused');
select is(tests.a1_sched(:'ws_a', :'c1', :'tpl_a', 2, '09:00', 5), '22023:bad_every', 'every 5 weeks refused');
select is(tests.a1_sched(:'ws_a', :'c2', :'tpl_a', 2, '09:00', 1), 'PT429:client_paused', 'paused client refused');

-- Other coach, client, anon
select tests.act_as(:'coach_b');
select is(tests.a1_set(:'ws_a', :'c1', 'quiet_week', true, '{}'), '42501:', 'other coach cannot write settings');
select is(tests.a1_sched(:'ws_a', :'c1', :'tpl_a', 2, '09:00', 1), '42501:', 'other coach cannot write schedules');
select is((select count(*)::int from public.automation_settings) + (select count(*)::int from public.checkin_schedules), 0,
  'other coach reads none of workspace A');
select tests.act_as(:'c1');
select is(tests.a1_set(:'ws_a', :'c1', 'quiet_week', true, '{}'), '42501:', 'a client cannot change automations');
select is((select count(*)::int from public.automation_settings) + (select count(*)::int from public.checkin_schedules), 0,
  'a client reads no settings or schedules, not even their own');
select tests.act_as_anon();
select is(tests.a1_err('select count(*) from public.automation_runs'), '42501:', 'anon cannot read runs');

-- The tick -----------------------------------------------------------------------------------------------------------
reset role;
select is(private.banned_word_pattern('make up for'), 'make\s+up\s+for(?:s|es|ed|ing|ings)?', 'pattern: spaces and endings');
select is(private.banned_word_pattern('cure'), '(?:cure(?:s|d|es|ed|ing|ings)?|cur(?:ed|ing|ings))', 'pattern: final e');
-- 12 Jan 2027 is a Tuesday; London is on UTC in January.
\set t1 '2027-01-12 09:05:00+00'
-- Schedules due now: c1 (current), c2 (paused), c3 (about to leave), c5 (submits early).
insert into public.checkin_schedules (workspace_id, client_id, template_id, weekday, local_time, every_weeks, enabled, next_run_at)
values (:'ws_a', :'c2', :'tpl_a', 2, '09:00', 1, true, '2027-01-12 09:00+00'),
       (:'ws_a', :'c3', :'tpl_a', 2, '09:00', 1, true, '2027-01-12 09:00+00'),
       (:'ws_a', :'c5', :'tpl_a', 2, '09:00', 2, true, '2027-01-12 09:00+00');
update public.checkin_schedules set next_run_at = '2027-01-12 09:00+00' where client_id = :'c1';
-- c3 leaves the workspace but kept a setting row (written before they left).
insert into public.automation_settings (workspace_id, client_id, key, enabled) values (:'ws_a', :'c3', 'quiet_week', true);
delete from public.workspace_members where workspace_id = :'ws_a' and user_id = :'c3';
insert into public.automation_settings (workspace_id, client_id, key, enabled, params) values
  (:'ws_a', :'c1', 'checkin_reminder', true, '{"delay_hours": 12}'),
  (:'ws_a', :'c5', 'checkin_reminder', true, '{"delay_hours": 12}'),
  (:'ws_a', :'c4', 'missed_session', true, '{"push": true}'),
  (:'ws_a', :'c5', 'missed_session', true, '{"push": true}'),
  (:'ws_a', :'c2', 'quiet_week', true, '{"push": true}');
-- c4 has yesterday's workout not done; c5 did theirs.
insert into public.workouts (workspace_id, client_id, scheduled_on, name) values
  (:'ws_a', :'c4', '2027-01-11', 'Upper A'), (:'ws_a', :'c5', '2027-01-11', 'Lower B');
insert into public.workout_logs (workspace_id, client_id, workout_id, name, status, finished_at)
select :'ws_a', :'c5', w.id, w.name, 'completed', '2027-01-11 18:00+00' from public.workouts w where w.client_id = :'c5';

select is(private.automation_tick(:'t1') ->> 'checkins', '2', 'two check-ins go out (c1, c5)');
select is((select count(*)::int from public.client_forms where client_id = :'c1' and template_id = :'tpl_a'), 1, 'c1 gets the form');
select is((select status || ':' || pushed from public.automation_runs where client_id = :'c1' and key = 'checkin'), 'delivered:true',
  'c1 check-in recorded as delivered');
select is((select count(*)::int from public.push_outbox where user_id = :'c1' and type = 'checkin_sent'), 1, 'c1 push queued');
select is((select next_run_at from public.checkin_schedules where client_id = :'c1'), '2027-01-19 09:00+00'::timestamptz,
  'next weekly run is a week later');
select is((select next_run_at from public.checkin_schedules where client_id = :'c5'), '2027-01-26 09:00+00'::timestamptz,
  'every 2 weeks skips a week');
select is((select status || ':' || reason from public.automation_runs where client_id = :'c2' and key = 'checkin'), 'skipped:paused',
  'paused client: skipped');
select is((select count(*)::int from public.client_forms where client_id in (:'c2', :'c3'))
  + (select count(*)::int from public.push_outbox where user_id in (:'c2', :'c3')), 0, 'paused and former clients get no form or push');
select is((select status || ':' || reason from public.automation_runs where client_id = :'c3' and key = 'checkin'),
  'skipped:not_client', 'former client: skipped');
select ok((select not enabled and next_run_at is null from public.checkin_schedules where client_id = :'c3'),
  'a former client''s check-in is switched off');
select is((select count(*)::int from public.automation_runs where client_id = :'c3' and key = 'quiet_week'), 0,
  'former client gets no nudge');
select is((select status || ':' || reason from public.automation_runs where client_id = :'c2' and key = 'quiet_week'),
  'skipped:paused', 'paused client gets no nudge');
-- c1 has quiet_week on (joined long before t1, nothing logged) but already had a push today.
select is((select status || ':' || reason || ':' || pushed from public.automation_runs where client_id = :'c1' and key = 'quiet_week'),
  'done:cap:false', 'second automation push the same day is capped (card only)');
select is((select status || ':' || pushed from public.automation_runs where client_id = :'c4' and key = 'missed_session'),
  'delivered:true', 'missed session nudge for c4');
select is((select body from public.automation_runs where client_id = :'c4' and key = 'missed_session'),
  'Yesterday''s Upper A is still waiting. Want to move it?', 'the nudge names the workout');
select is((select count(*)::int from public.automation_runs where client_id = :'c5' and key = 'missed_session'), 0,
  'no nudge when yesterday''s workout was done');

-- Dedupe
select is(private.automation_tick(:'t1') ->> 'nudges', '0', 'a second tick at the same time sends nothing');
select is((select count(*)::int from public.automation_runs where workspace_id = :'ws_a'), 7, 'and adds no runs');
select is((select count(*)::int from public.client_forms where client_id = :'c1'), 1, 'and no second form');

-- Reminders: c5 submits first; c1 does not. 21:30 is quiet hours, 08:15 next day is not.
update public.client_forms set status = 'submitted', submitted_at = now() where client_id = :'c5';
select is(private.automation_tick('2027-01-12 21:30+00') ->> 'reminders', '0', 'no reminder in quiet hours');
select is(private.automation_tick('2027-01-13 08:15+00') ->> 'reminders', '1', 'the reminder goes out after quiet hours');
select is((select count(*)::int from public.push_outbox where user_id = :'c1' and type = 'checkin_reminder'), 1, 'c1 reminder queued');
select is((select status || ':' || reason from public.automation_runs where client_id = :'c5' and key = 'checkin_reminder'),
  'cancelled:submitted', 'c5 reminder cancelled: already submitted');
select is((select count(*)::int from public.push_outbox where user_id = :'c5' and type = 'checkin_reminder'), 0, 'c5 gets no reminder');
-- c1 submits while the reminder is still waiting to be sent: it is taken back.
update public.client_forms set status = 'submitted', submitted_at = now() where client_id = :'c1';
select is((select count(*)::int from public.push_outbox where user_id = :'c1' and type = 'checkin_reminder'), 0,
  'submitting takes back the waiting reminder');
select is((select status from public.automation_runs where client_id = :'c1' and key = 'checkin_reminder'), 'cancelled',
  'and marks it cancelled');

-- c4 gets a check-in, then the coach deletes the form before the push goes: the push is taken back, the run cancelled.
insert into public.checkin_schedules (workspace_id, client_id, template_id, weekday, local_time, every_weeks, enabled, next_run_at)
values (:'ws_a', :'c4', :'tpl_a', 4, '09:00', 1, true, '2027-01-14 09:00+00');
select is(private.automation_tick('2027-01-14 09:05+00') ->> 'checkins', '1', 'c4 check-in goes out');
select is((select count(*)::int from public.push_outbox where user_id = :'c4' and type = 'checkin_sent'), 1, 'c4 push queued');
delete from public.client_forms where client_id = :'c4';
select is((select count(*)::int from public.push_outbox where user_id = :'c4' and type = 'checkin_sent'), 0,
  'deleting the form takes back its push');
select is((select status || ':' || coalesce(form_id::text, 'null') from public.automation_runs where client_id = :'c4' and key = 'checkin'),
  'cancelled:null', 'and marks the run cancelled');

-- One bad row never stops the tick (audit M1). c7: custom text with {workout} four times and a 100-character name
-- (over 400 once filled in) is cut to fit. c8: every run insert fails (a test-only trigger): the others still go out.
insert into public.automation_settings (workspace_id, client_id, key, enabled, wording) values
  (:'ws_a', :'c7', 'missed_session', true, '{"title": "Hey", "body": "{workout} {workout} {workout} {workout}"}'),
  (:'ws_a', :'c8', 'missed_session', true, '{}');
insert into public.workouts (workspace_id, client_id, scheduled_on, name) values
  (:'ws_a', :'c4', '2027-01-18', 'Upper B'), (:'ws_a', :'c7', '2027-01-18', repeat('W', 100)),
  (:'ws_a', :'c8', '2027-01-18', 'Legs');
create function tests.a1_break() returns trigger language plpgsql as $$
begin
  if new.client_id = current_setting('tests.a1_broken')::uuid then
    raise exception 'test: broken row';
  end if;
  return new;
end;
$$;
select set_config('tests.a1_broken', :'c8', true);
create trigger a1_break before insert on public.automation_runs for each row execute function tests.a1_break();
select is(private.automation_tick('2027-01-19 09:05+00') ->> 'errors', '1', 'a failing client is counted, not fatal');
select ok((select char_length(body) <= 400 and status = 'done' from public.automation_runs
           where client_id = :'c7' and key = 'missed_session'), 'an over-long filled-in text is cut to fit');
select is((select status from public.automation_runs where client_id = :'c4' and dedupe_key like 'missed_session:%:2027-01-18'),
  'delivered', 'other clients still get theirs in the same tick');
select is((select count(*)::int from public.automation_runs where client_id = :'c8'), 0,
  'the broken client is skipped (its error row fails too here, and is best effort)');
drop trigger a1_break on public.automation_runs;
select is(private.automation_tick('2027-01-19 09:20+00') ->> 'errors', '0', 'once fixed, the next tick runs clean');
select ok(exists (select 1 from public.automation_runs where client_id = :'c8' and key = 'missed_session'),
  'and sends the broken client''s nudge');

-- Caps over a week and quiet hours, directly
insert into public.automation_runs (workspace_id, client_id, key, dedupe_key, status, pushed, created_at) values
  (:'ws_a', :'c6', 'quiet_week', 'cap-test-1', 'delivered', true, '2027-01-08 09:05+00'),
  (:'ws_a', :'c6', 'quiet_week', 'cap-test-2', 'delivered', true, '2027-01-09 09:05+00');
select is(private.automation_push_block(:'c6', 'Europe/London', :'t1'), null, 'two pushes this week: a third may go');
insert into public.automation_runs (workspace_id, client_id, key, dedupe_key, status, pushed, created_at) values
  (:'ws_a', :'c6', 'quiet_week', 'cap-test-3', 'delivered', true, '2027-01-10 09:05+00');
select is(private.automation_push_block(:'c6', 'Europe/London', :'t1'), 'cap', 'three in 7 days: capped');
select is(private.automation_push_block(:'c4', 'Europe/London', '2027-01-20 07:59+00'), 'quiet_hours', 'before 8:00 is quiet');

-- Client read and cross-workspace
select tests.act_as(:'c1');
select is((select count(*)::int from public.automation_runs), 0, 'a client reads no runs');
select is((select string_agg(key, ',') from public.my_automation_nudges()), 'quiet_week', 'a client sees their own nudges only');
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.automation_runs), 0, 'other coach reads no runs of workspace A');

-- Retention
reset role;
insert into public.automation_runs (workspace_id, client_id, key, dedupe_key, status, created_at) values
  (:'ws_a', :'c6', 'rescan', 'old-run', 'done', now() - interval '91 days');
select is(private.automation_retention(), 1, 'runs older than 90 days are deleted');
select ok(exists (select 1 from public.automation_runs where dedupe_key = 'cap-test-1'), 'newer runs stay');

select * from finish();
rollback;
