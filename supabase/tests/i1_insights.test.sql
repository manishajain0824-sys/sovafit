-- Ecosystem I1 (20261219100000_i1_insights): insights and weekly drafts access (cross-workspace and cross-client),
-- the system writes (service role only, dedupe, rules off by default), the coach actions, the weekly draft is never
-- sent by the system, the bell kinds, the dispatcher and the jobs.
begin;
select plan(124);

create function tests.i1_err(p_sql text) returns text language plpgsql as $$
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
-- The Edge Function's role: service_role with no signed-in user.
create function tests.i1_as_service() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  set local role service_role;
end;
$$;
grant execute on function tests.i1_err(text), tests.i1_as_service() to anon, authenticated, service_role;
grant usage on schema tests to service_role;

select tests.create_user('i1-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('i1-c1@t.local', 'Client One') as c1 \gset
select tests.create_user('i1-c2@t.local', 'Client Paused') as c2 \gset
select tests.create_user('i1-c3@t.local', 'Client Three') as c3 \gset
select tests.create_user('i1-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('i1-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('I1 Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('I1 Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'c1');
select tests.add_client(:'ws_a', :'c2');
select tests.add_client(:'ws_a', :'c3');
select tests.add_client(:'ws_b', :'b1');
update public.profiles set time_zone = 'Europe/London'
where id in (:'coach_a', :'c1', :'c2', :'c3', :'coach_b', :'b1');

-- Structure ----------------------------------------------------------------------------------------------------------
select ok((select bool_and(c.relrowsecurity) from pg_class c where c.oid in
  ('public.client_insights'::regclass, 'public.client_weekly_drafts'::regclass)), 'RLS is on for both tables');
select is((select count(*)::int from pg_policies where schemaname = 'public' and policyname = 'coach_two_step'
  and permissive = 'RESTRICTIVE' and tablename in ('client_insights', 'client_weekly_drafts')), 2,
  'the restrictive two-step policy is on both');
select ok(not has_table_privilege('anon', 'public.client_insights', 'select')
  and not has_table_privilege('anon', 'public.client_weekly_drafts', 'select'), 'anon reads nothing');
select ok(not has_table_privilege('authenticated', 'public.client_insights', 'insert,update,delete')
  and not has_table_privilege('authenticated', 'public.client_weekly_drafts', 'insert,update,delete'),
  'signed-in users write nothing directly');
select ok(not has_table_privilege('service_role', 'public.client_insights', 'insert,update,delete')
  and not has_table_privilege('service_role', 'public.client_weekly_drafts', 'insert,update,delete'),
  'the service role writes only through the functions');
select ok(not has_function_privilege('authenticated', 'public.upsert_client_insights(uuid, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.save_weekly_drafts(uuid, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.insights_clients(uuid, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.insights_inputs(uuid, uuid[], date, date)', 'execute')
  and not has_function_privilege('anon', 'public.upsert_client_insights(uuid, jsonb)', 'execute'),
  'signed-in users and anon run none of the system functions');
select ok(has_function_privilege('service_role', 'public.upsert_client_insights(uuid, jsonb)', 'execute')
  and has_function_privilege('service_role', 'public.save_weekly_drafts(uuid, jsonb)', 'execute')
  and has_function_privilege('service_role', 'public.insights_clients(uuid, text)', 'execute')
  and has_function_privilege('service_role', 'public.insights_inputs(uuid, uuid[], date, date)', 'execute'),
  'the service role runs the system functions');
select ok(not has_function_privilege('anon', 'public.act_on_insight(uuid, text, text)', 'execute')
  and not has_function_privilege('anon', 'public.act_on_weekly_draft(uuid, text, text)', 'execute')
  and has_function_privilege('authenticated', 'public.act_on_insight(uuid, text, text)', 'execute')
  and has_function_privilege('authenticated', 'public.act_on_weekly_draft(uuid, text, text)', 'execute'),
  'coach actions: signed-in only');
select ok(not has_function_privilege('authenticated', 'public.insights_dispatch(text, timestamptz)', 'execute')
  and not has_function_privilege('service_role', 'public.insights_dispatch(text, timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'private.insights_retention()', 'execute')
  and not has_function_privilege('service_role', 'private.insights_retention()', 'execute'),
  'only pg_cron runs the dispatcher and the clean-up');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where p.proname in ('insights_clients', 'insights_inputs', 'upsert_client_insights', 'save_weekly_drafts',
    'act_on_insight', 'act_on_weekly_draft', 'insights_dispatch')
    and n.nspname = 'public' and p.prosecdef and p.proconfig @> array['search_path=""']), 7,
  'the seven public functions are security definer with an empty search_path');
select results_eq($$select jobname::text, schedule::text, command::text from cron.job
  where jobname like 'insights-%' order by jobname$$,
  $$values ('insights-nightly'::text, '33 2 * * *'::text, 'select public.insights_dispatch(''nightly'')'::text),
           ('insights-retention', '29 3 * * *', 'select private.insights_retention()'),
           ('insights-weekly-draft', '47 * * * 0,1', 'select public.insights_dispatch(''draft'')')$$,
  'nightly, weekly-draft and clean-up jobs');

-- Dispatcher with nothing switched on: no call, no secrets needed.
select is(public.insights_dispatch('nightly'), 0, 'nothing on: the nightly dispatch makes no call');
select is(public.insights_dispatch('draft'), 0, 'nothing on: the draft dispatch makes no call');
select is(tests.i1_err($$select public.insights_dispatch('bogus')$$), '22023:', 'dispatch refuses an unknown job');

-- Settings: the I1 rules are automations, off by default ------------------------------------------------------------
insert into public.paused_clients (workspace_id, user_id) values (:'ws_a', :'c2');
select tests.act_as(:'coach_a');
select is(tests.i1_err(format($$select public.save_automation_setting(%L, null, 'protein_under', true, '{}')$$, :'ws_a')),
  'ok', 'a coach switches protein_under on for all clients');
select is(tests.i1_err(format($$select public.save_automation_setting(%L, null, 'weekday_misses', true, '{"misses": 5, "window": 4}')$$, :'ws_a')),
  '22023:out_of_range', 'misses cannot be more than the window');
select is(tests.i1_err(format($$select public.save_automation_setting(%L, null, 'weekday_misses', true, '{"misses": 6}')$$, :'ws_a')),
  '22023:out_of_range', 'misses is bounded');
select is(tests.i1_err(format($$select public.save_automation_setting(%L, null, 'sleep_shift', true, '{"hours": 1.5}')$$, :'ws_a')),
  '22023:bad_param', 'whole numbers only');
select is(tests.i1_err(format($$select public.save_automation_setting(%L, null, 'new_scan', true, '{"x": 1}')$$, :'ws_a')),
  '22023:bad_param', 'on/off rules take no numbers');
select is(tests.i1_err(format($$select public.save_automation_setting(%L, %L, 'checkin_draft', true, '{}')$$, :'ws_a', :'c1')),
  'ok', 'the weekly draft on for client one only');
select is(tests.i1_err(format($$select public.save_automation_setting(%L, null, 'rescan', true, '{"weeks": 6}')$$, :'ws_a')),
  'ok', 'A1 keys still save');
reset role;
select tests.act_as(:'coach_b');
select is(tests.i1_err(format($$select public.save_automation_setting(%L, null, 'protein_under', true, '{}')$$, :'ws_a')),
  '42501:', 'another workspace''s coach cannot switch rules on');
reset role;

-- System reads (service role) ----------------------------------------------------------------------------------------
select tests.i1_as_service();
select set_eq(format($$select c ->> 'client_id' from jsonb_array_elements(public.insights_clients(%L, 'nightly') -> 'clients') c$$, :'ws_a'),
  array[:'c1', :'c3']::text[], 'nightly clients: current, not paused, with a rule on');
select is((public.insights_clients(:'ws_a', 'nightly') -> 'clients' -> 0 -> 'rules' -> 'protein_under'),
  '{"pct": 80, "days": 4, "client_card": false}'::jsonb, 'rules come with their effective numbers');
select is((public.insights_clients(:'ws_a', 'nightly') -> 'clients' -> 0 -> 'rules') ? 'checkin_draft', false,
  'the nightly job does not get the draft');
select set_eq(format($$select c ->> 'client_id' from jsonb_array_elements(public.insights_clients(%L, 'draft') -> 'clients') c$$, :'ws_a'),
  array[:'c1']::text[], 'draft clients: only those with the draft on');
select is(jsonb_array_length(public.insights_clients(:'ws_b', 'nightly') -> 'clients'), 0, 'workspace B has nothing on');
select is(jsonb_array_length(public.insights_inputs(:'ws_a', array[:'c1', :'b1']::uuid[], current_date - 63, current_date)), 1,
  'inputs: another workspace''s client is left out');
select is(tests.i1_err(format($$select public.insights_inputs(%L, array[%L]::uuid[], current_date - 80, current_date)$$, :'ws_a', :'c1')),
  '22023:', 'inputs: at most 70 days');
reset role;

-- System writes: upsert and dedupe ----------------------------------------------------------------------------------
create temp table i1_item as select jsonb_build_object('client_id', :'c1', 'rule_key', 'protein_under',
  'period_key', 'current', 'period_start', current_date - 7, 'period_end', current_date - 1, 'sufficiency', 'enough',
  'severity', 4, 'title', 'Protein under target',
  'summary', 'Protein was under 80% of target on 4 of the last 6 logged days.', 'evidence', '{"under": 4, "logged": 6}'::jsonb) as j;
grant select on i1_item to service_role, authenticated;

select tests.act_as(:'coach_a');
select is(tests.i1_err(format($$select public.upsert_client_insights(%L, %L)$$, :'ws_a', jsonb_build_array((select j from i1_item)))),
  '42501:', 'a coach cannot write insights');
reset role;
-- Even with the grant, a signed-in caller is refused (definer guard).
select set_config('request.jwt.claims', json_build_object('sub', :'coach_a', 'role', 'authenticated')::text, true);
select is(tests.i1_err(format($$select public.upsert_client_insights(%L, '[]')$$, :'ws_a')), '42501:',
  'the system write refuses any signed-in user');
select set_config('request.jwt.claims', '', true);

select tests.i1_as_service();
select is(public.upsert_client_insights(:'ws_a', jsonb_build_array((select j from i1_item))),
  '{"inserted": 1, "updated": 0, "unchanged": 0, "skipped": 0, "errors": 0}'::jsonb, 'first run inserts');
select is(public.upsert_client_insights(:'ws_a', jsonb_build_array((select j from i1_item))),
  '{"inserted": 0, "updated": 0, "unchanged": 1, "skipped": 0, "errors": 0}'::jsonb, 'second run: no new row (dedupe)');
select is(public.upsert_client_insights(:'ws_a', jsonb_build_array((select j || '{"severity": 5, "summary": "Now 5 of 7."}' from i1_item))),
  '{"inserted": 0, "updated": 1, "unchanged": 0, "skipped": 0, "errors": 0}'::jsonb, 'a worse value updates the open row');
select is(public.upsert_client_insights(:'ws_a', jsonb_build_array(
    (select j || jsonb_build_object('client_id', :'c2') from i1_item),
    (select j || jsonb_build_object('client_id', :'b1') from i1_item),
    (select j || '{"rule_key": "sleep_shift"}' from i1_item),
    (select j || '{"rule_key": "checkin_draft"}' from i1_item),
    (select j || jsonb_build_object('client_id', :'c3', 'title', repeat('x', 81)) from i1_item),
    (select j || jsonb_build_object('client_id', :'c3', 'period_key', 'other') from i1_item))),
  '{"inserted": 1, "updated": 0, "unchanged": 0, "skipped": 4, "errors": 1}'::jsonb,
  'paused, other workspace, rule off and unknown rule are skipped; a bad item fails alone');
reset role;

select is((select count(*)::int from public.client_insights where workspace_id = :'ws_a' and client_id = :'c1'), 1,
  'one open row for client one');
select is((select severity || ' ' || times_updated || ' ' || status || ' ' || summary from public.client_insights
  where workspace_id = :'ws_a' and client_id = :'c1'), '5 1 new Now 5 of 7.', 'the update kept the row and counted it');
select is((select category from public.client_insights where client_id = :'c1'), 'nutrition', 'category comes from the rule');
select id as ins1 from public.client_insights where client_id = :'c1' \gset
select id as ins3 from public.client_insights where client_id = :'c3' \gset
select is((select count(*)::int from public.coach_notifications where recipient_id = :'coach_a' and kind = 'insight'
  and insight_id = :'ins1' and read_at is null), 1, 'one unread bell line for the insight, even after the update');
select is((select count(*)::int from public.coach_notifications where client_id = :'b1' or recipient_id = :'coach_b'), 0,
  'no bell lines in workspace B');
select is(tests.i1_err(format($$insert into public.coach_notifications (workspace_id, recipient_id, client_id, kind)
  values (%L, %L, %L, 'insight')$$, :'ws_a', :'coach_a', :'c1')), '23514:', 'an insight bell line needs its insight');
select is(tests.i1_err(format($$insert into public.coach_notifications (workspace_id, recipient_id, client_id, kind, insight_id, metric_key, value)
  values (%L, %L, %L, 'insight', %L, 'weight_kg', 1)$$, :'ws_a', :'coach_a', :'c1', :'ins1')), '23514:',
  'an insight bell line carries nothing else');
select is(tests.i1_err(format($$update public.client_insights set status = 'resolved' where id = %L$$, :'ins1')), '23514:',
  'closed needs resolved_at');

-- RLS: cross-workspace and cross-client --------------------------------------------------------------------------------
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.client_insights), 2, 'coach A reads the insights of workspace A');
select is((select count(*)::int from public.coach_notifications where kind = 'insight'), 2, 'coach A sees the bell lines');
reset role;
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.client_insights), 0, 'coach B reads none of workspace A');
select is((select count(*)::int from public.coach_notifications where kind = 'insight'), 0, 'coach B sees no bell lines');
reset role;
select tests.act_as(:'c1');
select is((select count(*)::int from public.client_insights), 0, 'a client never reads insights, not even their own');
reset role;
select tests.act_as(:'c3');
select is((select count(*)::int from public.client_insights where client_id = :'c1'), 0, 'nor another client''s');
reset role;
select tests.act_as(:'b1');
select is((select count(*)::int from public.client_insights), 0, 'nor a client of another workspace');
reset role;
select tests.act_as_anon();
select is(tests.i1_err('select count(*) from public.client_insights'), '42501:', 'anon cannot read insights');
reset role;

