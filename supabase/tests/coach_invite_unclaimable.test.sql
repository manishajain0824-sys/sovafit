-- send-invite now stores a pending invite for an address that belongs to a coach of another workspace (security
-- review L5: the inviting coach gets the same answer as for anyone). Such an invite must never turn a coach into a
-- client: neither the accept-invite path (accept_invite_for) nor the sign-in path (claim_invites) may use it.
begin;
select plan(10);

select tests.create_user('ciu-coach@t.local', 'Inviting Coach') as coach \gset
select tests.create_workspace('CIU Coaching', :'coach') as ws \gset
select tests.create_user('ciu-owner@t.local', 'Other Owner') as owner2 \gset
select tests.create_workspace('CIU Other', :'owner2') as ws2 \gset
select tests.create_user('ciu-staff@t.local', 'Other Staff') as staff2 \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws2', :'staff2', 'staff');

select tests.create_invite(:'ws', 'ciu-owner@t.local', 'Other Owner', :'coach', 'tok-ciu-owner-0000000000') as inv_owner \gset
select tests.create_invite(:'ws', 'ciu-staff@t.local', 'Other Staff', :'coach', 'tok-ciu-staff-0000000000') as inv_staff \gset

-- accept-invite path.
select is(public.accept_invite_for(:'inv_owner', :'owner2'), 'coach_account', 'an owner of another workspace cannot accept');
select is(public.accept_invite_for(:'inv_staff', :'staff2'), 'coach_account', 'staff of another workspace cannot accept');

-- Sign-in path.
select tests.act_as(:'owner2');
select is((select count(*)::int from public.claim_invites()), 0, 'claim_invites links an owner to nothing');
reset role;
select tests.act_as(:'staff2');
select is((select count(*)::int from public.claim_invites()), 0, 'claim_invites links staff to nothing');
reset role;

select is((select count(*)::int from public.workspace_members where workspace_id = :'ws' and user_id in (:'owner2', :'staff2')),
  0, 'neither became a client of the inviting workspace');
select is((select count(*)::int from public.workspace_members where user_id in (:'owner2', :'staff2') and role = 'client'),
  0, 'neither has any client membership');
select is((select count(*)::int from public.client_invites where id in (:'inv_owner', :'inv_staff') and accepted_at is null),
  2, 'both invites stay open (unused)');
select is((select role::text from public.workspace_members where workspace_id = :'ws2' and user_id = :'owner2'), 'owner',
  'the owner keeps their own workspace');
select is((select role::text from public.workspace_members where workspace_id = :'ws2' and user_id = :'staff2'), 'staff',
  'the staff member keeps their role');
-- The invite preview (anon, invite page) still works, so the link looks like any other invite.
select is((select status from public.get_invite_preview('tok-ciu-owner-0000000000')), 'valid',
  'the invite page shows it like any other invite (accepting is what refuses)');

select * from finish();
rollback;
