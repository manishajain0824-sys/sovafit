-- 20261219400000_automation_settings_status: status/name/source_insight_id/delivery flags, new keys, audience preview.
-- Every write and the preview refuse other workspaces, clients, anon; a draft never goes live.
begin;
select plan(37);

create function tests.as_err(p_sql text) returns text language plpgsql as $$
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
create function tests.as_save(p_ws uuid, p_client uuid, p_key text, p_status text, p_params text default '{}',
  p_insight uuid default null, p_card boolean default true, p_push boolean default true, p_name text default 'Breakfast nudge')
  returns text language sql as $$
  select tests.as_err(format('select public.save_automation_instance(%L, %L, %L, %L, %L, %L::jsonb, %L::jsonb, %L, %L, %L)',
    p_ws, p_client, p_key, p_status, p_name, p_params, '{}', p_card, p_push, p_insight));
$$;
create function tests.as_preview(p_ws uuid, p_key text) returns text language sql as $$
  select tests.as_err(format('select public.automation_audience_preview(%L, %L)', p_ws, p_key));
$$;
grant execute on function tests.as_err(text), tests.as_save(uuid, uuid, text, text, text, uuid, boolean, boolean, text),
  tests.as_preview(uuid, text) to anon, authenticated;

select tests.create_user('as-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('as-c1@t.local', 'Client One') as c1 \gset
select tests.create_user('as-c2@t.local', 'Client Two') as c2 \gset
select tests.create_user('as-c3@t.local', 'Client Three') as c3 \gset
select tests.create_user('as-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('as-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('AS Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('AS Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'c1');
select tests.add_client(:'ws_a', :'c2');
select tests.add_client(:'ws_a', :'c3');
select tests.add_client(:'ws_b', :'b1');
insert into public.paused_clients (workspace_id, user_id) values (:'ws_a', :'c3');
insert into public.client_insights (workspace_id, client_id, rule_key, category, sufficiency, period_key, period_start,
  period_end, title, summary) values (:'ws_a', :'c1', 'weekday_misses', 'attendance', 'enough', 'w6', current_date,
  current_date, 'T', 'S') returning id as ins_c1 \gset
insert into public.client_insights (workspace_id, client_id, rule_key, category, sufficiency, period_key, period_start,
  period_end, title, summary) values (:'ws_a', :'c2', 'weekday_misses', 'attendance', 'enough', 'w6', current_date,
  current_date, 'T', 'S') returning id as ins_c2 \gset
insert into public.client_insights (workspace_id, client_id, rule_key, category, sufficiency, period_key, period_start,
  period_end, title, summary) values (:'ws_b', :'b1', 'weekday_misses', 'attendance', 'enough', 'w6', current_date,
  current_date, 'T', 'S') returning id as ins_b \gset

-- Grants -------------------------------------------------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.save_automation_instance(uuid, uuid, text, text, text, jsonb, jsonb, boolean, boolean, uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.save_automation_instance(uuid, uuid, text, text, text, jsonb, jsonb, boolean, boolean, uuid)', 'execute'),
  'save_automation_instance: signed-in only');
select ok(not has_function_privilege('anon', 'public.automation_audience_preview(uuid, text)', 'execute')
  and has_function_privilege('authenticated', 'public.automation_audience_preview(uuid, text)', 'execute'),
  'audience preview: signed-in only, not anon');
select ok((select bool_and(p.prosecdef and p.proconfig = array['search_path=""']) from pg_proc p
           where p.proname in ('save_automation_instance', 'automation_audience_preview') and p.pronamespace = 'public'::regnamespace),
  'both RPCs are security definer with an empty search_path');
select ok(not has_function_privilege('authenticated', 'private.automation_status_sync()', 'execute'),
  'the status trigger function is not callable');

-- Backfill and the old RPC ---------------------------------------------------------------------------------------------
select tests.act_as(:'coach_a');
select is(tests.as_err(format($$select public.save_automation_setting(%L, null, 'quiet_week', true, '{}', '{}')$$, :'ws_a')), 'ok',
  'the old RPC still works');
reset role;
select is((select status || enabled::text from public.automation_settings where workspace_id = :'ws_a' and key = 'quiet_week'),
  'activetrue', 'old RPC on: status active');
select tests.act_as(:'coach_a');
select tests.as_err(format($$select public.save_automation_setting(%L, null, 'quiet_week', false, '{}', '{}')$$, :'ws_a')) \gset ign1_
reset role;
select is((select status || enabled::text from public.automation_settings where workspace_id = :'ws_a' and key = 'quiet_week'),
  'pausedfalse', 'old RPC off: status paused (consistent)');

-- New keys and bounds ------------------------------------------------------------------------------------------------
select tests.act_as(:'coach_a');
select is(tests.as_save(:'ws_a', null, 'meal_slot_reminder', 'draft', '{"weekday": 6, "slot": 1, "send_minute": 480}'), 'ok',
  'meal_slot_reminder draft saves');
select is(tests.as_save(:'ws_a', null, 'meal_slot_reminder', 'draft', '{"weekday": 8}'), '22023:out_of_range', 'weekday out of range');
select is(tests.as_save(:'ws_a', null, 'meal_slot_reminder', 'draft', '{"send_minute": 300}'), '22023:out_of_range', 'send time too early');
select is(tests.as_save(:'ws_a', null, 'meal_slot_reminder', 'draft', '{"bogus": 1}'), '22023:bad_param', 'unknown setting refused');
select is(tests.as_save(:'ws_a', null, 'workout_day_reminder', 'draft', '{"send_minute": 540}'), 'ok', 'workout_day_reminder saves');
select is(tests.as_save(:'ws_a', null, 'nope', 'draft'), '22023:bad_key', 'unknown key refused');
select is(tests.as_save(:'ws_a', null, 'meal_slot_reminder', 'live'), '22023:bad_status', 'unknown status refused');
select is(tests.as_save(:'ws_a', null, 'meal_slot_reminder', 'active', '{}', null, false, false), '22023:bad_delivery',
  'active with no delivery channel refused');
select is(tests.as_save(:'ws_a', null, 'meal_slot_reminder', 'draft', '{}', null, true, true, repeat('x', 81)), '22023:bad_name',
  'name over 80 characters refused');
reset role;
select is((select status || enabled::text || deliver_card::text || deliver_push::text || name
           from public.automation_settings where workspace_id = :'ws_a' and key = 'meal_slot_reminder' and client_id is null),
  'draftfalsetruetrueBreakfast nudge', 'draft is stored and is not live');
select is((select enabled::text from private.automation_effective(:'ws_a', :'c1', 'meal_slot_reminder')), 'false',
  'a draft is not live for any client');

-- Activate, pause: enabled follows status ------------------------------------------------------------------------------
select tests.act_as(:'coach_a');
select is(tests.as_save(:'ws_a', null, 'meal_slot_reminder', 'active', '{"weekday": 6}'), 'ok', 'activate');
reset role;
select is((select enabled::text from private.automation_effective(:'ws_a', :'c1', 'meal_slot_reminder')), 'true', 'active is live');
select tests.act_as(:'coach_a');
select tests.as_save(:'ws_a', null, 'meal_slot_reminder', 'paused', '{"weekday": 6}') \gset ign2_
reset role;
select is((select enabled::text from private.automation_effective(:'ws_a', :'c1', 'meal_slot_reminder')), 'false', 'paused is not live');
select is((select count(*)::integer from public.automation_settings where status <> 'active' and enabled), 0,
  'no row is both live and not active');
update public.automation_settings set status = 'draft', enabled = true
where workspace_id = :'ws_a' and key = 'meal_slot_reminder' and client_id is null;
select is((select enabled::text from public.automation_settings
           where workspace_id = :'ws_a' and key = 'meal_slot_reminder' and client_id is null), 'false',
  'a direct write cannot make a draft live');

-- source_insight_id ---------------------------------------------------------------------------------------------------
select tests.act_as(:'coach_a');
select is(tests.as_save(:'ws_a', :'c1', 'meal_slot_reminder', 'draft', '{}', :'ins_c1'::uuid), 'ok', 'own client insight links');
select is(tests.as_save(:'ws_a', :'c1', 'meal_slot_reminder', 'draft', '{}', :'ins_c2'::uuid), '22023:bad_insight',
  'insight of another client refused');
select is(tests.as_save(:'ws_a', :'c1', 'meal_slot_reminder', 'draft', '{}', :'ins_b'::uuid), '22023:bad_insight',
  'insight of another workspace refused');
select is(tests.as_save(:'ws_a', null, 'meal_slot_reminder', 'draft', '{}', :'ins_c1'::uuid), '22023:bad_insight',
  'insight on an all-clients row refused');

-- Access: other workspace, client, paused client, anon -----------------------------------------------------------------
select is(tests.as_save(:'ws_b', null, 'meal_slot_reminder', 'draft'), '42501:', 'coach A cannot save in workspace B');
select is(tests.as_save(:'ws_a', :'b1', 'meal_slot_reminder', 'draft'), '42501:', 'workspace B client is not coach A''s client');
select is(tests.as_save(:'ws_a', :'c3', 'meal_slot_reminder', 'draft'), 'PT429:client_paused', 'paused client refused');
select tests.act_as(:'c1');
select is(tests.as_save(:'ws_a', :'c1', 'meal_slot_reminder', 'draft'), '42501:', 'a client cannot save');
select tests.act_as_anon();
select is(tests.as_save(:'ws_a', null, 'meal_slot_reminder', 'draft'), '42501:', 'anon cannot save');
select is(tests.as_preview(:'ws_a', 'meal_slot_reminder'), '42501:', 'anon cannot preview');
reset role;

-- Audience preview: counts only ------------------------------------------------------------------------------------
select tests.act_as(:'coach_a');
select is(public.automation_audience_preview(:'ws_a', 'meal_slot_reminder')::text,
  '{"paused": 1, "clients": 3, "eligible": 2, "switched_off": 1}', 'counts only (client c1 own row is a draft, so off)');
select is(tests.as_preview(:'ws_b', 'meal_slot_reminder'), '42501:', 'coach A cannot preview workspace B');
select tests.act_as(:'c1');
select is(tests.as_preview(:'ws_a', 'meal_slot_reminder'), '42501:', 'a client cannot preview');
select tests.act_as(:'coach_b');
select is(public.automation_audience_preview(:'ws_b', 'meal_slot_reminder')::text,
  '{"paused": 0, "clients": 1, "eligible": 1, "switched_off": 0}', 'coach B sees only workspace B counts');
reset role;

select * from finish();
rollback;
