begin;
select plan(75);

-- 20261231300000_assistant_settings.sql: what Sova's settings cards read, and what their three Confirm presses write, as
-- the coach. Never for another workspace's client, a client who turned Sova off, a card that no longer tells the truth,
-- a day that has passed, or a low number the coach did not tick; and never any other setting.

create temp table fns as select unnest(array[
  'public.assistant_settings_client(uuid,uuid)', 'public.assistant_set_calories(uuid,uuid,integer,text,boolean)',
  'public.assistant_set_temporary_goal(uuid,uuid,integer,date,date,text,boolean)',
  'public.assistant_set_week_plan(uuid,uuid,date,smallint[],integer,text,boolean)']) as fn;
create temp table inner_fns as select unnest(array[
  'private.assistant_settings_guard(uuid,uuid)', 'private.assistant_settings_mark(uuid,uuid)', 'private.assistant_settings_stop(uuid,uuid)',
  'private.assistant_settings_checked(numeric,numeric,numeric,boolean)']) as fn;
select ok((select bool_and(has_function_privilege('authenticated', fn, 'execute') and not has_function_privilege('anon', fn, 'execute')
  and not has_function_privilege('service_role', fn, 'execute')) from fns), 'signed-in users only');
select ok((select not bool_or(has_function_privilege('authenticated', fn, 'execute') or has_function_privilege('anon', fn, 'execute')) from inner_fns),
  'the checks behind them cannot be called');
select ok((select bool_and(p.proconfig = array['search_path=""']) from pg_proc p join (select * from fns union all select * from inner_fns) f on f.fn::regprocedure = p.oid),
  'fixed search path');
select is((select string_agg(p.proname::text, ' ' order by p.proname) from pg_proc p join fns on fns.fn::regprocedure = p.oid where p.provolatile <> 'v'),
  'assistant_settings_client', 'the read cannot write');

select tests.create_user('as-coach@t.local', 'Ann Coach') as coach_a \gset
select tests.create_user('as-coach-b@t.local', 'Bob Coach') as coach_b \gset
select tests.create_user('as-plain@t.local', 'Cat Coach') as coach_c \gset
select tests.create_user('as-jo@t.local', 'Jo One') as c_1 \gset
select tests.create_user('as-kit@t.local', 'Kit Two') as c_2 \gset
select tests.create_user('as-new@t.local', 'Noa New') as c_new \gset
select tests.create_user('as-off@t.local', 'Fay Off') as c_off \gset
select tests.create_user('as-pia@t.local', 'Pia Paused') as c_p \gset
select tests.create_user('as-bea@t.local', 'Bea Other') as c_b \gset
select tests.create_workspace('AS A', :'coach_a') as ws_a \gset
select tests.create_workspace('AS B', :'coach_b') as ws_b \gset
select tests.create_workspace('AS C', :'coach_c') as ws_c \gset
select tests.add_client(:'ws_a', u::uuid) from unnest(array[:'c_1', :'c_2', :'c_new', :'c_off', :'c_p']) as u;
select tests.add_client(:'ws_b', :'c_b');
-- Coach A is also coach B's client, so row-level security alone shows A some of B's data.
select tests.add_client(:'ws_b', :'coach_a');
insert into public.assistant_access (workspace_id, coach_id) values (:'ws_a', :'coach_a'), (:'ws_b', :'coach_b');
insert into public.nutrition_targets (workspace_id, client_id, calories, protein_g, carbs_g, fat_g, min_calories) values
  (:'ws_a', :'c_1', 2000, 150, 220, 70, 1500), (:'ws_b', :'c_b', 2100, 150, 220, 70, null),
  (:'ws_a', :'c_off', 2000, 150, 220, 70, null), (:'ws_a', :'c_p', 2000, 150, 220, 70, null);
insert into public.workouts (workspace_id, client_id, name, scheduled_on) values (:'ws_a', :'c_1', 'Leg day', current_date + 2);

select public.client_today(:'c_1', :'ws_a') as today \gset
select (:'today'::date + 7 - extract(isodow from :'today'::date)::int + 1)::date as monday \gset
create function pg_temp.mark(p_ws uuid, p_client uuid) returns text language sql stable as $$
  select public.assistant_settings_client(p_ws, p_client) ->> 'mark';
