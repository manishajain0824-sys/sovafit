begin;
select plan(70);

-- "Change this recipe" (20270102020000_change_shared_recipe.sql): a member's shared recipe or a coach recipe becomes the
-- caller's own copy only when the changed version is saved; the original never changes. Workspace A: coach A, clients
-- A1 (sharer), A2 (saver), A3 (another member). Workspace B: coach B, client B1.
select tests.create_user('ch-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('ch-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('ch-a2@t.local', 'Client A2') as a2 \gset
select tests.create_user('ch-a3@t.local', 'Client A3') as a3 \gset
select tests.create_user('ch-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('ch-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('CH A', :'coach_a') as ws_a \gset
select tests.create_workspace('CH B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_a', :'a3');
select tests.add_client(:'ws_b', :'b1');
select gen_random_uuid() as r1, gen_random_uuid() as n1, gen_random_uuid() as n2, gen_random_uuid() as n3,
  gen_random_uuid() as cr1, gen_random_uuid() as cr_hidden, gen_random_uuid() as cr_all, gen_random_uuid() as c1,
  gen_random_uuid() as c2, gen_random_uuid() as c3, gen_random_uuid() as post1, gen_random_uuid() as post2 \gset
update public.app_config set ios_min_build = 30, community_recipes_min_build = 30;

-- ---------------------------------------------------------------------------------------------------------------
-- Structure
-- ---------------------------------------------------------------------------------------------------------------
select has_column('public', 'recipes', 'saved_from_recipe_id', 'recipes.saved_from_recipe_id');
select has_index('public', 'recipes', 'recipes_saved_recipe_copy_idx', 'one live copy per saver and coach recipe');
select has_index('public', 'recipes', 'recipes_saved_from_recipe_idx', 'the new column is indexed');
select ok((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) and count(*) = 2 from pg_proc p
  where p.oid in ('public.community_recipe_lines(uuid)'::regprocedure,
    'public.save_changed_recipe(jsonb, jsonb, uuid, uuid)'::regprocedure)),
  'both functions are security definer with an empty search_path');
select ok(not has_function_privilege('anon', 'public.community_recipe_lines(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.save_changed_recipe(jsonb, jsonb, uuid, uuid)', 'execute')
  and not has_function_privilege('service_role', 'public.community_recipe_lines(uuid)', 'execute')
  and not has_function_privilege('service_role', 'public.save_changed_recipe(jsonb, jsonb, uuid, uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.community_recipe_lines(uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.save_changed_recipe(jsonb, jsonb, uuid, uuid)', 'execute'),
  'only signed-in users call them');
select ok((select count(*) = 4 and bool_and(not has_function_privilege('authenticated', p.oid, 'execute')
    and not has_function_privilege('anon', p.oid, 'execute'))
  from pg_proc p where p.pronamespace = 'private'::regnamespace
    and p.proname in ('community_recipe_savable', 'shared_food_usable', 'shared_food_copy', 'shared_serving')),
  'the helpers are not callable');

-- ---------------------------------------------------------------------------------------------------------------
-- A1 shares: public food (with A1's own serving), A1's own food, coach food, a coach food deleted afterwards.
-- ---------------------------------------------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
set local role service_role;
select public.cache_external_food('{"kind":"usda","source_id":"990201","name":"CH oats","kcal":379,"protein":13.15,"carbs":67.7,"fat":6.52}'::jsonb) as oats \gset
reset role;

select tests.act_as(:'coach_a');
select public.save_custom_food(json_build_object('workspace_id', :'ws_a', 'name', 'CH coach whey', 'kcal', 400,
  'protein', 80, 'carbs', 8, 'fat', 6)::jsonb) as coachfood \gset
select public.save_custom_food(json_build_object('workspace_id', :'ws_a', 'name', 'CH honey', 'kcal', 300,
  'protein', 0, 'carbs', 80, 'fat', 0)::jsonb) as honey \gset
select tests.act_as(:'a1');
select public.save_custom_food(json_build_object('workspace_id', :'ws_a', 'name', 'CH A1 granola', 'brand', 'Home',
  'kcal', 450, 'protein', 10, 'carbs', 60, 'fat', 18, 'servings', '[{"label":"cup","grams":90}]'::json)::jsonb) as a1food \gset
select public.save_custom_food(json_build_object('workspace_id', :'ws_a', 'name', 'CH A1 secret', 'kcal', 100,
  'protein', 1, 'carbs', 1, 'fat', 1)::jsonb) as a1secret \gset
insert into public.user_food_servings (user_id, food_id, label, grams)
select :'a1', fv.food_id, 'scoop', 40 from public.food_versions fv where fv.id = :'oats';
select set_config('app.ings', format('[{"food_version_id":"%s","serving_label":"scoop","quantity":2},{"food_version_id":"%s","serving_label":"cup","quantity":1},{"food_version_id":"%s","serving_label":"g","quantity":30},{"food_version_id":"%s","serving_label":"g","quantity":10}]',
  :'oats', :'a1food', :'coachfood', :'honey'), true);
select public.save_recipe(json_build_object('workspace_id', :'ws_a', 'id', :'r1', 'name', 'A1 oats', 'yield_servings', 2,
  'how_to', 'Mix well', 'notes', 'PRIVATE NOTE')::jsonb, current_setting('app.ings')::jsonb);
select (public.share_community_recipe(:'r1', :'post1')).id as s1 \gset
reset role;
update public.foods set deleted_at = now()
where id = (select food_id from public.food_versions where id = :'honey');
create temp table original as
  select to_jsonb(r) as recipe, (select jsonb_agg(to_jsonb(i) order by i.position) from public.recipe_ingredients i
    where i.recipe_id = r.id) as ingredients, (select to_jsonb(s) from public.community_recipes s where s.id = :'s1') as share
  from public.recipes r where r.id = :'r1';

-- A2 has a recipe of their own and a food of their own.
select tests.act_as(:'a2');
select public.save_custom_food(json_build_object('workspace_id', :'ws_a', 'name', 'CH A2 milk', 'kcal', 60,
  'protein', 3, 'carbs', 5, 'fat', 3)::jsonb) as a2food \gset
select set_config('app.plain', format('[{"food_version_id":"%s","serving_label":"g","quantity":100}]', :'oats'), true);
select public.save_recipe(json_build_object('workspace_id', :'ws_a', 'id', :'n2', 'name', 'A2 own', 'yield_servings', 1)::jsonb,
  current_setting('app.plain')::jsonb);
-- What the phone sends: the shared lines, changed, plus one of A2's own foods.
select set_config('app.changed', format('[{"food_version_id":"%s","serving_label":"g","quantity":100},{"food_version_id":"%s","serving_label":"cup","quantity":2},{"food_version_id":"%s","serving_label":"g","quantity":30},{"food_version_id":"%s","serving_label":"g","quantity":10},{"food_version_id":"%s","serving_label":"g","quantity":200},{"food_version_id":"%s","serving_label":"cup","quantity":1}]',
  :'oats', :'a1food', :'coachfood', :'honey', :'a2food', :'a1food'), true);
select set_config('app.recipe', json_build_object('workspace_id', :'ws_a', 'id', :'n1', 'name', 'My oats',
  'yield_servings', 2)::text, true);
-- Call text used by the refusals: share s1, then coach recipe cr1.
select set_config('app.share_call', format('select public.save_changed_recipe(%L, %L, p_share_id := %L)',
  current_setting('app.recipe'), current_setting('app.changed'), :'s1'), true);
select set_config('app.lines_call', format('select public.community_recipe_lines(%L)', :'s1'), true);

-- ---------------------------------------------------------------------------------------------------------------
-- Who cannot read the lines or save from the share
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'b1');
select throws_ok(current_setting('app.lines_call'), '42501', 'not_allowed', 'other workspace: no lines');
select throws_ok(current_setting('app.share_call'), '42501', 'not_allowed', 'other workspace: no save');
select tests.act_as(:'coach_b');
select throws_ok(current_setting('app.lines_call'), '42501', 'not_allowed', 'other coach: no lines');
select throws_ok(current_setting('app.share_call'), '42501', 'not_allowed', 'other coach: no save');
select tests.act_as(:'coach_a');
select throws_ok(current_setting('app.lines_call'), '42501', 'not_allowed', 'the coach: no lines');
select throws_ok(current_setting('app.share_call'), '42501', 'not_allowed', 'the coach: no save');
select tests.act_as(:'a1');
select throws_ok(current_setting('app.lines_call'), '42501', 'not_allowed', 'the author: no lines');
select throws_ok(current_setting('app.share_call'), '42501', 'not_allowed', 'the author: no save');
reset role;
set local role anon;
select throws_ok(current_setting('app.lines_call'), '42501', null, 'anon: no lines');
select throws_ok(current_setting('app.share_call'), '42501', null, 'anon: no save');
reset role;
select tests.act_as(:'a2');
insert into public.community_blocks (workspace_id, blocked_id) values (:'ws_a', :'a1');
select throws_ok(current_setting('app.lines_call'), '42501', 'not_allowed', 'blocked: no lines');
select throws_ok(current_setting('app.share_call'), '42501', 'not_allowed', 'blocked: no save');
reset role;
delete from public.community_blocks where workspace_id = :'ws_a';
update public.community_members set removed_at = now() where workspace_id = :'ws_a' and user_id = :'a2';
select tests.act_as(:'a2');
select throws_ok(current_setting('app.lines_call'), '42501', 'not_allowed', 'removed: no lines');
select throws_ok(current_setting('app.share_call'), '42501', 'not_allowed', 'removed: no save');
reset role;
update public.community_members set removed_at = null where workspace_id = :'ws_a' and user_id = :'a2';

-- ---------------------------------------------------------------------------------------------------------------
-- The lines
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'a2');
select public.community_recipe_lines(:'s1') as lines \gset
select is((select jsonb_agg(jsonb_build_array(l ->> 'food_version_id', l ->> 'serving_label', (l -> 'quantity')::numeric,
    l ->> 'food_kind', l ->> 'source_id') order by o) from jsonb_array_elements(:'lines'::jsonb) with ordinality t(l, o)),
  jsonb_build_array(jsonb_build_array(:'oats', 'g', 80, 'usda', '990201'),
    jsonb_build_array(:'a1food', 'cup', 1, 'custom', null), jsonb_build_array(:'coachfood', 'g', 30, 'custom', null),
    jsonb_build_array(:'honey', 'g', 10, 'custom', null)),
  'one line per shared ingredient, in order; the sharer''s own serving name becomes grams');
