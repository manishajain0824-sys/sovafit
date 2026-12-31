begin;
select plan(93);

-- One recipe list, database part (20261230450000_one_recipe_list.sql). Recipes and coach Meals each get an audience
-- ('picked' | 'all'); Meals can be shared with picked clients (coach_meal_shares). Defaults keep today's rule: every
-- current client sees every live Meal, a coach recipe only when shared. Nothing is moved or deleted.
-- Workspace A: coach A, clients A1, A2, A3 (removed later), A4 (joins later). Workspace B: coach B, client B1.
select tests.create_user('orl-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('orl-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('orl-a2@t.local', 'Client A2') as a2 \gset
select tests.create_user('orl-a3@t.local', 'Client A3') as a3 \gset
select tests.create_user('orl-a4@t.local', 'Client A4') as a4 \gset
select tests.create_user('orl-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('orl-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('ORL A', :'coach_a') as ws_a \gset
select tests.create_workspace('ORL B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_a', :'a3');
select tests.add_client(:'ws_b', :'b1');
select gen_random_uuid() as cm_all, gen_random_uuid() as cm_pick, gen_random_uuid() as cm_gone, gen_random_uuid() as cm_plan,
  gen_random_uuid() as cm_b, gen_random_uuid() as cm_unsaved, gen_random_uuid() as ph \gset

-- ---------------------------------------------------------------------------------------------------------------
-- Structure
-- ---------------------------------------------------------------------------------------------------------------
select col_default_is('public', 'coach_meals', 'audience', 'all'::text, 'a Meal is for all clients by default (as today)');
select col_default_is('public', 'recipes', 'audience', 'picked'::text, 'a recipe is for picked clients by default (as today)');
select is((select count(*)::int from public.coach_meals where audience <> 'all' or shared_all_at is not null), 0,
  'every existing Meal is for all clients and rings nobody');
select is((select count(*)::int from public.recipes where audience <> 'picked' or shared_all_at is not null), 0,
  'every existing recipe stays for picked clients');
select ok((select c.relrowsecurity from pg_class c where c.oid = 'public.coach_meal_shares'::regclass),
  'RLS is on for coach_meal_shares');
select ok(exists (select 1 from pg_policies where tablename = 'coach_meal_shares' and policyname = 'coach_two_step'
  and permissive = 'RESTRICTIVE'), 'coach_meal_shares has the two-step policy');
select ok(not has_table_privilege('anon', 'public.coach_meal_shares', 'select')
  and not has_table_privilege('authenticated', 'public.coach_meal_shares', 'insert,update,delete'),
  'nobody writes coach_meal_shares directly; anon reads nothing');
select ok(not has_column_privilege('authenticated', 'public.coach_meals', 'audience', 'update')
  and not has_column_privilege('authenticated', 'public.coach_meals', 'audience', 'insert')
  and not has_column_privilege('authenticated', 'public.coach_meals', 'shared_all_at', 'update'),
  'a Meal''s audience changes only through set_coach_meal_audience');
select ok((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) from pg_proc p
  where p.oid in ('public.set_recipe_audience(uuid, text)'::regprocedure, 'public.set_coach_meal_audience(uuid, text)'::regprocedure,
    'public.share_coach_meal(uuid, uuid[])'::regprocedure, 'public.unshare_coach_meal(uuid, uuid[])'::regprocedure,
    'public.share_recipes_and_meals(uuid[], uuid[], uuid[], boolean)'::regprocedure,
    'public.can_access_coach_meal_photo(text, boolean)'::regprocedure,
    'private.coach_meal_share_add(uuid, uuid[], uuid)'::regprocedure)),
  'the functions are security definer with an empty search_path');
select ok((select bool_and(not has_function_privilege('anon', f, 'execute') and not has_function_privilege('service_role', f, 'execute')
    and has_function_privilege('authenticated', f, 'execute'))
  from unnest(array['public.set_recipe_audience(uuid, text)', 'public.set_coach_meal_audience(uuid, text)',
    'public.share_coach_meal(uuid, uuid[])', 'public.unshare_coach_meal(uuid, uuid[])',
    'public.share_recipes_and_meals(uuid[], uuid[], uuid[], boolean)']) f),
  'only signed-in users call the sharing functions');
select ok(not has_function_privilege('authenticated', 'private.coach_meal_share_add(uuid, uuid[], uuid)', 'execute')
  and not has_function_privilege('service_role', 'private.coach_meal_share_add(uuid, uuid[], uuid)', 'execute'),
  'nobody calls the private share helper');

-- ---------------------------------------------------------------------------------------------------------------
-- Fixtures the way the apps make them (defaults only): Meals by direct insert, recipes by save_recipe + share_recipe.
-- ---------------------------------------------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
set local role service_role;
select public.cache_external_food('{"kind":"usda","source_id":"881001","name":"ORL rice","kcal":130,"protein":2.7,"carbs":28,"fat":0.3}'::jsonb) as rice \gset
reset role;
select set_config('app.ings', format('[{"food_version_id":"%s","serving_label":"g","quantity":200}]', :'rice'), true);

select tests.act_as(:'coach_a');
insert into public.coach_meals (id, workspace_id, name, calories, ingredients, photo_path, photo_thumb_path, photo_width, photo_height)
values (:'cm_all', :'ws_a', 'Oats', 400, '60 g oats', :'ws_a' || '/' || :'cm_all' || '-' || :'ph' || '.webp',
  :'ws_a' || '/' || :'cm_all' || '-' || :'ph' || '-thumb.webp', 100, 100);
insert into public.coach_meals (id, workspace_id, name, calories, ingredients, photo_path, photo_thumb_path, photo_width, photo_height)
values (:'cm_pick', :'ws_a', 'Chili', 500, 'beans', :'ws_a' || '/' || :'cm_pick' || '-' || :'ph' || '.webp',
  :'ws_a' || '/' || :'cm_pick' || '-' || :'ph' || '-thumb.webp', 100, 100);
insert into public.coach_meals (id, workspace_id, name) values (:'cm_gone', :'ws_a', 'Old soup');
update public.coach_meals set deleted_at = now() where id = :'cm_gone';
insert into public.coach_meals (id, workspace_id, name, ingredients) values (:'cm_plan', :'ws_a', 'Plan stew', '1 kg beef');
insert into storage.objects (bucket_id, name) values
  ('coach-meal-photos', :'ws_a' || '/' || :'cm_all' || '-' || :'ph' || '.webp'),
  ('coach-meal-photos', :'ws_a' || '/' || :'cm_pick' || '-' || :'ph' || '.webp'),
  ('coach-meal-photos', :'ws_a' || '/' || :'cm_unsaved' || '-' || :'ph' || '.webp');
select (public.save_recipe(json_build_object('workspace_id', :'ws_a', 'name', 'Rice bowl', 'yield_servings', 2)::jsonb,
  current_setting('app.ings')::jsonb)) ->> 'recipe_id' as r_all \gset
select (public.save_recipe(json_build_object('workspace_id', :'ws_a', 'name', 'Rice pot', 'yield_servings', 2)::jsonb,
  current_setting('app.ings')::jsonb)) ->> 'recipe_id' as r_pick \gset
select (public.save_recipe(json_build_object('workspace_id', :'ws_a', 'name', 'Rice secret', 'yield_servings', 2)::jsonb,
  current_setting('app.ings')::jsonb)) ->> 'recipe_id' as r_none \gset
select public.share_recipe(:'r_pick', array[:'a1']::uuid[]);
select tests.act_as(:'a2');
select (public.save_recipe(json_build_object('workspace_id', :'ws_a', 'name', 'A2 rice', 'yield_servings', 1)::jsonb,
  current_setting('app.ings')::jsonb)) ->> 'recipe_id' as r_a2 \gset
select tests.act_as(:'coach_b');
insert into public.coach_meals (id, workspace_id, name) values (:'cm_b', :'ws_b', 'B bowl');
select (public.save_recipe(json_build_object('workspace_id', :'ws_b', 'name', 'B rice', 'yield_servings', 1)::jsonb,
  current_setting('app.ings')::jsonb)) ->> 'recipe_id' as r_b \gset
select public.share_recipe(:'r_b', array[:'b1']::uuid[]);
reset role;

-- ---------------------------------------------------------------------------------------------------------------
-- Visible before = visible after. pg_temp.seen() signs in as every current client in the database (seed rows too)
-- and lists the Meals and coach / own recipes RLS shows them in that workspace. pg_temp.old_rule() is the rule before
-- this migration, written out: every live Meal of the workspace; a live coach recipe with a share row; own live recipes.
-- ---------------------------------------------------------------------------------------------------------------
create function pg_temp.seen() returns table (client uuid, kind text, id uuid)
language plpgsql as $$
declare
  m record;
begin
  for m in select w.workspace_id, w.user_id from public.workspace_members w where w.role = 'client' loop
    perform tests.act_as(m.user_id);
    return query select m.user_id, 'meal'::text, c.id from public.coach_meals c where c.workspace_id = m.workspace_id;
    return query select m.user_id, 'recipe'::text, r.id from public.recipes r where r.workspace_id = m.workspace_id;
    reset role;
  end loop;
end;
$$;
create function pg_temp.old_rule() returns table (client uuid, kind text, id uuid)
language sql as $$
  select w.user_id, 'meal', c.id from public.workspace_members w
    join public.coach_meals c on c.workspace_id = w.workspace_id and c.deleted_at is null
  where w.role = 'client'
  union all
  select w.user_id, 'recipe', r.id from public.workspace_members w
    join public.recipes r on r.workspace_id = w.workspace_id and r.deleted_at is null
  where w.role = 'client'
    and ((r.owner_role = 'client' and r.owner_id = w.user_id)
      or (r.owner_role = 'coach' and exists (select 1 from public.recipe_shares s where s.recipe_id = r.id and s.client_id = w.user_id)));
$$;
select ok((select count(*) from pg_temp.old_rule()) > 0, 'the before/after check has rows to compare');
select set_eq('select client, kind, id from pg_temp.seen()', 'select client, kind, id from pg_temp.old_rule()',
  'with the defaults, every client sees exactly the Meals and recipes they saw before (every client, every item)');
select ok(not exists (select 1 from pg_temp.seen() s where s.kind = 'meal' and s.id = :'cm_gone'::uuid), 'a removed Meal stays hidden');

-- ---------------------------------------------------------------------------------------------------------------
-- set_recipe_audience / set_coach_meal_audience
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'coach_a');
select lives_ok(format($$select public.set_recipe_audience(%L, 'all')$$, :'r_all'), 'coach A gives a recipe to all clients');
select ok((select audience = 'all' and shared_all_at is not null from public.recipes where id = :'r_all'),
  'the recipe is for all clients and remembers when (for the "new recipes" line)');
