begin;
select plan(63);

-- Coach sign-in security (migration 20261121009000_coach_signin_security.sql). Proves: recovery-code hashes are
-- unreadable by everyone but the service role; a coach reads only their own security rows and can't write any of
-- them (a password-only session must not be able to bump, lower or reset the device epoch or approve a passkey);
-- the epoch bump and the admin reset are service-role only; the reset clears everything, bumps the epoch and audits.

-- ---------- Catalog ----------
select ok(bool_and(c.relrowsecurity), 'all five tables have row-level security')
from pg_class c where c.oid in ('public.coach_security'::regclass, 'public.coach_passkeys'::regclass,
  'public.coach_trusted_devices'::regclass, 'public.coach_recovery_codes'::regclass, 'public.coach_security_events'::regclass);
select is((select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'coach_security_events'), 0,
  'coach_security_events has no policy at all');
select ok(not bool_or(has_table_privilege(r, 'public.coach_security_events', p)),
  'anon and authenticated have no privilege on coach_security_events')
from unnest(array['anon', 'authenticated']) r cross join unnest(array['select', 'insert', 'update', 'delete']) p;
select is((select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'coach_recovery_codes'), 0,
  'coach_recovery_codes has no policy at all');
select ok(not bool_or(has_table_privilege(r, 'public.coach_recovery_codes', p)),
  'anon and authenticated have no privilege on coach_recovery_codes')
from unnest(array['anon', 'authenticated']) r
cross join unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) p;
select table_privs_are('public', 'coach_security', 'authenticated', array['SELECT'], 'authenticated may only select coach_security');
select table_privs_are('public', 'coach_passkeys', 'authenticated', array['SELECT'], 'authenticated may only select coach_passkeys');
select table_privs_are('public', 'coach_trusted_devices', 'authenticated', array['SELECT'],
  'authenticated may only select coach_trusted_devices');
select ok(not bool_or(has_table_privilege('anon', t, 'select')), 'anon reads none of them')
from unnest(array['public.coach_security', 'public.coach_passkeys', 'public.coach_trusted_devices']) t;
select table_privs_are('public', 'coach_recovery_codes', 'service_role', array['SELECT', 'INSERT', 'UPDATE', 'DELETE'],
  'the service role has exactly select/insert/update/delete on coach_recovery_codes');
select ok(
  bool_and(has_function_privilege('service_role', f, 'execute'))
    and not bool_or(has_function_privilege('authenticated', f, 'execute'))
    and not bool_or(has_function_privilege('anon', f, 'execute')),
  'the epoch bump, the failure counter and the admin reset are for the service role only')
from unnest(array['public.coach_security_bump_epoch(uuid, uuid)', 'public.coach_security_note_failure(uuid, text)',
  'public.coach_security_take_attempt(uuid)', 'public.coach_security_take_email_send(uuid)',
  'public.admin_reset_two_step(uuid, uuid, jsonb)']) f;
select ok(not bool_or(prosecdef), 'the epoch bump and the attempt counters are security invoker')
from pg_proc where oid in ('public.coach_security_bump_epoch(uuid, uuid)'::regprocedure, 'public.coach_security_note_failure(uuid, text)'::regprocedure,
  'public.coach_security_take_attempt(uuid)'::regprocedure, 'public.coach_security_take_email_send(uuid)'::regprocedure);

-- ---------- People ----------
select tests.create_user('cs-leo@t.local', 'Leo Brand') as leo \gset
select tests.create_workspace('Leo Coaching', :'leo') as ws \gset
select tests.create_user('cs-maya@t.local', 'Maya Patel') as maya \gset
select tests.create_workspace('Maya Coaching', :'maya') as ws2 \gset
select tests.create_user('cs-vic@t.local', 'Vic Client') as vic \gset
select tests.add_client(:'ws', :'vic');
select tests.create_user('cs-owner@t.local', 'Olive Owner') as owner \gset
select tests.create_user('cs-ro@t.local', 'Rob Readonly') as ro \gset
insert into public.admin_users (user_id, role) values (:'owner', 'owner'), (:'ro', 'readonly');

