begin;
select plan(97);

-- Regional food PR 2 (20261213300000_regional_food_db.sql): kind ref, regions, food_aliases, search_ref_foods, food_region_prefs.
-- Workspace A: coach A, clients A1 and A2. Workspace B: coach B, client B1.
select tests.create_user('rf-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('rf-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('rf-a2@t.local', 'Client A2') as a2 \gset
select tests.create_user('rf-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('rf-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('RF A', :'coach_a') as ws_a \gset
select tests.create_workspace('RF B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_b', :'b1');

-- ---------------------------------------------------------------------------------------------------------------
-- Structure and privileges
-- ---------------------------------------------------------------------------------------------------------------
select ok((select bool_and(c.relrowsecurity) from pg_class c
  where c.oid in ('public.food_aliases'::regclass, 'public.food_region_prefs'::regclass)), 'RLS is on for food_aliases and food_region_prefs');
select ok(not has_table_privilege('anon', 'public.food_aliases', 'select')
  and not has_table_privilege('anon', 'public.food_region_prefs', 'select,insert,update,delete'), 'anon reads neither table');
select ok(not has_table_privilege('authenticated', 'public.food_aliases', 'insert,update,delete')
  and not has_table_privilege('service_role', 'public.food_aliases', 'insert,update,delete')
  and not has_table_privilege('authenticated', 'public.foods', 'insert,update,delete'), 'nobody writes aliases or foods directly');
select ok(not has_table_privilege('service_role', 'public.food_region_prefs', 'select'), 'the service role has no grant on food_region_prefs');
select ok(not has_function_privilege('anon', 'public.search_ref_foods(text, text[], integer)', 'execute')
  and has_function_privilege('authenticated', 'public.search_ref_foods(text, text[], integer)', 'execute'),
  'search_ref_foods: signed-in users only');
select ok((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p
  where p.oid = 'public.search_ref_foods(text, text[], integer)'::regprocedure), 'search_ref_foods is a checked definer with an empty search_path');
select ok(exists (select 1 from pg_indexes where indexname = 'food_aliases_norm_trgm_idx')
  and exists (select 1 from pg_indexes where indexname = 'foods_ref_name_norm_trgm_idx'), 'trigram indexes on alias and ref name norms');

-- ---------------------------------------------------------------------------------------------------------------
-- foods: kind ref (made here as the migration owner, as a data migration would)
-- ---------------------------------------------------------------------------------------------------------------
-- The USDA data migrations have loaded ref foods; these tests count and search their own, so start from none (rolled back).
delete from public.foods where kind = 'ref';
select lives_ok($$insert into public.foods (kind, source_id, name, regions) values ('ref', 'sov-in:dal-tadka', 'Dal tadka', '{IN}')$$,
  'a ref food with a region');
select lives_ok($$insert into public.foods (kind, source_id, name, regions) values ('ref', 'taco:1', 'Feijão carioca cozido', '{BR}')$$,
  'a national-table ref food');
select lives_ok($$insert into public.foods (kind, source_id, name, regions) values ('ref', 'sov-tr:mercimek-corbasi', 'Mercimek çorbası', '{TR}')$$,
  'a Turkish ref food');
select lives_ok($$insert into public.foods (kind, source_id, name) values ('ref', 'sov-in:lentil-soup', 'Lentil soup')$$,
  'a global ref food (no region)');
select throws_ok($$insert into public.foods (kind, source_id, name) values ('ref', 'sov-in:dal-tadka', 'Again')$$, '23505', null,
  'a ref source id is unique');
select throws_ok($$insert into public.foods (kind, source_id, name) values ('ref', 'off:123', 'x')$$, '23514', null,
  'a ref source id needs a known prefix');
select throws_ok($$insert into public.foods (kind, source_id, name) values ('ref', 'taco:Bad Id', 'x')$$, '23514', null,
  'a ref source id is lower-case letters, digits and hyphens');
select throws_ok(format($$insert into public.foods (kind, source_id, name, workspace_id) values ('ref', 'taco:2', 'x', %L)$$, :'ws_a'),
  '23514', null, 'a ref food belongs to no workspace');
select throws_ok(format($$insert into public.foods (kind, source_id, name, owner_id) values ('ref', 'taco:3', 'x', %L)$$, :'a1'),
  '23514', null, 'a ref food has no owner');
select throws_ok($$insert into public.foods (kind, source_id, name, regions) values ('ref', 'taco:4', 'x', '{in}')$$, '23514', null,
  'regions are upper-case codes');
select throws_ok($$insert into public.foods (kind, source_id, name, regions) values ('ref', 'taco:5', 'x', '{IND}')$$, '23514', null,
  'regions are two letters');
select throws_ok($$insert into public.foods (kind, source_id, name, regions) values ('ref', 'taco:6', 'x', '{IN,BR,TR,US,GB,PT}')$$,
  '23514', null, 'at most 5 regions');
select throws_ok($$insert into public.foods (kind, source_id, name, regions) values ('ref', 'taco:7', 'x', '{IN,NULL}')$$, '23514', null,
  'no null region');
select throws_ok($$insert into public.foods (kind, source_id, name, regions) values ('ref', 'taco:8', 'x', '{}')$$, '23514', null,
  'an empty region list is stored as null');
select throws_ok($$insert into public.foods (kind, source_id, name, regions) values ('usda', '999', 'x', '{US}')$$, '23514', null,
  'usda/off foods carry no region');
select throws_ok($$insert into public.foods (kind, source_id, name) values ('other', 'x', 'x')$$, '23514', null, 'unknown kinds are still refused');
select throws_ok(format($$insert into public.foods (kind, source_id, name, workspace_id, owner_id, owner_role)
  values ('custom', 'x', 'x', %L, %L, 'client')$$, :'ws_a', :'a1'), '23514', null, 'custom foods still have no source id');

select id as f_dal from public.foods where source_id = 'sov-in:dal-tadka' \gset
select id as f_feijao from public.foods where source_id = 'taco:1' \gset
select id as f_mercimek from public.foods where source_id = 'sov-tr:mercimek-corbasi' \gset
select id as f_lentil from public.foods where source_id = 'sov-in:lentil-soup' \gset
select private.food_add_version(:'f_dal', private.food_values('{"name":"Dal tadka","kcal":120,"protein":6,"carbs":15,"fat":4,"servings":[{"label":"1 katori (bowl)","grams":150}]}'),
  null, 'sovafit', null) as v_dal \gset
select private.food_add_version(:'f_feijao', private.food_values('{"name":"Feijão carioca cozido","kcal":76,"protein":4.8,"carbs":13.6,"fat":0.5}'),
  null, 'taco_cite', null) as v_feijao \gset
select private.food_add_version(:'f_mercimek', private.food_values('{"name":"Mercimek çorbası","kcal":60,"protein":3.5,"carbs":9,"fat":1.2}'),
  null, 'sovafit', null) as v_mercimek \gset
select private.food_add_version(:'f_lentil', private.food_values('{"name":"Lentil soup","kcal":56,"protein":3.6,"carbs":9.4,"fat":0.4}'),
  null, 'sovafit', null) as v_lentil \gset
select is((select array_agg(license order by license) from public.food_versions where food_id in (:'f_dal', :'f_feijao')),
  array['sovafit', 'taco_cite'], 'the sovafit and taco_cite licences are accepted');
select throws_ok(format($$select private.food_add_version(%L, private.food_values('{"name":"x","kcal":1,"protein":1,"carbs":1,"fat":1}'),
  null, 'ifct_perm', null)$$, :'f_dal'), '23514', null, 'licences not granted yet are refused');

-- ---------------------------------------------------------------------------------------------------------------
-- food_aliases
-- ---------------------------------------------------------------------------------------------------------------
insert into public.food_aliases (food_id, alias, lang) values
  (:'f_dal', 'दाल तड़का', 'hi'), (:'f_dal', 'daal tadka', 'hi-Latn'),
  (:'f_feijao', 'feijão', 'pt'),
  (:'f_mercimek', 'Lentil soup', 'en'), (:'f_mercimek', 'Mercimek', 'tr');
select is((select norm from public.food_aliases where alias = 'daal tadka'), 'dal tadka', 'the norm column is food_norm(alias)');
select is((select norm from public.food_aliases where alias = 'feijão'), 'feijao', 'Portuguese accents fold in the norm');
select throws_ok(format($$insert into public.food_aliases (food_id, alias, lang) values (%L, 'Dhal Tadka', 'en')$$, :'f_dal'), '23505', null,
  'an alias with the same norm on the same food is refused');
select throws_ok(format($$insert into public.food_aliases (food_id, alias, lang) values (%L, 'x', 'fr')$$, :'f_dal'), '23514', null,
  'unknown alias languages are refused');
select throws_ok(format($$insert into public.food_aliases (food_id, alias, lang) values (%L, '--', 'en')$$, :'f_dal'), '23514', null,
  'an alias that normalises to nothing is refused');
select throws_ok(format($$insert into public.food_aliases (food_id, alias, lang) values (%L, ' padded', 'en')$$, :'f_dal'), '23514', null,
  'an alias is trimmed');
select throws_ok(format($$insert into public.food_aliases (food_id, alias, lang, norm) values (%L, 'abc', 'en', 'zzz')$$, :'f_dal'), '428C9', null,
  'the norm cannot be set by hand');
select lives_ok(format($$insert into public.food_aliases (food_id, alias, lang) select %L, 'alias ' || g, 'en' from generate_series(1, 10) g$$, :'f_dal'),
  'up to 12 aliases per food');
select throws_ok(format($$insert into public.food_aliases (food_id, alias, lang) values (%L, 'alias thirteen', 'en')$$, :'f_dal'), '54000', null,
  'a 13th alias is refused');
delete from public.food_aliases where alias like 'alias %';

-- A custom food in workspace A (client A1's own) with an alias: aliases follow the food's visibility.
insert into public.foods (kind, workspace_id, owner_id, owner_role, name) values ('custom', :'ws_a', :'a1', 'client', 'Nani dal')
  returning id as f_custom \gset
insert into public.food_aliases (food_id, alias, lang) values (:'f_custom', 'nani ki dal secret', 'hi-Latn');

-- ---------------------------------------------------------------------------------------------------------------
-- Reading: ref rows for every signed-in user; custom aliases only with their food
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'b1');
select is((select count(*)::int from public.foods where kind = 'ref'), 4, 'a client of another workspace reads every ref food');
select is((select count(*)::int from public.food_versions where food_id = :'f_dal'), 1, 'and their versions');
select is((select count(*)::int from public.food_aliases where food_id = :'f_dal'), 2, 'and their aliases');
select is((select count(*)::int from public.food_aliases where food_id = :'f_custom'), 0, 'cross-workspace: B1 cannot read A1''s custom alias');
select throws_ok(format($$insert into public.food_aliases (food_id, alias, lang) values (%L, 'mine', 'en')$$, :'f_dal'), '42501', null,
  'a client cannot add an alias');
select throws_ok(format($$update public.food_aliases set alias = 'x' where food_id = %L$$, :'f_dal'), '42501', null, 'or change one');
select throws_ok(format($$delete from public.food_aliases where food_id = %L$$, :'f_dal'), '42501', null, 'or delete one');
select throws_ok(format($$update public.foods set regions = '{US}' where id = %L$$, :'f_dal'), '42501', null, 'or change a ref food');

select tests.act_as(:'coach_b');
select is((select count(*)::int from public.food_aliases where food_id = :'f_custom'), 0, 'cross-workspace: coach B cannot read it');
select is((select count(*)::int from public.food_aliases where food_id = :'f_mercimek'), 2, 'a coach reads ref aliases');
select throws_ok(format($$insert into public.food_aliases (food_id, alias, lang) values (%L, 'mine', 'en')$$, :'f_dal'), '42501', null,
  'a coach cannot add an alias (coach alias writes come later)');

select tests.act_as(:'a2');
select is((select count(*)::int from public.food_aliases where food_id = :'f_custom'), 0, 'cross-client: A2 cannot read A1''s custom alias');
select tests.act_as(:'a1');
select is((select count(*)::int from public.food_aliases where food_id = :'f_custom'), 1, 'A1 reads her own custom alias');
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.food_aliases where food_id = :'f_custom'), 1, 'her coach reads it, like the food');

