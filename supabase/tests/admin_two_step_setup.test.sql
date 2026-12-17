begin;
select plan(9);

-- Two-step set-up for an account that is not (yet) an admin (20261217550000_admin_needs_authenticator.sql): the set-up
-- is rate-limited and audited by the server only, and even with a verified authenticator and an aal2 token the account
-- reads nothing.

select tests.create_user('setup-new@t.local', 'Nina New') as newbie \gset
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, secret, created_at, updated_at)
values (gen_random_uuid(), :'newbie', 'one', 'totp', 'verified', 'x', now(), now());

select ok(not has_function_privilege('authenticated', 'public.admin_two_step_setup_take(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.admin_two_step_setup_take(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.admin_two_step_setup_done(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.admin_two_step_setup_done(uuid)', 'execute'),
  'only the server can count or record a set-up');

set local role service_role;
select is((select count(*)::int from generate_series(1, 6) g where public.admin_two_step_setup_take(:'newbie')), 5,
  'five set-ups an hour, the sixth refused');
select lives_ok(format('select public.admin_two_step_setup_done(%L)', :'newbie'), 'a finished set-up is recorded');
reset role;

select is((select count(*)::int from public.admin_audit_log where admin_id = :'newbie' and action = 'start_two_step'), 5,
  'each allowed start is in the audit log');
select is((select count(*)::int from public.admin_audit_log where admin_id = :'newbie' and action = 'set_up_two_step'), 1,
  'the finished set-up is in the audit log');

select set_config('request.jwt.claims', json_build_object('sub', :'newbie', 'role', 'authenticated', 'aal', 'aal2',
  'session_id', gen_random_uuid())::text, true);
set local role authenticated;
select is_empty('select * from public.admin_me()', 'a set-up account is not an admin');
select throws_ok('select * from public.admin_list_admins()', null, null, 'it cannot list admins');
select throws_ok('select * from public.admin_audit()', null, null, 'it cannot read the audit log');
select throws_ok('select * from public.admin_people()', null, null, 'it cannot read people');
reset role;

select * from finish();
rollback;