-- Coach actions ----------------------------------------------------------------------------------------------------------
select tests.act_as(:'coach_b');
select is(tests.i1_err(format($$select public.act_on_insight(%L, 'reviewed')$$, :'ins1')), '42501:', 'coach B cannot act');
reset role;
select tests.act_as(:'c1');
select is(tests.i1_err(format($$select public.act_on_insight(%L, 'dismiss')$$, :'ins1')), '42501:', 'the client cannot act');
reset role;
select tests.act_as_anon();
select is(tests.i1_err(format($$select public.act_on_insight(%L, 'dismiss')$$, :'ins1')), '42501:', 'anon cannot act');
reset role;
select tests.act_as(:'coach_a');
select is(tests.i1_err(format($$select public.act_on_insight(%L, 'reviewed')$$, gen_random_uuid())), '42501:',
  'an unknown id reads as not allowed');
select is(tests.i1_err(format($$select public.act_on_insight(%L, 'delete')$$, :'ins1')), '22023:bad_action', 'unknown action');
select is(public.act_on_insight(:'ins1', 'message'), 'reviewed', 'Message marks a new insight reviewed');
select is(tests.i1_err(format($$select public.act_on_insight(%L, 'note', %L)$$, :'ins1', repeat('x', 501))), '22023:note_long',
  'a note is at most 500 characters');
