-- Coach billing step 1, part 5: the active/paused split follows membership changes
-- (20261130000500_billing_membership_trigger.sql). A client joining an over-limit workspace is paused, never rejected;
-- a client leaving frees a seat for the paused client with the most recent activity; the coach can choose who stays
-- active (choose_active_clients), at most once per 30 days except right after going over. All off while
-- billing_enforced = false; comped workspaces never pause.
begin;
select plan(58);

create or replace function tests.bm_paused(p_ws uuid) returns integer language sql as $$
  select count(*)::integer from public.paused_clients where workspace_id = p_ws;
$$;
create or replace function tests.bm_clients(p_ws uuid, p_prefix text, p_n integer) returns void language plpgsql as $$
begin
  for i in 1..p_n loop
    perform tests.add_client(p_ws, tests.create_user(p_prefix || i || '@t.local', p_prefix || ' ' || i));
  end loop;
end;
$$;
create or replace function tests.bm_user(p_email text) returns uuid language sql stable security definer set search_path = '' as $$
  select u.id from auth.users u where u.email = p_email;
$$;

-- Billing off: nothing pauses ---------------------------------------------------------------------------------------
select tests.create_user('bm-coach0@t.local', 'BM Coach 0') as coach0 \gset
select tests.create_workspace('BM Off', :'coach0') as ws0 \gset
update public.workspace_billing set status = 'free' where workspace_id = :'ws0';
select lives_ok(format($$select tests.bm_clients(%L, 'bm-off', 10)$$, :'ws0'), 'billing off: 10 clients join a free workspace');
select is(tests.bm_paused(:'ws0'), 0, 'billing off: nobody is paused');

-- choose_active_clients while off is a no-op (validated, nothing recorded, nobody paused).
select tests.act_as(:'coach0');
select lives_ok(format($$select public.choose_active_clients(%L, array[%L, %L]::uuid[])$$, :'ws0',
  tests.bm_user('bm-off1@t.local'), tests.bm_user('bm-off2@t.local')), 'billing off: choose_active_clients succeeds');
reset role;
select is(tests.bm_paused(:'ws0'), 0, 'billing off: choose_active_clients pauses nobody');
select is((select active_choice_at from public.workspace_billing where workspace_id = :'ws0'), null,
  'billing off: the choice is not recorded (the free first choice is kept for when billing is on)');

-- Leaving while off still drops the leaver's own pause row (nobody else changes).
insert into public.paused_clients (workspace_id, user_id) values (:'ws0', tests.bm_user('bm-off3@t.local'));
delete from public.workspace_members where workspace_id = :'ws0' and user_id = tests.bm_user('bm-off3@t.local');
select is(tests.bm_paused(:'ws0'), 0, 'billing off: a paused client who leaves takes their pause row along');

-- Billing on ---------------------------------------------------------------------------------------------------------
update public.app_config set billing_enforced = true;

select tests.create_user('bm-coach@t.local', 'BM Coach') as coach \gset
select tests.create_workspace('BM Free', :'coach') as ws \gset
update public.workspace_billing set status = 'free' where workspace_id = :'ws';
select tests.bm_clients(:'ws', 'bm-c', 5);
select is(tests.bm_paused(:'ws'), 0, 'five clients on a free workspace: nobody paused');
select lives_ok(format($$select tests.add_client(%L, tests.create_user('bm-c6@t.local', 'BM C6'))$$, :'ws'),
  'the sixth client joins (never rejected)');
select is(tests.bm_paused(:'ws'), 1, 'exactly one client is paused');
select ok(private.is_paused(:'ws', tests.bm_user('bm-c6@t.local')), 'the sixth (newest) client is the one paused');
select lives_ok(format($$select tests.add_client(%L, tests.create_user('bm-c7@t.local', 'BM C7'))$$, :'ws'),
  'the seventh client joins');
select ok(private.is_paused(:'ws', tests.bm_user('bm-c7@t.local')), 'the seventh client is paused too');
select is(tests.bm_paused(:'ws'), 2, 'two paused, five active');

