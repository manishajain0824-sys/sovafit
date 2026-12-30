begin;
select plan(91);

-- Recipes on the shopping list (20261230400000_shopping_list_recipes.sql): client-only, like the lists themselves.
-- Workspace A: coach A, clients A1, A2 and AC (who also coaches workspace C). Workspace B: coach B, client B1.
select tests.create_user('slr-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('slr-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('slr-a2@t.local', 'Client A2') as a2 \gset
select tests.create_user('slr-ac@t.local', 'Client AC') as ac \gset
select tests.create_user('slr-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('slr-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('SLR A', :'coach_a') as ws_a \gset
select tests.create_workspace('SLR B', :'coach_b') as ws_b \gset
select tests.create_workspace('SLR C', :'ac') as ws_c \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_a', :'ac');
select tests.add_client(:'ws_b', :'b1');
select date_trunc('week', current_date)::date as mon,
  gen_random_uuid() as pl, gen_random_uuid() as ol, gen_random_uuid() as tl, gen_random_uuid() as a2l,
  gen_random_uuid() as bl, gen_random_uuid() as acl, gen_random_uuid() as cl, gen_random_uuid() as prl,
  gen_random_uuid() as r1, gen_random_uuid() as r2, gen_random_uuid() as own1, gen_random_uuid() as own2,
  gen_random_uuid() as rno, gen_random_uuid() as rdel, gen_random_uuid() as rb, gen_random_uuid() as rc \gset
-- r1: coach A's, shared with A1, A2 and AC. r2: shared with A1. own1/own2: A1's and A2's own. rno: not shared.
-- rdel: shared with A1 but deleted. rb: workspace B's, shared with B1. rc: workspace C's, AC's as its coach.
insert into public.recipes (id, workspace_id, owner_id, owner_role, name, yield_servings) values
  (:'r1', :'ws_a', :'coach_a', 'coach', 'SLR one', 6), (:'r2', :'ws_a', :'coach_a', 'coach', 'SLR two', 2),
  (:'own1', :'ws_a', :'a1', 'client', 'SLR A1 own', 1), (:'own2', :'ws_a', :'a2', 'client', 'SLR A2 own', 1),
  (:'rno', :'ws_a', :'coach_a', 'coach', 'SLR not shared', 4), (:'rdel', :'ws_a', :'coach_a', 'coach', 'SLR deleted', 4),
  (:'rb', :'ws_b', :'coach_b', 'coach', 'SLR B', 4), (:'rc', :'ws_c', :'ac', 'coach', 'SLR C', 4);
insert into public.recipe_shares (recipe_id, workspace_id, client_id, shared_by) values
  (:'r1', :'ws_a', :'a1', :'coach_a'), (:'r1', :'ws_a', :'a2', :'coach_a'), (:'r1', :'ws_a', :'ac', :'coach_a'),
  (:'r2', :'ws_a', :'a1', :'coach_a'), (:'rdel', :'ws_a', :'a1', :'coach_a'),
  (:'rb', :'ws_b', :'b1', :'coach_b');
update public.recipes set deleted_at = now() where id = :'rdel';

-- ---------- Structure ----------
select ok((select relrowsecurity from pg_class where oid = 'public.shopping_list_recipes'::regclass), 'RLS is on');
select ok(not has_table_privilege('anon', 'public.shopping_list_recipes', 'select,insert,update,delete')
  and not has_table_privilege('service_role', 'public.shopping_list_recipes', 'select,insert,update,delete'),
  'anon and service role have no table rights');
select ok(has_table_privilege('authenticated', 'public.shopping_list_recipes', 'select,insert,update,delete'),
  'signed-in users write directly (under RLS)');
select is((select array_agg(policyname::text || ':' || cmd || ':' || permissive || ':' || array_to_string(roles, ',')
    order by policyname) from pg_policies where schemaname = 'public' and tablename = 'shopping_list_recipes'),
  array['shopping_list_recipes_delete:DELETE:PERMISSIVE:authenticated', 'shopping_list_recipes_insert:INSERT:PERMISSIVE:authenticated',
    'shopping_list_recipes_select:SELECT:PERMISSIVE:authenticated', 'shopping_list_recipes_update:UPDATE:PERMISSIVE:authenticated'],
  'exactly these policies');
select is((select count(*)::int from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public'
  and tablename = 'shopping_list_recipes'), 0, 'not in supabase_realtime');
select ok(not has_function_privilege('authenticated', 'private.shopping_list_recipes_cap()', 'execute')
  and not has_function_privilege('anon', 'private.shopping_list_recipes_cap()', 'execute')
  and not has_function_privilege('service_role', 'private.shopping_list_recipes_cap()', 'execute'),
  'nobody can call the cap trigger function directly');
select ok(has_function_privilege('authenticated', 'public.set_shopping_recipe(uuid,uuid,numeric,text[])', 'execute')
  and not has_function_privilege('anon', 'public.set_shopping_recipe(uuid,uuid,numeric,text[])', 'execute')
  and not has_function_privilege('service_role', 'public.set_shopping_recipe(uuid,uuid,numeric,text[])', 'execute'),
  'only signed-in users can call set_shopping_recipe');
select ok(not exists (select 1 from pg_proc where proname in ('set_shopping_recipe', 'shopping_list_recipes_cap') and prosecdef),
  'both functions run with the caller''s rights (no security definer)');
select ok((select bool_and(coalesce(proconfig, '{}') @> array['search_path=""']) from pg_proc
  where proname in ('set_shopping_recipe', 'shopping_list_recipes_cap')), 'both functions have an empty search_path');

-- ---------- A1 adds, reads, changes and removes their own ----------
select tests.act_as(:'a1');
insert into public.shopping_lists (id, workspace_id, client_id, kind, week_start) values (:'pl', :'ws_a', :'a1', 'plan', :'mon');
insert into public.shopping_lists (id, workspace_id, client_id, kind, name) values
  (:'ol', :'ws_a', :'a1', 'own', 'My list'), (:'tl', :'ws_a', :'a1', 'own', 'Temp');
select lives_ok(format($$insert into public.shopping_list_recipes (list_id, recipe_id, servings) values
  (%L, %L, 6), (%L, %L, 2.5)$$, :'pl', :'r1', :'ol', :'r2'), 'A1 adds recipes to a plan list and an own list');
select lives_ok(format($$insert into public.shopping_list_recipes (list_id, recipe_id, servings) values (%L, %L, 1), (%L, %L, 3)$$,
  :'ol', :'own1', :'tl', :'r1'), 'A1 adds their own recipe, and the same recipe on a second list');
select is((select count(*)::int from public.shopping_list_recipes), 4, 'A1 reads their four rows');
select lives_ok(format($$update public.shopping_list_recipes set servings = 8 where list_id = %L and recipe_id = %L$$, :'pl', :'r1'),
  'A1 changes the servings');
select is((select servings from public.shopping_list_recipes where list_id = :'pl' and recipe_id = :'r1'), 8::numeric, 'the change is saved');
select lives_ok(format($$delete from public.shopping_list_recipes where list_id = %L and recipe_id = %L$$, :'ol', :'own1'),
  'A1 removes a recipe');
select is((select count(*)::int from public.shopping_list_recipes where recipe_id = :'own1'), 0, 'it is gone');
select throws_ok(format($$insert into public.shopping_list_recipes (list_id, recipe_id, servings) values (%L, %L, 1)$$, :'pl', :'r1'),
  '23505', null, 'one row per list and recipe');
select throws_ok(format($$update public.shopping_list_recipes set servings = 0 where list_id = %L$$, :'pl'), '23514', null,
  'servings are at least a half');
select throws_ok(format($$update public.shopping_list_recipes set servings = 101 where list_id = %L$$, :'pl'), '23514', null,
  'servings are at most 100');

-- ---------- The RPC: replaces, and unticks only the given lines of that list ----------
insert into public.shopping_list_items (list_id, source, name, plan_key, checked) values
  (:'pl', 'plan', 'Oats', 'g:oats', true), (:'pl', 'plan', 'Milk', 'ml:milk', true), (:'pl', 'plan', 'Eggs', 'g:eggs', true),
  (:'ol', 'plan', 'Oats', 'g:oats', true);
insert into public.shopping_list_items (list_id, source, name, checked) values (:'pl', 'own', 'Oats', true);
select lives_ok(format($$select public.set_shopping_recipe(%L, %L, 12, array['g:oats', 'ml:milk'])$$, :'pl', :'r1'),
  'A1 adds a recipe already on the list');
select is((select array_agg(servings order by servings) from public.shopping_list_recipes where list_id = :'pl' and recipe_id = :'r1'),
  array[12]::numeric[], 'still one row, with the new servings');
select is((select array_agg(plan_key order by plan_key) from public.shopping_list_items where list_id = :'pl' and source = 'plan'),
  array['g:eggs'], 'only the given ticks of that list are cleared');
select is((select count(*)::int from public.shopping_list_items where list_id = :'ol' and plan_key = 'g:oats' and checked), 1,
  'the same line on another list stays ticked');
select is((select count(*)::int from public.shopping_list_items where list_id = :'pl' and source = 'own' and checked), 1,
  'an own item stays ticked');
select lives_ok(format($$select public.set_shopping_recipe(%L, %L, 2, null)$$, :'pl', :'r2'), 'it adds a new recipe, with no ticks to clear');
select is((select servings from public.shopping_list_recipes where list_id = :'pl' and recipe_id = :'r2'), 2::numeric, 'the row is there');
select throws_ok(format($$select public.set_shopping_recipe(%L, %L, 1, array['g:eggs'])$$, :'pl', :'rno'), '42501', null,
  'a recipe not shared with A1 is refused');
select is((select count(*)::int from public.shopping_list_items where list_id = :'pl' and plan_key = 'g:eggs' and checked), 1,
  'and the refused call clears no tick');
select throws_ok(format($$select public.set_shopping_recipe(%L, %L, 0, array['g:eggs'])$$, :'pl', :'r1'), '23514', null,
  'bad servings are refused');

-- ---------- A1 cannot add what they cannot read, or write into another list ----------
select throws_ok(format($$insert into public.shopping_list_recipes (list_id, recipe_id, servings) values (%L, %L, 1)$$, :'ol', :'rno'),
  '42501', null, 'not a recipe that is not shared with them');
select throws_ok(format($$insert into public.shopping_list_recipes (list_id, recipe_id, servings) values (%L, %L, 1)$$, :'ol', :'rdel'),
  '42501', null, 'not a deleted recipe');
select throws_ok(format($$insert into public.shopping_list_recipes (list_id, recipe_id, servings) values (%L, %L, 1)$$, :'ol', :'own2'),
  '42501', null, 'not another client''s own recipe');
select throws_ok(format($$insert into public.shopping_list_recipes (list_id, recipe_id, servings) values (%L, %L, 1)$$, :'ol', :'rb'),
  '42501', null, 'not a recipe of workspace B');
select throws_ok(format($$update public.shopping_list_recipes set recipe_id = %L where list_id = %L and recipe_id = %L$$,
  :'rno', :'pl', :'r2'), '42501', null, 'nor swap a row to a recipe they cannot read');
select tests.act_as(:'a2');
insert into public.shopping_lists (id, workspace_id, client_id, kind, name) values (:'a2l', :'ws_a', :'a2', 'own', 'A2 list');
select lives_ok(format($$insert into public.shopping_list_recipes (list_id, recipe_id, servings) values (%L, %L, 4)$$, :'a2l', :'r1'),
  'A2 adds to their own list');
select tests.act_as(:'b1');
insert into public.shopping_lists (id, workspace_id, client_id, kind, name) values (:'bl', :'ws_b', :'b1', 'own', 'B list');
select lives_ok(format($$insert into public.shopping_list_recipes (list_id, recipe_id, servings) values (%L, %L, 4)$$, :'bl', :'rb'),
  'B1 adds to their own list');
select tests.act_as(:'a1');
select throws_ok(format($$insert into public.shopping_list_recipes (list_id, recipe_id, servings) values (%L, %L, 1)$$, :'a2l', :'r1'),
  '42501', null, 'A1 cannot add to A2''s list');
select throws_ok(format($$update public.shopping_list_recipes set list_id = %L where list_id = %L and recipe_id = %L$$,
  :'a2l', :'pl', :'r2'), '42501', null, 'nor move a row to A2''s list');
select throws_ok(format($$update public.shopping_list_recipes set list_id = %L where list_id = %L and recipe_id = %L$$,
  :'bl', :'pl', :'r2'), '42501', null, 'nor move a row to B1''s list');
-- AC is a client of A and reads workspace C's recipe as its coach: a list still takes only its own workspace's.
select tests.act_as(:'ac');
insert into public.shopping_lists (id, workspace_id, client_id, kind, name) values (:'acl', :'ws_a', :'ac', 'own', 'AC list');
select is((select count(*)::int from public.recipes where id = :'rc'), 1, 'AC reads the workspace C recipe');
select throws_ok(format($$insert into public.shopping_list_recipes (list_id, recipe_id, servings) values (%L, %L, 1)$$, :'acl', :'rc'),
  '42501', null, 'a readable recipe of another workspace is refused on this workspace''s list');

-- ---------- A2, B1, both coaches: nothing of A1's ----------
select tests.act_as(:'a2');
select is((select count(*)::int from public.shopping_list_recipes where list_id in (:'pl', :'ol', :'tl')), 0, 'A2 reads none of A1''s rows');
with u as (update public.shopping_list_recipes set servings = 99 where list_id in (:'pl', :'ol', :'tl') returning 1)
select is((select count(*)::int from u), 0, 'A2 cannot change them');
with d as (delete from public.shopping_list_recipes where list_id in (:'pl', :'ol', :'tl') returning 1)
select is((select count(*)::int from d), 0, 'A2 cannot delete them');
select throws_ok(format($$insert into public.shopping_list_recipes (list_id, recipe_id, servings) values (%L, %L, 1)$$, :'ol', :'r1'),
  '42501', null, 'A2 cannot add to A1''s list');
select throws_ok(format($$select public.set_shopping_recipe(%L, %L, 99, array['g:eggs'])$$, :'pl', :'r1'), '42501', null,
  'A2 cannot use the RPC on A1''s list');
select tests.act_as(:'b1');
select is((select count(*)::int from public.shopping_list_recipes where list_id <> :'bl'), 0, 'B1 reads nothing of workspace A');
with u as (update public.shopping_list_recipes set servings = 99 where list_id <> :'bl' returning 1)
select is((select count(*)::int from u), 0, 'B1 cannot change it');
with d as (delete from public.shopping_list_recipes where list_id <> :'bl' returning 1)
select is((select count(*)::int from d), 0, 'B1 cannot delete it');
select throws_ok(format($$insert into public.shopping_list_recipes (list_id, recipe_id, servings) values (%L, %L, 1)$$, :'ol', :'rb'),
  '42501', null, 'B1 cannot add to A1''s list');
select throws_ok(format($$select public.set_shopping_recipe(%L, %L, 99, array['g:eggs'])$$, :'pl', :'rb'), '42501', null,
  'B1 cannot use the RPC on A1''s list');
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.shopping_list_recipes), 0, 'coach A reads nothing');
with u as (update public.shopping_list_recipes set servings = 99 returning 1)
select is((select count(*)::int from u), 0, 'coach A cannot change anything');
with d as (delete from public.shopping_list_recipes returning 1)
select is((select count(*)::int from d), 0, 'coach A cannot delete anything');
select throws_ok(format($$insert into public.shopping_list_recipes (list_id, recipe_id, servings) values (%L, %L, 1)$$, :'ol', :'r1'),
  '42501', null, 'coach A cannot add to A1''s list');