select is(public.act_on_insight(:'ins1', 'note', '  Ask about lunch  '), 'reviewed', 'a note keeps the status');
select is(public.act_on_insight(:'ins1', 'monitor'), 'monitoring', 'Monitor');
reset role;
select is((select coach_note || ' ' || jsonb_array_length(actions) || ' ' || (actions -> 0 ->> 'action') || ' ' || (actions -> 0 ->> 'by')
  from public.client_insights where id = :'ins1'), 'Ask about lunch 3 message ' || :'coach_a', 'actions are recorded on the row');

select tests.i1_as_service();
select is(public.upsert_client_insights(:'ws_a', jsonb_build_array((select j || '{"severity": 6}' from i1_item))) ->> 'updated', '1',
  'worse again');
reset role;
select is((select status from public.client_insights where id = :'ins1'), 'needs_review', 'a monitored insight that got worse needs review');

select tests.act_as(:'coach_a');
select is(public.act_on_insight(:'ins1', 'dismiss', 'Travelling'), 'dismissed', 'Dismiss with a reason');
select is(tests.i1_err(format($$select public.act_on_insight(%L, 'monitor')$$, :'ins1')), '55000:closed', 'a closed insight must be reopened first');
reset role;
select ok((select resolved_at is not null and dismiss_reason = 'Travelling' from public.client_insights where id = :'ins1'),
  'dismissed: closed with the reason');

