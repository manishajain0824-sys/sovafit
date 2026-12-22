begin;
select plan(79);

-- 'ok', or '<sqlstate>:<hint>' of the error the statement raised (run as the current role).
create function tests.els_err(p_sql text) returns text language plpgsql as $$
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
-- Saves a plan for (ws, client) from today with the new params: 'ok' or '<sqlstate>:<hint>'.
create function tests.els_plan(p_ws uuid, p_client uuid, p_plan text, p_from text default 'weekdays',
  p_dates text default '{}') returns text language sql as $$
  select tests.els_err(format('select public.save_nutrition_week_plan(%L, %L, current_date, %L::jsonb, false, true, %L, %L, %L::date[])',
    p_ws, p_client, p_plan, '', p_from, p_dates));
$$;
create function tests.els_factor(p_ws uuid, p_client uuid, p_factor text) returns text language sql as $$
  select tests.els_err(format('select public.save_client_energy_settings(%L, %L, %L::numeric)', p_ws, p_client, p_factor));
$$;
grant execute on function tests.els_err(text), tests.els_plan(uuid, uuid, text, text, text),
  tests.els_factor(uuid, uuid, text) to anon, authenticated;

-- Fixtures (as postgres)
select tests.create_user('els-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('els-staff-a@t.local', 'Staff A') as staff_a \gset
select tests.create_user('els-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('els-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('els-a2@t.local', 'Client A2') as a2 \gset
select tests.create_user('els-a3@t.local', 'Client A3') as a3 \gset
select tests.create_user('els-a4@t.local', 'Client A4') as a4 \gset
select tests.create_user('els-a5@t.local', 'Client A5') as a5 \gset
select tests.create_user('els-a6@t.local', 'Client A6') as a6 \gset
select tests.create_user('els-a7@t.local', 'Client A7') as a7 \gset
select tests.create_user('els-a8@t.local', 'Client A8') as a8 \gset
select tests.create_user('els-a9@t.local', 'Client A9') as a9 \gset
select tests.create_user('els-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('ELS Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('ELS Workspace B', :'coach_b') as ws_b \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws_a', :'staff_a', 'staff');
select tests.add_client(:'ws_a', c) from unnest(array[:'a1', :'a2', :'a3', :'a4', :'a5', :'a6', :'a7', :'a8', :'a9']::uuid[]) c;
select tests.add_client(:'ws_b', :'b1');
update public.profiles set time_zone = 'UTC'
where id in (:'coach_a', :'staff_a', :'coach_b', :'a1', :'a2', :'a3', :'a4', :'a5', :'a6', :'a7', :'a8', :'a9', :'b1');
insert into public.nutrition_targets (workspace_id, client_id, calories, protein_g, carbs_g, fat_g)
select :'ws_a', c, 2400, 150, 250, 70 from unnest(array[:'a1', :'a2', :'a3', :'a4', :'a5', :'a6', :'a7', :'a8', :'a9']::uuid[]) c;
insert into public.nutrition_targets (workspace_id, client_id, calories, protein_g, carbs_g, fat_g) values (:'ws_b', :'b1', 2400, 150, 250, 70);

-- The day the test logs finish (the clients' zone is UTC), its ISO weekday, and the week around it.
select ((now() - interval '10 minutes') at time zone 'UTC')::date as logday \gset
select extract(isodow from :'logday'::date)::int as dow \gset
-- Three fixed higher weekdays that are not the log day, and a second day of the same week (not the log day).
select jsonb_build_array((:dow % 7) + 1, ((:dow + 1) % 7) + 1, ((:dow + 2) % 7) + 1)::text as highs_not_log \gset
select jsonb_build_array(:dow, (:dow % 7) + 1, ((:dow + 1) % 7) + 1)::text as highs_with_log \gset
select (case when :dow = 1 then :'logday'::date + 1 else :'logday'::date - 1 end) as other_day \gset
select public.client_today(:'a1', :'ws_a') as today \gset
select (:'today'::date - (extract(isodow from :'today'::date)::int - 1)) as monday \gset

\set zz '{"pattern":"zigzag","highDays":[6,7],"extra":{"protein":0,"carbs":60,"fat":0}}'
\set lin '{"pattern":"linear"}'

-- Structure -------------------------------------------------------------------------------------------------------------
select ok((select c.relrowsecurity from pg_class c where c.oid = 'public.client_energy_settings'::regclass),
  'RLS is enabled on client_energy_settings');
select ok(not has_table_privilege('anon', 'public.client_energy_settings', 'select')
  and not has_table_privilege('authenticated', 'public.client_energy_settings', 'insert')
  and not has_table_privilege('authenticated', 'public.client_energy_settings', 'update')
  and not has_table_privilege('authenticated', 'public.client_energy_settings', 'delete'),
  'anon reads nothing and signed-in users have no write privilege');
select ok(not has_function_privilege('anon', 'public.save_client_energy_settings(uuid, uuid, numeric)', 'execute')
  and has_function_privilege('authenticated', 'public.save_client_energy_settings(uuid, uuid, numeric)', 'execute'),
  'only signed-in users can call the settings save');
select ok(not has_function_privilege('authenticated', 'private.notify_extra_workout_day()', 'execute')
  and not has_function_privilege('authenticated', 'private.is_extra_lower_day(uuid, uuid, date)', 'execute'),
  'the alert helpers are not callable');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'save_nutrition_week_plan'),
  1, 'one save_nutrition_week_plan (the old signature is gone, no overload)');
select ok((select string_agg(pg_get_constraintdef(oid), ' ') from pg_constraint
  where conrelid = 'public.coach_notifications'::regclass and conname = 'coach_notifications_kind_check')
  like '%metric_logged%metric_changed%hand_back_request%nutrition_goal_changed%workout_swapped%meal_plan_swapped%extra_workout_day%',
  'every earlier bell kind is still allowed, and extra_workout_day is added');
select ok((select pg_get_constraintdef(oid) from pg_constraint
  where conrelid = 'public.automation_settings'::regclass and conname = 'automation_settings_key_check')
  like '%checkin_reminder%missed_session%quiet_week%rescan%extra_workout_day%', 'the automation keys keep the old ones and add extra_workout_day');

-- Old bell kinds still insert (as postgres) ------------------------------------------------------------------------------
select tests.create_log(:'ws_a', :'a1') as old_log \gset
select tests.create_workout(:'ws_a', 'Old planned', :'a1', current_date + 3) as old_w \gset
select is(tests.els_err(format($$insert into public.coach_notifications (workspace_id, recipient_id, client_id, kind, log_id)
  values (%L, %L, %L, 'hand_back_request', %L)$$, :'ws_a', :'coach_a', :'a1', :'old_log')), 'ok', 'hand_back_request still inserts');
select is(tests.els_err(format($$insert into public.coach_notifications (workspace_id, recipient_id, client_id, kind, workout_id, swap_name)
  values (%L, %L, %L, 'workout_swapped', %L, 'Legs')$$, :'ws_a', :'coach_a', :'a1', :'old_w')), 'ok', 'workout_swapped still inserts');
select is(tests.els_err(format($$insert into public.coach_notifications (workspace_id, recipient_id, client_id, kind, log_id, on_date)
  values (%L, %L, %L, 'hand_back_request', %L, current_date)$$, :'ws_a', :'coach_a', :'a1', :'old_log')), '23514:',
  'an older kind cannot carry an on_date');
select is(tests.els_err(format($$insert into public.coach_notifications (workspace_id, recipient_id, client_id, kind, on_date)
  values (%L, %L, %L, 'extra_workout_day', current_date)$$, :'ws_a', :'coach_a', :'a1')), '23514:',
  'an extra-day line needs its log');
select is(tests.els_err(format($$insert into public.coach_notifications (workspace_id, recipient_id, client_id, kind, log_id)
  values (%L, %L, %L, 'extra_workout_day', %L)$$, :'ws_a', :'coach_a', :'a1', :'old_log')), '23514:',
  'an extra-day line needs its date');
delete from public.coach_notifications where client_id = :'a1';

-- Settings: who can do what ----------------------------------------------------------------------------------------------
select tests.act_as(:'coach_a');
select is(tests.els_factor(:'ws_a', :'a1', '1.35'), 'ok', 'the coach sets the base factor');
select is((select base_factor from public.client_energy_settings where client_id = :'a1'), 1.35::numeric, 'and it is stored');
select is(tests.els_factor(:'ws_a', :'a1', '1.40'), 'ok', 'saving again replaces it');
select is((select count(*)::int from public.client_energy_settings where client_id = :'a1'), 1, 'still one row');
select is(tests.els_factor(:'ws_a', :'a1', '1.09'), '22023:bad_factor', 'under 1.10 is refused');
select is(tests.els_factor(:'ws_a', :'a1', '1.61'), '22023:bad_factor', 'over 1.60 is refused');
select is(tests.els_factor(:'ws_a', :'a1', '1.255'), '22023:bad_factor', 'more than 2 decimals is refused');
select is(tests.els_err(format($$insert into public.client_energy_settings (workspace_id, client_id, base_factor) values (%L, %L, 1.3)$$,
  :'ws_a', :'a2')), '42501:', 'the coach cannot write the table directly');
select is(tests.els_factor(:'ws_a', :'b1', '1.30'), '42501:', 'a client of another workspace is refused (cross-workspace)');
select tests.act_as(:'a1');
select is((select count(*)::int from public.client_energy_settings), 0, 'the client cannot read their own energy settings row');
select tests.act_as(:'staff_a');
select is((select count(*)::int from public.client_energy_settings), 1, 'staff of the workspace read it too');
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.client_energy_settings), 0, 'another workspace''s coach reads nothing');
select is(tests.els_factor(:'ws_a', :'a1', '1.30'), '42501:', 'another workspace''s coach cannot save');
select tests.act_as(:'a1');
select is((select count(*)::int from public.client_energy_settings), 0, 'the client cannot read their own setting');
select is(tests.els_factor(:'ws_a', :'a1', '1.30'), '42501:', 'the client cannot save it');
select tests.act_as(:'a2');
select is(tests.els_factor(:'ws_a', :'a1', '1.30'), '42501:', 'another client cannot save it (cross-client)');
select tests.act_as_anon();
select is(tests.els_factor(:'ws_a', :'a1', '1.30'), '42501:', 'anon cannot call the save');
select tests.act_as_session(:'coach_a', gen_random_uuid());
select is(tests.els_factor(:'ws_a', :'a1', '1.30'), '42501:', 'a coach session without two-step cannot save (locked)');
select is((select count(*)::int from public.client_energy_settings), 0, 'and reads nothing while locked');
reset role;
insert into public.paused_clients (workspace_id, user_id) values (:'ws_a', :'a2');
select tests.act_as(:'coach_a');
select is(tests.els_factor(:'ws_a', :'a2', '1.30'), 'PT429:client_paused', 'a paused client''s setting is locked (billing)');
reset role;
delete from public.paused_clients where workspace_id = :'ws_a' and user_id = :'a2';
select tests.act_as(:'coach_a');
select is(tests.els_factor(:'ws_a', :'a1', null), 'ok', 'null puts the default back');
select is((select count(*)::int from public.client_energy_settings where client_id = :'a1'), 0, 'by removing the row');

