begin;
select plan(120);

-- Food notes (plan: docs/superpowers/plans/2026-12-20-food-notes.md). The client writes only through
-- save_my_food_notes / clear_my_food_notes, the coach only reads (and marks seen); nobody writes the table directly.

-- 'ok', or '<sqlstate>:<hint>' of the error the statement raised (run as the current role).
create function tests.fn_err(p_sql text) returns text language plpgsql as $$
declare
  v_state text;
  v_hint text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint;
  return v_state || ':' || coalesce(v_hint, '');
end;
$$;
-- Saves notes for the caller: 'ok' or '<sqlstate>:<hint>'. Arrays as text literals.
create function tests.fn_save(p_ws uuid, p_diet text default '{}', p_diet_own text default '{}',
  p_cannot text default '{}', p_cannot_own text default '{}', p_leave text default '{}', p_leave_own text default '{}',
  p_proteins text default '{}', p_meals text default '{}', p_minutes int default null) returns text language sql as $$
  select tests.fn_err(format(
    'select public.save_my_food_notes(%L, %L::text[], %L::text[], %L::text[], %L::text[], %L::text[], %L::text[], %L::text[], %L::text[], %L::int)',
    p_ws, p_diet, p_diet_own, p_cannot, p_cannot_own, p_leave, p_leave_own, p_proteins, p_meals, p_minutes));
$$;
create function tests.fn_clear(p_ws uuid) returns text language sql as $$
  select tests.fn_err(format('select public.clear_my_food_notes(%L)', p_ws));
$$;
create function tests.fn_seen(p_ws uuid, p_client uuid) returns text language sql as $$
  select tests.fn_err(format('select public.mark_food_notes_seen(%L, %L)', p_ws, p_client));
$$;
-- The same with the updated_at the coach saw.
create function tests.fn_seen_at(p_ws uuid, p_client uuid, p_at timestamptz) returns text language sql as $$
  select tests.fn_err(format('select public.mark_food_notes_seen(%L, %L, %L)', p_ws, p_client, p_at));
$$;
grant execute on function tests.fn_err(text), tests.fn_save(uuid, text, text, text, text, text, text, text, text, int),
  tests.fn_clear(uuid), tests.fn_seen(uuid, uuid), tests.fn_seen_at(uuid, uuid, timestamptz) to anon, authenticated;