select tests.i1_as_service();
select is(public.upsert_client_insights(:'ws_a', jsonb_build_array((select j || '{"severity": 7}' from i1_item))) ->> 'unchanged', '1',
  'a dismissed insight stays quiet for 14 days');
reset role;
select is((select count(*)::int from public.client_insights where client_id = :'c1'), 1, 'no new row while quiet');
update public.client_insights set resolved_at = now() - interval '15 days' where id = :'ins1';
select tests.i1_as_service();
select is(public.upsert_client_insights(:'ws_a', jsonb_build_array((select j from i1_item))) ->> 'inserted', '1',
  'after 14 days it can come back as a new row');
reset role;
select tests.act_as(:'coach_a');
select is(tests.i1_err(format($$select public.act_on_insight(%L, 'reopen')$$, :'ins1')), '55000:already_open',
  'reopen refused while a newer one is open');
select is(tests.i1_err(format($$select public.act_on_insight(%L, 'reopen')$$, :'ins3')), '55000:not_closed',
  'reopen needs a closed insight');
select is(public.act_on_insight(:'ins3', 'resolve'), 'resolved', 'Resolve');
select is(public.act_on_insight(:'ins3', 'reopen'), 'needs_review', 'Reopen');
reset role;
select ok((select resolved_at is null from public.client_insights where id = :'ins3'), 'reopened: open again');