select tests.act_as_anon();
select throws_ok($$select count(*) from public.food_aliases$$, '42501', null, 'anon reads no aliases');
select throws_ok($$select * from public.search_ref_foods('dal')$$, '42501', null, 'anon cannot search');
reset role;

-- ---------------------------------------------------------------------------------------------------------------
-- search_ref_foods
-- ---------------------------------------------------------------------------------------------------------------
-- A deleted ref food never shows.
insert into public.foods (kind, source_id, name, regions, deleted_at) values ('ref', 'sov-in:dal-gone', 'Dal gone', '{IN}', now());

select tests.act_as(:'b1');
select is((select array_agg(food_id) from public.search_ref_foods('daal')), array[:'f_dal'::uuid],
  'a spelling variant finds the food, deleted and custom foods do not show');
select is((select score from public.search_ref_foods('daal tadka')), 3::numeric, 'exact alias scores 3');
select is((select score from public.search_ref_foods('dal')), 2::numeric, 'prefix scores 2');
select is((select score from public.search_ref_foods('tadka')), 1.5::numeric, 'every query word starting a word scores 1.5');
select is((select array_agg(food_id) from public.search_ref_foods('दाल')), array[:'f_dal'::uuid], 'Devanagari prefix finds the dish');
select is((select array_agg(food_id) from public.search_ref_foods('तड़का')), array[:'f_dal'::uuid], 'Devanagari second word finds it too');
select is((select array_agg(food_id) from public.search_ref_foods('feijao')), array[:'f_feijao'::uuid], 'feijao finds feijão');
select is((select array_agg(food_id) from public.search_ref_foods('FEIJÃO')), array[:'f_feijao'::uuid], 'and so does FEIJÃO');
select is((select array_agg(food_id) from public.search_ref_foods('MERCİMEK ÇORBASI')), array[:'f_mercimek'::uuid],
  'Turkish capitals find the dish');
