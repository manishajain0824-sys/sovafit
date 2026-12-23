begin;
select plan(60);

-- Food review pass 2b (migration 20261222800000_food_review_pass2b.sql):
--   1  a goal change resets a saved weekly plan that no longer fits (client edit, coach floor, restore), and the saves still refuse
--   8  save_nutrition_week_plan_days refuses grams that do not match a day's kcal
--   10 log_planned_item serialises a double tap on the meal id

create function tests.p2b_err(p_sql text) returns text language plpgsql as $$
declare v_state text; v_hint text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint;
  return v_state || ':' || coalesce(v_hint, '');
end;
$$;
-- A week from Monday-first kcal values with fixed grams (150 / 200 / 60 = 1,940 kcal worth).
create function tests.p2b_week(variadic k int[]) returns text language sql as $$
  select jsonb_object_agg(i::text, jsonb_build_object('calories', k[i], 'protein', 150, 'carbs', 200, 'fat', 60, 'higher', false))::text
  from generate_subscripts(k, 1) i;
$$;
create function tests.p2b_days(p_ws uuid, p_client uuid, p_days text, p_from text default null) returns text language sql as $$
  select tests.p2b_err(format('select public.save_nutrition_week_plan_days(%L, %L, %L::date, %L::jsonb)', p_ws, p_client,
    coalesce(p_from, current_date::text), p_days));
$$;
grant execute on function tests.p2b_err(text), tests.p2b_week(int[]), tests.p2b_days(uuid, uuid, text, text) to anon, authenticated;

