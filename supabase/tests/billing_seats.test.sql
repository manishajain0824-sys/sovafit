begin;
select plan(50);

select tests.create_user('bs-coach@t.local', 'BS Coach') as coach \gset
select tests.create_workspace('BS Limits', :'coach') as ws \gset

create or replace function tests.bs_set(p_ws uuid, p_status text, p_tier text default 'free',
  p_interval text default null, p_override int default null, p_trial_end timestamptz default null,
  p_period_end timestamptz default null) returns void language sql as $$
  update public.workspace_billing set status = p_status::public.billing_status, tier_code = p_tier::public.billing_tier,
    interval = p_interval::public.billing_interval, client_limit_override = p_override, trial_ends_at = p_trial_end,
    current_period_end = p_period_end
  where workspace_id = p_ws;
$$;

-- client_limit --------------------------------------------------------------------------------------------------------
select tests.bs_set(:'ws', 'trialing');
select is(private.client_limit(:'ws'), 15, 'trialing, trial not started (trial_ends_at null) -> 15');
select tests.bs_set(:'ws', 'trialing', p_trial_end => now() + interval '3 days');
select is(private.client_limit(:'ws'), 15, 'trialing before trial end -> 15');
select tests.bs_set(:'ws', 'trialing', p_trial_end => now() - interval '1 day');
select is(private.client_limit(:'ws'), 5, 'trialing after trial end -> 5');
select tests.bs_set(:'ws', 'active', 'solo', 'month');
select is(private.client_limit(:'ws'), 15, 'active solo monthly -> 15');
select tests.bs_set(:'ws', 'active', 'pro', 'year');
select is(private.client_limit(:'ws'), 30, 'active pro yearly -> 30');
select tests.bs_set(:'ws', 'active', 'studio', 'month');
select is(private.client_limit(:'ws'), 50, 'active studio -> 50');
update public.workspace_billing set market = 'inr' where workspace_id = :'ws';
select is(private.client_limit(:'ws'), 50, 'active studio (inr) -> 50');
update public.workspace_billing set market = 'usd' where workspace_id = :'ws';
select tests.bs_set(:'ws', 'past_due', 'pro', 'month');
select is(private.client_limit(:'ws'), 30, 'past_due pro -> 30');
select tests.bs_set(:'ws', 'cancelled', 'pro', 'month', p_period_end => now() + interval '10 days');
select is(private.client_limit(:'ws'), 30, 'cancelled before period end -> tier limit');
select tests.bs_set(:'ws', 'cancelled', 'pro', 'month', p_period_end => now() - interval '1 day');
select is(private.client_limit(:'ws'), 5, 'cancelled after period end -> 5');
select tests.bs_set(:'ws', 'cancelled', 'pro', 'month');
select is(private.client_limit(:'ws'), 5, 'cancelled with no period end -> 5');
select tests.bs_set(:'ws', 'free');
select is(private.client_limit(:'ws'), 5, 'free -> 5');
select tests.bs_set(:'ws', 'lapsed', 'pro', 'month');
select is(private.client_limit(:'ws'), 5, 'lapsed -> 5');
select tests.bs_set(:'ws', 'active', 'pro', 'month', 8);
select is(private.client_limit(:'ws'), 8, 'override wins over the tier limit');
select tests.bs_set(:'ws', 'free', p_override => 0);
select is(private.client_limit(:'ws'), 0, 'override of 0 is honoured');
select tests.bs_set(:'ws', 'comped');
select is(private.client_limit(:'ws'), null, 'comped -> unlimited (null)');
select tests.bs_set(:'ws', 'comped', p_override => 3);
select is(private.client_limit(:'ws'), null, 'comped stays unlimited even with an override');

-- seats_in_use and is_paused -------------------------------------------------------------------------------------------
select tests.create_user('bs-c1@t.local', 'C One') as c1 \gset
select tests.create_user('bs-c2@t.local', 'C Two') as c2 \gset
select tests.create_user('bs-c3@t.local', 'C Three') as c3 \gset
select tests.add_client(:'ws', :'c1');
select tests.add_client(:'ws', :'c2');
select tests.add_client(:'ws', :'c3');
insert into public.paused_clients (workspace_id, user_id) values (:'ws', :'c3');
select tests.create_invite(:'ws', 'open1@t.local', 'Open One', :'coach', 'bs-tok-open1');
select tests.create_invite(:'ws', 'expired1@t.local', 'Exp One', :'coach', 'bs-tok-exp1', now() - interval '1 day');
select tests.create_invite(:'ws', 'accepted1@t.local', 'Acc One', :'coach', 'bs-tok-acc1') as acc \gset
update public.client_invites set accepted_at = now() where id = :'acc';
-- another workspace's members and invites never count
select tests.create_user('bs-coach2@t.local', 'BS Coach 2') as coach2 \gset
select tests.create_workspace('BS Other', :'coach2') as ws_other \gset
select tests.create_user('bs-o1@t.local', 'O One') as o1 \gset
select tests.add_client(:'ws_other', :'o1');
select tests.create_invite(:'ws_other', 'other1@t.local', 'Other One', :'coach2', 'bs-tok-other1');