-- Plan option: weekdays / scheduled / manual ---------------------------------------------------------------------------------
select is(tests.els_plan(:'ws_a', :'a1', :'zz'), 'ok', 'a weekdays zigzag saves with the new params at their defaults');
select is(tests.els_err(format($$select public.save_nutrition_week_plan(%L, %L, current_date, %L::jsonb)$$, :'ws_a', :'a2', :'zz')),
  'ok', 'an old-style save (no new params) still works');
select is((select high_days_from || ':' || cardinality(manual_high_dates) from public.nutrition_week_plans where client_id = :'a2'),
  'weekdays:0', 'and stores weekdays with no dates');
select is(tests.els_plan(:'ws_a', :'a1', :'zz', 'scheduled'), 'ok', 'scheduled saves for a zigzag');
select is((select high_days_from from public.nutrition_week_plans where client_id = :'a1'), 'scheduled', 'and is stored');
select is(tests.els_plan(:'ws_a', :'a1', :'lin', 'scheduled'), '22023:bad_high_days_from', 'scheduled needs a zigzag');
select is(tests.els_plan(:'ws_a', :'a1', :'lin', 'manual', format('{%s}', :'monday')), '22023:bad_high_days_from', 'manual needs a zigzag');
select is(tests.els_plan(:'ws_a', :'a1', :'zz', 'sometimes'), '22023:bad_high_days_from', 'an unknown option is refused');
select is(tests.els_plan(:'ws_a', :'a1', :'zz', 'weekdays', format('{%s}', :'monday')), '22023:bad_manual_dates', 'dates without the manual option are refused');
select is(tests.els_plan(:'ws_a', :'a1', :'zz', 'manual', format('{%s,%s,%s}', :'monday'::date + 7, :'monday'::date, :'monday'::date)), 'ok',
  'manual saves (dates deduped and sorted)');