-- A paused client's insight: read-only.
insert into public.client_insights (workspace_id, client_id, rule_key, category, sufficiency, period_key, period_start,
  period_end, title, summary) values (:'ws_a', :'c2', 'protein_under', 'nutrition', 'enough', 'current', current_date,
  current_date, 'T', 'S') returning id as ins2 \gset
select tests.act_as(:'coach_a');
select is(tests.i1_err(format($$select public.act_on_insight(%L, 'reviewed')$$, :'ins2')), 'PT429:client_paused',
  'a paused client''s insight cannot be changed');
reset role;
select is(tests.i1_err(format($$insert into public.client_insights (workspace_id, client_id, rule_key, category, sufficiency,
  period_key, period_start, period_end, title, summary) values (%L, %L, 'protein_under', 'effort', 'enough', 'x',
  current_date, current_date, 'T', 'S')$$, :'ws_a', :'c1')), '23514:', 'the category must match the rule');

-- Weekly drafts: never sent by the system ----------------------------------------------------------------------------
select date_trunc('week', current_date)::date as monday \gset
select count(*)::int as msgs_before from public.messages \gset
select count(*)::int as push_before from public.push_outbox where user_id = :'c1' \gset
select tests.i1_as_service();
select is(public.save_weekly_drafts(:'ws_a', jsonb_build_array(
    jsonb_build_object('client_id', :'c1', 'week_start', :'monday', 'summary', '{"sessionsDone": 3}'::jsonb,
      'message', 'Hi Client, thanks for this week: 3 sessions done. How are you feeling about next week?'),
    jsonb_build_object('client_id', :'c3', 'week_start', :'monday', 'summary', '{}'::jsonb, 'message', 'Hi'),
    jsonb_build_object('client_id', :'c2', 'week_start', :'monday', 'summary', '{}'::jsonb, 'message', 'Hi'))),
  '{"inserted": 1, "skipped": 2, "errors": 0}'::jsonb, 'a draft only for the client with it on (not paused)');
