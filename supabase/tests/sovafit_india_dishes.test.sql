begin;
select plan(57);

-- Regional food PR 4 (20261214600000_sovafit_india_dishes.sql): ~200 Sovafit-made Indian dishes (kind ref, regions {IN}, license sovafit).
-- Data only: no new table or policy. The access rules are tested in regional_food_db.test.sql; here we prove the data is
-- loaded as designed, that every signed-in user in any workspace can read it, nobody can write it, and that spelling variants find it.
select tests.create_user('in-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('in-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('in-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('in-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('IN A', :'coach_a') as ws_a \gset
select tests.create_workspace('IN B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_b', :'b1');

-- ---------------------------------------------------------------------------------------------------------------
-- The data
-- ---------------------------------------------------------------------------------------------------------------
select cmp_ok((select count(*) from public.foods where kind = 'ref' and source_id like 'sov-in:%'), '>=', 190::bigint, 'about 200 Indian dishes are loaded');
select is((select count(*) from public.foods where kind = 'ref' and source_id like 'sov-in:%' and (regions is distinct from array['IN'] or deleted_at is not null
  or workspace_id is not null or owner_id is not null)), 0::bigint, 'every dish is a global ref food for region IN');
select is((select count(*) from public.foods f where f.kind = 'ref' and f.source_id like 'sov-in:%' and f.current_version_id is null), 0::bigint,
  'every dish has a current version');
select is((select count(*) from public.foods f join public.food_versions v on v.id = f.current_version_id
  where f.kind = 'ref' and f.source_id like 'sov-in:%' and (v.license is distinct from 'sovafit' or v.food_id <> f.id or v.name <> f.name
    or v.brand is distinct from f.brand or v.created_by is not null)), 0::bigint, 'every dish version is licensed sovafit and matches its food');
select is((select count(*) from public.foods f where f.kind = 'ref' and f.source_id like 'sov-in:%'
  and (select count(*) from public.food_versions v where v.food_id = f.id) not between 1 and 2), 0::bigint,
  'every dish has its first version, and at most one audit-fix version after it');
select is((select count(*) from public.foods where kind = 'ref' and source_id like 'sov-in:%'), (select count(*) from public.foods where kind = 'ref' and source_id like 'sov-in:%' and current_version_id is not null),
  'every dish points at a current version');
select is((select count(*) from public.foods f join public.food_versions v on v.id = f.current_version_id
  where f.kind = 'ref' and f.source_id like 'sov-in:%' and (v.kcal < 5 or v.kcal > 700 or v.protein_g + v.carbs_g + v.fat_g > 100.5)), 0::bigint,
  'nutrients per 100 g are sane (5-700 kcal, macros within 100 g)');
select is((select count(*) from public.foods f join public.food_versions v on v.id = f.current_version_id
  where f.kind = 'ref' and f.source_id like 'sov-in:%' and (jsonb_typeof(v.servings) <> 'array' or jsonb_array_length(v.servings) not between 1 and 8)), 0::bigint,
  'every dish has 1 to 8 household servings');
select is((select count(*) from public.foods f join public.food_versions v on v.id = f.current_version_id, jsonb_array_elements(v.servings) s
  where f.kind = 'ref' and f.source_id like 'sov-in:%' and (jsonb_typeof(s -> 'grams') <> 'number' or (s ->> 'grams')::numeric not between 1 and 3000
    or coalesce(s ->> 'label', '') = '')), 0::bigint, 'every serving has a label and grams');
select cmp_ok((select count(*) from public.foods f join public.food_versions v on v.id = f.current_version_id, jsonb_array_elements(v.servings) s
  where f.kind = 'ref' and f.source_id like 'sov-in:%' and s ->> 'label' ilike '%katori%'), '>=', 100::bigint, 'katori servings are there');
select cmp_ok((select count(*) from public.foods where kind = 'ref' and source_id like 'sov-in:%' and brand = 'Restaurant estimate'), '>=', 20::bigint,
  'restaurant dishes are flagged "Restaurant estimate"');
select is((select count(*) from public.foods where kind = 'ref' and source_id like 'sov-in:%' and brand is not null and brand <> 'Restaurant estimate'), 0::bigint,
  'no other brand is used');
select is((select count(*) from public.foods f where f.kind = 'ref' and f.source_id like 'sov-in:%'
  and (select count(*) from public.food_aliases a where a.food_id = f.id) not between 2 and 12), 0::bigint, 'every dish has 2 to 12 aliases');
select cmp_ok((select count(distinct f.id) from public.foods f join public.food_aliases a on a.food_id = f.id
  where f.kind = 'ref' and f.source_id like 'sov-in:%' and a.lang = 'hi'), '>=', 190::bigint, 'dishes have a Devanagari alias');
select cmp_ok((select count(distinct f.id) from public.foods f join public.food_aliases a on a.food_id = f.id
  where f.kind = 'ref' and f.source_id like 'sov-in:%' and a.lang = 'hi-Latn'), '>=', 190::bigint, 'dishes have a Hinglish alias');
select is((select count(*) from public.food_aliases a join public.foods f on f.id = a.food_id
  where f.source_id like 'sov-in:%' and a.lang not in ('en', 'hi', 'hi-Latn')), 0::bigint, 'only en, hi and hi-Latn aliases');
select is((select count(*) from public.foods f where f.kind = 'ref' and f.source_id like 'sov-in:%'
  and exists (select 1 from public.food_aliases a where a.food_id = f.id and a.norm = private.food_norm(f.name))), 0::bigint,
  'no alias just repeats its dish name after normalising');

-- ---------------------------------------------------------------------------------------------------------------
-- Nutrition audit fixes (20261215100000_india_dishes_audit_fixes.sql): new versions, old ones kept so logged meals do not move
-- ---------------------------------------------------------------------------------------------------------------
select is((select count(*) from public.foods f where f.source_id = 'sov-in:palak-paneer' and (select count(*) from public.food_versions v where v.food_id = f.id) = 2), 1::bigint,
  'palak paneer has two versions: the original is kept (logged meals still point at it)');
select ok((select v.protein_g < 7.2 and v.kcal < 146 from public.foods f join public.food_versions v on v.id = f.current_version_id where f.source_id = 'sov-in:palak-paneer'),
  'palak paneer now uses the corrected paneer (protein under 7.2, kcal under 146 per 100 g)');
select ok((select min(v.protein_g) < 7 from public.foods f join public.food_versions v on v.food_id = f.id where f.source_id = 'sov-in:palak-paneer')
  and (select max(v.protein_g) > 9 from public.foods f join public.food_versions v on v.food_id = f.id where f.source_id = 'sov-in:palak-paneer'),
  'the original palak paneer version (about 10 g protein) is untouched next to the corrected one');
select is((select count(*) from public.foods f join public.food_versions v on v.id = f.current_version_id
  where f.source_id in ('sov-in:paneer-butter-masala', 'sov-in:kadai-paneer', 'sov-in:shahi-paneer', 'sov-in:matar-paneer', 'sov-in:paneer-bhurji', 'sov-in:paneer-tikka',
    'sov-in:paneer-do-pyaza', 'sov-in:chilli-paneer', 'sov-in:navratan-korma', 'sov-in:malai-kofta', 'sov-in:paneer-paratha', 'sov-in:palak-paneer')
  and exists (select 1 from public.food_versions o where o.food_id = f.id and o.id <> v.id and o.protein_g > v.protein_g)), 12::bigint,
  'all 12 paneer dishes now have less protein than their original version');
select is((select name from public.foods where source_id = 'sov-in:kadhi'), 'Kadhi (no pakora)', 'Punjabi kadhi without pakoras is renamed');
select ok(exists (select 1 from public.foods f join public.food_versions v on v.id = f.current_version_id where f.source_id = 'sov-in:kadhi-pakora' and f.name = 'Punjabi kadhi pakora' and v.kcal > 100),
  'Punjabi kadhi pakora exists and is richer than plain kadhi');
select is((select name from public.foods where source_id = 'sov-in:pav-bhaji'), 'Pav bhaji (bhaji only)', 'pav bhaji is labelled bhaji only');
select ok((select round(v.kcal * (s ->> 'grams')::numeric / 100) between 450 and 750 from public.foods f join public.food_versions v on v.id = f.current_version_id, jsonb_array_elements(v.servings) s
  where f.source_id = 'sov-in:pav-bhaji-plate' and s ->> 'label' like '1 plate%'), 'pav bhaji with 2 pav: one plate is about 600 kcal');
select ok((select jsonb_path_exists(v.servings, '$[*] ? (@.label == "1 large samosa" && @.grams == 110)') from public.foods f join public.food_versions v on v.id = f.current_version_id where f.source_id = 'sov-in:samosa'),
  'samosa has a large 110 g serving');
select ok((select jsonb_path_exists(v.servings, '$[*] ? (@.label == "1 plate (4 pieces)" && @.grams == 260)') and jsonb_path_exists(v.servings, '$[*] ? (@.label == "1 piece" && @.grams == 65)')
  from public.foods f join public.food_versions v on v.id = f.current_version_id where f.source_id = 'sov-in:tandoori-chicken'), 'tandoori chicken: 4 pieces = 4 x 65 g');
select ok((select b.kcal - n.kcal > 20 from (select v.kcal from public.foods f join public.food_versions v on v.id = f.current_version_id where f.source_id = 'sov-in:butter-naan') b,
  (select v.kcal from public.foods f join public.food_versions v on v.id = f.current_version_id where f.source_id = 'sov-in:naan') n), 'butter naan is clearly richer than plain naan');

-- ---------------------------------------------------------------------------------------------------------------
-- Regional variants (20261215200000_india_dishes_variants.sql): 33 new dishes, first versions only
-- ---------------------------------------------------------------------------------------------------------------
select cmp_ok((select count(*) from public.foods where kind = 'ref' and source_id like 'sov-in:%'), '>=', 240::bigint, 'the regional variants are loaded on top of the original dishes');
select is((select count(*) from public.foods f where f.kind = 'ref' and f.source_id in ('sov-in:malabar-parotta', 'sov-in:appam', 'sov-in:puttu', 'sov-in:idiyappam', 'sov-in:avial', 'sov-in:pesarattu',
  'sov-in:chettinad-chicken', 'sov-in:tamarind-kuzhambu', 'sov-in:luchi', 'sov-in:shukto', 'sov-in:dalma', 'sov-in:mishti-doi', 'sov-in:sandesh', 'sov-in:litti-chokha', 'sov-in:thukpa',
  'sov-in:dabeli', 'sov-in:fafda', 'sov-in:handvo', 'sov-in:undhiyu', 'sov-in:zunka', 'sov-in:usal', 'sov-in:chicken-vindaloo', 'sov-in:xacuti', 'sov-in:dal-baati-churma',
  'sov-in:gatte-ki-sabzi', 'sov-in:chole-bhature', 'sov-in:rajma-chawal', 'sov-in:dal-chawal', 'sov-in:chicken-kathi-roll', 'sov-in:egg-kathi-roll',
  'sov-in:hyderabadi-dum-biryani', 'sov-in:kolkata-biryani', 'sov-in:lucknowi-biryani')), 33::bigint, 'all 33 variants exist');
select is((select count(*) from public.foods f join public.food_versions v on v.id = f.current_version_id
  where f.source_id in ('sov-in:malabar-parotta', 'sov-in:appam', 'sov-in:puttu', 'sov-in:dal-baati-churma', 'sov-in:hyderabadi-dum-biryani', 'sov-in:sandesh')
  and (v.license is distinct from 'sovafit' or f.regions is distinct from array['IN'] or (select count(*) from public.food_versions x where x.food_id = f.id) <> 1)), 0::bigint,
  'variants are sovafit-licensed, region IN, with exactly one version');
select is((select count(*) from public.foods f where f.source_id in ('sov-in:malabar-parotta', 'sov-in:litti-chokha', 'sov-in:hyderabadi-dum-biryani', 'sov-in:chicken-kathi-roll') and f.brand = 'Restaurant estimate'), 4::bigint,
  'restaurant-style variants are flagged "Restaurant estimate"');
select ok((select round(v.kcal * (s ->> 'grams')::numeric / 100) between 450 and 900 from public.foods f join public.food_versions v on v.id = f.current_version_id, jsonb_array_elements(v.servings) s
  where f.source_id = 'sov-in:hyderabadi-dum-biryani' and s ->> 'label' = '1 plate'), 'a plate of Hyderabadi biryani is a plausible 450 to 900 kcal');
select ok((select round(v.kcal * (s ->> 'grams')::numeric / 100) between 100 and 250 from public.foods f join public.food_versions v on v.id = f.current_version_id, jsonb_array_elements(v.servings) s
  where f.source_id = 'sov-in:appam' and s ->> 'label' = '1 appam'), 'one appam is a plausible 100 to 250 kcal');
select ok(exists (select 1 from public.food_aliases a join public.foods f on f.id = a.food_id where f.source_id = 'sov-in:litti-chokha' and a.lang = 'hi' and a.alias = 'लिट्टी चोखा'), 'litti chokha has its Devanagari alias');
select is((select count(*) from public.foods where kind = 'ref' and source_id like 'sov-in:%' and name in ('Hyderabadi dum biryani', 'Kolkata biryani', 'Lucknowi mutton biryani')), 3::bigint,
  'the three biryani styles exist as their own dishes next to the generic ones');

-- ---------------------------------------------------------------------------------------------------------------
-- Reading and writing: any signed-in user (any workspace, coach or client) reads; nobody writes
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'b1');
select cmp_ok((select count(*) from public.foods where source_id like 'sov-in:%'), '>=', 190::bigint, 'a client of another workspace reads the dishes');
select cmp_ok((select count(*) from public.food_aliases a join public.foods f on f.id = a.food_id where f.source_id like 'sov-in:%'), '>=', 400::bigint,
  'and their aliases');
select throws_ok($$update public.foods set name = 'Hacked' where source_id = 'sov-in:dal-tadka'$$, '42501', null, 'a client cannot change a dish');
select throws_ok($$delete from public.food_aliases where food_id in (select id from public.foods where source_id = 'sov-in:dal-tadka')$$, '42501', null,
  'a client cannot delete its aliases');
select tests.act_as(:'coach_a');
select cmp_ok((select count(*) from public.foods where source_id like 'sov-in:%'), '>=', 190::bigint, 'a coach reads the dishes');
select throws_ok($$insert into public.food_versions (food_id, name, kcal, protein_g, carbs_g, fat_g, license)
  select id, 'Dal tadka v2', 1, 1, 1, 1, 'sovafit' from public.foods where source_id = 'sov-in:dal-tadka'$$, '42501', null, 'a coach cannot add a version to a dish');
select tests.act_as_anon();
select throws_ok($$select count(*) from public.foods where source_id like 'sov-in:%' and kind = 'ref'$$, '42501', null, 'anon cannot read the dishes');
reset role;

-- ---------------------------------------------------------------------------------------------------------------
-- Search: spelling variants find the dishes (search_ref_foods(q, regions, limit))
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'a1');
select ok(exists (select 1 from public.search_ref_foods('aloo gobi', null, 10) where source_id = 'sov-in:aloo-gobi'), 'aloo gobi finds Aloo gobi');
select ok(exists (select 1 from public.search_ref_foods('alu gobhi', null, 10) where source_id = 'sov-in:aloo-gobi'), 'alu gobhi finds it');
select ok(exists (select 1 from public.search_ref_foods('daal tadka', null, 10) where source_id = 'sov-in:dal-tadka'), 'daal tadka finds Dal tadka');
select ok(exists (select 1 from public.search_ref_foods('dhal tadka', null, 10) where source_id = 'sov-in:dal-tadka'), 'dhal tadka finds it');
select ok(exists (select 1 from public.search_ref_foods('दाल तड़का', null, 10) where source_id = 'sov-in:dal-tadka'), 'the Devanagari name finds it');
select ok(exists (select 1 from public.search_ref_foods('chapati', null, 10) where source_id = 'sov-in:roti'), 'chapati finds Roti');
select ok(exists (select 1 from public.search_ref_foods('panir makhani', null, 10) where source_id = 'sov-in:paneer-butter-masala'), 'panir makhani finds Paneer butter masala');
select ok(exists (select 1 from public.search_ref_foods('biriyani', null, 10) where source_id = 'sov-in:chicken-biryani'), 'biriyani finds the biryanis');
select ok(exists (select 1 from public.search_ref_foods('kadhi pakora', null, 10) where source_id = 'sov-in:kadhi-pakora')
  and exists (select 1 from public.search_ref_foods('pav bhaji plate', null, 10) where source_id = 'sov-in:pav-bhaji-plate'), 'the new dishes are found by search');