-- c7 has the most recent workout activity, c6 none: a free seat goes to c7.
insert into public.workout_logs (workspace_id, client_id, name, status, started_at, last_activity_at)
values (:'ws', tests.bm_user('bm-c7@t.local'), 'BM log', 'in_progress', now() - interval '1 hour', now() - interval '5 minutes');
delete from public.workspace_members where workspace_id = :'ws' and user_id = tests.bm_user('bm-c1@t.local');
select is(tests.bm_paused(:'ws'), 1, 'an active client leaving un-pauses one paused client');
select ok(not private.is_paused(:'ws', tests.bm_user('bm-c7@t.local')), 'the paused client with the most recent activity is un-paused');
select ok(private.is_paused(:'ws', tests.bm_user('bm-c6@t.local')), 'the other paused client stays paused');

-- A paused client leaving frees no active seat: nobody else changes, their row goes.
delete from public.workspace_members where workspace_id = :'ws' and user_id = tests.bm_user('bm-c6@t.local');
select is(tests.bm_paused(:'ws'), 0, 'a paused client leaving removes their pause row');
select is((select count(*)::int from public.workspace_members where workspace_id = :'ws' and role = 'client'), 5,
  'five active clients remain');

-- Un-pause order falls back to the join date (newest first) when nobody has activity.
select tests.create_user('bm-coach2@t.local', 'BM Coach 2') as coach2 \gset
select tests.create_workspace('BM Order', :'coach2') as ws2 \gset
update public.workspace_billing set status = 'free', client_limit_override = 2 where workspace_id = :'ws2';
select tests.bm_clients(:'ws2', 'bm-o', 4);
update public.workspace_members set created_at = now() - interval '10 days' where user_id = tests.bm_user('bm-o3@t.local');
update public.workspace_members set created_at = now() - interval '5 days' where user_id = tests.bm_user('bm-o4@t.local');
update public.workspace_members set created_at = now() - interval '20 days'
  where user_id in (tests.bm_user('bm-o1@t.local'), tests.bm_user('bm-o2@t.local'));
select is(tests.bm_paused(:'ws2'), 2, 'limit 2: the third and fourth joiners are paused');
delete from public.workspace_members where workspace_id = :'ws2' and user_id = tests.bm_user('bm-o1@t.local');
select ok(not private.is_paused(:'ws2', tests.bm_user('bm-o4@t.local')), 'no activity: the most recently joined paused client is un-paused');
select ok(private.is_paused(:'ws2', tests.bm_user('bm-o3@t.local')), 'the earlier joiner stays paused');

-- billing_rebalance after a lower limit pauses the newest-joined active clients.
update public.workspace_billing set client_limit_override = 1 where workspace_id = :'ws2';
select private.billing_rebalance(:'ws2');
select is(tests.bm_paused(:'ws2'), 2, 'limit lowered to 1: rebalance pauses down to one active');
select ok(not private.is_paused(:'ws2', tests.bm_user('bm-o2@t.local')), 'the oldest joiner stays active');

-- With no choice made, the most recently active clients stay active (spec 6/17), even when the most active is the
-- newest joiner: no activity is paused first, then the oldest activity.
select tests.create_user('bm-coacha@t.local', 'BM Coach A') as coacha \gset
select tests.create_workspace('BM Activity', :'coacha') as wsa \gset
update public.workspace_billing set status = 'free', client_limit_override = 3 where workspace_id = :'wsa';
select tests.bm_clients(:'wsa', 'bm-a', 3);
update public.workspace_members set created_at = now() - interval '30 days' where user_id = tests.bm_user('bm-a1@t.local');
update public.workspace_members set created_at = now() - interval '20 days' where user_id = tests.bm_user('bm-a2@t.local');
update public.workspace_members set created_at = now() - interval '1 day' where user_id = tests.bm_user('bm-a3@t.local');
insert into public.workout_logs (workspace_id, client_id, name, status, started_at, last_activity_at, finished_at) values
  (:'wsa', tests.bm_user('bm-a2@t.local'), 'BM a2', 'completed', now() - interval '10 days', now() - interval '10 days', now() - interval '10 days'),
  (:'wsa', tests.bm_user('bm-a3@t.local'), 'BM a3', 'completed', now() - interval '1 hour', now() - interval '1 hour', now() - interval '1 hour');