select is(public.save_weekly_drafts(:'ws_a', jsonb_build_array(
    jsonb_build_object('client_id', :'c1', 'week_start', :'monday'::date + 1, 'summary', '{}'::jsonb, 'message', 'Hi'))),
  '{"inserted": 0, "skipped": 0, "errors": 1}'::jsonb, 'week_start must be a Monday');
reset role;
select id as d1 from public.client_weekly_drafts where client_id = :'c1' \gset
select is((select status || ' ' || (sent_at is null) || ' ' || (message_id is null) from public.client_weekly_drafts where id = :'d1'),
  'draft true true', 'the system makes a draft, never a sent one');
select is((select count(*)::int from public.messages), :msgs_before, 'making the draft sends no message');
select is((select count(*)::int from public.push_outbox where user_id = :'c1'), :push_before, 'and queues no push');
select is((select count(*)::int from public.coach_notifications where kind = 'weekly_draft' and draft_id = :'d1'
  and recipient_id = :'coach_a'), 1, 'the coach gets a bell line for the draft');
select is(tests.i1_err(format($$update public.client_weekly_drafts set status = 'sent' where id = %L$$, :'d1')), '23514:',
  'sent needs sent_at (only the Send path sets it)');

select tests.act_as(:'coach_a');
select is(public.act_on_weekly_draft(:'d1', 'save', 'Edited by coach'), null, 'the coach edits the text');
reset role;
select tests.i1_as_service();
select is(public.save_weekly_drafts(:'ws_a', jsonb_build_array(
    jsonb_build_object('client_id', :'c1', 'week_start', :'monday', 'summary', '{}'::jsonb, 'message', 'System again'))),
  '{"inserted": 0, "skipped": 1, "errors": 0}'::jsonb, 'a second run leaves the draft alone');
reset role;
select is((select message || ' ' || status from public.client_weekly_drafts where id = :'d1'), 'Edited by coach draft',
  'the coach''s text is kept, still a draft');

select tests.act_as(:'c1');
select is((select count(*)::int from public.client_weekly_drafts), 0, 'the client never reads drafts');
select is(tests.i1_err(format($$select public.act_on_weekly_draft(%L, 'send')$$, :'d1')), '42501:', 'the client cannot send it');
reset role;
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.client_weekly_drafts), 0, 'coach B reads no drafts of workspace A');
select is(tests.i1_err(format($$select public.act_on_weekly_draft(%L, 'send')$$, :'d1')), '42501:', 'coach B cannot send it');
reset role;
select tests.act_as_anon();
select is(tests.i1_err(format($$select public.act_on_weekly_draft(%L, 'send')$$, :'d1')), '42501:', 'anon cannot send it');
reset role;
select is((select count(*)::int from public.messages), :msgs_before, 'still no message');

