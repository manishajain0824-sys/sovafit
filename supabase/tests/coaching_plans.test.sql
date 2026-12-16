begin;
select plan(53);

-- Fixtures (as postgres)
select tests.create_user('cp-owner-a@t.local', 'Owner A') as owner_a \gset
select tests.create_user('cp-staff-a@t.local', 'Staff A') as staff_a \gset
select tests.create_user('cp-client-a@t.local', 'Client A') as client_a \gset
select tests.create_user('cp-owner-b@t.local', 'Owner B') as owner_b \gset
select tests.create_workspace('Plans A', :'owner_a') as ws_a \gset
select tests.create_workspace('Plans B', :'owner_b') as ws_b \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws_a', :'staff_a', 'staff');
select tests.add_client(:'ws_a', :'client_a');
select gen_random_uuid() as pk1, gen_random_uuid() as pk2, gen_random_uuid() as pk3, gen_random_uuid() as o1,
  gen_random_uuid() as o2, gen_random_uuid() as f1, gen_random_uuid() as f2, gen_random_uuid() as f3,
  gen_random_uuid() as bpk, gen_random_uuid() as bo, gen_random_uuid() as logo \gset

-- A valid doc for workspace A (2 packages, 2 options)
select jsonb_build_object(
  'presentation', jsonb_build_object('brand_name', 'Coach A', 'headline', 'Train · Eat · Progress', 'accent', 'pine',
    'contact_url', 'https://example.com/book', 'currency', 'USD'),
  'packages', jsonb_build_array(
    jsonb_build_object('id', :'pk1', 'name', 'Essential', 'icon_key', 'dumbbell', 'emphasis', 'quiet', 'features',
      jsonb_build_array(jsonb_build_object('id', :'f1', 'title', 'Weekly plan', 'icon_key', 'calendar'),
        jsonb_build_object('id', :'f2', 'title', 'Chat support', 'description', 'Mon-Fri', 'icon_key', 'chat'))),
    jsonb_build_object('id', :'pk2', 'name', 'Elite', 'icon_key', 'star', 'emphasis', 'glow', 'features', '[]'::jsonb)),
  'options', jsonb_build_array(jsonb_build_object('id', :'o1', 'code', '1:1', 'label', 'Private Coaching', 'people', 1),
    jsonb_build_object('id', :'o2', 'code', '1:2', 'label', 'Shared Coaching', 'people', 2)),
  'prices', jsonb_build_array(
    jsonb_build_object('package_id', :'pk1', 'option_id', :'o1', 'sessions_per_week', 1, 'price_cents', 6000),
    jsonb_build_object('package_id', :'pk2', 'option_id', :'o1', 'sessions_per_week', 1, 'price_cents', 8000),
    jsonb_build_object('package_id', :'pk2', 'option_id', :'o1', 'sessions_per_week', 2, 'price_cents', 7500))
) as doc_a \gset
-- A valid doc for workspace B
select jsonb_build_object(
  'presentation', jsonb_build_object('brand_name', 'Coach B'),
  'packages', jsonb_build_array(jsonb_build_object('id', :'bpk', 'name', 'Solo', 'icon_key', 'star')),
  'options', jsonb_build_array(jsonb_build_object('id', :'bo', 'code', '1:1', 'label', 'Private')),
  'prices', '[]'::jsonb) as doc_b \gset

-- Structure
select ok((select bool_and(c.relrowsecurity) from pg_class c where c.oid in ('public.coaching_presentations'::regclass,
  'public.coaching_packages'::regclass, 'public.coaching_features'::regclass, 'public.coaching_training_options'::regclass,
  'public.coaching_prices'::regclass)), 'RLS is enabled on all five tables');
select ok(not has_table_privilege('anon', 'public.coaching_packages', 'select')
  and not has_function_privilege('anon', 'public.save_coaching_presentation(uuid,integer,jsonb)', 'execute'),
  'anon has no table or RPC access');
select ok(not has_table_privilege('authenticated', 'public.coaching_presentations', 'insert')
  and not has_table_privilege('authenticated', 'public.coaching_prices', 'update')
  and not has_table_privilege('authenticated', 'public.coaching_features', 'delete'),
  'signed-in users cannot write the tables directly');
select is((select public from storage.buckets where id = 'coaching-logos'), false, 'coaching-logos is private');
select is((select file_size_limit from storage.buckets where id = 'coaching-logos'), 1048576::bigint, 'logos are at most 1 MB');
select is((select allowed_mime_types from storage.buckets where id = 'coaching-logos'), array['image/webp', 'image/jpeg'],
  'logos are WebP or JPEG only');

-- Owner A creates
select tests.act_as(:'owner_a');
select throws_ok(format($$select public.save_coaching_presentation(%L, 3, %L)$$, :'ws_a', :'doc_a'), '40001', null,
  'creating needs revision 0');
