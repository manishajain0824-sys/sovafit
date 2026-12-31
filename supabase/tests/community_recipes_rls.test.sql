begin;
select plan(95);

-- Sharing a client's recipe with the community (20261230700000_community_recipes.sql). The group reads a frozen copy in
-- community_recipes, never the recipe itself. Workspace A: coach A, clients A1 (sharer), A2, A3 (daily cap).
-- Workspace B: coach B, client B1.
select tests.create_user('cr-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('cr-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('cr-a2@t.local', 'Client A2') as a2 \gset
select tests.create_user('cr-a3@t.local', 'Client A3') as a3 \gset
select tests.create_user('cr-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('cr-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('CR A', :'coach_a') as ws_a \gset
select tests.create_workspace('CR B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_a', :'a3');
select tests.add_client(:'ws_b', :'b1');
select id as comm_a from public.communities where workspace_id = :'ws_a' and is_default \gset
select gen_random_uuid() as r1, gen_random_uuid() as r2, gen_random_uuid() as ph1, gen_random_uuid() as ph1b,
  gen_random_uuid() as ph2, gen_random_uuid() as post1, gen_random_uuid() as post2, gen_random_uuid() as post3,
  gen_random_uuid() as post4, gen_random_uuid() as post5 \gset
select :'ws_a' || '/' || :'r1' || '-' || :'ph1' as old_photo, :'ws_a' || '/' || :'r1' || '-' || :'ph1b' as new_photo,
  :'ws_a' || '/' || :'r2' || '-' || :'ph2' as r2_photo \gset

-- ---------------------------------------------------------------------------------------------------------------
-- Structure
-- ---------------------------------------------------------------------------------------------------------------
select ok((select c.relrowsecurity from pg_class c where c.oid = 'public.community_recipes'::regclass), 'RLS is on');
select ok(not has_table_privilege('anon', 'public.community_recipes', 'select')
  and has_table_privilege('authenticated', 'public.community_recipes', 'select')
  and not has_table_privilege('authenticated', 'public.community_recipes', 'insert,update,delete')
  and not has_table_privilege('service_role', 'public.community_recipes', 'insert,update,delete'),
  'anon reads nothing and nobody writes the table directly');
select hasnt_column('public', 'community_recipes', 'notes', 'the copy has no notes column');
select ok(exists (select 1 from pg_policies where tablename = 'community_recipes' and policyname = 'coach_two_step'
  and permissive = 'RESTRICTIVE'), 'the two-step policy is restrictive');
select is((select array_agg(t.tgname::text order by t.tgname::text collate "C") from pg_trigger t
  where t.tgrelid = 'public.community_recipes'::regclass and not t.tgisinternal),
  array['billing_client_lock', 'billing_client_lock_delete'], 'the client lock-out guards writes');
select ok((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) and count(*) = 4 from pg_proc p
  where p.oid in ('public.share_community_recipe(uuid, uuid, text)'::regprocedure,
    'public.update_community_recipe(uuid)'::regprocedure, 'public.stop_community_recipe(uuid)'::regprocedure,
    'public.remove_community_recipe(uuid)'::regprocedure)),
  'the four functions are security definer with an empty search_path');
select ok(not has_function_privilege('anon', 'public.share_community_recipe(uuid, uuid, text)', 'execute')
  and not has_function_privilege('anon', 'public.update_community_recipe(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.stop_community_recipe(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.remove_community_recipe(uuid)', 'execute')
  and not has_function_privilege('service_role', 'public.share_community_recipe(uuid, uuid, text)', 'execute')
  and has_function_privilege('authenticated', 'public.share_community_recipe(uuid, uuid, text)', 'execute'),
  'only signed-in users call them');
select ok(not has_function_privilege('anon', 'public.my_community_recipes()', 'execute')
  and has_function_privilege('authenticated', 'public.my_community_recipes()', 'execute'),
  'the visible-shares helper is for signed-in users');
select is((select community_recipes_min_build from public.app_config), null, 'sharing ships switched off (null)');

-- ---------------------------------------------------------------------------------------------------------------
-- Recipes to share: r1 (A1, with photo, notes, bold, A1's own food), r2 (A1, photo, never shared), A2's own, a coach
-- recipe shared with A1, a deleted one, a saved copy.
-- ---------------------------------------------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
set local role service_role;
select public.cache_external_food('{"kind":"usda","source_id":"990001","name":"CR oats","kcal":379,"protein":13.15,"carbs":67.7,"fat":6.52}'::jsonb) as oats \gset
reset role;
insert into storage.objects (bucket_id, name) values
  ('recipe-photos', :'old_photo' || '.webp'), ('recipe-photos', :'old_photo' || '-thumb.webp'),
  ('recipe-photos', :'new_photo' || '.webp'), ('recipe-photos', :'new_photo' || '-thumb.webp'),
  ('recipe-photos', :'r2_photo' || '.webp'), ('recipe-photos', :'r2_photo' || '-thumb.webp');

select tests.act_as(:'a1');
select public.save_custom_food(json_build_object('workspace_id', :'ws_a', 'name', 'CR A1 granola', 'kcal', 450, 'protein', 10,
  'carbs', 60, 'fat', 18)::jsonb) as a1food \gset
select set_config('app.ings', format('[{"food_version_id":"%s","serving_label":"g","quantity":100},{"food_version_id":"%s","serving_label":"g","quantity":50}]', :'oats', :'a1food'), true);
select public.save_recipe(json_build_object('workspace_id', :'ws_a', 'id', :'r1', 'name', 'A1 oats', 'yield_servings', 2,
  'description', 'Quick breakfast', 'how_to', 'Mix well', 'how_to_marks', '[{"from":0,"to":3,"style":"b"}]'::json,
  'notes', 'PRIVATE NOTE', 'categories', array['breakfast'], 'prep_minutes', 5, 'cook_minutes', 0,
  'photo', json_build_object('path', :'old_photo' || '.webp', 'thumb_path', :'old_photo' || '-thumb.webp',
    'width', 800, 'height', 600))::jsonb, current_setting('app.ings')::jsonb);
select public.save_recipe(json_build_object('workspace_id', :'ws_a', 'id', :'r2', 'name', 'A1 secret', 'yield_servings', 1,
  'photo', json_build_object('path', :'r2_photo' || '.webp', 'thumb_path', :'r2_photo' || '-thumb.webp',
    'width', 800, 'height', 600))::jsonb, current_setting('app.ings')::jsonb);
select (public.save_recipe(json_build_object('workspace_id', :'ws_a', 'name', 'A1 gone', 'yield_servings', 1)::jsonb,
  current_setting('app.ings')::jsonb)) ->> 'recipe_id' as r_deleted \gset
select public.save_recipe(json_build_object('workspace_id', :'ws_a', 'id', :'r_deleted', 'name', 'A1 gone',
  'yield_servings', 1, 'delete', true)::jsonb, '[]');
select (public.save_recipe(json_build_object('workspace_id', :'ws_a', 'name', 'A1 copy', 'yield_servings', 1)::jsonb,
  current_setting('app.ings')::jsonb)) ->> 'recipe_id' as r_copy \gset
select set_config('app.plain', format('[{"food_version_id":"%s","serving_label":"g","quantity":100}]', :'oats'), true);
select tests.act_as(:'a2');
select (public.save_recipe(json_build_object('workspace_id', :'ws_a', 'name', 'A2 own', 'yield_servings', 1)::jsonb,
  current_setting('app.plain')::jsonb)) ->> 'recipe_id' as r_a2 \gset
select tests.act_as(:'coach_a');
select (public.save_recipe(json_build_object('workspace_id', :'ws_a', 'name', 'Coach dish', 'yield_servings', 1)::jsonb,
  current_setting('app.plain')::jsonb)) ->> 'recipe_id' as r_coach \gset
select public.share_recipe(:'r_coach', array[:'a1']::uuid[]);
reset role;
update public.recipes set is_saved_copy = true where id = :'r_copy';

-- ---------------------------------------------------------------------------------------------------------------
-- Go-live gate and who can share what
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'a1');
select throws_ok(format('select public.share_community_recipe(%L, %L)', :'r1', :'post1'), '42501', 'sharing_off',
  'gate off (null): sharing is refused');
reset role;
update public.app_config set ios_min_build = 30, community_recipes_min_build = 31;
select tests.act_as(:'a1');
select throws_ok(format('select public.share_community_recipe(%L, %L)', :'r1', :'post1'), '42501', 'sharing_off',
  'gate above ios_min_build: sharing is refused');
reset role;
update public.app_config set community_recipes_min_build = 30;

set local role anon;
select throws_ok(format('select public.share_community_recipe(%L, %L)', :'r1', :'post1'), '42501', null, 'anon cannot share');
select throws_ok('select 1 from public.community_recipes', '42501', null, 'anon cannot read shares');
reset role;

select tests.act_as(:'a2');
select throws_ok(format('select public.share_community_recipe(%L, %L)', :'r1', :'post1'), '42501', 'cannot_share',
  'cannot share another client''s recipe');
select tests.act_as(:'b1');
select throws_ok(format('select public.share_community_recipe(%L, %L)', :'r1', :'post1'), '42501', 'cannot_share',
  'another workspace cannot share it');
select tests.act_as(:'coach_a');
select throws_ok(format('select public.share_community_recipe(%L, %L)', :'r_coach', :'post1'), '42501', 'cannot_share',
  'a coach cannot share a coach recipe to the community');
select tests.act_as(:'a1');
select throws_ok(format('select public.share_community_recipe(%L, %L)', :'r_coach', :'post1'), '42501', 'cannot_share',
  'a client cannot share a coach recipe shared with them');
select throws_ok(format('select public.share_community_recipe(%L, %L)', :'r_deleted', :'post1'), '42501', 'cannot_share',
  'cannot share a deleted recipe');
select throws_ok(format('select public.share_community_recipe(%L, %L)', :'r_copy', :'post1'), '42501', 'cannot_share',
  'cannot share a saved copy');
select throws_ok(format('select public.share_community_recipe(%L, null)', :'r1'), '22023', null, 'a post id is required');
select throws_ok(format('select public.share_community_recipe(%L, %L, %L)', :'r1', :'post1', repeat('x', 2001)), '22023', null,
  'the post words are limited to 2000');

-- ---------------------------------------------------------------------------------------------------------------
-- Share: the frozen copy
-- ---------------------------------------------------------------------------------------------------------------
select to_jsonb(public.share_community_recipe(:'r1', :'post1', 'Try this')) as shared \gset
select (:'shared'::jsonb) ->> 'id' as s1 \gset
select ok(not (:'shared'::jsonb ? 'notes') and position('PRIVATE NOTE' in :'shared') = 0, 'the result carries no notes');
select is((select row(community_id, workspace_id, author_id, recipe_id, post_id)::text from public.community_recipes where id = :'s1'),
  row(:'comm_a'::uuid, :'ws_a'::uuid, :'a1'::uuid, :'r1'::uuid, :'post1'::uuid)::text, 'the share is in the workspace community');
select is((select jsonb_build_object('name', name, 'description', description, 'how_to', how_to, 'marks', how_to_marks,
    'categories', categories, 'yield', yield_servings, 'prep', prep_minutes, 'cook', cook_minutes, 'photo', photo_path,
    'thumb', photo_thumb_path, 'w', photo_width, 'h', photo_height) from public.community_recipes where id = :'s1'),
  jsonb_build_object('name', 'A1 oats', 'description', 'Quick breakfast', 'how_to', 'Mix well',
    'marks', '[{"from":0,"to":3,"style":"b"}]'::jsonb, 'categories', array['breakfast'], 'yield', 2.00, 'prep', 5, 'cook', 0,
    'photo', :'old_photo' || '.webp', 'thumb', :'old_photo' || '-thumb.webp', 'w', 800, 'h', 600),
  'text, steps and photo are copied');
select is((select jsonb_agg(i - 'food_version_id') from public.community_recipes s, jsonb_array_elements(s.ingredients) i
    where s.id = :'s1'),
  '[{"name":"CR oats","brand":null,"serving_label":"g","quantity":100,"grams":100},{"name":"CR A1 granola","brand":null,"serving_label":"g","quantity":50,"grams":50}]'::jsonb,
  'ingredients are copied in order');
select is((select jsonb_build_array(s.numbers #> '{per_serving,kcal}', s.numbers #> '{per_serving,protein_g}',
    s.numbers #> '{per_100g,kcal}', s.numbers -> 'grams_per_serving') from public.community_recipes s where s.id = :'s1'),
  (select jsonb_build_array(v.kcal, v.protein_g, v.kcal_100g, v.grams_per_serving) from public.recipes r
    join public.recipe_versions v on v.id = r.current_version_id where r.id = :'r1'),
  'numbers come from the current version');
select is((public.share_community_recipe(:'r1', :'post1')).id, :'s1'::uuid, 'a retry with the same post id returns the share');
select throws_ok(format('select public.share_community_recipe(%L, %L)', :'r1', :'post2'), '23505', 'already_shared',
  'one live share per recipe');
select throws_ok(format('select public.share_community_recipe(%L, %L)', :'r2', :'post1'), '22023', 'post_id_used',
  'a post id belongs to one share');
select throws_ok(format($$update public.community_recipes set name = 'x' where id = %L$$, :'s1'), '42501', null,
  'the owner cannot write the row directly');
reset role;
select is((select count(*)::int from public.community_recipes), 1, 'the retry added no row');
select is((select array_agg(body) from public.community_posts where id = :'post1'), array['Try this'], 'sharing makes the post');

-- ---------------------------------------------------------------------------------------------------------------
-- Who sees it
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'a2');
select is((select count(*)::int from public.community_recipes where id = :'s1'), 1, 'a member sees the share');
select is((select count(*)::int from public.recipes where id in (:'r1', :'r2'))
  + (select count(*)::int from public.recipe_ingredients where recipe_id = :'r1'), 0,
  'but still no rows from the recipe itself');
select ok(public.can_access_recipe_photo(:'old_photo' || '.webp', false)
  and public.can_access_recipe_photo(:'old_photo' || '-thumb.webp', false)
  and (select count(*) = 2 from storage.objects where bucket_id = 'recipe-photos' and name like :'old_photo' || '%'),
  'and reads the shared photo and thumbnail');
select ok(not public.can_access_recipe_photo(:'old_photo' || '.webp', true), 'but cannot write it');
select ok(not public.can_access_recipe_photo(:'r2_photo' || '.webp', false)
  and not public.can_access_recipe_photo(:'r2_photo' || '-thumb.webp', false),
  'a recipe that is not shared: photo refused');
select throws_ok(format('select public.update_community_recipe(%L)', :'s1'), '42501', null, 'another member cannot update it');
select throws_ok(format('select public.stop_community_recipe(%L)', :'s1'), '42501', null, 'another member cannot stop it');
select throws_ok(format('select public.remove_community_recipe(%L)', :'s1'), '42501', null, 'a client cannot remove it');

select tests.act_as(:'b1');
select ok((select count(*) from public.community_recipes) = 0 and not public.can_access_recipe_photo(:'old_photo' || '.webp', false),
  'another workspace''s client sees nothing');
select tests.act_as(:'coach_b');
select ok((select count(*) from public.community_recipes) = 0 and not public.can_access_recipe_photo(:'old_photo' || '.webp', false),
  'another workspace''s coach sees nothing');
select throws_ok(format('select public.remove_community_recipe(%L)', :'s1'), '42501', null,
  'another workspace''s coach cannot remove it');
select throws_ok(format('select public.update_community_recipe(%L)', :'s1'), '42501', null, 'nor update it');

select tests.act_as(:'coach_a');
select is((select count(*)::int from public.community_recipes), 1, 'the workspace coach sees it');
reset role;
update public.app_config set coach_db_two_step = true;
select tests.act_as_session(:'coach_a', gen_random_uuid(), 'aal1');
select ok((select count(*) from public.community_recipes) = 0 and not public.can_access_recipe_photo(:'old_photo' || '.webp', false),
  'a coach without two-step sees nothing');
select throws_ok(format('select public.remove_community_recipe(%L)', :'s1'), '42501', null, 'and cannot remove');
reset role;

-- Blocked pair (one way, like posts).
select tests.act_as(:'a2');
insert into public.community_blocks (workspace_id, blocked_id) values (:'ws_a', :'a1');
select ok((select count(*) from public.community_recipes) = 0 and not public.can_access_recipe_photo(:'old_photo' || '.webp', false),
  'a blocker sees neither the blocked author''s share nor its photo');
select tests.act_as(:'a1');
select is((select count(*)::int from public.community_recipes where id = :'s1'), 1, 'the author still sees their own');
reset role;
delete from public.community_blocks where workspace_id = :'ws_a';

-- Removed from the community: as author, and as reader.
update public.community_members set removed_at = now() where community_id = :'comm_a' and user_id = :'a1';
select tests.act_as(:'a2');
select ok((select count(*) from public.community_recipes) = 0 and not public.can_access_recipe_photo(:'old_photo' || '.webp', false),
  'a removed member''s shares vanish');
select tests.act_as(:'a1');
select throws_ok(format('select public.update_community_recipe(%L)', :'s1'), '42501', null,
  'a removed member cannot update what the group sees');
reset role;
update public.community_members set removed_at = null where community_id = :'comm_a' and user_id = :'a1';
update public.community_members set removed_at = now() where community_id = :'comm_a' and user_id = :'a2';
select tests.act_as(:'a2');
select ok((select count(*) from public.community_recipes) = 0 and not public.can_access_recipe_photo(:'old_photo' || '.webp', false),
  'a removed member reads none');
select throws_ok(format('select public.share_community_recipe(%L, %L)', :'r_a2', :'post2'), '42501', 'cannot_share',
  'and cannot share');
reset role;
update public.community_members set removed_at = null where community_id = :'comm_a' and user_id = :'a2';

-- ---------------------------------------------------------------------------------------------------------------
-- Nothing changes until Update; the shared photo outlives a photo change.
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'a1');
select public.save_recipe(json_build_object('workspace_id', :'ws_a', 'id', :'r1', 'name', 'A1 oats v2', 'yield_servings', 2,
  'photo', json_build_object('path', :'new_photo' || '.webp', 'thumb_path', :'new_photo' || '-thumb.webp',
    'width', 800, 'height', 600))::jsonb, current_setting('app.ings')::jsonb);
set local storage.allow_delete_query = 'true';
delete from storage.objects where bucket_id = 'recipe-photos' and name like :'old_photo' || '%';
reset role;
update storage.objects set created_at = now() - interval '2 days' where bucket_id = 'recipe-photos';
select is((select count(*)::int from storage.objects where bucket_id = 'recipe-photos' and name like :'old_photo' || '%'), 2,
  'the owner cannot delete a photo the group is still shown');
select is((select count(*)::int from public.recipe_photo_files_to_prune(1000) p where p like :'ws_a' || '/%'), 0,
  'nor does the nightly prune list it');
select tests.act_as(:'a2');
select is((select name from public.community_recipes where id = :'s1'), 'A1 oats', 'the group keeps the shared version');
select ok(public.can_access_recipe_photo(:'old_photo' || '.webp', false)
  and not public.can_access_recipe_photo(:'new_photo' || '.webp', false),
  'the group reads the shared photo, not the new one');
select tests.act_as(:'a1');
select is((public.update_community_recipe(:'s1')).name, 'A1 oats v2', 'the owner updates the copy');
select tests.act_as(:'a2');
select ok(public.can_access_recipe_photo(:'new_photo' || '.webp', false)
  and not public.can_access_recipe_photo(:'old_photo' || '.webp', false),
  'after Update the group reads the new photo only');
reset role;
select is((select count(*)::int from public.recipe_photo_files_to_prune(1000) p where p like :'old_photo' || '%'), 2,
  'the replaced photo can now be pruned');
select tests.act_as(:'a1');
set local storage.allow_delete_query = 'true';
delete from storage.objects where bucket_id = 'recipe-photos' and name like :'old_photo' || '%';
reset role;
select is((select count(*)::int from storage.objects where bucket_id = 'recipe-photos' and name like :'old_photo' || '%'), 0,
  'and the owner can delete it again');

-- ---------------------------------------------------------------------------------------------------------------
-- Stop sharing
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'coach_a');
select throws_ok(format('select public.stop_community_recipe(%L)', :'s1'), '42501', null, 'stop is for the owner only');
select tests.act_as(:'a1');
select lives_ok(format('select public.stop_community_recipe(%L)', :'s1'), 'the owner stops sharing');
select lives_ok(format('select public.stop_community_recipe(%L)', :'s1'), 'stopping twice is fine');
select is((select row(stop_reason, stopped_at is not null, stopped_by, name, description, how_to, how_to_marks, categories,
    ingredients, numbers, photo_path, photo_thumb_path, yield_servings)::text from public.community_recipes where id = :'s1'),
  format('(owner,t,%s,,,,,,,,,,)', :'a1'), 'the row stays for the owner with the copy cleared');