select tests.act_as(:'coach_a');
select is(tests.i1_err(format($$select public.act_on_weekly_draft(%L, 'send', '   ')$$, :'d1')), '22023:bad_message',
  'an empty message is refused');
select public.act_on_weekly_draft(:'d1', 'send') as msg1 \gset
reset role;
select is((select body || ' ' || (sender_id = :'coach_a') from public.messages where id = :'msg1'), 'Edited by coach true',
  'Send posts the coach''s text as a chat message from the coach');
select is((select status || ' ' || (sent_by = :'coach_a') || ' ' || (message_id = :'msg1') from public.client_weekly_drafts
  where id = :'d1'), 'sent true true', 'the draft is marked sent by the coach');
select tests.act_as(:'coach_a');
select is(tests.i1_err(format($$select public.act_on_weekly_draft(%L, 'send')$$, :'d1')), '55000:not_draft', 'sent once only');
reset role;
select tests.act_as(:'c1');
select is((select count(*)::int from public.messages where id = :'msg1'), 1, 'the client reads the sent message');
reset role;

-- Discard
select tests.i1_as_service();
select public.save_weekly_drafts(:'ws_a', jsonb_build_array(jsonb_build_object('client_id', :'c1',
  'week_start', :'monday'::date - 7, 'summary', '{}'::jsonb, 'message', 'Last week')));
reset role;
select id as d0 from public.client_weekly_drafts where client_id = :'c1' and week_start = :'monday'::date - 7 \gset
select tests.act_as(:'coach_a');
select is(public.act_on_weekly_draft(:'d0', 'discard'), null, 'Discard');
select is(tests.i1_err(format($$select public.act_on_weekly_draft(%L, 'save', 'x')$$, :'d0')), '55000:not_draft',
  'a discarded draft cannot be edited');
reset role;

-- Dispatcher ---------------------------------------------------------------------------------------------------------
select is(tests.i1_err($$select public.insights_dispatch('nightly')$$), '55000:', 'rules on without the Vault secrets: fails loudly');
do $$
declare
  v_id uuid;
begin
  select id into v_id from vault.secrets where name = 'insights_run_url';
  if v_id is null then
    perform vault.create_secret('http://insights.test/functions/v1/insights-run', 'insights_run_url');
  else
    perform vault.update_secret(v_id, 'http://insights.test/functions/v1/insights-run');
  end if;
  select id into v_id from vault.secrets where name = 'insights_run_secret';
  if v_id is null then
    perform vault.create_secret('pgtap-insights-secret', 'insights_run_secret');
  else
    perform vault.update_secret(v_id, 'pgtap-insights-secret');
  end if;
end;
$$;
select is(public.insights_dispatch('nightly'), 1, 'one call for the one workspace with rules on');
select is(public.insights_dispatch('draft', '2026-12-20 18:30 Europe/London'), 1, 'the draft goes out Sunday 18:xx coach time');
select is(public.insights_dispatch('draft', '2026-12-20 17:30 Europe/London'), 0, 'not at 17:xx');
select is(public.insights_dispatch('draft', '2026-12-21 18:30 Europe/London'), 0, 'not on Monday');
select results_eq($$select convert_from(q.body, 'utf8')::jsonb ->> 'job', convert_from(q.body, 'utf8')::jsonb ->> 'workspace_id',
    q.headers ->> 'x-insights-secret'
  from net.http_request_queue q where q.url = 'http://insights.test/functions/v1/insights-run' order by q.id$$,
  format($$values ('nightly'::text, %L::text, 'pgtap-insights-secret'::text), ('draft', %L, 'pgtap-insights-secret')$$,
    :'ws_a', :'ws_a'),
  'each call carries the job, the workspace and the secret');

-- Retention ------------------------------------------------------------------------------------------------------------
update public.client_insights set resolved_at = now() - interval '181 days' where id = :'ins1';
insert into public.client_weekly_drafts (workspace_id, client_id, week_start, message)
values (:'ws_a', :'c3', date_trunc('week', current_date - 190)::date, 'old');
select is(private.insights_retention(), 2, 'clean-up removes old closed insights and old drafts');
select is((select count(*)::int from public.client_insights where id = :'ins1'), 0, 'the old insight is gone');
select is((select count(*)::int from public.client_insights where id = :'ins3'), 1, 'an open one stays');