select is((select count(*)::int from public.search_ref_foods('nani')), 0, 'custom foods never show, even their own workspace''s');
select is((select count(*)::int from public.search_ref_foods('%')), 0, 'a % is a plain character, not a wildcard');
select is((select count(*)::int from public.search_ref_foods('_')), 0, 'and so is _');
select is((select count(*)::int from public.search_ref_foods('   ')), 0, 'an empty query finds nothing');
select is((select version_id from public.search_ref_foods('dal tadka')), :'v_dal'::uuid, 'the current version is returned to log');

-- Region ranking. Lentil soup (global, exact name) and Mercimek çorbası (TR, exact alias) both score 3.
select is((select array_agg(food_id order by ord) from public.search_ref_foods('lentil soup') with ordinality as t(food_id, version_id, name,
  brand, source_id, regions, matched, score, kcal, protein_g, carbs_g, fat_g, fiber_g, servings, ord)),
  array[:'f_lentil'::uuid, :'f_mercimek'::uuid], 'null region: no boost, ties by name');
select is((select array_agg(score order by name) from public.search_ref_foods('lentil soup', null)), array[3, 3]::numeric[],
  'null region: plain text scores');
select is((select array_agg(food_id order by ord) from public.search_ref_foods('lentil soup', '{TR}') with ordinality as t(food_id, version_id, name,
  brand, source_id, regions, matched, score, kcal, protein_g, carbs_g, fat_g, fiber_g, servings, ord)),
  array[:'f_mercimek'::uuid, :'f_lentil'::uuid], 'a matching region puts the regional dish first and keeps the global one');