select tests.create_user('p2b-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('p2b-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('p2b-a2@t.local', 'Client A2') as a2 \gset
select tests.create_user('p2b-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('p2b-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('P2B A', :'coach_a') as ws_a \gset
select tests.create_workspace('P2B B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_b', :'b1');
-- 2,000 kcal, coach floor 1,500. (Client times are UTC, so "today" is the database's today.)
insert into public.nutrition_targets (workspace_id, client_id, calories, protein_g, carbs_g, fat_g, min_calories) values
  (:'ws_a', :'a1', 2000, 150, 200, 67, 1500), (:'ws_a', :'a2', 2000, 150, 200, 67, 1500), (:'ws_b', :'b1', 2000, 150, 200, 67, 1500);
update public.profiles set time_zone = 'Etc/UTC' where id in (:'a1', :'a2', :'b1');

-- Plans (as postgres): A1 zigzag now, a zigzag from 10 days ago (history), a future training/rest; B1 the same zigzag.
-- Zigzag 1,3,5 higher: +20 protein +30 carbs (200 kcal) -> lower days 2,000 - 150 = 1,850.
insert into public.nutrition_week_plans (workspace_id, client_id, effective_from, pattern, high_days, extra_protein_g, extra_carbs_g, extra_fat_g) values
  (:'ws_a', :'a1', current_date - 10, 'zigzag', '{1,3,5}', 20, 30, 0),
  (:'ws_a', :'a1', current_date, 'zigzag', '{1,3,5}', 20, 30, 0),
  (:'ws_a', :'a1', current_date + 14, 'zigzag', '{1,3,5}', 20, 30, 0),
  (:'ws_b', :'b1', current_date, 'zigzag', '{1,3,5}', 20, 30, 0);
insert into public.nutrition_week_plans (workspace_id, client_id, effective_from, pattern, train_protein_g, train_carbs_g, train_fat_g,
  rest_protein_g, rest_carbs_g, rest_fat_g) values (:'ws_a', :'a2', current_date - 3, 'training_rest', 0, 25, 0, 0, -100, 0);

select ok(not has_function_privilege('authenticated', 'private.week_plan_revalidate_after_goal()', 'execute')
  and not has_function_privilege('anon', 'private.week_plan_revalidate_after_goal()', 'execute'),
  'the revalidation trigger function is not callable through the API');
select ok((select p.prosecdef and p.proconfig = array['search_path=""'] from pg_proc p
  where p.oid = 'private.week_plan_revalidate_after_goal()'::regprocedure), 'it is security definer with search_path pinned');
select ok((select p.proconfig = array['search_path=""'] from pg_proc p
  where p.oid = 'public.mark_food_notes_seen(uuid, uuid, timestamptz)'::regprocedure), 'mark_food_notes_seen keeps its pinned search_path');

-- A goal change that still fits keeps every plan ------------------------------------------------------------------------------
select tests.act_as(:'a1');
select lives_ok(format($$select public.set_my_nutrition_goal(%L, 1950, 150, 200, 67, '')$$, :'ws_a'), 'the client lowers the goal a little');
reset role;
select is((select count(*)::int from public.nutrition_week_plans where client_id = :'a1' and pattern = 'zigzag'), 3,
  'the three zigzag plans still fit (lower days 1,800, over the 1,500 floor) and stay');

-- 1. Refuse + reset: the client lowers the goal under what the plan allows ------------------------------------------------------
-- Goal 1,600: lower days would be 1,450, under the 1,500 floor. The current and the future plan reset; history stays.
select tests.act_as(:'a1');
select lives_ok(format($$select public.set_my_nutrition_goal(%L, 1600, 150, 200, 67, '')$$, :'ws_a'), 'the client lowers the goal to 1,600');
reset role;
select is((select array_agg(effective_from - current_date || ':' || pattern order by effective_from) from public.nutrition_week_plans where client_id = :'a1'),
  array['-10:zigzag', '0:linear', '14:linear'], 'the plan in force and the future plan are reset to linear; the old one is history');
select is((select num_nonnulls(high_days, extra_protein_g, extra_carbs_g, extra_fat_g) from public.nutrition_week_plans
  where client_id = :'a1' and effective_from = current_date), 0, 'a reset row carries no zigzag numbers');
select is((select pattern from public.nutrition_week_plans where client_id = :'b1' and effective_from = current_date), 'zigzag',
  'another workspace''s client plan is not touched (cross-workspace)');
select is((select pattern from public.nutrition_week_plans where client_id = :'a2'), 'training_rest', 'another client''s plan is not touched (cross-client)');
select is((select count(*)::int from public.nutrition_week_plans where client_id = :'a2'), 1, 'and has no new row');

select is((select count(*)::int from public.nutrition_week_plan_history where client_id = :'a1' and reason = 'goal changed'
  and snapshot ->> 'pattern' = 'zigzag'), 2, 'each reset plan (current and future) is kept as a history row with the reason "goal changed"');
select is((select count(*)::int from public.nutrition_week_plan_history where client_id = :'b1'), 0, 'nothing is kept for a plan that was not reset');

-- A coach raising the floor does the same for another client: training/rest rest day 2,000 - 400 = 1,600 < 1,700.
select tests.act_as(:'coach_a');
select lives_ok(format($$update public.nutrition_targets set min_calories = 1700 where client_id = %L$$, :'a2'), 'the coach raises A2''s floor to 1,700');
reset role;
select is((select array_agg(effective_from - current_date || ':' || pattern order by effective_from) from public.nutrition_week_plans where client_id = :'a2'),
  array['-3:training_rest', '0:linear'], 'the past training / rest plan stays; a linear plan takes over from today');
select is((select reason || ':' || (snapshot ->> 'pattern') || ':' || (snapshot ->> 'rest_carbs_g') from public.nutrition_week_plan_history where client_id = :'a2'),
  'goal changed:training_rest:-100.0', 'and the whole training / rest plan is kept in history');

-- Refuse: the save functions still say no to what a goal change made impossible -------------------------------------------------
select tests.act_as(:'coach_a');
select is(tests.p2b_days(:'ws_a', :'a1', tests.p2b_week(2000, 2000, 2000, 2000, 2000, 2000, 2000)), '23514:week_total_changed',
  'saving a week still at the old 2,000 goal is refused');
select is(tests.p2b_days(:'ws_a', :'a1', tests.p2b_week(1600, 1600, 1600, 1600, 1600, 1600, 1600)), 'ok', 'a week at the new goal saves');
select is(tests.p2b_days(:'ws_a', :'a1', tests.p2b_week(1400, 1700, 1700, 1700, 1700, 1700, 1700)), '23514:below_floor', 'and a day under the floor is refused');

-- Per-day overrides: a goal change that breaks the week total resets them ---------------------------------------------------------
reset role;
select is((select day_overrides is not null from public.nutrition_week_plans where client_id = :'a1' and effective_from = current_date), true,
  'the saved per-day plan is there');
select tests.act_as(:'a1');
select lives_ok(format($$select public.set_my_nutrition_goal(%L, 1700, 150, 200, 67, '')$$, :'ws_a'), 'the client raises the goal to 1,700 (week would be 11,900)');
reset role;
select is((select day_overrides is null and pattern = 'linear' from public.nutrition_week_plans where client_id = :'a1' and effective_from = current_date),
  true, 'the per-day plan no longer adds up to 7 x the goal: reset to a plain linear plan');

-- Rounding tolerance: a goal change that keeps the week within 7 kcal keeps the overrides --------------------------------------------
select tests.act_as(:'coach_a');
select is(tests.p2b_days(:'ws_a', :'a1', tests.p2b_week(1700, 1700, 1700, 1700, 1700, 1700, 1700)), 'ok', 'a week at 1,700 saves');
reset role;
update public.nutrition_targets set protein_g = 140 where client_id = :'a1';
select is((select day_overrides is not null from public.nutrition_week_plans where client_id = :'a1' and effective_from = current_date), true,
  'a macro change that leaves the kcal week intact keeps the per-day plan');

-- "Keep mine" / "Restore the coach's numbers" go through the same revalidation -------------------------------------------------------
select tests.act_as(:'coach_a');
select lives_ok(format($$select public.set_nutrition_targets(%L, %L, 1700, 140, 200, 67)$$, :'ws_a', :'a1'), 'the coach sets 1,700 as their goal');
select tests.act_as(:'a1');
select lives_ok(format($$select public.set_my_nutrition_goal(%L, 1600, 140, 200, 67, 'too much')$$, :'ws_a'), 'the client edits it to 1,600 (the week is 11,900: reset)');
reset role;
select is((select pattern || ':' || (day_overrides is null)::text from public.nutrition_week_plans where client_id = :'a1' and effective_from = current_date),
  'linear:true', 'the per-day plan was reset by the client edit');
select tests.act_as(:'coach_a');
select tests.p2b_days(:'ws_a', :'a1', tests.p2b_week(1600, 1600, 1600, 1600, 1600, 1600, 1600)) as saved_for_mine \gset
select is(:'saved_for_mine'::text, 'ok', 'the coach saves a week for the client''s 1,600 ("Keep mine")');
reset role;
select id as edit1 from public.nutrition_goal_changes where client_id = :'a1' and kind = 'client_edit' and review is null order by created_at desc limit 1 \gset
select tests.act_as(:'coach_a');
select lives_ok(format($$select public.review_nutrition_goal_change(%L, 'keep')$$, :'edit1'), '"Keep mine" keeps the edit');
reset role;
select is((select day_overrides is not null from public.nutrition_week_plans where client_id = :'a1' and effective_from = current_date), true,
  'keeping the client''s goal leaves the per-day plan that fits it');
select tests.act_as(:'a1');
select public.set_my_nutrition_goal(:'ws_a', 1601, 140, 180, 60, '');
select is((select day_overrides is not null from public.nutrition_week_plans where client_id = :'a1' and effective_from = current_date), true, 'a client edit within 7 kcal a week keeps the per-day plan');
reset role;
select id as edit2 from public.nutrition_goal_changes where client_id = :'a1' and kind = 'client_edit' and review is null order by created_at desc limit 1 \gset
select tests.act_as(:'coach_a');
select lives_ok(format($$select public.review_nutrition_goal_change(%L, 'restore')$$, :'edit2'), '"Restore" puts the coach''s numbers back');
reset role;
select is((select pattern || ':' || (day_overrides is null)::text from public.nutrition_week_plans where client_id = :'a1' and effective_from = current_date),
  'linear:true', 'the restored goal no longer matches the saved week: reset');

-- The reset is kept, shown and restorable ---------------------------------------------------------------------------------------------
select id as hist from public.nutrition_week_plan_history where client_id = :'a1' and effective_from = current_date
  and snapshot -> 'day_overrides' is not null and snapshot ->> 'pattern' = 'linear' order by created_at desc limit 1 \gset
select is((select reason || ':' || (snapshot -> 'day_overrides' -> '1' ->> 'calories') from public.nutrition_week_plan_history where id = :'hist'),
  'goal changed:1600', 'the history row keeps the old per-day plan and the reason');
-- Who can read or write the history table
select tests.act_as(:'a2');
select is((select count(*)::int from public.nutrition_week_plan_history where client_id = :'a1'), 0, 'another client reads none of A1''s history (cross-client)');
select tests.act_as(:'a1');
select ok((select count(*) from public.nutrition_week_plan_history where client_id = :'a1') > 0, 'A1 reads their own history');
select throws_ok(format($$insert into public.nutrition_week_plan_history (workspace_id, client_id, effective_from, snapshot) values (%L, %L, current_date, '{}')$$, :'ws_a', :'a1'),
  '42501', null, 'a signed-in user cannot insert history');
select throws_ok(format($$update public.nutrition_week_plan_history set reason = 'goal changed' where id = %L$$, :'hist'), '42501', null, 'cannot update history');
select throws_ok(format($$delete from public.nutrition_week_plan_history where id = %L$$, :'hist'), '42501', null, 'cannot delete history');
select tests.act_as(:'coach_a');
select throws_ok(format($$update public.nutrition_week_plan_history set restored_at = null where id = %L$$, :'hist'), '42501', null, 'even the coach cannot write it directly');
select throws_ok(format($$delete from public.nutrition_week_plan_history where id = %L$$, :'hist'), '42501', null, 'or delete it');
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.nutrition_week_plan_history where client_id = :'a1'), 0, 'another workspace''s coach reads none of it');
reset role;
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.nutrition_week_plan_history where client_id = :'a1'), 5, 'the coach reads the history');
select is(tests.p2b_err(format('select public.restore_week_plan_from_history(%L)', :'hist')), '23514:does_not_fit_goal',
  'restoring a plan that does not fit the goal as it is now is refused');
