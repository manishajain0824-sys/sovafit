begin;
select plan(103);

-- 'ok', or '<sqlstate>:<hint>' of the error the statement raised (run as the current role).
create function tests.ntg_err(p_sql text) returns text language plpgsql as $$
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
-- The save as the current role: its answer, or '<sqlstate>:<hint>:<detail>'.
create function tests.ntg(p_ws uuid, p_client uuid, p_from date, p_to date, p_kcal numeric,
  p_plan text default '{"pattern":"linear"}', p_days_from text default 'weekdays', p_label text default null,
  p_id uuid default null) returns text language plpgsql as $$
declare
  v_state text;
  v_hint text;
  v_detail text;
begin
  return public.save_nutrition_temp_goal(p_ws, p_client, p_from, p_to, p_kcal, p_plan::jsonb, p_days_from, p_label, p_id)::text;
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint, v_detail = pg_exception_detail;
  return v_state || ':' || coalesce(v_hint, '') || case when v_hint = 'overlap' then ':' || v_detail else '' end;
end;
$$;
create function tests.ntg_end(p_id uuid, p_to date default null) returns text language sql as $$
  select tests.ntg_err(format('select public.end_nutrition_temp_goal(%L, %L)', p_id, p_to));
$$;
grant execute on function tests.ntg_err(text), tests.ntg(uuid, uuid, date, date, numeric, text, text, text, uuid),
  tests.ntg_end(uuid, date) to anon, authenticated;

create function pg_temp.as_owner() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', '', true);
end;
$$;
-- Everything a stretch must never touch, for one client.
create function pg_temp.untouched(p_client uuid) returns text language sql as $$
  select md5(coalesce((select jsonb_agg(to_jsonb(t) order by t.workspace_id) from public.nutrition_targets t where t.client_id = p_client)::text, '')
    || coalesce((select jsonb_agg(to_jsonb(p) order by p.id) from public.nutrition_week_plans p where p.client_id = p_client)::text, '')
    || coalesce((select jsonb_agg(to_jsonb(h) order by h.id) from public.nutrition_week_plan_history h where h.client_id = p_client)::text, '')
    || coalesce((select jsonb_agg(to_jsonb(c) order by c.id) from public.nutrition_goal_changes c where c.client_id = p_client)::text, '')
    || coalesce((select jsonb_agg(to_jsonb(m) order by m.id) from public.meals m where m.client_id = p_client)::text, ''));
$$;
-- One line for a day: "kcal protein carbs fat", or null without a stretch.
create function pg_temp.day(p_ws uuid, p_client uuid, p_day date) returns text language sql as $$
  select format('%s %s %s %s', d.calories, d.protein_g, d.carbs_g, d.fat_g) from private.temp_goal_day(p_ws, p_client, p_day) d;
$$;

