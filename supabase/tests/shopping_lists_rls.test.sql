begin;
select plan(103);

-- Shopping lists (20261221000000_shopping_lists.sql): client-only. The client reads and writes their own lists and
-- items; a coach, another client, another workspace and anon get nothing. Plan cases 1-12 from
-- docs/superpowers/plans/2026-12-20-shopping-list.md. Workspace A: coach A, clients A1, A2. Workspace B: coach B, B1.
select tests.create_user('sl-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('sl-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('sl-a2@t.local', 'Client A2') as a2 \gset
select tests.create_user('sl-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('sl-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('SL A', :'coach_a') as ws_a \gset
select tests.create_workspace('SL B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_b', :'b1');
select date_trunc('week', current_date)::date as mon, (date_trunc('week', current_date)::date + 7) as mon2,
  (date_trunc('week', current_date)::date + 2) as wed,
  gen_random_uuid() as pl, gen_random_uuid() as ol, gen_random_uuid() as tl, gen_random_uuid() as a2l,
  gen_random_uuid() as bl, gen_random_uuid() as i_ban, gen_random_uuid() as i_milk, gen_random_uuid() as i_oats,
  gen_random_uuid() as i_tmp \gset

-- ---------- Structure ----------
select ok((select bool_and(relrowsecurity) from pg_class
  where oid in ('public.shopping_lists'::regclass, 'public.shopping_list_items'::regclass)), 'RLS is on for both tables');
select ok(not has_table_privilege('anon', 'public.shopping_lists', 'select,insert,update,delete')
  and not has_table_privilege('anon', 'public.shopping_list_items', 'select,insert,update,delete')
  and not has_table_privilege('service_role', 'public.shopping_lists', 'select,insert,update,delete')
  and not has_table_privilege('service_role', 'public.shopping_list_items', 'select,insert,update,delete'),
  'anon and service role have no table rights');
select ok(has_table_privilege('authenticated', 'public.shopping_lists', 'select,insert,update,delete')
  and has_table_privilege('authenticated', 'public.shopping_list_items', 'select,insert,update,delete'),
  'signed-in users write directly (under RLS)');
select ok(exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'shopping_lists'
  and policyname = 'coach_two_step' and permissive = 'RESTRICTIVE'), 'shopping_lists has the restrictive two-step policy (catalog rule)');
select is((select array_agg(policyname::text || ':' || cmd || ':' || permissive || ':' || array_to_string(roles, ',')
    order by policyname) from pg_policies where schemaname = 'public' and tablename = 'shopping_lists'),
  array['coach_two_step:ALL:RESTRICTIVE:authenticated', 'shopping_lists_delete:DELETE:PERMISSIVE:authenticated',
    'shopping_lists_insert:INSERT:PERMISSIVE:authenticated', 'shopping_lists_select:SELECT:PERMISSIVE:authenticated',
    'shopping_lists_update:UPDATE:PERMISSIVE:authenticated'], 'shopping_lists has exactly these policies');
select is((select array_agg(policyname::text || ':' || cmd || ':' || permissive || ':' || array_to_string(roles, ',')
    order by policyname) from pg_policies where schemaname = 'public' and tablename = 'shopping_list_items'),
  array['shopping_list_items_delete:DELETE:PERMISSIVE:authenticated', 'shopping_list_items_insert:INSERT:PERMISSIVE:authenticated',
    'shopping_list_items_select:SELECT:PERMISSIVE:authenticated', 'shopping_list_items_update:UPDATE:PERMISSIVE:authenticated'],
  'shopping_list_items has exactly these policies');
select is((select count(*)::int from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public'
  and tablename in ('shopping_lists', 'shopping_list_items')), 0, 'neither table is in supabase_realtime');
select ok(not has_function_privilege('authenticated', 'private.shopping_lists_cap()', 'execute')
  and not has_function_privilege('authenticated', 'private.shopping_list_items_cap()', 'execute')
  and not has_function_privilege('service_role', 'private.shopping_lists_cap()', 'execute')
  and not has_function_privilege('service_role', 'private.shopping_list_items_cap()', 'execute')
  and not has_function_privilege('anon', 'private.shopping_lists_cap()', 'execute'),
  'nobody can call the cap trigger functions directly');
select ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where p.proname in ('shopping_lists_cap', 'shopping_list_items_cap') and p.prosecdef),
  'the cap functions run with the caller''s rights (no security definer)');