reset role;
update public.nutrition_targets set calories = 1600, min_calories = 1500 where client_id = :'a1';
select tests.act_as(:'coach_b');
select is(tests.p2b_err(format('select public.restore_week_plan_from_history(%L)', :'hist')), '42501:', 'another workspace''s coach cannot restore it (cross-workspace)');
select is((select count(*)::int from public.nutrition_week_plan_history), 0, 'and cannot read the history');
select tests.act_as(:'a2');
select is(tests.p2b_err(format('select public.restore_week_plan_from_history(%L)', :'hist')), '42501:', 'another client cannot restore it (cross-client)');
select tests.act_as(:'coach_a');
select is(tests.p2b_err(format('select public.restore_week_plan_from_history(%L)', :'hist')), 'ok', 'once the goal fits again the coach restores the plan');
select is((select day_overrides -> '1' ->> 'calories' from public.nutrition_week_plans where client_id = :'a1' and effective_from = current_date), '1600',
  'the old per-day plan is back');
select is(tests.p2b_err(format('select public.restore_week_plan_from_history(%L)', :'hist')), '55000:already_restored', 'it can be restored once');
reset role;

-- Restore brings back the whole training / rest plan (from today; the past row is not rewritten)
select id as hist_a2 from public.nutrition_week_plan_history where client_id = :'a2' \gset
update public.nutrition_targets set min_calories = 1500 where client_id = :'a2';
-- The coach who first wrote that plan has since been deleted: the snapshot's created_by points at nobody.
update public.nutrition_week_plan_history set snapshot = snapshot || jsonb_build_object('created_by', gen_random_uuid()) where id = :'hist_a2';
select tests.act_as(:'coach_a');
select is(tests.p2b_err(format('select public.restore_week_plan_from_history(%L)', :'hist_a2')), 'ok', 'the coach restores the training / rest plan once the floor fits');
reset role;
select is((select created_by from public.nutrition_week_plans where client_id = :'a2' and effective_from = current_date), :'coach_a'::uuid,
  'even when the plan''s first writer is gone (the restore is written by the coach who restores it, not 23503)');