-- Fixtures (as postgres)
select tests.create_user('ntg-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('ntg-staff-a@t.local', 'Staff A') as staff_a \gset
select tests.create_user('ntg-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('ntg-a2@t.local', 'Client A2') as a2 \gset
select tests.create_user('ntg-a3@t.local', 'Client A3') as a3 \gset
select tests.create_user('ntg-a4@t.local', 'Client A4') as a4 \gset
select tests.create_user('ntg-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('ntg-b1@t.local', 'Client B1') as b1 \gset
select tests.create_user('ntg-admin@t.local', 'Admin') as admin_u \gset
insert into public.admin_users (user_id, role) values (:'admin_u', 'support');
select tests.create_workspace('NTG Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('NTG Workspace B', :'coach_b') as ws_b \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws_a', :'staff_a', 'staff');
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_a', :'a3');
select tests.add_client(:'ws_a', :'a4');
select tests.add_client(:'ws_b', :'b1');
update public.profiles set time_zone = 'Europe/London' where id in (:'coach_a', :'staff_a', :'a1', :'a2', :'a4', :'coach_b', :'b1');
update public.profiles set time_zone = 'Pacific/Kiritimati' where id = :'a3';
-- a1: a floor of 1,500; a2: none; a3: calories only; a4: no goal.
insert into public.nutrition_targets (workspace_id, client_id, calories, protein_g, carbs_g, fat_g, min_calories) values
  (:'ws_a', :'a1', 2000, 150, 200, 67, 1500),
  (:'ws_a', :'a2', 2000, 150, 200, 67, null),
  (:'ws_a', :'a3', 1800, null, null, null, null),
  (:'ws_b', :'b1', 2000, 150, 200, 67, null);
select public.client_today(:'a1', :'ws_a') as today \gset
select public.client_today(:'a3', :'ws_a') as today3 \gset
insert into public.meals (workspace_id, client_id, eaten_at, eaten_on, name, calories) values (:'ws_a', :'a1', now(), :'today', 'Oats', 400);

\set zz '{"pattern":"zigzag","highDays":[6,7],"extra":{"protein":0,"carbs":60,"fat":0}}'

-- Structure ----------------------------------------------------------------------------------------------------------------
select ok((select c.relrowsecurity from pg_class c where c.oid = 'public.nutrition_temp_goals'::regclass), 'RLS is enabled');
select ok(not has_table_privilege('anon', 'public.nutrition_temp_goals', 'select,insert,update,delete')
  and not has_table_privilege('authenticated', 'public.nutrition_temp_goals', 'insert,update,delete,truncate'),
  'anon has nothing; signed-in users have no write privilege');
select is((select count(*)::int from pg_policies where tablename = 'nutrition_temp_goals' and policyname = 'coach_two_step'
  and permissive = 'RESTRICTIVE'), 1, 'the restrictive two-step policy is there');
select ok((select bool_and(p.prosecdef and p.proconfig = array['search_path=""']) from pg_proc p where p.oid in (
  'public.save_nutrition_temp_goal(uuid, uuid, date, date, numeric, jsonb, text, text, uuid)'::regprocedure,
  'public.end_nutrition_temp_goal(uuid, date)'::regprocedure, 'private.temp_goal_day(uuid, uuid, date)'::regprocedure)),
  'the functions are security definer with search_path pinned to empty');
select ok(not has_function_privilege('anon', 'public.save_nutrition_temp_goal(uuid, uuid, date, date, numeric, jsonb, text, text, uuid)', 'execute')
  and not has_function_privilege('anon', 'public.end_nutrition_temp_goal(uuid, date)', 'execute')
  and not has_function_privilege('authenticated', 'private.temp_goal_day(uuid, uuid, date)', 'execute')
  and not has_function_privilege('service_role', 'private.temp_goal_day(uuid, uuid, date)', 'execute'),
  'anon calls neither function; nobody signed in calls the private helper');
select ok(not has_function_privilege('authenticated', 'private.is_extra_lower_day(uuid, uuid, date)', 'execute')
  and not has_function_privilege('authenticated', 'private.energy_scheduled_plan(uuid, uuid, date)', 'execute')
  and not has_function_privilege('authenticated', 'public.insights_inputs(uuid, uuid[], date, date)', 'execute')
  and not has_function_privilege('anon', 'public.admin_view_as_snapshot(uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.admin_view_as_snapshot(uuid)', 'execute')
  and has_function_privilege('service_role', 'public.insights_inputs(uuid, uuid[], date, date)', 'execute'),
  'the replaced functions keep their privileges');
select is((select n.nspname::text from pg_extension e join pg_namespace n on n.oid = e.extnamespace where e.extname = 'btree_gist'),
  'extensions', 'btree_gist lives in the extensions schema');

-- Save --------------------------------------------------------------------------------------------------------------------
select pg_temp.untouched(:'a1') as before_a1 \gset
select md5(coalesce(jsonb_agg(to_jsonb(o) order by o.id)::text, '')) as pushes from public.push_outbox o \gset
select tests.act_as(:'coach_a');
select tests.ntg(:'ws_a', :'a1', :'today'::date + 14, :'today'::date + 20, 1700, p_label => '  Diwali  ') as saved \gset
select is(:'saved'::jsonb - 'id', '{"lowest_kcal": 1700, "floor_kcal": 1500, "under_minimum": false}'::jsonb,
  'a stretch at or over the minimum is saved without the flag');
select :'saved'::jsonb ->> 'id' as g1 \gset
select is((select array[label, calories::text, protein_g::text, carbs_g::text, fat_g::text, pattern, high_days_from, created_by::text, updated_by::text]
  from public.nutrition_temp_goals where id = :'g1'),
  array['Diwali', '1700', '150.0', '200.0', '67.0', 'linear', 'weekdays', :'coach_a', :'coach_a'],
  'only the calories change: the grams are the normal goal''s, copied when saved');
select is((tests.ntg(:'ws_a', :'a1', :'today'::date + 21, :'today'::date + 21, 1499)::jsonb) - 'id',
  '{"lowest_kcal": 1499, "floor_kcal": 1500, "under_minimum": true}'::jsonb,
  'under the client''s own minimum: saved, with the flag; one day, touching the stretch before it, is fine');
select is((tests.ntg(:'ws_a', :'a2', :'today'::date, :'today'::date, 1199)::jsonb) - 'id',
  '{"lowest_kcal": 1199, "floor_kcal": 1200, "under_minimum": true}'::jsonb, 'under 1,200: saved, with the flag, from today on');
select is((tests.ntg(:'ws_a', :'a2', :'today'::date + 1, :'today'::date + 1, 1200)::jsonb) ->> 'under_minimum', 'false', 'exactly 1,200 is not under it');
select is((tests.ntg(:'ws_a', :'a2', :'today'::date + 7, :'today'::date + 13, 1300, :'zz')::jsonb) - 'id',
  '{"lowest_kcal": 1204, "floor_kcal": 1200, "under_minimum": false}'::jsonb, 'zigzag: the lowest day decides');
select is((tests.ntg(:'ws_a', :'a2', :'today'::date + 14, :'today'::date + 20, 1290, :'zz')::jsonb) ->> 'under_minimum', 'true',
  'zigzag: a lower day under the minimum sets the flag');
select is((tests.ntg(:'ws_a', :'a2', :'today'::date + 21, :'today'::date + 27, 1300, :'zz', 'scheduled')::jsonb) ->> 'lowest_kcal', '1120',
  'zigzag on workout days: the lowest day of a week with three workouts decides');
select is(tests.ntg(:'ws_a', :'a3', :'today3'::date, :'today3'::date, 1500)::jsonb ->> 'under_minimum', 'false',
  'a goal with calories only takes a plain stretch, from the client''s own today');

select is((tests.ntg(:'ws_a', :'a2', :'today'::date + 28, :'today'::date + 28, 1250, format('{"pattern":"zigzag","highDays":[%s],"extra":{"protein":0,"carbs":60,"fat":0}}',
  extract(isodow from :'today'::date)))::jsonb) - 'id', '{"lowest_kcal": 1490, "floor_kcal": 1200, "under_minimum": false}'::jsonb,
  'one higher day only: no lower day, so no warning');

-- Refused
select is(tests.ntg(:'ws_a', :'a1', :'today'::date - 1, :'today'::date + 1, 1700), '22023:bad_date', 'not from yesterday');
select is(tests.ntg(:'ws_a', :'a3', :'today3'::date - 1, :'today3'::date + 1, 1700), '22023:bad_date', 'yesterday is the client''s yesterday');
select is(tests.ntg(:'ws_a', :'a1', :'today'::date + 367, :'today'::date + 367, 1700), '22023:bad_date', 'not more than a year ahead');
select is(tests.ntg(:'ws_a', :'a1', :'today'::date + 5, :'today'::date + 4, 1700), '22023:bad_date', 'not ending before it starts');
select is(tests.ntg(:'ws_a', :'a1', null, :'today'::date + 4, 1700), '22023:bad_date', 'a start is needed');
select is(tests.ntg(:'ws_a', :'a1', :'today'::date + 100, :'today'::date + 128, 1700), '22023:bad_date', '29 days is too long');
select is(tests.ntg(:'ws_a', :'a1', :'today'::date + 100, :'today'::date + 127, 1700)::jsonb ->> 'under_minimum', 'false', '28 days is not');
select is((select array_agg(tests.ntg(:'ws_a', :'a1', :'today'::date + 60, :'today'::date + 61, k) order by n)
  from unnest(array[0, 10001, 1700.5, null]::numeric[]) with ordinality u(k, n)),
  array_fill('22023:bad_calories'::text, array[4]), 'calories are a whole number from 1 to 10,000');
select is(tests.ntg(:'ws_a', :'a1', :'today'::date + 60, :'today'::date + 61, 1700, p_label => repeat('x', 31)), '22023:bad_label', 'a label over 30 characters');
select is(tests.ntg(:'ws_a', :'a1', :'today'::date + 60, :'today'::date + 61, 1700, '{"pattern":"training_rest"}'), '22023:bad_pattern', 'no training / rest');
select is(tests.ntg(:'ws_a', :'a1', :'today'::date + 60, :'today'::date + 61, 1700, :'zz', 'manual'), '22023:bad_high_days_from', 'no picked dates');
select is(tests.ntg(:'ws_a', :'a1', :'today'::date + 60, :'today'::date + 61, 1700, p_days_from => 'scheduled'), '22023:bad_high_days_from', 'workout days need zigzag');
select is(tests.ntg(:'ws_a', :'a1', :'today'::date + 60, :'today'::date + 61, 1700, '{"pattern":"zigzag","highDays":[1,2,3,4],"extra":{"protein":0,"carbs":60,"fat":0}}'), '22023:bad_high_days', 'at most 3 higher days');
select is(tests.ntg(:'ws_a', :'a1', :'today'::date + 60, :'today'::date + 61, 1700, '{"pattern":"zigzag","highDays":[1,1],"extra":{"protein":0,"carbs":60,"fat":0}}'), '22023:bad_high_days', 'different higher days');
select is(tests.ntg(:'ws_a', :'a1', :'today'::date + 60, :'today'::date + 61, 1700, '{"pattern":"zigzag","highDays":[1],"extra":{"protein":0,"carbs":0,"fat":0}}'), '22023:bad_grams', 'some grams on the higher days');
select is(tests.ntg(:'ws_a', :'a1', :'today'::date + 60, :'today'::date + 61, 1700, '{"pattern":"zigzag","highDays":[1,2,3],"extra":{"protein":0,"carbs":0,"fat":90}}'), '23514:macro_below_zero', 'a lower day under 0 g of a macro');
select is(tests.ntg(:'ws_a', :'a1', :'today'::date + 60, :'today'::date + 61, 90, :'zz'), '23514:lower_day_zero', 'a lower day under 1 kcal');
select is(tests.ntg(:'ws_a', :'a3', :'today3'::date + 60, :'today3'::date + 61, 1700, :'zz'), '55000:no_base_goal', 'zigzag needs the grams of a normal goal');
select is(tests.ntg(:'ws_a', :'a4', :'today'::date + 60, :'today'::date + 61, 1700), '55000:no_base_goal', 'no stretch without a normal goal');

-- Overlaps
select is(tests.ntg(:'ws_a', :'a1', :'today'::date + 20, :'today'::date + 20, 1800),
  '23P01:overlap:' || jsonb_build_object('label', 'Diwali', 'starts_on', :'today'::date + 14, 'ends_on', :'today'::date + 20)::text,
  'an overlap names the stretch it clashes with, and its dates');
select pg_temp.as_owner();
select is(tests.ntg_err(format($$insert into public.nutrition_temp_goals (workspace_id, client_id, starts_on, ends_on, calories, pattern)
  values (%L, %L, %L::date + 20, %L::date + 20, 1800, 'linear')$$, :'ws_a', :'a1', :'today', :'today')), '23P01:', 'the table refuses an overlap by itself');
select is(tests.ntg_err(format($$insert into public.nutrition_temp_goals (workspace_id, client_id, starts_on, ends_on, calories, pattern)
  values (%L, %L, %L::date + 200, %L::date + 228, 1800, 'linear')$$, :'ws_a', :'a1', :'today', :'today')), '23514:', 'and more than 28 days');
select is(tests.ntg_err(format($$insert into public.nutrition_temp_goals (workspace_id, client_id, starts_on, ends_on, calories, pattern)
  values (%L, %L, %L::date + 200, %L::date + 201, 1800, 'zigzag')$$, :'ws_a', :'a1', :'today', :'today')), '23514:', 'and a zigzag without days and grams');

-- Edit one that has not started
select tests.act_as(:'staff_a');
select is(tests.ntg(:'ws_a', :'a1', :'today'::date + 15, :'today'::date + 20, 1650, p_id => :'g1')::jsonb ->> 'id', :'g1', 'staff edits it; it does not clash with itself');
select is((select array[starts_on::text, calories::text, label, created_by::text, updated_by::text] from public.nutrition_temp_goals where id = :'g1'),
  array[(:'today'::date + 15)::text, '1650', null, :'coach_a', :'staff_a'], 'the row changed in place');
select is(split_part(tests.ntg(:'ws_a', :'a1', :'today'::date + 15, :'today'::date + 21, 1650, p_id => :'g1'), ':{', 1), '23P01:overlap', 'an edit cannot run into the next one');
select is(tests.ntg(:'ws_a', :'a2', :'today'::date + 50, :'today'::date + 51, 1650, p_id => :'g1'), '42501:', 'not with another client''s stretch');

-- Who: write ----------------------------------------------------------------------------------------------------------------
select tests.act_as(:'coach_b');
select is(tests.ntg(:'ws_a', :'a1', :'today'::date + 60, :'today'::date + 61, 1700), '42501:', 'another workspace''s coach cannot save');
select is(tests.ntg(:'ws_b', :'a1', :'today'::date + 60, :'today'::date + 61, 1700), '42501:', 'nor for a client who is not theirs, in their own workspace');
select is(tests.ntg_end(:'g1'), '42501:', 'nor remove one');
select is(tests.ntg_end(gen_random_uuid()), '42501:', 'a made-up id gives the same answer');
select tests.act_as(:'a1');
select is(tests.ntg(:'ws_a', :'a1', :'today'::date + 60, :'today'::date + 61, 1700), '42501:', 'a client cannot save their own');
select is(tests.ntg_end(:'g1'), '42501:', 'nor remove it');
select is(tests.ntg_err(format('delete from public.nutrition_temp_goals where id = %L', :'g1')), '42501:', 'no direct delete');
select tests.act_as(:'coach_a');
select is(tests.ntg_err(format('update public.nutrition_temp_goals set calories = 1 where id = %L', :'g1')), '42501:', 'no direct update, a coach included');
select is(tests.ntg_err(format($$insert into public.nutrition_temp_goals (workspace_id, client_id, starts_on, ends_on, calories, pattern)
  values (%L, %L, current_date, current_date, 1800, 'linear')$$, :'ws_a', :'a4')), '42501:', 'no direct insert');
select tests.act_as_anon();
select is(tests.ntg(:'ws_a', :'a1', :'today'::date + 60, :'today'::date + 61, 1700), '42501:', 'anon cannot save');
select is(tests.ntg_err('select 1 from public.nutrition_temp_goals'), '42501:', 'anon cannot read');
select pg_temp.as_owner();

-- Who: read
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.nutrition_temp_goals where client_id = :'a1'), 3, 'the coach reads them');
select tests.act_as(:'a1');
select is((select array_agg(distinct client_id::text) from public.nutrition_temp_goals), array[:'a1'], 'a client reads only their own');
select tests.act_as(:'a4');
select is((select count(*)::int from public.nutrition_temp_goals), 0, 'another client reads nothing');
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.nutrition_temp_goals), 0, 'another workspace''s coach reads nothing');
select pg_temp.as_owner();