-- ---------- 1. A1 reads, adds, ticks, renames and deletes their own lists and items ----------
select tests.act_as(:'a1');
select lives_ok(format($$insert into public.shopping_lists (id, workspace_id, client_id, kind, week_start)
  values (%L, %L, %L, 'plan', %L)$$, :'pl', :'ws_a', :'a1', :'mon'), 'A1 makes the plan list for this week');
select lives_ok(format($$insert into public.shopping_lists (id, workspace_id, client_id, kind, name)
  values (%L, %L, %L, 'own', 'Weekend guests'), (%L, %L, %L, 'own', 'Temp')$$, :'ol', :'ws_a', :'a1', :'tl', :'ws_a', :'a1'),
  'A1 makes two own lists');
select lives_ok(format($$insert into public.shopping_list_items (id, list_id, source, name, amount) values
  (%L, %L, 'own', 'Bananas', '6'), (%L, %L, 'own', 'Milk', null), (%L, %L, 'own', 'Bread', null)$$,
  :'i_ban', :'ol', :'i_milk', :'ol', :'i_tmp', :'tl'), 'A1 adds own items in one insert');
select lives_ok(format($$insert into public.shopping_list_items (id, list_id, source, name, plan_key, checked)
  values (%L, %L, 'plan', 'Oats', 'oats|g', true)$$, :'i_oats', :'pl'), 'A1 ticks a plan line (stored with its key)');
select is((select count(*)::int from public.shopping_lists), 3, 'A1 sees their three lists');
select is((select count(*)::int from public.shopping_list_items), 4, 'A1 sees their four items');
select lives_ok(format($$update public.shopping_list_items set checked = true where id = %L$$, :'i_ban'), 'A1 ticks an own item');
select is((select checked from public.shopping_list_items where id = :'i_ban'), true, 'the tick is saved');
select lives_ok(format($$update public.shopping_list_items set checked = false where id = %L$$, :'i_oats'), 'A1 unticks a plan line');
select lives_ok(format($$update public.shopping_lists set name = 'Guests' where id = %L$$, :'ol'), 'A1 renames a list');
select is((select name from public.shopping_lists where id = :'ol'), 'Guests', 'the new name is saved');
select lives_ok(format($$delete from public.shopping_list_items where id = %L$$, :'i_milk'), 'A1 removes an item');
select lives_ok(format($$delete from public.shopping_lists where id = %L$$, :'tl'), 'A1 deletes a list');
select is((select count(*)::int from public.shopping_list_items where id in (:'i_milk', :'i_tmp')), 0,
  'the removed item and the deleted list''s item are gone');
select tests.act_as(:'a2');
select lives_ok(format($$insert into public.shopping_lists (id, workspace_id, client_id, kind, name)
  values (%L, %L, %L, 'own', 'A2 list')$$, :'a2l', :'ws_a', :'a2'), 'A2 makes their own list');
select lives_ok(format($$insert into public.shopping_list_items (list_id, source, name) values (%L, 'own', 'A2 eggs')$$, :'a2l'),
  'and adds an item to it');

-- ---------- 2. Cross-client: A2 gets nothing of A1's ----------
select is((select count(*)::int from public.shopping_lists where client_id = :'a1'), 0, 'A2 sees none of A1''s lists');
select is((select count(*)::int from public.shopping_list_items where list_id in (:'pl', :'ol')), 0, 'A2 sees none of A1''s items');
with u as (update public.shopping_lists set name = 'Hacked' where id = :'ol' returning 1)
select is((select count(*)::int from u), 0, 'A2 cannot rename A1''s list');
with u as (update public.shopping_list_items set checked = false where list_id = :'ol' returning 1)
select is((select count(*)::int from u), 0, 'A2 cannot tick A1''s items');
with d as (delete from public.shopping_list_items where list_id in (:'pl', :'ol') returning 1)
select is((select count(*)::int from d), 0, 'A2 cannot delete A1''s items');
with d as (delete from public.shopping_lists where client_id = :'a1' returning 1)
select is((select count(*)::int from d), 0, 'A2 cannot delete A1''s lists');
select throws_ok(format($$insert into public.shopping_list_items (list_id, source, name) values (%L, 'own', 'Sneaky')$$, :'ol'),
  '42501', null, 'A2 cannot add an item to A1''s list');

