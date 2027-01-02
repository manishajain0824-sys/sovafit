-- Daily calories + weekly plan in one save (20261231200000): both or neither, the plan kept, the old goal in history, no
-- empty goal history line, and nobody but a coach of the workspace for a current, unpaused client.
begin;
create extension if not exists pgtap with schema extensions;
select plan(36);

create function tests.dcw(p_ws uuid, p_client uuid, p_goal text, p_plan text, p_from date default current_date) returns jsonb language sql as $$
  select public.save_nutrition_goal_and_week_plan(p_ws, p_client, p_from, p_goal::jsonb, p_plan::jsonb) - 'id'
$$;
create function tests.dcw_err(p_ws uuid, p_client uuid, p_goal text, p_plan text, p_from date default current_date) returns text language plpgsql as $$
declare
  v_hint text;
begin
  perform public.save_nutrition_goal_and_week_plan(p_ws, p_client, p_from, p_goal::jsonb, p_plan::jsonb);
  return 'ok';
exception when others then
  get stacked diagnostics v_hint = pg_exception_hint;
  return sqlstate || ':' || coalesce(v_hint, '');
end;
$$;
-- The numbers of a client's goal, its history lines and its plans, as one text (read as postgres).
create function tests.dcw_state(p_client uuid) returns text language sql security definer as $$
  select (select concat_ws('/', calories, protein_g, carbs_g, fat_g, min_calories) from public.nutrition_targets where client_id = p_client)
    || ' goals:' || (select count(*) from public.nutrition_goal_changes where client_id = p_client)
    || ' plans:' || (select coalesce(string_agg(pattern || ' ' || coalesce(extra_carbs_g::text, '-'), ',' order by effective_from), '') from public.nutrition_week_plans where client_id = p_client)
    || ' resets:' || (select count(*) from public.nutrition_week_plan_history where client_id = p_client)
$$;
grant execute on function tests.dcw(uuid, uuid, text, text, date), tests.dcw_err(uuid, uuid, text, text, date), tests.dcw_state(uuid) to authenticated, anon;

select tests.create_user('coach-a@dcw.test', 'Coach A') as coach_a \gset
select tests.create_user('coach-b@dcw.test', 'Coach B') as coach_b \gset
select tests.create_user('a1@dcw.test', 'A1') as a1 \gset
select tests.create_user('a2@dcw.test', 'A2') as a2 \gset
select tests.create_user('a3@dcw.test', 'A3') as a3 \gset
select tests.create_user('b1@dcw.test', 'B1') as b1 \gset
select tests.create_workspace('DCW A', :'coach_a') as ws_a \gset
select tests.create_workspace('DCW B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_a', :'a3');
select tests.add_client(:'ws_b', :'b1');
insert into public.nutrition_targets (workspace_id, client_id, calories, protein_g, carbs_g, fat_g, min_calories) values
  (:'ws_a', :'a1', 1550, 155, 138, 42, 1333), (:'ws_a', :'a2', 2000, 150, 200, 67, null), (:'ws_a', :'a3', 1550, 155, 138, 42, 1333), (:'ws_b', :'b1', 1800, 150, 170, 58, null);
update public.profiles set time_zone = 'Etc/UTC' where id in (:'a1', :'a2', :'a3', :'b1');
select '{"pattern":"zigzag","highDays":[6,7],"extra":{"protein":0,"carbs":52,"fat":18}}' as zig \gset
select '{"pattern":"zigzag","highDays":[6,7],"extra":{"protein":0,"carbs":301,"fat":0}}' as badplan \gset
select '{"calories":1650,"protein":155,"carbs":153,"fat":47}' as g1650 \gset
select '{"calories":1248,"protein":155,"carbs":93,"fat":28}' as g1248 \gset

-- Both are written.
select tests.act_as(:'coach_a');
select is(tests.dcw(:'ws_a', :'a1', :'g1650', :'zig'),
  '{"floor_kcal": 1333, "lowest_kcal": 1502, "goal_changed": true, "under_minimum": false}'::jsonb, 'the goal and the plan are saved; the plan answers for the new goal');