select is((select array_agg(k order by k) from jsonb_object_keys(:'lines'::jsonb -> 1 -> 'version') k),
  (select array_agg(k order by k) from unnest(array['id', 'food_id', 'name', 'brand', 'kcal', 'protein_g', 'carbs_g',
    'fat_g', 'fiber_g', 'sugar_g', 'sat_fat_g', 'sodium_mg', 'micros', 'servings']) k),
  'the version has the columns the app reads');
select is((select jsonb_build_array(v -> 'id', v -> 'food_id', v -> 'name', v -> 'brand', v -> 'kcal', v -> 'servings')
    from (select :'lines'::jsonb -> 1 -> 'version' as v) x),
  jsonb_build_array(:'a1food', null, 'CH A1 granola', 'Home', 450.0, '[{"label":"cup","grams":90}]'::jsonb),
  'the sharer''s own food: name and numbers, no food id of theirs');
select is((select jsonb_build_array(:'lines'::jsonb -> 3 -> 'version' -> 'food_id')), '[null]'::jsonb,
  'a deleted food: no food id either');
select is((:'lines'::jsonb -> 2 -> 'version' ->> 'food_id')::uuid,
  (select food_id from public.food_versions where id = :'coachfood'), 'a coach food keeps its food id');
reset role;
select is((select count(*)::int from public.foods where owner_id = :'a2'), 1, 'reading the lines copies nothing');

