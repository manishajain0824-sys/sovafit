begin;
select plan(27);

-- first_meal_amounts (20261224110000): how much of a meal was logged the first time, for the caller's own meals only.
select tests.create_user('fm-coach@t.local', 'Coach') as coach \gset
select tests.create_user('fm-a@t.local', 'Client A') as a \gset
select tests.create_user('fm-b@t.local', 'Client B') as b \gset
select tests.create_user('fm-ocoach@t.local', 'Other coach') as ocoach \gset
select tests.create_workspace('FM', :'coach') as ws \gset
select tests.create_workspace('FM2', :'ocoach') as ws2 \gset
select tests.add_client(:'ws', :'a');
select tests.add_client(:'ws', :'b');

select tests.act_as(:'coach');
select public.save_custom_food(json_build_object('workspace_id', :'ws', 'name', 'FM cereal', 'kcal', 380, 'protein', 8, 'carbs', 80, 'fat', 3,
  'servings', json_build_array(json_build_object('label', 'pouch', 'grams', 40)))::jsonb) as cereal \gset
select public.save_custom_food(json_build_object('workspace_id', :'ws', 'name', 'FM milk', 'kcal', 50, 'protein', 3, 'carbs', 5, 'fat', 2,
  'servings', json_build_array(json_build_object('label', 'cup', 'grams', 240)))::jsonb) as milk \gset
select (public.save_recipe(json_build_object('workspace_id', :'ws', 'name', 'FM sauce', 'yield_servings', 2)::jsonb,
  json_build_array(json_build_object('food_version_id', :'milk', 'serving_label', 'g', 'quantity', 100))::jsonb)) ->> 'recipe_id' as sauce \gset
reset role;
select id as sauce_v from public.recipe_versions where recipe_id = :'sauce' limit 1 \gset

-- One meal: "version,unit,quantity" per food; a version starting with r: is a recipe's.
create function pg_temp.meal(p_id uuid, p_ws uuid, p_client uuid, p_at timestamptz, variadic p_items text[] default '{}') returns void language plpgsql as $$
declare x text; f text[]; n int := 0;
begin
  insert into public.meals (id, workspace_id, client_id, eaten_at, eaten_on, created_at, calories) values (p_id, p_ws, p_client, p_at, p_at::date, p_at, 100);
  foreach x in array p_items loop
    f := string_to_array(x, ',');
    insert into public.meal_items (meal_id, workspace_id, client_id, position, food_version_id, recipe_version_id, name, serving_label, quantity, grams, kcal, protein_g, carbs_g, fat_g, fiber_g)
    values (p_id, p_ws, p_client, n, case when f[1] not like 'r:%' then f[1]::uuid end, case when f[1] like 'r:%' then substr(f[1], 3)::uuid end, 'x', f[2], f[3]::numeric, 10, 10, 1, 1, 1, 0);
    n := n + 1;
  end loop;
end $$;
create function pg_temp.id(n int) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000000f' || lpad(n::text, 4, '0'))::uuid $$;