select is(tests.dcw_state(:'a1'), '1650/155.0/153.0/47.0/1333 goals:2 plans:zigzag 52.0 resets:0',
  'both written, the minimum untouched, one goal line more, no reset');
reset role;
select results_eq(format('select old_calories::int, new_calories::int, kind, changed_by from public.nutrition_goal_changes where client_id = %L and old_calories is not null', :'a1'),
  format('values (1550, 1650, ''coach_edit''::text, %L::uuid)', :'coach_a'), 'the old goal stays in the history');
select is((select count(*)::int from public.push_outbox where user_id = :'a1' and type = 'food_targets'), 1, 'the client is told once, not twice');

-- The same goal is not written again; the plan is.
select tests.act_as(:'coach_a');
select is(tests.dcw(:'ws_a', :'a1', :'g1650', '{"pattern":"zigzag","highDays":[5,6],"extra":{"protein":0,"carbs":40,"fat":0}}') -> 'goal_changed',
  'false'::jsonb, 'the same numbers: no new goal');
select is(tests.dcw_state(:'a1'), '1650/155.0/153.0/47.0/1333 goals:2 plans:zigzag 40.0 resets:0', 'no goal history line, the plan saved');

-- A goal save does not reset Zigzag to Linear, also when the OLD plan does not fit the new goal.
select is(tests.dcw_err(:'ws_a', :'a1', '{"calories":1550,"protein":155,"carbs":138,"fat":42}', '{"pattern":"zigzag","highDays":[6,7],"extra":{"protein":0,"carbs":200,"fat":0}}'), 'ok', 'a plan with large extras');
select is(tests.dcw_err(:'ws_a', :'a1', :'g1248', :'zig'), 'ok', 'a goal the old extras do not fit, with a new plan that does');
select is(tests.dcw_state(:'a1'), '1248/155.0/93.0/28.0/1333 goals:4 plans:zigzag 52.0 resets:0', 'Zigzag stays Zigzag, and no "goal changed" line appears');
select is((tests.dcw(:'ws_a', :'a1', :'g1248', :'zig') ->> 'under_minimum')::boolean, true, 'under the recommended lowest is saved and answered, never refused');
-- The setting does not outlive the save: a goal change on its own still checks the plan.
select public.set_nutrition_targets(:'ws_a', :'a1', 700, 155, 10, 5);
select is(tests.dcw_state(:'a1'), '700/155.0/10.0/5.0/1333 goals:5 plans:linear - resets:1', 'a goal change alone still resets a plan that no longer fits');

-- A plan in force from the past is left as it was; the new one takes over from today. A later plan is still checked.
reset role;
insert into public.nutrition_week_plans (workspace_id, client_id, effective_from, pattern, high_days, extra_protein_g, extra_carbs_g, extra_fat_g) values
  (:'ws_a', :'a2', current_date - 10, 'zigzag', '{6,7}', 0, 250, 0), (:'ws_a', :'a2', current_date + 10, 'zigzag', '{6,7}', 0, 250, 0);
select tests.act_as(:'coach_a');
select is(tests.dcw_err(:'ws_a', :'a2', '{"calories":1560,"protein":150,"carbs":90,"fat":67}', :'zig'), 'ok', 'saved over a plan that started earlier');
reset role;
select results_eq(format('select effective_from - current_date, pattern, extra_carbs_g::int from public.nutrition_week_plans where client_id = %L order by 1', :'a2'),
  'values (-10, ''zigzag''::text, 250), (0, ''zigzag'', 52), (10, ''linear'', null)', 'the past plan kept, today''s is the new one, the later one that no longer fits is reset');