-- ---------------------------------------------------------------------------------------------------------------
-- Arguments
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'a2');
select throws_ok(format('select public.save_changed_recipe(%L, %L)', current_setting('app.recipe'),
  current_setting('app.changed')), '22023', 'invalid', 'a source is required');
select throws_ok(format('select public.save_changed_recipe(%L, %L, %L, %L)', current_setting('app.recipe'),
  current_setting('app.changed'), :'s1', :'r1'), '22023', 'invalid', 'only one source');
select throws_ok(format('select public.save_changed_recipe(%L, %L, p_share_id := %L)',
  current_setting('app.recipe')::jsonb - 'id', current_setting('app.changed'), :'s1'), '22023', 'invalid',
  'the id made on the phone is required');
select throws_ok(format('select public.save_changed_recipe(%L, %L, p_share_id := %L)',
  current_setting('app.recipe')::jsonb || '{"delete":true}', '[]', :'s1'), '22023', 'invalid', 'delete is refused');
select throws_ok(format('select public.save_changed_recipe(%L, %L, p_share_id := %L)',
  current_setting('app.recipe')::jsonb || jsonb_build_object('workspace_id', :'ws_b'), current_setting('app.changed'), :'s1'),
  '42501', 'not_allowed', 'the copy stays in the share''s workspace');