-- A coach who has not passed two-step
select tests.act_as_session(:'coach_a', gen_random_uuid(), 'aal1');
select is((select count(*)::int from public.nutrition_temp_goals), 0, 'without two-step a coach reads nothing');
select is(tests.ntg(:'ws_a', :'a1', :'today'::date + 60, :'today'::date + 61, 1700), '42501:', 'nor saves');
select is(tests.ntg_end(:'g1'), '42501:', 'nor removes');
select pg_temp.as_owner();

-- Paused client
insert into public.paused_clients (workspace_id, user_id) values (:'ws_a', :'a1');
select tests.act_as(:'coach_a');
select is(tests.ntg(:'ws_a', :'a1', :'today'::date + 60, :'today'::date + 61, 1700), 'PT429:client_paused', 'no stretch for a paused client');
select is(tests.ntg_end(:'g1'), 'PT429:client_paused', 'nor an end to one');
select pg_temp.as_owner();
delete from public.paused_clients where workspace_id = :'ws_a' and user_id = :'a1';

select is(pg_temp.untouched(:'a1'), :'before_a1', 'the normal goal, plans, history and meals are byte for byte the same after all of it');
select is((select md5(coalesce(jsonb_agg(to_jsonb(o) order by o.id)::text, '')) from public.push_outbox o), :'pushes', 'no push');

