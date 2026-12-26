-- Billing audit 21 Dec 2026, PR A (20261224230000_billing_audit_a.sql): H1 a refund or lost dispute lapses the plan only
-- for the current subscription's latest payment; H2 a cancel keeps the tier until the paid period ends and an hourly job
-- then drops it; H3 a charge the webhook refused (facts.mismatch) is still recorded and invoiced, the flag is readable.
begin;
select plan(42);

create or replace function tests.ba(p_ws uuid, p_intent text, p_facts jsonb, p_event text) returns jsonb
language plpgsql as $$
begin
  insert into public.billing_events (razorpay_event_id, event_type, payload)
  values (p_event, 'test.' || p_intent, '{}') on conflict (razorpay_event_id) do nothing;
  return public.billing_apply(p_ws, p_intent, p_facts, p_event);
end;
$$;
create or replace function tests.bc(p_sub text, p_plan text, p_period_end text, p_pay text, p_amount bigint default 149900,
  p_mismatch text default null) returns jsonb language sql as $$
  select jsonb_strip_nulls(jsonb_build_object('subscription_id', p_sub, 'plan_id', p_plan, 'period_end', p_period_end,
    'mismatch', p_mismatch, 'payment', jsonb_build_object('id', p_pay, 'amount_minor', p_amount, 'currency', 'INR',
      'status', 'captured', 'method', 'card', 'card_network', 'Visa', 'card_last4', '4242', 'card_issuer_country', 'IN',
      'paid_at', '2026-12-16T10:00:00Z', 'period_start',
      p_period_end::timestamptz - case when p_plan like '%\_year' then interval '1 year' else interval '1 month' end,
      'period_end', p_period_end)));
$$;
create or replace function tests.brow(p_ws uuid) returns public.workspace_billing language sql as $$
  select * from public.workspace_billing where workspace_id = p_ws;
$$;

update public.billing_tiers set razorpay_plan_id = 'plan_t_' || market || '_' || code || '_' || interval
where interval is not null;
update public.app_config set billing_enabled = true;

select tests.create_user('aa-c1@t.local', 'AA One') as c1 \gset
select tests.create_workspace('AA One', :'c1') as ws1 \gset
select tests.create_user('aa-c2@t.local', 'AA Two') as c2 \gset
select tests.create_workspace('AA Two', :'c2') as ws2 \gset
update public.workspace_billing set market = 'inr' where workspace_id in (:'ws1', :'ws2');
insert into public.billing_checkout_attempts (workspace_id, razorpay_subscription_id, tier_code, interval, market) values
  (:'ws1', 'sub_a', 'solo', 'month', 'inr'), (:'ws1', 'sub_dup', 'solo', 'month', 'inr'),
  (:'ws2', 'sub_b', 'solo', 'month', 'inr');

-- H1: a duplicate charge on a second subscription, refunded: the plan stays ----------------------------------------------
select is(tests.ba(:'ws1', 'charged', tests.bc('sub_a', 'plan_t_inr_solo_month', '2030-01-16T00:00:00Z', 'pay_a1'), 'a1') ->> 'status',
  'active', 'setup: active on sub_a');
select is(tests.ba(:'ws1', 'charged', tests.bc('sub_dup', 'plan_t_inr_solo_month', '2030-02-16T00:00:00Z', 'pay_dup'), 'a2') ->> 'reason',
  'second_subscription', 'setup: the duplicate subscription is refused but its charge recorded');
select is(tests.ba(:'ws1', 'refund_full', '{"payment":{"id":"pay_dup"}}', 'a3') ->> 'flag', 'refund_full_not_current_payment',
  'H1: refund of the duplicate: flagged, not a lapse');
select is((tests.brow(:'ws1')).status, 'active'::public.billing_status, 'H1: the plan stays active');
select is(private.client_limit(:'ws1'), 15, 'H1: the paid limit stays');
select is((select status from public.billing_payments where razorpay_payment_id = 'pay_dup'), 'refunded',
  'H1: the duplicate payment is marked refunded');
select is((select flag from public.billing_events where razorpay_event_id = 'a3'), 'refund_full_not_current_payment',
  'H1: the event carries the flag');