select shared_all_at as r_all_at from public.recipes where id = :'r_all' \gset
select lives_ok(format($$select public.set_recipe_audience(%L, 'all')$$, :'r_all'), 'setting all again is fine');
select is((select shared_all_at from public.recipes where id = :'r_all'), :'r_all_at'::timestamptz,
  'setting all again keeps the first time (nobody is told twice)');
select throws_ok(format($$select public.set_recipe_audience(%L, 'everyone')$$, :'r_all'), '22023', null, 'an unknown audience is refused');
select throws_ok(format($$select public.set_recipe_audience(%L, 'all')$$, :'r_a2'), '42501', null,
  'a client''s own recipe cannot be given to all clients');
select lives_ok(format($$select public.set_coach_meal_audience(%L, 'picked')$$, :'cm_pick'), 'coach A narrows a Meal');
select lives_ok(format($$select public.share_coach_meal(%L, array[%L]::uuid[])$$, :'cm_pick', :'a1'), 'and shares it with A1');
select is(public.share_coach_meal(:'cm_pick', array[:'a1']::uuid[]), 0, 'sharing again adds nothing');
select is((select audience || ':' || coalesce(shared_all_at::text, '-') from public.coach_meals where id = :'cm_pick'), 'picked:-',
  'a narrowed Meal is for picked clients');

