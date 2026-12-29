begin;
select plan(31);

-- 20261213700000_food_name_norm.sql: foods.name_norm + trigram pre-filter in search_ref_foods (same results), usda:<fdcId> ref ids.
select tests.create_user('nn-a@t.local', 'Client NN') as a1 \gset
select tests.create_user('nn-coach@t.local', 'Coach NN') as coach \gset
select tests.create_workspace('NN', :'coach') as ws \gset
select tests.add_client(:'ws', :'a1');

-- ---------------------------------------------------------------------------------------------------------------
-- Structure, privileges and settings
-- ---------------------------------------------------------------------------------------------------------------
select is((select attgenerated::text from pg_attribute where attrelid = 'public.foods'::regclass and attname = 'name_norm'), 's',
  'foods.name_norm is a stored generated column');
select ok((select indexdef ~ 'USING gin \(name_norm (extensions\.)?gin_trgm_ops\) WITH \(fastupdate=off\) WHERE \(\(kind = ''ref''::text\) AND \(deleted_at IS NULL\)\)'
  from pg_indexes where indexname = 'foods_ref_name_norm_trgm_idx'), 'name_norm has a trigram GIN index over live ref foods, no pending list');
select is((select count(*)::int from pg_indexes where tablename = 'foods' and indexdef like '%food_norm(name)%'), 0,
  'the old expression index is gone (no double index)');
select ok((select indexdef ~ 'USING gin \(norm (extensions\.)?gin_trgm_ops\)' and indexdef like '%fastupdate=off%'
  from pg_indexes where indexname = 'food_aliases_norm_trgm_idx'), 'alias norms keep their trigram GIN index, now with no pending list');
select ok((select p.prosecdef and p.proconfig @> array['search_path=""', 'pg_trgm.similarity_threshold=0.29', 'plan_cache_mode=force_custom_plan', 'enable_seqscan=off'] from pg_proc p
  where p.oid = 'public.search_ref_foods(text, text[], integer)'::regprocedure),
  'search_ref_foods stays a definer with an empty search_path; trigram threshold and planner settings pinned');
select ok(not has_function_privilege('anon', 'public.search_ref_foods(text, text[], integer)', 'execute')
  and not has_function_privilege('service_role', 'public.search_ref_foods(text, text[], integer)', 'execute')
  and has_function_privilege('authenticated', 'public.search_ref_foods(text, text[], integer)', 'execute'),
  'search_ref_foods: signed-in users only, as before');
select ok(not has_table_privilege('authenticated', 'public.foods', 'insert,update,delete'), 'nobody writes foods directly');

-- ---------------------------------------------------------------------------------------------------------------
-- foods_check: usda:<fdcId> ref ids
-- ---------------------------------------------------------------------------------------------------------------
select lives_ok($$insert into public.foods (kind, source_id, name) values ('ref', 'usda:2345678', 'Rice, white, cooked')$$,
  'usda:<fdcId> is a valid ref id');
select lives_ok($$insert into public.foods (kind, source_id, name) values ('ref', 'usda:1', 'One digit')$$, 'one digit is fine');
select lives_ok($$insert into public.foods (kind, source_id, name) values ('ref', 'usda:9999999999', 'Ten digits')$$, 'ten digits is fine');
select throws_ok($$insert into public.foods (kind, source_id, name) values ('ref', 'usda:2345678', 'Again')$$, '23505', null,
  'usda ref ids are unique like the others');
create function pg_temp.ref_id_refused(p_sid text) returns boolean language plpgsql as $$
begin
  insert into public.foods (kind, source_id, name) values ('ref', p_sid, 'x');
  return false;
exception when check_violation then
  return true;
end;
$$;
select is((select array_agg(sid order by sid) from (values ('usda:'), ('usda:0'), ('usda:0123'), ('usda:12a'), ('usda:abc'), ('usda:-1'),
    ('usda:12345678901'), ('USDA:123'), ('usda: 123'), ('usda:123 '), ('usda:1.5'), ('usda::1'), ('usda:1:2'), ('off:123'),
    ('fdc:123'), (E'usda:123\n')) v(sid) where not pg_temp.ref_id_refused(v.sid)), null,
  'bad usda ids are refused (empty, leading zero, letters, sign, 11 digits, upper case, spaces, dots, extra colons, newline)');
