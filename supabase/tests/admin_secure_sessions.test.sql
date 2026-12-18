begin;
select plan(40);

-- Admin site two-step checked by the admin site's server (20261128210000_admin_secure_sessions.sql): an aal2 token
-- alone (codes guessed straight against Supabase Auth) no longer opens any admin_* function; owner changes need a
-- code from the last 10 minutes; code tries are limited per account (service role only).

select tests.create_user('as-owner@t.local', 'Olive Owner') as owner \gset
select tests.create_user('as-support@t.local', 'Sue Port') as support \gset
select tests.create_user('as-new@t.local', 'Nina New') as newbie \gset
insert into public.admin_users (user_id, role) values (:'owner', 'owner'), (:'support', 'support');
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, secret, created_at, updated_at)
values (gen_random_uuid(), :'newbie', 'one', 'totp', 'verified', 'x', now(), now());
select gen_random_uuid() as s_owner \gset
select gen_random_uuid() as s_other \gset
select gen_random_uuid() as s_sup \gset
select gen_random_uuid() as s_rec \gset
select gen_random_uuid() as s_old \gset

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
select table_privs_are('public', 'admin_secure_sessions', 'service_role', array['SELECT', 'DELETE'],
  'the service role writes sessions only through admin_record_code, so it never sets their end or code time');
select ok(not has_function_privilege('authenticated', 'public.admin_record_code(uuid, uuid)', 'execute')
  and has_function_privilege('service_role', 'public.admin_record_code(uuid, uuid)', 'execute'), 'only the service role records a code');

-- ---------- aal2 alone is not enough, for any admin function ----------

-- Every public admin_* function a signed-in user may call, called (as an owner at aal2 with no checked session) with
-- null arguments: each must refuse with 'admin: sign in again'. Lists any that answered, or refused for another reason.
create function tests.admin_fns_open_without_session() returns text[]
language plpgsql as $fn$
declare
  r record;
  args text;
  open text[] := '{}';
begin
  for r in
    select p.proname, p.proargtypes from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'admin\_%' and p.proname <> 'admin_me'
      and has_function_privilege('authenticated', p.oid, 'execute')
    order by p.proname
  loop
    select string_agg(format('null::%s', format_type(t, null)), ', ' order by i) into args
    from unnest(r.proargtypes::oid[]) with ordinality as x(t, i);
    begin
      execute format('select * from public.%I(%s)', r.proname, coalesce(args, ''));
      open := open || r.proname::text;
    exception when others then
      if sqlerrm <> 'admin: sign in again' then
        open := open || (r.proname || ': ' || sqlerrm);
      end if;
    end;
  end loop;
  return open;
end;
$fn$;
select set_config('request.jwt.claims', json_build_object('sub', :'owner', 'role', 'authenticated', 'aal', 'aal2',
  'session_id', :'s_owner', 'amr', json_build_array(json_build_object('method', 'totp',
  'timestamp', floor(extract(epoch from now()))::bigint)))::text, true);
select is(tests.admin_fns_open_without_session(), '{}'::text[],
  'every admin_* function refuses an aal2 session the admin site never checked');
select ok((select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'admin\_%' and has_function_privilege('authenticated', p.oid, 'execute')) >= 20,
  'and that walked the whole admin API');
select set_config('request.jwt.claims', '', true);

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

-- ---------- 12 hours from the Supabase session's start, set by the database ----------

insert into auth.sessions (id, user_id, created_at, updated_at) values
  (:'s_rec', :'owner', now() - interval '11 hours', now()),
  (:'s_old', :'owner', now() - interval '13 hours', now());
select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
set local role service_role;
select ok(public.admin_record_code(:'owner', :'s_rec') between now() + interval '59 minutes' and now() + interval '1 hour',
  'a code in an 11-hour-old session counts only until the session is 12 hours old');
select ok(public.admin_record_code(:'owner', :'s_rec') between now() + interval '59 minutes' and now() + interval '1 hour',
  'another code never stretches it');
select is(public.admin_record_code(:'owner', :'s_old'), null, 'a session older than 12 hours: sign in again, whatever the code');
select is(public.admin_record_code(:'support', :'s_rec'), null, 'another user''s session is refused');
reset role;
select is((select count(*)::int from public.admin_secure_sessions where session_id in (:'s_old')), 0, 'nothing recorded for the old session');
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
select tests.act_as_session(:'owner', gen_random_uuid(), 'aal1');
select throws_ok('select * from public.admin_list_admins()', '42501', 'admin: not authorised', 'kill switch off: aal1 is still refused');
reset role;
select tests.act_as_session(:'newbie', gen_random_uuid(), 'aal2');
select throws_ok('select * from public.admin_overview()', '42501', 'admin: not authorised', 'kill switch off: a non-admin is still refused');
reset role;
select tests.act_as_session(:'support', gen_random_uuid(), 'aal2');
select throws_ok('select * from public.admin_list_admins()', '42501', 'admin: not authorised', 'kill switch off: the role is still checked');
reset role;
update public.app_config set admin_db_two_step = true;

-- ---------- Fresh code for owner changes ----------

-- The server last checked a code 11 minutes ago. The token's own amr says "just now" (a code sent straight to Supabase
-- Auth moves it): that must not count.
update public.admin_secure_sessions set code_at = now() - interval '11 minutes' where session_id = :'s_owner';
select tests.act_as_session(:'owner', :'s_owner', 'aal2');
select throws_ok(format('select public.admin_set_admin(%L, %L)', 'as-new@t.local', 'readonly'), '42501', 'admin: fresh code needed',
  'adding an admin needs a code the admin site checked in the last 10 minutes, whatever the token says');
select throws_ok(format('select public.admin_remove_admin(%L)', :'support'), '42501', 'admin: fresh code needed',
  'removing an admin too');
select throws_ok('select public.admin_require_owner_fresh()', '42501', 'admin: fresh code needed',
  'and the Edge Function check before a delete or two-step reset');
select lives_ok('select * from public.admin_list_admins()', 'reading the admin list does not');
reset role;

update public.admin_secure_sessions set code_at = now() - interval '2 minutes' where session_id = :'s_owner';
select tests.act_as_session(:'owner', :'s_owner', 'aal2', now() - interval '3 hours');
select ok(public.admin_require_owner_fresh(), 'a code the server checked 2 minutes ago is fresh');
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