-- Shorten and remove ---------------------------------------------------------------------------------------------------------
select tests.act_as(:'coach_a');
select is(tests.ntg_end(:'g1', :'today'::date + 16), '55000:not_started', 'one that has not started is edited, not shortened');
select is(tests.ntg_end(:'g1'), 'ok', 'not started: removed');
select is((select count(*)::int from public.nutrition_temp_goals where client_id = :'a1'), 2, 'only that row is gone');
select pg_temp.as_owner();
-- Started 3 days ago, until 5 days ahead; and one that is over.
insert into public.nutrition_temp_goals (workspace_id, client_id, starts_on, ends_on, calories, protein_g, carbs_g, fat_g, pattern) values
  (:'ws_a', :'a1', :'today'::date - 3, :'today'::date + 5, 1600, 150, 200, 67, 'linear') returning id as running \gset
insert into public.nutrition_temp_goals (workspace_id, client_id, starts_on, ends_on, calories, protein_g, carbs_g, fat_g, pattern) values
  (:'ws_a', :'a1', :'today'::date - 9, :'today'::date - 5, 1600, 150, 200, 67, 'linear') returning id as over \gset
select tests.act_as(:'coach_a');
select is(tests.ntg(:'ws_a', :'a1', :'today'::date + 1, :'today'::date + 5, 1650, p_id => :'running'), '55000:already_started', 'a started one is not edited');
select is(tests.ntg_end(:'running', :'today'::date + 6), '22023:bad_date', 'nor made longer');
select is(tests.ntg_end(:'running', :'today'::date - 1), '22023:bad_date', 'nor ended on a chosen past day');
select is(tests.ntg_end(:'running', :'today'::date + 2), 'ok', 'it can end sooner');
select is(tests.ntg_end(:'running', :'today'), 'ok', 'or today');
select is(tests.ntg_end(:'running'), 'ok', 'removed after it started');
select is((select ends_on from public.nutrition_temp_goals where id = :'running'), :'today'::date - 1, 'it ends yesterday: the days lived under it keep their number');
select is(tests.ntg_end(:'over'), '55000:already_over', 'one that is over stays');
select is(tests.ntg_end(:'running'), '55000:already_over', 'and so does this one now');
select is(tests.ntg(:'ws_a', :'a1', :'today', :'today', 1700)::jsonb ->> 'under_minimum', 'false', 'today is free again');
select id as today_id from public.nutrition_temp_goals where client_id = :'a1' and starts_on = :'today' \gset
select is(tests.ntg_end(:'today_id'), 'ok', 'started today: removed');
select is((select count(*)::int from public.nutrition_temp_goals where id = :'today_id'), 0, 'and the row is gone');
select pg_temp.as_owner();
select is(pg_temp.untouched(:'a1'), :'before_a1', 'removing touched no goal, plan, history or meal');