select tests.act_as(:'coach_b');
select throws_ok(format($$select public.set_recipe_audience(%L, 'all')$$, :'r_none'), '42501', null,
  'coach B cannot change a recipe of workspace A');
select throws_ok(format($$select public.set_coach_meal_audience(%L, 'all')$$, :'cm_pick'), '42501', null,
  'coach B cannot change a Meal of workspace A');
select throws_ok(format($$select public.share_coach_meal(%L, array[%L]::uuid[])$$, :'cm_pick', :'b1'), '42501', null,
  'coach B cannot share a Meal of workspace A');
select throws_ok(format($$select public.unshare_coach_meal(%L, array[%L]::uuid[])$$, :'cm_pick', :'a1'), '42501', null,
  'coach B cannot unshare a Meal of workspace A');
select tests.act_as(:'coach_a');
select throws_ok(format($$select public.share_coach_meal(%L, array[%L]::uuid[])$$, :'cm_pick', :'b1'), '42501', null,
  'coach A cannot share a Meal with a client of workspace B');
select tests.act_as(:'a1');
select throws_ok(format($$select public.set_recipe_audience(%L, 'all')$$, :'r_none'), '42501', null,
  'a client cannot change a recipe''s audience');
select throws_ok(format($$select public.set_coach_meal_audience(%L, 'picked')$$, :'cm_all'), '42501', null,
  'a client cannot narrow a Meal');