-- H1: an older payment of the current subscription: marked, plan stays; the latest one lapses it -----------------------------
select is(tests.ba(:'ws1', 'charged', tests.bc('sub_a', 'plan_t_inr_solo_month', '2030-03-16T00:00:00Z', 'pay_a2'), 'a4') ->> 'status',
  'active', 'setup: renewal pay_a2');
update public.billing_payments set paid_at = '2026-12-16T10:00:00Z' where razorpay_payment_id = 'pay_a1';
update public.billing_payments set paid_at = '2027-01-16T10:00:00Z' where razorpay_payment_id = 'pay_a2';
select is(tests.ba(:'ws1', 'dispute_lost', '{"payment":{"id":"pay_a1"}}', 'a5') ->> 'flag', 'dispute_lost_not_current_payment',
  'H1: a lost dispute on an older payment: flagged, not a lapse');
select is((tests.brow(:'ws1')).status, 'active'::public.billing_status, 'H1: still active after the older payment');
select is(tests.ba(:'ws1', 'refund_full', '{"payment":{"id":"pay_a2"},"period_payment_ids":["pay_a2"]}', 'a6') ->> 'flag', 'refund_full',
  'H1: refund of the latest payment of the current subscription: lapse');
select is((tests.brow(:'ws1')).status, 'lapsed'::public.billing_status, 'H1: lapsed');
select is(private.client_limit(:'ws1'), 5, 'H1: Free limit after the lapse');

-- H2: a cancel keeps the tier until the paid period ends; the hourly job then drops it -----------------------------------
select is(tests.ba(:'ws2', 'charged', tests.bc('sub_b', 'plan_t_inr_solo_month', '2030-01-16T00:00:00Z', 'pay_b1'), 'b1') ->> 'status',
  'active', 'setup: ws2 active');
select is(tests.ba(:'ws2', 'cancelled', '{"subscription_id":"sub_b"}', 'b2') ->> 'status', 'cancelled', 'H2: cancelled');
select is((tests.brow(:'ws2')).tier_code, 'solo'::public.billing_tier, 'H2: tier kept');
select is((tests.brow(:'ws2')).current_period_end, '2030-01-16T00:00:00Z'::timestamptz, 'H2: period end kept');
select is(private.client_limit(:'ws2'), 15, 'H2: paid limit kept until the period ends');
select is(private.billing_end_cancelled_plans(), 0, 'H2: the job leaves a plan with time left alone');
-- Seven clients and enforcement on, so a drop to Free would pause two of them.
do $$
declare ws uuid := (select id from public.workspaces where name = 'AA Two');
begin
  for i in 1..7 loop
    perform tests.add_client(ws, tests.create_user('aa-k' || i || '@t.local', 'AA K' || i));
  end loop;
end;
$$;
update public.app_config set billing_enforced = true;
-- The paid time runs out by itself: no edit, so the rebalance trigger must not fire for it here either.
alter table public.workspace_billing disable trigger workspace_billing_rebalance;
update public.workspace_billing set current_period_end = now() - interval '1 minute' where workspace_id = :'ws2';
alter table public.workspace_billing enable trigger workspace_billing_rebalance;
-- Billing off: the job does nothing.
update public.app_config set billing_enabled = false;
select to_jsonb(tests.brow(:'ws2')) as before_job \gset
select is(private.billing_end_cancelled_plans(), 0, 'H2: billing off: the job ends nothing');
select is(to_jsonb(tests.brow(:'ws2')), :'before_job'::jsonb, 'H2: billing off: the billing row is unchanged');
select is((select count(*)::int from public.paused_clients where workspace_id = :'ws2'), 0, 'H2: billing off: no client is paused');
select is((select count(*)::int from public.workspace_members where workspace_id = :'ws2' and role = 'client'), 7,
  'H2: billing off: all clients are still there');
update public.app_config set billing_enabled = true;
select is((select count(*)::int from public.paused_clients where workspace_id = :'ws2'), 0, 'setup: switching billing on pauses nobody by itself');
select is(private.billing_end_cancelled_plans(), 1, 'H2: the job ends a plan whose paid period is over');
select is((tests.brow(:'ws2')).tier_code, 'free'::public.billing_tier, 'H2: tier Free after the job');
select is((select count(*)::int from public.paused_clients where workspace_id = :'ws2'), 2, 'H2: the job pauses the two clients above Free');
select is((select count(*)::int from public.workspace_members where workspace_id = :'ws2' and role = 'client'), 7, 'H2: and removes none');
update public.app_config set billing_enforced = false;
select is(private.client_limit(:'ws2'), 5, 'H2: Free limit after the job');
select ok(exists (select 1 from cron.job where jobname = 'billing-end-cancelled' and schedule = '19 * * * *'),
  'H2: the hourly job is scheduled');