-- The day's number --------------------------------------------------------------------------------------------------------
delete from public.nutrition_temp_goals;
select (:'today'::date + 7 - (extract(isodow from :'today'::date)::int - 1)) as mon \gset
insert into public.nutrition_temp_goals (workspace_id, client_id, starts_on, ends_on, calories, protein_g, carbs_g, fat_g, pattern, high_days,
  extra_protein_g, extra_carbs_g, extra_fat_g) values
  (:'ws_a', :'a1', :'mon', :'mon'::date + 6, 1100, 150, 200, 67, 'zigzag', '{6,7}', 0, 60, 1);
-- 249 kcal more on two days = 498 less over five: 100, 100, 100, 99, 99. Carbs 1200 tenths / 5; fat 20 tenths / 5.
select is((select array_agg(pg_temp.day(:'ws_a', :'a1', :'mon'::date + g) order by g) from generate_series(-1, 7) g),
  array[null, '1000 150.0 176.0 66.6', '1000 150.0 176.0 66.6', '1000 150.0 176.0 66.6', '1001 150.0 176.0 66.6', '1001 150.0 176.0 66.6',
    '1349 150.0 260.0 68.0', '1349 150.0 260.0 68.0', null],
  'zigzag: the same split as shared zigzagSplit, never lifted to the minimum, and nothing the day before or after');
