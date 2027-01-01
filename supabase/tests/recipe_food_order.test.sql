begin;
select plan(6);

-- 20261230100300_recipe_food_more_order.sql: inside "More foods", among equal matches, names that start with the typed
-- word come first, then plain raw/cooked foods before dishes, then A to Z.
select tests.create_user('rfo-coach@t.local', 'Coach A') as coach \gset
select tests.create_workspace('RFO A', :'coach') as ws \gset

create temp table rfo (name text primary key, id uuid) on commit drop;
with ins as (
  insert into public.foods (kind, source_id, name, brand)
  select 'ref', 'sov-in:qz-' || n, name, brand
  from (values (1, 'Qzorbian stew', null), (2, 'Qzorbian, raw', null), (3, 'Flat qzorbian loaf', null),
    (4, 'Zed, qzorbian, raw', null), (5, 'Apple qzorbian pie', 'Acme')) x(n, name, brand)
  returning name, id
)
insert into rfo select name, id from ins;
insert into public.food_versions (food_id, name, kcal, protein_g, carbs_g, fat_g) select id, name, 100, 1, 1, 1 from rfo;
update public.foods f set current_version_id = v.id from public.food_versions v, rfo r where v.food_id = f.id and f.id = r.id;
-- A hidden alias that starts with the word doesn't lift the loaf over a plain food that only has the word.
insert into public.food_aliases (food_id, alias, lang) select id, 'qzorbian bread', 'en' from rfo where name = 'Flat qzorbian loaf';

-- The 0.29 similarity threshold is set inside the body (hosted Supabase refuses a pg_trgm SET clause).
select ok((select p.prosecdef and p.proconfig @> array['search_path=""', 'enable_seqscan=off', 'plan_cache_mode=force_custom_plan']
    and not exists (select 1 from unnest(p.proconfig) c where c like 'pg_trgm.%')
  from pg_proc p where p.oid = 'public.search_recipe_foods(uuid, text, integer, integer)'::regprocedure),
  'still security definer with its pinned settings');
select ok(has_function_privilege('authenticated', 'public.search_recipe_foods(uuid, text, integer, integer)', 'execute')
  and not has_function_privilege('anon', 'public.search_recipe_foods(uuid, text, integer, integer)', 'execute')
  and not has_function_privilege('service_role', 'public.search_recipe_foods(uuid, text, integer, integer)', 'execute'),
  'still only for signed-in users');

select tests.act_as(:'coach');
select is((select string_agg(name, ' / ' order by pos) from public.search_recipe_foods(:'ws', 'qzorb') where grp = 'more'),
  'Qzorbian, raw / Qzorbian stew / Zed, qzorbian, raw / Apple qzorbian pie / Flat qzorbian loaf',
  'starts with the word, then plain before dishes, then A to Z');
select is((select string_agg(name, ' / ' order by pos) from public.search_recipe_foods(:'ws', 'qzorb', 2, 2) where grp = 'more'),
  'Zed, qzorbian, raw / Apple qzorbian pie', 'the next page follows the same order');
select is((select detail from public.search_recipe_foods(:'ws', 'qzorb') where name = 'Apple qzorbian pie'), 'Acme',
  'no rest of the name: the brand is the detail line, as on a reopened recipe');
select ok((select min(pos) filter (where name ~* '^squash.*zucchini.*raw') < min(pos) filter (where name ~* '^(bread|cake|muffin)')
  from public.search_recipe_foods(:'ws', 'zucch', 0, 30) where grp = 'more'), '"zucch": plain squash before bread, cake and muffin');
reset role;

select * from finish();
rollback;