select is(private.seats_in_use(:'ws'), 3, 'seats = 2 unpaused clients + 1 open invite (paused, expired, accepted, owner ignored)');
select is(private.seats_in_use(:'ws_other'), 2, 'other workspace counted on its own');
select is(private.is_paused(:'ws', :'c3'), true, 'paused client is paused');
select is(private.is_paused(:'ws', :'c1'), false, 'active client is not paused');
select is(private.is_paused(:'ws_other', :'c3'), false, 'pause is per workspace');

-- billing_enforced ---------------------------------------------------------------------------------------------------
select is(private.billing_enforced(), false, 'billing_enforced is off by default');

-- reserve_invite_seat with billing off: never raises -------------------------------------------------------------------
-- ws_other is free with 1 client + 1 open invite; push it to 5 seats.
select tests.bs_set(:'ws_other', 'free');
select tests.create_invite(:'ws_other', 'other2@t.local', 'Other Two', :'coach2', 'bs-tok-other2');
select tests.create_invite(:'ws_other', 'other3@t.local', 'Other Three', :'coach2', 'bs-tok-other3');
select tests.create_invite(:'ws_other', 'other4@t.local', 'Other Four', :'coach2', 'bs-tok-other4');
select is(private.seats_in_use(:'ws_other'), 5, 'ws_other is full (5 of 5)');
select isnt(public.reserve_invite_seat(:'ws_other', 'other6@t.local', 'bs-hash-off', now() + interval '14 days'), null,
  'billing off: a sixth invite on a full free workspace is reserved');
select is(private.seats_in_use(:'ws_other'), 6, 'billing off: the sixth seat is used');

-- reserve_invite_seat with billing on ---------------------------------------------------------------------------------
update public.app_config set billing_enforced = true;
select is(private.billing_enforced(), true, 'billing_enforced reads app_config');

-- Free workspace with 4 clients + 1 open invite (5 of 5).
select tests.create_user('bs-coach3@t.local', 'BS Coach 3') as coach3 \gset
select tests.create_workspace('BS Full', :'coach3') as wsf \gset
select tests.bs_set(:'wsf', 'free');
select tests.create_user('bs-f1@t.local', 'F One') as f1 \gset
select tests.create_user('bs-f2@t.local', 'F Two') as f2 \gset
select tests.create_user('bs-f3@t.local', 'F Three') as f3 \gset
select tests.create_user('bs-f4@t.local', 'F Four') as f4 \gset
select tests.add_client(:'wsf', :'f1');
select tests.add_client(:'wsf', :'f2');
select tests.add_client(:'wsf', :'f3');
select tests.add_client(:'wsf', :'f4');
select tests.create_invite(:'wsf', 'fopen@t.local', 'F Open', :'coach3', 'bs-tok-fopen') as fopen \gset
select tests.create_invite(:'wsf', 'fexp@t.local', 'F Exp', :'coach3', 'bs-tok-fexp', now() - interval '2 days') as fexp \gset
select is(private.seats_in_use(:'wsf'), 5, 'full workspace: 4 clients + 1 open invite');

select throws_ok(format($$select public.reserve_invite_seat(%L, 'fnew@t.local', 'bs-hash-new', now() + interval '14 days')$$, :'wsf'),
  'PT429', 'client_limit', 'new email on a full workspace raises client_limit');
select is((select count(*)::int from public.client_invites where workspace_id = :'wsf' and email = 'fnew@t.local'), 0,
  'refused invite is not written');

select is(public.reserve_invite_seat(:'wsf', 'FOpen@t.local', 'bs-hash-rot', now() + interval '14 days'), :'fopen'::uuid,
  'resending the open invite (any case) returns the same invite');
select is((select token_hash from public.client_invites where id = :'fopen'), 'bs-hash-rot', 'open invite token rotated');
select is(private.seats_in_use(:'wsf'), 5, 'rotation does not take a new seat');

select throws_ok(format($$select public.reserve_invite_seat(%L, 'fexp@t.local', 'bs-hash-exp', now() + interval '14 days')$$, :'wsf'),
  'PT429', 'client_limit', 're-activating an expired invite on a full workspace raises client_limit');
select is((select expires_at < now() from public.client_invites where id = :'fexp'), true, 'refused expired invite stays expired');

insert into public.paused_clients (workspace_id, user_id) values (:'wsf', :'f4');
select is(public.reserve_invite_seat(:'wsf', 'fexp@t.local', 'bs-hash-exp', now() + interval '14 days'), :'fexp'::uuid,
  'with a free seat the expired invite is re-activated');
