begin;
select plan(41);

-- 20261230100000_recipe_food_search.sql + 20261230100100_everyday_foods.sql: the coach recipe form's Add ingredient
-- search. Three groups (used before in this workspace's coach recipes + its pantry; everyday foods; more, paged with a
-- total), short names, a natural default unit. Runs on the real ref foods (the USDA data migrations).
select tests.create_user('rfs-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('rfs-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('rfs-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_workspace('RFS A', :'coach_a') as ws_a \gset
select tests.create_workspace('RFS B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');

-- ---------------------------------------------------------------------------------------------------------------
-- Structure
-- ---------------------------------------------------------------------------------------------------------------
select ok((select c.relrowsecurity from pg_class c where c.oid = 'public.ref_food_labels'::regclass),
  'RLS is on for ref_food_labels');
select ok(not has_table_privilege('anon', 'public.ref_food_labels', 'select,insert,update,delete')
  and not has_table_privilege('authenticated', 'public.ref_food_labels', 'select,insert,update,delete'),
  'nobody reads or writes ref_food_labels directly (only through the search)');
select ok((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p
  where p.oid = 'public.search_recipe_foods(uuid, text, integer, integer)'::regprocedure),
  'search_recipe_foods is security definer with an empty search_path');
select ok(has_function_privilege('authenticated', 'public.search_recipe_foods(uuid, text, integer, integer)', 'execute')
  and not has_function_privilege('anon', 'public.search_recipe_foods(uuid, text, integer, integer)', 'execute')
  and not has_function_privilege('service_role', 'public.search_recipe_foods(uuid, text, integer, integer)', 'execute')
  and not has_function_privilege('authenticated', 'private.food_natural_serving(jsonb, text)', 'execute')
  and not has_function_privilege('authenticated', 'private.ref_food_fix_typos(text[])', 'execute'),
  'only signed-in users call the search; nobody calls the private helpers');
select ok(has_function_privilege('authenticated', 'public.search_ref_foods(text, text[], integer)', 'execute'),
  'search_ref_foods is still there for the phone and today''s web page');

-- ---------------------------------------------------------------------------------------------------------------
-- Data: the everyday set
-- ---------------------------------------------------------------------------------------------------------------
select ok((select count(*) from public.ref_food_labels where everyday is not null) >= 80, 'at least 80 everyday foods');
select is((select count(*)::int from public.ref_food_labels l join public.foods f on f.id = l.food_id
  where f.kind <> 'ref' or f.deleted_at is not null), 0, 'every label is on a live ref food');

-- ---------------------------------------------------------------------------------------------------------------
-- Fixtures: coach A pantry food and recipes, coach B's, client A1's own food and recipe.
-- ---------------------------------------------------------------------------------------------------------------
create temp table rfs_food (key text primary key, id uuid) on commit drop;
grant select on rfs_food to authenticated;
with ins as (
  insert into public.foods (kind, workspace_id, owner_id, owner_role, name, brand) values
    ('custom', :'ws_a', :'coach_a', 'coach', 'Zephyr granola', 'Home'),
    ('custom', :'ws_b', :'coach_b', 'coach', 'Zephyr granola B secret', null),
    ('custom', :'ws_a', :'a1', 'client', 'Zephyr granola client', null),
    ('custom', :'ws_a', :'coach_a', 'coach', 'Zephyr granola old', null)
  returning id, name
)
insert into rfs_food select case name when 'Zephyr granola' then 'a' when 'Zephyr granola B secret' then 'b'
  when 'Zephyr granola client' then 'c' else 'gone' end, id from ins;
insert into public.food_versions (food_id, name, kcal, protein_g, carbs_g, fat_g, servings)
  select id, 'Zephyr', 450, 10, 60, 18, '[{"label":"1 cup","grams":120}]'::jsonb from rfs_food;
update public.foods f set current_version_id = v.id from public.food_versions v, rfs_food r
  where v.food_id = f.id and f.id = r.id;
update public.foods set deleted_at = now() where id = (select id from rfs_food where key = 'gone');

create temp table rfs_recipe (key text primary key, id uuid, ws uuid, owner uuid, role text, deleted boolean) on commit drop;
insert into rfs_recipe values
  ('a', gen_random_uuid(), :'ws_a', :'coach_a', 'coach', false),
  ('a_gone', gen_random_uuid(), :'ws_a', :'coach_a', 'coach', true),
  ('b', gen_random_uuid(), :'ws_b', :'coach_b', 'coach', false),
  ('a1', gen_random_uuid(), :'ws_a', :'a1', 'client', false);
insert into public.recipes (id, workspace_id, owner_id, owner_role, name, yield_servings, deleted_at)
  select id, ws, owner, role, 'RFS ' || key, 1, case when deleted then now() end from rfs_recipe;
-- A: rolled oats + own granola, and (planted) coach B's and client A1's own foods; A deleted: lentils;
-- B: brown rice + B's granola; A1 (client): quinoa.
insert into public.recipe_ingredients (recipe_id, position, food_version_id, name, serving_label, quantity, grams)
select r.id, x.pos, f.current_version_id, f.name, 'g', 50, 50
from (values
  ('a', 0, 'usda:2346396', null), ('a', 1, null, 'a'), ('a', 2, null, 'b'), ('a', 3, null, 'c'),
  ('a_gone', 0, 'usda:172420', null), ('b', 0, 'usda:169704', null), ('b', 1, null, 'b'), ('a1', 0, 'usda:168917', null)
) x(rkey, pos, sid, fkey)
join rfs_recipe r on r.key = x.rkey
join public.foods f on (x.sid is not null and f.kind = 'ref' and f.source_id = x.sid)
  or (x.sid is null and f.id = (select id from rfs_food where key = x.fkey));

create function pg_temp.grp(p_ws uuid, p_q text, p_grp text) returns text language sql as $$
  select coalesce(string_agg(r.short_name, ' / ' order by r.pos), '')
  from public.search_recipe_foods(p_ws, p_q) r where r.grp = p_grp
$$;
create function pg_temp.first(p_ws uuid, p_q text, p_grp text) returns jsonb language sql as $$
  select to_jsonb(r) from public.search_recipe_foods(p_ws, p_q) r where r.grp = p_grp order by r.pos limit 1
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Who may search
-- ---------------------------------------------------------------------------------------------------------------
set local role anon;
select throws_ok(format('select * from public.search_recipe_foods(%L, %L)', :'ws_a', 'rice'), '42501', null,
  'not signed in: refused');
reset role;
select tests.act_as(:'a1');
select throws_ok(format('select * from public.search_recipe_foods(%L, %L)', :'ws_a', 'granola'), '42501', null,
  'a client of the workspace: refused');
select tests.act_as(:'coach_a');
select throws_ok(format('select * from public.search_recipe_foods(%L, %L)', :'ws_b', 'granola'), '42501', null,
  'a coach asking for another workspace: refused');
select throws_ok(format('select * from public.search_recipe_foods(%L, %L, 0, 31)', :'ws_a', 'rice'), '22023', null,
  'more than 30 per page: refused');
select throws_ok(format('select * from public.search_recipe_foods(%L, %L, -1, 10)', :'ws_a', 'rice'), '22023', null,
  'a negative offset: refused');
select throws_ok(format('select * from public.search_recipe_foods(%L, %L)', :'ws_a', repeat('a', 101)), '22023', null,
  'a search over 100 characters: refused');
select is((select count(*)::int from public.search_recipe_foods(:'ws_a', '  ')), 0, 'an empty search finds nothing');

-- ---------------------------------------------------------------------------------------------------------------
-- YOU USED BEFORE: only this workspace's own coach recipes and pantry
-- ---------------------------------------------------------------------------------------------------------------
select is(pg_temp.grp(:'ws_a', 'zephyr granola', 'used'), 'Zephyr granola',
  'coach A: own pantry food used before; not coach B''s, not the client''s, not a deleted one');
select is((select count(*)::int from public.search_recipe_foods(:'ws_a', 'zephyr granola secret client') r
  where r.food_id in (select id from rfs_food where key in ('b', 'c'))), 0,
  'a coach A recipe pointing at coach B''s and client A1''s own foods: neither shows, in any group');
select is((select r.detail from public.search_recipe_foods(:'ws_a', 'zephyr granola') r where r.grp = 'used'), 'Home',
  'an own food''s detail line is its brand');
select is((select count(*)::int from public.search_recipe_foods(:'ws_a', 'zephyr') r where r.grp <> 'used'), 0,
  'other workspaces'' and clients'' own foods are in no group at all');
select ok(pg_temp.grp(:'ws_a', 'oats', 'used') like 'Rolled oats%', 'coach A: oats from an own recipe are used before');
select is(pg_temp.grp(:'ws_a', 'brown rice', 'used'), '', 'coach B''s recipe ingredients never show as coach A''s');
select is(pg_temp.grp(:'ws_a', 'quinoa', 'used'), '', 'a client''s own recipe is not the coach''s');
select is(pg_temp.grp(:'ws_a', 'lentils', 'used'), '', 'a deleted recipe does not count');
select tests.act_as(:'coach_b');
select is(pg_temp.grp(:'ws_b', 'zephyr granola', 'used'), 'Zephyr granola B secret', 'coach B sees only B''s own food');
select ok(pg_temp.grp(:'ws_b', 'brown rice', 'used') like 'Brown rice, cooked%', 'coach B: own recipe''s brown rice');
select is(pg_temp.grp(:'ws_b', 'oats', 'used'), '', 'coach A''s recipe ingredients never show as coach B''s');

-- ---------------------------------------------------------------------------------------------------------------
-- EVERYDAY FOODS: the searches that failed (feedback/2026-12-30-recipe-form-ingredients/PROBLEM.md)
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'coach_a');
select is(pg_temp.first(:'ws_a', 'rice', 'everyday') ->> 'short_name', 'White rice, cooked', 'rice: cooked white rice first');
select ok(pg_temp.grp(:'ws_a', 'greek yogurt', 'everyday') like 'Greek yogurt, plain%', 'greek yogurt: plain first');
select ok(pg_temp.grp(:'ws_a', 'chicken breast', 'everyday') like '%Chicken breast, cooked%',
  'chicken breast: the cooked form is an everyday food');
select is(pg_temp.first(:'ws_a', 'chicken breast', 'everyday') ->> 'detail', 'boneless, skinless',
  'a short name comes with its grey detail line');
select is(pg_temp.first(:'ws_a', 'onion', 'everyday') ->> 'short_name', 'Onion', 'onion: the plain onion first, no bread or dip');
select is(pg_temp.first(:'ws_a', 'salmon', 'everyday') ->> 'short_name', 'Salmon, raw', 'salmon: plain salmon, no cake or nuggets');
select is(pg_temp.first(:'ws_a', 'zucchini', 'everyday') ->> 'short_name', 'Zucchini', 'zucchini: short name, not the USDA one');
select ok(pg_temp.grp(:'ws_a', 'chicken breast', 'everyday') not like '%thigh%',
  'an everyday food matching only some words is not in the group');

-- ---------------------------------------------------------------------------------------------------------------
-- Default unit: the natural one when the food has it, else grams (null)
-- ---------------------------------------------------------------------------------------------------------------
select ok(pg_temp.first(:'ws_a', 'onion', 'everyday') ->> 'default_serving' like '1 medium%', 'onion: 1 medium');
select is(pg_temp.first(:'ws_a', 'egg', 'everyday') ->> 'default_serving', '1 large', 'egg: 1 large');
select is(pg_temp.first(:'ws_a', 'rice', 'everyday') ->> 'default_serving', null, 'cooked rice: grams');

-- ---------------------------------------------------------------------------------------------------------------
-- MORE FOODS: paged, with the total; no food twice
-- ---------------------------------------------------------------------------------------------------------------
select ok((select bool_and(r.more_total > 10) from public.search_recipe_foods(:'ws_a', 'chicken', 0, 10) r where r.grp = 'more')
  and (select count(*) from public.search_recipe_foods(:'ws_a', 'chicken', 0, 10) r where r.grp = 'more') = 10,
  'chicken: 10 more foods on page 1, and the total says there are more');
select is((select count(*)::int from (
    select food_id from public.search_recipe_foods(:'ws_a', 'chicken', 0, 10)
    union select food_id from public.search_recipe_foods(:'ws_a', 'chicken', 10, 10)) x), 20 + (
    select count(*)::int from public.search_recipe_foods(:'ws_a', 'chicken', 0, 10) where grp <> 'more'),
  'page 2 brings 10 new foods');
select is((select count(*)::int from public.search_recipe_foods(:'ws_a', 'chicken', 10, 10) r where r.grp <> 'more'), 0,
  'a later page has only more foods');
select is((select count(*)::int from (select food_id from public.search_recipe_foods(:'ws_a', 'oats')
  group by food_id having count(*) > 1) x), 0, 'a food is in one group only');
select is((select string_agg(distinct grp, ',' order by grp) from (select grp from public.search_recipe_foods(:'ws_a', 'oats')
  order by case grp when 'used' then 0 when 'everyday' then 1 else 2 end, pos) x), 'everyday,more,used',
  'oats: all three groups');

select * from finish();
rollback;
