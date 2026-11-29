begin;
select plan(12);

-- my_pending_invite(): which coach the app asks "Join …?" about, without joining (20261128140000).
select tests.create_user('coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_workspace('Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('Workspace B', :'coach_b') as ws_b \gset
select tests.create_user('pat@t.local', 'Pat') as pat \gset
select tests.create_user('client@t.local', 'Client') as client \gset
select tests.add_client(:'ws_a', :'client');
select tests.create_user('unc@t.local', 'Unconfirmed', false) as unc \gset

select tests.create_invite(:'ws_a', 'pat@t.local', 'Pat', :'coach_a', 'tok-pat-a') as inv_pat_a \gset
select tests.create_invite(:'ws_b', 'pat@t.local', 'Pat', :'coach_b', 'tok-pat-b',
  now() + interval '14 days', now() + interval '1 minute') as inv_pat_b \gset
select tests.create_invite(:'ws_b', 'client@t.local', 'Client', :'coach_b', 'tok-client-b');
select tests.create_invite(:'ws_a', 'coach-b@t.local', 'Coach B', :'coach_a', 'tok-coach-b');
select tests.create_invite(:'ws_a', 'unc@t.local', 'Unconfirmed', :'coach_a', 'tok-unc');

select ok(not has_function_privilege('anon', 'public.my_pending_invite()', 'execute'), 'anon cannot execute my_pending_invite');
select ok(has_function_privilege('authenticated', 'public.my_pending_invite()', 'execute'), 'authenticated can execute my_pending_invite');

select tests.act_as(:'pat');
select results_eq('select workspace_id, workspace_name from public.my_pending_invite()',
  format($q$values (%L::uuid, 'Workspace B'::text)$q$, :'ws_b'), 'shows the most recently sent invite, like claim_invites');
reset role;
select is((select count(*)::int from public.workspace_members where user_id = :'pat'), 0, 'reading it joins nobody');
select ok((select accepted_at is null from public.client_invites where id = :'inv_pat_b'), 'reading it accepts no invite');

select tests.act_as(:'pat');
select is((select workspace_id from public.claim_invites()), :'ws_b'::uuid, 'claim_invites joins the coach that was shown');
select is((select count(*)::int from public.my_pending_invite()), 0, 'nothing pending once joined');
reset role;

-- Another user's invite is never shown (cross-client).
select tests.act_as(:'unc');
select is((select count(*)::int from public.my_pending_invite()), 0, 'unconfirmed email sees nothing');
reset role;
select tests.act_as(:'client');
select is((select count(*)::int from public.my_pending_invite()), 0, 'an existing client is never offered another coach');
reset role;
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.my_pending_invite()), 0, 'a coach is never offered a client invite');
reset role;
select tests.create_user('nobody@t.local', 'Nobody') as nobody \gset
select tests.act_as(:'nobody');
select is((select count(*)::int from public.my_pending_invite()), 0, 'a user with no invite sees no one else''s');
reset role;
select tests.act_as_anon();
select throws_ok('select * from public.my_pending_invite()', '42501', null, 'anon cannot call it');
reset role;

select * from finish();
rollback;