select throws_ok(format('select public.update_community_recipe(%L)', :'s1'), '22023', 'not_shared', 'a stopped share cannot be updated');
select throws_ok(format('select public.share_community_recipe(%L, %L)', :'r1', :'post1'), '22023', 'post_id_used',
  'a late retry does not bring a stopped share back');
select tests.act_as(:'a2');
select ok((select count(*) from public.community_recipes) = 0 and not public.can_access_recipe_photo(:'new_photo' || '.webp', false),
  'a stopped share is invisible and its photo refused');

-- ---------------------------------------------------------------------------------------------------------------
-- Deleting the recipe stops the share
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'a1');
select (public.share_community_recipe(:'r1', :'post2')).id as s2 \gset
select public.save_recipe(json_build_object('workspace_id', :'ws_a', 'id', :'r1', 'name', 'A1 oats v2', 'yield_servings', 2,
  'delete', true)::jsonb, '[]');
select is((select row(stop_reason, name)::text from public.community_recipes where id = :'s2'), '(deleted,)',
  'deleting the recipe stops its share');
select tests.act_as(:'a2');
select ok((select count(*) from public.community_recipes) = 0 and not public.can_access_recipe_photo(:'new_photo' || '.webp', false),
  'the group no longer sees it');

-- ---------------------------------------------------------------------------------------------------------------
-- Coach remove
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'a1');
select public.save_recipe(json_build_object('workspace_id', :'ws_a', 'id', :'r1', 'name', 'A1 oats v2', 'yield_servings', 3)::jsonb,
  current_setting('app.ings')::jsonb);
