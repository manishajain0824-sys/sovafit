begin;
select plan(84);

-- 20261231240000_assistant_access.sql: which coaches have the coach assistant (Sova), per coach and workspace, set only
-- from the admin dashboard (design spec, section 2 item 20). No row = off. Nobody signed in to the website or the app
-- can read or change the table; the assistant-proxy asks my_assistant_workspace() with the coach's own token, and
-- assistant_take_call() refuses a coach without access.

-- Shape.
select ok((select relrowsecurity from pg_class where oid = 'public.assistant_access'::regclass), 'row-level security is on');
select is((select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'assistant_access'), 0,
  'no policies: functions only');
select table_privs_are('public', 'assistant_access', 'authenticated', array[]::text[], 'signed-in users have no direct access');
select table_privs_are('public', 'assistant_access', 'anon', array[]::text[], 'anon has no direct access');
select ok((select count(*) = 6 and bool_and(p.prosecdef and p.proconfig = array['search_path=""']
    and has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute'))
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('admin_assistant_access_list',
    'admin_assistant_access_add', 'admin_assistant_access_remove', 'my_assistant_workspace', 'assistant_reaches_me',
    'admin_assistant_client_switch_live')),
  'all six functions: security definer, fixed search path, signed-in callers only (each checks who is asking)');
select ok(not has_function_privilege('authenticated', 'private.assistant_has_access(uuid,uuid)', 'execute')
  and not has_function_privilege('anon', 'private.assistant_has_access(uuid,uuid)', 'execute'), 'the inner rule is not callable');
select ok(not has_function_privilege('authenticated', 'public.assistant_take_call(uuid,uuid)', 'execute')
  and has_function_privilege('service_role', 'public.assistant_take_call(uuid,uuid)', 'execute'), 'the counter stays service role only');

select tests.create_user('ac-owner-admin@t.local', 'Olga Admin') as adm \gset
select tests.create_user('ac-support@t.local', 'Sam Support') as sup \gset
select tests.create_user('ac-readonly@t.local', 'Rita Readonly') as ro \gset
select tests.create_user('ac-coach-a@t.local', 'Ann Coach') as coach_a \gset
select tests.create_user('ac-staff-a@t.local', 'Stu Staff') as staff_a \gset
select tests.create_user('ac-staff2-a@t.local', 'Sue Staff') as staff2_a \gset
select tests.create_user('ac-client-a@t.local', 'Cal Client') as client_a \gset
select tests.create_user('ac-coach-b@t.local', 'Bob Coach') as coach_b \gset
select tests.create_user('ac-client-b@t.local', 'Bea Client') as client_b \gset
select tests.create_user('ac-coach-c@t.local', 'Cid Coach') as coach_c \gset
select tests.create_workspace('AC A', :'coach_a') as ws_a \gset
select tests.create_workspace('AC B', :'coach_b') as ws_b \gset
select tests.create_workspace('AC C', :'coach_c') as ws_c \gset
insert into public.workspace_members (workspace_id, user_id, role) values
  (:'ws_a', :'staff_a', 'staff'), (:'ws_a', :'staff2_a', 'staff');
select tests.add_client(:'ws_a', :'client_a');
select tests.add_client(:'ws_b', :'client_b');
insert into public.admin_users (user_id, role) values (:'adm', 'owner'), (:'sup', 'support'), (:'ro', 'readonly');

-- No row: off for everyone.
select tests.act_as(:'coach_a');
select is(public.my_assistant_workspace(), null, 'no access until an admin adds it');
select tests.act_as(:'client_a');
select is(public.assistant_reaches_me(), false, 'and it reaches no client');

-- Who can't add, list or remove.
select tests.act_as(:'coach_a');
select throws_ok(format('select public.admin_assistant_access_add(%L, %L)', :'ws_a', :'coach_a'), '42501', null,
  'a coach cannot give themselves access');
select throws_ok('select * from public.admin_assistant_access_list()', '42501', null, 'a coach cannot list it');
select throws_ok(format('select public.admin_assistant_access_remove(%L, %L)', :'ws_a', :'coach_a'), '42501', null,
  'a coach cannot remove it');
select tests.act_as(:'client_a');
select throws_ok(format('select public.admin_assistant_access_add(%L, %L)', :'ws_a', :'coach_a'), '42501', null,
  'a client cannot add it');
select throws_ok('select * from public.admin_assistant_access_list()', '42501', null, 'a client cannot list it');
select throws_ok(format('select public.admin_assistant_access_remove(%L, %L)', :'ws_a', :'coach_a'), '42501', null,
  'a client cannot remove it');
select tests.act_as_anon();
select throws_ok(format('select public.admin_assistant_access_add(%L, %L)', :'ws_a', :'coach_a'), '42501', null,
  'anon cannot add it');
reset role;
-- An admin signed in with a password only (no two-step).
select tests.vouch_admin_session(:'adm', tests.session_of(:'adm'));
select tests.act_as_session(:'adm', tests.session_of(:'adm'), 'aal1');
select throws_ok(format('select public.admin_assistant_access_add(%L, %L)', :'ws_a', :'coach_a'), '42501',
  'admin: not authorised', 'an admin without two-step cannot add');
select throws_ok('select * from public.admin_assistant_access_list()', '42501', 'admin: not authorised',
  'an admin without two-step cannot list');
select throws_ok(format('select public.admin_assistant_access_remove(%L, %L)', :'ws_a', :'coach_a'), '42501',
  'admin: not authorised', 'an admin without two-step cannot remove');
-- Two-step done at Supabase, but not through the admin site's checked session.
select tests.act_as_session(:'adm', gen_random_uuid(), 'aal2');
select throws_ok(format('select public.admin_assistant_access_add(%L, %L)', :'ws_a', :'coach_a'), '42501',
  'admin: sign in again', 'an admin session the admin site did not check cannot add');
select throws_ok(format('select public.admin_assistant_access_remove(%L, %L)', :'ws_a', :'coach_a'), '42501',
  'admin: sign in again', 'nor remove');
-- Support and readonly admins: not owner.
select tests.act_as_aal(:'sup', 'aal2');
select throws_ok(format('select public.admin_assistant_access_add(%L, %L)', :'ws_a', :'coach_a'), '42501',
  'admin: not authorised', 'a support admin cannot add');
select throws_ok(format('select public.admin_assistant_access_remove(%L, %L)', :'ws_a', :'coach_a'), '42501',
  'admin: not authorised', 'a support admin cannot remove');
select tests.act_as_aal(:'ro', 'aal2');
select throws_ok(format('select public.admin_assistant_access_add(%L, %L)', :'ws_a', :'coach_a'), '42501',
  'admin: not authorised', 'a readonly admin cannot add');
-- An owner admin whose last code is older than 10 minutes.
reset role;
update public.admin_secure_sessions set code_at = now() - interval '11 minutes' where user_id = :'adm';
select tests.act_as_session(:'adm', tests.session_of(:'adm'), 'aal2');
select throws_ok(format('select public.admin_assistant_access_add(%L, %L)', :'ws_a', :'coach_a'), '42501',
  'admin: fresh code needed', 'adding needs a code from the last 10 minutes');
reset role;
update public.admin_secure_sessions set code_at = now() where user_id = :'adm';
select is((select count(*)::int from public.assistant_access), 0, 'none of the refused calls added anything');
select is((select count(*)::int from public.admin_audit_log where action like 'assistant_access%'), 0,
  'and none wrote the audit log');

-- Until the clients' off switch is live, only test accounts can be given Sova (the database refuses, not just the page).
select ok(private.assistant_client_switch_live(), 'the off switch is marked live (20261231240100_assistant_switch_live.sql)');
-- The guard still holds for a database where it is not: put it back to false for these checks (rolled back at the end).
create or replace function private.assistant_client_switch_live() returns boolean
  language sql stable set search_path = '' as $$ select false $$;
select tests.act_as_aal(:'adm', 'aal2');
select is(public.admin_assistant_client_switch_live(), false, 'the page is told when the off switch is not live');
select throws_ok(format('select public.admin_assistant_access_add(%L, %L)', :'ws_a', :'coach_a'), 'P0001',
  'admin: clients can''t turn Sova off yet, so only test accounts', 'a real coach cannot get it yet');
select tests.act_as_aal(:'ro', 'aal2');
select is(public.admin_assistant_client_switch_live(), false, 'any admin role can read that');
select tests.act_as(:'coach_a');
select throws_ok('select public.admin_assistant_client_switch_live()', '42501', null, 'a coach cannot');
reset role;
update public.workspaces set is_test = true where id = :'ws_c';
select tests.act_as_aal(:'adm', 'aal2');
select is(public.admin_assistant_access_add(:'ws_c', :'coach_c'), true, 'a test account can get it');
select is(public.admin_assistant_access_remove(:'ws_c', :'coach_c'), true, 'and lose it');
reset role;
update public.workspaces set is_test = false where id = :'ws_c';
select is((select count(*)::int from public.assistant_access), 0, 'nothing is left');
-- From here on the switch is live again.
create or replace function private.assistant_client_switch_live() returns boolean
  language sql stable set search_path = '' as $$ select true $$;

-- The owner admin with a fresh code adds a coach.
select tests.act_as_aal(:'adm', 'aal2');
select is(public.admin_assistant_access_add(:'ws_a', :'coach_a'), true, 'an owner admin adds a coach');
select is(public.admin_assistant_access_add(:'ws_a', :'coach_a'), false, 'adding again changes nothing');
select throws_ok(format('select public.admin_assistant_access_add(%L, %L)', :'ws_a', :'client_a'), 'P0002',
  'admin: not a coach of that workspace', 'a client of the workspace cannot get it');
select throws_ok(format('select public.admin_assistant_access_add(%L, %L)', :'ws_b', :'coach_a'), 'P0002',
  'admin: not a coach of that workspace', 'a coach of another workspace cannot get it there');
select throws_ok(format('select public.admin_assistant_access_add(%L, %L)', :'ws_a', :'sup'), 'P0002',
  'admin: not a coach of that workspace', 'nor someone who is in no workspace');
select throws_ok(format('select public.admin_assistant_access_add(null, %L)', :'coach_a'), 'P0002',
  'admin: not a coach of that workspace', 'an empty workspace is refused');
reset role;
select is((select count(*)::int from public.admin_audit_log where action = 'assistant_access_add' and admin_id = :'adm'
  and target_user_id = :'coach_a' and details = jsonb_build_object('workspace_id', :'ws_a'::uuid)), 1,
  'the add is in the audit log once (the repeat changed nothing, so no second row)');
select is((select added_by from public.assistant_access where workspace_id = :'ws_a' and coach_id = :'coach_a'), :'adm'::uuid,
  'the row records which admin added it');

-- What it gives: only that coach, in that workspace, with a two-step session.
select tests.act_as(:'coach_a');
select is(public.my_assistant_workspace(), :'ws_a'::uuid, 'the coach now has Sova in that workspace');
select is(public.assistant_reaches_me(), false, 'a coach is not a client it reaches');
select throws_ok('select * from public.assistant_access', '42501', null, 'the coach still cannot read the table');
select throws_ok(format('insert into public.assistant_access (workspace_id, coach_id) values (%L, %L)', :'ws_a', :'staff_a'),
  '42501', null, 'nor write it');
select throws_ok(format('delete from public.assistant_access where coach_id = %L', :'coach_a'), '42501', null, 'nor delete from it');
select tests.act_as_session(:'coach_a', gen_random_uuid(), 'aal1');
select is(public.my_assistant_workspace(), null, 'without a two-step session the coach has none');
select tests.act_as(:'staff_a');
select is(public.my_assistant_workspace(), null, 'another coach of the same workspace has none (per coach)');
select tests.act_as(:'coach_b');
select is(public.my_assistant_workspace(), null, 'a coach of another workspace has none');
select tests.act_as(:'client_a');
select is(public.my_assistant_workspace(), null, 'a client has none');
select is(public.assistant_reaches_me(), true, 'a client of a coach with Sova is told it reaches them');
select throws_ok('select * from public.assistant_access', '42501', null, 'the client cannot read the table');
select tests.act_as(:'client_b');
select is(public.assistant_reaches_me(), false, 'a client in another workspace is not');
reset role;

-- The counter refuses a coach without access, before counting anything.
set local role service_role;
select is(public.assistant_take_call(:'ws_a', :'coach_a'), 'ok', 'the proxy counts a call for a coach with access');
select is(public.assistant_take_call(:'ws_a', :'staff_a'), 'no_access', 'a coach of the workspace without access is refused');
select is(public.assistant_take_call(:'ws_b', :'coach_b'), 'no_access', 'a coach of another workspace is refused');
select throws_ok(format('select public.assistant_take_call(%L, %L)', :'ws_b', :'coach_a'), '42501', 'not_coach',
  'the access of one workspace does not count in another');
reset role;
select is((select count(*)::int from public.assistant_usage where subject in (:'staff_a', :'coach_b', :'ws_b')), 0,
  'a refused coach adds to no counter');

-- At most two workspaces have access.
select tests.act_as_aal(:'adm', 'aal2');
select is(public.admin_assistant_access_add(:'ws_a', :'staff_a'), true, 'a second coach in the same workspace');
select is(public.admin_assistant_access_add(:'ws_b', :'coach_b'), true, 'a second workspace');
select throws_ok(format('select public.admin_assistant_access_add(%L, %L)', :'ws_c', :'coach_c'), 'P0001',
  'admin: Sova is on for 2 workspaces already', 'a third workspace is refused');
select is(public.admin_assistant_access_add(:'ws_a', :'staff2_a'), true, 'more coaches in a workspace that has it are fine');
reset role;
select throws_ok(format('insert into public.assistant_access (workspace_id, coach_id) values (%L, %L)', :'ws_c', :'coach_c'),
  'P0001', 'admin: Sova is on for 2 workspaces already', 'the cap holds for a direct write too (service role, SQL editor)');
select is((select count(*)::int from public.assistant_access where workspace_id = :'ws_c'), 0, 'the third workspace has none');

-- The list, for the future admin screen.
select tests.act_as_aal(:'adm', 'aal2');
select results_eq(
  format($q$select workspace_id, coach_id, coach_email, coach_role from public.admin_assistant_access_list()
    where workspace_id in (%L, %L) order by workspace_name, coach_email$q$, :'ws_a', :'ws_b'),
  format($q$values (%L::uuid, %L::uuid, 'ac-coach-a@t.local', 'owner'), (%L::uuid, %L::uuid, 'ac-staff-a@t.local', 'staff'),
    (%L::uuid, %L::uuid, 'ac-staff2-a@t.local', 'staff'), (%L::uuid, %L::uuid, 'ac-coach-b@t.local', 'owner')$q$,
    :'ws_a', :'coach_a', :'ws_a', :'staff_a', :'ws_a', :'staff2_a', :'ws_b', :'coach_b'),
  'the owner admin sees every coach with Sova, with workspace and role');
select is((select max(workspace_name) from public.admin_assistant_access_list() where workspace_id = :'ws_a'), 'AC A',
  'with the workspace name');
select is((select added_by_email from public.admin_assistant_access_list() where coach_id = :'coach_a'), 'ac-owner-admin@t.local',
  'and who added it');
select tests.act_as_aal(:'ro', 'aal2');
select is((select coach_email from public.admin_assistant_access_list() where coach_id = :'coach_a'), 'ac…@t.local',
  'a readonly admin can list it, with emails masked');
select tests.act_as_aal(:'sup', 'aal2');
select is((select count(*)::int from public.admin_assistant_access_list()), 4, 'a support admin can list it');

-- Removing.
select tests.act_as_aal(:'adm', 'aal2');
select is(public.admin_assistant_access_remove(:'ws_a', :'staff_a'), true, 'an owner admin removes a coach');
select is(public.admin_assistant_access_remove(:'ws_a', :'staff_a'), false, 'removing again changes nothing');
reset role;
-- Removing needs no fresh code: turning it off should always be quick.
update public.admin_secure_sessions set code_at = now() - interval '11 minutes' where user_id = :'adm';
select tests.act_as_session(:'adm', tests.session_of(:'adm'), 'aal2');
select is(public.admin_assistant_access_remove(:'ws_a', :'staff2_a'), true, 'removing works without a fresh code');
reset role;
update public.admin_secure_sessions set code_at = now() where user_id = :'adm';
select is((select count(*)::int from public.admin_audit_log where action = 'assistant_access_remove' and admin_id = :'adm'
  and target_user_id in (:'staff_a', :'staff2_a') and details ->> 'workspace_id' = :'ws_a'), 2,
  'each removal is in the audit log once');
select tests.act_as(:'staff_a');
select is(public.my_assistant_workspace(), null, 'the removed coach has none');
reset role;
set local role service_role;
select is(public.assistant_take_call(:'ws_a', :'staff_a'), 'no_access', 'and the counter refuses them');
reset role;

-- Losing the coach role takes access away, and getting it back does not restore it.
select tests.act_as_aal(:'adm', 'aal2');
select public.admin_assistant_access_add(:'ws_a', :'staff_a');
select public.admin_assistant_access_add(:'ws_a', :'staff2_a');
reset role;
update public.workspace_members set role = 'client' where workspace_id = :'ws_a' and user_id = :'staff_a';
select is((select count(*)::int from public.assistant_access where coach_id = :'staff_a'), 0, 'a coach turned client loses it');
update public.workspace_members set role = 'staff' where workspace_id = :'ws_a' and user_id = :'staff_a';
select is((select count(*)::int from public.assistant_access where coach_id = :'staff_a'), 0, 'and does not get it back as coach');
delete from public.workspace_members where workspace_id = :'ws_a' and user_id = :'staff2_a';
select is((select count(*)::int from public.assistant_access where coach_id = :'staff2_a'), 0, 'a coach removed from the workspace loses it');
select is((select count(*)::int from public.assistant_access where coach_id = :'coach_a'), 1, 'other coaches keep theirs');

-- A deleted workspace frees its place under the cap.
delete from public.workspaces where id = :'ws_b';
select is((select count(*)::int from public.assistant_access where workspace_id = :'ws_b'), 0, 'a deleted workspace loses it');
select tests.act_as_aal(:'adm', 'aal2');
select is(public.admin_assistant_access_add(:'ws_c', :'coach_c'), true, 'and another workspace can then get it');
reset role;

-- A coach with Sova in two workspaces gets the same one every time (the lowest id), whatever order the rows are in.
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws_c', :'coach_a', 'staff');
insert into public.assistant_access (workspace_id, coach_id) values (:'ws_c', :'coach_a');
select tests.act_as(:'coach_a');
select is(public.my_assistant_workspace(), least(:'ws_a'::uuid, :'ws_c'::uuid), 'the same workspace every time');
reset role;

select * from finish();
rollback;