select throws_ok(format('select public.save_changed_recipe(%L, %L, p_share_id := %L)',
  current_setting('app.recipe')::jsonb || jsonb_build_object('id', :'n2'), current_setting('app.changed'), :'s1'),
  '22023', 'id_used', 'their own ordinary recipe is not overwritten');
select throws_ok(format('select public.save_changed_recipe(%L, %L, p_share_id := %L)',
  current_setting('app.recipe')::jsonb || jsonb_build_object('id', :'r1'), current_setting('app.changed'), :'s1'),
  '22023', 'id_used', 'the sharer''s recipe is not overwritten');
select throws_ok(format('select public.save_changed_recipe(%L, %L, p_share_id := %L)', current_setting('app.recipe'),
  format('[{"food_version_id":"%s","serving_label":"cup","quantity":1},{"food_version_id":"%s","serving_label":"g","quantity":5}]',
    :'a1food', :'a1secret'), :'s1'),
  '42501', 'You cannot use this food.', 'a food of the sharer that was not shared stays private');
reset role;
select is((select count(*)::int from public.foods where owner_id = :'a2'), 1, 'a refused save leaves no food behind');

-- ---------------------------------------------------------------------------------------------------------------
-- Save the changed version of the share
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'a2');
select public.save_changed_recipe(current_setting('app.recipe')::jsonb, current_setting('app.changed')::jsonb,
  p_share_id := :'s1') as saved \gset
select is((:'saved'::jsonb) ->> 'recipe_id', :'n1', 'the copy has the id made on the phone');
select is((select row(owner_id, owner_role, name, is_saved_copy, saved_from_share_id, saved_from_user_id,
    saved_from_recipe_id, notes, current_version_id)::text from public.recipes where id = :'n1'),
  row(:'a2'::uuid, 'client'::text, 'My oats'::text, true, :'s1'::uuid, :'a1'::uuid, null::uuid, null::text,
    ((:'saved'::jsonb) ->> 'version_id')::uuid)::text, 'it is the saver''s own recipe, marked as a copy');
select is((select jsonb_agg(jsonb_build_array(i.name, i.serving_label, i.quantity, i.grams, f.owner_id)
    order by i.position) from public.recipe_ingredients i join public.food_versions v on v.id = i.food_version_id
    join public.foods f on f.id = v.food_id where i.recipe_id = :'n1'),
  jsonb_build_array(jsonb_build_array('CH oats', 'g', 100, 100, null),
    jsonb_build_array('CH A1 granola', 'cup', 2, 180, :'a2'), jsonb_build_array('CH coach whey', 'g', 30, 30, :'coach_a'),
    jsonb_build_array('CH honey', 'g', 10, 10, :'a2'), jsonb_build_array('CH A2 milk', 'g', 200, 200, :'a2'),
    jsonb_build_array('CH A1 granola', 'cup', 1, 90, :'a2')),
  'the changed amounts are saved; foods they cannot use are their own now');
select is((select count(*)::int from public.foods where owner_id = :'a2'), 3, 'each food is copied once');
select is(public.recipe_source_line(:'n1'), 'Shared by Client A1', 'the source line names the sharer');
reset role;
select is((select row(to_jsonb(r), (select jsonb_agg(to_jsonb(i) order by i.position) from public.recipe_ingredients i
    where i.recipe_id = r.id), (select to_jsonb(s) from public.community_recipes s where s.id = :'s1'))::text
    from public.recipes r where r.id = :'r1'),
  (select row(recipe, ingredients, share)::text from original), 'the original recipe and share are unchanged');

select tests.act_as(:'a2');
select is(public.save_changed_recipe(current_setting('app.recipe')::jsonb, current_setting('app.changed')::jsonb,
  p_share_id := :'s1'), :'saved'::jsonb, 'a retry returns the same copy and version');