select throws_ok(format($$select public.set_shopping_recipe(%L, %L, 99, array['g:eggs'])$$, :'pl', :'r1'), '42501', null,
  'coach A cannot use the RPC on A1''s list');
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.shopping_list_recipes), 0, 'coach B reads nothing, not even B1''s');
with u as (update public.shopping_list_recipes set servings = 99 returning 1)
select is((select count(*)::int from u), 0, 'coach B cannot change anything');
with d as (delete from public.shopping_list_recipes returning 1)
select is((select count(*)::int from d), 0, 'coach B cannot delete anything');
select throws_ok(format($$insert into public.shopping_list_recipes (list_id, recipe_id, servings) values (%L, %L, 1)$$, :'bl', :'rb'),
  '42501', null, 'coach B cannot add to B1''s list');
select throws_ok(format($$select public.set_shopping_recipe(%L, %L, 99, null)$$, :'bl', :'rb'), '42501', null,
  'coach B cannot use the RPC on B1''s list');
select tests.act_as_anon();
select throws_ok('select count(*) from public.shopping_list_recipes', '42501', null, 'anon cannot read');
select throws_ok(format($$insert into public.shopping_list_recipes (list_id, recipe_id, servings) values (%L, %L, 1)$$, :'ol', :'r1'),
  '42501', null, 'anon cannot add');
