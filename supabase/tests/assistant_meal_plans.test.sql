begin;
select plan(60);

-- 20261231270000_assistant_meal_plans.sql: what Sova's meal cards read, and what their two Confirm presses write, as
-- the coach. All or nothing; never for another workspace's client, recipe or food, a client who turned Sova off, a card
-- that no longer tells the truth, or a day that has passed.

create temp table fns as select unnest(array[
  'public.assistant_meal_recipes(uuid)', 'public.assistant_meal_foods(uuid,text[])', 'public.assistant_meal_clients(uuid,uuid[])',
  'public.assistant_assign_meal_plan(uuid,jsonb,jsonb,date,integer)', 'public.assistant_end_meal_plan(uuid,uuid,uuid,date)']) as fn;
select ok((select bool_and(has_function_privilege('authenticated', fn, 'execute') and not has_function_privilege('anon', fn, 'execute')
  and not has_function_privilege('service_role', fn, 'execute')) from fns), 'signed-in users only');
select is((select string_agg(p.proname::text, ' ') from pg_proc p join fns on fns.fn::regprocedure = p.oid where p.prosecdef),
  'assistant_meal_foods', 'only the food lookup runs with more than the coach''s rights');
select ok((select bool_and(p.proconfig = array['search_path=""']) from pg_proc p join fns on fns.fn::regprocedure = p.oid), 'fixed search path');
select is((select string_agg(p.proname::text, ' ' order by p.proname) from pg_proc p join fns on fns.fn::regprocedure = p.oid where p.provolatile = 'v'),
  'assistant_assign_meal_plan assistant_end_meal_plan', 'the reads cannot write');

select tests.create_user('am-coach@t.local', 'Ann Coach') as coach_a \gset
select tests.create_user('am-coach-b@t.local', 'Bob Coach') as coach_b \gset
select tests.create_user('am-plain@t.local', 'Cat Coach') as coach_c \gset
select tests.create_user('am-jo@t.local', 'Jo One') as c_1 \gset
select tests.create_user('am-kit@t.local', 'Kit Two') as c_2 \gset
select tests.create_user('am-off@t.local', 'Fay Off') as c_off \gset
select tests.create_user('am-bea@t.local', 'Bea Other') as c_b \gset
select tests.create_workspace('AM A', :'coach_a') as ws_a \gset
select tests.create_workspace('AM B', :'coach_b') as ws_b \gset
select tests.create_workspace('AM C', :'coach_c') as ws_c \gset
select tests.add_client(:'ws_a', u::uuid) from unnest(array[:'c_1', :'c_2', :'c_off']) as u;
select tests.add_client(:'ws_b', :'c_b');
-- Coach A is also coach B's client, so row-level security alone lets A read some of B's food data.
select tests.add_client(:'ws_b', :'coach_a');
insert into public.assistant_access (workspace_id, coach_id) values (:'ws_a', :'coach_a'), (:'ws_b', :'coach_b');

-- Foods: a shared one, A's own, B's own. Values per 100 g.
create function pg_temp.food(p_ws uuid, p_owner uuid, p_name text, p_brand text, p_servings jsonb, out food uuid, out version uuid)
language plpgsql as $$
begin
  food := gen_random_uuid();
  version := gen_random_uuid();
  insert into public.foods (id, kind, workspace_id, owner_id, owner_role, name, source_id)
  values (food, case when p_ws is null then 'ref' else 'custom' end, p_ws, p_owner, case when p_ws is null then null else 'coach' end, p_name,
    case when p_ws is null then 'sov-in:am-test-food' end);
  insert into public.food_versions (id, food_id, name, brand, kcal, protein_g, carbs_g, fat_g, servings)
  values (version, food, p_name, p_brand, 200, 10, 20, 5, p_servings);
  update public.foods set current_version_id = version where id = food;
end;
$$;
select food as f_ref, version as fv_ref from pg_temp.food(null, null, 'Zzquark, raw', null, '[{"label": "1 cup", "grams": 200}, {"label": "1 medium", "grams": 50}]') \gset
select food as f_own, version as fv_own from pg_temp.food(:'ws_a', :'coach_a', 'Zzquark bites', 'House', '[]') \gset
select food as f_b, version as fv_b from pg_temp.food(:'ws_b', :'coach_b', 'Zzquark theirs', null, '[]') \gset