select is((select count(*)::int from public.foods where owner_id = :'a2'), 3, 'a retry copies no food again');
select is((public.save_changed_recipe(current_setting('app.recipe')::jsonb || '{"name":"My oats 2"}',
  current_setting('app.changed')::jsonb, p_share_id := :'s1')) ->> 'recipe_id', :'n1', 'the same id again updates it');
select is((select name from public.recipes where id = :'n1'), 'My oats 2', 'with the new name');
select throws_ok(format('select public.save_changed_recipe(%L, %L, p_share_id := %L)',
  current_setting('app.recipe')::jsonb || jsonb_build_object('id', :'n3'), current_setting('app.changed'), :'s1'),
  '22023', 'already_saved', 'one live copy per share');
select is((public.save_community_recipe(:'s1', :'n3')) ->> 'recipe_id', :'n1', 'Save to Mine returns that copy too');
select throws_ok(format('select public.share_community_recipe(%L, %L)', :'n1', :'post2'), '42501', 'cannot_share',
  'the copy cannot be shared again');

-- The same limit of 1000 custom foods as save_community_recipe (one helper).
reset role;
insert into public.foods (kind, workspace_id, owner_id, owner_role, name)
select 'custom', :'ws_a', :'a3', 'client', 'CH filler ' || g from generate_series(1, 1000) g;
select tests.act_as(:'a3');
select throws_ok(format('select public.save_changed_recipe(%L, %L, p_share_id := %L)',
  current_setting('app.recipe')::jsonb || jsonb_build_object('id', :'n3'),
  format('[{"food_version_id":"%s","serving_label":"cup","quantity":1}]', :'a1food'), :'s1'),
  '54000', 'You have reached the limit of 1000 custom foods.', 'the custom food limit holds');

-- ---------------------------------------------------------------------------------------------------------------
-- A stopped share
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'a1');
select public.stop_community_recipe(:'s1');
select tests.act_as(:'a2');
select throws_ok(current_setting('app.lines_call'), '42501', 'not_allowed', 'stopped: no lines');
select throws_ok(current_setting('app.share_call'), '42501', 'not_allowed', 'stopped: no save');

-- ---------------------------------------------------------------------------------------------------------------
-- A coach recipe
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'coach_a');
select set_config('app.coach_ings', format('[{"food_version_id":"%s","serving_label":"g","quantity":50},{"food_version_id":"%s","serving_label":"g","quantity":30}]',
  :'oats', :'coachfood'), true);
select public.save_recipe(json_build_object('workspace_id', :'ws_a', 'id', x.id, 'name', x.name, 'yield_servings', 1)::jsonb,
  current_setting('app.coach_ings')::jsonb)
from (values (:'cr1'::uuid, 'Coach bowl'), (:'cr_hidden'::uuid, 'Coach hidden'), (:'cr_all'::uuid, 'Coach all')) x(id, name);
select public.share_recipe(:'cr1', array[:'a2']::uuid[]);
reset role;
create temp table coach_original as select to_jsonb(r) as recipe,
  (select jsonb_agg(to_jsonb(i) order by i.position) from public.recipe_ingredients i where i.recipe_id = r.id) as ingredients
  from public.recipes r where r.id = :'cr1';
select set_config('app.coach_recipe', json_build_object('workspace_id', :'ws_a', 'id', :'c1', 'name', 'My bowl',
  'yield_servings', 1)::text, true);
select set_config('app.coach_call', format('select public.save_changed_recipe(%L, %L, p_source_recipe := %L)',
  current_setting('app.coach_recipe'), current_setting('app.coach_ings'), :'cr1'), true);

select tests.act_as(:'a3');
select throws_ok(current_setting('app.coach_call'), '42501', 'not_allowed', 'a client it is not shared with');
select tests.act_as(:'b1');
select throws_ok(current_setting('app.coach_call'), '42501', 'not_allowed', 'another workspace''s client');
select tests.act_as(:'coach_b');
select throws_ok(current_setting('app.coach_call'), '42501', 'not_allowed', 'another workspace''s coach');
select tests.act_as(:'coach_a');
select throws_ok(current_setting('app.coach_call'), '42501', 'not_allowed', 'the coach has no Mine');
reset role;
set local role anon;
select throws_ok(current_setting('app.coach_call'), '42501', null, 'anon');
reset role;
select tests.act_as(:'a2');
select throws_ok(format('select public.save_changed_recipe(%L, %L, p_source_recipe := %L)',
  current_setting('app.coach_recipe'), current_setting('app.coach_ings'), :'cr_hidden'), '42501', 'not_allowed',
  'a coach recipe not shared with them');
