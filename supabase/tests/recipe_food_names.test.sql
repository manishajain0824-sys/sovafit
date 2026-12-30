begin;
select plan(9);

-- 20261230100200_recipe_food_names.sql: the short name and detail line of a saved recipe's ingredients, so a reopened
-- recipe reads as it did when the food was added. This workspace's coaches only; no other workspace's or client's foods.
select tests.create_user('rfn-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('rfn-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('rfn-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_workspace('RFN A', :'coach_a') as ws_a \gset
select tests.create_workspace('RFN B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');

create temp table rfn (key text primary key, food uuid, version uuid) on commit drop;
grant select on rfn to authenticated, anon;
with ins as (
  insert into public.foods (kind, workspace_id, owner_id, owner_role, name, brand) values
    ('custom', :'ws_a', :'coach_a', 'coach', 'Rice, my way', 'Home'),
    ('custom', :'ws_b', :'coach_b', 'coach', 'B secret sauce', null),
    ('custom', :'ws_a', :'a1', 'client', 'Client shake', null)
  returning id, name
)
insert into rfn (key, food) select case name when 'Rice, my way' then 'a' when 'B secret sauce' then 'b' else 'c' end, id from ins;
with v as (
  insert into public.food_versions (food_id, name, brand, kcal, protein_g, carbs_g, fat_g)
  select f.id, f.name, f.brand, 100, 1, 1, 1 from public.foods f join rfn r on r.food = f.id
  returning id, food_id
)
update rfn set version = v.id from v where v.food_id = rfn.food;
insert into rfn select 'ref', f.id, f.current_version_id from public.foods f where f.kind = 'ref' and f.source_id = 'usda:169291';

create function pg_temp.names(p_ws uuid) returns text language sql as $$
  select coalesce(string_agg(r.key || ':' || n.short_name || '|' || coalesce(n.detail, ''), ' ; ' order by r.key), '')
  from public.recipe_food_names(p_ws, (select array_agg(version) from rfn)) n join rfn r on r.version = n.version_id
$$;

select ok((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p
  where p.oid = 'public.recipe_food_names(uuid, uuid[])'::regprocedure), 'security definer with an empty search_path');
select ok(has_function_privilege('authenticated', 'public.recipe_food_names(uuid, uuid[])', 'execute')
  and not has_function_privilege('anon', 'public.recipe_food_names(uuid, uuid[])', 'execute')
  and not has_function_privilege('service_role', 'public.recipe_food_names(uuid, uuid[])', 'execute'),
  'only signed-in users call it');

set local role anon;
select throws_ok(format('select * from public.recipe_food_names(%L, array[]::uuid[])', :'ws_a'), '42501', null, 'not signed in: refused');
reset role;
select tests.act_as(:'a1');
select throws_ok(format('select * from public.recipe_food_names(%L, array[]::uuid[])', :'ws_a'), '42501', null, 'a client of the workspace: refused');
reset role;
select tests.act_as(:'coach_b');
select throws_ok(format('select * from public.recipe_food_names(%L, array[]::uuid[])', :'ws_a'), '42501', null, 'another workspace''s coach: refused');
select is(pg_temp.names(:'ws_b'), 'b:B secret sauce| ; ref:Zucchini|raw, with skin',
  'coach B gets their own and the shared food, never coach A''s or a client''s');
reset role;

select tests.act_as(:'coach_a');
select is(pg_temp.names(:'ws_a'), 'a:Rice, my way|Home ; ref:Zucchini|raw, with skin',
  'coach A: own food whole with its brand, the curated short name; never B''s or a client''s');
select throws_ok(format('select * from public.recipe_food_names(%L, null)', :'ws_a'), '22023', null, 'no list: refused');
select throws_ok(format('select * from public.recipe_food_names(%L, array_fill(gen_random_uuid(), array[61]))', :'ws_a'),
  '22023', null, 'more than 60 foods: refused');
reset role;

select * from finish();
rollback;