-- One fails: neither changes.
select tests.act_as(:'coach_a');
select tests.dcw(:'ws_a', :'a1', :'g1650', :'zig');
select tests.dcw_state(:'a1') as before \gset
select is(tests.dcw_err(:'ws_a', :'a1', :'g1248', :'badplan'), '22023:bad_number', 'a plan that is refused');
select is(tests.dcw_state(:'a1'), :'before', 'leaves the goal and its history as they were');
select is(tests.dcw_err(:'ws_a', :'a1', '{"calories":700,"protein":155,"carbs":10,"fat":5}', :'zig'), '23514:macro_below_zero', 'a goal too low for the plan is refused');
select is(tests.dcw_state(:'a1'), :'before', 'and neither changes');
select is(tests.dcw_err(:'ws_a', :'a1', '{"calories":10001,"protein":155,"carbs":10,"fat":5}', '{"pattern":"linear"}'), '22023:bad_goal', 'a goal out of range is refused');
select is(tests.dcw_err(:'ws_a', :'a1', '{"calories":1600,"protein":155,"carbs":10}', '{"pattern":"linear"}'), '22023:bad_goal', 'a missing number is refused');
select is(tests.dcw_err(:'ws_a', :'a1', '{"calories":"lots","protein":155,"carbs":10,"fat":-1}', '{"pattern":"linear"}'), '22023:bad_goal', 'a word instead of a number is refused');
select is(tests.dcw_err(:'ws_a', :'a1', null, '{"pattern":"linear"}'), '22023:bad_goal', 'no goal is refused');
select is(tests.dcw_err(:'ws_a', :'a1', :'g1248', '{"pattern":"linear"}', null), '22023:bad_date', 'no start date is refused');
select is(tests.dcw_state(:'a1'), :'before', 'and the plan and the goal are as they were');

-- Access.
select tests.act_as(:'coach_b');
select is(tests.dcw_err(:'ws_a', :'a1', :'g1248', :'zig'), '42501:', 'another workspace''s coach cannot save (cross-workspace)');
select is(tests.dcw_err(:'ws_b', :'a1', :'g1248', :'zig'), '42501:', 'nor name her own workspace for that client');
select tests.act_as(:'coach_a');
select is(tests.dcw_err(:'ws_a', :'b1', :'g1248', :'zig'), '42501:', 'a coach cannot save for another workspace''s client');
select tests.act_as(:'a2');
select is(tests.dcw_err(:'ws_a', :'a1', :'g1248', :'zig'), '42501:', 'another client cannot save (cross-client)');
select tests.act_as(:'a1');
select is(tests.dcw_err(:'ws_a', :'a1', :'g1248', :'zig'), '42501:', 'nor the client herself');
select tests.act_as_session(:'coach_a', gen_random_uuid(), 'aal1');
select is(tests.dcw_err(:'ws_a', :'a1', :'g1248', :'zig'), '42501:', 'nor her coach signed in with a password only (two-step lock)');
reset role;
select is(tests.dcw_state(:'a1'), :'before', 'nothing changed');
select is(tests.dcw_state(:'b1'), '1800/150.0/170.0/58.0 goals:1 plans: resets:0', 'nor for the other workspace''s client');
select ok(not has_function_privilege('anon', 'public.save_nutrition_goal_and_week_plan(uuid, uuid, date, jsonb, jsonb, boolean, boolean, text, text, date[])', 'execute'),
  'anon cannot call it');
select ok(not (select prosecdef from pg_proc where proname = 'save_nutrition_goal_and_week_plan'), 'it runs as the caller, so RLS decides');

-- A paused client: refused, and the goal stays.
-- Switching enforcement on may un-pause clients (seats free), so A3 is paused after it.
update public.app_config set billing_enforced = true;
insert into public.paused_clients (workspace_id, user_id) values (:'ws_a', :'a3') on conflict do nothing;
select tests.act_as(:'coach_a');
select is(tests.dcw_err(:'ws_a', :'a3', :'g1650', :'zig'), 'PT429:', 'a paused client is refused');
select is(tests.dcw_state(:'a3'), '1550/155.0/138.0/42.0/1333 goals:1 plans: resets:0', 'with nothing written');

reset role;
select is((select count(*)::int from public.nutrition_goal_changes where client_id in (:'a1', :'a2', :'a3', :'b1') and changed_by = :'coach_b'), 0,
  'the other coach left no trace');

select * from finish();
rollback;