reset role;
-- now() is fixed inside this test's transaction: put the recipe's last change in the past.
update public.recipes set updated_at = now() - interval '1 day' where id = :'r1';
select tests.act_as(:'a1');
select (public.share_community_recipe(:'r1', :'post3')).id as s3 \gset
-- The coach removes what was last sent with Update, not what was first shared.
select public.save_recipe(json_build_object('workspace_id', :'ws_a', 'id', :'r1', 'name', 'A1 oats v2', 'yield_servings', 2)::jsonb,
  current_setting('app.ings')::jsonb);
reset role;
-- now() is fixed inside this test's transaction: put the recipe's last change in the past.
update public.recipes set updated_at = now() - interval '1 day' where id = :'r1';
select tests.act_as(:'a1');
select count(public.update_community_recipe(:'s3'));
-- Another live share with its own post, and a second post naming this share, to prove Remove takes only its own. (A post
-- can only name a live share.)
select public.save_recipe(json_build_object('workspace_id', :'ws_a', 'name', 'A1 other', 'yield_servings', 1)::jsonb,
  current_setting('app.ings')::jsonb) ->> 'recipe_id' as r_other \gset
select public.share_community_recipe(:'r_other', gen_random_uuid(), 'other recipe post');
reset role;
insert into public.community_posts (community_id, workspace_id, author_id, body, card)
values (:'comm_a', :'ws_a', :'a1', 'recipe post', jsonb_build_object('kind', 'recipe', 'shareId', :'s3')),
  (:'comm_a', :'ws_a', :'a1', 'plain post', null);