-- Recipes: A's with a list, A's without one, A's deleted, B's.
create function pg_temp.recipe(p_ws uuid, p_owner uuid, p_role text, p_name text) returns uuid language plpgsql as $$
declare v_r uuid := gen_random_uuid(); v_v uuid := gen_random_uuid();
begin
  insert into public.recipes (id, workspace_id, owner_id, owner_role, name, yield_servings, categories) values (v_r, p_ws, p_owner, p_role, p_name, 2, '{dinner}');
  insert into public.recipe_versions (id, recipe_id, name, yield_servings, total_grams, grams_per_serving, kcal, protein_g, carbs_g,
    fat_g, fiber_g, sugar_g, sat_fat_g, sodium_mg, kcal_100g, protein_100g, carbs_100g, fat_100g, fiber_100g, sugar_100g, sat_fat_100g, sodium_100g, created_by)
  values (v_v, v_r, p_name, 2, 600, 300, 600, 30, 60, 15, 0, 0, 0, 0, 200, 10, 20, 5, 0, 0, 0, 0, p_owner);
  update public.recipes set current_version_id = v_v where id = v_r;
  return v_r;
end;
$$;
select pg_temp.recipe(:'ws_a', :'coach_a', 'coach', 'AM curry') as r_1 \gset
select pg_temp.recipe(:'ws_a', :'coach_a', 'coach', 'AM no list') as r_2 \gset
select pg_temp.recipe(:'ws_a', :'coach_a', 'coach', 'AM gone') as r_gone \gset
select pg_temp.recipe(:'ws_a', :'c_1', 'client', 'AM client recipe') as r_client \gset
select pg_temp.recipe(:'ws_b', :'coach_b', 'coach', 'AM theirs') as r_b \gset
update public.recipes set deleted_at = now() where id = :'r_gone';
insert into public.recipe_ingredients (recipe_id, position, food_version_id, name, brand, serving_label, quantity, grams)
values (:'r_1', 0, :'fv_ref', 'Zzquark, raw', null, '1 cup', 1, 200), (:'r_1', 1, :'fv_own', 'Zzquark bites', 'House', '100 g', 1, 100);
select current_version_id as rv_1 from public.recipes where id = :'r_1' \gset
select current_version_id as rv_b from public.recipes where id = :'r_b' \gset
insert into public.client_food_notes (workspace_id, client_id, cannot_eat) values (:'ws_a', :'c_1', '{peanuts}');
insert into public.nutrition_targets (workspace_id, client_id, calories, protein_g, carbs_g, fat_g, min_calories) values (:'ws_a', :'c_1', 2200, 150, 220, 70, 1500);

-- One dinner from a recipe and one snack from a food.
create function pg_temp.doc(p_id uuid, p_ws uuid, p_name text, p_recipe uuid, p_food uuid) returns jsonb language sql immutable as $$
  select jsonb_build_object('id', p_id, 'workspace_id', p_ws, 'name', p_name, 'note', 'Keep it easy', 'cycle_weeks', 1, 'items', jsonb_build_array(
    jsonb_build_object('kind', 'recipe', 'recipe_version_id', p_recipe, 'serving_label', '1 serving', 'quantity', 1, 'week', 1, 'day', 1, 'slot', 'Dinner', 'position', 0, 'alt_group', null),
    jsonb_build_object('kind', 'food', 'food_version_id', p_food, 'serving_label', '100 g', 'quantity', 1, 'week', 1, 'day', 1, 'slot', 'Snack', 'position', 0, 'alt_group', null)));
$$;
-- The clients as the card just read them.
create function pg_temp.seen(p_ws uuid, variadic p_clients uuid[]) returns jsonb language sql stable as $$
  select jsonb_agg(jsonb_build_object('client_id', c.client_id, 'mark', c.mark)) from public.assistant_meal_clients(p_ws, p_clients) c;
$$;
create function pg_temp.raw(p_client uuid) returns jsonb language sql immutable as $$
  select jsonb_build_array(jsonb_build_object('client_id', p_client, 'mark', 'x'));
$$;
create function pg_temp.call(p_ws uuid, p_doc jsonb, p_clients jsonb, p_start date, p_weeks int) returns text language sql immutable as $$
  select format('select public.assistant_assign_meal_plan(%L, %L::jsonb, %L::jsonb, %L, %L)', p_ws, p_doc, p_clients, p_start, p_weeks);