select throws_ok(format($$select public.share_coach_meal(%L, array[%L]::uuid[])$$, :'cm_pick', :'a2'), '42501', null,
  'a client cannot share a Meal with another client');

-- Two-step: a coach whose session the coach website did not vouch for is refused inside every definer function.
select tests.act_as_session(:'coach_a', gen_random_uuid(), 'aal1');
select throws_ok(format($$select public.set_recipe_audience(%L, 'all')$$, :'r_none'), '42501', null,
  'a coach without two-step cannot change a recipe''s audience');
select throws_ok(format($$select public.set_coach_meal_audience(%L, 'all')$$, :'cm_pick'), '42501', null,
  'a coach without two-step cannot change a Meal''s audience');
select throws_ok(format($$select public.share_coach_meal(%L, array[%L]::uuid[])$$, :'cm_pick', :'a2'), '42501', null,
  'a coach without two-step cannot share a Meal');
select throws_ok(format($$select public.unshare_coach_meal(%L, array[%L]::uuid[])$$, :'cm_pick', :'a1'), '42501', null,
  'a coach without two-step cannot unshare a Meal');
select throws_ok(format($$select public.share_recipes_and_meals(array[%L]::uuid[], '{}', array[%L]::uuid[], false)$$, :'r_none', :'a2'),
  '42501', null, 'a coach without two-step cannot share several');
select is((select count(*)::int from public.coach_meal_shares), 0, 'a coach without two-step reads no Meal shares');

-- ---------------------------------------------------------------------------------------------------------------
-- What each person sees now
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'a1');
select set_eq('select id from public.coach_meals', array[:'cm_all', :'cm_pick', :'cm_plan']::uuid[],
  'A1 sees the all-clients Meals and the Meal shared with them');
select set_eq('select id from public.recipes', array[:'r_all', :'r_pick']::uuid[],
  'A1 sees the all-clients recipe and the one shared with them');
