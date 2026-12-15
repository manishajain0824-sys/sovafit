-- Audit hardening (migration 20261214900000_audit_hardening.sql; audits 01-db-rls L1, L2, L6 and 07 cost fix 2):
-- shares_workspace_with is no longer callable, the invite preview reveals nothing for a used or expired invite,
-- a user keeps at most 10 push devices, and the every-minute push dispatch skips the HTTP call when nothing is due.
begin;
select plan(23);

select tests.create_user('ah-coach@t.local', 'Coach') as coach \gset
select tests.create_workspace('AH Coaching', :'coach') as ws \gset
select tests.create_user('ah-sam@t.local', 'Sam') as sam \gset
select tests.add_client(:'ws', :'sam');
select tests.create_user('ah-kim@t.local', 'Kim') as kim \gset
select tests.add_client(:'ws', :'kim');

-- (a) shares_workspace_with: no roster oracle ------------------------------------------------------------------------
select ok(not has_function_privilege('authenticated', 'public.shares_workspace_with(uuid)', 'execute'),
  'authenticated cannot call shares_workspace_with');
select ok(not has_function_privilege('anon', 'public.shares_workspace_with(uuid)', 'execute'),
  'anon cannot call shares_workspace_with');
select tests.act_as(:'sam');
select throws_ok(format('select public.shares_workspace_with(%L)', :'kim'), '42501', null,
  'a client cannot ask whether another person shares their coach');
reset role;
select is((select count(*)::int from pg_policies
  where coalesce(qual, '') ~ 'shares_workspace_with' or coalesce(with_check, '') ~ 'shares_workspace_with'), 0,
  'no RLS or storage policy depends on shares_workspace_with (revoking it breaks nothing)');

-- (b) get_invite_preview: details only while the invite is valid -----------------------------------------------------
select tests.create_invite(:'ws', 'ah-valid@t.local', 'Val Id', :'coach', 'tok-ah-valid') as inv_valid \gset
select tests.create_invite(:'ws', 'ah-used@t.local', 'Use D', :'coach', 'tok-ah-used') as inv_used \gset
select tests.create_invite(:'ws', 'ah-old@t.local', 'Ol D', :'coach', 'tok-ah-old', now() - interval '1 second')
  as inv_old \gset
update public.client_invites set accepted_at = now(), accepted_by = :'sam' where id = :'inv_used';

select tests.act_as_anon();
select results_eq($$select status, workspace_name, email::text, first_name from public.get_invite_preview('tok-ah-valid')$$,
  $$values ('valid'::text, 'AH Coaching'::text, 'ah-valid@t.local'::text, 'Val'::text)$$,
  'a valid invite still shows the workspace, email and name');
select results_eq($$select status, workspace_name, email::text, full_name, first_name, last_name
    from public.get_invite_preview('tok-ah-used')$$,
  $$values ('accepted'::text, null::text, null::text, null::text, null::text, null::text)$$,
  'an accepted invite returns only its status (no email or name)');
select results_eq($$select status, workspace_name, email::text, full_name, first_name, last_name
    from public.get_invite_preview('tok-ah-old')$$,
  $$values ('expired'::text, null::text, null::text, null::text, null::text, null::text)$$,
  'an expired invite returns only its status (no email or name)');
select results_eq($$select status, workspace_name, email::text from public.get_invite_preview('tok-ah-nope')$$,
  $$values ('not_found'::text, null::text, null::text)$$, 'an unknown token is still not_found');
reset role;
select ok(has_function_privilege('anon', 'public.get_invite_preview(text)', 'execute'),
  'the invite page (anon) can still call the preview');

-- (c) push devices: at most 10 per user, oldest dropped -------------------------------------------------------------
select tests.act_as(:'sam');
select public.register_push_device(lpad(to_hex(i), 64, '0'), '1.0') from generate_series(1, 10) i;
reset role;
-- Make the age order explicit (every call in this transaction has the same now()): token 1 is the oldest.
update public.push_devices set updated_at = now() - make_interval(days => 100 - ('x' || right(token, 8))::bit(32)::int)
  where user_id = :'sam';
select is((select count(*)::int from public.push_devices where user_id = :'sam'), 10, 'ten devices are allowed');