-- Fixtures (as postgres) -------------------------------------------------------------------------------------------------
select tests.create_user('fn-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('fn-staff-a@t.local', 'Staff A2c') as a2c \gset
select tests.create_user('fn-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('fn-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('fn-a2@t.local', 'Client A2') as a2 \gset
select tests.create_user('fn-b1@t.local', 'Client B1') as b1 \gset
select tests.create_user('fn-c2@t.local', 'Client C2 (both workspaces)') as c2 \gset
select tests.create_workspace('FN Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('FN Workspace B', :'coach_b') as ws_b \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws_a', :'a2c', 'staff');
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_b', :'b1');

-- 13, 14, 11. Structure ---------------------------------------------------------------------------------------------------
select ok((select c.relrowsecurity from pg_class c where c.oid = 'public.client_food_notes'::regclass),
  'RLS is enabled on client_food_notes');
select policies_are('public', 'client_food_notes', array['client_food_notes_select', 'coach_two_step'],
  'exactly the select policy and the two-step policy (no insert, update or delete policy)');
select is((select count(*)::int from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public'
  and tablename = 'client_food_notes'), 0, 'client_food_notes is not in the supabase_realtime publication');
select ok(not has_table_privilege('anon', 'public.client_food_notes', 'select')
  and has_table_privilege('authenticated', 'public.client_food_notes', 'select')
  and not has_table_privilege('authenticated', 'public.client_food_notes', 'insert')
  and not has_table_privilege('authenticated', 'public.client_food_notes', 'update')
  and not has_table_privilege('authenticated', 'public.client_food_notes', 'delete'),
  'anon reads nothing; signed-in users may only select');
select ok(not has_table_privilege('service_role', 'public.client_food_notes', 'select')
  and not has_table_privilege('service_role', 'public.client_food_notes', 'insert')
  and not has_table_privilege('service_role', 'public.client_food_notes', 'update')
  and not has_table_privilege('service_role', 'public.client_food_notes', 'delete'),
  'the service role has no access (no server code reads or writes food notes)');
select ok((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) from pg_proc p
  where p.oid in ('public.save_my_food_notes(uuid, text[], text[], text[], text[], text[], text[], text[], text[], integer)'::regprocedure,
    'public.clear_my_food_notes(uuid)'::regprocedure, 'public.mark_food_notes_seen(uuid, uuid, timestamptz)'::regprocedure,
    'private.client_food_notes_member_left()'::regprocedure)),
  'the three functions and the leave trigger are security definer with search_path ''''');
select ok(not has_function_privilege('anon', 'public.save_my_food_notes(uuid, text[], text[], text[], text[], text[], text[], text[], text[], integer)', 'execute')
  and not has_function_privilege('anon', 'public.clear_my_food_notes(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.mark_food_notes_seen(uuid, uuid, timestamptz)', 'execute')
  and has_function_privilege('authenticated', 'public.save_my_food_notes(uuid, text[], text[], text[], text[], text[], text[], text[], text[], integer)', 'execute')
  and has_function_privilege('authenticated', 'public.clear_my_food_notes(uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.mark_food_notes_seen(uuid, uuid, timestamptz)', 'execute'),
  'anon cannot call the three functions; signed-in users can');
select is((select count(*)::int from pg_proc p, unnest(p.proacl) a
  where p.oid in ('public.save_my_food_notes(uuid, text[], text[], text[], text[], text[], text[], text[], text[], integer)'::regprocedure,
    'public.clear_my_food_notes(uuid)'::regprocedure, 'public.mark_food_notes_seen(uuid, uuid, timestamptz)'::regprocedure,
    'private.client_food_notes_member_left()'::regprocedure)
    and (a::text like '=%' or a::text like 'anon=%')), 0, 'no execute for public or anon on any of them');
select ok(not has_function_privilege('authenticated', 'private.client_food_notes_member_left()', 'execute'),
  'the leave trigger function is not callable');

-- 1. Save, read back, save again, clear -----------------------------------------------------------------------------------
select tests.act_as(:'a1');
select is(tests.fn_save(:'ws_a', '{vegetarian}', '{}', '{shellfish,peanuts}', '{Kiwi}', '{spicy}', '{}', '{eggs}', '{rice_dishes}', 30),
  'ok', 'A1 sends food notes');
select is((select row(diet, cannot_eat, cannot_eat_own, leave_out, like_proteins, like_meals, weeknight_minutes, coach_seen_at is null)::text
  from public.client_food_notes where workspace_id = :'ws_a' and client_id = :'a1'),
  '({vegetarian},"{shellfish,peanuts}",{Kiwi},{spicy},{eggs},{rice_dishes},30,t)', 'and reads them back');
select is(tests.fn_save(:'ws_a', '{halal}', '{}', '{fish}', '{}', '{}', '{}', '{}', '{}', 15), 'ok', 'A1 saves again');
select is((select count(*)::int from public.client_food_notes where client_id = :'a1'), 1, 'still one row');
select is((select diet::text || cannot_eat::text || weeknight_minutes from public.client_food_notes where client_id = :'a1'),
  '{halal}{fish}15', 'the second save replaced the first');
select is(tests.fn_clear(:'ws_a'), 'ok', 'A1 clears');
select is((select count(*)::int from public.client_food_notes where client_id = :'a1'), 0, 'the row is gone');
select is(tests.fn_save(:'ws_a', '{vegan}', '{}', '{shellfish}', '{}', '{}', '{}', '{}', '{}', 30), 'ok', 'A1 sends again');
select is(tests.fn_save(:'ws_a'), 'ok', 'a save with everything empty and no time is accepted');
select is((select count(*)::int from public.client_food_notes where client_id = :'a1'), 0, 'and deletes the row instead');
select is(tests.fn_save(:'ws_a', '{vegan}', '{}', '{shellfish}', '{}', '{}', '{}', '{}', '{}', 30), 'ok', 'A1 sends once more');

-- 2. Cross-client ---------------------------------------------------------------------------------------------------------
select tests.act_as(:'a2');
select is((select count(*)::int from public.client_food_notes), 0, 'A2 reads none of A1''s notes');
select is(tests.fn_save(:'ws_a', '{jain}', '{}', '{eggs}', '{}', '{}', '{}', '{}', '{}', 45), 'ok', 'A2 saves their own notes');
select is((select count(*)::int from public.client_food_notes), 1, 'A2 reads only their own row');
select is((select client_id from public.client_food_notes), :'a2'::uuid, 'which is A2''s');
select is(tests.fn_clear(:'ws_a'), 'ok', 'A2 clears');
reset role;
select is((select diet::text || cannot_eat::text || weeknight_minutes from public.client_food_notes where client_id = :'a1'),
  '{vegan}{shellfish}30', 'A1''s row is unchanged by A2''s save and clear');
select is((select count(*)::int from public.client_food_notes where client_id = :'a2'), 0, 'A2''s clear removed only A2''s row');

-- 3. Direct writes fail (no grant) ----------------------------------------------------------------------------------------
select tests.act_as(:'a1');
select is(tests.fn_err(format($$insert into public.client_food_notes (workspace_id, client_id) values (%L, %L)$$, :'ws_a', :'a1')),
  '42501:', 'A1 cannot insert directly');
select is(tests.fn_err(format($$update public.client_food_notes set diet = '{halal}' where client_id = %L$$, :'a1')),
  '42501:', 'A1 cannot update directly');
select is(tests.fn_err(format($$delete from public.client_food_notes where client_id = %L$$, :'a1')), '42501:', 'A1 cannot delete directly');
select tests.act_as(:'a2');
select is(tests.fn_err(format($$insert into public.client_food_notes (workspace_id, client_id) values (%L, %L)$$, :'ws_a', :'a1')),
  '42501:', 'A2 cannot insert a row for A1');
select is(tests.fn_err(format($$update public.client_food_notes set diet = '{halal}' where client_id = %L$$, :'a1')),
  '42501:', 'A2 cannot update A1''s row');
select tests.act_as(:'coach_a');
select is(tests.fn_err(format($$insert into public.client_food_notes (workspace_id, client_id) values (%L, %L)$$, :'ws_a', :'a2')),
  '42501:', 'coach A cannot insert');
select is(tests.fn_err(format($$update public.client_food_notes set diet = '{halal}' where client_id = %L$$, :'a1')),
  '42501:', 'coach A cannot update');
select is(tests.fn_err(format($$delete from public.client_food_notes where client_id = %L$$, :'a1')), '42501:', 'coach A cannot delete');
select tests.act_as(:'b1');
select is(tests.fn_err(format($$insert into public.client_food_notes (workspace_id, client_id) values (%L, %L)$$, :'ws_a', :'b1')),
  '42501:', 'B1 cannot insert');
select is(tests.fn_err(format($$delete from public.client_food_notes where client_id = %L$$, :'a1')), '42501:', 'B1 cannot delete');
reset role;
select is((select count(*)::int from public.client_food_notes where client_id = :'a1'), 1, 'A1''s row survived every direct write');

-- 4. Coach visibility -----------------------------------------------------------------------------------------------------
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.client_food_notes where client_id = :'a1'), 1, 'coach A reads A1''s notes');
select is(tests.fn_save(:'ws_a', '{vegan}'), '42501:', 'coach A cannot save notes (not a client)');
select is(tests.fn_clear(:'ws_a'), '42501:', 'coach A cannot clear notes (not a client)');
select tests.act_as(:'a2c');
select is((select count(*)::int from public.client_food_notes where client_id = :'a1'), 1, 'staff coach A2c reads A1''s notes');
select tests.act_as_session(:'coach_a', gen_random_uuid());
select is((select count(*)::int from public.client_food_notes), 0, 'coach A without a two-step session reads 0 rows');
select is(tests.fn_seen(:'ws_a', :'a1'), '42501:', 'and cannot mark them seen');
select tests.act_as_session(:'a2c', gen_random_uuid());
select is((select count(*)::int from public.client_food_notes), 0, 'staff coach A2c without a two-step session reads 0 rows');

-- 5. Cross-workspace ------------------------------------------------------------------------------------------------------
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.client_food_notes where workspace_id = :'ws_a'), 0, 'coach B reads nothing of workspace A');
select is(tests.fn_seen(:'ws_a', :'a1'), '42501:', 'coach B cannot mark A1''s notes seen');
select tests.act_as(:'b1');
select is((select count(*)::int from public.client_food_notes where workspace_id = :'ws_a'), 0, 'B1 reads nothing of workspace A');
select is(tests.fn_save(:'ws_a', '{vegan}'), '42501:', 'B1 cannot save into workspace A');
select is(tests.fn_clear(:'ws_a'), '42501:', 'B1 cannot clear in workspace A');
select is(tests.fn_save(:'ws_b', '{halal}'), 'ok', 'B1 saves into their own workspace');
select tests.act_as(:'a1');
select is(tests.fn_save(:'ws_b', '{vegan}'), '42501:', 'A1 cannot save into workspace B');
select is((select count(*)::int from public.client_food_notes where workspace_id = :'ws_b'), 0, 'A1 reads nothing of workspace B');
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.client_food_notes where workspace_id = :'ws_b'), 0, 'coach A reads nothing of workspace B');

-- 6 and 15. Seen: only through mark_food_notes_seen ------------------------------------------------------------------------
select is(tests.fn_seen(:'ws_a', :'a1'), 'ok', 'coach A marks A1''s notes seen');
select is((select coach_seen_at is not null from public.client_food_notes where client_id = :'a1'), true, 'coach_seen_at is set');
select tests.act_as(:'a1');
select is(tests.fn_err(format($$update public.client_food_notes set coach_seen_at = null where client_id = %L$$, :'a1')),
  '42501:', 'A1 cannot clear coach_seen_at directly');
select is(tests.fn_err(format($$update public.client_food_notes set coach_seen_at = now() where client_id = %L$$, :'a1')),
  '42501:', 'A1 cannot set coach_seen_at directly');
select is(tests.fn_seen(:'ws_a', :'a1'), '42501:', 'A1 cannot mark their own notes seen');
select tests.act_as(:'a2');
select is(tests.fn_seen(:'ws_a', :'a1'), '42501:', 'A2 cannot mark A1''s notes seen');
select tests.act_as(:'a1');
select is(tests.fn_save(:'ws_a', '{vegan}', '{}', '{shellfish,sesame}', '{}', '{}', '{}', '{}', '{}', 30), 'ok', 'A1 changes the notes');
select is((select coach_seen_at is null from public.client_food_notes where client_id = :'a1'), true, 'a new save clears coach_seen_at');
select tests.act_as(:'a2c');
select is(tests.fn_seen(:'ws_a', :'a1'), 'ok', 'staff coach A2c can mark them seen too');
select is(tests.fn_seen(:'ws_a', :'b1'), '42501:', 'but not a client of another workspace');
-- Seen carries the updated_at the coach looked at: a newer edit stays unseen.
select tests.act_as(:'a1');
select is(tests.fn_save(:'ws_a', '{vegan}', '{}', '{shellfish,sesame}', '{}', '{}', '{}', '{}', '{}', 30), 'ok', 'A1 edits again');
select tests.act_as(:'a2c');
select is(tests.fn_seen_at(:'ws_a', :'a1', (select updated_at - interval '1 second' from public.client_food_notes where client_id = :'a1')), 'ok',
  'the coach marks seen with an older updated_at');
select is((select coach_seen_at is null from public.client_food_notes where client_id = :'a1'), true, 'the newer edit stays unseen');
select is(tests.fn_seen_at(:'ws_a', :'a1', (select updated_at from public.client_food_notes where client_id = :'a1')), 'ok', 'with the current updated_at it is marked');

-- 7. Validation -----------------------------------------------------------------------------------------------------------
select tests.act_as(:'a2');
select is(tests.fn_save(:'ws_a', '{keto}'), '22023:bad_food_notes', 'keto is not a diet key');
select is(tests.fn_save(:'ws_a', '{}', '{}', '{meat}'), '22023:bad_food_notes', 'meat is not a can''t-eat key');
select is(tests.fn_save(:'ws_a', '{}', '{}', '{}', '{}', '{seafood}'), '22023:bad_food_notes', 'seafood is not a leave-out key');
select is(tests.fn_save(:'ws_a', '{}', '{}', '{}', '{}', '{}', '{}', '{steak}'), '22023:bad_food_notes', 'an unknown protein is refused');
select is(tests.fn_save(:'ws_a', '{}', '{}', '{}', '{}', '{}', '{}', '{}', '{pizza}'), '22023:bad_food_notes', 'an unknown meal is refused');
select is(tests.fn_save(:'ws_a', '{vegan,vegan}'), '22023:bad_food_notes', 'a duplicate key is refused');
select is(tests.fn_save(:'ws_a', '{NULL}'), '22023:bad_food_notes', 'a null key is refused');
select is(tests.fn_save(:'ws_a', '{}', '{a,b,c,d,e,f}'), '22023:bad_food_notes', '6 own diet items are refused');
select is(tests.fn_save(:'ws_a', '{}', '{}', '{}', '{a,b,c,d,e,f}'), '22023:bad_food_notes', '6 own can''t-eat items are refused');
select is(tests.fn_save(:'ws_a', '{}', '{}', '{}', '{}', '{}', '{a,b,c,d,e,f}'), '22023:bad_food_notes', '6 own leave-out items are refused');
select is(tests.fn_save(:'ws_a', '{}', '{}', '{}', '{"   "}'), '22023:bad_food_notes', 'a blank own item is refused');
select is(tests.fn_save(:'ws_a', '{}', '{}', '{}', format('{%s}', repeat('x', 41))), '22023:bad_food_notes', 'a 41-character own item is refused');
select is(tests.fn_save(:'ws_a', '{}', '{}', '{}', format('{"%s"}', 'Ki' || chr(10) || 'wi')), '22023:bad_food_notes',
  'a control character is refused');
select is(tests.fn_save(:'ws_a', '{}', '{}', '{}', '{NULL}'), '22023:bad_food_notes', 'a null own item is refused');
select is(tests.fn_save(:'ws_a', p_minutes => 20), '22023:bad_food_notes', 'weeknight_minutes 20 is refused');
select is(tests.fn_save(:'ws_a', p_minutes => 99999), '22023:bad_food_notes', 'a huge weeknight_minutes is refused (no overflow error)');
select is(tests.fn_save(:'ws_a', '{}', '{}', '{}', format('{%s}', repeat('x', 40))), 'ok', 'a 40-character own item is fine');
select is(tests.fn_save(:'ws_a', '{}', '{}', '{}', '{"  Kiwi ",kiwi,KIWI,Mango}'), 'ok', 'own items are trimmed and de-duplicated');
select is((select cannot_eat_own::text from public.client_food_notes where client_id = :'a2'), '{Kiwi,Mango}',
  '"Kiwi" and "kiwi" are kept once, as first typed, in order');
select is(tests.fn_save(:'ws_a', '{vegetarian,vegan,jain,halal}', '{"No onion"}',
  '{peanuts,tree_nuts,fish,shellfish,soy,eggs,dairy,gluten,sesame,pork,beef,lamb,chicken}', '{a,b,c,d,e}',
  '{mushrooms,onion_garlic,spicy,olives}', '{a,b,c,d,e}',
  '{chicken,eggs,fish,beef,tofu,beans_lentils,yogurt_cheese,nuts_seeds}',
  '{rice_dishes,noodles_pasta,wraps_sandwiches,salads,soups_stews,stir_fries,grills_roasts,smoothies}', 45), 'ok',
  'every key of every list saves (sesame, pork, beef, lamb, chicken and each diet key included), with 5 own items each');
select is(tests.fn_save(:'ws_a', p_minutes => 15), 'ok', 'only a weeknight time saves a row');
select is((select row(cardinality(diet), cardinality(cannot_eat), weeknight_minutes)::text from public.client_food_notes where client_id = :'a2'),
  '(0,0,15)', 'and replaces every earlier answer');
reset role;
select is(tests.fn_err(format($$insert into public.client_food_notes (workspace_id, client_id, leave_out) values (%L, %L, '{seafood}')$$,
  :'ws_b', :'coach_b')), '23514:', 'the table itself refuses an unknown key (check constraint)');
select is(tests.fn_err(format($$insert into public.client_food_notes (workspace_id, client_id, diet_own) values (%L, %L, '{" x"}')$$,
  :'ws_b', :'coach_b')), '23514:', 'and an untrimmed own item');

-- 8. Paused client --------------------------------------------------------------------------------------------------------
update public.app_config set billing_enforced = true, billing_lock_min_build = 25, ios_min_build = 25;
insert into public.paused_clients (workspace_id, user_id) values (:'ws_a', :'a1') on conflict do nothing;
select tests.act_as(:'a1');
select is((select count(*)::int from public.client_food_notes), 0, 'a paused client reads 0 rows');
select throws_ok(format($$select public.save_my_food_notes(%L, '{halal}', '{}', '{}', '{}', '{}', '{}', '{}', '{}', null)$$, :'ws_a'),
  'PT429', 'client_paused', 'a paused client''s save raises client_paused (PT429), not 42501');
select throws_ok(format($$select public.clear_my_food_notes(%L)$$, :'ws_a'),
  'PT429', 'client_paused', 'a paused client''s clear raises client_paused (PT429)');
select tests.act_as(:'coach_a');
select is((select diet::text || cannot_eat::text from public.client_food_notes where client_id = :'a1'),
  '{vegan}{shellfish,sesame}', 'the paused client''s row is unchanged and the coach still reads it');
select is(tests.fn_seen(:'ws_a', :'a1'), 'ok', 'the coach can still mark a paused client''s notes seen');
reset role;
delete from public.paused_clients where workspace_id = :'ws_a' and user_id = :'a1';
select tests.act_as(:'a1');
select is(tests.fn_save(:'ws_a', '{halal}', '{}', '{shellfish}'), 'ok', 'after unpausing, A1 saves again');
reset role;
update public.app_config set billing_enforced = false, billing_lock_min_build = null;

-- 10. Anon ----------------------------------------------------------------------------------------------------------------
select tests.act_as_anon();
select is(tests.fn_err('select count(*) from public.client_food_notes'), '42501:', 'anon cannot read the table');
select is(tests.fn_save(:'ws_a', '{vegan}'), '42501:', 'anon cannot save');
select is(tests.fn_clear(:'ws_a'), '42501:', 'anon cannot clear');
select is(tests.fn_seen(:'ws_a', :'a1'), '42501:', 'anon cannot mark seen');
reset role;

-- 9. Leaving --------------------------------------------------------------------------------------------------------------
delete from public.workspace_members where workspace_id = :'ws_a' and user_id = :'a1';
select is((select count(*)::int from public.client_food_notes where client_id = :'a1'), 0, 'leaving the workspace removes the row');
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.client_food_notes where client_id = :'a1'), 0, 'coach A then reads 0');
reset role;
select tests.add_client(:'ws_a', :'a1');
select tests.act_as(:'a1');
select is((select count(*)::int from public.client_food_notes), 0, 're-added, A1 starts with no notes');

-- Role change: a client made staff keeps no hidden notes row -------------------------------------------------------------
select is(tests.fn_save(:'ws_a', '{halal}'), 'ok', 'A1 sends notes before the role change');
reset role;
update public.workspace_members set role = 'staff' where workspace_id = :'ws_a' and user_id = :'a1';
select is((select count(*)::int from public.client_food_notes where client_id = :'a1'), 0,
  'changing A1 from client to staff removes the row');
update public.workspace_members set role = 'client' where workspace_id = :'ws_a' and user_id = :'a1';
select tests.act_as(:'a1');
select is((select count(*)::int from public.client_food_notes), 0, 'made a client again, A1 starts with no notes');

-- Two workspaces: a client belongs to one at a time (one_workspace_per_client); moving starts empty --------------------
reset role;
select tests.add_client(:'ws_a', :'c2');
select tests.act_as(:'c2');
select is(tests.fn_save(:'ws_a', '{vegan}', '{}', '{peanuts}'), 'ok', 'C2 sends notes to workspace A');
reset role;
select is(tests.fn_err(format($$select tests.add_client(%L, %L)$$, :'ws_b', :'c2')), '23505:',
  'a client cannot also join workspace B (one workspace per client)');
delete from public.workspace_members where workspace_id = :'ws_a' and user_id = :'c2';
select tests.add_client(:'ws_b', :'c2');
select tests.act_as(:'c2');
select is((select count(*)::int from public.client_food_notes), 0, 'moved to workspace B, C2 starts with no notes (A''s row is gone)');
select is(tests.fn_save(:'ws_b', '{halal}'), 'ok', 'C2 sends notes to workspace B');
select tests.act_as(:'coach_b');
select is((select string_agg(diet::text, ',') from public.client_food_notes where client_id = :'c2'), '{halal}',
  'coach B reads only what C2 sent to workspace B');
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.client_food_notes where client_id = :'c2'), 0, 'coach A reads nothing of C2 any more');
select tests.act_as(:'a1');

-- 12. Cascade -------------------------------------------------------------------------------------------------------------
select is(tests.fn_save(:'ws_a', '{vegan}'), 'ok', 'A1 sends notes again');
select tests.act_as(:'a2');
select is(tests.fn_save(:'ws_a', '{halal}'), 'ok', 'A2 has notes too');
reset role;
delete from auth.users where id = :'a1';
select is((select count(*)::int from public.client_food_notes where client_id = :'a1'), 0, 'deleting A1''s account removes A1''s row');
select is((select count(*)::int from public.client_food_notes where client_id = :'a2'), 1, 'and only A1''s');
delete from public.workspaces where id = :'ws_a';
select is((select count(*)::int from public.client_food_notes where workspace_id = :'ws_a'), 0, 'deleting workspace A removes its rows');
select is((select count(*)::int from public.client_food_notes where workspace_id = :'ws_b'), 2, 'workspace B''s rows (B1 and C2) are untouched');

select * from finish();
rollback;