select is((select sum((select calories from private.temp_goal_day(:'ws_a', :'a1', :'mon'::date + g))) from generate_series(0, 6) g), 7700::numeric, 'the week is 7 x the stretch''s calories');
select is(pg_temp.day(:'ws_b', :'a1', :'mon'), null, 'only in its own workspace');

-- Workout days: Tue, Thu, Fri, Sat scheduled -> the first three are higher. A week without workouts is plain.
select tests.create_workout(:'ws_a', 'NTG ' || d, :'a2', :'mon'::date + d) from unnest(array[1, 3, 4, 5]) d;
insert into public.nutrition_temp_goals (workspace_id, client_id, starts_on, ends_on, calories, protein_g, carbs_g, fat_g, pattern, high_days,
  extra_protein_g, extra_carbs_g, extra_fat_g, high_days_from) values
  (:'ws_a', :'a2', :'mon'::date + 2, :'mon'::date + 9, 1800, 150, 200, 67, 'zigzag', '{6,7}', 0, 50, 0, 'scheduled');
select is((select array_agg((select calories::int from private.temp_goal_day(:'ws_a', :'a2', :'mon'::date + g)) order by g) from generate_series(1, 10) g),
  array[null, 1650, 2000, 2000, 1650, 1650, 1800, 1800, 1800, null], 'workout days: the first three of the whole week, also when the stretch starts midweek');