select throws_ok($$update public.shopping_list_recipes set servings = 99$$, '42501', null, 'anon cannot change');
select throws_ok($$delete from public.shopping_list_recipes$$, '42501', null, 'anon cannot delete');
select throws_ok(format($$select public.set_shopping_recipe(%L, %L, 1, null)$$, :'pl', :'r1'), '42501', null, 'anon cannot call the RPC');
reset role;
select set_config('request.jwt.claims', '', true);
select is((select array_agg(servings order by servings) from public.shopping_list_recipes where list_id = :'pl'), array[2, 12]::numeric[],
  'after all that A1''s plan list is unchanged');
select is((select count(*)::int from public.shopping_list_items where list_id = :'pl' and plan_key = 'g:eggs' and checked), 1,
  'and A1''s tick is still there');

-- ---------- Cap: 50 recipes on a list; replacing still works at the cap ----------
insert into public.recipes (workspace_id, owner_id, owner_role, name, yield_servings)
  select :'ws_a', :'a1', 'client', 'Fill ' || g, 1 from generate_series(1, 49) g;
insert into public.shopping_list_recipes (list_id, recipe_id, servings)
  select :'ol', r.id, 1 from public.recipes r where r.workspace_id = :'ws_a' and r.name like 'Fill %';
select tests.act_as(:'a1');
select is((select count(*)::int from public.shopping_list_recipes where list_id = :'ol'), 50, 'the list holds 50 recipes');
select throws_ok(format($$select public.set_shopping_recipe(%L, %L, 1, null)$$, :'ol', :'r1'), '54000', null, 'the 51st is refused');
select lives_ok(format($$select public.set_shopping_recipe(%L, %L, 7, null)$$, :'ol', :'r2'), 'a recipe on a full list can be replaced');
select is((select servings from public.shopping_list_recipes where list_id = :'ol' and recipe_id = :'r2'), 7::numeric, 'with the new servings');
select throws_ok(format($$update public.shopping_list_recipes set list_id = %L where list_id = %L and recipe_id = %L$$,
  :'ol', :'pl', :'r1'), '54000', null, 'moving a row into a full list is refused too');