update public.workspace_billing set client_limit_override = 2 where workspace_id = :'wsa';
select private.billing_rebalance(:'wsa');
select ok(private.is_paused(:'wsa', tests.bm_user('bm-a1@t.local')) and tests.bm_paused(:'wsa') = 1,
  'limit 3 -> 2: the oldest client with no activity is the one paused');
update public.workspace_billing set client_limit_override = 1 where workspace_id = :'wsa';
select private.billing_rebalance(:'wsa');
select ok(not private.is_paused(:'wsa', tests.bm_user('bm-a3@t.local')) and private.is_paused(:'wsa', tests.bm_user('bm-a2@t.local')),
  'limit 2 -> 1: the newest joiner, who is the most active, stays active; the less active older client is paused');

-- Open invites never pause existing clients: members come before pending invites (owner decision, 30 Nov).
select tests.create_user('bm-coach3@t.local', 'BM Coach 3') as coach3 \gset
select tests.create_workspace('BM Invites', :'coach3') as ws3 \gset
update public.workspace_billing set status = 'free' where workspace_id = :'ws3';
select tests.create_invite(:'ws3', 'bm-inv1@t.local', 'Inv One', :'coach3', 'bm-tok-inv1');
select tests.create_invite(:'ws3', 'bm-inv2@t.local', 'Inv Two', :'coach3', 'bm-tok-inv2');
select tests.bm_clients(:'ws3', 'bm-i', 5);
select is(tests.bm_paused(:'ws3'), 0, 'five clients + two open invites on a free workspace: nobody paused');

-- Comped workspaces never pause.
select tests.create_user('bm-coachc@t.local', 'BM Coach C') as coachc \gset
select tests.create_workspace('BM Comped', :'coachc') as wsc \gset
update public.workspace_billing set status = 'comped', comp_reason = 'test' where workspace_id = :'wsc';
select tests.bm_clients(:'wsc', 'bm-comp', 8);
select is(tests.bm_paused(:'wsc'), 0, 'comped: eight clients, nobody paused');
select private.billing_rebalance(:'wsc');
select is(tests.bm_paused(:'wsc'), 0, 'comped: rebalance pauses nobody');
select tests.act_as(:'coachc');
select lives_ok(format($$select public.choose_active_clients(%L, array[%L]::uuid[])$$, :'wsc', tests.bm_user('bm-comp1@t.local')),
  'comped: choose_active_clients succeeds');
reset role;
select is(tests.bm_paused(:'wsc'), 0, 'comped: choose_active_clients pauses nobody');

-- choose_active_clients ------------------------------------------------------------------------------------------------
-- ws: free (5), clients c2..c5, c7 all active. Add c8 (paused).
select tests.add_client(:'ws', tests.create_user('bm-c8@t.local', 'BM C8'));
select ok(private.is_paused(:'ws', tests.bm_user('bm-c8@t.local')), 'c8 joins paused');

select tests.act_as(:'coach');
select throws_ok(format($$select public.choose_active_clients(%L, array[%L,%L,%L,%L,%L,%L]::uuid[])$$, :'ws',
  tests.bm_user('bm-c2@t.local'), tests.bm_user('bm-c3@t.local'), tests.bm_user('bm-c4@t.local'),
  tests.bm_user('bm-c5@t.local'), tests.bm_user('bm-c7@t.local'), tests.bm_user('bm-c8@t.local')),
  'PT429', 'client_limit', 'more ids than the limit raises client_limit');
select throws_ok(format($$select public.choose_active_clients(%L, array[%L]::uuid[])$$, :'ws', tests.bm_user('bm-o2@t.local')),
  '22023', null, 'an id that is not a client of the workspace raises 22023');
select throws_ok(format($$select public.choose_active_clients(%L, array[%L]::uuid[])$$, :'ws', :'coach'),
  '22023', null, 'the coach is not a client: 22023');
select throws_ok(format($$select public.choose_active_clients(%L, null)$$, :'ws'),
  '22023', null, 'a null list raises 22023');

-- First choice is free: keep c2, c3, c4, c5 and c8 active (exactly the limit: step 4 asks for every free seat).
select throws_ok(format($$select public.choose_active_clients(%L, array[%L,%L,%L]::uuid[])$$, :'ws',
  tests.bm_user('bm-c2@t.local'), tests.bm_user('bm-c3@t.local'), tests.bm_user('bm-c8@t.local')),
  '22023', 'active_choice_count', 'fewer than the free seats raises active_choice_count (a rebalance would undo it)');
