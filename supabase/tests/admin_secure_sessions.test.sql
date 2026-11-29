begin;
select plan(30);

-- Admin site two-step checked by the admin site's server (20261128210000_admin_secure_sessions.sql): an aal2 token
-- alone (codes guessed straight against Supabase Auth) no longer opens any admin_* function; owner changes need a
-- code from the last 10 minutes; code tries are limited per account (service role only).

select tests.create_user('as-owner@t.local', 'Olive Owner') as owner \gset
select tests.create_user('as-support@t.local', 'Sue Port') as support \gset
select tests.create_user('as-new@t.local', 'Nina New') as newbie \gset
insert into public.admin_users (user_id, role) values (:'owner', 'owner'), (:'support', 'support');
select gen_random_uuid() as s_owner \gset
select gen_random_uuid() as s_other \gset
select gen_random_uuid() as s_sup \gset

-- ---------- Who can touch the tables and functions ----------

select ok(not has_table_privilege('authenticated', 'public.admin_secure_sessions', 'select')
  and not has_table_privilege('authenticated', 'public.admin_secure_sessions', 'insert')
  and not has_table_privilege('anon', 'public.admin_secure_sessions', 'insert'),
  'signed-in users can neither read nor write admin_secure_sessions');
select ok(not has_table_privilege('authenticated', 'public.admin_mfa_attempts', 'update')
  and not has_table_privilege('authenticated', 'public.admin_mfa_attempts', 'select'),
  'signed-in users cannot read or reset their code tries');
select ok((select relrowsecurity from pg_class where oid = 'public.admin_secure_sessions'::regclass)
  and (select relrowsecurity from pg_class where oid = 'public.admin_mfa_attempts'::regclass), 'both tables have RLS on');
select ok(not has_function_privilege('authenticated', 'public.admin_mfa_take_attempt(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.admin_mfa_clear_failures(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.admin_mfa_note_failure(uuid)', 'execute'),
  'only the service role counts code tries');
select ok(has_function_privilege('service_role', 'public.admin_mfa_take_attempt(uuid)', 'execute'), 'the service role may');
select table_privs_are('public', 'admin_secure_sessions', 'service_role', array['SELECT', 'INSERT', 'DELETE'],
  'the service role writes sessions but never moves their expiry');

-- ---------- aal2 alone is not enough ----------

select tests.act_as_session(:'owner', :'s_owner', 'aal2');
select throws_ok('select * from public.admin_list_admins()', '42501', 'admin: sign in again',
  'an aal2 session the admin site never checked is refused');
select throws_ok('select public.admin_require_owner()', '42501', 'admin: sign in again',
  'the Edge Functions'' owner check refuses it too');
reset role;

select tests.vouch_admin_session(:'owner', :'s_other');
select tests.act_as_session(:'owner', :'s_owner', 'aal2');
select throws_ok('select * from public.admin_list_admins()', '42501', 'admin: sign in again',
  'a checked row for another session of the same admin does not help');
reset role;

select tests.vouch_admin_session(:'support', :'s_owner');
select tests.act_as_session(:'owner', :'s_owner', 'aal2');
select throws_ok('select * from public.admin_list_admins()', '42501', 'admin: sign in again',
  'a row naming this session but another admin does not help');
reset role;
delete from public.admin_secure_sessions where session_id = :'s_owner';

select tests.vouch_admin_session(:'owner', :'s_owner');
select tests.act_as_session(:'owner', :'s_owner', 'aal2');
select lives_ok('select * from public.admin_list_admins()', 'a checked session works');
select ok(public.admin_require_owner(), 'admin_require_owner passes');
reset role;

select tests.act_as_session(:'owner', :'s_owner', 'aal1');
select throws_ok('select * from public.admin_list_admins()', '42501', 'admin: not authorised', 'aal1 is still refused');
reset role;

-- ---------- 12 hours, set by the database ----------

select ok((select expires_at between now() + interval '11 hours 59 minutes' and now() + interval '12 hours'
  from public.admin_secure_sessions where session_id = :'s_owner'), 'a row lasts 12 hours from the code');