select set_eq('select coach_meal_id from public.coach_meal_shares', array[:'cm_pick']::uuid[], 'A1 sees their own Meal share');
select tests.act_as(:'a2');
select set_eq('select id from public.coach_meals', array[:'cm_all', :'cm_plan']::uuid[], 'A2 does not see the narrowed Meal');
select set_eq('select id from public.recipes', array[:'r_all', :'r_a2']::uuid[], 'A2 sees the all-clients recipe and their own');
select is((select count(*)::int from public.coach_meal_shares), 0, 'A2 does not see A1''s Meal share');
select is((select count(*)::int from public.recipe_ingredients where recipe_id = :'r_all'), 1,
  'A2 reads the ingredients of the all-clients recipe');
select is((select count(*)::int from public.recipe_versions where recipe_id = :'r_none'), 0,
  'A2 reads nothing of a recipe not given to them');
select is((select count(*)::int from storage.objects where bucket_id = 'coach-meal-photos'), 1,
  'A2 reads only the photo of the Meal they can see');
select tests.act_as(:'a1');
select is((select count(*)::int from storage.objects where bucket_id = 'coach-meal-photos'), 2,
  'A1 reads the photos of both Meals they can see, not a photo saved before its Meal');
select tests.act_as(:'b1');
select set_eq('select id from public.coach_meals', array[:'cm_b']::uuid[], 'B1 sees only workspace B''s Meals');
select set_eq('select id from public.recipes', array[:'r_b']::uuid[], 'B1 sees nothing of workspace A, even all-clients recipes');
select is((select count(*)::int from storage.objects where bucket_id = 'coach-meal-photos'), 0, 'B1 reads no photos of workspace A');
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.coach_meal_shares where workspace_id = :'ws_a'), 0, 'coach B reads no Meal shares of A');
select is((select count(*)::int from storage.objects where bucket_id = 'coach-meal-photos'), 0, 'coach B reads no photos of A');
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.coach_meal_shares), 1, 'coach A reads the Meal shares of A');
select is((select count(*)::int from storage.objects where bucket_id = 'coach-meal-photos'), 3,
  'coach A reads every photo of A, one saved before its Meal too');
reset role;
select ok(private.recipe_usable_by((select r from public.recipes r where id = :'r_all'), :'ws_a', :'a2'),
  'logging rule: A2 may log the all-clients recipe');
select ok(not private.recipe_usable_by((select r from public.recipes r where id = :'r_none'), :'ws_a', :'a2'),
  'logging rule: A2 may not log a recipe not given to them');
select ok(not private.recipe_usable_by((select r from public.recipes r where id = :'r_all'), :'ws_b', :'b1'),
  'logging rule: a client of workspace B may not log A''s all-clients recipe');

-- A new client gets every all-clients item, nothing picked for others.
select tests.add_client(:'ws_a', :'a4');
select tests.act_as(:'a4');
select set_eq('select id from public.coach_meals', array[:'cm_all', :'cm_plan']::uuid[], 'a new client sees the all-clients Meals');
select set_eq('select id from public.recipes', array[:'r_all']::uuid[], 'a new client sees the all-clients recipe, no picked one');

-- A removed client sees nothing, all-clients items and their own shares included.
select tests.act_as(:'coach_a');
select public.remove_client(:'ws_a', :'a1');
select tests.act_as(:'a1');
select is((select count(*)::int from public.coach_meals), 0, 'a removed client sees no Meals');
select is((select count(*)::int from public.recipes), 0, 'a removed client sees no recipes');
select is((select count(*)::int from public.coach_meal_shares), 0, 'a removed client sees no Meal shares');
select is((select count(*)::int from storage.objects where bucket_id = 'coach-meal-photos'), 0, 'a removed client reads no Meal photos');
reset role;
select ok(not private.recipe_usable_by((select r from public.recipes r where id = :'r_all'), :'ws_a', :'a1')
  or not public.is_client_in(:'ws_a', :'a1'), 'a removed client is not a client (the callers check membership)');