-- The client's own I1 card switches (my_i1_card_switches) ------------------------------------------------------------
select ok(has_function_privilege('authenticated', 'public.my_i1_card_switches()', 'execute')
  and not has_function_privilege('anon', 'public.my_i1_card_switches()', 'execute')
  and not has_function_privilege('service_role', 'public.my_i1_card_switches()', 'execute'),
  'card switches: signed-in only');
select ok((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p
  where p.oid = 'public.my_i1_card_switches()'::regprocedure), 'card switches: security definer, empty search_path');
select tests.create_user('i1-c4@t.local', 'Client Four') as c4 \gset
select tests.add_client(:'ws_a', :'c4');
select tests.act_as(:'coach_a');
select is(tests.i1_err(format($$select public.save_automation_setting(%L, null, 'protein_under', true, '{"client_card": 1}')$$, :'ws_a')),
  '22023:bad_param', 'client_card is on or off');
select is(tests.i1_err(format($$select public.save_automation_setting(%L, null, 'training_day', true, '{"x": 1}')$$, :'ws_a')),
  '22023:bad_param', 'training_day takes no numbers');
select is(tests.i1_err(format($$select public.save_automation_setting(%L, null, 'protein_under', true, '{"client_card": true}')$$, :'ws_a')),
  'ok', 'workspace A: protein ideas on for all clients');
select is(tests.i1_err(format($$select public.save_automation_setting(%L, %L, 'training_day', true, '{}')$$, :'ws_a', :'c1')),
  'ok', 'workspace A: training day on for client one only');
reset role;
select tests.act_as(:'coach_b');
select is(tests.i1_err(format($$select public.save_automation_setting(%L, null, 'training_day', true, '{}')$$, :'ws_b')),
  'ok', 'workspace B: training day on for all clients');
reset role;
select tests.act_as(:'c1');
select is(public.my_i1_card_switches(), '{"protein_ideas": true, "training_day": true}'::jsonb,
  'client one sees their own switches');
reset role;
select tests.act_as(:'c4');
select is(public.my_i1_card_switches(), '{"protein_ideas": true, "training_day": false}'::jsonb,
  'another client: not client one''s own row, nor workspace B''s');
reset role;
select tests.act_as(:'b1');
select is(public.my_i1_card_switches(), '{"protein_ideas": false, "training_day": true}'::jsonb,
  'workspace B''s client: not workspace A''s switches');
reset role;
select tests.act_as(:'c2');
select is(public.my_i1_card_switches(), '{"protein_ideas": false, "training_day": false}'::jsonb,
  'a paused client: nothing on');
reset role;
select tests.act_as(:'coach_a');
select is(public.my_i1_card_switches(), '{"protein_ideas": false, "training_day": false}'::jsonb,
  'a coach gets nothing');
select is(tests.i1_err(format($$select public.save_automation_setting(%L, null, 'protein_under', true, '{"client_card": false}')$$, :'ws_a')),
  'ok', 'protein insight on, client card off');
reset role;
select tests.act_as(:'c4');
select is(public.my_i1_card_switches() -> 'protein_ideas', 'false'::jsonb, 'the protein card follows client_card');
reset role;
select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
set local role anon;
select is(tests.i1_err('select public.my_i1_card_switches()'), '42501:', 'anon cannot call it');
reset role;

-- Removing the client from the workspace keeps no access for the coach's actions.
delete from public.workspace_members where workspace_id = :'ws_a' and user_id = :'c3';
select tests.act_as(:'coach_a');
select is(tests.i1_err(format($$select public.act_on_insight(%L, 'reviewed')$$, :'ins3')), '42501:',
  'a former client''s insight cannot be changed');
reset role;

select * from finish();
rollback;