select lives_ok($$insert into public.foods (kind, source_id, name) values ('ref', 'taco:1', 'Old prefixes still work')$$,
  'the old prefixes still work');
select throws_ok($$insert into public.foods (kind, source_id, name) values ('ref', 'sov-us:x', 'x')$$, '23514', null,
  'unknown prefixes are still refused');
select throws_ok(format($$insert into public.foods (kind, source_id, name, workspace_id) values ('ref', 'usda:5', 'x', %L)$$, :'ws'),
  '23514', null, 'a usda ref food has no workspace');
select lives_ok($$insert into public.foods (kind, source_id, name) values ('usda', '171077', 'Usda cache row keeps its old id form')$$,
  'kind usda keeps its old rules');
select is((select name_norm from public.foods where source_id = 'usda:2345678' and kind = 'ref'), 'rice white cooked',
  'name_norm is food_norm(name) for ref foods');
select is((select name_norm from public.foods where kind = 'usda' and source_id = '171077'), null, 'and null for other kinds');
select throws_ok($$update public.foods set name_norm = 'x' where source_id = 'taco:1'$$, '428C9', null, 'name_norm cannot be written');
update public.foods set name = 'Arroz, tipo 1, cozido' where source_id = 'taco:1';
select is((select name_norm from public.foods where source_id = 'taco:1'), 'arroz tipo 1 cozido', 'and follows a renamed food');
delete from public.foods where kind = 'ref';

-- ---------------------------------------------------------------------------------------------------------------
-- Same results as before. tests.search_ref_foods_old is the 20261213300000 function body word for word, minus the sign-in and
-- rate-limit lines (the old texts CTE: food_norm on every ref name, no pre-filter).
-- ---------------------------------------------------------------------------------------------------------------
create function tests.search_ref_foods_old(p_q text, p_regions text[] default null, p_limit integer default 20)
returns table (food_id uuid, version_id uuid, name text, brand text, source_id text, regions text[], matched text, score numeric,
  kcal numeric, protein_g numeric, carbs_g numeric, fat_g numeric, fiber_g numeric, servings jsonb)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_q text;
  v_tokens text[];
  v_like text;
  v_regions text[];
