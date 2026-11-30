-- Coach billing step 4, task 3 (20261130060000_reserve_invite_seat_cas.sql): send-invite's compare-and-swap through
-- reserve_invite_seat (must-do 2), and "resend while the client accepts" (must-do 10) in both orders: a resend never
-- re-opens an invite the client just accepted, and an accept after a resend still works.
begin;
select plan(20);

create or replace function tests.ic_hash(p_id uuid) returns text language sql stable as $$
  select token_hash from public.client_invites where id = p_id;
$$;
create or replace function tests.ic_open(p_ws uuid, p_email text) returns integer language sql stable as $$
  select count(*)::integer from public.client_invites where workspace_id = p_ws and email = p_email and accepted_at is null;
$$;

select tests.create_user('ic-coach@t.local', 'IC Coach') as coach \gset
select tests.create_workspace('IC Free', :'coach') as ws \gset
update public.workspace_billing set status = 'free' where workspace_id = :'ws';

-- New invite ------------------------------------------------------------------------------------------------------------
select isnt(public.reserve_invite_seat(:'ws', 'ic-new@t.local', 'h-new', now() + interval '14 days', 'New', 'One', null, true, null),
  null, 'CAS, no invite seen and none there: inserted');
select is(tests.ic_open(:'ws', 'ic-new@t.local'), 1, 'one open invite');
select id as inv_new, sent_at as new_sent from public.client_invites where workspace_id = :'ws' and email = 'ic-new@t.local' \gset
select is(public.reserve_invite_seat(:'ws', 'ic-new@t.local', 'h-dup', now() + interval '14 days', 'New', 'One', null, true, null),
  null, 'CAS, no invite seen but one is there now (a concurrent send): nothing written');
select is(tests.ic_hash(:'inv_new'), 'h-new', 'the first send''s link still works');

-- Rotation -----------------------------------------------------------------------------------------------------------------
select is(public.reserve_invite_seat(:'ws', 'ic-new@t.local', 'h-stale', now() + interval '14 days', null, null, null, true,
  :'new_sent'::timestamptz - interval '1 second'), null, 'CAS with a stale sent_at: nothing written');
select is(tests.ic_hash(:'inv_new'), 'h-new', 'stale CAS: token unchanged');
select is(public.reserve_invite_seat(:'ws', 'ic-new@t.local', 'h-rot', now() + interval '14 days', null, null, null, true,
  :'new_sent'::timestamptz), :'inv_new'::uuid, 'CAS with the sent_at read: rotated');
select is(tests.ic_hash(:'inv_new'), 'h-rot', 'rotated: new token');
select is(public.reserve_invite_seat(:'ws', 'ic-new@t.local', 'h-plain', now() + interval '14 days'), :'inv_new'::uuid,
  'without CAS: rotates as before');

-- Resend while the client accepts (must-do 10) ---------------------------------------------------------------------------
-- Order 1: send-invite reads the invite, the client accepts, then send-invite writes. Nothing is written.
select tests.create_user('ic-acc@t.local', 'Acc Client') as acc \gset
select tests.create_invite(:'ws', 'ic-acc@t.local', 'Acc Client', :'coach', 'tok-acc') as inv_acc \gset
select sent_at as acc_sent from public.client_invites where id = :'inv_acc' \gset
select is(public.accept_invite_for(:'inv_acc', :'acc'), 'ok', 'the client accepts');
select is(public.reserve_invite_seat(:'ws', 'ic-acc@t.local', 'h-acc', now() + interval '14 days', null, null, null, true,
  :'acc_sent'::timestamptz), null, 'a resend that read the invite before the accept writes nothing');
select is(tests.ic_open(:'ws', 'ic-acc@t.local'), 0, 'no new open invite for someone who just joined');
select ok(exists (select 1 from public.workspace_members where workspace_id = :'ws' and user_id = :'acc' and role = 'client'),
  'the client is a member');

-- Order 2: the resend lands first, then the client accepts the same invite row: still accepted.
select tests.create_user('ic-acc2@t.local', 'Acc Two') as acc2 \gset
select tests.create_invite(:'ws', 'ic-acc2@t.local', 'Acc Two', :'coach', 'tok-acc2') as inv_acc2 \gset
select sent_at as acc2_sent from public.client_invites where id = :'inv_acc2' \gset
select is(public.reserve_invite_seat(:'ws', 'ic-acc2@t.local', 'h-acc2', now() + interval '14 days', null, null, null, true,
  :'acc2_sent'::timestamptz), :'inv_acc2'::uuid, 'the resend rotates first');
select is(public.accept_invite_for(:'inv_acc2', :'acc2'), 'ok', 'the client then accepts the same invite');

-- Seats with billing enforced ------------------------------------------------------------------------------------------------
update public.app_config set billing_enforced = true;
-- 2 clients + 1 open invite = 3 of 5; two more fit.
select isnt(public.reserve_invite_seat(:'ws', 'ic-4@t.local', 'h-4', now() + interval '14 days', null, null, null, true, null),
  null, 'enforced: the fourth seat');
select isnt(public.reserve_invite_seat(:'ws', 'ic-5@t.local', 'h-5', now() + interval '14 days', null, null, null, true, null),
  null, 'enforced: the fifth seat');
select throws_ok(format($$select public.reserve_invite_seat(%L, 'ic-6@t.local', 'h-6', now() + interval '14 days', null, null, null, true, null)$$, :'ws'),
  'PT429', 'client_limit', 'enforced: the sixth is refused');
select is(public.reserve_invite_seat(:'ws', 'ic-new@t.local', 'h-full-rot', now() + interval '14 days', null, null, null, true,
  (select sent_at from public.client_invites where id = :'inv_new')), :'inv_new'::uuid,
  'enforced and full: resending an open invite still works (no new seat)');
select is(public.reserve_invite_seat(:'ws', 'ic-new@t.local', 'h-full-lost', now() + interval '14 days', null, null, null, true,
  now() - interval '1 day'), null, 'enforced and full: a lost CAS returns null rather than a limit error');

select * from finish();
rollback;