select pg_temp.meal(pg_temp.id(1), :'ws', :'a', '2026-01-05 08:00+00', :'cereal' || ',pouch,1', :'milk' || ',g,200');   -- the first, long ago
select pg_temp.meal(pg_temp.id(2), :'ws', :'a', '2026-12-20 08:00+00', :'milk' || ',g,400', :'cereal' || ',Pouch,2');    -- double, other order and case
select pg_temp.meal(pg_temp.id(3), :'ws', :'a', '2026-12-21 08:00+00', :'cereal' || ',pouch,1', :'milk' || ',g,150', :'milk' || ',g,50'); -- the first again, milk twice
select pg_temp.meal(pg_temp.id(4), :'ws', :'a', '2026-12-22 08:00+00', :'cereal' || ',g,40', :'milk' || ',g,200');       -- another unit
select pg_temp.meal(pg_temp.id(5), :'ws', :'a', '2026-12-22 09:00+00', :'cereal' || ',pouch,1', :'milk' || ',g,200', 'r:' || :'sauce_v' || ',serving,1'); -- plus a recipe
select pg_temp.meal(pg_temp.id(6), :'ws', :'a', '2026-12-22 10:00+00');                                                   -- typed calories: no foods
select pg_temp.meal(pg_temp.id(7), :'ws', :'b', '2025-12-01 08:00+00', :'cereal' || ',pouch,5', :'milk' || ',g,1000');    -- another client, earlier
-- A client who moved from another coach (one at a time: one_workspace_per_client), with a food both coaches have.
select tests.create_user('fm-two@t.local', 'Moved client') as two \gset
select tests.add_client(:'ws2', :'two');
insert into public.foods (kind, source_id, name) values ('usda', 'fm-1', 'FM oats') returning id as oats_f \gset
insert into public.food_versions (food_id, name, kcal, protein_g, carbs_g, fat_g) values (:'oats_f', 'FM oats', 380, 13, 60, 7) returning id as oats \gset
select pg_temp.meal(pg_temp.id(8), :'ws2', :'two', '2026-01-02 08:00+00', :'oats' || ',g,40');  -- with the old coach, earlier
delete from public.workspace_members where workspace_id = :'ws2' and user_id = :'two';
select tests.add_client(:'ws', :'two');
select pg_temp.meal(pg_temp.id(9), :'ws', :'two', '2026-12-20 08:00+00', :'oats' || ',g,80');
-- A coach who is a client of FM too. The meal in their own business is one they logged there as nobody's client.
select tests.create_user('fm-dual@t.local', 'Coach and client') as dual \gset
select tests.create_workspace('FM3', :'dual') as ws3 \gset
select tests.add_client(:'ws', :'dual');
select pg_temp.meal(pg_temp.id(10), :'ws', :'dual', '2026-12-20 08:00+00', :'oats' || ',g,40');
select pg_temp.meal(pg_temp.id(11), :'ws3', :'dual', '2026-12-01 08:00+00', :'oats' || ',g,20');
create temp table fm_before as select (select md5(string_agg(m::text, ',' order by id)) from public.meals m) m, (select md5(string_agg(i::text, ',' order by id)) from public.meal_items i) i;

select ok((select prosecdef and proconfig = array['search_path=""'] and provolatile = 's' from pg_proc where oid = 'public.first_meal_amounts(uuid[])'::regprocedure),
  'security definer with a pinned search_path, read-only');
select ok(has_function_privilege('authenticated', 'public.first_meal_amounts(uuid[])', 'execute')
  and not has_function_privilege('anon', 'public.first_meal_amounts(uuid[])', 'execute')
  and not has_function_privilege('service_role', 'public.first_meal_amounts(uuid[])', 'execute'), 'signed-in people only');

select tests.act_as(:'a');
create temp table fm as select r, r -> 'meal_ids' as ids, r -> 'items' as items, (r ->> 'first_at')::timestamptz as at, n
  from jsonb_array_elements(public.first_meal_amounts(array[pg_temp.id(2)])) with ordinality x(r, n);
select is((select count(*)::int from fm), 2, 'asked about the double: two amounts of these foods');
select is((select at from fm where n = 1), '2026-01-05 08:00+00'::timestamptz, 'the first one is from January, outside what the phone reads');
select is((select ids from fm where n = 1), '[]'::jsonb, '... and names no meal that was not asked about');
select is((select (select sum((i ->> 'quantity')::numeric) from jsonb_array_elements(items) i) from fm where n = 1), 201::numeric, '... at 1 pouch and 200 g');
select is((select ids from fm where n = 2), jsonb_build_array(pg_temp.id(2)), 'the double is the asked meal');
select is((select (select sum((i ->> 'quantity')::numeric) from jsonb_array_elements(items) i) from fm where n = 2), 402::numeric, '... at 2 pouches and 400 g, whatever the order or case');
select is(public.first_meal_amounts(array[pg_temp.id(1), pg_temp.id(3)]) -> 0 -> 'meal_ids', jsonb_build_array(pg_temp.id(1), pg_temp.id(3)),
  'the same amount twice is one entry, with a food logged in two parts added up');
