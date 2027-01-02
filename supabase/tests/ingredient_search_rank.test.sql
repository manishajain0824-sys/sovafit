begin;
select plan(21);

-- 20261229210000_ingredient_search_rank.sql: plain foods first in search_ref_foods, misspelled words still find them.
select tests.create_user('ir-a@t.local', 'Client IR') as a1 \gset

delete from public.foods where kind = 'ref';
create temp table ir_fx (sid text, name text, regions text[]) on commit drop;
insert into ir_fx (sid, name) values
  ('usda:900001', 'Squash, summer, green, zucchini, includes skin, raw'),
  ('usda:900002', 'Squash, zucchini, baby, raw'),
  ('usda:900003', 'Zucchini bread'),
  ('usda:900004', 'Zucchini cake'),
  ('usda:900005', 'Zucchini muffin'),
  ('usda:900006', 'Zucchini, pickled'),
  ('usda:900010', 'Onion bread'), ('usda:900011', 'Onion dip'), ('usda:900012', 'Onion rings'),
  ('usda:900013', 'Onions, raw'), ('usda:900014', 'Onions, red, raw'),
  ('usda:900020', 'Garlic bread'), ('usda:900021', 'Garlic bread with cheese'), ('usda:900022', 'Garlic, raw'),
  ('usda:900030', 'Spinach dip'), ('usda:900031', 'Spinach, raw'), ('usda:900032', 'Mustard spinach, raw'),
  ('usda:900040', 'Egg burrito'), ('usda:900041', 'Bagels, egg'), ('usda:900042', 'Eggplant, raw'),
  ('usda:900043', 'Egg, white, raw'), ('usda:900044', 'Egg, whole, raw'),
  ('usda:900050', 'Carrot cake'), ('usda:900051', 'Carrots, raw'), ('usda:900052', 'Carrots, raw, salad'),
  ('usda:900060', 'Mushroom soup'), ('usda:900061', 'Mushrooms, raw'), ('usda:900062', 'Mushrooms, enoki, raw'),
  ('usda:900063', 'Mushrooms, oyster, raw'), ('usda:900064', 'Mushrooms, white, raw'), ('usda:900065', 'Mushrooms, morel, raw'),
  ('usda:900070', 'Chicken breast tenders, breaded'), ('usda:900071', 'Chicken breast, baked, from raw'),
  ('usda:900072', 'Chicken, breast, boneless, skinless, raw'),
  ('usda:900080', 'Bell pepper rings, fried'), ('usda:900081', 'Peppers, bell, red, raw'),
  ('usda:900093', 'Milk dessert'), ('usda:900094', 'Nuts, coconut milk, raw'),
  ('usda:900090', 'Olive oil'), ('usda:900091', 'Mayonnaise with olive oil'), ('usda:900092', 'Oil, olive, salad or cooking');
insert into ir_fx values ('sov-in:ir-egg-curry', 'Egg curry', '{IN}');

insert into public.foods (kind, source_id, name, regions) select 'ref', sid, name, regions from ir_fx;
insert into public.food_versions (food_id, name, kcal, protein_g, carbs_g, fat_g, fiber_g, servings, license)
  select f.id, f.name, 100, 3, 20, 2, 1, '[{"label":"100 g","grams":100}]'::jsonb,
    case when f.source_id like 'sov-%' then 'sovafit' else 'usda_cc0' end
  from public.foods f where f.kind = 'ref';
update public.foods f set current_version_id = v.id from public.food_versions v where v.food_id = f.id and f.kind = 'ref';

create function pg_temp.top(p_q text, p_n integer default 1, p_regions text[] default null) returns text language sql as $$
  select string_agg(t.name, ' / ' order by t.ord)
  from public.search_ref_foods(p_q, p_regions, 8) with ordinality as t(food_id, version_id, name, brand, source_id, regions,
    matched, score, kcal, protein_g, carbs_g, fat_g, fiber_g, servings, ord)
  where t.ord <= p_n;
$$;
select tests.act_as(:'a1');

select is(pg_temp.top('zucchini', 2), 'Squash, summer, green, zucchini, includes skin, raw / Squash, zucchini, baby, raw', 'zucchini: the raw vegetable first');
select is(pg_temp.top('zucchinni', 2), pg_temp.top('zucchini', 2), 'zucchinni (one letter too many) finds the same');
select is(pg_temp.top('zuchini', 2), pg_temp.top('zucchini', 2), 'zuchini (one letter missing) too');
select is(pg_temp.top('onion', 2), 'Onions, raw / Onions, red, raw', 'onion');
select is(pg_temp.top('garlic'), 'Garlic, raw', 'garlic');
select is(pg_temp.top('spinach'), 'Spinach, raw', 'spinach');
select is(pg_temp.top('spinnach'), 'Spinach, raw', 'spinnach');
select is(pg_temp.top('egg', 2), 'Egg, whole, raw / Egg, white, raw', 'egg: whole egg first, eggplant does not count');
select is(pg_temp.top('milk'), 'Milk dessert', 'a raw food that only mentions the word (coconut milk) does not jump ahead');
select is(pg_temp.top('carrot'), 'Carrots, raw', 'carrot');
select is(pg_temp.top('mushroom'), 'Mushrooms, raw', 'mushroom');
select is(pg_temp.top('mushrom'), 'Mushrooms, raw', 'mushrom');
select is(pg_temp.top('mushroom', 4) like '% / Mushroom soup', true, 'only 3 plain foods jump ahead, then the dishes');
select is(pg_temp.top('chicken breast'), 'Chicken, breast, boneless, skinless, raw', 'chicken breast');
select is(pg_temp.top('chiken brest'), 'Chicken, breast, boneless, skinless, raw', 'two misspelled words');
select is(pg_temp.top('bell pepper'), 'Peppers, bell, red, raw', 'bell pepper');
select is(pg_temp.top('olive oil'), 'Olive oil', 'olive oil: the exact name stays first');
select is(pg_temp.top('zucchini bread'), 'Zucchini bread', 'a dish search still gives the dish');
select is(pg_temp.top('egg', 1, '{IN}'), 'Egg curry', 'with a region (phone logging) the regional dish stays first');
select is(pg_temp.top('qwzxkj'), null, 'nonsense finds nothing');
reset role;
select ok((select prosecdef and proconfig @> array['search_path=""'] and array_to_string(proconfig, ',') not like '%pg_trgm%' from pg_proc
  where oid = 'public.search_ref_foods(text, text[], integer)'::regprocedure), 'still a definer with an empty search_path, and no extension setting hosted Supabase refuses');

select * from finish();
rollback;