$$;
create function pg_temp.end_call(p_ws uuid, p_client uuid, p_run uuid, p_day date) returns text language sql immutable as $$
  select format('select public.assistant_end_meal_plan(%L, %L, %L, %L)', p_ws, p_client, p_run, p_day);
$$;
select gen_random_uuid() as p1, gen_random_uuid() as p2, gen_random_uuid() as p3 \gset
select pg_temp.doc(:'p1', :'ws_a', 'Cut', :'rv_1', :'fv_ref') as d1, pg_temp.doc(:'p2', :'ws_a', 'Lean and steady', :'rv_1', :'fv_ref') as d2,
  pg_temp.doc(:'p3', :'ws_a', 'Third', :'rv_1', :'fv_ref') as d3 \gset

select tests.act_as(:'c_off');
select public.set_my_assistant_choice(:'ws_a', false);
select tests.act_as(:'coach_a');

-- Reads.
select results_eq(format('select name from public.assistant_meal_recipes(%L)', :'ws_a'), $$values ('AM curry'::text), ('AM no list')$$,
  'only this coach''s live recipes: not a client''s, a deleted one or another workspace''s');
select is((select ingredients from public.assistant_meal_recipes(:'ws_a') where name = 'AM curry'),
  '[{"name": "Zzquark, raw", "packaged": false}, {"name": "Zzquark bites", "packaged": true}]'::jsonb, 'with what is in it, and which parts hide their own contents');
select is((select ingredients from public.assistant_meal_recipes(:'ws_a') where name = 'AM no list'), null, 'a recipe without a list says so');
select is((select kcal from public.assistant_meal_recipes(:'ws_a') where name = 'AM curry'), 600::numeric, 'per serving');
select results_eq(format('select name, own, serving_label, kcal from public.assistant_meal_foods(%L, %L)', :'ws_a', '{Zzquark}'),
  $$values ('Zzquark, raw'::text, false, '1 medium'::text, 100::numeric), ('Zzquark bites', true, '100 g', 200)$$,
  'foods by name in their usual serving, never another workspace''s even when row-level security would show it');
select is((select count(*)::int from public.assistant_meal_foods(:'ws_a', '{Zzquarks}')), 2, 'a plural finds them');
select is((select count(*)::int from public.assistant_meal_foods(:'ws_a', '{"%", "_", ""}') where name like 'Zz%'), 0, 'search characters are not wildcards');
select throws_ok(format('select * from public.assistant_meal_foods(%L, %L)', :'ws_a', '{}'), '22023', null, 'no names is refused');
select throws_ok(format('select * from public.assistant_meal_foods(%L, %L)', :'ws_a', '{a,b,c,d,e,f,g,h,i}'), '22023', null, 'nine names is refused');
select results_eq(format('select min_calories, cannot_eat, runs from public.assistant_meal_clients(%L, array[%L]::uuid[])', :'ws_a', :'c_1'),
  $$values (1500::numeric, '{peanuts}'::text[], '[]'::jsonb)$$, 'what the card checks a client against');
select is((select diet || cannot_eat from public.assistant_meal_clients(:'ws_a', array[:'c_2']::uuid[])), '{}'::text[], 'a client without notes is still there');
select throws_ok(format('select * from public.assistant_meal_clients(%L, array[%L, %L]::uuid[])', :'ws_a', :'c_1', :'c_off'), '42501', 'client_not_allowed', 'never for a client who turned Sova off');
select throws_ok(format('select * from public.assistant_meal_clients(%L, array[%L]::uuid[])', :'ws_a', :'c_b'), '42501', 'client_not_allowed', 'never for another workspace''s client');