-- ---------- 3. Coach A gets nothing ----------
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.shopping_lists), 0, 'the coach sees no shopping lists');
select is((select count(*)::int from public.shopping_list_items), 0, 'the coach sees no shopping list items');
select throws_ok(format($$insert into public.shopping_lists (workspace_id, client_id, kind, name) values (%L, %L, 'own', 'Coach')$$,
  :'ws_a', :'a1'), '42501', null, 'the coach cannot make a list for A1');
select throws_ok(format($$insert into public.shopping_lists (workspace_id, client_id, kind, name) values (%L, %L, 'own', 'Coach')$$,
  :'ws_a', :'coach_a'), '42501', null, 'the coach cannot make a list of their own in the workspace');
select throws_ok(format($$insert into public.shopping_list_items (list_id, source, name) values (%L, 'own', 'Coach item')$$, :'ol'),
  '42501', null, 'the coach cannot add to A1''s list');
with u as (update public.shopping_lists set name = 'Coach' returning 1)
select is((select count(*)::int from u), 0, 'the coach cannot rename a list');
with u as (update public.shopping_list_items set checked = true returning 1)
select is((select count(*)::int from u), 0, 'the coach cannot tick an item');
with d as (delete from public.shopping_list_items returning 1)
select is((select count(*)::int from d), 0, 'the coach cannot delete an item');
with d as (delete from public.shopping_lists returning 1)
select is((select count(*)::int from d), 0, 'the coach cannot delete a list');

-- ---------- 4. Cross-workspace ----------
select tests.act_as(:'b1');
select is((select count(*)::int from public.shopping_lists), 0, 'B1 sees no lists of workspace A');
select is((select count(*)::int from public.shopping_list_items), 0, 'B1 sees no items of workspace A');
select throws_ok(format($$insert into public.shopping_lists (workspace_id, client_id, kind, name) values (%L, %L, 'own', 'B in A')$$,
  :'ws_a', :'b1'), '42501', null, 'B1 cannot make a list in workspace A');
select lives_ok(format($$insert into public.shopping_lists (id, workspace_id, client_id, kind, name) values (%L, %L, %L, 'own', 'B list')$$,
  :'bl', :'ws_b', :'b1'), 'B1 makes a list in their own workspace');
select lives_ok(format($$insert into public.shopping_list_items (list_id, source, name) values (%L, 'own', 'B rice')$$, :'bl'),
  'and adds an item to it');
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.shopping_lists), 0, 'coach B sees no lists (not even B1''s)');
select is((select count(*)::int from public.shopping_list_items), 0, 'coach B sees no items');

-- ---------- 5. A1 cannot hand a list to someone else or another workspace ----------
select tests.act_as(:'a1');
select throws_ok(format($$insert into public.shopping_lists (workspace_id, client_id, kind, name) values (%L, %L, 'own', 'For A2')$$,
  :'ws_a', :'a2'), '42501', null, 'A1 cannot make a list for A2');
select throws_ok(format($$update public.shopping_lists set client_id = %L where id = %L$$, :'a2', :'ol'), '42501', null,
  'A1 cannot give a list to A2');
select throws_ok(format($$update public.shopping_lists set workspace_id = %L where id = %L$$, :'ws_b', :'ol'), '42501', null,
  'A1 cannot move a list to workspace B');

-- A2 cannot write into A1's list (insert, update or delete of its items)
select tests.act_as(:'a2');
select throws_ok(format($$insert into public.shopping_list_items (list_id, source, name) values (%L, 'own', 'Sneaky')$$, :'ol'), '42501', null,
  'A2 cannot add an item to A1''s list');