-- The alerts follow the stretch, and the normal plan outside it
insert into public.nutrition_week_plans (workspace_id, client_id, effective_from, pattern, high_days, extra_protein_g, extra_carbs_g, extra_fat_g) values
  (:'ws_a', :'a2', :'today'::date - 30, 'zigzag', '{1}', 0, 50, 0);
select is((select array_agg(private.energy_scheduled_plan(:'ws_a', :'a2', :'mon'::date + g) order by g) from unnest(array[1, 2, 9, 10]) g),
  array[false, true, true, false], 'energy_scheduled_plan: true only on the stretch''s days');
select is((select array_agg(private.is_extra_lower_day(:'ws_a', :'a2', :'mon'::date + g) order by g) from unnest(array[0, 2, 3, 6, 7, 8, 10, 14]) g),
  array[false, true, false, true, false, false, true, false], 'is_extra_lower_day: the stretch''s rule inside it, the normal plan''s outside');
select is(private.is_extra_lower_day(:'ws_a', :'a1', :'mon'), true, 'a stretch counts also without a normal plan');
select is(private.is_extra_lower_day(:'ws_a', :'a1', :'mon'::date + 7), false, 'and without either there is no lower day');

-- Insights
select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
select public.insights_inputs(:'ws_a', array[:'a1', :'a4']::uuid[], :'mon', :'mon'::date + 6) as inputs \gset
select is(:'inputs'::jsonb -> 0 -> 'temp_goals', jsonb_build_array(jsonb_build_object('starts_on', :'mon'::date, 'ends_on', :'mon'::date + 6,
  'calories', 1100, 'protein_g', 150.0, 'carbs_g', 200.0, 'fat_g', 67.0, 'pattern', 'zigzag', 'high_days', '[6,7]'::jsonb, 'high_days_from', 'weekdays',
  'extra_protein_g', 0.0, 'extra_carbs_g', 60.0, 'extra_fat_g', 1.0)), 'insights_inputs sends the stretch, without its label or who saved it');