-- ---------------------------------------------------------------------------------------------------------------
-- share_recipes_and_meals: several items, add only
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'coach_a');
select throws_ok($$select public.share_recipes_and_meals('{}', '{}', '{}', true)$$, '22023', null, 'nothing chosen is refused');
select throws_ok(format($$select public.share_recipes_and_meals(array[%L]::uuid[], '{}', '{}', false)$$, :'r_none'), '22023', null,
  'no client and not all clients is refused');
select throws_ok(format($$select public.share_recipes_and_meals(array[%L, null]::uuid[], '{}', array[%L]::uuid[], false)$$,
  :'r_none', :'a2'), '22023', null, 'an empty id is refused');
select throws_ok(format($$select public.share_recipes_and_meals((select array_agg(gen_random_uuid()) from generate_series(1, 101)), '{}', array[%L]::uuid[], false)$$,
  :'a2'), '22023', null, 'more than 100 items is refused');
select throws_ok(format($$select public.share_recipes_and_meals(array[%L, %L]::uuid[], '{}', array[%L]::uuid[], false)$$,
  :'r_none', :'r_b', :'a2'), '42501', null, 'an item of another workspace makes the whole share fail');
select throws_ok(format($$select public.share_recipes_and_meals(array[%L]::uuid[], '{}', array[%L]::uuid[], false)$$,
  :'r_a2', :'a4'), '42501', null, 'a client''s own recipe cannot be shared');
select throws_ok(format($$select public.share_recipes_and_meals(array[%L]::uuid[], '{}', array[%L, %L]::uuid[], false)$$,
  :'r_none', :'a2', :'b1'), '42501', null, 'a client of another workspace makes the whole share fail');
select is((select count(*)::int from public.recipe_shares where recipe_id = :'r_none'), 0, 'a refused share adds nothing');

select is(public.share_recipes_and_meals(array[:'r_all', :'r_none']::uuid[], array[:'cm_all', :'cm_pick']::uuid[],
  array[:'a2']::uuid[], false), '{"shares_added": 4, "set_to_all": 0}'::jsonb,
  'sharing two recipes and two Meals with A2 adds four shares');
select is((select audience from public.recipes where id = :'r_all'), 'all', 'an all-clients recipe stays all clients (add only)');
select is((select audience from public.coach_meals where id = :'cm_all'), 'all', 'an all-clients Meal stays all clients (add only)');
select is((select count(*)::int from public.coach_meal_shares where coach_meal_id = :'cm_pick'), 2,
  'the earlier share stays (add only)');
select is(public.share_recipes_and_meals(array[:'r_none']::uuid[], array[:'cm_pick']::uuid[], '{}', true),
  '{"shares_added": 0, "set_to_all": 2}'::jsonb, 'all clients sets both chosen items to all clients');
select ok((select audience = 'all' and shared_all_at is not null from public.recipes where id = :'r_none')
  and (select audience = 'all' and shared_all_at is not null from public.coach_meals where id = :'cm_pick'),
  'both are for all clients, with the time');

-- Turning all clients off leaves exactly the clients with a share.
select lives_ok(format($$select public.set_coach_meal_audience(%L, 'picked')$$, :'cm_pick'), 'coach A turns all clients off');
select tests.act_as(:'a4');
select is((select count(*)::int from public.coach_meals where id = :'cm_pick'), 0, 'A4 (never ticked) loses it');
select tests.act_as(:'a2');
select is((select count(*)::int from public.coach_meals where id = :'cm_pick'), 1, 'A2 (ticked) keeps it');
select tests.act_as(:'coach_a');
select is(public.unshare_coach_meal(:'cm_pick', array[:'a2']::uuid[]), 1, 'coach A stops sharing it with A2');
select tests.act_as(:'a2');
select is((select count(*)::int from public.coach_meals where id = :'cm_pick'), 0, 'A2 no longer sees it');

