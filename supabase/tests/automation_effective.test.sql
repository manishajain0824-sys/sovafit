-- 20261218950000_automation_effective_inherit: per-field inherit, UTC for clients with no time zone, check-in push exempt
-- from the push caps; access still fails across workspaces and clients for every function it changes.
begin;
select plan(36);

create function tests.ae_err(p_sql text) returns text language plpgsql as $$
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
create function tests.ae_set(p_ws uuid, p_client uuid, p_key text, p_enabled boolean, p_params text,
  p_wording text default '{}') returns text language sql as $$
  select tests.ae_err(format('select public.save_automation_setting(%L, %L, %L, %L, %L::jsonb, %L::jsonb)',
    p_ws, p_client, p_key, p_enabled, p_params, p_wording));
$$;
create function tests.ae_sched(p_ws uuid, p_client uuid, p_template uuid) returns text language sql as $$
  select tests.ae_err(format('select public.save_checkin_schedule(%L, %L, %L, 2, ''09:00''::time, 1, true)',
    p_ws, p_client, p_template));
$$;
grant execute on function tests.ae_err(text), tests.ae_set(uuid, uuid, text, boolean, text, text),
  tests.ae_sched(uuid, uuid, uuid) to anon, authenticated;

select tests.create_user('ae-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('ae-c1@t.local', 'Client One') as c1 \gset
select tests.create_user('ae-c2@t.local', 'Client Two') as c2 \gset
select tests.create_user('ae-c3@t.local', 'Client Three') as c3 \gset
select tests.create_user('ae-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('ae-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('AE Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('AE Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'c1');
select tests.add_client(:'ws_a', :'c2');
select tests.add_client(:'ws_a', :'c3');
select tests.add_client(:'ws_b', :'b1');
-- Nobody in workspace A has a zone set (profiles hold 'UTC' by default, which client_zone treats as none): UTC. Workspace B has one.
update public.profiles set time_zone = 'UTC' where id in (:'coach_a', :'c1', :'c2', :'c3');
update public.profiles set time_zone = 'Europe/London' where id in (:'coach_b', :'b1');
select id as tpl_a from public.form_templates where workspace_id = :'ws_a' limit 1 \gset

-- Access to the functions this migration changes or adds -------------------------------------------------------------
select ok(not has_function_privilege('anon', 'private.automation_effective(uuid, uuid, text)', 'execute')
  and not has_function_privilege('authenticated', 'private.automation_effective(uuid, uuid, text)', 'execute'),
  'automation_effective is not callable by anon or signed-in users');
select ok(not has_function_privilege('authenticated', 'private.automation_set_fields(jsonb)', 'execute')
  and not has_function_privilege('anon', 'private.automation_set_fields(jsonb)', 'execute'), 'set_fields is private');
select ok(not has_function_privilege('authenticated',
  'private.automation_record(uuid, uuid, text, text, text, timestamptz, boolean, text, jsonb, jsonb, uuid, uuid, text)', 'execute')
  and not has_function_privilege('authenticated', 'private.automation_tick(timestamptz)', 'execute'),
  'automation_record and the tick are not callable by signed-in users');
select ok(not has_function_privilege('anon', 'public.save_checkin_schedule(uuid, uuid, uuid, integer, time, integer, boolean)', 'execute')
  and has_function_privilege('authenticated', 'public.save_checkin_schedule(uuid, uuid, uuid, integer, time, integer, boolean)', 'execute'),
  'save_checkin_schedule grants are unchanged');
select ok((select bool_and(p.prosecdef = (p.proname = 'save_checkin_schedule') and p.proconfig = array['search_path=""'])
           from pg_proc p where p.proname in ('save_checkin_schedule', 'automation_effective', 'automation_record',
             'automation_tick', 'automation_set_fields') and p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)),
  'search_path stays empty; only save_checkin_schedule is security definer');

-- Inherit ------------------------------------------------------------------------------------------------------------
select is((select enabled::text || params::text || wording::text from private.automation_effective(:'ws_a', :'c1', 'quiet_week')),
  'false{"days": 5, "push": false}{}', 'no rows: off, built-in numbers, built-in text');
select tests.act_as(:'coach_a');
select is(tests.ae_set(:'ws_a', null, 'quiet_week', true, '{"days": 7, "push": true}',
  '{"title": "All title", "body": "All body"}'), 'ok', 'coach saves the all-clients row');
select is(tests.ae_set(:'ws_a', :'c1', 'quiet_week', true, '{}', '{}'), 'ok', 'coach turns one client on with nothing else');
reset role;
select is((select params::text || wording::text from private.automation_effective(:'ws_a', :'c1', 'quiet_week')),
  '{"days": 7, "push": true}{"body": "All body", "title": "All title"}',
  'a bare client row inherits the all-clients numbers and wording');
select is((select params::text || wording::text from private.automation_effective(:'ws_a', :'c2', 'quiet_week')),
  '{"days": 7, "push": true}{"body": "All body", "title": "All title"}', 'a client with no row follows the all-clients row');
select tests.act_as(:'coach_a');
select is(tests.ae_set(:'ws_a', :'c1', 'quiet_week', true, '{"days": 3}',
  '{"title": "Own title", "body": "Own body"}'), 'ok', 'client sets some fields');
reset role;
select is((select params::text || wording::text from private.automation_effective(:'ws_a', :'c1', 'quiet_week')),
  '{"days": 3, "push": true}{"body": "Own body", "title": "Own title"}', 'only the fields the client row sets are overridden');
-- a later edit to the all-clients row reaches a client who did not override that field
update public.automation_settings set params = '{"days": 9, "push": false}'
where workspace_id = :'ws_a' and client_id is null and key = 'quiet_week';
select is((select params::text from private.automation_effective(:'ws_a', :'c1', 'quiet_week')), '{"days": 3, "push": false}',
  'all-clients edits reach un-overridden fields');
update public.automation_settings set wording = '{"title": "", "body": null}'
where workspace_id = :'ws_a' and client_id = :'c1' and key = 'quiet_week';
select is((select wording::text from private.automation_effective(:'ws_a', :'c1', 'quiet_week')),
  '{"body": "All body", "title": "All title"}', 'empty text means inherit');
update public.automation_settings set enabled = false where workspace_id = :'ws_a' and client_id = :'c1' and key = 'quiet_week';
select is((select enabled from private.automation_effective(:'ws_a', :'c1', 'quiet_week')), false,
  'a client row set off beats an all-clients row set on');
select is((select enabled::text from private.automation_effective(:'ws_a', :'c2', 'quiet_week')), 'true', 'others stay on');
select is((select enabled::text || params::text || wording::text from private.automation_effective(:'ws_a', :'c1', 'rescan')),
  'false{"push": false, "weeks": 4}{}', 'another key is untouched');
-- cross-workspace: workspace B's rows never reach workspace A, and A's never reach B
insert into public.automation_settings (workspace_id, client_id, key, enabled, wording)
values (:'ws_b', null, 'rescan', true, '{"title": "B secret"}');
select is((select enabled::text || wording::text from private.automation_effective(:'ws_a', :'c1', 'rescan')), 'false{}',
  'another workspace''s all-clients row does not apply');
select is((select enabled::text from private.automation_effective(:'ws_b', :'b1', 'quiet_week')), 'false',
  'workspace A''s rows do not apply to workspace B');
select is((select enabled::text from private.automation_effective(:'ws_a', :'b1', 'rescan')), 'false',
  'a client of another workspace gets nothing from this workspace''s rows');

-- Writes and reads still fail across workspaces and clients -----------------------------------------------------------
select tests.act_as(:'coach_b');
select is(tests.ae_set(:'ws_a', :'c1', 'quiet_week', true, '{}'), '42501:', 'other coach cannot write workspace A settings');
select is(tests.ae_sched(:'ws_a', :'c1', :'tpl_a'), '42501:', 'other coach cannot write workspace A check-ins');
select is((select count(*)::int from public.automation_settings where workspace_id = :'ws_a'), 0,
  'other coach reads none of workspace A settings');
select tests.act_as(:'c1');
select is(tests.ae_sched(:'ws_a', :'c1', :'tpl_a'), '42501:', 'a client cannot set their own check-in');
select is((select count(*)::int from public.automation_settings), 0, 'a client reads no settings');

-- No time zone: UTC --------------------------------------------------------------------------------------------------
select tests.act_as(:'coach_a');
select is(tests.ae_sched(:'ws_a', :'c1', :'tpl_a'), 'ok', 'check-in saves for a client with no time zone (no 55000)');
select is(tests.ae_set(:'ws_a', null, 'missed_session', true, '{}'), 'ok', 'missed-session on for all clients');
reset role;
update public.automation_settings set enabled = false where workspace_id = :'ws_a' and key = 'quiet_week';
select ok((select enabled and next_run_at is not null from public.checkin_schedules where client_id = :'c1'), 'it has a next run');
update public.checkin_schedules set next_run_at = '2027-01-12 09:00+00' where client_id = :'c1';
insert into public.workouts (workspace_id, client_id, scheduled_on, name) values (:'ws_a', :'c3', '2027-01-12', 'Upper A');
select is(private.automation_tick('2027-01-12 09:05+00') ->> 'checkins', '1', 'the no-zone client''s check-in goes out');
select is((select status from public.automation_runs where client_id = :'c1' and key = 'checkin'), 'delivered',
  'it is delivered, not skipped as no_zone');
select is((select next_run_at from public.checkin_schedules where client_id = :'c1'), '2027-01-19 09:00+00'::timestamptz,
  'next run is 09:00 UTC a week on');
select is(private.automation_tick('2027-01-13 09:05+00') ->> 'nudges', '1', 'the no-zone client gets their 09:00 UTC nudge');
select is((select status from public.automation_runs where client_id = :'c3' and key = 'missed_session'), 'done',
  'missed-session nudge recorded for the no-zone client');

-- Check-in push exempt from the caps; nudge push is not -------------------------------------------------------------
insert into public.automation_runs (workspace_id, client_id, key, dedupe_key, status, pushed, created_at) values
  (:'ws_a', :'c2', 'quiet_week', 'ae-earlier', 'delivered', true, '2027-01-20 09:00+00');
select private.automation_record(:'ws_a', :'c2', 'quiet_week', 'ae-nudge', 'UTC', '2027-01-20 10:00+00', true, 'nudge',
  '{"title": "t", "body": "b"}', '{}');
select is((select reason || ':' || pushed from public.automation_runs where dedupe_key = 'ae-nudge'), 'cap:false',
  'a second nudge push the same day is capped');
select private.automation_record(:'ws_a', :'c2', 'checkin', 'ae-checkin', 'UTC', '2027-01-20 10:00+00', true, 'checkin_sent',
  '{"title": "t", "body": "b"}', jsonb_build_object('actorName', 'Coach', 'formId', gen_random_uuid()));
select is((select status || ':' || pushed || ':' || coalesce(reason, 'none') from public.automation_runs where dedupe_key = 'ae-checkin'),
  'delivered:true:none', 'the check-in push still goes the same day');
select private.automation_record(:'ws_a', :'c2', 'checkin', 'ae-checkin-quiet', 'UTC', '2027-01-20 21:30+00', true, 'checkin_sent',
  '{"title": "t", "body": "b"}', jsonb_build_object('actorName', 'Coach', 'formId', gen_random_uuid()));
select is((select reason || ':' || pushed from public.automation_runs where dedupe_key = 'ae-checkin-quiet'), 'quiet_hours:false',
  'quiet hours still hold the check-in push');

select * from finish();
rollback;