select is((select score from public.search_ref_foods('lentil soup', '{TR}') where food_id = :'f_mercimek'), 3.7::numeric,
  'region boost 0.5 + Sovafit dish 0.2');
select is((select score from public.search_ref_foods('feijao', '{br}')), 3.6::numeric, 'national table 0.1; codes are tidied');
select is((select array_agg(score order by name) from public.search_ref_foods('lentil soup', '{IN}')), array[3, 3]::numeric[],
  'a region that matches nothing changes nothing');
select is((select array_agg(score order by name) from public.search_ref_foods('lentil soup', '{xx1, ""}')), array[3, 3]::numeric[],
  'invalid codes count as no region');
select is((select count(*)::int from public.search_ref_foods('lentil soup', '{TR}', 1)), 1, 'the limit is applied');
select throws_ok($$select * from public.search_ref_foods('dal', null, 31)$$, '22023', null, 'at most 30 results');
select throws_ok($$select * from public.search_ref_foods('dal', null, 0)$$, '22023', null, 'at least 1 result');
select throws_ok($$select * from public.search_ref_foods(repeat('a', 101))$$, '22023', null, 'queries are at most 100 characters');
select throws_ok($$select * from public.search_ref_foods(null)$$, '22023', null, 'a query is needed');
select throws_ok($$select * from public.search_ref_foods('dal', '{IN,BR,TR,US,GB,PT}')$$, '22023', null, 'at most 5 regions');
select throws_ok($$select count(*) from (select public.search_ref_foods('dal') from generate_series(1, 200)) s$$, 'PT429', null,
  'searches are rate limited');