-- ---------- A meal prep list (kind 'prep', added by the meal prep migration) takes no recipes ----------
-- Inside this transaction only: lift the list checks so a 'prep' row can exist before and after that migration.
reset role;
select format('alter table public.shopping_lists drop constraint %I', conname) from pg_constraint
  where conrelid = 'public.shopping_lists'::regclass and contype = 'c' \gexec
insert into public.shopping_lists (id, workspace_id, client_id, kind) values (:'prl', :'ws_a', :'a1', 'prep');
select tests.act_as(:'a1');
select is((select count(*)::int from public.shopping_lists where id = :'prl'), 1, 'A1 sees the prep list');
select throws_ok(format($$insert into public.shopping_list_recipes (list_id, recipe_id, servings) values (%L, %L, 1)$$, :'prl', :'r1'),
  '42501', null, 'but cannot add a recipe to it');
select throws_ok(format($$select public.set_shopping_recipe(%L, %L, 1, null)$$, :'prl', :'r1'), '42501', null, 'nor with the RPC');
select throws_ok(format($$update public.shopping_list_recipes set list_id = %L where list_id = %L and recipe_id = %L$$,
  :'prl', :'pl', :'r1'), '42501', null, 'nor move one there');

-- ---------- Unshared: the row stays readable and removable, but cannot be changed ----------
reset role;
delete from public.recipe_shares where recipe_id = :'r1' and client_id = :'a1';
select tests.act_as(:'a1');
select is((select count(*)::int from public.shopping_list_recipes where list_id = :'pl' and recipe_id = :'r1'), 1,
  'after unsharing, A1 still sees the row');