select throws_ok(format($$insert into public.admin_secure_sessions (session_id, user_id, expires_at) values (%L, %L, now() + interval '2 days')$$,
  gen_random_uuid(), :'owner'), '23514', null, 'nobody can write a longer session');

update public.admin_secure_sessions set created_at = now() - interval '13 hours', expires_at = now() - interval '1 hour'
where session_id = :'s_owner';
select tests.act_as_session(:'owner', :'s_owner', 'aal2');
select throws_ok('select * from public.admin_list_admins()', '42501', 'admin: sign in again', 'after 12 hours: sign in again');
reset role;
update public.admin_secure_sessions set created_at = now(), expires_at = now() + interval '12 hours' where session_id = :'s_owner';

-- ---------- Kill switch ----------

update public.app_config set admin_db_two_step = false;
select tests.act_as_session(:'owner', gen_random_uuid(), 'aal2');
select lives_ok('select * from public.admin_list_admins()', 'kill switch off: aal2 alone works again');
reset role;
update public.app_config set admin_db_two_step = true;

-- ---------- Fresh code for owner changes ----------

select tests.act_as_session(:'owner', :'s_owner', 'aal2', now() - interval '11 minutes');
select throws_ok(format('select public.admin_set_admin(%L, %L)', 'as-new@t.local', 'readonly'), '42501', 'admin: fresh code needed',
  'adding an admin needs a code from the last 10 minutes');
select throws_ok(format('select public.admin_remove_admin(%L)', :'support'), '42501', 'admin: fresh code needed',
  'removing an admin too');
select throws_ok('select public.admin_require_owner_fresh()', '42501', 'admin: fresh code needed',
  'and the Edge Function check before a delete or two-step reset');
select lives_ok('select * from public.admin_list_admins()', 'reading the admin list does not');
reset role;

select tests.act_as_session(:'owner', :'s_owner', 'aal2', now() - interval '2 minutes');
select ok(public.admin_require_owner_fresh(), 'a code 2 minutes old is fresh');
select lives_ok(format('select public.admin_set_admin(%L, %L)', 'as-new@t.local', 'readonly'), 'adding an admin works with it');
reset role;

-- A support admin with a fresh code still can't.
select tests.vouch_admin_session(:'support', :'s_sup');
select tests.act_as_session(:'support', :'s_sup', 'aal2');
select throws_ok('select public.admin_require_owner_fresh()', '42501', 'admin: not authorised', 'support is not an owner');
reset role;

-- ---------- Code tries (service role) ----------

select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
set local role service_role;
select is(array[public.admin_mfa_take_attempt(:'owner'), public.admin_mfa_take_attempt(:'owner'), public.admin_mfa_take_attempt(:'owner'),
  public.admin_mfa_take_attempt(:'owner'), public.admin_mfa_take_attempt(:'owner')], array[1, 2, 3, 4, 5], 'five tries');
select is(public.admin_mfa_note_failure(:'owner') is not null, true, 'the 5th wrong code in a row locks');
select is(public.admin_mfa_take_attempt(:'owner'), null, 'locked: no slot');
select ok((select locked_until > now() + interval '14 minutes' from public.admin_mfa_attempts where user_id = :'owner'), 'for 15 minutes');

select public.admin_mfa_clear_failures(:'support');
select is(array[public.admin_mfa_take_attempt(:'support'), public.admin_mfa_take_attempt(:'support'), public.admin_mfa_take_attempt(:'support'),
  public.admin_mfa_take_attempt(:'support'), public.admin_mfa_take_attempt(:'support'), public.admin_mfa_take_attempt(:'support')],
  array[1, 2, 3, 4, 5, null], 'a 6th try without noting failures locks as well');
select public.admin_mfa_take_attempt(:'newbie');
select public.admin_mfa_clear_failures(:'newbie');
select is((select failed_attempts from public.admin_mfa_attempts where user_id = :'newbie'), 0, 'a right code starts the count again');
reset role;

select * from finish();
rollback;