select is(:'inputs'::jsonb -> 1 -> 'temp_goals', '[]'::jsonb, 'and an empty list without one');
select is(public.insights_inputs(:'ws_a', array[:'a1']::uuid[], :'mon'::date - 7, :'mon'::date - 1) -> 0 -> 'temp_goals', '[]'::jsonb, 'nor outside its dates');

-- Admin "view as": the day's own number
select pg_temp.as_owner();
select tests.act_as_aal(:'admin_u', 'aal2');
select is(public.admin_view_as_snapshot(:'a1') -> 'targets', '{"kcal": 2000, "protein_g": 150.0}'::jsonb, 'no stretch today: the normal goal, as before');
select pg_temp.as_owner();
update public.nutrition_temp_goals set starts_on = :'today', ends_on = :'today', high_days = array[extract(isodow from :'today'::date)::smallint],
  extra_protein_g = 10 where client_id = :'a1';
select tests.act_as_aal(:'admin_u', 'aal2');
select is(public.admin_view_as_snapshot(:'a1') -> 'targets', '{"kcal": 1389, "protein_g": 160.0}'::jsonb, 'a higher day of a stretch today: that day''s number');
select pg_temp.as_owner();

-- The coach changes the normal goal during the stretch
select to_jsonb(g) as stretch from public.nutrition_temp_goals g where g.client_id = :'a1' \gset
update public.nutrition_targets set calories = 2400, protein_g = 170, carbs_g = 250, fat_g = 80 where client_id = :'a1';
select is((select to_jsonb(g) from public.nutrition_temp_goals g where g.client_id = :'a1'), :'stretch'::jsonb, 'the stretch stays as saved');
select is(pg_temp.day(:'ws_a', :'a1', :'today'::date + 1), null, 'the day after has no stretch');
select is((select calories::int from public.nutrition_targets where client_id = :'a1'), 2400, 'so the new normal goal is back');

-- A former client reads nothing; the rows go with the workspace
delete from public.workspace_members where workspace_id = :'ws_a' and user_id = :'a1';
select tests.act_as(:'a1');
select is((select count(*)::int from public.nutrition_temp_goals), 0, 'a former client reads nothing');
select tests.act_as(:'coach_a');
select is(tests.ntg(:'ws_a', :'a1', :'today'::date + 60, :'today'::date + 61, 1700), '42501:', 'and gets no new stretch');
select is(tests.ntg_end((select id from public.nutrition_temp_goals where client_id = :'a1')), '42501:', 'nor is their old one ended');
select is((select count(*)::int from public.nutrition_temp_goals where client_id = :'a1'), 1, 'it is still there');
select pg_temp.as_owner();
delete from public.nutrition_targets where client_id = :'a2';
select is((select count(*)::int from public.nutrition_temp_goals where client_id = :'a2'), 0, 'a deleted normal goal takes its stretches with it');

select * from finish();
rollback;