select throws_ok(format('select public.save_changed_recipe(%L, %L, p_source_recipe := %L)',
  current_setting('app.coach_recipe'), current_setting('app.coach_ings'), :'n2'), '42501', 'not_allowed',
  'their own recipe is not a coach recipe');
reset role;
update public.app_config set billing_enforced = true, billing_lock_min_build = 30;
insert into public.paused_clients (workspace_id, user_id) values (:'ws_a', :'a2') on conflict do nothing;
select tests.act_as(:'a2');
select throws_ok(current_setting('app.coach_call'), '42501', 'not_allowed', 'a paused client');
reset role;
delete from public.paused_clients where workspace_id = :'ws_a';
update public.app_config set billing_enforced = false, billing_lock_min_build = null;

select tests.act_as(:'a2');
select public.save_changed_recipe(current_setting('app.coach_recipe')::jsonb, current_setting('app.coach_ings')::jsonb,
  p_source_recipe := :'cr1') as coach_saved \gset
select is((select row(owner_id, owner_role, is_saved_copy, saved_from_recipe_id, saved_from_share_id,
    saved_from_user_id)::text from public.recipes where id = :'c1'),
  row(:'a2'::uuid, 'client'::text, true, :'cr1'::uuid, null::uuid, null::uuid)::text,
  'the coach recipe copy is the client''s own, marked as a copy');
select is(public.recipe_source_line(:'c1'), null, 'no source line on a coach recipe copy');
select is(public.save_changed_recipe(current_setting('app.coach_recipe')::jsonb, current_setting('app.coach_ings')::jsonb,
  p_source_recipe := :'cr1'), :'coach_saved'::jsonb, 'a retry returns the same coach copy');
select throws_ok(format('select public.save_changed_recipe(%L, %L, p_source_recipe := %L)',
  current_setting('app.coach_recipe')::jsonb || jsonb_build_object('id', :'c2'), current_setting('app.coach_ings'), :'cr1'),
  '22023', 'already_saved', 'one live copy per coach recipe');
select throws_ok(format('select public.share_community_recipe(%L, %L)', :'c1', :'post2'), '42501', 'cannot_share',
  'a coach recipe copy cannot be shared');
select tests.act_as(:'coach_a');
select public.set_recipe_audience(:'cr_all', 'all');
select tests.act_as(:'a2');
select throws_ok(format('select public.save_changed_recipe(%L, %L, p_source_recipe := %L)',
  current_setting('app.coach_recipe'), current_setting('app.coach_ings'), :'cr_all'), '22023', 'id_used',
  'a copy of one source is not reused for another');
select tests.act_as(:'a3');
select is((public.save_changed_recipe(current_setting('app.coach_recipe')::jsonb || jsonb_build_object('id', :'c3'),
  current_setting('app.coach_ings')::jsonb, p_source_recipe := :'cr_all')) ->> 'recipe_id', :'c3',
  'an all-clients coach recipe can be copied');
select is((select count(*)::int from public.recipes where id = :'c1'), 0, 'another client sees nothing of A2''s copy');
reset role;
select is((select row(to_jsonb(r), (select jsonb_agg(to_jsonb(i) order by i.position) from public.recipe_ingredients i
    where i.recipe_id = r.id))::text from public.recipes r where r.id = :'cr1'),
  (select row(recipe, ingredients)::text from coach_original), 'the coach recipe is unchanged');
delete from public.workspace_members where workspace_id = :'ws_a' and user_id = :'a2';
select tests.act_as(:'a2');
select throws_ok(current_setting('app.coach_call'), '42501', 'not_allowed', 'a client who was removed');
reset role;
select set_config('request.jwt.claims', '', true);
select lives_ok(format('delete from public.workspaces where id = %L', :'ws_a'), 'the workspace can still be deleted');

select * from finish();
rollback;