select tests.act_as(:'coach_a');
select lives_ok(format('select public.remove_community_recipe(%L)', :'s3'), 'the coach removes a shared recipe');
select lives_ok(format('select public.remove_community_recipe(%L)', :'s3'), 'removing twice is fine');
select is((select row(stop_reason, stopped_by, name, ingredients)::text from public.community_recipes where id = :'s3'),
  format('(coach,%s,,)', :'coach_a'), 'the share is stopped as removed by the coach');
reset role;
select is((select array_agg(body order by body) from public.community_posts where community_id = :'comm_a'),
  array['other recipe post', 'plain post'], 'only the posts naming this share are deleted');
-- Stop the other one again: the assertions below are about the removed share alone.
select tests.act_as(:'a1');
select public.stop_community_recipe(s.id) from public.community_recipes s where s.recipe_id = :'r_other';
reset role;
select is((select row(name, deleted_at, photo_path, notes)::text from public.recipes where id = :'r1'),
  row('A1 oats v2'::text, null::timestamptz, :'new_photo' || '.webp', 'PRIVATE NOTE'::text)::text,
  'the client''s recipe is untouched');
select tests.act_as(:'a2');
select is((select count(*)::int from public.community_recipes), 0, 'the group no longer sees it');
select tests.act_as(:'a1');
select is((select stop_reason from public.community_recipes where id = :'s3'), 'coach', 'the owner sees it was removed by the coach');
select throws_ok(format('select public.share_community_recipe(%L, %L)', :'r1', :'post4'), '42501', 'removed_by_coach',
  'it cannot be shared again unchanged');