select is((select count(*)::int from public.shopping_list_items where list_id = :'ol'), 0, 'A2 reads none of A1''s items');
select lives_ok(format($$update public.shopping_list_items set checked = false where id = %L$$, :'i_ban'), 'A2 updates none of A1''s items (no rows)');
select tests.act_as(:'a1');
select is((select checked from public.shopping_list_items where id = :'i_ban'), true, 'A1''s ticked item is unchanged');
select tests.act_as(:'a1');

-- ---------- 6. A1 cannot move an item into A2's list ----------
select throws_ok(format($$update public.shopping_list_items set list_id = %L where id = %L$$, :'a2l', :'i_ban'), '42501', null,
  'A1 cannot move an item into A2''s list');

-- ---------- 7. Add items is one insert: all or nothing, and the 200 cap counts the whole batch ----------
select throws_ok(format($$insert into public.shopping_list_items (list_id, source, name) values (%L, 'own', 'Apples'),
  (%L, 'own', 'Pears')$$, :'ol', :'a2l'), '42501', null, 'a batch with one row in A2''s list fails');
select is((select count(*)::int from public.shopping_list_items where name = 'Apples'), 0, 'and nothing of it is added');
reset role;
insert into public.shopping_list_items (list_id, source, name) select :'ol', 'own', 'Filler ' || g from generate_series(1, 197) g;
select tests.act_as(:'a1');
select is((select count(*)::int from public.shopping_list_items where list_id = :'ol'), 198, 'the list holds 198 items');
select throws_ok(format($$insert into public.shopping_list_items (list_id, source, name) values (%L, 'own', 'X1'), (%L, 'own', 'X2'),
  (%L, 'own', 'X3')$$, :'ol', :'ol', :'ol'), '54000', null, 'a batch that would pass 200 items is refused');
select is((select count(*)::int from public.shopping_list_items where list_id = :'ol'), 198, 'and none of it is added');
select lives_ok(format($$insert into public.shopping_list_items (list_id, source, name) values (%L, 'own', 'X1'), (%L, 'own', 'X2')$$,
  :'ol', :'ol'), 'a batch that reaches exactly 200 works');

-- ---------- 9. Anon, caps and checks ----------
select throws_ok(format($$insert into public.shopping_list_items (list_id, source, name) values (%L, 'own', 'X201')$$, :'ol'),
  '54000', null, 'the 201st item is refused');
select lives_ok(format($$update public.shopping_list_items set checked = true where list_id = %L$$, :'ol'),
  'ticking still works at the cap');
select throws_ok(format($$update public.shopping_list_items set list_id = %L where id = %L$$, :'ol', :'i_oats'), '54000', null,
  'moving an item into a full list is refused too');
reset role;
insert into public.shopping_lists (workspace_id, client_id, kind, name)
  select :'ws_a', :'a1', 'own', 'Cap ' || g from generate_series(1, 19) g;
select tests.act_as(:'a1');
select is((select count(*)::int from public.shopping_lists where kind = 'own'), 20, 'A1 holds 20 own lists');
select throws_ok(format($$insert into public.shopping_lists (workspace_id, client_id, kind, name) values (%L, %L, 'own', 'Too many')$$,
  :'ws_a', :'a1'), '54000', null, 'the 21st own list is refused');
select lives_ok(format($$insert into public.shopping_lists (workspace_id, client_id, kind, week_start) values (%L, %L, 'plan', %L)$$,
  :'ws_a', :'a1', :'mon2'), 'plan lists do not count against the cap');
select throws_ok(format($$update public.shopping_lists set kind = 'own', name = 'Sneak', week_start = null where client_id = %L and week_start = %L$$,
  :'a1', :'mon2'), '54000', null, 'turning a plan list into a 21st own list is refused');
select throws_ok(format($$insert into public.shopping_lists (workspace_id, client_id, kind, week_start) values (%L, %L, 'plan', %L)$$,
  :'ws_a', :'a1', :'mon'), '23505', null, 'one plan list per week');
