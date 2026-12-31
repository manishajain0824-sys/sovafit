-- Weekly plan days under the recommended lowest (20261230500000): saved and answered with under_minimum; 300 g and no
-- macro under 0 stay hard; a goal change keeps a plan the coach saved low; other workspaces and clients still cannot.
begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

create function tests.wum(p_ws uuid, p_client uuid, p_plan text) returns jsonb language sql as $$
  select public.save_nutrition_week_plan(p_ws, p_client, current_date, p_plan::jsonb) - 'id'
$$;
create function tests.wum_err(p_ws uuid, p_client uuid, p_plan text) returns text language plpgsql as $$
declare
  v_hint text;
begin
  perform public.save_nutrition_week_plan(p_ws, p_client, current_date, p_plan::jsonb);
  return 'ok';
exception when others then
  get stacked diagnostics v_hint = pg_exception_hint;
  return sqlstate || ':' || coalesce(v_hint, '');
end;
$$;
grant execute on function tests.wum(uuid, uuid, text), tests.wum_err(uuid, uuid, text) to authenticated, anon;

select tests.create_user('coach-a@wum.test', 'Coach A') as coach_a \gset
select tests.create_user('coach-b@wum.test', 'Coach B') as coach_b \gset
select tests.create_user('a1@wum.test', 'A1') as a1 \gset
select tests.create_user('a2@wum.test', 'A2') as a2 \gset
select tests.create_workspace('WUM A', :'coach_a') as ws_a \gset
select tests.create_workspace('WUM B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
insert into public.nutrition_targets (workspace_id, client_id, calories, protein_g, carbs_g, fat_g, min_calories) values
  (:'ws_a', :'a1', 1550, 155, 138, 42, 1333), (:'ws_a', :'a2', 2000, 150, 200, 67, null);
update public.profiles set time_zone = 'Etc/UTC' where id in (:'a1', :'a2');

select tests.act_as(:'coach_a');
-- Weekends +200 kcal: lower days 1,550 - 80 = 1,470.
select is(tests.wum(:'ws_a', :'a1', '{"pattern":"zigzag","highDays":[6,7],"extra":{"protein":0,"carbs":50,"fat":0}}'),
  '{"floor_kcal": 1333, "lowest_kcal": 1470, "under_minimum": false}'::jsonb, 'over the floor: not under the minimum');
select ok((select (public.save_nutrition_week_plan(:'ws_a', :'a1', current_date,
  '{"pattern":"zigzag","highDays":[6,7],"extra":{"protein":0,"carbs":50,"fat":0}}') ->> 'id')::uuid = p.id
  from public.nutrition_week_plans p where p.client_id = :'a1'), 'the answer carries the plan''s id');
-- +600 kcal on weekends: lower days 1,550 - 240 = 1,310.
select is(tests.wum(:'ws_a', :'a1', '{"pattern":"zigzag","highDays":[6,7],"extra":{"protein":0,"carbs":150,"fat":0}}'),
  '{"floor_kcal": 1333, "lowest_kcal": 1310, "under_minimum": true}'::jsonb, 'under the floor: saved and answered');
select is((select extra_carbs_g from public.nutrition_week_plans where client_id = :'a1'), 150.0, 'and it is stored as sent');
-- Scheduled: the worst week (3 higher days) counts: 1,550 - 450 = 1,100.
select is((public.save_nutrition_week_plan(:'ws_a', :'a1', current_date,
  '{"pattern":"zigzag","highDays":[6,7],"extra":{"protein":0,"carbs":150,"fat":0}}', false, true, '', 'scheduled') ->> 'lowest_kcal')::int,
  1100, 'scheduled high days answer the lowest of any week');
select is(tests.wum(:'ws_a', :'a1', '{"pattern":"training_rest","train":{"protein":0,"carbs":50,"fat":0},"rest":{"protein":0,"carbs":-100,"fat":0}}'),
  '{"floor_kcal": 1333, "lowest_kcal": 1150, "under_minimum": true}'::jsonb, 'training / rest answers the lower day kind');
select is(tests.wum(:'ws_a', :'a1', '{"pattern":"linear"}'),
  '{"floor_kcal": 1333, "lowest_kcal": 1550, "under_minimum": false}'::jsonb, 'Linear is the goal itself');
-- Hard errors stay.
select is(tests.wum_err(:'ws_a', :'a1', '{"pattern":"zigzag","highDays":[6,7],"extra":{"protein":0,"carbs":301,"fat":0}}'),
  '22023:bad_number', '300 g stays a hard end');
select is(tests.wum_err(:'ws_a', :'a1', '{"pattern":"zigzag","highDays":[5,6,7],"extra":{"protein":0,"carbs":200,"fat":0}}'),
  '23514:macro_below_zero', 'a lower day under 0 g stays refused');

-- A goal change keeps a plan the coach saved under the floor, as long as no hard rule breaks.
select tests.wum(:'ws_a', :'a1', '{"pattern":"zigzag","highDays":[6,7],"extra":{"protein":0,"carbs":150,"fat":0}}');
reset role;
update public.nutrition_targets set calories = 1560 where client_id = :'a1';
select is((select pattern from public.nutrition_week_plans where client_id = :'a1'), 'zigzag',
  'a small goal change does not undo a plan saved under the floor');
update public.nutrition_targets set carbs_g = 50 where client_id = :'a1';
select is((select pattern from public.nutrition_week_plans where client_id = :'a1'), 'linear',
  'a goal change that would take a macro under 0 still resets it');
-- And the coach can restore it once the hard rules fit, although it is under the floor.
select id as hist from public.nutrition_week_plan_history where client_id = :'a1' \gset
update public.nutrition_targets set carbs_g = 138 where client_id = :'a1';
select tests.act_as(:'coach_a');
select lives_ok(format('select public.restore_week_plan_from_history(%L)', :'hist'), 'the low plan can be restored');
reset role;
select is((select pattern from public.nutrition_week_plans where client_id = :'a1'), 'zigzag', 'and is back');

-- Access: unchanged.
select tests.act_as(:'coach_b');
select is(tests.wum_err(:'ws_a', :'a1', '{"pattern":"linear"}'), '42501:', 'another workspace''s coach cannot save (cross-workspace)');
select tests.act_as(:'a2');
select is(tests.wum_err(:'ws_a', :'a1', '{"pattern":"linear"}'), '42501:', 'another client cannot save (cross-client)');
select is((select count(*)::int from public.nutrition_week_plans where client_id = :'a1'), 0, 'and cannot read it');
reset role;
select ok(not has_function_privilege('anon', 'public.save_nutrition_week_plan(uuid, uuid, date, jsonb, boolean, boolean, text, text, date[])', 'execute'),
  'anon cannot call the save');

select * from finish();
rollback;