select public.save_recipe(json_build_object('workspace_id', :'ws_a', 'id', :'r1', 'name', 'A1 oats v2', 'yield_servings', 2)::jsonb,
  current_setting('app.ings')::jsonb);
select throws_ok(format('select public.share_community_recipe(%L, %L)', :'r1', :'post4'), '42501', 'removed_by_coach',
  'nor after saving it with no change');
select public.save_recipe(json_build_object('workspace_id', :'ws_a', 'id', :'r1', 'name', 'A1 oats v2', 'yield_servings', 2, 'notes', 'PRIVATE NOTE 2')::jsonb,
  current_setting('app.ings')::jsonb);
select throws_ok(format('select public.share_community_recipe(%L, %L)', :'r1', :'post4'), '42501', 'removed_by_coach',
  'nor after changing only the private notes');
select ok(public.community_recipe_reshare_blocked(:'r1'), 'the owner''s app can tell it is still the removed recipe');
select tests.act_as(:'a2');
select ok(not public.community_recipe_reshare_blocked(:'r1'), 'another client learns nothing about it');
select tests.act_as(:'b1');
select ok(not public.community_recipe_reshare_blocked(:'r1'), 'nor does another workspace');
select tests.act_as(:'a1');
select public.save_recipe(json_build_object('workspace_id', :'ws_a', 'id', :'r1', 'name', 'A1 oats v2', 'yield_servings', 4)::jsonb,
  current_setting('app.ings')::jsonb);