-- Saves and assigns.
select is(public.assistant_assign_meal_plan(:'ws_a', :'d1', pg_temp.seen(:'ws_a', :'c_1'), current_date, 8), '{"status": "assigned"}'::jsonb, 'the coach confirms: assigned');
select results_eq(format('select name, archived_at is null from public.meal_plans where id = %L', :'p1'), $$values ('Cut'::text, true)$$, 'it is in the library');
select results_eq(format('select starts_on, ends_on from public.client_meal_plans where client_id = %L', :'c_1'), $$values (current_date, current_date + 55)$$, 'the client has it for whole weeks');
select pg_temp.seen(:'ws_a', :'c_1') as s_1 \gset
select is(public.assistant_assign_meal_plan(:'ws_a', :'d2', :'s_1', current_date + 7, 4), '{"status": "assigned"}'::jsonb, 'a second plan over the first');
select results_eq(format('select p.name, a.starts_on, a.ends_on from public.client_meal_plans a join public.meal_plans p on p.id = a.plan_id where a.client_id = %L order by 2', :'c_1'),
  $$values ('Cut'::text, current_date, current_date + 6), ('Lean and steady', current_date + 7, current_date + 34)$$, 'the first ends the day before, and does not come back');

-- Retries and repeats.
select is(public.assistant_assign_meal_plan(:'ws_a', :'d2', :'s_1', current_date + 7, 4), '{"status": "assigned"}'::jsonb, 'sent again after a lost answer');
select is((select count(*)::int from public.client_meal_plans where client_id = :'c_1'), 2, 'nothing is given twice');
select is((select count(*)::int from public.meal_plan_versions where plan_id = :'p2'), 1, 'nor saved twice');
reset role;
update public.meal_plans set name = 'Renamed by the coach' where id = :'p2';
select tests.act_as(:'coach_a');
select is(public.assistant_assign_meal_plan(:'ws_a', :'d2', pg_temp.seen(:'ws_a', :'c_1', :'c_2'), current_date + 7, 4), '{"status": "assigned"}'::jsonb, 'given to one more client');
select is((select count(*)::int from public.client_meal_plans where plan_id = :'p2'), 2, 'only the new client gets it');
select is((select count(*)::int from public.meal_plan_versions where plan_id = :'p2'), 1, 'and the library''s plan is never written over');

-- A card that no longer tells the truth.
select is(public.assistant_assign_meal_plan(:'ws_a', :'d3', :'s_1', current_date + 14, 2),
  jsonb_build_object('status', 'changed', 'changed', jsonb_build_array(:'c_1')), 'their plans changed since the card: it says who');
select is((select count(*)::int from public.meal_plans where id = :'p3'), 0, 'and nothing is saved');
select pg_temp.seen(:'ws_a', :'c_1') as s_2 \gset
reset role;
update public.client_food_notes set cannot_eat = '{peanuts,fish}' where client_id = :'c_1';
select tests.act_as(:'coach_a');
select is(public.assistant_assign_meal_plan(:'ws_a', :'d3', :'s_2', current_date + 14, 2) ->> 'status', 'changed', 'so does a new allergy');
select pg_temp.seen(:'ws_a', :'c_1') as s_3 \gset
update public.nutrition_targets set min_calories = 1700 where client_id = :'c_1';
select is(public.assistant_assign_meal_plan(:'ws_a', :'d3', :'s_3', current_date + 14, 2) ->> 'status', 'changed', 'and a new lowest for calories');

-- Sova off: all or nothing.
select is(public.assistant_assign_meal_plan(:'ws_a', :'d3', pg_temp.seen(:'ws_a', :'c_2') || pg_temp.raw(:'c_off'), current_date, 2),
  jsonb_build_object('status', 'off', 'off', jsonb_build_array(:'c_off')), 'a client who turned Sova off: the answer names them');
select is((select count(*)::int from public.meal_plans where id = :'p3'), 0, 'and nothing is saved for anyone');

-- Refused, nothing written.
select throws_ok(pg_temp.call(:'ws_a', :'d3', pg_temp.seen(:'ws_a', :'c_2'), current_date - 2, 2), '22023', 'That day has passed', 'a day that has passed');
select throws_ok(pg_temp.call(:'ws_a', :'d3', pg_temp.seen(:'ws_a', :'c_2'), current_date, 27), '22023', null, 'longer than assigning allows');
select throws_ok(pg_temp.call(:'ws_a', :'d3', '[]', current_date, 2), '22023', null, 'no clients');
select throws_ok(pg_temp.call(:'ws_a', :'d3', pg_temp.raw(:'c_1') || pg_temp.raw(:'c_1'), current_date, 2), '22023', null, 'the same client twice');
select throws_ok(pg_temp.call(:'ws_a', :'d3', pg_temp.raw(:'c_b'), current_date, 2), '42501', null, 'another workspace''s client');
select throws_ok(pg_temp.call(:'ws_a', pg_temp.doc(:'p3', :'ws_a', 'Third', :'rv_b', :'fv_ref'), pg_temp.seen(:'ws_a', :'c_2'), current_date, 2), '42501', null, 'another workspace''s recipe');
select throws_ok(pg_temp.call(:'ws_a', pg_temp.doc(:'p3', :'ws_a', 'Third', :'rv_1', :'fv_b'), pg_temp.seen(:'ws_a', :'c_2'), current_date, 2), '42501', null, 'another workspace''s food');
select throws_ok(pg_temp.call(:'ws_a', pg_temp.doc(:'p3', :'ws_b', 'Third', :'rv_1', :'fv_ref'), pg_temp.seen(:'ws_a', :'c_2'), current_date, 2), '22004', null, 'a plan for another workspace');
select is((select count(*)::int from public.meal_plans where id = :'p3'), 0, 'none of these saved anything');