select throws_ok(format($$select public.set_shopping_recipe(%L, %L, 3, null)$$, :'pl', :'r1'), '42501', null, 'but cannot change it');
select lives_ok(format($$delete from public.shopping_list_recipes where list_id = %L and recipe_id = %L$$, :'pl', :'r1'), 'and can remove it');
select is((select count(*)::int from public.shopping_list_recipes where list_id = :'pl' and recipe_id = :'r1'), 0, 'it is gone');

-- ---------- Deleting a list or a recipe removes its rows ----------
delete from public.shopping_lists where id = :'tl';
reset role;
select is((select count(*)::int from public.shopping_list_recipes where list_id = :'tl'), 0, 'rows go with their list');
delete from public.recipes where id = :'r2';
select is((select count(*)::int from public.shopping_list_recipes where recipe_id = :'r2'), 0, 'rows go with their recipe');

-- ---------- A client who left the workspace ----------
delete from public.workspace_members where workspace_id = :'ws_a' and user_id = :'a1';
select tests.act_as(:'a1');
select is((select count(*)::int from public.shopping_list_recipes), 0, 'after leaving, A1 reads nothing');
with d as (delete from public.shopping_list_recipes returning 1)
select is((select count(*)::int from d), 0, 'and cannot delete');
select throws_ok(format($$select public.set_shopping_recipe(%L, %L, 1, null)$$, :'ol', :'own1'), '42501', null, 'nor add');

-- ---------- Account and workspace deletion ----------
reset role;
select is((select count(*)::int from public.shopping_list_recipes where list_id = :'ol') > 0, true,
  'the rows stay (hidden) while the account exists');
delete from auth.users where id = :'a1';
select is((select count(*)::int from public.shopping_list_recipes where list_id in (:'pl', :'ol')), 0, 'account deletion removes them');
select set_config('caltracker.system_write', 'on', true);
select lives_ok(format('delete from public.workspaces where id = %L', :'ws_a'), 'workspace A is deleted');
select set_config('caltracker.system_write', '', true);
select is((select count(*)::int from public.shopping_list_recipes where list_id = :'a2l'), 0, 'its rows are gone');
select is((select count(*)::int from public.shopping_list_recipes where list_id = :'bl'), 1, 'workspace B''s row stays');

select * from finish();
rollback;