$$;
create function pg_temp.cal(p_ws uuid, p_client uuid, p_kcal int, p_mark text default 'x', p_checked boolean default false) returns text language sql immutable as $$
  select format('select public.assistant_set_calories(%L, %L, %L, %L, %L)', p_ws, p_client, p_kcal, p_mark, p_checked);
$$;
create function pg_temp.tmp(p_ws uuid, p_client uuid, p_kcal int, p_from date, p_to date, p_mark text default 'x', p_checked boolean default false) returns text language sql immutable as $$
  select format('select public.assistant_set_temporary_goal(%L, %L, %L, %L, %L, %L, %L)', p_ws, p_client, p_kcal, p_from, p_to, p_mark, p_checked);
$$;
create function pg_temp.wk(p_ws uuid, p_client uuid, p_from date, p_days text, p_carbs int, p_mark text default 'x', p_checked boolean default false) returns text language sql immutable as $$
  select format('select public.assistant_set_week_plan(%L, %L, %L, %L, %L, %L, %L)', p_ws, p_client, p_from, p_days, p_carbs, p_mark, p_checked);
$$;
create function pg_temp.run(p_sql text) returns text language plpgsql as $$
declare v jsonb; begin execute p_sql into v; return v ->> 'status'; end;
$$;

select tests.act_as(:'c_off');
select public.set_my_assistant_choice(:'ws_a', false);

-- The read.
select tests.act_as(:'coach_a');
select public.assistant_settings_client(:'ws_a', :'c_1') as f \gset
select is(:'f'::jsonb - 'mark', jsonb_build_object('today', :'today'::date, 'target', jsonb_build_object('calories', 2000, 'protein_g', 150, 'carbs_g', 220, 'fat_g', 70, 'min_calories', 1500),
  'plans', '[]'::jsonb, 'temps', '[]'::jsonb, 'training', jsonb_build_array(current_date + 2), 'meal', null), 'one client''s numbers');
select is((public.assistant_settings_client(:'ws_a', :'c_2') -> 'target'), 'null'::jsonb, 'a client without a target is still there');

-- Who may not read, and the same for every write.
create function pg_temp.refused(p_ws uuid, p_client uuid, p_code text, p_message text, p_who text) returns setof text language plpgsql as $$
declare v_sql text;
begin
  foreach v_sql in array array[format('select public.assistant_settings_client(%L, %L)', p_ws, p_client), pg_temp.cal(p_ws, p_client, 1900),
      pg_temp.tmp(p_ws, p_client, 1900, current_date + 2, current_date + 3), pg_temp.wk(p_ws, p_client, date_trunc('week', current_date + 7)::date, '{1}', 10)] loop
    return next throws_ok(v_sql, p_code, p_message, p_who || ': ' || split_part(split_part(v_sql, '.', 2), '(', 1));
  end loop;
end;
$$;
select pg_temp.refused(:'ws_a', :'c_b', '42501', 'client_not_allowed', 'another workspace''s client');
select pg_temp.refused(:'ws_b', :'c_b', '42501', 'no_access', 'a workspace where the caller is only a client');
select tests.act_as(:'coach_b');
select pg_temp.refused(:'ws_a', :'c_1', '42501', 'no_access', 'another coach');
select tests.act_as(:'c_1');
select pg_temp.refused(:'ws_a', :'c_1', '42501', 'no_access', 'the client');
select tests.act_as(:'c_2');
select pg_temp.refused(:'ws_a', :'c_1', '42501', 'no_access', 'another client');
select tests.act_as(:'coach_c');
select pg_temp.refused(:'ws_c', :'c_1', '42501', 'no_access', 'a coach without Sova');
select tests.act_as_session(:'coach_a', gen_random_uuid());
select pg_temp.refused(:'ws_a', :'c_1', '42501', 'no_access', 'a session without two-step');

-- A client who turned Sova off, and a paused one.
select tests.act_as(:'coach_a');
select throws_ok(format('select public.assistant_settings_client(%L, %L)', :'ws_a', :'c_off'), '42501', 'client_not_allowed', 'never read for a client who turned Sova off');
select is(pg_temp.run(pg_temp.cal(:'ws_a', :'c_off', 1900)), 'off', 'calories: off');
select is(pg_temp.run(pg_temp.tmp(:'ws_a', :'c_off', 1900, current_date + 2, current_date + 3)), 'off', 'temporary goal: off');
select is(pg_temp.run(pg_temp.wk(:'ws_a', :'c_off', :'monday', '{1}', 10)), 'off', 'week plan: off');