reset role;
delete from private.rate_counters where key like 'ref_food_search:%';

-- ---------------------------------------------------------------------------------------------------------------
-- Logging a ref food
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'a1');
select lives_ok(format($$select public.add_food_to_new_meal(gen_random_uuid(), %L, now(), current_date, '[{"food_version_id":"%s","serving_label":"1 katori (bowl)","quantity":1}]'::jsonb)$$,
  :'ws_a', :'v_dal'), 'a client logs a ref food');
select is((select kcal from public.meal_items where food_version_id = :'v_dal'), 180::numeric, 'with the numbers of its version');
reset role;

-- ---------------------------------------------------------------------------------------------------------------
-- food_region_prefs: the client's own, never the coach's or another client's
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'a1');
select lives_ok(format($$insert into public.food_region_prefs (user_id, regions) values (%L, '{IN}')$$, :'a1'), 'a client saves her food region');
select is((select regions from public.food_region_prefs), '{IN}'::text[], 'and reads it');
select lives_ok($$update public.food_region_prefs set regions = '{IN,GB}'$$, 'and changes it');
select throws_ok(format($$insert into public.food_region_prefs (user_id, regions) values (%L, '{BR}')$$, :'a2'), '42501', null,
  'but cannot save one for another client');
select throws_ok($$update public.food_region_prefs set regions = '{in}'$$, '23514', null, 'codes are upper-case');
select throws_ok($$update public.food_region_prefs set regions = '{IND}'$$, '23514', null, 'two letters');
select throws_ok($$update public.food_region_prefs set regions = '{IN,BR,TR,US}'$$, '23514', null, 'at most 3');
select throws_ok($$update public.food_region_prefs set regions = '{}'$$, '23514', null, 'not empty (delete the row instead)');

select tests.act_as(:'coach_a');
select is((select count(*)::int from public.food_region_prefs), 0, 'her coach cannot read her food region');
select lives_ok($$update public.food_region_prefs set regions = '{US}'$$, 'an update by her coach touches nothing (checked below)');
select tests.act_as(:'a2');
select is((select count(*)::int from public.food_region_prefs), 0, 'cross-client: another client of the workspace cannot read it');
select lives_ok($$delete from public.food_region_prefs$$, 'a delete by another client touches nothing (checked below)');
select tests.act_as(:'b1');
select is((select count(*)::int from public.food_region_prefs), 0, 'cross-workspace: a client elsewhere cannot read it');
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.food_region_prefs), 0, 'cross-workspace: another coach cannot read it');
select tests.act_as(:'a1');
select is((select regions from public.food_region_prefs), '{IN,GB}'::text[], 'her region is unchanged');
select lives_ok($$delete from public.food_region_prefs$$, 'she can clear it');
reset role;

select * from finish();
rollback;
