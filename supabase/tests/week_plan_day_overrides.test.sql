begin;
select plan(21);

create function tests.wpd_err(p_sql text) returns text language plpgsql as $$
declare v_state text; v_hint text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint;
  return v_state || ':' || coalesce(v_hint, '');
end;
$$;
create function tests.wpd(p_ws uuid, p_client uuid, p_days text, p_from date default current_date) returns text
language sql as $$
  select tests.wpd_err(format('select public.save_nutrition_week_plan_days(%L, %L, %L, %L::jsonb)', p_ws, p_client, p_from, p_days));
$$;
-- A week of 7 days from Monday-first kcal values (grams fixed; only kcal and the floor matter here).
create function tests.wpd_week(variadic k int[]) returns text language sql as $$
  select jsonb_object_agg(i::text, jsonb_build_object('calories', k[i], 'protein', 150, 'carbs', 200, 'fat', 60))::text
  from generate_subscripts(k, 1) i;
$$;
grant execute on function tests.wpd_err(text), tests.wpd(uuid, uuid, text, date), tests.wpd_week(int[]) to anon, authenticated;

select tests.create_user('wpd-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('wpd-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('wpd-a2@t.local', 'Client A2') as a2 \gset
select tests.create_user('wpd-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('wpd-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('WPD A', :'coach_a') as ws_a \gset
select tests.create_workspace('WPD B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_b', :'b1');
-- a1: 2,000 kcal, coach floor 1,500 (week total 14,000). a2: no goal.
insert into public.nutrition_targets (workspace_id, client_id, calories, protein_g, carbs_g, fat_g, min_calories) values
  (:'ws_a', :'a1', 2000, 150, 200, 67, 1500),
  (:'ws_b', :'b1', 2000, 150, 200, 67, null);

select ok(not has_function_privilege('anon', 'public.save_nutrition_week_plan_days(uuid, uuid, date, jsonb, boolean, boolean, text)', 'execute'),
  'anon cannot call the day save');
select ok((select p.prosecdef and p.proconfig = array['search_path=""'] from pg_proc p
  where p.oid = 'public.save_nutrition_week_plan_days(uuid, uuid, date, jsonb, boolean, boolean, text)'::regprocedure),
  'the day save is security definer with search_path pinned');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'save_nutrition_week_plan'),
  1, 'the old save_nutrition_week_plan is untouched (one signature)');

select tests.act_as(:'coach_a');
select is(tests.wpd(:'ws_a', :'a1', tests.wpd_week(2000, 2000, 2000, 2000, 2300, 1850, 1850)), 'ok',
  'a week with Friday up 300 and the six others down 50 each saves (total 14,000)');
select is((select day_overrides -> '5' ->> 'calories' from public.nutrition_week_plans where client_id = :'a1'), '2300',
  'the typed day is stored');
select is((select pattern from public.nutrition_week_plans where client_id = :'a1'), 'linear', 'the row is a linear plan with overrides');
select is(tests.wpd(:'ws_a', :'a1', tests.wpd_week(2000, 2000, 2000, 2000, 2000, 2000, 2003)), 'ok', 'rounding up to 7 kcal off the total is allowed');
select is(tests.wpd(:'ws_a', :'a1', tests.wpd_week(2000, 2000, 2000, 2000, 2000, 2000, 2008)), '23514:week_total_changed',
  'a week that no longer adds up to 14,000 is refused');
select is(tests.wpd(:'ws_a', :'a1', tests.wpd_week(1450, 1450, 1450, 1450, 3000, 2600, 2600)), '23514:below_floor',
  'a day under the 1,500 floor is refused even if the total is right');
select is(tests.wpd(:'ws_a', :'a1', tests.wpd_week(1500, 1500, 1500, 1500, 2667, 2667, 2666)), 'ok', 'days exactly at the floor save');
select is(tests.wpd(:'ws_a', :'a1', '{"1":{"calories":2000,"protein":150,"carbs":200,"fat":60}}'), '22023:bad_days', 'fewer than seven days is refused');
select is(tests.wpd(:'ws_a', :'a1', replace(tests.wpd_week(2000, 2000, 2000, 2000, 2000, 2000, 2000), '"protein": 150', '"protein": -1')),
  '22023:bad_number', 'a negative macro is refused');
select is(tests.wpd(:'ws_a', :'a1', replace(tests.wpd_week(2000, 2000, 2000, 2000, 2000, 2000, 2000), '2000', '"NaN"')),
  '22023:bad_number', 'a string is not a number');
select is(tests.wpd(:'ws_a', :'b1', tests.wpd_week(2000, 2000, 2000, 2000, 2000, 2000, 2000)), '42501:',
  'cross-client: a client of another workspace is refused');
select is(tests.wpd(:'ws_b', :'b1', tests.wpd_week(2000, 2000, 2000, 2000, 2000, 2000, 2000)), '42501:',
  'cross-workspace: coach A cannot save into workspace B');
select is(tests.wpd(:'ws_a', :'a2', tests.wpd_week(2000, 2000, 2000, 2000, 2000, 2000, 2000)), '55000:no_base_goal', 'a plan needs the daily goal');

-- The old function over a row with overrides clears them
select is(tests.wpd_err(format($$select public.save_nutrition_week_plan(%L, %L, current_date, '{"pattern":"linear"}')$$, :'ws_a', :'a1')), 'ok',
  'the old function still saves a linear plan');
select is((select day_overrides from public.nutrition_week_plans where client_id = :'a1'), null,
  'saving with the old function drops the day overrides');
reset role;
select is(tests.wpd_err(format($$update public.nutrition_week_plans set pattern = 'zigzag', high_days = '{1}', extra_carbs_g = 10,
  extra_protein_g = 0, extra_fat_g = 0, day_overrides = '{}' where client_id = %L$$, :'a1')), 'ok',
  'the trigger clears overrides on any other write, so the table check cannot be tripped');

-- Another coach / the client cannot read or write
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.nutrition_week_plans where client_id = :'a1'), 0, 'coach B cannot read workspace A plans');
select tests.act_as(:'a1');
select is(tests.wpd(:'ws_a', :'a1', tests.wpd_week(2000, 2000, 2000, 2000, 2000, 2000, 2000)), '42501:', 'a client cannot save a plan');

select * from finish();
rollback;