select is((select manual_high_dates::text from public.nutrition_week_plans where client_id = :'a1' and effective_from = current_date),
  format('{%s,%s}', :'monday', :'monday'::date + 7), 'the stored dates are sorted and distinct');
select is(tests.els_plan(:'ws_a', :'a1', :'zz', 'manual', '{}'), 'ok', 'manual with no dates saves (those weeks follow the schedule)');
select is(tests.els_plan(:'ws_a', :'a1', :'zz', 'manual',
  format('{%s,%s,%s,%s}', :'monday'::date, :'monday'::date + 1, :'monday'::date + 2, :'monday'::date + 3)), '22023:bad_manual_dates',
  '4 dates in one week are refused');
select is(tests.els_plan(:'ws_a', :'a1', :'zz', 'manual', format('{%s,%s,%s}', :'monday'::date, :'monday'::date + 1, :'monday'::date + 2)), 'ok',
  '3 dates in one week are fine');
select is(tests.els_plan(:'ws_a', :'a1', :'zz', 'manual', format('{%s}', :'monday'::date - 1)), '22023:bad_manual_dates',
  'a date before this week is refused');
select is(tests.els_plan(:'ws_a', :'a1', :'zz', 'manual', format('{%s}', :'monday'::date + 63)), '22023:bad_manual_dates',
  'a date after this week''s Monday + 62 days is refused (the editor''s bound)');