-- Daily calories.
select pg_temp.mark(:'ws_a', :'c_1') as m1 \gset
select is(pg_temp.run(pg_temp.cal(:'ws_a', :'c_1', 2200, 'old')), 'changed', 'a card from before a change writes nothing');
select is(pg_temp.run(pg_temp.cal(:'ws_a', :'c_1', 2200, null)), 'changed', 'nor does one without a mark');
select throws_ok(pg_temp.cal(:'ws_a', :'c_1', 1400, :'m1'), '22023', 'Tick that this is safe for this client first.', 'below their own lowest: not without the tick');
select throws_ok(pg_temp.cal(:'ws_a', :'c_1', 1500, :'m1'), '22023', 'Tick that this is safe for this client first.', 'a quarter lower in one step: not without the tick');
select throws_ok(pg_temp.cal(:'ws_a', :'c_1', 100, :'m1', true), '22023', null, 'never an impossible number');
select is(pg_temp.run(pg_temp.cal(:'ws_a', :'c_1', 2200, :'m1')), 'saved', 'the coach confirms: saved');
reset role;
select results_eq(format('select calories::int, protein_g::int, carbs_g::int, fat_g::int, min_calories::int from public.nutrition_targets where client_id = %L order by calories', :'c_1'),
  $$values (2200, 150, 220, 70, 1500)$$, 'only the calories');
select tests.act_as(:'coach_a');
select is(pg_temp.run(pg_temp.cal(:'ws_a', :'c_1', 2200, :'m1')), 'saved', 'sent again after a lost answer: still saved');
select is(pg_temp.run(pg_temp.cal(:'ws_a', :'c_1', 2100, :'m1')), 'changed', 'the same card with another number is not');
select is(pg_temp.run(pg_temp.cal(:'ws_a', :'c_2', 1900, pg_temp.mark(:'ws_a', :'c_2'))), 'saved', 'a first target');
select is(pg_temp.run(pg_temp.cal(:'ws_a', :'c_2', 1100, pg_temp.mark(:'ws_a', :'c_2'), true)), 'saved', 'a low one, ticked');
-- A first target has no usual number or lowest to compare with: 1,200 still asks for the tick.
select pg_temp.mark(:'ws_a', :'c_new') as n1 \gset
select throws_ok(pg_temp.cal(:'ws_a', :'c_new', 1199, :'n1'), '22023', 'Tick that this is safe for this client first.', 'a first target under 1,200: not without the tick');
select is(public.assistant_settings_client(:'ws_a', :'c_new') -> 'target', 'null'::jsonb, 'and nothing was written');
select is(pg_temp.run(pg_temp.cal(:'ws_a', :'c_new', 1199, :'n1', true)), 'saved', 'a first target under 1,200, ticked');
select is((public.assistant_settings_client(:'ws_a', :'c_new') -> 'target' ->> 'calories')::int, 1199, 'saved as their target');

-- Temporary goal.
select pg_temp.mark(:'ws_a', :'c_1') as m2 \gset
select isnt(:'m2'::text, :'m1'::text, 'a new target is a new mark');
select is(pg_temp.run(pg_temp.tmp(:'ws_a', :'c_1', 2400, :'today'::date - 1, :'today'::date + 1, :'m2')), 'past', 'a day that has passed on the client''s calendar');
select is(pg_temp.run(pg_temp.tmp(:'ws_a', :'c_1', 2400, :'today'::date + 3, :'today'::date + 5, :'m1')), 'changed', 'stale');
select throws_ok(pg_temp.tmp(:'ws_a', :'c_1', 1000, :'today'::date + 3, :'today'::date + 5, :'m2'), '22023', 'Tick that this is safe for this client first.', 'low: not without the tick');
select is(pg_temp.run(pg_temp.tmp(:'ws_a', :'c_1', 2400, :'today'::date + 3, :'today'::date + 5, :'m2')), 'saved', 'saved');
select is(pg_temp.run(pg_temp.tmp(:'ws_a', :'c_1', 2400, :'today'::date + 3, :'today'::date + 5, :'m2')), 'saved', 'sent again: one goal');
select pg_temp.mark(:'ws_a', :'c_1') as m3 \gset
select throws_ok(pg_temp.tmp(:'ws_a', :'c_1', 2500, :'today'::date + 4, :'today'::date + 6, :'m3'), '23P01', null, 'never over another temporary goal');
select is(jsonb_array_length(public.assistant_settings_client(:'ws_a', :'c_1') -> 'temps'), 1, 'the card sees it');