begin
  v_q := private.food_norm(p_q);
  if v_q = '' then
    return;
  end if;
  v_tokens := (string_to_array(v_q, ' '))[1:10];
  v_like := replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_');
  select array_agg(distinct r) into v_regions
    from (select upper(btrim(x)) as r from unnest(p_regions) x) c where c.r ~ '^[A-Z]{2}$';

  return query
  with texts as (
    select f.id as fid, private.food_norm(f.name) as n, f.name as txt
      from public.foods f where f.kind = 'ref' and f.deleted_at is null
    union all
    select a.food_id, a.norm, a.alias
      from public.food_aliases a join public.foods f on f.id = a.food_id
      where f.kind = 'ref' and f.deleted_at is null
  ),
  scored as (
    select t.fid, t.txt, case
        when t.n = v_q then 3
        when t.n like v_like || '%' then 2
        when h.hits = cardinality(v_tokens) then 1.5
        else greatest(h.hits::numeric / cardinality(v_tokens) / 2,
          case when s.sim >= 0.3 then s.sim / 2 else 0 end)
      end::numeric as ts
    from texts t
    cross join lateral (select count(*)::int as hits from unnest(v_tokens) tok
      where (' ' || t.n) like '% ' || replace(replace(replace(tok, '\', '\\'), '%', '\%'), '_', '\_') || '%') h
    cross join lateral (select extensions.similarity(t.n, v_q)::numeric as sim) s
  ),
  best as (
    select distinct on (sc.fid) sc.fid, sc.txt, sc.ts from scored sc where sc.ts > 0
    order by sc.fid, sc.ts desc, sc.txt
  )
  select f.id, v.id, f.name, f.brand, f.source_id, f.regions, b.txt,
    round(b.ts + case when v_regions is not null and f.regions && v_regions
      then 0.5 + case when f.source_id like 'sov-%' then 0.2 else 0.1 end else 0 end, 3),
    v.kcal, v.protein_g, v.carbs_g, v.fat_g, v.fiber_g, v.servings
  from best b
  join public.foods f on f.id = b.fid
  join public.food_versions v on v.id = f.current_version_id
  order by 8 desc, f.name, f.id
  limit p_limit;
end;
$$;

-- Runs one search both ways (new as the signed-in caller, rate counter cleared first) and returns null when the rows and their
-- order match, else both lists. Also returns the row count so the fixture is known to hit something.
create function tests.ref_search_diff(p_q text, p_regions text[], p_limit integer, out diff text, out n integer)
language plpgsql security definer set search_path = '' as $$
declare
  a text;
  b text;
begin
  delete from private.rate_counters where key like 'ref_food_search:%';
  select string_agg(t::text, ' | ' order by t.ordinality), count(*) into a, n
    from public.search_ref_foods(p_q, p_regions, p_limit) with ordinality t;
  select string_agg(t::text, ' | ' order by t.ordinality) into b from tests.search_ref_foods_old(p_q, p_regions, p_limit) with ordinality t;
  diff := case when a is distinct from b then format('%s %s %s: new [%s] old [%s]', p_q, p_regions, p_limit, a, b) end;
end;
$$;

-- Fixture: accents, Turkish and Portuguese letters, Devanagari, Indian spelling variants, shared words, a deleted food, a food
-- without aliases, punctuation, and many near-ties so the limit and the name/id tie-break are exercised.
create temp table nn_fx (sid text, name text, regions text[], aliases text[], deleted boolean default false) on commit drop;
insert into nn_fx (sid, name, regions, aliases) values
  ('sov-in:dal-tadka', 'Dal tadka', '{IN}', '{"दाल तड़का","daal tadka","dhal tarka"}'),
  ('sov-in:aloo-gobi', 'Aloo gobi', '{IN}', '{"आलू गोभी","alu gobhi"}'),
  ('sov-in:chole', 'Chole (chickpea curry)', '{IN}', '{"chhole","छोले","chana masala"}'),
  ('sov-in:paneer-tikka', 'Paneer tikka', '{IN}', '{"panir tikka","पनीर टिक्का"}'),
  ('sov-in:chicken-biryani', 'Chicken biryani', '{IN}', '{"biriyani","चिकन बिरयानी"}'),
  ('sov-in:masala-dosa', 'Masala dosa', '{IN}', '{"dosai","मसाला डोसा"}'),
  ('sov-in:idli', 'Idli', '{IN}', '{idly}'),
  ('sov-in:roti', 'Roti (whole wheat)', '{IN}', '{chapati,"phulka bread","रोटी"}'),
  ('sov-in:rice-plain', 'Rice, plain, cooked', '{IN}', '{"chawal","चावल"}'),
  ('sov-in:jeera-rice', 'Jeera rice', '{IN}', '{"cumin rice"}'),
  ('sov-in:masala-chai', 'Masala chai', '{IN}', '{"chaay","मसाला चाय"}'),
  ('taco:1', 'Arroz, tipo 1, cozido', '{BR}', '{"arroz branco"}'),
  ('taco:2', 'Feijão, carioca, cozido', '{BR}', '{"feijao carioca"}'),
  ('taco:3', 'Pão de queijo', '{BR}', '{"pao de queijo"}'),
  ('taco:4', 'Açaí, polpa, congelada', '{BR}', '{acai}'),
  ('taco:5', 'Coração de galinha, grelhado', '{BR}', '{}'),
  ('taco:6', 'Mandioca, cozida', '{BR}', '{aipim,macaxeira}'),
  ('sov-br:feijoada', 'Feijoada', '{BR}', '{}'),
  ('sov-br:pao-frances', 'Pão francês', '{BR}', '{"pãozinho"}'),
  ('turkomp:1', 'Mercimek çorbası', '{TR}', '{"mercimek corbasi","lentil soup"}'),
  ('turkomp:2', 'İskender kebap', '{TR}', '{"iskender kebab"}'),
  ('turkomp:3', 'Yoğurt, süzme', '{TR}', '{"yogurt suzme","strained yogurt"}'),
  ('turkomp:4', 'Şiş köfte', '{TR}', '{"sis kofte"}'),
  ('turkomp:5', 'Ispanaklı börek', '{TR}', '{"ıspanaklı börek","spinach borek"}'),
  ('sov-tr:menemen', 'Menemen', '{TR}', '{}'),
  ('sov-tr:simit', 'Simit', '{TR}', '{"susamlı simit"}'),
  ('sov-in:lentil-soup', 'Lentil soup', null, '{}'),
  ('usda:171077', 'Chicken breast, roasted', null, '{"chicken breast"}'),
  ('usda:168878', 'Rice, brown, cooked', null, '{"brown rice"}'),
  ('usda:170567', 'Straße 100% juice_mix', null, '{"strasse juice"}'),
  ('usda:2', 'A', null, '{}'),
  ('usda:3', 'Ab', null, '{}'),
  ('sov-in:dal-makhani', 'Dal makhani', '{IN}', '{"daal makhani"}');
insert into nn_fx (sid, name, regions, aliases, deleted) values ('sov-in:dal-gone', 'Dal gone', '{IN}', '{"dal deleted"}', true);
-- 240 near-ties: shared words in many orders.
insert into nn_fx (sid, name, regions, aliases)
select 'usda:' || (1000 + g), initcap(w1) || ', ' || w2 || ', ' || w3, case g % 3 when 0 then '{IN}'::text[] when 1 then '{BR,TR}'::text[] end,
  array[w2 || ' ' || w1]
from (select g, (array['rice', 'chicken', 'dal', 'soup', 'bread', 'yogurt'])[1 + g % 6] as w1,
             (array['cooked', 'raw', 'fried', 'boiled', 'grilled'])[1 + (g / 6) % 5] as w2,
             (array['salted', 'plain', 'spicy', 'sweet', 'light', 'dry', 'whole', 'fresh'])[1 + (g / 30) % 8] as w3
      from generate_series(0, 239) g) x;

insert into public.foods (kind, source_id, name, regions, deleted_at)
  select 'ref', sid, name, regions, case when deleted then now() end from nn_fx;
insert into public.food_versions (food_id, name, kcal, protein_g, carbs_g, fat_g, fiber_g, servings, license)
  select f.id, f.name, 100 + length(f.name), 3, 20, 2, 1, '[{"label":"100 g","grams":100}]'::jsonb,
    case when f.source_id like 'sov-%' then 'sovafit' when f.source_id like 'usda:%' then 'usda_cc0' else 'taco_cite' end
  from public.foods f where f.kind = 'ref';
update public.foods f set current_version_id = v.id from public.food_versions v where v.food_id = f.id and f.kind = 'ref';
insert into public.food_aliases (food_id, alias, lang)
  select f.id, a, 'en' from nn_fx x join public.foods f on f.source_id = x.sid and f.kind = 'ref', unnest(x.aliases) a;

create temp table nn_q (q text) on commit drop;
insert into nn_q values ('dal'), ('daal'), ('DHAL TARKA'), ('dal tadka'), ('tadka'), ('tadk'), ('aloo'), ('alu gobi'), ('gobhi'),
  ('chole'), ('chana'), ('panir'), ('paneer tika'), ('biryani'), ('biriani'), ('chiken biryani'), ('dosa'), ('idly'), ('chapati'),
  ('roti'), ('rice'), ('ric'), ('brown rice'), ('rice brown'), ('cooked rice'), ('jeera'), ('chai'), ('masala'), ('दाल'),
  ('तड़का'), ('चावल'), ('मसाला'), ('feijao'), ('FEIJÃO'), ('feijão carioca'), ('feij'), ('pão'), ('pao de queijo'), ('acai'),
  ('açaí'), ('coracao'), ('CORAÇÃO'), ('mandioca'), ('aipim'), ('arroz'), ('arroz branco'), ('MERCİMEK ÇORBASI'),
  ('mercimek corbasi'), ('çorba'), ('İSKENDER'), ('iskender kebab'), ('ıspanaklı'), ('ISPANAKLI BÖREK'), ('börek'), ('borek'),
  ('yoğurt'), ('yogurt'), ('süzme'), ('şiş'), ('sis kofte'), ('köfte'), ('menemen'), ('simit'), ('susamli'), ('lentil soup'),
  ('soup lentil'), ('soup'), ('chicken breast'), ('chicken'), ('chicken, roasted!'), ('strasse'), ('straße'), ('100%'),
  ('juice_mix'), ('juice mix'), ('%'), ('_'), ('\'), ('a'), ('ab'), ('abc'), ('x'), ('i'), ('ı'), ('ş'), ('é'), ('  '), (''), ('---'),
  ('d'), ('da'), ('re'), ('fried rice'), ('rice fried salted'), ('bread whole fresh'), ('yogurt sweet'), ('boiled dal'),
  ('grilled chicken spicy'), ('dal gone'), ('dal deleted'), ('zzzz'), ('qwertyuiop'), ('chcken'), ('yogrt'), ('brd'),
  ('a b c d e f g h i j k l'), ('rice rice rice'), (repeat('rice ', 20));

-- ---------------------------------------------------------------------------------------------------------------
-- Same results, ranking and order (seq scan plans): every query x no region / IN / BR,TR / bad codes x limits 30 and 5
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'a1');
reset role; -- keep the caller's sign-in claims; the helper calls search_ref_foods for this caller
create temp table nn_run1 on commit drop as
  select d.* from nn_q
    cross join (values (null::text[], 30), ('{IN}', 30), ('{br, TR}', 30), ('{xx1, ""}', 30), ('{IN}', 5), (null, 1)) r(regions, lim)
    cross join lateral tests.ref_search_diff(nn_q.q, r.regions, r.lim) d;
select is((select string_agg(diff, E'\n') from nn_run1), null, 'search_ref_foods returns exactly the old rows, scores and order');
select ok((select count(*) filter (where n > 0) from nn_run1) >= 300 and (select count(*) filter (where n = 30) from nn_run1) >= 20
  and (select count(*) filter (where n = 0) from nn_run1) >= 40,
  'the fixture is meaningful: hundreds of searches with results, full pages and empty ones');

-- ---------------------------------------------------------------------------------------------------------------
-- ~15k ref foods: the trigram indexes are usable, and results stay the same through them
-- ---------------------------------------------------------------------------------------------------------------
insert into public.foods (kind, source_id, name, regions)
  select 'ref', 'usda:' || (100000 + g),
    (array['Rice', 'Chicken', 'Beans', 'Bread', 'Yogurt', 'Lentils', 'Potato', 'Cheese', 'Apple', 'Fish', 'Pasta', 'Tofu'])[1 + g % 12]
    || ', ' || substr(md5(g::text), 1, 6) || ' ' || (array['raw', 'cooked', 'fried', 'canned', 'dried', 'baked'])[1 + (g / 12) % 6]
    || ' ' || g, case when g % 4 = 0 then '{IN}'::text[] end
  from generate_series(1, 15000) g;
insert into public.food_aliases (food_id, alias, lang)
  select f.id, 'alt ' || substr(md5(f.source_id), 1, 10), 'en' from public.foods f where f.kind = 'ref' and f.source_id like 'usda:1_____';
analyze public.foods;
analyze public.food_aliases;

-- The planner settings search_ref_foods pins (checked above).
set local plan_cache_mode = force_custom_plan;
set local enable_seqscan = off;
set local pg_trgm.similarity_threshold = 0.29;
prepare nn_foods(text, text[]) as select f.id from public.foods f where f.kind = 'ref' and f.deleted_at is null
  and (f.name_norm operator(extensions.%) $1 or f.name_norm like any ($2));
prepare nn_aliases(text, text[]) as select a.food_id from public.food_aliases a join public.foods f on f.id = a.food_id
  where f.kind = 'ref' and f.deleted_at is null and (a.norm operator(extensions.%) $1 or a.norm like any ($2));
create function pg_temp.plan_of(p_sql text) returns text language plpgsql as $$
declare r record; t text := '';
begin
  for r in execute 'explain ' || p_sql loop t := t || r."QUERY PLAN" || E'\n'; end loop;
  return t;
end;
$$;
select ok(pg_temp.plan_of($$execute nn_foods('paneer tikka', '{%paneer%,%tikka%}')$$) ~ 'Bitmap Index Scan on foods_ref_name_norm_trgm_idx',
  'the foods pre-filter uses the name_norm trigram index (~15k ref foods)');
select ok(pg_temp.plan_of($$execute nn_aliases('paneer tikka', '{%paneer%,%tikka%}')$$) ~ 'Bitmap Index Scan on food_aliases_norm_trgm_idx',
  'the aliases pre-filter uses the alias trigram index');
select ok(pg_temp.plan_of($$execute nn_foods('paneer tikka', '{%paneer%,%tikka%}')$$) !~ 'Seq Scan on foods',
  'and no sequential scan over foods');
deallocate nn_foods;
deallocate nn_aliases;
reset plan_cache_mode;
reset enable_seqscan;

-- The old function recalculates food_norm for every name in every search, which is nearly all of this file's time. Same function
-- here, same searches, but with each name's food_norm worked out once (by food_norm itself, not read from name_norm).
create table tests.nn_old_norm as select f.id as fid, private.food_norm(f.name) as n from public.foods f where f.kind = 'ref';
alter table tests.nn_old_norm add primary key (fid);
analyze tests.nn_old_norm;
do $do$
declare
  v_old text := pg_get_functiondef('tests.search_ref_foods_old(text, text[], integer)'::regprocedure);
  v_new text;
begin
  v_new := replace(v_old, $a$private.food_norm(f.name) as n, f.name as txt
      from public.foods f where$a$, $b$o.n, f.name as txt
      from public.foods f join tests.nn_old_norm o on o.fid = f.id where$b$);
  if v_new = v_old then raise exception 'the old search was not changed: its text differs from what is replaced here'; end if;
  execute v_new;
end;
$do$;

set local enable_seqscan = off;
create temp table nn_run2 on commit drop as
  select d.* from nn_q cross join lateral tests.ref_search_diff(nn_q.q, '{IN}', 30) d;
reset enable_seqscan;
select is((select string_agg(diff, E'\n') from nn_run2), null, 'with ~15k foods and index plans forced, results are still identical');
select ok((select count(*) filter (where n = 30) from nn_run2) >= 10, 'and many searches fill a page');

-- ---------------------------------------------------------------------------------------------------------------
-- Rate limit unchanged: 120 searches a minute, the empty query costs nothing, a caller's own trigram threshold changes nothing
-- ---------------------------------------------------------------------------------------------------------------
delete from private.rate_counters where key like 'ref_food_search:%';
select tests.act_as(:'a1');
set local pg_trgm.similarity_threshold = 0.9;
select is((select array_agg(t::text) from public.search_ref_foods('chiken biryani') t),
  (select array_agg(t::text) from tests.search_ref_foods_old('chiken biryani') t), 'a caller''s high trigram threshold hides no typo match');
select lives_ok($$select count(*) from (select public.search_ref_foods('   ') from generate_series(1, 300)) s$$,
  'empty queries are not counted');
select lives_ok($$select count(*) from (select public.search_ref_foods('dal') from generate_series(1, 119)) s$$,
  '120 searches a minute are fine');
select throws_ok($$select public.search_ref_foods('dal')$$, 'PT429', null, 'the 121st is rate limited');
reset role;
delete from private.rate_counters where key like 'ref_food_search:%';

select * from finish();
rollback;