select is(tests.els_plan(:'ws_a', :'a1', :'zz', 'manual', format('{%s}', :'monday'::date + 62)), 'ok', 'exactly Monday + 62 days is fine');
select is(tests.els_plan(:'ws_a', :'a1', :'zz', 'manual', '{NULL}'), '22023:bad_manual_dates', 'a null date is refused');
select is(tests.els_err(format($$update public.nutrition_week_plans set high_days_from = 'manual' where client_id = %L$$, :'a1')), '42501:',
  'the coach cannot edit the plan table directly');
-- The floor holds for scheduled / manual weeks of 1, 2 and 3 higher days: 3 days x 300 g protein would drop a lower day under 0 g.
select is(tests.els_plan(:'ws_a', :'a1', '{"pattern":"zigzag","highDays":[6],"extra":{"protein":300,"carbs":0,"fat":0}}', 'weekdays'),
  'ok', 'one fixed higher day of 300 g protein fits');
select is(tests.els_plan(:'ws_a', :'a1', '{"pattern":"zigzag","highDays":[6],"extra":{"protein":300,"carbs":0,"fat":0}}', 'scheduled'),
  '23514:macro_below_zero', 'the same plan as scheduled is checked for 3 higher days and refused');
select tests.act_as(:'a1');
select is(tests.els_plan(:'ws_a', :'a1', :'zz', 'scheduled'), '42501:', 'the client cannot save a plan');
select is((select high_days_from from public.nutrition_week_plans where client_id = :'a1' order by effective_from desc limit 1) is not null,
  true, 'but reads their own plan row, including the new option');