select ok(exists (select 1 from public.search_ref_foods('idly', null, 10) where source_id = 'sov-in:idli'), 'idly finds Idli');
select ok(exists (select 1 from public.search_ref_foods('chhole', null, 10) where source_id = 'sov-in:chole'), 'chhole finds Chole');
select ok(exists (select 1 from public.search_ref_foods('porotta', null, 10) where source_id = 'sov-in:malabar-parotta')
  and exists (select 1 from public.search_ref_foods('frankie', null, 10) where source_id = 'sov-in:chicken-kathi-roll'), 'porotta finds Malabar parotta, frankie finds the kathi roll');
select ok(exists (select 1 from public.search_ref_foods('calcutta biryani', null, 10) where source_id = 'sov-in:kolkata-biryani')
  and exists (select 1 from public.search_ref_foods('दाल बाटी चूरमा', null, 10) where source_id = 'sov-in:dal-baati-churma'), 'calcutta biryani and the Devanagari dal baati churma are found');
select is((select score from public.search_ref_foods('daal tadka', array['IN'], 10) where source_id = 'sov-in:dal-tadka')
  - (select score from public.search_ref_foods('daal tadka', null, 10) where source_id = 'sov-in:dal-tadka'), 0.7::numeric,
  'a client who chose India gets the +0.5 region boost');
reset role;

select * from finish();
rollback;