-- Seed as the service role (the web app's store does the same).
set local role service_role;
insert into public.coach_security (user_id, device_epoch, codes_generated_at, last_signin_at, last_signin_method, totp_factor_id)
values (:'leo', 2, now(), now(), 'passkey', gen_random_uuid()), (:'maya', 0, now(), null, null, null);
insert into public.coach_passkeys (passkey_id, user_id, friendly_name)
values (gen_random_uuid(), :'leo', 'iPhone'), (gen_random_uuid(), :'leo', 'MacBook'), (gen_random_uuid(), :'maya', 'iPad');
insert into public.coach_trusted_devices (user_id, label, device_epoch, expires_at)
values (:'leo', 'iPhone', 2, now() + interval '30 days'), (:'leo', 'Mac', 2, now() + interval '30 days'),
       (:'leo', 'Old', 1, now() - interval '1 day'), (:'maya', 'iPad', 0, now() + interval '30 days');
insert into public.coach_recovery_codes (user_id, code_hash, used_at)
select :'leo', encode(extensions.digest('leo' || g::text, 'sha256'), 'hex'), case when g <= 2 then now() end
from generate_series(1, 10) g;
insert into public.coach_recovery_codes (user_id, code_hash)
select :'maya', encode(extensions.digest('maya' || g::text, 'sha256'), 'hex') from generate_series(1, 10) g;
select throws_ok(format('insert into public.coach_recovery_codes (user_id, code_hash) values (%L, %L)', :'leo', 'not-a-hash'),
  '23514', null, 'a code hash must be 64 hex characters');
reset role;

-- ---------- A coach reads only their own rows ----------
select tests.act_as(:'leo');
select is((select count(*)::int from public.coach_security), 1, 'Leo sees one security row');
select is((select user_id from public.coach_security), :'leo'::uuid, '… his own');
select is((select device_epoch from public.coach_security), 2, '… with his epoch');
select is((select count(*)::int from public.coach_passkeys), 2, 'Leo sees his two passkeys, not Maya''s');
select is((select count(*)::int from public.coach_trusted_devices), 3, 'Leo sees his own trusted devices only');
select throws_ok('select count(*) from public.coach_recovery_codes', '42501', null, 'Leo can''t read recovery code hashes, even his own');

-- … and can write none of them (a password-only session must not touch the epoch or approve a passkey).
select throws_ok(format('update public.coach_security set device_epoch = 0 where user_id = %L', :'leo'), '42501', null,
  'Leo can''t lower his epoch');
select throws_ok(format('update public.coach_security set codes_generated_at = null where user_id = %L', :'leo'), '42501', null,
  'Leo can''t mark his set-up unfinished');
select throws_ok(format('update public.coach_security set totp_factor_id = gen_random_uuid() where user_id = %L', :'leo'), '42501', null,
  'Leo can''t approve an authenticator himself');
select throws_ok(format('delete from public.coach_security where user_id = %L', :'leo'), '42501', null,
  'Leo can''t delete his security row');
select throws_ok(format('insert into public.coach_passkeys (passkey_id, user_id) values (gen_random_uuid(), %L)', :'leo'),
  '42501', null, 'Leo can''t approve a passkey himself');
select throws_ok(format('insert into public.coach_trusted_devices (user_id, device_epoch, expires_at) values (%L, 2, now())', :'leo'),
  '42501', null, 'Leo can''t add a trusted device row');
select throws_ok(format('delete from public.coach_recovery_codes where user_id = %L', :'leo'), '42501', null,
  'Leo can''t delete recovery codes');
select throws_ok(format('select public.coach_security_bump_epoch(%L)', :'leo'), '42501', null,
  'Leo can''t call the epoch bump');
select throws_ok(format('select public.coach_security_note_failure(%L, %L)', :'leo', 'code_failed'), '42501', null,
  'Leo can''t call the failure counter');
select throws_ok(format('select public.coach_security_take_attempt(%L)', :'leo'), '42501', null, 'Leo can''t take attempt slots himself');
select throws_ok(format('update public.coach_security set locked_until = null, failed_attempts = 0 where user_id = %L', :'leo'), '42501', null,
  'Leo can''t lift his own lock-out');
select throws_ok(format('select public.admin_reset_two_step(%L, %L, %L)', :'owner', :'leo', '{}'), '42501', null,
  'Leo can''t call the admin reset');

-- A client and anon see nothing.
select tests.act_as(:'vic');
select is((select count(*)::int from public.coach_security) + (select count(*)::int from public.coach_passkeys)
  + (select count(*)::int from public.coach_trusted_devices), 0, 'a client sees no coach security rows');
select tests.act_as_anon();
select throws_ok('select count(*) from public.coach_security', '42501', null, 'anon can''t read coach_security');
reset role;

-- ---------- Epoch bump (service role) ----------
set local role service_role;
select is(public.coach_security_bump_epoch(:'leo'), 3, 'the bump adds one to the epoch');
select ok((select epoch_at > now() - interval '1 minute' from public.coach_security where user_id = :'leo'), '… and stamps epoch_at');
select is(public.coach_security_bump_epoch(:'vic'), 1, 'a user without a row gets one at epoch 1');
select is(public.coach_security_bump_epoch(:'leo', '00000000-0000-4000-8000-0000000000aa'), 4, 'a bump can keep one session');
select is((select epoch_keep_session from public.coach_security where user_id = :'leo'), '00000000-0000-4000-8000-0000000000aa'::uuid,
  '… recorded as the session that made the change');
select is(public.coach_security_bump_epoch(:'leo'), 5, 'the next bump keeps none');
select is((select epoch_keep_session from public.coach_security where user_id = :'leo'), null, '… so no session is kept any more');

-- ---------- Code attempts: a slot is taken first (atomically), 5 tries, then a 15-minute lock ----------
select is(array(select public.coach_security_take_attempt(:'maya') from generate_series(1, 5)), array[1, 2, 3, 4, 5],
  'five attempts each take the next slot');
select is(public.coach_security_take_attempt(:'maya'), null, 'the 6th attempt is refused…');
select ok((select locked_until > now() + interval '14 minutes' from public.coach_security where user_id = :'maya'), '… and locks code entry for 15 minutes');
select is(public.coach_security_take_attempt(:'maya'), null, 'no slot while locked, so nothing reaches Supabase');
-- A right code resets the count; the 5th wrong one in a row locks straight away.
update public.coach_security set locked_until = null, failed_attempts = 0 where user_id = :'vic';
select public.coach_security_take_attempt(:'vic') from generate_series(1, 4);
select is(public.coach_security_note_failure(:'vic', 'code_failed'), null, 'a wrong 4th code is logged, not locked');
select public.coach_security_take_attempt(:'vic');
select ok(public.coach_security_note_failure(:'vic', 'recovery_failed') > now(), 'the 5th wrong code in a row locks at once');
select is((select array_agg(kind order by id) from public.coach_security_events where user_id = :'vic' and kind <> 'email_code_sent'),
  array['code_failed', 'recovery_failed', 'locked'], 'wrong codes and the lock are logged');
-- Email codes for the first set-up: 3 per 15 minutes, none while locked.
select is(array(select public.coach_security_take_email_send(:'leo') from generate_series(1, 4)), array[true, true, true, false],
  'three email codes per 15 minutes');
select is(public.coach_security_take_email_send(:'maya'), false, 'no email code while code entry is locked');
reset role;

-- ---------- Admin reset ----------
insert into auth.sessions (id, user_id, created_at, updated_at) values (gen_random_uuid(), :'leo', now(), now()), (gen_random_uuid(), :'leo', now(), now()),
  (gen_random_uuid(), :'maya', now(), now());
set local role service_role;
select throws_ok(format('select public.admin_reset_two_step(%L, %L, %L)', :'ro', :'leo', '{}'), '42501', null,
  'a readonly admin id is refused');
select throws_ok(format('select public.admin_reset_two_step(null, %L, %L)', :'leo', '{}'), '42501', null, 'no admin id is refused');
select throws_ok(format('select public.admin_reset_two_step(%L, %L, %L)', :'owner', :'vic', '{}'), 'P0002', null,
  'a client is not a coach: refused');
select is(public.admin_reset_two_step(:'owner', :'leo', '{"passkeys": 2, "authenticator": true}'),
  '{"recovery_codes_left": 8, "approved_passkeys": 2, "trusted_devices": 2, "sessions_ended": 2, "sessions_end_failed": false}'::jsonb,
  'the reset reports what it cleared (unused codes, approved passkeys, live trusted devices, sessions)');
reset role;
select is((select count(*)::int from auth.sessions where user_id = :'leo'), 0, 'every Supabase session of the coach is ended');
select is((select count(*)::int from auth.sessions where user_id = :'maya'), 1, 'other people''s sessions stay');
set local role service_role;
select is((select count(*)::int from public.coach_recovery_codes where user_id = :'leo'), 0, 'every recovery code is gone');
select is((select count(*)::int from public.coach_passkeys where user_id = :'leo')
  + (select count(*)::int from public.coach_trusted_devices where user_id = :'leo'), 0, 'approved passkeys and trusted devices are gone');
select is((select row(device_epoch, codes_generated_at is null, totp_factor_id is null) from public.coach_security where user_id = :'leo'),
  row(6, true, true), 'the epoch went up, the set-up is unfinished again and the authenticator is no longer approved');
select is((select count(*)::int from public.coach_passkeys where user_id = :'maya') + (select count(*)::int from public.coach_recovery_codes where user_id = :'maya'),
  11, 'another coach is untouched');
select is((select count(*)::int from public.coach_security_events where user_id = :'leo' and kind = 'admin_reset'), 1, 'the reset is in the coach''s security events too');
select is((select details ->> 'authenticator' from public.admin_audit_log where action = 'reset_two_step' and target_user_id = :'leo'),
  'true', 'the reset is in the audit log, with what was found');
reset role;

-- ---------- Admin coach page ----------
select tests.act_as_aal(:'ro', 'aal2');
select is(public.admin_coach(:'maya') -> 'two_step',
  jsonb_build_object('passkeys', jsonb_build_array('iPad'), 'authenticator', false, 'recovery_codes_left', 10, 'set_up', true,
    'last_signin_at', null, 'last_signin_method', null),
  'admin_coach shows the two-step panel to a readonly admin');

-- ---------- Deleting the account erases every sign-in security row ----------
reset role;
delete from auth.users where id = :'maya';
select is((select count(*)::int from public.coach_security where user_id = :'maya')
  + (select count(*)::int from public.coach_passkeys where user_id = :'maya')
  + (select count(*)::int from public.coach_trusted_devices where user_id = :'maya')
  + (select count(*)::int from public.coach_recovery_codes where user_id = :'maya')
  + (select count(*)::int from public.coach_security_events where user_id = :'maya'), 0,
  'deleting a coach''s account erases their sign-in security rows');

select * from finish();
rollback;