select is(public.save_coaching_presentation(:'ws_a', 0, :'doc_a'::jsonb), 1, 'owner A creates the presentation (revision 1)');
select is((select count(*)::int from public.coaching_packages), 2, 'two packages');
select is((select count(*)::int from public.coaching_features), 2, 'two features');
select is((select count(*)::int from public.coaching_prices), 3, 'three prices');
select is((select position from public.coaching_packages where id = :'pk2'), 1::smallint, 'position follows array order');
select is((select accent from public.coaching_presentations where workspace_id = :'ws_a'), 'pine', 'accent saved');
select throws_ok(format($$insert into public.coaching_presentations (workspace_id) values (%L)$$, :'ws_a'), '42501', null,
  'no direct insert');
select throws_ok(format($$update public.coaching_packages set name = 'x' where id = %L$$, :'pk1'), '42501', null,
  'no direct update');

-- Concurrency: a second device saving from the old revision is refused
select throws_ok(format($$select public.save_coaching_presentation(%L, 0, %L)$$, :'ws_a', :'doc_a'), '40001', null,
  'revision 0 is stale once a presentation exists');
select jsonb_set(:'doc_a'::jsonb, '{presentation,headline}', '"Edited on device 1"') as doc_a2 \gset
select is(public.save_coaching_presentation(:'ws_a', 1, :'doc_a2'::jsonb), 2, 'save at revision 1 gives revision 2');
select throws_ok(format($$select public.save_coaching_presentation(%L, 1, %L)$$, :'ws_a', :'doc_a2'), '40001', null,
  'a second save from revision 1 is refused (optimistic lock)');
select is((select headline from public.coaching_presentations where workspace_id = :'ws_a'), 'Edited on device 1',
  'the refused save changed nothing');

-- Replace: drop a feature and a package, reorder, re-price (all in one save)
select jsonb_build_object(
  'presentation', jsonb_build_object('brand_name', 'Coach A'),
  'packages', jsonb_build_array(
    jsonb_build_object('id', :'pk3', 'name', 'Complete', 'icon_key', 'star', 'features', jsonb_build_array(
      jsonb_build_object('id', :'f2', 'title', 'Chat support', 'icon_key', 'chat'))),
    jsonb_build_object('id', :'pk1', 'name', 'Essential', 'icon_key', 'dumbbell')),
  'options', jsonb_build_array(jsonb_build_object('id', :'o1', 'code', '1:1', 'label', 'Private Coaching')),
  'prices', jsonb_build_array(
    jsonb_build_object('package_id', :'pk3', 'option_id', :'o1', 'sessions_per_week', 1, 'price_cents', 7000))) as doc_a3 \gset
select is(public.save_coaching_presentation(:'ws_a', 2, :'doc_a3'::jsonb), 3, 'a full replace saves');
select is((select array_agg(id order by position) from public.coaching_packages), array[:'pk3', :'pk1']::uuid[],
  'packages reordered, Elite removed');
select is((select package_id from public.coaching_features where id = :'f2'), :'pk3'::uuid, 'a feature moved to another package');
select is((select count(*)::int from public.coaching_features), 1, 'the dropped feature is gone');
select is((select count(*)::int from public.coaching_training_options), 1, 'the dropped option is gone');
select is((select count(*)::int from public.coaching_prices), 1, 'prices replaced');

-- Constraints and validation
select throws_ok(format($$select public.save_coaching_presentation(%L, 3, %L)$$, :'ws_a',
  jsonb_set(:'doc_a3'::jsonb, '{packages,0,name}', to_jsonb(repeat('x', 41)))), '23514', null, 'a package name over 40 is refused');
select throws_ok(format($$select public.save_coaching_presentation(%L, 3, %L)$$, :'ws_a',
  jsonb_set(:'doc_a3'::jsonb, '{presentation,contact_url}', '"javascript:alert(1)"')), '23514', null,
  'a javascript: contact link is refused');
select throws_ok(format($$select public.save_coaching_presentation(%L, 3, %L)$$, :'ws_a',
  jsonb_set(:'doc_a3'::jsonb, '{presentation,headline}', to_jsonb('a' || chr(8238) || 'b'))), '23514', null,
  'a bidi override character is refused');
select throws_ok(format($$select public.save_coaching_presentation(%L, 3, %L)$$, :'ws_a',
  jsonb_set(:'doc_a3'::jsonb, '{presentation,accent}', '"neon"')), '23514', null, 'an unknown accent is refused');
select throws_ok(format($$select public.save_coaching_presentation(%L, 3, %L)$$, :'ws_a',
  jsonb_set(:'doc_a3'::jsonb, '{prices,0,price_cents}', '10000001')), '23514', null, 'a price over 100,000 is refused');