select is(jsonb_array_length(public.first_meal_amounts(array[pg_temp.id(4)])), 1, '40 g is not a pouch');
select is(jsonb_array_length(public.first_meal_amounts(array[pg_temp.id(5)]) -> 0 -> 'items'), 3, 'a recipe in the meal counts as one of its foods');
select ok(public.first_meal_amounts(array[pg_temp.id(5)])::text like '%' || :'sauce' || '%', '... by the recipe''s id, though it is not shared with the client');
select is(public.first_meal_amounts(array[pg_temp.id(6)]), '[]'::jsonb, 'a meal with typed calories gives nothing');
select is(public.first_meal_amounts('{}'), '[]'::jsonb, 'nothing asked, nothing given');
select is(public.first_meal_amounts(array[pg_temp.id(7)]), '[]'::jsonb, 'A gets nothing for B''s meal');
select throws_ok($$select public.first_meal_amounts(array(select gen_random_uuid() from generate_series(1, 201)))$$, '22023', null, 'at most 200 meals in one call');

select tests.act_as(:'coach');
select is(public.first_meal_amounts(array[pg_temp.id(1), pg_temp.id(2), pg_temp.id(7)]), '[]'::jsonb, 'the coach gets nothing for a client''s meals');
select tests.act_as(:'ocoach');
select is(public.first_meal_amounts(array[pg_temp.id(1), pg_temp.id(7)]), '[]'::jsonb, 'nor does another coach');

reset role;
select ok(exists (select 1 from public.meals where id = pg_temp.id(8) and workspace_id = :'ws2' and client_id = :'two'), 'a client who moved: the meal with the old coach is still there');
select tests.act_as(:'two');
select is((public.first_meal_amounts(array[pg_temp.id(9)]) #>> '{0,items,0,quantity}')::numeric, 80::numeric, '... but the first log is the first with the coach they have now');
select is((select jsonb_agg(x -> 'meal_ids') from jsonb_array_elements(public.first_meal_amounts(array[pg_temp.id(8), pg_temp.id(9)])) x), jsonb_build_array(jsonb_build_array(pg_temp.id(9))), '... and asked about both, only that one is given');

select tests.act_as_session(:'dual', gen_random_uuid(), 'aal1');
select is(public.coach_locked_workspaces(), array[:'ws3'::uuid], 'a coach signed in with a password only: their own business is locked');
select is(public.first_meal_amounts(array[pg_temp.id(10), pg_temp.id(11), pg_temp.id(1)]) -> 0 -> 'meal_ids', jsonb_build_array(pg_temp.id(10)), '... they still get the meal they logged as a client');
select is(jsonb_array_length(public.first_meal_amounts(array[pg_temp.id(10), pg_temp.id(11), pg_temp.id(1)])), 1, '... and nothing from their own business or another client');
select tests.act_as_anon();
select throws_ok($$select public.first_meal_amounts('{}')$$, '42501', null, 'not signed in: refused');

reset role;
select results_eq($$select (select md5(string_agg(m::text, ',' order by id)) from public.meals m), (select md5(string_agg(i::text, ',' order by id)) from public.meal_items i)$$,
  'select m, i from fm_before', 'no meal and no food changed');
-- A past client: the workspace is no longer theirs to read.
delete from public.workspace_members where workspace_id = :'ws' and user_id = :'a';
select tests.act_as(:'a');
select is(public.first_meal_amounts(array[pg_temp.id(1), pg_temp.id(2)]), '[]'::jsonb, 'a past client gets nothing');

select * from finish();
rollback;