select throws_ok(format($$insert into public.shopping_lists (workspace_id, client_id, kind, week_start) values (%L, %L, 'plan', %L)$$,
  :'ws_a', :'a1', :'wed'), '23514', null, 'a plan week starts on a Monday');
select throws_ok(format($$insert into public.shopping_lists (workspace_id, client_id, kind, name, week_start) values (%L, %L, 'plan', 'X', %L)$$,
  :'ws_a', :'a1', :'mon2'), '23514', null, 'a plan list has no name');
select throws_ok(format($$insert into public.shopping_lists (workspace_id, client_id, kind) values (%L, %L, 'plan')$$,
  :'ws_a', :'a1'), '23514', null, 'a plan list needs its week');
select throws_ok(format($$update public.shopping_lists set name = ' Guests' where id = %L$$, :'ol'), '23514', null,
  'a list name is trimmed');
select throws_ok(format($$update public.shopping_lists set name = %L where id = %L$$, repeat('x', 41), :'ol'), '23514', null,
  'a list name is at most 40 characters');
select throws_ok(format($$update public.shopping_lists set week_start = %L where id = %L$$, :'mon2', :'ol'), '23514', null,
  'an own list has no week');
select throws_ok(format($$insert into public.shopping_list_items (list_id, source, name, plan_key) values (%L, 'own', 'Y', 'y|g')$$, :'pl'),
  '23514', null, 'an own item has no plan key');
select throws_ok(format($$insert into public.shopping_list_items (list_id, source, name) values (%L, 'plan', 'Y')$$, :'pl'),
  '23514', null, 'a plan item needs its key');
select throws_ok(format($$insert into public.shopping_list_items (list_id, source, name, plan_key, amount) values (%L, 'plan', 'Y', 'y|g', '5')$$, :'pl'),
  '23514', null, 'a plan item has no amount');
select throws_ok(format($$insert into public.shopping_list_items (list_id, source, name, plan_key) values (%L, 'plan', 'Oats', 'oats|g')$$, :'pl'),
  '23505', null, 'one tick row per plan line');
select throws_ok(format($$update public.shopping_list_items set amount = %L where id = %L$$, repeat('9', 21), :'i_ban'), '23514', null,
  'an amount is at most 20 characters');
select throws_ok(format($$update public.shopping_list_items set name = '' where id = %L$$, :'i_ban'), '23514', null,
  'an item needs a name');
select throws_ok(format($$update public.shopping_list_items set name = %L where id = %L$$, repeat('x', 81), :'i_ban'), '23514', null,
  'an item name is at most 80 characters');
select tests.act_as_anon();
select throws_ok('select count(*) from public.shopping_lists', '42501', null, 'anon cannot read lists');
select throws_ok('select count(*) from public.shopping_list_items', '42501', null, 'anon cannot read items');
select throws_ok(format($$insert into public.shopping_lists (workspace_id, client_id, kind, name) values (%L, %L, 'own', 'Anon')$$,
  :'ws_a', :'a1'), '42501', null, 'anon cannot make a list');
select throws_ok(format($$insert into public.shopping_list_items (list_id, source, name) values (%L, 'own', 'Anon')$$, :'ol'),
  '42501', null, 'anon cannot add an item');
reset role;
select set_config('request.jwt.claims', '', true);

-- ---------- 10. The list's ingredients: only for the assigned client, and gone after unsharing ----------
select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
set local role service_role;
select public.cache_external_food('{"kind":"usda","source_id":"880177","name":"SL oats","kcal":379,"protein":13.15,"carbs":67.7,"fat":6.52,"fiber":10.1,"servings":[{"label":"1 cup","grams":81}]}'::jsonb) as oats \gset
reset role;
select tests.act_as(:'coach_a');
select (public.save_recipe(json_build_object('workspace_id', :'ws_a', 'name', 'SL bowl', 'yield_servings', 2)::jsonb,
  format('[{"food_version_id":"%s","serving_label":"1 cup","quantity":4}]', :'oats')::jsonb)) ->> 'version_id' as rv \gset
