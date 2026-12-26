-- Billing Step 3, PR 2 (20261217100000_billing_apply.sql): the new switches start off; while billing_enabled is off
-- every new function refuses; USD checkout is refused while billing_usd_checkout is off; the checkout guards take the
-- plan only from the workspace's market and refuse staff, comped and already-paying workspaces.
begin;
select plan(30);

select is((select billing_usd_checkout from public.app_config), false, 'billing_usd_checkout starts off');
select is((select billing_invoices_live from public.app_config), false, 'billing_invoices_live starts off');

select tests.create_user('sw-o@t.local', 'SW Owner') as owner_in \gset
select tests.create_workspace('SW INR', :'owner_in') as ws_in \gset
select tests.create_user('sw-s@t.local', 'SW Staff') as staff \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws_in', :'staff', 'staff');
select tests.create_user('sw-u@t.local', 'SW USD') as owner_us \gset
select tests.create_workspace('SW USD', :'owner_us') as ws_us \gset
update public.workspace_billing set market = 'inr' where workspace_id = :'ws_in';
-- Checkout also needs approved words, and dollars a known country (20261224235000).
insert into public.billing_consent_versions (id, sentence) values ('test-1', 'Test words only.');
update public.workspace_billing set signup_ip_country = 'US' where workspace_id = :'ws_us';
insert into public.billing_events (razorpay_event_id, event_type, payload) values ('sw_e', 'x', '{}');

-- Everything refused while billing is off -----------------------------------------------------------------------------
select is((select billing_enabled from public.app_config), false, 'billing_enabled is off');
select throws_ok(format($$select public.billing_apply(%L, 'ignore', '{}', 'sw_e')$$, :'ws_in'), '55000', null,
  'off: billing_apply refused');
select throws_ok(format($$select public.billing_checkout_prepare(%L, %L, 'solo', 'month')$$, :'ws_in', :'owner_in'),
  '55000', 'billing_disabled', 'off: checkout refused');
select throws_ok(format($$select public.billing_checkout_record(%L, %L, 'sub_x', 'solo', 'month', 'test-1', 149900, 'INR', null)$$, :'ws_in', :'owner_in'),
  '55000', 'billing_disabled', 'off: recording a checkout refused');
select tests.act_as(:'owner_in');
select throws_ok(format($$select * from public.my_billing_payments(%L)$$, :'ws_in'), '55000', null, 'off: payments refused');
select throws_ok(format($$select * from public.my_billing_invoices(%L)$$, :'ws_in'), '55000', null, 'off: invoices refused');
reset role;
select is((select count(*)::int from public.billing_checkout_attempts where workspace_id = :'ws_in'), 0,
  'off: no checkout recorded');

-- On ------------------------------------------------------------------------------------------------------------------
update public.app_config set billing_enabled = true, billing_cancel_enabled = true, billing_checkout_enabled = true;
select throws_ok(format($$select public.billing_checkout_prepare(%L, %L, 'solo', 'month')$$, :'ws_in', :'owner_in'),
  '55000', 'plan_not_configured', 'a tier without a Razorpay plan id: refused');
update public.billing_tiers set razorpay_plan_id = 'plan_s_' || market || '_' || code || '_' || interval
where interval is not null;

select throws_ok(format($$select public.billing_checkout_prepare(%L, %L, 'solo', 'month')$$, :'ws_us', :'owner_us'),
  '55000', 'usd_checkout_off', 'USD checkout refused while billing_usd_checkout is off');
update public.app_config set billing_usd_checkout = true;
select is(public.billing_checkout_prepare(:'ws_us', :'owner_us', 'solo', 'month') ->> 'plan_id', 'plan_s_usd_solo_month',
  'USD checkout allowed once the switch is on, with the USD plan');
update public.app_config set billing_usd_checkout = false;

select results_eq(format($$select x ->> 'plan_id', (x ->> 'amount_minor')::bigint, x ->> 'currency'
  from public.billing_checkout_prepare(%L, %L, 'pro', 'year') x$$, :'ws_in', :'owner_in'),
  $$values ('plan_s_inr_pro_year', 1999000::bigint, 'INR')$$, 'INR workspace: the INR plan and price, from the catalog');
select throws_ok(format($$select public.billing_checkout_prepare(%L, %L, 'solo', 'month')$$, :'ws_in', :'staff'),
  '42501', null, 'staff of the workspace: refused');
select throws_ok(format($$select public.billing_checkout_prepare(%L, %L, 'solo', 'month')$$, :'ws_in', :'owner_us'),
  '42501', null, 'owner of another workspace: refused');
select throws_ok(format($$select public.billing_checkout_prepare(%L, %L, 'free', null)$$, :'ws_in', :'owner_in'),
  '22023', null, 'Free is not a checkout');