select results_eq(format($$select token_hash, expires_at > now() from public.client_invites where id = %L$$, :'fexp'),
  $$values ('bs-hash-exp', true)$$, 're-activated invite has the new token and a future expiry');
select is(private.seats_in_use(:'wsf'), 5, 're-activation took the free seat');

-- Last seat, sequentially: one new invite fits, the next does not.
delete from public.paused_clients where workspace_id = :'wsf';
insert into public.paused_clients (workspace_id, user_id) values (:'wsf', :'f3'), (:'wsf', :'f4');
select isnt(public.reserve_invite_seat(:'wsf', 'flast@t.local', 'bs-hash-last', now() + interval '14 days'), null,
  'the last seat can be reserved');
select results_eq(format($$select first_name, last_name, created_by from public.client_invites where workspace_id = %L and email = 'flast@t.local'$$, :'wsf'),
  format($$values ('', '', %L::uuid)$$, :'coach3'), 'new invite defaults: empty names, created by the workspace owner');
select throws_ok(format($$select public.reserve_invite_seat(%L, 'fover@t.local', 'bs-hash-over', now() + interval '14 days')$$, :'wsf'),
  'PT429', 'client_limit', 'the seat after the last raises client_limit');

-- Names and sender are used when given
select tests.bs_set(:'wsf', 'comped');
select lives_ok(format($$select public.reserve_invite_seat(%L, 'fcomp@t.local', 'bs-hash-comp', now() + interval '14 days', 'Ana', 'Ruiz', %L)$$, :'wsf', :'coach3'),
  'comped workspace is unlimited');
select results_eq(format($$select first_name, last_name, full_name from public.client_invites where workspace_id = %L and email = 'fcomp@t.local'$$, :'wsf'),
  $$values ('Ana', 'Ruiz', 'Ana Ruiz')$$, 'names are stored when given');

-- The lock is on the workspace key (concurrency can't run in pgTAP; pin the lock instead)
select ok(pg_get_functiondef('public.reserve_invite_seat(uuid, text, text, timestamptz, text, text, uuid, boolean, timestamptz)'::regprocedure)
  ~ 'pg_advisory_xact_lock\(hashtextextended\(''billing_ws:''', 'reserve_invite_seat takes the workspace advisory lock');
-- Lock order: the invite row (FOR UPDATE) is locked before the workspace advisory lock, the same order as invite
-- acceptance (invite row -> user -> workspace), so the two can't deadlock.
select ok(strpos(lower(pg_get_functiondef('public.reserve_invite_seat(uuid, text, text, timestamptz, text, text, uuid, boolean, timestamptz)'::regprocedure)), 'for update')
  between 1 and strpos(lower(pg_get_functiondef('public.reserve_invite_seat(uuid, text, text, timestamptz, text, text, uuid, boolean, timestamptz)'::regprocedure)), 'pg_advisory_xact_lock') - 1,
  'reserve_invite_seat locks the invite row (FOR UPDATE) before the workspace advisory lock');
-- Every path, including refreshing an open invite, takes the workspace lock before deciding open vs expired, and
-- there is one refresh path (no unlocked early return).
select ok(strpos(lower(pg_get_functiondef('public.reserve_invite_seat(uuid, text, text, timestamptz, text, text, uuid, boolean, timestamptz)'::regprocedure)), 'pg_advisory_xact_lock')
  between 1 and strpos(lower(pg_get_functiondef('public.reserve_invite_seat(uuid, text, text, timestamptz, text, text, uuid, boolean, timestamptz)'::regprocedure)), 'expires_at <= now()') - 1
  and (select count(*) from regexp_matches(pg_get_functiondef('public.reserve_invite_seat(uuid, text, text, timestamptz, text, text, uuid, boolean, timestamptz)'::regprocedure),
       'update public\.client_invites', 'g')) = 1,
  'reserve_invite_seat decides open/expired under the workspace lock, with a single refresh path');

-- Privileges -------------------------------------------------------------------------------------------------------------
select ok(has_function_privilege('service_role', 'public.reserve_invite_seat(uuid, text, text, timestamptz, text, text, uuid, boolean, timestamptz)', 'execute'),
  'service_role may reserve seats');
select ok(not has_function_privilege('anon', 'public.reserve_invite_seat(uuid, text, text, timestamptz, text, text, uuid, boolean, timestamptz)', 'execute'),
  'anon may not reserve seats');

select tests.act_as(:'coach3');
select throws_ok(format($$select public.reserve_invite_seat(%L, 'x@t.local', 'bs-hash-x', now() + interval '14 days')$$, :'wsf'),
  '42501', null, 'authenticated cannot reserve seats');
select throws_ok(format($$select private.client_limit(%L)$$, :'wsf'), '42501', null, 'authenticated cannot call private.client_limit');
reset role;

select finish();
rollback;