select tests.act_as(:'coach_b');
select is(tests.els_plan(:'ws_a', :'a1', :'zz', 'manual'), '42501:', 'another workspace''s coach cannot save a plan');
select is((select count(*)::int from public.nutrition_week_plans where client_id = :'a1'), 0, 'and cannot read it');
select tests.act_as_session(:'coach_a', gen_random_uuid());
select is(tests.els_plan(:'ws_a', :'a1', :'zz', 'manual'), '42501:', 'a locked coach session cannot save a plan');

-- The extra-day alert (as postgres: the clients finish workouts) -----------------------------------------------------------
reset role;
delete from public.nutrition_week_plans where workspace_id = :'ws_a';
-- a1: zigzag, fixed higher days that are not today -> the log day is a lower, unplanned day.
insert into public.nutrition_week_plans (workspace_id, client_id, effective_from, pattern, high_days, extra_protein_g, extra_carbs_g, extra_fat_g,
  high_days_from, manual_high_dates)
select :'ws_a', c, current_date - 1, 'zigzag', array(select jsonb_array_elements_text(:'highs_not_log'::jsonb)::smallint), 0, 60, 0, 'weekdays', '{}'
from unnest(array[:'a1', :'a2', :'a4']::uuid[]) c;
-- a3: the log day is one of the fixed higher days.
insert into public.nutrition_week_plans (workspace_id, client_id, effective_from, pattern, high_days, extra_protein_g, extra_carbs_g, extra_fat_g)
values (:'ws_a', :'a3', current_date - 1, 'zigzag', array(select jsonb_array_elements_text(:'highs_with_log'::jsonb)::smallint), 0, 60, 0);
-- a5: linear.
insert into public.nutrition_week_plans (workspace_id, client_id, effective_from, pattern) values (:'ws_a', :'a5', current_date - 1, 'linear');
-- a6: scheduled mode with another workout in the week; a9: scheduled mode with none.
insert into public.nutrition_week_plans (workspace_id, client_id, effective_from, pattern, high_days, extra_protein_g, extra_carbs_g, extra_fat_g, high_days_from)
select :'ws_a', c, current_date - 1, 'zigzag', '{6,7}', 0, 60, 0, 'scheduled' from unnest(array[:'a6', :'a9']::uuid[]) c;
-- a7: manual picks (this week, another day than the log day); a8: manual pick on the log day itself.
insert into public.nutrition_week_plans (workspace_id, client_id, effective_from, pattern, high_days, extra_protein_g, extra_carbs_g, extra_fat_g, high_days_from, manual_high_dates)
values (:'ws_a', :'a7', current_date - 1, 'zigzag', '{6,7}', 0, 60, 0, 'manual', array[:'other_day'::date]),
  (:'ws_a', :'a8', current_date - 1, 'zigzag', '{6,7}', 0, 60, 0, 'manual', array[:'logday'::date]);
select tests.create_workout(:'ws_a', 'Planned on the day', :'a2', :'logday'::date) as w_a2 \gset
select tests.create_workout(:'ws_a', 'Other day', :'a6', :'other_day'::date) as w_a6 \gset
insert into public.automation_settings (workspace_id, client_id, key, enabled) values (:'ws_a', :'a4', 'extra_workout_day', false);

select tests.create_log(:'ws_a', :'a1') as l_a1 \gset
select tests.create_log(:'ws_a', :'a2', :'w_a2') as l_a2 \gset
select tests.create_log(:'ws_a', :'a3') as l_a3 \gset
select tests.create_log(:'ws_a', :'a4') as l_a4 \gset
select tests.create_log(:'ws_a', :'a5') as l_a5 \gset
select tests.create_log(:'ws_a', :'a6') as l_a6 \gset
select tests.create_log(:'ws_a', :'a7') as l_a7 \gset
select tests.create_log(:'ws_a', :'a8') as l_a8 \gset
select tests.create_log(:'ws_a', :'a9') as l_a9 \gset
select tests.create_log(:'ws_b', :'b1') as l_b1 \gset