select lives_ok(format($$select public.choose_active_clients(%L, array[%L,%L,%L,%L,%L,%L]::uuid[])$$, :'ws',
  tests.bm_user('bm-c2@t.local'), tests.bm_user('bm-c3@t.local'), tests.bm_user('bm-c8@t.local'), tests.bm_user('bm-c8@t.local'),
  tests.bm_user('bm-c4@t.local'), tests.bm_user('bm-c5@t.local')),
  'the first choice succeeds (duplicates ignored)');
reset role;
select is((select array_agg(user_id order by user_id) from public.paused_clients where workspace_id = :'ws'),
  (select array_agg(id order by id) from auth.users where email in ('bm-c7@t.local')),
  'everyone not chosen is paused, the chosen are active');
select is((select active_choice_at from public.workspace_billing where workspace_id = :'ws'), now(), 'active_choice_at is set');

select tests.act_as(:'coach');
select throws_ok(format($$select public.choose_active_clients(%L, array[%L]::uuid[])$$, :'ws', tests.bm_user('bm-c4@t.local')),
  'PT429', 'active_choice_wait', 'a second change within 30 days raises active_choice_wait');
reset role;

-- After 30 days the coach may choose again.
update public.workspace_billing set active_choice_at = now() - interval '31 days' where workspace_id = :'ws';
select tests.act_as(:'coach');
select lives_ok(format($$select public.choose_active_clients(%L, array[%L,%L,%L,%L,%L]::uuid[])$$, :'ws',
  tests.bm_user('bm-c4@t.local'), tests.bm_user('bm-c5@t.local'), tests.bm_user('bm-c7@t.local'),
  tests.bm_user('bm-c2@t.local'), tests.bm_user('bm-c3@t.local')), 'a change after 30 days succeeds');
reset role;
select ok(not private.is_paused(:'ws', tests.bm_user('bm-c7@t.local')) and private.is_paused(:'ws', tests.bm_user('bm-c8@t.local')),
  'the new choice is applied');

-- Going over again (a client joins paused after the last choice) makes the next choice free.
update public.workspace_billing set active_choice_at = now() - interval '1 day' where workspace_id = :'ws';
update public.paused_clients set paused_at = now() - interval '2 days' where workspace_id = :'ws';
select tests.act_as(:'coach');
select throws_ok(format($$select public.choose_active_clients(%L, array[%L]::uuid[])$$, :'ws', tests.bm_user('bm-c2@t.local')),
  'PT429', 'active_choice_wait', 'still within 30 days with no new pause: wait');
reset role;
-- Five active (the limit): three more join, all paused (joining is never refused).
select tests.bm_clients(:'ws', 'bm-fill', 3);
select is(tests.bm_paused(:'ws'), 4, 'three more join paused (c8 was already)');
select tests.add_client(:'ws', tests.create_user('bm-over@t.local', 'BM Over'));
select ok(private.is_paused(:'ws', tests.bm_user('bm-over@t.local')), 'the next one joins paused');
select tests.act_as(:'coach');
select lives_ok(format($$select public.choose_active_clients(%L, array[%L,%L,%L,%L,%L]::uuid[])$$, :'ws', tests.bm_user('bm-over@t.local'),
  tests.bm_user('bm-c2@t.local'), tests.bm_user('bm-c3@t.local'), tests.bm_user('bm-c4@t.local'), tests.bm_user('bm-c5@t.local')),
  'the first choice after going over again is free');
reset role;

-- Who may call it.
select tests.act_as(:'coach2');
select throws_ok(format($$select public.choose_active_clients(%L, array[%L]::uuid[])$$, :'ws', tests.bm_user('bm-c2@t.local')),
  '42501', null, 'another workspace''s coach gets 42501');
reset role;
select tests.act_as(tests.bm_user('bm-c2@t.local'));
select throws_ok(format($$select public.choose_active_clients(%L, array[%L]::uuid[])$$, :'ws', tests.bm_user('bm-c2@t.local')),
  '42501', null, 'a client gets 42501');
reset role;

