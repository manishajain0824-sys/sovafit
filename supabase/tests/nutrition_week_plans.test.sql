begin;
select plan(90);

-- 'ok', or '<sqlstate>:<hint>' of the error the statement raised (run as the current role).
create function tests.nwp_err(p_sql text) returns text language plpgsql as $$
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
-- Saves p_plan for (ws, client) from p_from (default today) as the current role: 'ok' or '<sqlstate>:<hint>'.
create function tests.nwp(p_ws uuid, p_client uuid, p_plan text, p_from date default current_date) returns text
language sql as $$
  select tests.nwp_err(format('select public.save_nutrition_week_plan(%L, %L, %L, %L::jsonb)', p_ws, p_client, p_from, p_plan));
$$;
grant execute on function tests.nwp_err(text), tests.nwp(uuid, uuid, text, date) to anon, authenticated;

-- Fixtures (as postgres)
select tests.create_user('nwp-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('nwp-staff-a@t.local', 'Staff A') as staff_a \gset
select tests.create_user('nwp-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('nwp-a2@t.local', 'Client A2') as a2 \gset
select tests.create_user('nwp-a3@t.local', 'Client A3') as a3 \gset
select tests.create_user('nwp-a4@t.local', 'Client A4') as a4 \gset
select tests.create_user('nwp-a5@t.local', 'Client A5') as a5 \gset
select tests.create_user('nwp-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('nwp-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('NWP Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('NWP Workspace B', :'coach_b') as ws_b \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws_a', :'staff_a', 'staff');
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_a', :'a3');
select tests.add_client(:'ws_a', :'a4');
select tests.add_client(:'ws_a', :'a5');
select tests.add_client(:'ws_b', :'b1');
-- Base goals: a1 has the coach's floor 1,500; a2 / a3 / a4 none (the 1,200 floor applies); a5 has no goal.
insert into public.nutrition_targets (workspace_id, client_id, calories, protein_g, carbs_g, fat_g, min_calories) values
  (:'ws_a', :'a1', 2000, 150, 200, 67, 1500),
  (:'ws_a', :'a2', 1300, 100, 130, 43, null),
  (:'ws_a', :'a3', 1100, 90, 110, 35, null),
  (:'ws_a', :'a4', 3000, 150, 300, 60, null),
  (:'ws_b', :'b1', 2000, 150, 200, 67, null);

\set zz '{"pattern":"zigzag","highDays":[6,7],"extra":{"protein":0,"carbs":60,"fat":0}}'
\set lin '{"pattern":"linear"}'

-- Structure
select ok((select c.relrowsecurity from pg_class c where c.oid = 'public.nutrition_week_plans'::regclass), 'RLS is enabled');
select ok(not has_table_privilege('anon', 'public.nutrition_week_plans', 'select'), 'anon cannot read plans');
select ok(not has_table_privilege('authenticated', 'public.nutrition_week_plans', 'insert')
  and not has_table_privilege('authenticated', 'public.nutrition_week_plans', 'update')
  and not has_table_privilege('authenticated', 'public.nutrition_week_plans', 'delete'),
  'signed-in users have no write privilege on plans');
select ok((select p.prosecdef and p.proconfig = array['search_path=""']
  from pg_proc p where p.oid = 'public.save_nutrition_week_plan(uuid, uuid, date, jsonb, boolean, boolean, text, text, date[])'::regprocedure),
  'save_nutrition_week_plan is security definer with search_path pinned to empty');
select ok(not has_function_privilege('anon', 'public.save_nutrition_week_plan(uuid, uuid, date, jsonb, boolean, boolean, text, text, date[])', 'execute')
  and not has_function_privilege('authenticated', 'private.week_plan_num(jsonb, numeric, numeric, integer, text)', 'execute')
  and not has_function_privilege('authenticated', 'private.week_plan_kcal(numeric, numeric, numeric)', 'execute'),
  'anon cannot call the save; nobody signed in calls the private helpers');
select is(tests.nwp_err(format($$insert into public.nutrition_week_plans (workspace_id, client_id, effective_from, pattern)
  values (%L, %L, current_date, 'zigzag')$$, :'ws_a', :'a1')), '23514:', 'the table refuses a zigzag row without days and grams');

-- Coach A saves
select tests.act_as(:'coach_a');
select is(tests.nwp(:'ws_a', :'a1', :'zz'), 'ok', 'the coach saves a zigzag plan');
select is((select array[pattern, high_days::text, extra_protein_g::text, extra_carbs_g::text, extra_fat_g::text,
  created_by::text, updated_by::text, hints_on::text, positive_on::text]
  from public.nutrition_week_plans where client_id = :'a1'),
  array['zigzag', '{6,7}', '0.0', '60.0', '0.0', :'coach_a', :'coach_a', 'false', 'true'],
  'the plan, who saved it and the default switches are stored');
reset role;
select is((select count(*)::int from public.push_outbox where user_id = :'a1' and type = 'food_targets'), 1,
  'the client gets one food_targets push');
select tests.act_as(:'staff_a');
select lives_ok(format($$select public.save_nutrition_week_plan(%L, %L, current_date,
  '{"pattern":"zigzag","highDays":[7,5],"extra":{"protein":20,"carbs":40,"fat":5}}', true, false, 'Weekend refeed')$$,
  :'ws_a', :'a1'), 'staff of the workspace saves again for the same date');
select is((select count(*)::int from public.nutrition_week_plans where client_id = :'a1'), 1,
  'saving the same date replaces the row (one per client and date)');
select is((select array[high_days::text, extra_protein_g::text, hints_on::text, positive_on::text, note,
  created_by::text, updated_by::text]
  from public.nutrition_week_plans where client_id = :'a1'),
  array['{5,7}', '20.0', 'true', 'false', 'Weekend refeed', :'coach_a', :'staff_a'],
  'the row takes the new plan, sorted days, switches, note and updated_by; created_by stays');
select tests.act_as(:'coach_a');
select is(tests.nwp(:'ws_a', :'a1', :'lin', current_date + 7), 'ok', 'a Linear plan from next week adds a row');
select is((select count(*)::int from public.nutrition_week_plans where client_id = :'a1'), 2, 'past plans stay');
select is(tests.nwp(:'ws_a', :'a1', '{"pattern":"training_rest","train":{"protein":10,"carbs":50,"fat":0},'
  '"rest":{"protein":0,"carbs":-50,"fat":-5},"overrides":{"training":{"calories":2600,"protein":160,"carbs":300,"fat":70}}}',
  current_date + 14), 'ok', 'a training / rest plan with a training-day target saves');
select is((select array[train_carbs_g, rest_carbs_g, rest_fat_g, training_calories, training_fat_g]::text
  from public.nutrition_week_plans where client_id = :'a1' and effective_from = current_date + 14),
  '{50.0,-50.0,-5.0,2600,70.0}', 'training / rest grams and the override are stored');
select is((select rest_calories from public.nutrition_week_plans where client_id = :'a1' and effective_from = current_date + 14),
  null, 'no rest override when none was sent');
reset role;
select is(tests.nwp_err(format($$insert into public.nutrition_week_plans (workspace_id, client_id, effective_from, pattern)
  values (%L, %L, current_date, 'linear')$$, :'ws_a', :'a1')), '23505:', 'one plan per client and effective date');

-- The floor: max(1,200, the coach's min_calories). a1: floor 1,500 (base 2,000).
select tests.act_as(:'coach_a');
select is(tests.nwp(:'ws_a', :'a1', '{"pattern":"zigzag","highDays":[1,3,5],"extra":{"protein":100,"carbs":100,"fat":0}}'),
  '23514:below_floor', 'zigzag lower days at 1,400 kcal are under the coach''s 1,500 floor');
select is(tests.nwp(:'ws_a', :'a1', '{"pattern":"zigzag","highDays":[6],"extra":{"protein":0,"carbs":75,"fat":300}}'),
  'ok', 'zigzag lower days exactly at the floor (1,500) save');
select is(tests.nwp(:'ws_a', :'a1', '{"pattern":"zigzag","highDays":[6],"extra":{"protein":0,"carbs":75.2,"fat":300}}'),
  '23514:below_floor', 'one kcal under the floor after rounding (3,001 kcal over 6 days) is refused');
select is(tests.nwp(:'ws_a', :'a1', '{"pattern":"training_rest","train":{"protein":0,"carbs":0,"fat":0},"rest":{"protein":0,"carbs":-125,"fat":0}}'),
  'ok', 'rest day exactly at the floor saves');
select is(tests.nwp(:'ws_a', :'a1', '{"pattern":"training_rest","train":{"protein":0,"carbs":0,"fat":0},"rest":{"protein":0,"carbs":-125.2,"fat":0}}'),
  '23514:below_floor', 'rest day at 1,499 kcal is refused');
select is(tests.nwp(:'ws_a', :'a1', '{"pattern":"training_rest","train":{"protein":0,"carbs":0,"fat":0},"rest":{"protein":0,"carbs":-124,"fat":-0.5}}'),
  'ok', 'kcal round like Math.round (-500.5 -> -500): 1,500 kcal saves');
select is(tests.nwp(:'ws_a', :'a1', '{"pattern":"training_rest","train":{"protein":0,"carbs":0,"fat":0},"rest":{"protein":0,"carbs":0,"fat":0},'
  '"overrides":{"rest":{"calories":1400,"protein":150,"carbs":120,"fat":50}}}'),
  '23514:below_floor', 'a rest-day target under the floor is refused');
select is(tests.nwp(:'ws_a', :'a1', '{"pattern":"training_rest","train":{"protein":0,"carbs":0,"fat":0},"rest":{"protein":0,"carbs":0,"fat":-70}}'),
  '23514:macro_below_zero', 'a rest day under 0 g fat is refused');
select is(tests.nwp(:'ws_a', :'a2', '{"pattern":"training_rest","train":{"protein":0,"carbs":0,"fat":0},"rest":{"protein":0,"carbs":-30,"fat":0}}'),
  '23514:below_floor', 'with no coach floor, 1,200 kcal still applies (rest day 1,180)');
select is(tests.nwp(:'ws_a', :'a3', '{"pattern":"zigzag","highDays":[6],"extra":{"protein":0,"carbs":10,"fat":0}}'),
  '23514:below_floor', 'a base goal under 1,200 cannot get a zigzag plan');
select is(tests.nwp(:'ws_a', :'a3', :'lin'), 'ok', 'a base goal under 1,200 can stay Linear');
select is(tests.nwp(:'ws_a', :'a4', '{"pattern":"zigzag","highDays":[1,2,3],"extra":{"protein":0,"carbs":0,"fat":90}}'),
  '23514:macro_below_zero', 'zigzag lower days under 0 g fat are refused');
select is(tests.nwp(:'ws_a', :'a5', :'lin'), '55000:no_base_goal', 'a plan needs the client''s daily goal');

-- Bad numbers and shapes (22023)
select is(tests.nwp(:'ws_a', :'a1', '{"pattern":"zigzag","highDays":[6],"extra":{"protein":0,"carbs":"NaN","fat":0}}'),
  '22023:bad_number', '"NaN" is refused');
select is(tests.nwp(:'ws_a', :'a1', '{"pattern":"zigzag","highDays":[6],"extra":{"protein":0,"carbs":"Infinity","fat":0}}'),
  '22023:bad_number', '"Infinity" is refused');
select is(tests.nwp(:'ws_a', :'a1', '{"pattern":"zigzag","highDays":[6],"extra":{"protein":0,"carbs":"20","fat":0}}'),
  '22023:bad_number', 'a number as a string is refused');
select is(tests.nwp(:'ws_a', :'a1', '{"pattern":"zigzag","highDays":[6],"extra":{"protein":0,"carbs":-1,"fat":0}}'),
  '22023:bad_number', 'negative zigzag grams are refused');
select is(tests.nwp(:'ws_a', :'a1', '{"pattern":"zigzag","highDays":[6],"extra":{"protein":0,"carbs":300.5,"fat":0}}'),
  '22023:bad_number', 'over 300 g is refused');
select is(tests.nwp(:'ws_a', :'a1', '{"pattern":"zigzag","highDays":[6],"extra":{"protein":0,"carbs":10.25,"fat":0}}'),
  '22023:bad_number', 'more than one decimal is refused');
select is(tests.nwp(:'ws_a', :'a1', '{"pattern":"zigzag","highDays":[6],"extra":{"protein":0,"carbs":10}}'),
  '22023:bad_number', 'a missing macro is refused');
select is(tests.nwp(:'ws_a', :'a1', '{"pattern":"zigzag","highDays":[6],"extra":{"protein":0,"carbs":0,"fat":0}}'),
  '22023:bad_grams', 'a zigzag that adds nothing is refused');
select is(tests.nwp(:'ws_a', :'a1', '{"pattern":"zigzag","highDays":[6]}'), '22023:bad_grams', 'zigzag without grams is refused');
select is(tests.nwp(:'ws_a', :'a1', '{"pattern":"zigzag","highDays":[],"extra":{"protein":0,"carbs":10,"fat":0}}'),
  '22023:bad_high_days', 'no higher day is refused');
select is(tests.nwp(:'ws_a', :'a1', '{"pattern":"zigzag","highDays":[1,2,3,4],"extra":{"protein":0,"carbs":10,"fat":0}}'),
  '22023:bad_high_days', 'four higher days are refused');
select is(tests.nwp(:'ws_a', :'a1', '{"pattern":"zigzag","highDays":[0],"extra":{"protein":0,"carbs":10,"fat":0}}'),
  '22023:bad_high_days', 'weekday 0 is refused');
select is(tests.nwp(:'ws_a', :'a1', '{"pattern":"zigzag","highDays":[8],"extra":{"protein":0,"carbs":10,"fat":0}}'),
  '22023:bad_high_days', 'weekday 8 is refused');
select is(tests.nwp(:'ws_a', :'a1', '{"pattern":"zigzag","highDays":[6,6],"extra":{"protein":0,"carbs":10,"fat":0}}'),
  '22023:bad_high_days', 'a repeated day is refused');
select is(tests.nwp(:'ws_a', :'a1', '{"pattern":"zigzag","highDays":[1.5],"extra":{"protein":0,"carbs":10,"fat":0}}'),
  '22023:bad_high_days', 'a fractional day is refused');
select is(tests.nwp(:'ws_a', :'a1', '{"pattern":"zigzag","highDays":["6"],"extra":{"protein":0,"carbs":10,"fat":0}}'),
  '22023:bad_high_days', 'a day as a string is refused');
select is(tests.nwp(:'ws_a', :'a1', '{"pattern":"keto"}'), '22023:bad_pattern', 'an unknown pattern is refused');
select is(tests.nwp(:'ws_a', :'a1', '[]'), '22023:bad_pattern', 'a plan that is not an object is refused');
select is(tests.nwp(:'ws_a', :'a1', 'null'), '22023:bad_pattern', 'a null plan is refused');
select is(tests.nwp(:'ws_a', :'a1', '{"pattern":"training_rest","train":{"protein":301,"carbs":0,"fat":0},"rest":{"protein":0,"carbs":0,"fat":0}}'),
  '22023:bad_number', 'training grams over 300 are refused');
select is(tests.nwp(:'ws_a', :'a1', '{"pattern":"training_rest","train":{"protein":0,"carbs":0,"fat":0},"rest":{"protein":0,"carbs":-300.1,"fat":0}}'),
  '22023:bad_number', 'rest grams under -300 are refused');
select is(tests.nwp(:'ws_a', :'a1', '{"pattern":"training_rest","train":{"protein":0,"carbs":0,"fat":0}}'),
  '22023:bad_grams', 'training / rest without rest grams is refused');
select is(tests.nwp(:'ws_a', :'a1', '{"pattern":"training_rest","train":{"protein":0,"carbs":0,"fat":0},"rest":{"protein":0,"carbs":0,"fat":0},'
  '"overrides":{"training":{"calories":-1,"protein":150,"carbs":200,"fat":60}}}'), '22023:bad_number', 'a negative day target is refused');
select is(tests.nwp(:'ws_a', :'a1', '{"pattern":"training_rest","train":{"protein":0,"carbs":0,"fat":0},"rest":{"protein":0,"carbs":0,"fat":0},'
  '"overrides":{"training":{"calories":2400,"protein":150,"carbs":200,"fat":"NaN"}}}'), '22023:bad_number', 'a NaN day target is refused');
select is(tests.nwp(:'ws_a', :'a1', '{"pattern":"training_rest","train":{"protein":0,"carbs":0,"fat":0},"rest":{"protein":0,"carbs":0,"fat":0},'
  '"overrides":{"training":{"calories":2400.5,"protein":150,"carbs":200,"fat":60}}}'), '22023:bad_number', 'day-target kcal are whole numbers');
select is(tests.nwp(:'ws_a', :'a1', :'lin', current_date - 2), '22023:bad_date', 'a start date in the past is refused');
select is(tests.nwp(:'ws_a', :'a1', :'lin', current_date + 400), '22023:bad_date', 'a start date over a year ahead is refused');
select is(tests.nwp_err(format($$select public.save_nutrition_week_plan(%L, %L, null, '{"pattern":"linear"}')$$, :'ws_a', :'a1')),
  '22023:bad_date', 'no start date is refused');
select is(tests.nwp_err(format($$select public.save_nutrition_week_plan(%L, %L, current_date, '{"pattern":"linear"}', false, true, %L)$$,
  :'ws_a', :'a1', repeat('x', 281))), '22023:bad_note', 'a note over 280 characters is refused');

-- Who may save
select is(tests.nwp(:'ws_b', :'b1', :'zz'), '42501:', 'coach A cannot save in workspace B');
select is(tests.nwp(:'ws_a', :'b1', :'zz'), '42501:', 'coach A cannot save for B''s client under workspace A');
select is(tests.nwp(:'ws_b', :'a1', :'zz'), '42501:', 'coach A cannot save for their client under workspace B');
select tests.act_as(:'coach_b');
select is(tests.nwp(:'ws_a', :'a1', :'zz'), '42501:', 'coach B cannot save for A''s client');
select tests.act_as(:'a1');
select is(tests.nwp(:'ws_a', :'a1', :'zz'), '42501:', 'the client cannot save their own plan');
select tests.act_as(:'a2');
select is(tests.nwp(:'ws_a', :'a1', :'zz'), '42501:', 'another client cannot save a plan');
select tests.act_as_anon();
select is(tests.nwp(:'ws_a', :'a1', :'zz'), '42501:', 'anon cannot call the save');
select tests.act_as_session(:'coach_a', gen_random_uuid());
select is(tests.nwp(:'ws_a', :'a1', :'zz'), '42501:', 'a coach session without two-step cannot save');
reset role;
insert into public.paused_clients (workspace_id, user_id) values (:'ws_a', :'a2');
select tests.act_as(:'coach_a');
select is(tests.nwp(:'ws_a', :'a2', :'lin'), 'PT429:client_paused', 'no plan changes for a paused client');
reset role;
delete from public.paused_clients where workspace_id = :'ws_a' and user_id = :'a2';
select tests.act_as(:'coach_a');
select is(tests.nwp(:'ws_a', :'a2', '{"pattern":"zigzag","highDays":[6],"extra":{"protein":0,"carbs":10,"fat":0}}'), 'ok',
  'the coach saves a plan for A2');

-- Direct writes: nobody signed in
select tests.act_as(:'a1');
select is(tests.nwp_err(format($$insert into public.nutrition_week_plans (workspace_id, client_id, effective_from, pattern)
  values (%L, %L, current_date + 30, 'linear')$$, :'ws_a', :'a1')), '42501:', 'the client cannot insert a plan');
select is(tests.nwp_err(format($$update public.nutrition_week_plans set hints_on = true where client_id = %L$$, :'a1')),
  '42501:', 'the client cannot update their plan');
select is(tests.nwp_err(format($$delete from public.nutrition_week_plans where client_id = %L$$, :'a1')),
  '42501:', 'the client cannot delete their plan');
select tests.act_as(:'coach_a');
select is(tests.nwp_err(format($$insert into public.nutrition_week_plans (workspace_id, client_id, effective_from, pattern)
  values (%L, %L, current_date + 30, 'linear')$$, :'ws_a', :'a1')), '42501:', 'the coach cannot insert directly');
select is(tests.nwp_err(format($$update public.nutrition_week_plans set note = 'x' where client_id = %L$$, :'a1')),
  '42501:', 'the coach cannot update directly');
select is(tests.nwp_err(format($$delete from public.nutrition_week_plans where client_id = %L$$, :'a1')),
  '42501:', 'the coach cannot delete directly');
select tests.act_as(:'coach_b');
select is(tests.nwp_err(format($$insert into public.nutrition_week_plans (workspace_id, client_id, effective_from, pattern)
  values (%L, %L, current_date + 30, 'linear')$$, :'ws_a', :'a1')), '42501:', 'coach B cannot insert into A');
select is(tests.nwp_err(format($$update public.nutrition_week_plans set note = 'x' where client_id = %L$$, :'a1')),
  '42501:', 'coach B cannot update A''s plans');
select is(tests.nwp_err(format($$delete from public.nutrition_week_plans where client_id = %L$$, :'a1')),
  '42501:', 'coach B cannot delete A''s plans');

-- Reads
select is((select count(*)::int from public.nutrition_week_plans), 0, 'coach B reads no plans of workspace A');
select tests.act_as(:'b1');
select is((select count(*)::int from public.nutrition_week_plans), 0, 'B''s client reads no plans of workspace A');
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.nutrition_week_plans), 5, 'coach A reads all their clients'' plans');
select tests.act_as(:'a1');
select is((select count(*)::int from public.nutrition_week_plans where client_id = :'a1'), 3, 'A1 reads their own plans');
select is((select count(*)::int from public.nutrition_week_plans where client_id <> :'a1'), 0, 'A1 reads no other client''s plan');
select tests.act_as(:'a2');
select is((select count(*)::int from public.nutrition_week_plans where client_id = :'a1'), 0, 'A2 cannot read A1''s plans');
select is((select count(*)::int from public.nutrition_week_plans), 1, 'A2 reads only their own plan');

-- A past client: no reading, no new plans; the coach still sees the history.
reset role;
delete from public.workspace_members where workspace_id = :'ws_a' and user_id = :'a2';
select tests.act_as(:'a2');
select is((select count(*)::int from public.nutrition_week_plans), 0, 'a past client reads no plan');
select tests.act_as(:'coach_a');
select is(tests.nwp(:'ws_a', :'a2', :'lin', current_date + 1), '42501:', 'no plan for a past client');
select is((select count(*)::int from public.nutrition_week_plans where client_id = :'a2'), 1, 'the coach still reads a past client''s plan');

-- The plan goes with the base goal.
reset role;
delete from public.nutrition_targets where workspace_id = :'ws_a' and client_id = :'a1';
select is((select count(*)::int from public.nutrition_week_plans where client_id = :'a1'), 0, 'removing the goal removes its plans');

select * from finish();
rollback;
