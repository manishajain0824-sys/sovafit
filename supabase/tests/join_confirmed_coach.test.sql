begin;
select plan(33);

-- join_confirmed_coach(): joins the coach the client said yes to, named by the invite link or by the coach shown on Home
-- (20261231100000).
select tests.create_user('coach-a@jc.local', 'Coach A') as coach_a \gset
select tests.create_user('coach-b@jc.local', 'Coach B') as coach_b \gset
select tests.create_user('coach-c@jc.local', 'Coach C') as coach_c \gset
select tests.create_workspace('Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('Workspace B', :'coach_b') as ws_b \gset
select tests.create_workspace('Workspace C', :'coach_c') as ws_c \gset
select tests.create_user('pat@jc.local', 'Pat') as pat \gset
select tests.create_user('sam@jc.local', 'Sam') as sam \gset
select tests.create_user('exp@jc.local', 'Exp') as exp \gset
select tests.create_user('unc@jc.local', 'Unconfirmed', false) as unc \gset

-- Pat and Sam are each invited by A, and later by B.
select tests.create_invite(:'ws_a', 'pat@jc.local', 'Pat', :'coach_a', 'jc-pat-a') as inv_pat_a \gset
select tests.create_invite(:'ws_b', 'pat@jc.local', 'Pat', :'coach_b', 'jc-pat-b',
  now() + interval '14 days', now() + interval '1 minute') as inv_pat_b \gset
select tests.create_invite(:'ws_a', 'sam@jc.local', 'Sam', :'coach_a', 'jc-sam-a') as inv_sam_a \gset
select tests.create_invite(:'ws_b', 'sam@jc.local', 'Sam', :'coach_b', 'jc-sam-b',
  now() + interval '14 days', now() + interval '1 minute') as inv_sam_b \gset
select tests.create_invite(:'ws_a', 'exp@jc.local', 'Exp', :'coach_a', 'jc-exp-a', now() - interval '1 day') as inv_exp_a \gset
select tests.create_invite(:'ws_b', 'exp@jc.local', 'Exp', :'coach_b', 'jc-exp-b') as inv_exp_b \gset
select tests.create_invite(:'ws_a', 'unc@jc.local', 'Unc', :'coach_a', 'jc-unc-a') as inv_unc_a \gset
select tests.create_invite(:'ws_a', 'coach-b@jc.local', 'Coach B', :'coach_a', 'jc-coach-b') as inv_coach_b \gset

select ok(not has_function_privilege('anon', 'public.join_confirmed_coach(text, uuid)', 'execute'), 'anon cannot execute it');
select ok(has_function_privilege('authenticated', 'public.join_confirmed_coach(text, uuid)', 'execute'), 'authenticated can execute it');
select tests.act_as_anon();
select throws_ok($$select * from public.join_confirmed_coach('jc-pat-a')$$, '42501', null, 'anon cannot call it');
reset role;

-- Asking for nothing, or for two things at once, joins nobody.
select tests.act_as(:'pat');
select is((select outcome from public.join_confirmed_coach()), 'not_found', 'no invite named: nothing to join');
select is((select outcome from public.join_confirmed_coach('jc-pat-a', :'ws_b')), 'not_found', 'a link and a coach together: refused');
select is((select outcome from public.join_confirmed_coach('jc-unknown')), 'not_found', 'an unknown link never falls back to another invite');
select is((select outcome from public.join_confirmed_coach(null, :'ws_c')), 'not_found', 'a coach who did not invite this email: nothing to join');
-- Someone else's link.
select is((select outcome from public.join_confirmed_coach('jc-sam-a')), 'email_mismatch', 'a link sent to another email is refused');
reset role;
select is((select count(*)::int from public.workspace_members where user_id = :'pat'), 0, 'none of those joined anyone');
select ok((select bool_and(accepted_at is null) from public.client_invites where id in (:'inv_pat_a', :'inv_pat_b', :'inv_sam_a')), 'none of those used an invite');

-- By link: A's link joins A although B's invite is newer.
select tests.act_as(:'pat');
select results_eq($$select outcome, workspace_id, workspace_name from public.join_confirmed_coach('jc-pat-a')$$,
  format($q$values ('ok'::text, %L::uuid, 'Workspace A'::text)$q$, :'ws_a'), 'the link of A joins A, not the newer invite of B');
reset role;
select results_eq(format('select workspace_id, role::text from public.workspace_members where user_id = %L', :'pat'),
  format($q$values (%L::uuid, 'client'::text)$q$, :'ws_a'), 'Pat is a client of A only');
select ok((select accepted_at is not null and accepted_by = :'pat' from public.client_invites where id = :'inv_pat_a'), 'the invite of A is used');
select ok((select accepted_at is null from public.client_invites where id = :'inv_pat_b'), 'the invite of B stays open');
select tests.act_as(:'pat');
select results_eq($$select outcome, workspace_id from public.join_confirmed_coach('jc-pat-a')$$,
  format($q$values ('ok'::text, %L::uuid)$q$, :'ws_a'), 'asking again after joining (a lost answer) says joined');
select results_eq($$select outcome, workspace_id, workspace_name from public.join_confirmed_coach('jc-pat-b')$$,
  $$values ('other_coach'::text, null::uuid, null::text)$$, 'a client of A cannot also join B by link');
select is((select outcome from public.join_confirmed_coach(null, :'ws_b')), 'other_coach', 'or by coach');
reset role;
select is((select count(*)::int from public.workspace_members where user_id = :'pat'), 1, 'Pat still has one coach');
select ok((select accepted_at is null from public.client_invites where id = :'inv_pat_b'), 'the invite of B is still open');

-- By coach (Home): A was shown, then B invited too.
select tests.act_as(:'sam');
select results_eq(format('select outcome, workspace_id from public.join_confirmed_coach(p_workspace_id => %L)', :'ws_a'),
  format($q$values ('ok'::text, %L::uuid)$q$, :'ws_a'), 'the coach shown is the coach joined, not the newest invite');
reset role;
select is((select array_agg(workspace_id) from public.workspace_members where user_id = :'sam'), array[:'ws_a'::uuid], 'Sam is a client of A only');
select ok((select accepted_at is null from public.client_invites where id = :'inv_sam_b'), 'the invite of B stays open');

-- Removed by A: the used link does not bring Sam back, and does not move Sam to B.
delete from public.workspace_members where user_id = :'sam';
select tests.act_as(:'sam');
select is((select outcome from public.join_confirmed_coach('jc-sam-a')), 'used', 'a used link stays used after leaving');
select is((select outcome from public.join_confirmed_coach(null, :'ws_a')), 'used', 'so does the used invite named by coach');
reset role;
select is((select count(*)::int from public.workspace_members where user_id = :'sam'), 0, 'Sam has no coach');

-- Expired: refused, with B's open invite left alone.
select tests.act_as(:'exp');
select is((select outcome from public.join_confirmed_coach('jc-exp-a')), 'expired', 'an expired link is refused');
select is((select outcome from public.join_confirmed_coach(null, :'ws_a')), 'expired', 'an expired invite named by coach is refused');
reset role;
select is((select count(*)::int from public.workspace_members where user_id = :'exp'), 0, 'and joins nobody');

select tests.act_as(:'unc');
select is((select outcome from public.join_confirmed_coach('jc-unc-a')), 'email_unconfirmed', 'an unconfirmed email cannot join');
reset role;
select tests.act_as(:'coach_b');
select is((select outcome from public.join_confirmed_coach('jc-coach-b')), 'coach_account', 'a coach is never linked as a client');
reset role;
select is((select count(*)::int from public.workspace_members where user_id in (:'unc', :'coach_b') and role = 'client'), 0, 'neither became a client');

-- Installed app versions keep their call.
select tests.act_as(:'exp');
select is((select workspace_id from public.claim_invites()), :'ws_b'::uuid, 'claim_invites still works for older apps');
select results_eq(format('select outcome, workspace_id from public.join_confirmed_coach(p_workspace_id => %L)', :'ws_b'),
  format($q$values ('ok'::text, %L::uuid)$q$, :'ws_b'), 'and the new call agrees with it');
reset role;

select * from finish();
rollback;