-- Privileges and the lock ------------------------------------------------------------------------------------------------
select ok(not has_function_privilege('authenticated', 'private.billing_rebalance(uuid, uuid)', 'execute')
  and not has_function_privilege('anon', 'private.billing_rebalance(uuid, uuid)', 'execute'),
  'billing_rebalance is not executable by anon or authenticated');
select ok(has_function_privilege('authenticated', 'public.choose_active_clients(uuid, uuid[])', 'execute')
  and not has_function_privilege('anon', 'public.choose_active_clients(uuid, uuid[])', 'execute'),
  'choose_active_clients: authenticated yes, anon no');
select ok(pg_get_functiondef('private.billing_rebalance(uuid, uuid)'::regprocedure) like '%pg_advisory_xact_lock(hashtextextended(''billing_ws:'' || p_ws::text, 0))%'
  and pg_get_functiondef('public.choose_active_clients(uuid, uuid[])'::regprocedure) like '%pg_advisory_xact_lock(hashtextextended(''billing_ws:'' || p_ws::text, 0))%',
  'both take the workspace billing advisory lock (same key as reserve_invite_seat)');

-- Seats held by open invites are not handed to paused clients (limit 5: 3 chosen active, 2 open invites).
select tests.create_user('bm-coachv@t.local', 'BM Coach V') as coachv \gset
select tests.create_workspace('BM Invite Seats', :'coachv') as wsv \gset
update public.workspace_billing set status = 'free' where workspace_id = :'wsv';
select tests.bm_clients(:'wsv', 'bm-v', 6);
-- Two invites already out (written directly, past the seat check). Members come first: the choice is still 5.
select tests.create_invite(:'wsv', 'bm-vinv1@t.local', 'BM VInv 1', :'coachv', 'bm-tok-vinv1');
select tests.create_invite(:'wsv', 'bm-vinv2@t.local', 'BM VInv 2', :'coachv', 'bm-tok-vinv2');
select tests.act_as(:'coachv');
select public.choose_active_clients(:'wsv', array[tests.bm_user('bm-v1@t.local'), tests.bm_user('bm-v2@t.local'), tests.bm_user('bm-v3@t.local'),
  tests.bm_user('bm-v5@t.local'), tests.bm_user('bm-v6@t.local')]);
reset role;
select is(private.seats_in_use(:'wsv'), 7, 'five active + two open invites = 7 seats (new invites need a free seat)');
-- An active member leaving: the paused member gets the seat, not the open invites (members first).
delete from public.workspace_members where workspace_id = :'wsv' and user_id = tests.bm_user('bm-v1@t.local');
select is(tests.bm_paused(:'wsv'), 0, 'a freed seat goes to the paused member before any open invite');
-- Invites accepted with no free seat: they join (never refused), paused; nothing is lost.
update public.client_invites set accepted_at = now() where workspace_id = :'wsv';
select tests.add_client(:'wsv', tests.create_user('bm-vinv1@t.local', 'BM VInv 1'));
select tests.add_client(:'wsv', tests.create_user('bm-vinv2@t.local', 'BM VInv 2'));
select ok(private.is_paused(:'wsv', tests.bm_user('bm-vinv1@t.local')) and private.is_paused(:'wsv', tests.bm_user('bm-vinv2@t.local')),
  'both invitees join paused (no free seat)');
select is(tests.bm_paused(:'wsv'), 2, 'two paused, five active');
-- An active client leaving frees exactly one seat.
delete from public.workspace_members where workspace_id = :'wsv' and user_id = tests.bm_user('bm-v2@t.local');
select is(tests.bm_paused(:'wsv'), 1, 'an active client leaving un-pauses one');

-- No billing row: choose_active_clients refuses instead of treating every choice as free.
delete from public.workspace_billing where workspace_id = :'wsv';
select tests.act_as(:'coachv');
select throws_ok(format($$select public.choose_active_clients(%L, array[%L]::uuid[])$$, :'wsv', tests.bm_user('bm-v3@t.local')),
  'P0002', 'workspace has no billing row', 'no workspace_billing row raises P0002');
reset role;

-- Deleting an over-limit workspace (members cascade) still works.
select lives_ok(format($$delete from public.workspaces where id = %L$$, :'ws'), 'an over-limit workspace can be deleted');

select * from finish();
rollback;