select ok(not public.community_recipe_reshare_blocked(:'r1'), 'a change to a shared field lifts the block');
select public.save_recipe(json_build_object('workspace_id', :'ws_a', 'id', :'r1', 'name', 'A1 oats v2', 'yield_servings', 2)::jsonb,
  current_setting('app.ings')::jsonb);
select ok(public.community_recipe_reshare_blocked(:'r1'), 'changing it back blocks it again');
select public.save_recipe(json_build_object('workspace_id', :'ws_a', 'id', :'r1', 'name', 'A1 oats v3', 'yield_servings', 2)::jsonb,
  current_setting('app.ings')::jsonb);
select (public.share_community_recipe(:'r1', :'post5')).id as s5 \gset
select is((select name from public.community_recipes where id = :'s5' and stopped_at is null), 'A1 oats v3',
  'after a change it can be shared again');

-- ---------------------------------------------------------------------------------------------------------------
-- Daily cap: 10 shares per author in 24 hours, stopped ones counted.
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'a3');
select count(public.save_recipe(json_build_object('workspace_id', :'ws_a', 'name', 'A3 dish ' || n, 'yield_servings', 1)::jsonb,
  current_setting('app.plain')::jsonb)) from generate_series(1, 11) n;
select id as r10 from public.recipes where owner_id = :'a3' and name = 'A3 dish 10' \gset
select id as r11 from public.recipes where owner_id = :'a3' and name = 'A3 dish 11' \gset
-- One share from earlier today, already stopped, so this test makes only 10 posts (the posts-per-minute limit).
reset role;
insert into public.community_recipes (community_id, workspace_id, author_id, recipe_id, post_id, source_updated_at,
  fingerprint, shared_at, stopped_at, stop_reason)