select ok(pg_get_functiondef('public.restore_week_plan_from_history(uuid)'::regprocedure) like '%''created_by'', v_uid%',
  'the restore sets created_by to the caller');
select is((select array_agg(effective_from - current_date || ':' || pattern order by effective_from) from public.nutrition_week_plans where client_id = :'a2'),
  array['-3:training_rest', '0:training_rest'], 'it is back as the plan in force from today');
select is((select array[train_carbs_g, rest_carbs_g] from public.nutrition_week_plans where client_id = :'a2' and effective_from = current_date),
  array[25, -100]::numeric[], 'with all its numbers');

-- 8. grams vs kcal ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'coach_a');
select is(tests.p2b_days(:'ws_a', :'a1', (select jsonb_set(tests.p2b_week(1700, 1700, 1700, 1700, 1700, 1700, 1700)::jsonb, '{3}',
  '{"calories": 1700, "protein": 0, "carbs": 0, "fat": 0, "higher": false}'::jsonb)::text)), '23514:macros_off_kcal', 'a 1,700 kcal day with 0 g is refused');
select is(tests.p2b_days(:'ws_a', :'a1', (select jsonb_set(tests.p2b_week(1700, 1700, 1700, 1700, 1700, 1700, 1700)::jsonb, '{3}',
  '{"calories": 1700, "protein": 400, "carbs": 400, "fat": 100, "higher": false}'::jsonb)::text)), '23514:macros_off_kcal', 'and grams worth more than twice the kcal');

-- Date validation: 2026-02-31 does not exist -------------------------------------------------------------------------------------------
select is(tests.p2b_err(format($$select public.save_nutrition_week_plan_days(%L, %L, '2026-02-31'::date, %L::jsonb)$$, :'ws_a', :'a1',
  tests.p2b_week(1700, 1700, 1700, 1700, 1700, 1700, 1700))), '22008:', 'a date that does not exist is refused');

-- 10. double tap -----------------------------------------------------------------------------------------------------------------
reset role;
select ok(pg_get_functiondef('public.log_planned_item(uuid, uuid, date, uuid, timestamptz, text)'::regprocedure) like '%pg_advisory_xact_lock%log_planned_item:%',
  'log_planned_item takes a lock on the meal id before checking for an existing meal (a double tap returns the first meal)');
select ok((select p.prosecdef and p.proconfig = array['search_path=""'] from pg_proc p
  where p.oid = 'public.log_planned_item(uuid, uuid, date, uuid, timestamptz, text)'::regprocedure), 'and keeps security definer with search_path pinned');

select * from finish();
rollback;