-- Solo during a trial with time left starts at the trial end; Pro charges now.
update public.workspace_billing set trial_ends_at = now() + interval '20 days' where workspace_id = :'ws_in';
select is((public.billing_checkout_prepare(:'ws_in', :'owner_in', 'solo', 'month') ->> 'start_at')::timestamptz,
  now() + interval '20 days', 'Solo during the trial: first charge at the trial end');
select is(public.billing_checkout_prepare(:'ws_in', :'owner_in', 'pro', 'month') ->> 'start_at', null,
  'Pro during the trial: charged now');

-- Recording and reusing an unpaid subscription.
select lives_ok(format($$select public.billing_checkout_record(%L, %L, 'sub_a', 'solo', 'month', 'test-1', 149900, 'INR', private.billing_checkout_start(%1$L, 'solo'))$$, :'ws_in', :'owner_in'),
  'the owner''s new subscription is recorded');
select is(public.billing_checkout_prepare(:'ws_in', :'owner_in', 'solo', 'month') ->> 'reuse_subscription_id', 'sub_a',
  'a second click reuses the unpaid subscription');
select throws_ok(format($$select public.billing_checkout_record(%L, %L, 'sub_b', 'pro', 'month', 'test-1', 199900, 'INR', null)$$, :'ws_in', :'owner_in'),
  '55000', 'old_checkout_not_ended', 'another one while the first may still be paid: refused');
insert into public.billing_cancel_requests (workspace_id, razorpay_subscription_id, source, status, closed_at)
values (:'ws_in', 'sub_a', 'razorpay', 'confirmed', now());
select public.billing_checkout_record(:'ws_in', :'owner_in', 'sub_b', 'pro', 'month', 'test-1', 199900, 'INR', null);
select is((select status from public.billing_checkout_attempts where razorpay_subscription_id = 'sub_a'), 'superseded',
  'a newer checkout supersedes the unpaid one');

-- No second live subscription: one already linked blocks a new checkout until its attempt is superseded / abandoned
-- or it has ended.
update public.workspace_billing set razorpay_subscription_id = 'sub_b' where workspace_id = :'ws_in';
update public.billing_checkout_attempts set status = 'authenticated' where razorpay_subscription_id = 'sub_b';
select throws_ok(format($$select public.billing_checkout_prepare(%L, %L, 'pro', 'month')$$, :'ws_in', :'owner_in'),
  '55000', 'subscription_pending', 'a linked live subscription (authenticated): a new checkout is refused');
update public.billing_checkout_attempts set status = 'abandoned' where razorpay_subscription_id = 'sub_b';
select throws_ok(format($$select public.billing_checkout_prepare(%L, %L, 'pro', 'month')$$, :'ws_in', :'owner_in'),
  '55000', 'old_plan_not_ended', 'its attempt abandoned here: no proof, still refused');
update public.billing_checkout_attempts set status = 'charged' where razorpay_subscription_id = 'sub_b';
update public.workspace_billing set status = 'lapsed' where workspace_id = :'ws_in';
select throws_ok(format($$select public.billing_checkout_prepare(%L, %L, 'pro', 'month')$$, :'ws_in', :'owner_in'),
  '55000', 'old_plan_not_ended', 'the plan is over (lapsed): no proof either, still refused');
insert into public.billing_cancel_requests (workspace_id, razorpay_subscription_id, source, status, closed_at)
values (:'ws_in', 'sub_b', 'razorpay', 'confirmed', now());
select lives_ok(format($$select public.billing_checkout_prepare(%L, %L, 'pro', 'month')$$, :'ws_in', :'owner_in'),
  'proven ended at Razorpay: checkout allowed again');
select is(public.billing_checkout_prepare(:'ws_in', :'owner_in', 'solo', 'month') ->> 'reuse_subscription_id', null, 'and the ended one is not reused');

-- Comped and already paying.
update public.workspace_billing set status = 'active', tier_code = 'solo', interval = 'month' where workspace_id = :'ws_in';
select throws_ok(format($$select public.billing_checkout_prepare(%L, %L, 'pro', 'month')$$, :'ws_in', :'owner_in'),
  '55000', 'already_subscribed', 'a live subscription: refused (upgrades come with billing-manage)');
update public.workspace_billing set status = 'comped' where workspace_id = :'ws_in';
select throws_ok(format($$select public.billing_checkout_prepare(%L, %L, 'pro', 'month')$$, :'ws_in', :'owner_in'),
  '55000', 'comped', 'comped: refused');

-- Switching billing off again (rollback) limits nobody: the limit comes from the stored state only.
update public.app_config set billing_enabled = false;
select is(private.client_limit(:'ws_in'), null, 'switch off: a comped workspace stays unlimited');

select * from finish();
rollback;