select tests.act_as(:'sam');
select lives_ok($$select public.register_push_device(lpad(to_hex(11), 64, '0'), '1.0')$$, 'an 11th device registers');
reset role;
select is((select count(*)::int from public.push_devices where user_id = :'sam'), 10, 'the user still has 10 devices');
select ok(not exists (select 1 from public.push_devices where token = lpad(to_hex(1), 64, '0'))
  and exists (select 1 from public.push_devices where token = lpad(to_hex(11), 64, '0'))
  and exists (select 1 from public.push_devices where token = lpad(to_hex(2), 64, '0')),
  'the oldest device is dropped and the new one kept');

select tests.act_as(:'sam');
select lives_ok($$select public.register_push_device(lpad(to_hex(2), 64, '0'), '1.1')$$, 'refreshing a device at the cap works');
reset role;
select is((select count(*)::int from public.push_devices where user_id = :'sam'), 10,
  'refreshing an existing device drops nothing');

select tests.act_as(:'kim');
select public.register_push_device(lpad(to_hex(1000 + i), 64, '0'), '1.0') from generate_series(1, 3) i;
reset role;
select is((select count(*)::int from public.push_devices where user_id = :'kim'), 3, 'another user''s devices are counted apart');
select is((select count(*)::int from public.push_devices where user_id = :'sam'), 10, 'and leave the first user''s alone');

-- (d) push dispatch skips the call when nothing is due --------------------------------------------------------------
delete from public.push_outbox;
do $$
declare
  v_id uuid;
begin
  for v_id in select id from vault.secrets where name in ('send_push_url', 'send_push_secret') loop
    perform vault.update_secret(v_id, '');
  end loop;
end;
$$;
select throws_ok($$select public.push_dispatch('send')$$, '55000', null,
  'an empty outbox still reports missing Vault secrets');
do $$
declare
  v_id uuid;
begin
  select id into v_id from vault.secrets where name = 'send_push_url';
  if v_id is null then
    perform vault.create_secret('http://ah.test/functions/v1/send-push', 'send_push_url');
  else
    perform vault.update_secret(v_id, 'http://ah.test/functions/v1/send-push');
  end if;
  select id into v_id from vault.secrets where name = 'send_push_secret';
  if v_id is null then
    perform vault.create_secret('ah-push-secret', 'send_push_secret');
  else
    perform vault.update_secret(v_id, 'ah-push-secret');
  end if;
end;
$$;
-- Nothing due: a sent row, a row given up after 5 tries, one not due yet and one claimed by a run still going.
insert into public.push_outbox (user_id, workspace_id, type, group_key, sent_at, outcome) values
  (:'sam', :'ws', 'message', 'ah-sent', now(), 'sent');
insert into public.push_outbox (user_id, workspace_id, type, group_key, attempts, outcome) values
  (:'sam', :'ws', 'message', 'ah-failed', 5, 'failed');
insert into public.push_outbox (user_id, workspace_id, type, group_key, not_before) values
  (:'sam', :'ws', 'message', 'ah-later', now() + interval '1 hour');
insert into public.push_outbox (user_id, workspace_id, type, group_key, claimed_until) values
  (:'sam', :'ws', 'message', 'ah-claimed', now() + interval '1 minute');
select public.push_dispatch('send');
select is((select count(*)::int from net.http_request_queue where url = 'http://ah.test/functions/v1/send-push'), 0,
  'send with nothing due makes no HTTP call');
select public.push_dispatch('reminders');
select is((select count(*)::int from net.http_request_queue where url = 'http://ah.test/functions/v1/send-push'
  and convert_from(body, 'utf8')::jsonb ->> 'job' = 'reminders'), 1, 'the reminders job always calls');
select public.push_dispatch('group-photo-prune');
select is((select count(*)::int from net.http_request_queue where url = 'http://ah.test/functions/v1/send-push'
  and convert_from(body, 'utf8')::jsonb ->> 'job' = 'group-photo-prune'), 1,
  'the group-photo-prune job always calls, even with an empty outbox');
select throws_ok($$select public.push_dispatch('bogus')$$, '22023', null, 'an unknown job is still refused');
insert into public.push_outbox (user_id, workspace_id, type, group_key) values (:'sam', :'ws', 'message', 'ah-due');
select public.push_dispatch('send');
select is((select count(*)::int from net.http_request_queue where url = 'http://ah.test/functions/v1/send-push'
  and convert_from(body, 'utf8')::jsonb ->> 'job' = 'send'), 1, 'send with a due row calls send-push once');

select * from finish();
rollback;
