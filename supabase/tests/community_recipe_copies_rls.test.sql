begin;
select plan(50);

-- Saving a shared recipe to Mine (20261230500100_community_recipe_copies.sql). The copy is the saver's own client
-- recipe, made from the frozen share. Workspace A: coach A, clients A1 (sharer), A2 (saver), A3 (another member).
-- Workspace B: coach B, client B1.
select tests.create_user('cp-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('cp-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('cp-a2@t.local', 'Client A2') as a2 \gset
select tests.create_user('cp-a3@t.local', 'Client A3') as a3 \gset
select tests.create_user('cp-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('cp-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('CP A', :'coach_a') as ws_a \gset
select tests.create_workspace('CP B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_a', :'a3');
select tests.add_client(:'ws_b', :'b1');
select gen_random_uuid() as r1, gen_random_uuid() as ph1, gen_random_uuid() as n1, gen_random_uuid() as ph_n1,
  gen_random_uuid() as n2, gen_random_uuid() as n3, gen_random_uuid() as n4, gen_random_uuid() as n5,
  gen_random_uuid() as post1, gen_random_uuid() as post2 \gset
select :'ws_a' || '/' || :'r1' || '-' || :'ph1' as src_photo, :'ws_a' || '/' || :'n1' || '-' || :'ph_n1' as copy_photo \gset
update public.app_config set ios_min_build = 30, community_recipes_min_build = 30;

-- ---------------------------------------------------------------------------------------------------------------
-- Structure
-- ---------------------------------------------------------------------------------------------------------------
select has_column('public', 'recipes', 'saved_from_share_id', 'recipes.saved_from_share_id');
select has_column('public', 'recipes', 'saved_from_user_id', 'recipes.saved_from_user_id');
select has_index('public', 'recipes', 'recipes_saved_copy_idx', 'one live copy per saver and share');
select ok((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) and count(*) = 2 from pg_proc p
  where p.oid in ('public.save_community_recipe(uuid, uuid, jsonb)'::regprocedure,
    'public.recipe_source_line(uuid)'::regprocedure)), 'both functions are security definer with an empty search_path');
select ok(not has_function_privilege('anon', 'public.save_community_recipe(uuid, uuid, jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.recipe_source_line(uuid)', 'execute')
  and not has_function_privilege('service_role', 'public.save_community_recipe(uuid, uuid, jsonb)', 'execute')
  and has_function_privilege('authenticated', 'public.save_community_recipe(uuid, uuid, jsonb)', 'execute')
  and has_function_privilege('authenticated', 'public.recipe_source_line(uuid)', 'execute'),
  'only signed-in users call them');

-- ---------------------------------------------------------------------------------------------------------------
-- A1 shares a recipe: public food (with A1's own saved serving), A1's own food, coach pantry food, notes, photo.
-- ---------------------------------------------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
set local role service_role;
select public.cache_external_food('{"kind":"usda","source_id":"990101","name":"CP oats","kcal":379,"protein":13.15,"carbs":67.7,"fat":6.52}'::jsonb) as oats \gset
reset role;
insert into storage.objects (bucket_id, name) values
  ('recipe-photos', :'src_photo' || '.webp'), ('recipe-photos', :'src_photo' || '-thumb.webp');

select tests.act_as(:'coach_a');
select public.save_custom_food(json_build_object('workspace_id', :'ws_a', 'name', 'CP coach whey', 'kcal', 400, 'protein', 80,
  'carbs', 8, 'fat', 6)::jsonb) as coachfood \gset
select tests.act_as(:'a1');
select public.save_custom_food(json_build_object('workspace_id', :'ws_a', 'name', 'CP A1 granola', 'brand', 'Home',
  'kcal', 450, 'protein', 10, 'carbs', 60, 'fat', 18, 'servings', '[{"label":"cup","grams":90}]'::json)::jsonb) as a1food \gset
insert into public.user_food_servings (user_id, food_id, label, grams)
select :'a1', fv.food_id, 'scoop', 40 from public.food_versions fv where fv.id = :'oats';
select set_config('app.ings', format('[{"food_version_id":"%s","serving_label":"scoop","quantity":2},{"food_version_id":"%s","serving_label":"cup","quantity":1},{"food_version_id":"%s","serving_label":"g","quantity":30}]',
  :'oats', :'a1food', :'coachfood'), true);
select public.save_recipe(json_build_object('workspace_id', :'ws_a', 'id', :'r1', 'name', 'A1 oats', 'yield_servings', 2,
  'cooked_weight_g', 300, 'description', 'Quick breakfast', 'how_to', 'Mix well',
  'how_to_marks', '[{"from":0,"to":3,"style":"b"}]'::json, 'notes', 'PRIVATE NOTE', 'categories', array['breakfast'],
  'prep_minutes', 5, 'cook_minutes', 0,
  'photo', json_build_object('path', :'src_photo' || '.webp', 'thumb_path', :'src_photo' || '-thumb.webp',
    'width', 800, 'height', 600))::jsonb, current_setting('app.ings')::jsonb);
select (public.share_community_recipe(:'r1', :'post1')).id as s1 \gset

-- A2 already has a recipe of their own.
select tests.act_as(:'a2');
select set_config('app.plain', format('[{"food_version_id":"%s","serving_label":"g","quantity":100}]', :'oats'), true);
select public.save_recipe(json_build_object('workspace_id', :'ws_a', 'id', :'n2', 'name', 'A2 own', 'yield_servings', 1)::jsonb,
  current_setting('app.plain')::jsonb);

-- ---------------------------------------------------------------------------------------------------------------
-- Who cannot save
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'b1');
select throws_ok(format('select public.save_community_recipe(%L, %L)', :'s1', :'n3'), '42501', 'not_allowed',
  'another workspace''s client cannot save it');
select tests.act_as(:'coach_b');
select throws_ok(format('select public.save_community_recipe(%L, %L)', :'s1', :'n3'), '42501', 'not_allowed',
  'another workspace''s coach cannot save it');
select tests.act_as(:'coach_a');
select throws_ok(format('select public.save_community_recipe(%L, %L)', :'s1', :'n3'), '42501', 'not_allowed',
  'the coach has no Mine to save it to');
select tests.act_as(:'a1');
select throws_ok(format('select public.save_community_recipe(%L, %L)', :'s1', :'n3'), '42501', 'not_allowed',
  'the author cannot save their own');
reset role;
set local role anon;
select throws_ok(format('select public.save_community_recipe(%L, %L)', :'s1', :'n3'), '42501', null, 'anon cannot save');
reset role;
select tests.act_as(:'a2');
insert into public.community_blocks (workspace_id, blocked_id) values (:'ws_a', :'a1');
select throws_ok(format('select public.save_community_recipe(%L, %L)', :'s1', :'n3'), '42501', 'not_allowed',
  'a blocker cannot save the blocked author''s recipe');
reset role;
delete from public.community_blocks where workspace_id = :'ws_a';
update public.community_members set removed_at = now() where workspace_id = :'ws_a' and user_id = :'a2';
select tests.act_as(:'a2');
select throws_ok(format('select public.save_community_recipe(%L, %L)', :'s1', :'n3'), '42501', 'not_allowed',
  'a member removed from the community cannot save');
reset role;
update public.community_members set removed_at = null where workspace_id = :'ws_a' and user_id = :'a2';
update public.app_config set billing_enforced = true, billing_lock_min_build = 30;
insert into public.paused_clients (workspace_id, user_id) values (:'ws_a', :'a2') on conflict do nothing;
select tests.act_as(:'a2');
select throws_ok(format('select public.save_community_recipe(%L, %L)', :'s1', :'n3'), '42501', 'not_allowed',
  'a paused client cannot save');
reset role;
delete from public.paused_clients where workspace_id = :'ws_a';
update public.app_config set billing_enforced = false, billing_lock_min_build = null;

select tests.act_as(:'a2');
select throws_ok(format('select public.save_community_recipe(%L, %L)', :'s1', :'n2'), '22023', 'id_used',
  'the new id cannot be an existing recipe');
select throws_ok(format('select public.save_community_recipe(%L, null)', :'s1'), '22023', 'invalid', 'a new id is required');
select throws_ok(format('select public.save_community_recipe(%L, %L, %L::jsonb)', :'s1', :'n3',
    json_build_object('path', :'src_photo' || '.webp', 'thumb_path', :'src_photo' || '-thumb.webp')),
  '23514', null, 'the copy cannot point at the sharer''s photo file');
select is((select name from public.recipes where id = :'n2'), 'A2 own', 'their own recipe is untouched');
select is((select count(*)::int from public.foods where owner_id = :'a2'), 0, 'a refused save leaves no food behind');

-- ---------------------------------------------------------------------------------------------------------------
-- Save: the phone copies the photo (read the source, write the new name), then calls the function.
-- ---------------------------------------------------------------------------------------------------------------
select ok(public.can_access_recipe_photo(:'src_photo' || '.webp', false)
  and public.can_access_recipe_photo(:'copy_photo' || '.webp', true), 'storage copy is allowed: read source, write new');
reset role;
insert into storage.objects (bucket_id, name) values
  ('recipe-photos', :'copy_photo' || '.webp'), ('recipe-photos', :'copy_photo' || '-thumb.webp');
select tests.act_as(:'a2');
select public.save_community_recipe(:'s1', :'n1',
  json_build_object('path', :'copy_photo' || '.webp', 'thumb_path', :'copy_photo' || '-thumb.webp')::jsonb) as saved \gset
select is((:'saved'::jsonb) ->> 'recipe_id', :'n1', 'the copy has the id made on the phone');
select is((select row(owner_id, owner_role, workspace_id, is_saved_copy, saved_from_share_id, saved_from_user_id, notes)::text
    from public.recipes where id = :'n1'),
  row(:'a2'::uuid, 'client'::text, :'ws_a'::uuid, true, :'s1'::uuid, :'a1'::uuid, null::text)::text,
  'it is the saver''s own recipe, marked as a copy, with no notes');
select is((select jsonb_build_object('name', name, 'description', description, 'how_to', how_to, 'marks', how_to_marks,
    'categories', categories, 'yield', yield_servings, 'cooked', cooked_weight_g, 'prep', prep_minutes,
    'cook', cook_minutes, 'photo', photo_path, 'w', photo_width, 'h', photo_height)
    from public.recipes where id = :'n1'),
  jsonb_build_object('name', 'A1 oats', 'description', 'Quick breakfast', 'how_to', 'Mix well',
    'marks', '[{"from":0,"to":3,"style":"b"}]'::jsonb, 'categories', array['breakfast'], 'yield', 2.00, 'cooked', 300.0,
    'prep', 5, 'cook', 0, 'photo', :'copy_photo' || '.webp', 'w', 800, 'h', 600),
  'text, steps and photo are copied');
select is((select jsonb_build_array(v.kcal, v.protein_g, v.kcal_100g, v.grams_per_serving) from public.recipes r
    join public.recipe_versions v on v.id = r.current_version_id where r.id = :'n1'),
  (select jsonb_build_array(s.numbers #> '{per_serving,kcal}', s.numbers #> '{per_serving,protein_g}',
    s.numbers #> '{per_100g,kcal}', s.numbers -> 'grams_per_serving') from public.community_recipes s where s.id = :'s1'),
  'the numbers match the shared ones');
select is((select jsonb_agg(jsonb_build_array(name, serving_label, quantity, grams) order by position)
    from public.recipe_ingredients where recipe_id = :'n1'),
  '[["CP oats","g",80,80],["CP A1 granola","cup",1,90],["CP coach whey","g",30,30]]'::jsonb,
  'ingredients keep their weights; the sharer''s own serving name becomes grams');
select is((select i.food_version_id from public.recipe_ingredients i where i.recipe_id = :'n1' and i.position = 0),
  :'oats'::uuid, 'a public food is referenced');
select is((select i.food_version_id from public.recipe_ingredients i where i.recipe_id = :'n1' and i.position = 2),
  :'coachfood'::uuid, 'a coach pantry food is referenced');
select is((select jsonb_build_array(f.owner_id, f.owner_role, f.kind, f.name, f.brand, v.kcal, v.protein_g, v.servings)
    from public.recipe_ingredients i join public.food_versions v on v.id = i.food_version_id
    join public.foods f on f.id = v.food_id where i.recipe_id = :'n1' and i.position = 1),
  jsonb_build_array(:'a2', 'client', 'custom', 'CP A1 granola', 'Home', 450.0, 10.00, '[{"label":"cup","grams":90}]'::jsonb),
  'the sharer''s own food is copied to the saver');
reset role;
select is((select count(*)::int from public.recipe_ingredients i join public.food_versions v on v.id = i.food_version_id
    join public.foods f on f.id = v.food_id where i.recipe_id = :'n1' and f.owner_id = :'a1'), 0,
  'the copy references no food of the sharer');

select tests.act_as(:'a2');
select is((public.save_community_recipe(:'s1', :'n3')) ->> 'recipe_id', :'n1', 'a second save returns the same copy');
reset role;
select is((select count(*)::int from public.recipes where owner_id = :'a2' and deleted_at is null), 2, 'and adds no recipe');

-- ---------------------------------------------------------------------------------------------------------------
-- Others see nothing new; a copy is never shared again.
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'a3');
select ok((select count(*) from public.recipes where id = :'n1') + (select count(*) from public.recipe_ingredients
    where recipe_id = :'n1') + (select count(*) from public.foods where owner_id = :'a2') = 0
  and not public.can_access_recipe_photo(:'copy_photo' || '.webp', false),
  'another member sees nothing of the copy, its food or photo');
select is(public.recipe_source_line(:'n1'), null, 'nor its source line');
select tests.act_as(:'b1');
select is(public.recipe_source_line(:'n1'), null, 'another workspace gets no source line');
select tests.act_as(:'a2');
select throws_ok(format('select public.share_community_recipe(%L, %L)', :'n1', :'post2'), '42501', 'cannot_share',
  'a saved copy cannot be shared');

-- ---------------------------------------------------------------------------------------------------------------
-- Source line
-- ---------------------------------------------------------------------------------------------------------------
select is(public.recipe_source_line(:'n1'), 'Shared by Client A1', 'names the sharer');
select is(public.recipe_source_line(:'n2'), null, 'an ordinary recipe has no source line');
select tests.act_as(:'coach_a');
select is(public.recipe_source_line(:'n1'), 'Shared by Client A1', 'the coach sees it too');
select tests.act_as(:'a2');
insert into public.community_blocks (workspace_id, blocked_id) values (:'ws_a', :'a1');
select is(public.recipe_source_line(:'n1'), 'From your community', 'a blocked sharer is not named');
reset role;
delete from public.community_blocks where workspace_id = :'ws_a';
update public.community_members set removed_at = now() where workspace_id = :'ws_a' and user_id = :'a1';
select tests.act_as(:'a2');
select is(public.recipe_source_line(:'n1'), 'From your community', 'a removed sharer is not named');
reset role;
update public.community_members set removed_at = null where workspace_id = :'ws_a' and user_id = :'a1';

-- ---------------------------------------------------------------------------------------------------------------
-- The copy outlives stop and coach removal; deleted copies can be saved again.
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'a1');
select public.stop_community_recipe(:'s1');
select tests.act_as(:'a2');
select is((public.save_community_recipe(:'s1', :'n3')) ->> 'recipe_id', :'n1', 'a late retry after stop returns the copy');
select public.save_recipe(json_build_object('workspace_id', :'ws_a', 'id', :'n1', 'name', 'My oats', 'yield_servings', 2,
  'delete', true)::jsonb, '[]');
select throws_ok(format('select public.save_community_recipe(%L, %L)', :'s1', :'n3'), '42501', 'not_allowed',
  'a stopped share cannot be saved anew');
select tests.act_as(:'a1');
select (public.share_community_recipe(:'r1', :'post2')).id as s2 \gset
select tests.act_as(:'a2');
select is((public.save_community_recipe(:'s2', :'n3')) ->> 'recipe_id', :'n3', 'a new share saves a new copy');
reset role;
select is((select count(*)::int from public.foods where owner_id = :'a2'), 1, 'the food copied before is reused');
select tests.act_as(:'coach_a');
select public.remove_community_recipe(:'s2');
select tests.act_as(:'a2');
select is((select row(name, deleted_at)::text from public.recipes where id = :'n3'), '("A1 oats",)',
  'the copy survives the coach removing the share');

-- ---------------------------------------------------------------------------------------------------------------
-- The sharer leaves, then deletes the account; the copy stays. Then the workspace goes.
-- ---------------------------------------------------------------------------------------------------------------
reset role;
delete from public.workspace_members where workspace_id = :'ws_a' and user_id = :'a1';
select is((select row(deleted_at, saved_from_share_id, saved_from_user_id, is_saved_copy)::text
    from public.recipes where id = :'n3'), row(null::timestamptz, null::uuid, :'a1'::uuid, true)::text,
  'leaving removes the share and keeps the copy');
select tests.act_as(:'a2');
select is(public.recipe_source_line(:'n3'), 'From your community', 'a sharer who left is not named');
reset role;
select set_config('request.jwt.claims', '', true);
select lives_ok(format('delete from auth.users where id = %L', :'a1'), 'the sharer''s account can be deleted');
select is((select row(saved_from_user_id, is_saved_copy, deleted_at)::text from public.recipes where id = :'n3'),
  '(,t,)', 'the copy stays, without the sharer''s id');
select tests.act_as(:'a2');
select is(public.recipe_source_line(:'n3'), 'From your community', 'account deleted: not named');
reset role;
select set_config('request.jwt.claims', '', true);
select lives_ok(format('delete from public.workspaces where id = %L', :'ws_a'), 'the workspace can still be deleted');

select * from finish();
rollback;
