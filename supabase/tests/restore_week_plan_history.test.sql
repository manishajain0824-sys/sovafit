begin;
select plan(26);

-- restore_week_plan_from_history (20261223900000): who may restore, against which goal, and what it keeps.
create function tests.rw_err(p_sql text) returns text language plpgsql as $$
declare v_state text; v_hint text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint;
  return v_state || ':' || coalesce(v_hint, '');
end;
$$;
grant execute on function tests.rw_err(text) to anon, authenticated;

select tests.create_user('rw-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('rw-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('rw-a2@t.local', 'Client A2') as a2 \gset
select tests.create_user('rw-a3@t.local', 'Client A3') as a3 \gset
select tests.create_user('rw-a4@t.local', 'Client A4') as a4 \gset
select tests.create_user('rw-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_workspace('RW A', :'coach_a') as ws_a \gset
select tests.create_workspace('RW B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_a', :'a3');
select tests.add_client(:'ws_a', :'a4');
update public.profiles set time_zone = 'Etc/UTC' where id in (:'a1', :'a2', :'a3', :'a4');
insert into public.nutrition_targets (workspace_id, client_id, calories, protein_g, carbs_g, fat_g, min_calories) values
  (:'ws_a', :'a1', 2000, 150, 200, 67, 1500), (:'ws_a', :'a2', 2000, 150, 200, 67, 1500),
  (:'ws_a', :'a3', 2000, 150, 200, 67, 1500), (:'ws_a', :'a4', 2000, 150, 200, 67, 1500);

-- A1: an old zigzag plan (kept in history), a plain plan in force today, and an older row that must stay.
insert into public.nutrition_week_plans (workspace_id, client_id, effective_from, pattern, high_days, extra_protein_g, extra_carbs_g, extra_fat_g) values
  (:'ws_a', :'a1', current_date - 10, 'zigzag', '{1,3,5}', 20, 30, 0),
  (:'ws_a', :'a1', current_date, 'linear', null, null, null, null);
select to_jsonb(p) as old_snap from public.nutrition_week_plans p where client_id = :'a1' and effective_from = current_date - 10 \gset
-- The old plan's first writer is gone: the snapshot points at nobody.
insert into public.nutrition_week_plan_history (workspace_id, client_id, effective_from, snapshot, goal_calories)
  values (:'ws_a', :'a1', current_date, (:'old_snap')::jsonb || jsonb_build_object('created_by', gen_random_uuid()), 2000)
  returning id as hist \gset
-- A2 has a history row of their own.
insert into public.nutrition_week_plan_history (workspace_id, client_id, effective_from, snapshot, goal_calories)
  values (:'ws_a', :'a2', current_date, (:'old_snap')::jsonb || jsonb_build_object('client_id', :'a2'::uuid), 2000)
  returning id as hist_a2 \gset

-- A3 (paused) and A4 (a plan dated in the future) each have a history row.
insert into public.paused_clients (workspace_id, user_id) values (:'ws_a', :'a3');
insert into public.nutrition_week_plan_history (workspace_id, client_id, effective_from, snapshot, goal_calories)
  values (:'ws_a', :'a3', current_date, (:'old_snap')::jsonb || jsonb_build_object('client_id', :'a3'::uuid), 2000) returning id as hist_a3 \gset
insert into public.nutrition_week_plan_history (workspace_id, client_id, effective_from, snapshot, goal_calories)
  values (:'ws_a', :'a4', current_date + 14, (:'old_snap')::jsonb || jsonb_build_object('client_id', :'a4'::uuid, 'effective_from', current_date + 14), 2000)
  returning id as hist_a4 \gset
insert into public.nutrition_week_plans (workspace_id, client_id, effective_from, pattern) values (:'ws_a', :'a4', current_date, 'linear');

-- Who may restore ---------------------------------------------------------------------------------------------------
select tests.act_as_anon();
select is(tests.rw_err(format('select public.restore_week_plan_from_history(%L)', :'hist')), '42501:', 'signed out: refused');
reset role;
select tests.act_as(:'a1');
select is(tests.rw_err(format('select public.restore_week_plan_from_history(%L)', :'hist')), '42501:', 'the client cannot restore their own plan');
reset role;
select tests.act_as(:'coach_b');
select is(tests.rw_err(format('select public.restore_week_plan_from_history(%L)', :'hist')), '42501:', 'another workspace''s coach is refused (cross-workspace)');
reset role;

-- Validated against the goal as it is now ---------------------------------------------------------------------------
-- The lower days take back 22.5 g of carbs; with 10 g in the goal that is below 0: it does not fit. (A day under the
-- recommended lowest alone is restored: week_plan_under_minimum.test.sql.)
update public.nutrition_targets set carbs_g = 10 where client_id = :'a1';
select tests.act_as(:'coach_a');
select is(tests.rw_err(format('select public.restore_week_plan_from_history(%L)', :'hist')), '23514:does_not_fit_goal', 'a plan that does not fit the goal as it is now is refused');
reset role;
select is((select restored_at from public.nutrition_week_plan_history where id = :'hist'), null, 'and the history row is left unrestored');
select is((select count(*)::int from public.nutrition_week_plans where client_id = :'a1'), 2, 'and no plan row changed');

-- One client's history cannot be reached through another's id: the coach of A restores A2's row only for A2 ----------
update public.nutrition_targets set min_calories = 1500, carbs_g = 200 where client_id = :'a1';
select tests.act_as(:'coach_a');
select is(tests.rw_err(format('select public.restore_week_plan_from_history(%L)', :'hist_a2')), 'ok', 'the coach restores A2''s own row, onto A2');
select is(tests.rw_err(format('select public.restore_week_plan_from_history(%L)', gen_random_uuid())), '42501:', 'an id that does not exist is refused the same way');
reset role;
select is((select count(*)::int from public.nutrition_week_plans where client_id = :'a1'), 2, 'A1''s plans are untouched by the restore for A2');

-- The plan in force today now carries seven day overrides (a goal change would have reset them; the goal fits again here).
select set_config('app.keep_day_overrides', '1', true);
update public.nutrition_week_plans set day_overrides = (
  select jsonb_object_agg(d::text, jsonb_build_object('calories', case d when 1 then 1900 when 2 then 2100 else 2000 end,
    'protein', 150, 'carbs', 200, 'fat', 60, 'higher', false)) from generate_series(1, 7) d)
  where client_id = :'a1' and effective_from = current_date;
select set_config('app.keep_day_overrides', '', true);
select isnt((select day_overrides from public.nutrition_week_plans where client_id = :'a1' and effective_from = current_date), null::jsonb, 'setup: today''s plan has its day overrides');

-- A fitting restore keeps everything ---------------------------------------------------------------------------------
select tests.act_as(:'coach_a');
select is(tests.rw_err(format('select public.restore_week_plan_from_history(%L)', :'hist')), 'ok', 'once the goal fits, the coach restores (the first writer being gone is no error)');
reset role;
select is((select created_by from public.nutrition_week_plans where client_id = :'a1' and effective_from = current_date), :'coach_a'::uuid, 'the restored plan is written by the restoring coach');
select is((select count(*)::int from public.nutrition_week_plans where client_id = :'a1' and effective_from = current_date - 10), 1, 'the older plan row is still there');
select is((select count(*)::int from public.nutrition_week_plan_history where client_id = :'a1' and reason = 'replaced by restore' and snapshot->>'pattern' = 'linear'), 1,
  'the plan that was in force today is kept in history, not lost');
select is((select count(*)::int from public.nutrition_week_plan_history where id = :'hist' and restored_by = :'coach_a'::uuid and restored_at is not null), 1, 'the original history row stays, marked restored');
select tests.act_as(:'coach_a');
select is(tests.rw_err(format('select public.restore_week_plan_from_history(%L)', :'hist')), '55000:already_restored', 'and it restores once');
reset role;

-- A paused client, a coach without two-step, a future-dated plan, and restoring the replaced plan again ----------------
select tests.act_as(:'coach_a');
select is(tests.rw_err(format('select public.restore_week_plan_from_history(%L)', :'hist_a3')), 'PT429:client_paused', 'a paused client''s plan is not restored');
reset role;
select tests.act_as_session(:'coach_a', gen_random_uuid(), 'aal1');
select is(tests.rw_err(format('select public.restore_week_plan_from_history(%L)', :'hist_a4')), '42501:', 'a coach whose session did not pass two-step is refused');
reset role;
select is((select restored_at from public.nutrition_week_plan_history where id = :'hist_a4'), null, 'and nothing was restored');
select tests.act_as(:'coach_a');
select is(tests.rw_err(format('select public.restore_week_plan_from_history(%L)', :'hist_a4')), 'ok', 'a plan dated in the future is restored on its own date');
reset role;
select is((select count(*)::int from public.nutrition_week_plans where client_id = :'a4' and effective_from = current_date + 14), 1, 'it is back at its future date');
select is((select count(*)::int from public.nutrition_week_plans where client_id = :'a4' and effective_from = current_date and pattern = 'linear'), 1, 'and the plan in force today is untouched');
-- The plan that day-override restore replaced is in history with its override, and can be restored again.
select id as hist_back from public.nutrition_week_plan_history
  where client_id = :'a1' and reason = 'replaced by restore' and jsonb_typeof(snapshot->'day_overrides') = 'object' \gset
select isnt(:'hist_back'::uuid, null::uuid, 'the replaced plan was kept with its day override');
select tests.act_as(:'coach_a');
select is(tests.rw_err(format('select public.restore_week_plan_from_history(%L)', :'hist_back')), 'ok', 'it can be restored again');
reset role;
select is((select day_overrides->'1'->>'calories' from public.nutrition_week_plans where client_id = :'a1' and effective_from = current_date), '1900', 'with its day override back');
select is((select count(*)::int from public.nutrition_week_plan_history where client_id = :'a1' and reason = 'replaced by restore'), 2, 'and the plan that was replaced this time is kept as well');

select * from finish();
rollback;