-- Week plan.
select throws_ok(pg_temp.wk(:'ws_a', :'c_1', :'monday'::date + 1, '{1,4}', 50, :'m3'), '22023', 'A week plan starts on a Monday.', 'only from a Monday');
select is(pg_temp.run(pg_temp.wk(:'ws_a', :'c_1', :'monday'::date - 14, '{1,4}', 50, :'m3')), 'past', 'not from a week that has passed');
select is(pg_temp.run(pg_temp.wk(:'ws_a', :'c_1', :'monday', '{1,4}', 50, :'m2')), 'changed', 'stale');
select is(pg_temp.run(pg_temp.wk(:'ws_a', :'c_1', :'monday', '{1,4}', 50, :'m3')), 'saved', 'saved');
select is(pg_temp.run(pg_temp.wk(:'ws_a', :'c_1', :'monday', '{4,1}', 50, :'m3')), 'saved', 'sent again: saved');
select is((select jsonb_agg(p ->> 'pattern') from jsonb_array_elements(public.assistant_settings_client(:'ws_a', :'c_1') -> 'plans') p), '["zigzag"]'::jsonb, 'one plan, and the card sees it');
select throws_ok(pg_temp.wk(:'ws_a', :'c_2', :'monday', '{1}', 50, pg_temp.mark(:'ws_a', :'c_2')), null, null, 'a client without the grams has no week plan');

-- A low temporary goal, ticked.
select is(pg_temp.run(pg_temp.tmp(:'ws_a', :'c_1', 1000, :'today'::date + 10, :'today'::date + 11, pg_temp.mark(:'ws_a', :'c_1'), true)), 'saved', 'a low temporary goal, ticked');
select is((select jsonb_agg(jsonb_build_array(t ->> 'starts_on', t -> 'calories')) from jsonb_array_elements(public.assistant_settings_client(:'ws_a', :'c_1') -> 'temps') t where (t ->> 'calories')::numeric < 1200),
  jsonb_build_array(jsonb_build_array(:'today'::date + 10, 1000)), 'saved for its own days');

-- Days under the lowest, and a paused client.
reset role;
update public.nutrition_targets set min_calories = 2190 where workspace_id = :'ws_a' and client_id = :'c_1';
select tests.act_as(:'coach_a');
select throws_ok(pg_temp.wk(:'ws_a', :'c_1', :'monday', '{2}', 50, pg_temp.mark(:'ws_a', :'c_1')), '22023', 'Tick that this is safe for this client first.', 'days under the lowest: not without the tick');

reset role;
insert into public.paused_clients (workspace_id, user_id) values (:'ws_a', :'c_p') on conflict do nothing;
select tests.act_as(:'coach_a');
select throws_ok(pg_temp.cal(:'ws_a', :'c_p', 1900), 'PT429', 'client_paused', 'calories: not for a paused client');
select throws_ok(pg_temp.tmp(:'ws_a', :'c_p', 1900, current_date + 2, current_date + 3), 'PT429', 'client_paused', 'temporary goal: not for a paused client');
select throws_ok(pg_temp.wk(:'ws_a', :'c_p', :'monday', '{1}', 10), 'PT429', 'client_paused', 'week plan: not for a paused client');
reset role;
select is((select count(*)::int from public.nutrition_targets where calories <> 2000 and client_id in (:'c_p', :'c_off', :'c_b') and workspace_id = :'ws_a')
  + (select count(*)::int from public.nutrition_temp_goals where workspace_id = :'ws_a') + (select count(*)::int from public.nutrition_week_plans where workspace_id = :'ws_a'),
  3, 'nothing else was written');

select * from finish();
rollback;