values (:'comm_a', :'ws_a', :'a3', :'r10', gen_random_uuid(), now(), 'x', now() - interval '1 hour', now(), 'owner');
select tests.act_as(:'a3');
select is((select count(public.share_community_recipe(r.id, gen_random_uuid()))::int from
  (select id from public.recipes where owner_id = :'a3' and id not in (:'r10', :'r11')) r), 9,
  '10 shares in a day are fine');
select count(public.stop_community_recipe(id)) from public.community_recipes where author_id = :'a3';
select throws_ok(format('select public.share_community_recipe(%L, gen_random_uuid())', :'r11'), 'PT429', 'share_limit',
  'the 11th is refused, stopped ones included');
reset role;
update public.community_recipes set shared_at = now() - interval '25 hours'
where author_id = :'a3' and recipe_id = :'r10';
select tests.act_as(:'a3');
select lives_ok(format('select public.share_community_recipe(%L, gen_random_uuid())', :'r11'), 'older shares stop counting');

-- ---------------------------------------------------------------------------------------------------------------
-- A paused client (billing lock on)
-- ---------------------------------------------------------------------------------------------------------------
reset role;
update public.app_config set billing_enforced = true, billing_lock_min_build = 30;
insert into public.paused_clients (workspace_id, user_id) values (:'ws_a', :'a1') on conflict do nothing;
select tests.act_as(:'a1');
select throws_ok(format('select public.share_community_recipe(%L, gen_random_uuid())', :'r2'), 'PT429', 'client_paused',
  'a paused client cannot share');
select throws_ok(format('select public.update_community_recipe(%L)', :'s5'), 'PT429', 'client_paused', 'nor update');
select throws_ok(format('select public.stop_community_recipe(%L)', :'s5'), 'PT429', 'client_paused', 'nor stop');
select is((select count(*)::int from public.community_recipes), 0, 'and reads none');
reset role;
update public.app_config set billing_enforced = false, billing_lock_min_build = null;

-- ---------------------------------------------------------------------------------------------------------------
-- Leaving the workspace removes the share.
-- ---------------------------------------------------------------------------------------------------------------
delete from public.workspace_members where workspace_id = :'ws_a' and user_id = :'a1';
select is((select count(*)::int from public.community_recipes where author_id = :'a1'), 0, 'leaving removes the shares');
select tests.act_as(:'a2');
select ok(not public.can_access_recipe_photo(:'new_photo' || '.webp', false), 'and the photo is refused');

select * from finish();
rollback;
