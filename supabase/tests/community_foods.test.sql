begin;
select plan(110);

-- Shared barcodes (20261231000000_community_barcodes.sql).
-- Workspace A: coach A, clients A1, A2. Workspace B: coach B, clients B1, B2. Nobody in B may learn who in A shared a food.
select tests.create_user('cf-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('cf-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('cf-a2@t.local', 'Client A2') as a2 \gset
select tests.create_user('cf-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('cf-b1@t.local', 'Client B1') as b1 \gset
select tests.create_user('cf-b2@t.local', 'Client B2') as b2 \gset
select tests.create_user('cf-none@t.local', 'No workspace') as nobody \gset
select tests.create_user('cf-owner@t.local', 'Owner') as owner \gset
select tests.create_user('cf-helper@t.local', 'Helper') as helper \gset
select tests.create_user('cf-ro@t.local', 'Read only') as ro \gset
select tests.create_user('cf-r1@t.local', 'Reporter 1') as r1 \gset
select tests.create_user('cf-r2@t.local', 'Reporter 2') as r2 \gset
select tests.create_user('cf-r3@t.local', 'Reporter 3') as r3 \gset
select tests.create_user('cf-r4@t.local', 'Reporter 4') as r4 \gset
select tests.create_user('cf-r5@t.local', 'Reporter 5') as r5 \gset
select tests.create_user('cf-r6@t.local', 'Reporter 6') as r6 \gset
select tests.create_workspace('CF A', :'coach_a') as ws_a \gset
select tests.create_workspace('CF B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_b', :'b1');
select tests.add_client(:'ws_b', :'b2');
select tests.add_client(:'ws_b', r) from unnest(array[:'r1', :'r2', :'r3', :'r4', :'r5', :'r6']::uuid[]) r;
insert into public.admin_users (user_id, role) values (:'owner', 'owner'), (:'helper', 'support'), (:'ro', 'readonly');

create function pg_temp.food(p_ws uuid, p_name text, p_barcode text, p_kcal numeric, p_protein numeric, p_carbs numeric, p_fat numeric)
returns jsonb language sql as $$
  select jsonb_build_object('workspace_id', p_ws, 'name', p_name, 'brand', 'Secret brand', 'barcode', p_barcode, 'kcal', p_kcal,
    'protein', p_protein, 'carbs', p_carbs, 'fat', p_fat, 'fiber', 3, 'servings', '[{"label":"my bowl","grams":40}]'::jsonb,
    'micros', '{"calcium":10,"caffeine":5}'::jsonb);
$$;
-- The live shared food of a barcode, as the caller sees it.
create function pg_temp.shared_version(p_code text) returns uuid language sql as $$
  select current_version_id from public.foods where kind = 'community' and source_id = lpad(p_code, 14, '0') and deleted_at is null;
$$;
grant execute on all functions in schema pg_temp to authenticated;

-- ---- The checks: packages/shared/test/nutrition/community-food.test.ts runs this same list ----
create temp table cases on commit drop as select value as c from jsonb_array_elements($cases$[
  {"what": "the drawn food passes", "name": "Masala peanut bar", "barcode": "8901234567890", "n": [420, 14, 48, 19], "key": "08901234567890", "want": []},
  {"what": "the drawn mistake: 120 for 419", "name": "Masala peanut bar", "barcode": "8901234567890", "n": [120, 14, 48, 19], "key": "08901234567890", "want": ["calories_mismatch"]},
  {"what": "900 kcal is allowed", "name": "Masala peanut bar", "barcode": "8901234567890", "n": [900, 0, 0, 100], "key": "08901234567890", "want": []},
  {"what": "over 900 is not", "name": "Masala peanut bar", "barcode": "8901234567890", "n": [901, 0, 0, 100], "key": "08901234567890", "want": ["calories_high"]},
  {"what": "100 g of macros is allowed", "name": "Masala peanut bar", "barcode": "8901234567890", "n": [400, 50, 50, 0], "key": "08901234567890", "want": []},
  {"what": "over 100 g is not", "name": "Masala peanut bar", "barcode": "8901234567890", "n": [401, 50, 50.1, 0], "key": "08901234567890", "want": ["macros_over"]},
  {"what": "25 kcal apart is allowed on a small food", "name": "Masala peanut bar", "barcode": "8901234567890", "n": [25, 0, 0, 0], "key": "08901234567890", "want": []},
  {"what": "26 kcal apart is not", "name": "Masala peanut bar", "barcode": "8901234567890", "n": [26, 0, 0, 0], "key": "08901234567890", "want": ["calories_mismatch"]},
  {"what": "20% apart is allowed on a big food", "name": "Masala peanut bar", "barcode": "8901234567890", "n": [480, 0, 100, 0], "key": "08901234567890", "want": []},
  {"what": "over 20% apart is not", "name": "Masala peanut bar", "barcode": "8901234567890", "n": [481, 0, 100, 0], "key": "08901234567890", "want": ["calories_mismatch"]},
  {"what": "20% under is allowed", "name": "Masala peanut bar", "barcode": "8901234567890", "n": [320, 0, 100, 0], "key": "08901234567890", "want": []},
  {"what": "over 20% under is not", "name": "Masala peanut bar", "barcode": "8901234567890", "n": [319, 0, 100, 0], "key": "08901234567890", "want": ["calories_mismatch"]},
  {"what": "water passes", "name": "Masala peanut bar", "barcode": "8901234567890", "n": [0, 0, 0, 0], "key": "08901234567890", "want": []},
  {"what": "a wrong last digit", "name": "Masala peanut bar", "barcode": "8901234567891", "n": [420, 14, 48, 19], "key": "08901234567891", "want": ["barcode"]},
  {"what": "only zeros", "name": "Masala peanut bar", "barcode": "0000000000000", "n": [420, 14, 48, 19], "key": "00000000000000", "want": ["barcode"]},
  {"what": "a 12-digit US pack", "name": "Masala peanut bar", "barcode": "012345000065", "n": [420, 14, 48, 19], "key": "00012345000065", "want": []},
  {"what": "the same pack read as 13 digits", "name": "Masala peanut bar", "barcode": "0012345000065", "n": [420, 14, 48, 19], "key": "00012345000065", "want": []},
  {"what": "a short code is its long one, ending 6", "name": "Masala peanut bar", "barcode": "01234565", "n": [420, 14, 48, 19], "key": "00012345000065", "want": []},
  {"what": "a short code, ending 0", "name": "Masala peanut bar", "barcode": "01234505", "n": [420, 14, 48, 19], "key": "00012000003455", "want": []},
  {"what": "a short code, ending 3", "name": "Masala peanut bar", "barcode": "01234531", "n": [420, 14, 48, 19], "key": "00012300000451", "want": []},
  {"what": "a short code, ending 4", "name": "Masala peanut bar", "barcode": "01234543", "n": [420, 14, 48, 19], "key": "00012340000053", "want": []},
  {"what": "an 8-digit EAN", "name": "Masala peanut bar", "barcode": "73513537", "n": [420, 14, 48, 19], "key": "00000073513537", "want": []},
  {"what": "14 digits", "name": "Masala peanut bar", "barcode": "18901234567897", "n": [420, 14, 48, 19], "key": "18901234567897", "want": []},
  {"what": "one letter", "name": "A", "barcode": "8901234567890", "n": [420, 14, 48, 19], "key": "08901234567890", "want": ["name_length"]},
  {"what": "no letters", "name": "12345", "barcode": "8901234567890", "n": [420, 14, 48, 19], "key": "08901234567890", "want": ["name_length"]},
  {"what": "80 characters", "name": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "barcode": "8901234567890", "n": [420, 14, 48, 19], "key": "08901234567890", "want": []},
  {"what": "81 characters", "name": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "barcode": "8901234567890", "n": [420, 14, 48, 19], "key": "08901234567890", "want": ["name_length"]},
  {"what": "Hindi", "name": "\u092e\u0942\u0902\u0917\u092b\u0932\u0940 \u092c\u093e\u0930", "barcode": "8901234567890", "n": [420, 14, 48, 19], "key": "08901234567890", "want": []},
  {"what": "Turkish and Portuguese", "name": "F\u0131st\u0131kl\u0131 \u00e7ikolata, p\u00e3o de a\u00e7\u00facar", "barcode": "8901234567890", "n": [420, 14, 48, 19], "key": "08901234567890", "want": []},
  {"what": "percent and weights", "name": "Milk 3.5% fat, 2 x 500 ml", "barcode": "8901234567890", "n": [420, 14, 48, 19], "key": "08901234567890", "want": []},
  {"what": "a dot without a link", "name": "Dr.Oetker St. Michel no.7", "barcode": "8901234567890", "n": [420, 14, 48, 19], "key": "08901234567890", "want": []},
  {"what": "name: a web address", "name": "Bar www.shop", "barcode": "8901234567890", "n": [420, 14, 48, 19], "key": "08901234567890", "want": ["name_contact"]},
  {"what": "name: a link", "name": "Bar https://a.b", "barcode": "8901234567890", "n": [420, 14, 48, 19], "key": "08901234567890", "want": ["name_contact"]},
  {"what": "name: a bare domain", "name": "Best bars at fitbars.com", "barcode": "8901234567890", "n": [420, 14, 48, 19], "key": "08901234567890", "want": ["name_contact"]},
  {"what": "name: an Indian domain", "name": "fitbars.in bars", "barcode": "8901234567890", "n": [420, 14, 48, 19], "key": "08901234567890", "want": ["name_contact"]},
  {"what": "name: an email", "name": "bar me@x", "barcode": "8901234567890", "n": [420, 14, 48, 19], "key": "08901234567890", "want": ["name_contact"]},
  {"what": "name: a handle", "name": "Bar @fitcoach", "barcode": "8901234567890", "n": [420, 14, 48, 19], "key": "08901234567890", "want": ["name_contact"]},
  {"what": "name: a phone number", "name": "Bar 98765 43210", "barcode": "8901234567890", "n": [420, 14, 48, 19], "key": "08901234567890", "want": ["name_contact"]},
  {"what": "name: a phone number with a code", "name": "Bar +91 (987) 654-321", "barcode": "8901234567890", "n": [420, 14, 48, 19], "key": "08901234567890", "want": ["name_contact"]},
  {"what": "name: a phone number in Hindi digits", "name": "Bar \u096f\u096e\u096d\u096c\u096b\u096a\u0969\u0968\u0967\u0966", "barcode": "8901234567890", "n": [420, 14, 48, 19], "key": "08901234567890", "want": ["name_contact"]},
  {"what": "name: an app", "name": "Bar WhatsApp me", "barcode": "8901234567890", "n": [420, 14, 48, 19], "key": "08901234567890", "want": ["name_contact"]},
  {"what": "name: call me", "name": "Call me for bars", "barcode": "8901234567890", "n": [420, 14, 48, 19], "key": "08901234567890", "want": ["name_contact"]},
  {"what": "name: full-width letters", "name": "Bar \uff57\uff57\uff57\uff0e\uff53\uff48\uff4f\uff50", "barcode": "8901234567890", "n": [420, 14, 48, 19], "key": "08901234567890", "want": ["name_contact"]},
  {"what": "name: a hidden space inside a word", "name": "Bar whats\u200bapp", "barcode": "8901234567890", "n": [420, 14, 48, 19], "key": "08901234567890", "want": ["name_contact"]},
  {"what": "name: text turned around", "name": "Bar \u202egnp.exe", "barcode": "8901234567890", "n": [420, 14, 48, 19], "key": "08901234567890", "want": ["name_contact"]},
  {"what": "name: a line break", "name": "Bar\nnew", "barcode": "8901234567890", "n": [420, 14, 48, 19], "key": "08901234567890", "want": ["name_contact"]},
  {"what": "phone inside another word is fine", "name": "Saxophone gummies", "barcode": "8901234567890", "n": [420, 14, 48, 19], "key": "08901234567890", "want": []},
  {"what": "close to the shared one", "name": "Masala peanut bar", "barcode": "8901234567890", "n": [420, 14, 48, 19], "shared": [400, 14, 50, 18], "key": "08901234567890", "want": []},
  {"what": "calories over 20% off the shared one", "name": "Masala peanut bar", "barcode": "8901234567890", "n": [320, 14, 40, 10], "shared": [420, 14, 40, 10], "key": "08901234567890", "want": ["clash"]},
  {"what": "exactly 20% off is allowed", "name": "Masala peanut bar", "barcode": "8901234567890", "n": [400, 10, 80, 0], "shared": [400, 10, 64, 0], "key": "08901234567890", "want": []},
  {"what": "protein over 20% off", "name": "Masala peanut bar", "barcode": "8901234567890", "n": [420, 10, 52, 19], "shared": [420, 14, 50, 19], "key": "08901234567890", "want": ["clash"]},
  {"what": "fat over 20% off", "name": "Masala peanut bar", "barcode": "8901234567890", "n": [420, 14, 48, 19], "shared": [420, 14, 48, 25], "key": "08901234567890", "want": ["clash"]},
  {"what": "rounding is not a clash", "name": "Masala peanut bar", "barcode": "8901234567890", "n": [4, 0.1, 0.9, 0], "shared": [0, 0, 0, 0], "key": "08901234567890", "want": []},
  {"what": "two things at once", "name": "me@x bar", "barcode": "12345678", "n": [120, 14, 48, 19], "shared": [420, 14, 48, 19], "key": "00000012345678", "want": ["calories_mismatch", "barcode", "name_contact", "clash"]}
]$cases$::jsonb);
select is((select string_agg(x.c ->> 'what' || ': ' || x.got::text, '; ') from (
    select c, to_jsonb(private.community_food_reasons(
      jsonb_build_object('name', c ->> 'name', 'kcal', c #> '{n,0}', 'protein', c #> '{n,1}', 'carbs', c #> '{n,2}', 'fat', c #> '{n,3}'),
      c ->> 'barcode',
      case when c ? 'shared' then jsonb_build_object('kcal', c #> '{shared,0}', 'protein', c #> '{shared,1}', 'carbs', c #> '{shared,2}',
        'fat', c #> '{shared,3}') end)) as got from cases) x where x.got <> x.c -> 'want'), null, 'every check gives the listed answer');
select is((select string_agg(c ->> 'what', '; ') from cases where private.community_barcode_key(c ->> 'barcode') is distinct from c ->> 'key'),
  null, 'every barcode gets the listed key');
select is(private.community_barcode_key('1234567'), null, '7 digits have no key');

-- ---- Structure ----
select ok((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""'])
  and bool_and(not has_function_privilege('anon', p.oid, 'execute') and has_function_privilege('authenticated', p.oid, 'execute')
    and not has_function_privilege('service_role', p.oid, 'execute'))
  from pg_proc p where p.oid in ('public.save_shared_food(jsonb,boolean)'::regprocedure, 'public.report_community_food(uuid,text)'::regprocedure,
    'public.uses_community_food(uuid)'::regprocedure, 'public.admin_community_food_queue()'::regprocedure,
    'public.admin_decide_community_food(text,uuid,text,jsonb)'::regprocedure)),
  'public functions: security definer, empty search_path, signed-in only');
select ok((select count(*) = 9 and bool_and(p.proconfig @> array['search_path=""']
    and not has_function_privilege('anon', p.oid, 'execute') and not has_function_privilege('authenticated', p.oid, 'execute'))
  from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname like 'community\_%'
    and p.proname in ('community_barcode_check_ok', 'community_barcode_key', 'community_name_has_contact', 'community_name_length_ok',
      'community_numbers_apart', 'community_food_reasons', 'community_food_public_values', 'community_food_publish', 'community_food_source_changed')),
  'nobody calls the private helpers');
select ok((select count(*) = 3 and bool_and(c.relrowsecurity
    and not has_table_privilege('anon', c.oid, 'select,insert,update,delete')
    and not has_table_privilege('authenticated', c.oid, 'select,insert,update,delete')
    and not has_table_privilege('service_role', c.oid, 'select,insert,update,delete'))
  from pg_class c where c.relnamespace = 'private'::regnamespace and c.relkind = 'r' and c.relname like 'community\_food\_%'),
  'the private tables: RLS on, no grants');
select throws_ok($$insert into public.foods (kind, source_id, name, brand) values ('community', '08901234567890', 'x', 'b')$$, '23514', null,
  'a shared food cannot hold a brand');
select throws_ok(format($$insert into public.foods (kind, source_id, name, owner_id) values ('community', '08901234567890', 'x', %L)$$, :'a1'), '23514', null,
  'a shared food cannot hold an owner');
select ok((select count(*) = 4 from (values ('public.add_meal_items(uuid,jsonb)'), ('public.save_recipe(jsonb,jsonb)'),
    ('private.meal_plan_build_item(uuid,jsonb,boolean)'), ('public.recipe_food_names(uuid,uuid[])')) t (fn)
  where pg_get_functiondef(t.fn::regprocedure) like '%''community''%'), 'meals, recipes, plans and names take a shared food');

-- ---- Sharing ----
select tests.act_as_anon();
select throws_ok($$select public.save_shared_food('{}', true)$$, '42501', null, 'signed out: no sharing');
select tests.act_as(:'nobody');
select throws_ok(format($$select public.save_shared_food(pg_temp.food(%L, 'Bar', '8901234567890', 420, 14, 48, 19), true)$$, :'ws_a'), '42501', null,
  'no workspace: no sharing');
select tests.act_as(:'b1');
select throws_ok(format($$select public.save_shared_food(pg_temp.food(%L, 'Bar', '8901234567890', 420, 14, 48, 19), true)$$, :'ws_a'), '42501', null,
  'not into another workspace');

select tests.act_as(:'a1');
select is(public.save_shared_food(pg_temp.food(:'ws_a', 'Own bar', '4006381333931', 420, 14, 48, 19), false) ->> 'status', 'private', 'sharing off: private');
select is(pg_temp.shared_version('4006381333931'), null, 'sharing off: nothing is shared');
select is(public.save_shared_food(pg_temp.food(:'ws_a', 'Masala peanut bar', '8901234567890', 420, 14, 48, 19), true) - 'version_id',
  '{"status":"shared","reasons":[]}'::jsonb, 'a food that passes is shared');
select is((select brand from public.foods where kind = 'custom' and barcode = '8901234567890'), 'Secret brand', 'my own copy keeps its brand');
select throws_ok(format($$select public.save_shared_food(pg_temp.food(%L, 'Bar', null, 420, 14, 48, 19), true)$$, :'ws_a'), '22023', null, 'no barcode, no sharing');
select throws_ok(format($$select public.save_shared_food('{"workspace_id":"%s","delete":"true"}'::jsonb, true)$$, :'ws_a'), '22023', null, 'it does not delete');

-- What another workspace sees: the food, and nothing about who or where.
select tests.act_as(:'b1');
select is((select to_jsonb(f) - array['id', 'current_version_id', 'created_at'] from public.foods f where kind = 'community'),
  '{"kind":"community","source_id":"08901234567890","workspace_id":null,"owner_id":null,"owner_role":null,"name":"Masala peanut bar","brand":null,"deleted_at":null,"regions":null,"name_norm":null,"barcode":null}'::jsonb,
  'another workspace reads the name and barcode, no person, workspace or brand');
select is((select to_jsonb(v) - array['id', 'food_id', 'created_at'] from public.food_versions v where v.id = pg_temp.shared_version('8901234567890')),
  '{"name":"Masala peanut bar","brand":null,"kcal":420.0,"protein_g":14.00,"carbs_g":48.00,"fat_g":19.00,"fiber_g":3.00,"sugar_g":null,"sat_fat_g":null,"sodium_mg":null,"micros":{"calcium":10.00},"servings":[],"source_fetched_at":null,"license":null,"created_by":null}'::jsonb,
  'and the numbers: no author, serving or extra');
select ok((select f.created_at = date_trunc('day', f.created_at, 'UTC') and v.created_at = date_trunc('day', v.created_at, 'UTC')
  from public.foods f join public.food_versions v on v.id = f.current_version_id where f.kind = 'community'), 'the dates say the day only');
select is((select count(*)::int from public.foods where kind = 'custom'), 0, 'the writer''s own food stays out of sight');
select throws_ok($$update public.foods set name = 'x' where kind = 'community'$$, '42501', null, 'nobody edits a shared food directly');
select throws_ok($$insert into public.foods (kind, source_id, name) values ('community', '04006381333931', 'x')$$, '42501', null, 'or adds one directly');
select throws_ok($$select * from private.community_food_submissions$$, '42501', null, 'the waiting foods cannot be read');
select throws_ok($$select * from private.community_food_reports$$, '42501', null, 'the reports cannot be read');
select tests.act_as(:'nobody');
select is((select count(*)::int from public.foods where kind = 'community'), 1, 'a signed-in person reads shared foods like the other shared kinds');

-- The same barcode again, from the other workspace.
select tests.act_as(:'b1');
select is(public.save_shared_food(pg_temp.food(:'ws_b', 'Peanut bar', '08901234567890', 410, 14, 48, 18), true) ->> 'status', 'shared', 'nearly the same: thanks');
select is((select name from public.foods where kind = 'community'), 'Masala peanut bar', 'the first one stays');
select tests.act_as(:'b2');
select is(public.save_shared_food(pg_temp.food(:'ws_b', 'Other bar', '8901234567890', 250, 5, 40, 8), true) -> 'reasons', '["clash"]'::jsonb, 'numbers over 20% off wait');
select is((select v.kcal from public.food_versions v where v.id = pg_temp.shared_version('8901234567890')), 420.0, 'and change nothing for others');

-- Held: for the writer only.
select tests.act_as(:'a2');
select is(public.save_shared_food(pg_temp.food(:'ws_a', 'Wrong bar', '4006381333931', 120, 14, 48, 19), true) - 'version_id',
  '{"status":"held","reasons":["calories_mismatch"]}'::jsonb, 'numbers that do not add up wait');
select is((select count(*)::int from public.foods where kind = 'custom' and name = 'Wrong bar'), 1, 'the writer has the food at once');
select is(pg_temp.shared_version('4006381333931'), null, 'nobody else does');
select is(public.save_shared_food(pg_temp.food(:'ws_a', 'Call me 98765 43210', '5449000000996', 420, 14, 48, 19), true) -> 'reasons', '["name_contact"]'::jsonb, 'contact details wait');

-- A coach shares their own pantry food, not a client's and not another coach's.
select tests.act_as(:'coach_a');
select throws_ok(format($$select public.save_shared_food(pg_temp.food(%L, 'x', '8901234567890', 420, 14, 48, 19) || jsonb_build_object('id',
  (select id from public.foods where kind = 'custom' and name = 'Masala peanut bar')), true)$$, :'ws_a'), '42501', null, 'a coach cannot share a client''s food');

-- Fixing it: same food, right numbers.
select tests.act_as(:'a2');
select is(public.save_shared_food(pg_temp.food(:'ws_a', 'Right bar', '4006381333931', 420, 14, 48, 19)
  || jsonb_build_object('id', (select id from public.foods where name = 'Wrong bar')), true) ->> 'status', 'shared', 'corrected: shared');
reset role;
select is((select count(*)::int from private.community_food_submissions where contributor_id = :'a2'), 1, 'and no longer waiting (the other one is)');
-- Turned off, edited without sharing, or deleted: out of the queue. What waits is what the writer last chose to share.
create function pg_temp.waiting(p_barcode text) returns int language sql as $$
  select count(*)::int from private.community_food_submissions where barcode = lpad(p_barcode, 14, '0');
$$;
select tests.act_as(:'a2');
select lives_ok(format($$select public.save_custom_food(pg_temp.food(%L, 'Call me 98765 43210', '5449000000996', 420, 14, 48, 19)
  || jsonb_build_object('id', (select id from public.foods where kind = 'custom' and barcode = '5449000000996')))$$, :'ws_a'), 'saved again with nothing changed');
reset role;
select is(pg_temp.waiting('5449000000996'), 1, 'the copy is still right, so it waits');
select tests.act_as(:'a2');
select lives_ok(format($$select public.save_custom_food(pg_temp.food(%L, 'Call me 98765 43210', '5449000000996', 400, 14, 48, 19)
  || jsonb_build_object('id', (select id from public.foods where kind = 'custom' and barcode = '5449000000996')))$$, :'ws_a'), 'an ordinary edit, not shared');
reset role;
select is(pg_temp.waiting('5449000000996'), 0, 'the old copy leaves the queue');
select tests.act_as(:'a2');
select is(public.save_shared_food(pg_temp.food(:'ws_a', 'Call me 98765 43210', '5449000000996', 420, 14, 48, 19)
  || jsonb_build_object('id', (select id from public.foods where kind = 'custom' and barcode = '5449000000996')), true) ->> 'status', 'held', 'an edit that is shared waits again');
select is(public.save_shared_food(pg_temp.food(:'ws_a', 'Call me 98765 43210', '5449000000996', 420, 14, 48, 19)
  || jsonb_build_object('id', (select id from public.foods where kind = 'custom' and barcode = '5449000000996')), false) ->> 'status', 'private', 'turned off again');
reset role;
select is((select count(*)::int from private.community_food_submissions where contributor_id = :'a2'), 0, 'taken back');
select tests.act_as(:'b2');
select lives_ok(format($$select public.save_custom_food(jsonb_build_object('workspace_id', %L::text, 'id', (select id from public.foods where name = 'Other bar'), 'delete', 'true'))$$, :'ws_b'),
  'an older app deletes the food');
reset role;
select is((select count(*)::int from private.community_food_submissions), 0, 'and its waiting copy goes');

-- ---- Using it ----
select tests.act_as(:'b1');
select set_config('app.v', pg_temp.shared_version('8901234567890')::text, true);
insert into public.scanned_foods (user_id, food_id) select :'b1', food_id from public.food_versions where id = current_setting('app.v')::uuid;
insert into public.food_favourites (user_id, food_id, serving_label, quantity) select :'b1', food_id, '100 g', 1 from public.food_versions where id = current_setting('app.v')::uuid;
select is((select count(*)::int from public.scanned_foods), 1, 'a shared food can be kept');
reset role;
insert into public.meals (id, workspace_id, client_id, eaten_on, eaten_at, name, calories)
values ('00000000-0000-4000-8000-00000000cf01', :'ws_b', :'b1', current_date, now(), 'Breakfast', 999);
select tests.act_as(:'b1');
select lives_ok(format($$select public.add_meal_items('00000000-0000-4000-8000-00000000cf01', '[{"food_version_id":"%s","serving_label":"g","quantity":40}]'::jsonb)$$, current_setting('app.v')),
  'a client logs it');
select is((select kcal::int from public.meal_items where meal_id = '00000000-0000-4000-8000-00000000cf01'), 168, '40 g is 168 kcal');

-- A coach's recipe form reads its short name while it is shared, and not once it is hidden.
select tests.act_as(:'coach_b');
select is((select array_agg(short_name) from public.recipe_food_names(:'ws_b', array[current_setting('app.v')::uuid])), array['Masala peanut bar'], 'a coach reads its name');

-- ---- Reports ----
select tests.act_as_anon();
select throws_ok(format($$select public.report_community_food(%L, 'numbers')$$, current_setting('app.v')), '42501', null, 'signed out: no reports');
select tests.act_as(:'nobody');
select throws_ok(format($$select public.report_community_food(%L, 'numbers')$$, current_setting('app.v')), '42501', null, 'no workspace: no reports');
select tests.act_as(:'b1');
select throws_ok(format($$select public.report_community_food(%L, 'because')$$, current_setting('app.v')), '22023', null, 'only the four reasons');
select lives_ok(format($$select public.report_community_food(%L, 'numbers')$$, current_setting('app.v')), 'first report');
select lives_ok(format($$select public.report_community_food(%L, 'other')$$, current_setting('app.v')), 'again: same answer');
select lives_ok(format($$select public.report_community_food(%L, 'other')$$, current_setting('app.v')), 'and again');
select isnt(pg_temp.shared_version('8901234567890'), null, 'one person three times does not hide it');
select lives_ok($$select public.report_community_food('00000000-0000-4000-8000-000000000001', 'other')$$, 'an unknown food: same answer');
select tests.act_as(:'b2');
select lives_ok(format($$select public.report_community_food(%L, 'rude_spam')$$, current_setting('app.v')), 'second person');
select isnt(pg_temp.shared_version('8901234567890'), null, 'two do not hide it');
select tests.act_as(:'a2');
select lives_ok(format($$select public.report_community_food(%L, 'numbers')$$, current_setting('app.v')), 'third person');
select is((select count(*)::int from public.foods where kind = 'community' and source_id = '08901234567890'), 0, 'three hide it');
select is((select count(*)::int from public.food_versions where id = current_setting('app.v')::uuid), 0, 'its numbers too');
select tests.act_as(:'a1');
select is((select count(*)::int from public.foods where name = 'Masala peanut bar'), 1, 'the writer keeps their own');
select tests.act_as(:'b1');
select is((select count(*)::int from public.food_versions where id = current_setting('app.v')::uuid), 1, 'someone who logged it still reads their own meal''s food');
select throws_ok(format($$select public.add_meal_items('00000000-0000-4000-8000-00000000cf01', '[{"food_version_id":"%s","serving_label":"g","quantity":40}]'::jsonb)$$, current_setting('app.v')),
  null, null, 'but cannot log it again');
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.recipe_food_names(:'ws_b', array[current_setting('app.v')::uuid])), 0, 'and no coach reads its name');
select is(public.save_shared_food(pg_temp.food(:'ws_b', 'Peanut bar', '8901234567890', 420, 14, 48, 19), true) -> 'reasons', '["reported_before"]'::jsonb,
  'sharing a hidden barcode again waits');

-- ---- The queue ----
select tests.act_as(:'coach_a');
select throws_ok($$select public.admin_community_food_queue()$$, '42501', 'admin: not authorised', 'a coach cannot open the queue');
select throws_ok($$select public.admin_decide_community_food('held', gen_random_uuid(), 'approve')$$, '42501', 'admin: not authorised', 'or decide');
select tests.act_as_aal(:'ro', 'aal2');
select throws_ok($$select public.admin_community_food_queue()$$, '42501', 'admin: not authorised', 'nor can a read-only admin');
select tests.act_as_aal(:'helper', 'aal1');
select throws_ok($$select public.admin_community_food_queue()$$, '42501', 'admin: not authorised', 'nor a helper without the second step');
select tests.act_as_aal(:'helper', 'aal2');
select is(public.admin_community_food_queue() ->> 'total', '2', 'the helper sees both');
select is((select i -> 'reports' from jsonb_array_elements(public.admin_community_food_queue() -> 'items') i where i ->> 'kind' = 'hidden'),
  '{"numbers":2,"rude_spam":1}'::jsonb, 'how many people said what');
select ok((select public.admin_community_food_queue()::text !~ (:'a1' || '|' || :'a2' || '|' || :'b1' || '|' || :'b2' || '|' || :'coach_b' || '|' || :'ws_a' || '|' || :'ws_b' || '|Secret')),
  'never who');
select set_config('app.held', (select i ->> 'id' from jsonb_array_elements(public.admin_community_food_queue() -> 'items') i where i ->> 'kind' = 'held'), true);
select set_config('app.hidden', (select i ->> 'id' from jsonb_array_elements(public.admin_community_food_queue() -> 'items') i where i ->> 'kind' = 'hidden'), true);
select throws_ok(format($$select public.admin_decide_community_food('hidden', %L, 'fix')$$, current_setting('app.hidden')), '22023', null, 'a fix needs the food');
select throws_ok(format($$select public.admin_decide_community_food('hidden', %L, 'fix', '{"name":"me@x.com","kcal":420,"protein":14,"carbs":48,"fat":19}')$$, current_setting('app.hidden')),
  '22023', 'admin: the name cannot have a link or contact details', 'a fix cannot add contact details');
select throws_ok(format($$select public.admin_decide_community_food('hidden', %L, 'fix', '{"name":"Bar","kcal":950,"protein":14,"carbs":48,"fat":19}')$$, current_setting('app.hidden')),
  '22023', 'admin: calories cannot be over 900 per 100 g', 'or impossible numbers');
select lives_ok(format($$select public.admin_decide_community_food('hidden', %L, 'approve')$$, current_setting('app.hidden')), 'approve a hidden food');
select throws_ok(format($$select public.admin_decide_community_food('hidden', %L, 'approve')$$, current_setting('app.hidden')), 'P0002', 'admin: that food is no longer waiting', 'only once');
select tests.act_as(:'b2');
select lives_ok(format($$select public.report_community_food(%L, 'numbers')$$, current_setting('app.v')), 'an earlier reporter reports again');
select tests.act_as(:'coach_a');
select isnt(pg_temp.shared_version('8901234567890'), null, 'everyone finds it again, and that report does not count');
select tests.act_as_aal(:'owner', 'aal2');
select lives_ok(format($$select public.admin_decide_community_food('held', %L, 'fix', '{"name":"Fixed bar","kcal":400,"protein":14,"carbs":50,"fat":16}')$$, current_setting('app.held')), 'fix a waiting food');
select tests.act_as(:'a1');
select is((select array[f.name, v.name, v.kcal::text, v.fiber_g::text] from public.foods f join public.food_versions v on v.id = f.current_version_id where f.kind = 'community' and f.source_id = '08901234567890'),
  array['Fixed bar', 'Fixed bar', '400.0', '3.00'], 'the fixed food is what people find');
select tests.act_as(:'coach_b');
select is((select name from public.foods where kind = 'custom' and barcode = '8901234567890' and owner_role = 'coach'), 'Peanut bar', 'the writer''s own food is not changed');

-- Delete: a hidden one stays gone, and a new share of it waits.
reset role;
select set_config('app.f2', (select id::text from public.foods where kind = 'community' and source_id = '04006381333931'), true);
update private.community_food_state set hidden_at = now() where food_id = current_setting('app.f2')::uuid;
update public.foods set deleted_at = now() where id = current_setting('app.f2')::uuid;
select tests.act_as_aal(:'helper', 'aal2');
select lives_ok(format($$select public.admin_decide_community_food('hidden', %L, 'delete')$$, current_setting('app.f2')), 'delete a hidden food');
select is(public.admin_community_food_queue() ->> 'total', '0', 'the queue is empty');
select tests.act_as(:'b1');
select is(pg_temp.shared_version('4006381333931'), null, 'nobody finds it');
select is(public.save_shared_food(pg_temp.food(:'ws_b', 'Right bar', '4006381333931', 420, 14, 48, 19), true) -> 'reasons', '["reported_before"]'::jsonb, 'shared again: it waits');
select tests.act_as_aal(:'helper', 'aal2');
select lives_ok($$select public.admin_decide_community_food('held', (public.admin_community_food_queue() #>> '{items,0,id}')::uuid, 'approve')$$, 'approve a waiting food');
select tests.act_as(:'a1');
select isnt(pg_temp.shared_version('4006381333931'), null, 'now it is found');
reset role;
select is((select array_agg(action order by action) from public.admin_audit_log where action like '%_shared_food'),
  array['approve_shared_food', 'approve_shared_food', 'delete_shared_food', 'fix_shared_food'], 'every decision is written down');

-- ---- What a report counts for ----
-- app.v is the version before 'Fixed bar': a screen opened before the correction still holds it.
select tests.act_as(:'r1');
select public.report_community_food(current_setting('app.v')::uuid, 'numbers');
select tests.act_as(:'r2');
select public.report_community_food(current_setting('app.v')::uuid, 'numbers');
select tests.act_as(:'r3');
select public.report_community_food(current_setting('app.v')::uuid, 'numbers');
select isnt(pg_temp.shared_version('8901234567890'), null, 'reports of the numbers before a correction do not hide the corrected food');
reset role;
select is((select count(*)::int from private.community_food_reports r join public.foods f on f.id = r.food_id where f.source_id = '08901234567890'), 0,
  'and are not kept, so the same people can report the new numbers');
select set_config('app.v2', (select current_version_id::text from public.foods where kind = 'community' and source_id = '08901234567890'), true);
-- Two reporters delete their accounts: only the reports that are left count.
select tests.act_as(:'r1');
select public.report_community_food(current_setting('app.v2')::uuid, 'numbers');
select tests.act_as(:'r2');
select public.report_community_food(current_setting('app.v2')::uuid, 'numbers');
reset role;
delete from auth.users where id in (:'r1', :'r2');
select tests.act_as(:'r3');
select public.report_community_food(current_setting('app.v2')::uuid, 'numbers');
select isnt(pg_temp.shared_version('8901234567890'), null, 'a deleted account''s report no longer counts');
select tests.act_as(:'r4');
select public.report_community_food(current_setting('app.v2')::uuid, 'rude_spam');
select isnt(pg_temp.shared_version('8901234567890'), null, 'two left do not hide it');
select tests.act_as(:'r5');
select public.report_community_food(current_setting('app.v2')::uuid, 'rude_spam');
select is(pg_temp.shared_version('8901234567890'), null, 'three that are left do');
select tests.act_as_aal(:'helper', 'aal2');
select is((select i -> 'reports' from jsonb_array_elements(public.admin_community_food_queue() -> 'items') i where i ->> 'barcode' = '08901234567890'),
  '{"numbers":1,"rude_spam":2}'::jsonb, 'the queue counts the reports that are left');
-- Approved: those reports are answered. They do not count or show again, and the same people cannot report it again.
select lives_ok($$select public.admin_decide_community_food('hidden', (select (i ->> 'id')::uuid from jsonb_array_elements(public.admin_community_food_queue() -> 'items') i where i ->> 'barcode' = '08901234567890'), 'approve')$$, 'approve it');
select tests.act_as(:'r6');
select public.report_community_food(current_setting('app.v2')::uuid, 'numbers');
select tests.act_as(:'b1');
select public.report_community_food(current_setting('app.v2')::uuid, 'numbers');
select tests.act_as(:'r4');
select public.report_community_food(current_setting('app.v2')::uuid, 'rude_spam');
select isnt(pg_temp.shared_version('8901234567890'), null, 'answered reports do not count towards hiding it again');
select tests.act_as(:'b2');
select public.report_community_food(current_setting('app.v2')::uuid, 'other');
select is(pg_temp.shared_version('8901234567890'), null, 'three new people do');
select tests.act_as_aal(:'helper', 'aal2');
select is((select i -> 'reports' from jsonb_array_elements(public.admin_community_food_queue() -> 'items') i where i ->> 'barcode' = '08901234567890'),
  '{"numbers":2,"other":1}'::jsonb, 'and the queue shows only the new reports');
reset role;

-- ---- Limits ----
select private.rate_take('share_food:' || :'a1', interval '1 day', 20) from generate_series(1, 20);
select private.rate_take('report_food:' || :'a1', interval '1 day', 20) from generate_series(1, 20);
select tests.act_as(:'a1');
select throws_ok(format($$select public.save_shared_food(pg_temp.food(%L, 'Bar 21', '7351353', 420, 14, 48, 19) || '{"barcode":"73513537"}', true)$$, :'ws_a'), 'PT429', null, '20 shares a day');
select is((select count(*)::int from public.foods where name = 'Bar 21'), 0, 'nothing is half saved');
select is(public.save_shared_food(pg_temp.food(:'ws_a', 'Bar 21', '73513537', 420, 14, 48, 19), false) ->> 'status', 'private', 'saving for myself still works');
select throws_ok(format($$select public.report_community_food(%L, 'numbers')$$, current_setting('app.v')), 'PT429', null, '20 reports a day');

-- ---- A deleted account ----
select tests.act_as(:'a2');
select is(public.save_shared_food(pg_temp.food(:'ws_a', 'Waiting bar', '73513537', 100, 14, 48, 19), true) ->> 'status', 'held', 'a food waits');
reset role;
insert into private.community_food_reports (food_id, reporter_id, reason) values (current_setting('app.f2')::uuid, :'a2', 'other');
select set_config('app.live', (select count(*)::text from public.foods where kind = 'community' and deleted_at is null), true);
delete from auth.users where id = :'a2';
select is((select count(*)::int from private.community_food_submissions where contributor_id = :'a2')
  + (select count(*)::int from private.community_food_reports where reporter_id = :'a2'), 0, 'its waiting foods and reports go with it');
select is((select count(*)::text from public.foods where kind = 'community' and deleted_at is null), current_setting('app.live'), 'shared foods stay, linked to nobody');

select * from finish();
rollback;