-- H3: a refused charge is still recorded and invoiced; the flag is visible to the admin -----------------------------------
update public.workspace_billing set status = 'active', tier_code = 'solo', interval = 'month',
  current_period_end = '2030-01-16T00:00:00Z', razorpay_subscription_id = 'sub_b' where workspace_id = :'ws2';
select is(tests.ba(:'ws2', 'charged', tests.bc('sub_b', 'plan_t_inr_solo_month', '2030-02-16T00:00:00Z', 'pay_b2', 100, 'amount_mismatch'),
  'b3') ->> 'reason', 'amount_mismatch', 'H3: refused with the reason');
select is((tests.brow(:'ws2')).current_period_end, '2030-01-16T00:00:00Z'::timestamptz, 'H3: the period did not move');
select is((select count(*)::int from public.billing_payments where razorpay_payment_id = 'pay_b2' and workspace_id = :'ws2'), 1,
  'H3: the payment is recorded');
select is((select count(*)::int from public.billing_invoices i join public.billing_payments p on p.id = i.billing_payment_id
  where p.razorpay_payment_id = 'pay_b2'), 1, 'H3: the payment is invoiced');
select is((select flag from public.billing_events where razorpay_event_id = 'b3'), 'amount_mismatch', 'H3: the event carries the flag');
select ok((select bool_and(flag is not null) and count(*) > 0 from private.admin_billing_event_rows(null, null, 100, true, true)),
  'H3: the admin log can show flagged events only');

-- H1/H2 edges (Opus review of #741): a refund of the latest payment ends a cancelled plan that still has paid time left;
-- a cancel that arrives after the period end drops to Free at once. --------------------------------------------------------
select tests.create_user('aa-c3@t.local', 'AA Three') as c3 \gset
select tests.create_workspace('AA Three', :'c3') as ws3 \gset
select tests.create_user('aa-c4@t.local', 'AA Four') as c4 \gset
select tests.create_workspace('AA Four', :'c4') as ws4 \gset
update public.workspace_billing set market = 'inr' where workspace_id in (:'ws3', :'ws4');
insert into public.billing_checkout_attempts (workspace_id, razorpay_subscription_id, tier_code, interval, market) values
  (:'ws3', 'sub_c', 'solo', 'month', 'inr'), (:'ws4', 'sub_d', 'solo', 'month', 'inr');
select tests.ba(:'ws3', 'charged', tests.bc('sub_c', 'plan_t_inr_solo_month', '2030-01-16T00:00:00Z', 'pay_c1'), 'c1');
select tests.ba(:'ws3', 'cancelled', '{"subscription_id":"sub_c"}', 'c2');
select is((tests.brow(:'ws3')).status, 'cancelled'::public.billing_status, 'edge: cancelled with paid time left');
select is(private.client_limit(:'ws3'), 15, 'edge: the paid limit holds while time is left');
select is(tests.ba(:'ws3', 'refund_full', '{"payment":{"id":"pay_c1"},"period_payment_ids":["pay_c1"]}', 'c3') ->> 'flag', 'refund_full', 'edge: refund of the latest payment: lapse');
select is((tests.brow(:'ws3')).status, 'lapsed'::public.billing_status, 'edge: a cancelled plan with time left lapses on the refund');
select is(private.client_limit(:'ws3'), 5, 'edge: Free limit after that refund');
select tests.ba(:'ws4', 'charged', tests.bc('sub_d', 'plan_t_inr_solo_month', '2030-01-16T00:00:00Z', 'pay_d1'), 'd1');
update public.workspace_billing set current_period_end = now() - interval '1 hour' where workspace_id = :'ws4';
select tests.ba(:'ws4', 'cancelled', '{"subscription_id":"sub_d"}', 'd2');
select is((tests.brow(:'ws4')).tier_code, 'free'::public.billing_tier, 'edge: a cancel after the period end drops to Free at once');

select * from finish();
rollback;