select is((select count(*)::int from public.coach_notifications where kind = 'extra_workout_day' and client_id = :'a1'), 2,
  'unplanned lower day: one line for each coach of the workspace (owner and staff)');
select is((select string_agg(distinct on_date::text, ',') from public.coach_notifications where kind = 'extra_workout_day' and client_id = :'a1'),
  :'logday', 'dated with the client''s own day');
select is((select count(*)::int from public.coach_notifications where kind = 'extra_workout_day' and client_id = :'a2'), 0, 'a planned workout day: none');
select is((select count(*)::int from public.coach_notifications where kind = 'extra_workout_day' and client_id = :'a3'), 0, 'a higher weekday: none');
select is((select count(*)::int from public.coach_notifications where kind = 'extra_workout_day' and client_id = :'a4'), 0, 'switched off for the client: none');
select is((select count(*)::int from public.coach_notifications where kind = 'extra_workout_day' and client_id = :'a5'), 0, 'linear plan: none');
select is((select count(*)::int from public.coach_notifications where kind = 'extra_workout_day' and client_id = :'a6'), 2, 'scheduled mode, another workout that week: one line each');
select is((select count(*)::int from public.coach_notifications where kind = 'extra_workout_day' and client_id = :'a9'), 0, 'scheduled mode with no workouts that week (linear): none');
select is((select count(*)::int from public.coach_notifications where kind = 'extra_workout_day' and client_id = :'a7'), 2, 'manual picks on another day: the log day is lower');
select is((select count(*)::int from public.coach_notifications where kind = 'extra_workout_day' and client_id = :'a8'), 0, 'manual pick on the log day: none');
select is((select count(*)::int from public.coach_notifications where kind = 'extra_workout_day' and client_id = :'b1'), 0, 'a client with no plan: none');
select tests.create_log(:'ws_a', :'a1') as l_a1b \gset
select is((select count(*)::int from public.coach_notifications where kind = 'extra_workout_day' and client_id = :'a1'), 2, 'a second log the same day: still one line each');
-- Finishing a log that was in progress also fires it.
select tests.create_log(:'ws_a', :'a5', null, 'in_progress') as l_prog \gset
update public.workout_logs set status = 'completed', finished_at = now() where id = :'l_prog';
select is((select count(*)::int from public.coach_notifications where kind = 'extra_workout_day' and client_id = :'a5'), 0, 'finishing an in-progress log under a linear plan: still none');

-- Who sees the lines
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.coach_notifications where kind = 'extra_workout_day'), 3, 'the owner sees their own lines (a1, a6, a7)');
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.coach_notifications where kind = 'extra_workout_day'), 0, 'another workspace''s coach sees none');
select tests.act_as(:'a1');
select is((select count(*)::int from public.coach_notifications where kind = 'extra_workout_day'), 0, 'a client sees none');
select tests.act_as_session(:'coach_a', gen_random_uuid());
select is((select count(*)::int from public.coach_notifications where kind = 'extra_workout_day'), 0, 'a locked coach session sees none');

-- The key is accepted by the coach's automation save, with only a push param
select tests.act_as(:'coach_a');
select is(tests.els_err(format($$select public.save_automation_setting(%L, %L, 'extra_workout_day', false, '{"push": false}')$$, :'ws_a', :'a3')),
  'ok', 'the coach can switch the alert off for a client');
select is(tests.els_err(format($$select public.save_automation_setting(%L, %L, 'extra_workout_day', true, '{"days": 3}')$$, :'ws_a', :'a3')),
  '22023:bad_param', 'and no other setting is accepted for it');

select * from finish();
rollback;