-- Ending.
select id as run from public.client_meal_plans where client_id = :'c_1' and plan_id = :'p1' \gset
select id as run_next from public.client_meal_plans where client_id = :'c_1' and plan_id = :'p2' \gset
select throws_ok(pg_temp.end_call(:'ws_a', :'c_2', :'run', current_date), '42501', 'That plan is not this client''s', 'only the client on the card');
select is(public.assistant_end_meal_plan(:'ws_a', :'c_1', :'run', current_date), '{"status": "ended"}'::jsonb, 'the coach confirms: ended');
select is((select ends_on from public.client_meal_plans where id = :'run'), current_date, 'today is the last day');
select is(public.assistant_end_meal_plan(:'ws_a', :'c_1', :'run', current_date + 1), '{"status": "ended"}'::jsonb, 'sent again, even later');
select is((select ends_on from public.client_meal_plans where id = :'run'), current_date, 'never gets longer');
select is((select count(*)::int from public.meal_plans where id = :'p1' and archived_at is null), 1, 'the plan stays in the library');

-- Who may press Confirm.
select tests.act_as(:'coach_b');
select throws_ok(pg_temp.call(:'ws_a', :'d3', pg_temp.raw(:'c_1'), current_date, 2), '42501', 'no_access', 'another coach cannot assign');
select throws_ok(format('select * from public.assistant_meal_recipes(%L)', :'ws_a'), '42501', 'no_access', 'or read its recipes');
select throws_ok(format('select * from public.assistant_meal_foods(%L, %L)', :'ws_a', '{zzquark}'), '42501', 'no_access', 'or its foods');
select throws_ok(format('select * from public.assistant_meal_clients(%L, array[%L]::uuid[])', :'ws_a', :'c_1'), '42501', 'no_access', 'or its clients');
select throws_ok(pg_temp.end_call(:'ws_b', :'c_b', :'run_next', current_date), '42501', 'That plan is not this client''s', 'or end another workspace''s run');
select tests.act_as(:'coach_c');
select throws_ok(pg_temp.call(:'ws_c', :'d3', pg_temp.raw(:'c_1'), current_date, 2), '42501', 'no_access', 'a coach without Sova is refused');
select tests.act_as(:'c_1');
select throws_ok(pg_temp.end_call(:'ws_a', :'c_1', :'run_next', current_date), '42501', 'no_access', 'a client is refused');
select throws_ok(format('select * from public.assistant_meal_recipes(%L)', :'ws_a'), '42501', 'no_access', 'and reads nothing');
select tests.act_as_anon();
select throws_ok(pg_temp.call(:'ws_a', :'d3', pg_temp.raw(:'c_1'), current_date, 2), '42501', null, 'signed out is refused');

reset role;
delete from public.coach_secure_sessions where user_id = :'coach_a';
select set_config('request.jwt.claims', json_build_object('sub', :'coach_a', 'role', 'authenticated', 'aal', 'aal1', 'session_id', gen_random_uuid())::text, true);
set local role authenticated;
select throws_ok(pg_temp.call(:'ws_a', :'d3', pg_temp.raw(:'c_1'), current_date, 2), '42501', 'no_access', 'a password-only coach session cannot assign');
select throws_ok(format('select * from public.assistant_meal_clients(%L, array[%L]::uuid[])', :'ws_a', :'c_1'), '42501', 'no_access', 'or read a client');

select * from finish();
rollback;