-- ---------------------------------------------------------------------------------------------------------------
-- Assigning a meal plan shares its Meals (so a narrowed Meal in a plan keeps its ingredients for the shopping list)
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'coach_a');
select public.set_coach_meal_audience(:'cm_plan', 'picked');
select (public.save_meal_plan(json_build_object('workspace_id', :'ws_a', 'name', 'ORL plan', 'cycle_weeks', 1,
  'items', jsonb_build_array(jsonb_build_object('week', 1, 'day', 1, 'slot', 'Dinner', 'position', 0, 'kind', 'coach_meal',
    'coach_meal_id', :'cm_plan')))::jsonb)) ->> 'plan_id' as plan \gset
select lives_ok(format('select public.assign_meal_plan(%L, array[%L]::uuid[], current_date, 1)', :'plan', :'a4'),
  'coach A assigns a plan with a narrowed Meal to A4');
select is((select shared_by from public.coach_meal_shares where coach_meal_id = :'cm_plan' and client_id = :'a4'), :'coach_a'::uuid,
  'the plan''s Meal is shared with A4');
select tests.act_as(:'a4');
select is((select ingredients from public.coach_meals where id = :'cm_plan'), '1 kg beef', 'A4 reads the plan Meal''s ingredients');
select tests.act_as(:'a2');
select is((select count(*)::int from public.coach_meals where id = :'cm_plan'), 0, 'A2 (no plan) does not');

-- Editing one day of an assigned plan to include a narrowed Meal shares it with that client.
reset role;
select id as asg_a4 from public.client_meal_plans where client_id = :'a4' \gset
select gen_random_uuid() as cm_day \gset
select tests.act_as(:'coach_a');
insert into public.coach_meals (id, workspace_id, name, ingredients) values (:'cm_day', :'ws_a', 'Day curry', '200 g lentils');
select public.set_coach_meal_audience(:'cm_day', 'picked');
select tests.act_as(:'a4');
select is((select count(*)::int from public.coach_meals where id = :'cm_day'), 0, 'A4 does not see the narrowed Meal yet');
select tests.act_as(:'coach_a');
select public.set_meal_plan_day(:'asg_a4', current_date + 1, 'Dinner',
  jsonb_build_array(jsonb_build_object('kind', 'coach_meal', 'coach_meal_id', :'cm_day', 'position', 0)));
select is((select shared_by from public.coach_meal_shares where coach_meal_id = :'cm_day' and client_id = :'a4'), :'coach_a'::uuid,
  'putting it on a plan day shares it with A4');
select tests.act_as(:'a4');
select is((select ingredients from public.coach_meals where id = :'cm_day'), '200 g lentils', 'A4 reads that Meal''s ingredients');

-- The recipe book shows an all-clients recipe as shared, with its photo; a recipe picked for others has neither.
reset role;
update public.recipes set photo_path = workspace_id || '/' || id || '-' || :'ph' || '.webp',
  photo_thumb_path = workspace_id || '/' || id || '-' || :'ph' || '-thumb.webp', photo_width = 100, photo_height = 100
  where id in (:'r_all', :'r_pick');
select tests.act_as(:'coach_a');
select public.set_meal_plan_day(:'asg_a4', current_date + 1, 'Snack',
  jsonb_build_array(jsonb_build_object('kind', 'pick', 'position', 0, 'kcal', 300, 'protein', 20, 'carbs', 30, 'fat', 10)));
select tests.act_as(:'a4');
select is((select shared::text || ':' || coalesce(photo_thumb_path, '-') from public.meal_plan_recipe_book(:'asg_a4')
  where recipe_id = :'r_all'), 'true:' || :'ws_a' || '/' || :'r_all' || '-' || :'ph' || '-thumb.webp',
  'the book: an all-clients recipe is shared, with its photo, for a client with no share row');
select is((select shared::text || ':' || coalesce(photo_thumb_path, '-') from public.meal_plan_recipe_book(:'asg_a4')
  where recipe_id = :'r_pick'), 'false:-', 'the book: a recipe picked for another client is not shared, no photo');

select * from finish();
rollback;
