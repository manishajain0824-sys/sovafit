begin;
select plan(9);

-- 20270102060000_food_search_brand_words.sql: a brand word is never read as a food word, and a row that matches only a
-- corrected word is not listed for a search of two or more words.
select tests.create_user('bw-a@t.local', 'Client BW') as a1 \gset

delete from public.foods where kind = 'ref';
create temp table bw_fx (sid text, name text) on commit drop;
insert into bw_fx values
  ('usda:910001', 'Egg, whole, raw'), ('usda:910002', 'Egg curry'), ('usda:910003', 'Waffles, plain'),
  ('usda:910004', 'Queso dip'), ('usda:910005', 'Cheetos, puffs'), ('usda:910006', 'Banana, raw'),
  ('usda:910007', 'Banana bread'), ('usda:910008', 'Paneer tikka');
insert into public.foods (kind, source_id, name) select 'ref', sid, name from bw_fx;
insert into public.food_versions (food_id, name, kcal, protein_g, carbs_g, fat_g, fiber_g, servings, license)
  select f.id, f.name, 100, 3, 20, 2, 1, '[{"label":"100 g","grams":100}]'::jsonb, 'usda_cc0'
  from public.foods f where f.kind = 'ref';
update public.foods f set current_version_id = v.id from public.food_versions v where v.food_id = f.id and f.kind = 'ref';

create function pg_temp.names(p_q text) returns text language sql as $$
  select coalesce(string_agg(t.name, ' / ' order by t.ord), '')
  from public.search_ref_foods(p_q, null, 20) with ordinality as t(food_id, version_id, name, brand, source_id, regions,
    matched, score, kcal, protein_g, carbs_g, fat_g, fiber_g, servings, ord);
$$;
select tests.act_as(:'a1');

select is(pg_temp.names('eggos'), '', 'eggos is a brand: never read as egg');
select is(pg_temp.names('eggo'), '', 'eggo too');
select is(pg_temp.names('eggos waffles protein'), 'Waffles, plain', 'the waffle, never the egg foods');
select is(pg_temp.names('quest'), '', 'quest is not queso');
select is(pg_temp.names('cheerios'), '', 'cheerios are not cheetos');
select ok(pg_temp.names('bananna') like '%Banana, raw%', 'one misspelled word is still found');
select is(pg_temp.names('bananna bread'), 'Banana bread', 'a row matching only the corrected word is left out');
select ok(pg_temp.names('panner tikka') like 'Paneer tikka%', 'two words with a typo still find the dish');
select is(pg_temp.names('egg waffles'), pg_temp.names('waffles egg'), 'two real words keep their partial matches');

select * from finish();
rollback;
