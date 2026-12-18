begin;
select plan(7);

-- recipe_photo_files_to_prune (20261218680000): unsaved or replaced recipe photos older than 1 day are listed; the
-- current photo and its thumbnail, and anything newer than a day, never are. Only the service role can list them.
-- The size and type limit is the bucket's (Storage API enforces it; the config is asserted here).
select tests.create_user('rpp-coach@t.local', 'Coach') as coach \gset
select tests.create_workspace('RPP', :'coach') as ws \gset
select gen_random_uuid() as r1, gen_random_uuid() as p_cur, gen_random_uuid() as p_old, gen_random_uuid() as r_gone,
  gen_random_uuid() as p_new \gset

select is((select row(public, file_size_limit, allowed_mime_types)::text from storage.buckets where id = 'recipe-photos'),
  row(false, 204800::bigint, array['image/webp', 'image/jpeg'])::text, 'recipe-photos is private, 200 KB max, WebP and JPEG only');
select ok(not has_function_privilege('authenticated', 'public.recipe_photo_files_to_prune(integer)', 'execute')
  and not has_function_privilege('anon', 'public.recipe_photo_files_to_prune(integer)', 'execute')
  and has_function_privilege('service_role', 'public.recipe_photo_files_to_prune(integer)', 'execute'),
  'only the service role lists recipe photos to prune');

insert into public.recipes (id, workspace_id, owner_id, owner_role, name, yield_servings, photo_path, photo_thumb_path, photo_width, photo_height)
values (:'r1', :'ws', :'coach', 'coach', 'RPP recipe', 2,
  :'ws' || '/' || :'r1' || '-' || :'p_cur' || '.webp', :'ws' || '/' || :'r1' || '-' || :'p_cur' || '-thumb.webp', 100, 100);
insert into storage.objects (bucket_id, name) values
  ('recipe-photos', :'ws' || '/' || :'r1' || '-' || :'p_cur' || '.webp'),
  ('recipe-photos', :'ws' || '/' || :'r1' || '-' || :'p_cur' || '-thumb.webp'),
  ('recipe-photos', :'ws' || '/' || :'r1' || '-' || :'p_old' || '.webp'),
  ('recipe-photos', :'ws' || '/' || :'r1' || '-' || :'p_old' || '-thumb.webp'),
  ('recipe-photos', :'ws' || '/' || :'r_gone' || '-' || :'p_old' || '.jpg'),
  ('recipe-photos', :'ws' || '/' || :'r_gone' || '-' || :'p_old' || '-thumb.jpg'),
  ('recipe-photos', :'ws' || '/' || :'r_gone' || '-' || :'p_new' || '.webp');
update storage.objects set created_at = now() - interval '2 days'
  where bucket_id = 'recipe-photos' and name not like '%' || :'p_new' || '%';

set local role service_role;
select is((select count(*)::int from public.recipe_photo_files_to_prune(1000)), 4,
  'a replaced photo and an upload never saved (with thumbnails) are listed');
select is((select count(*)::int from public.recipe_photo_files_to_prune(1000) x where x like '%' || :'p_cur' || '%'), 0,
  'the current photo and its thumbnail are never listed');
select is((select count(*)::int from public.recipe_photo_files_to_prune(1000) x where x like '%' || :'p_new' || '%'), 0,
  'an upload under a day old is not listed yet');
select is((select count(*)::int from public.recipe_photo_files_to_prune(1)), 1, 'the limit applies');
reset role;

select tests.act_as(:'coach');
select throws_ok($$select public.recipe_photo_files_to_prune(10)$$, '42501', null, 'a coach cannot list files to prune');
select * from finish();
rollback;