select recipe_id as r from public.recipe_versions where id = :'rv' \gset
select (public.save_meal_plan(json_build_object('workspace_id', :'ws_a', 'name', 'SL week', 'cycle_weeks', 1,
  'items', json_build_array(json_build_object('week', 1, 'day', 1, 'slot', 'Lunch', 'position', 0, 'kind', 'recipe',
    'recipe_version_id', :'rv', 'serving_label', '1 serving', 'quantity', 1)))::jsonb)) ->> 'plan_id' as mp \gset
select lives_ok(format('select public.assign_meal_plan(%L, array[%L]::uuid[], current_date, 2)', :'mp', :'a1'),
  'coach A assigns the plan to A1');
select tests.act_as(:'a1');
select is((select count(*)::int from public.recipe_versions where id = :'rv'), 1, 'A1 reads the plan''s recipe version');
select is((select count(*)::int from public.recipe_ingredients where recipe_id = :'r'), 1, 'A1 reads its ingredients');
select tests.act_as(:'a2');
select is((select count(*)::int from public.recipe_versions where id = :'rv')
  + (select count(*)::int from public.recipe_ingredients where recipe_id = :'r'), 0, 'A2 (not assigned) reads none of it');
select tests.act_as(:'b1');
select is((select count(*)::int from public.recipe_versions where id = :'rv')
  + (select count(*)::int from public.recipe_ingredients where recipe_id = :'r'), 0, 'B1 reads none of it');
select tests.act_as(:'coach_a');
select lives_ok(format('select public.unshare_recipe(%L, array[%L]::uuid[])', :'r', :'a1'), 'coach A unshares the recipe');
select tests.act_as(:'a1');
select is((select count(*)::int from public.recipe_ingredients where recipe_id = :'r'), 0, 'then A1 reads no ingredients');

-- ---------- 8. A removed client sees nothing and cannot write there ----------
reset role;
delete from public.workspace_members where workspace_id = :'ws_a' and user_id = :'a1';
select tests.act_as(:'a1');
select is((select count(*)::int from public.shopping_lists) + (select count(*)::int from public.shopping_list_items), 0,
  'after leaving workspace A, A1 sees no lists or items');
select throws_ok(format($$insert into public.shopping_lists (workspace_id, client_id, kind, name) values (%L, %L, 'own', 'After')$$,
  :'ws_a', :'a1'), '42501', null, 'and cannot make a list there');
reset role;
select is((select count(*)::int from public.shopping_lists where client_id = :'a1') > 0, true,
  'the rows stay (hidden, not deleted) while the account exists');

-- ---------- 11. Deleting the account removes the lists and items ----------
select lives_ok(format('delete from auth.users where id = %L', :'a1'), 'A1''s account is deleted');
select is((select count(*)::int from public.shopping_lists where client_id = :'a1'), 0, 'A1''s lists are gone');
select is((select count(*)::int from public.shopping_list_items where list_id in (:'pl', :'ol')), 0, 'A1''s items are gone');

-- ---------- 12. Deleting workspace A removes its lists; workspace B's stay ----------
-- The core step of admin_delete_coach (20261110004000_admin_coach.sql).
select set_config('caltracker.system_write', 'on', true);
-- The plan from case 10 goes first: on main, deleting a workspace whose meal plan holds one of its recipes fails
-- (meal_plan_items_recipe_version_id_fkey is NO ACTION and the recipe cascade runs before the plan's). Not this
-- feature's table; reported separately.
delete from public.meal_plans where workspace_id = :'ws_a';
select lives_ok(format('delete from public.workspaces where id = %L', :'ws_a'), 'workspace A is deleted');
select set_config('caltracker.system_write', '', true);
select is((select count(*)::int from public.shopping_lists where workspace_id = :'ws_a')
  + (select count(*)::int from public.shopping_list_items where list_id = :'a2l'), 0, 'every list and item of workspace A is gone');
select is((select count(*)::int from public.shopping_list_items i join public.shopping_lists l on l.id = i.list_id
  where l.workspace_id = :'ws_b'), 1, 'workspace B''s list and item stay');

select * from finish();
rollback;