select throws_ok(format($$select public.save_coaching_presentation(%L, 3, %L)$$, :'ws_a',
  jsonb_set(:'doc_a3'::jsonb, '{packages,0,icon_key}', '"Bad Icon"')), '23514', null, 'a bad icon key is refused');
select throws_ok(format($$select public.save_coaching_presentation(%L, 3, %L)$$, :'ws_a',
  jsonb_set(:'doc_a3'::jsonb, '{presentation,logo_path}', to_jsonb(:'ws_b' || '/' || :'logo' || '.webp'))), '23514', null,
  'a logo in another workspace''s folder is refused');
select throws_ok(format($$select public.save_coaching_presentation(%L, 3, %L)$$, :'ws_a',
  jsonb_set(:'doc_a3'::jsonb, '{packages}', '[]')), '22023', null, 'zero packages are refused');
select throws_ok(format($$select public.save_coaching_presentation(%L, 3, %L)$$, :'ws_a',
  jsonb_set(:'doc_a3'::jsonb, '{prices,0,option_id}', to_jsonb(gen_random_uuid()))), '22023', null,
  'a price pointing outside the document is refused');
select throws_ok(format($$select public.save_coaching_presentation(%L, 3, %L)$$, :'ws_a',
  jsonb_set(:'doc_a3'::jsonb, '{packages,0,features}', (select jsonb_agg(jsonb_build_object('id', gen_random_uuid(),
    'title', 'f', 'icon_key', 'x')) from generate_series(1, 21)))), '22023', null, '21 features in a package are refused');
select throws_ok(format($$select public.save_coaching_presentation(%L, 3, %L)$$, :'ws_a',
  jsonb_set(:'doc_a3'::jsonb, '{packages,1,id}', to_jsonb(:'pk3'::text))), '22023', null, 'duplicate ids are refused');
select is((select revision from public.coaching_presentations where workspace_id = :'ws_a'), 3, 'refused saves left the revision alone');

-- Staff of A can read and save
select tests.act_as(:'staff_a');
select is((select count(*)::int from public.coaching_packages), 2, 'staff of A reads the packages');
select is(public.save_coaching_presentation(:'ws_a', 3, :'doc_a3'::jsonb), 4, 'staff of A can save');

-- Cross-workspace denial
select tests.act_as(:'owner_b');
select is((select count(*)::int from public.coaching_presentations), 0, 'coach B sees none of A''s presentation');
select is((select count(*)::int from public.coaching_prices) + (select count(*)::int from public.coaching_features), 0,
  'coach B sees none of A''s features or prices');
select throws_ok(format($$select public.save_coaching_presentation(%L, 4, %L)$$, :'ws_a', :'doc_a3'), '42501', null,
  'coach B cannot save into workspace A');
select is(public.save_coaching_presentation(:'ws_b', 0, :'doc_b'::jsonb), 1, 'coach B creates their own');
select throws_ok(format($$select public.save_coaching_presentation(%L, 1, %L)$$, :'ws_b', :'doc_a3'), '42501', null,
  'coach B cannot reuse A''s row ids in B''s save');

-- Clients and anon
select tests.act_as(:'client_a');
select is((select count(*)::int from public.coaching_presentations), 0, 'a client reads nothing');
select throws_ok(format($$select public.save_coaching_presentation(%L, 4, %L)$$, :'ws_a', :'doc_a3'), '42501', null,
  'a client cannot save');
select tests.act_as_anon();
select throws_ok($$select count(*) from public.coaching_presentations$$, '42501', null, 'anon cannot read');
select throws_ok(format($$select public.save_coaching_presentation(%L, 4, %L)$$, :'ws_a', :'doc_a3'), '42501', null,
  'anon cannot save');

-- Storage
select tests.act_as(:'owner_a');
select lives_ok(format($$insert into storage.objects (bucket_id, name) values ('coaching-logos', %L)$$, :'ws_a' || '/' || :'logo' || '.webp'),
  'a coach uploads a logo to their folder');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('coaching-logos', %L)$$, :'ws_b' || '/' || :'logo' || '.webp'),
  '42501', null, 'a coach cannot upload into another workspace''s folder');
select tests.act_as(:'staff_a');
select is((select count(*)::int from storage.objects where bucket_id = 'coaching-logos'), 1, 'staff of A reads the logo');
select tests.act_as(:'client_a');
select is((select count(*)::int from storage.objects where bucket_id = 'coaching-logos'), 0, 'a client cannot read the logo');
select tests.act_as(:'owner_b');
select is((select count(*)::int from storage.objects where bucket_id = 'coaching-logos'), 0, 'coach B cannot read A''s logo');

select * from finish();
rollback;
