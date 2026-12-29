-- Billing Step 3, PR 2 (20261217100000_billing_apply.sql): billing_apply is the only writer of subscription state and
-- mirrors packages/shared/src/billing/transitions.ts. Every row of the plan's §1.4 table; out-of-order and repeated
-- events change nothing; a plan of the wrong market, a subscription or payment of another workspace and a currency
-- mismatch are refused; comped is never downgraded; a lapse rebalances.
begin;
select plan(93);

create or replace function tests.ba(p_ws uuid, p_intent text, p_facts jsonb, p_event text) returns jsonb
language plpgsql as $$
begin
  insert into public.billing_events (razorpay_event_id, event_type, payload)
  values (p_event, 'test.' || p_intent, '{}') on conflict (razorpay_event_id) do nothing;
  return public.billing_apply(p_ws, p_intent, p_facts, p_event);
end;
$$;
-- A charge as billing-webhook would pass it after re-fetching the subscription and payment from Razorpay.
create or replace function tests.ba_charge(p_sub text, p_plan text, p_period_end text, p_pay text,
  p_amount bigint default 149900, p_currency text default 'INR', p_event_at text default null,
  p_country text default 'IN') returns jsonb language sql as $$
  select jsonb_strip_nulls(jsonb_build_object('subscription_id', p_sub, 'plan_id', p_plan, 'period_end', p_period_end,
    'event_at', p_event_at, 'payment', jsonb_build_object('id', p_pay, 'amount_minor', p_amount, 'currency', p_currency,
      'status', 'captured', 'method', 'card', 'card_network', 'Visa', 'card_last4', '4242',
      'card_issuer_country', p_country, 'paid_at', '2026-12-16T10:00:00Z', 'period_start',
      p_period_end::timestamptz - case when p_plan like '%\_year' then interval '1 year' else interval '1 month' end,
      'period_end', p_period_end)));
$$;
create or replace function tests.ba_row(p_ws uuid) returns public.workspace_billing language sql as $$
  select * from public.workspace_billing where workspace_id = p_ws;
$$;

-- Catalog: test plan ids (staging gets real test-mode ids by an owner-run statement).
update public.billing_tiers set razorpay_plan_id = 'plan_t_' || market || '_' || code || '_' || interval
where interval is not null;

select tests.create_user('ba-c1@t.local', 'BA One') as c1 \gset
select tests.create_workspace('BA One', :'c1') as ws1 \gset
select tests.create_user('ba-c2@t.local', 'BA Two') as c2 \gset
select tests.create_workspace('BA Two', :'c2') as ws2 \gset
select tests.create_user('ba-c3@t.local', 'BA Three') as c3 \gset
select tests.create_workspace('BA Three', :'c3') as ws3 \gset
select tests.create_user('ba-c4@t.local', 'BA Comp') as c4 \gset
select tests.create_workspace('BA Comp', :'c4') as ws4 \gset
select tests.create_user('ba-c5@t.local', 'BA Five') as c5 \gset
select tests.create_workspace('BA Five', :'c5') as ws5 \gset
update public.workspace_billing set market = 'inr' where workspace_id in (:'ws1', :'ws2', :'ws3', :'ws4', :'ws5');
update public.workspace_billing set status = 'free' where workspace_id = :'ws2';
update public.workspace_billing set status = 'comped', razorpay_subscription_id = 'sub_4' where workspace_id = :'ws4';
insert into public.billing_checkout_attempts (workspace_id, razorpay_subscription_id, tier_code, interval, market) values
  (:'ws1', 'sub_1', 'solo', 'month', 'inr'), (:'ws2', 'sub_2', 'pro', 'month', 'inr'),
  (:'ws3', 'sub_3', 'solo', 'year', 'inr'), (:'ws3', 'sub_3b', 'pro', 'month', 'inr'),
  (:'ws5', 'sub_5', 'solo', 'month', 'inr');

-- Off ------------------------------------------------------------------------------------------------------------------
insert into public.billing_events (razorpay_event_id, event_type, payload) values ('e_off', 'x', '{}');
select throws_ok(format($$select public.billing_apply(%L, 'ignore', '{}', 'e_off')$$, :'ws1'), '55000', null,
  'billing off: billing_apply refuses');

update public.app_config set billing_enabled = true;

select throws_ok(format($$select public.billing_apply(%L, 'charged', '{}', 'e_never_stored')$$, :'ws1'), 'P0002', null,
  'an event that was not stored first is refused');
select throws_ok(format($$select public.billing_apply(%L, 'activate', '{}', 'e_off')$$, :'ws1'), '22023', null,
  'an unknown intent is refused');

-- trialing -> authenticated (start_at in the future): still trialing, waiting for Solo, subscription recorded --------
select is(tests.ba(:'ws1', 'authenticated', '{"subscription_id":"sub_1","plan_id":"plan_t_inr_solo_month"}', 'e1') ->> 'ok',
  'true', 'authenticated: applied');
select is((tests.ba_row(:'ws1')).status, 'trialing'::public.billing_status, 'authenticated: still trialing');
select is((tests.ba_row(:'ws1')).pending_tier_code, 'solo'::public.billing_tier, 'authenticated: Solo pending');
select is((tests.ba_row(:'ws1')).razorpay_subscription_id, 'sub_1', 'authenticated: subscription id stored');
select is(private.client_limit(:'ws1'), 15, 'authenticated: trial limit 15');
select is((select status from public.billing_checkout_attempts where razorpay_subscription_id = 'sub_1'), 'authenticated',
  'authenticated: checkout attempt marked');

-- trialing -> charged: active Solo ------------------------------------------------------------------------------------
select is(tests.ba(:'ws1', 'charged', tests.ba_charge('sub_1', 'plan_t_inr_solo_month', '2027-01-16T00:00:00Z', 'pay_1'),
  'e2') ->> 'status', 'active', 'charged: active');
select is((tests.ba_row(:'ws1')).tier_code, 'solo'::public.billing_tier, 'charged: tier Solo');
select is((tests.ba_row(:'ws1')).interval, 'month'::public.billing_interval, 'charged: monthly');
select is((tests.ba_row(:'ws1')).current_period_end, '2027-01-16T00:00:00Z'::timestamptz, 'charged: period end set');
select is((tests.ba_row(:'ws1')).pending_tier_code, null, 'charged: nothing pending');
select is((tests.ba_row(:'ws1')).payment_method_kind, 'card', 'charged: payment method kind');
select is(private.client_limit(:'ws1'), 15, 'charged: Solo limit 15');
select is((select status from public.billing_checkout_attempts where razorpay_subscription_id = 'sub_1'), 'charged',
  'charged: checkout attempt marked');
select results_eq($$select amount_minor, currency, status, card_last4, tax_minor from public.billing_payments
  where razorpay_payment_id = 'pay_1'$$, $$values (149900::bigint, 'INR', 'captured', '4242', 22866::bigint)$$,
  'charged: payment recorded with its GST');
select results_eq($$select number, taxable_minor, cgst_minor, sgst_minor, igst_minor, is_test, fy
  from public.billing_invoices i join public.billing_payments p on p.id = i.billing_payment_id
  where p.razorpay_payment_id = 'pay_1'$$,
  $$values ('TST/26-27/000001', 127034::bigint, 11433::bigint, 11433::bigint, 0::bigint, true, '2026-27')$$,
  'charged: one test invoice, GST split as gstSplit() in shared');
select isnt((select processed_at from public.billing_events where razorpay_event_id = 'e2'), null, 'event marked processed');
select is((select workspace_id from public.billing_events where razorpay_event_id = 'e2'), :'ws1'::uuid,
  'event linked to the workspace');

-- Idempotency ----------------------------------------------------------------------------------------------------------
select is(tests.ba(:'ws1', 'charged', tests.ba_charge('sub_1', 'plan_t_inr_solo_month', '2027-02-16T00:00:00Z', 'pay_x'),
  'e2') ->> 'duplicate', 'true', 'the same event id twice: reported as a duplicate');
select is((tests.ba_row(:'ws1')).current_period_end, '2027-01-16T00:00:00Z'::timestamptz,
  'the same event id twice: no second change');
select is((select count(*)::int from public.billing_payments where workspace_id = :'ws1'), 1,
  'the same event id twice: one payment');
select is(tests.ba(:'ws1', 'charged', tests.ba_charge('sub_1', 'plan_t_inr_solo_month', '2027-01-16T00:00:00Z', 'pay_1'),
  'e2b') ->> 'ok', 'true', 'the same charge under a new event id: a harmless duplicate');
select is((select count(*)::int from public.billing_invoices where workspace_id = :'ws1'), 1,
  'the same payment twice: one invoice');

-- active -> charged (renewal): period moves ---------------------------------------------------------------------------
select tests.ba(:'ws1', 'charged', tests.ba_charge('sub_1', 'plan_t_inr_solo_month', '2027-02-16T00:00:00Z', 'pay_2'), 'e3');
select is((tests.ba_row(:'ws1')).current_period_end, '2027-02-16T00:00:00Z'::timestamptz, 'renewal: period moved');
select is((select i.number from public.billing_invoices i join public.billing_payments p on p.id = i.billing_payment_id
  where p.razorpay_payment_id = 'pay_2'), 'TST/26-27/000002', 'renewal: next invoice number');

-- An older charge (out of order) never moves the period back.
select is(tests.ba(:'ws1', 'charged', tests.ba_charge('sub_1', 'plan_t_inr_solo_month', '2027-01-16T00:00:00Z', 'pay_2'),
  'e4') ->> 'reason', 'stale', 'older charge: refused as stale');
select is((tests.ba_row(:'ws1')).current_period_end, '2027-02-16T00:00:00Z'::timestamptz, 'older charge: period kept');
select is((select flag from public.billing_events where razorpay_event_id = 'e4'), 'stale', 'older charge: event flagged');

-- active -> pending: past_due, tier kept ------------------------------------------------------------------------------
select is(tests.ba(:'ws1', 'pending', '{"subscription_id":"sub_1"}', 'e5') ->> 'status', 'past_due', 'pending: past_due');
select isnt((tests.ba_row(:'ws1')).past_due_since, null, 'pending: past_due_since set');
select is(private.client_limit(:'ws1'), 15, 'pending: paid limit kept');
select is(tests.ba(:'ws1', 'pending', '{"subscription_id":"sub_1"}', 'e6') ->> 'status', 'past_due', 'pending again: same');

-- past_due -> charged: active again -----------------------------------------------------------------------------------
select is(tests.ba(:'ws1', 'charged', tests.ba_charge('sub_1', 'plan_t_inr_solo_month', '2027-03-16T00:00:00Z', 'pay_3'),
  'e7') ->> 'status', 'active', 'past_due -> charged: active');
select is((tests.ba_row(:'ws1')).past_due_since, null, 'past_due -> charged: past_due_since cleared');

-- past_due -> halted: lapsed, Free limit ------------------------------------------------------------------------------
select tests.ba(:'ws1', 'pending', '{"subscription_id":"sub_1"}', 'e8');
select is(tests.ba(:'ws1', 'halted', '{"subscription_id":"sub_1"}', 'e9') ->> 'status', 'lapsed', 'halted: lapsed');
select is((tests.ba_row(:'ws1')).tier_code, 'free'::public.billing_tier, 'halted: tier Free');
select is((tests.ba_row(:'ws1')).interval, null, 'halted: no interval');
select is(private.client_limit(:'ws1'), 5, 'halted: Free limit 5');
select is(tests.ba(:'ws1', 'halted', '{"subscription_id":"sub_1"}', 'e9b') ->> 'reason', 'invalid',
  'halted while not paid: refused');

-- lapsed -> charged: only a strictly later period ---------------------------------------------------------------------
select is(tests.ba(:'ws1', 'charged', tests.ba_charge('sub_1', 'plan_t_inr_solo_month', '2027-03-16T00:00:00Z', 'pay_3'),
  'e10') ->> 'reason', 'stale', 'lapsed: the same period again is stale');
select is(tests.ba(:'ws1', 'charged', tests.ba_charge('sub_1', 'plan_t_inr_solo_month', '2027-04-16T00:00:00Z', 'pay_4'),
  'e11') ->> 'status', 'active', 'lapsed -> charged (later period): active');

-- Cancel at cycle end, then cancelled ---------------------------------------------------------------------------------
select tests.ba(:'ws1', 'cancel_scheduled', '{"subscription_id":"sub_1"}', 'e12');
select is((tests.ba_row(:'ws1')).cancel_at_period_end, true, 'cancel scheduled: flag set');
select is(private.client_limit(:'ws1'), 15, 'cancel scheduled: still paid');
select tests.ba(:'ws1', 'charged', tests.ba_charge('sub_1', 'plan_t_inr_solo_month', '2027-05-16T00:00:00Z', 'pay_5'), 'e13');
select is((tests.ba_row(:'ws1')).cancel_at_period_end, true, 'renewal of the same tier keeps the scheduled cancel');
select is(tests.ba(:'ws1', 'cancelled', '{"subscription_id":"sub_1"}', 'e14') ->> 'status', 'cancelled',
  'cancelled: status cancelled');
select is((tests.ba_row(:'ws1')).tier_code, 'solo'::public.billing_tier, 'cancelled: the paid period is still running, so the tier stays');
select isnt((tests.ba_row(:'ws1')).cancelled_at, null, 'cancelled: cancelled_at set');
select is(private.client_limit(:'ws1'), 15, 'cancelled: the paid limit stays until the period ends');
select is(tests.ba(:'ws1', 'completed', '{"subscription_id":"sub_1"}', 'e15') ->> 'ok', 'true',
  'completed after cancelled: no change, no error');
select is(tests.ba(:'ws1', 'pending', '{"subscription_id":"sub_1"}', 'e16') ->> 'reason', 'invalid',
  'pending while not paid: refused');
select isnt((select processed_at from public.billing_events where razorpay_event_id = 'e16'), null,
  'a refusal is final: the event is processed');
select is((select flag from public.billing_events where razorpay_event_id = 'e16'), 'invalid', 'refusal flagged');

-- free -> charged; out-of-order older event; full refund -> lapsed ---------------------------------------------------
select is(tests.ba(:'ws2', 'charged', tests.ba_charge('sub_2', 'plan_t_inr_pro_month', '2027-01-16T00:00:00Z', 'pay_20',
  199900, 'INR', '2026-01-01T12:00:00Z'), 'e20') ->> 'status', 'active', 'free -> charged: active');
select is(private.client_limit(:'ws2'), 30, 'free -> charged: Pro limit 30');
select is(tests.ba(:'ws2', 'pending', '{"subscription_id":"sub_2","event_at":"2026-01-01T11:00:00Z"}', 'e21') ->> 'reason',
  'stale', 'an event older than the last applied one: refused as stale');
select is((tests.ba_row(:'ws2')).status, 'active'::public.billing_status, 'older event: no backwards move');
select is(tests.ba(:'ws2', 'refund_full', '{"payment":{"id":"pay_20"},"period_payment_ids":["pay_20"]}', 'e22') ->> 'flag', 'refund_full',
  'full refund: flagged');
select is((tests.ba_row(:'ws2')).status, 'lapsed'::public.billing_status, 'full refund: lapsed');
select is(private.client_limit(:'ws2'), 5, 'full refund: Free limit');
select is((select status from public.billing_payments where razorpay_payment_id = 'pay_20'), 'refunded',
  'full refund: payment marked refunded');
select is(tests.ba(:'ws2', 'refund_full', '{"payment":{"id":"pay_1"}}', 'e23') ->> 'reason', 'unknown_payment',
  'a refund of another workspace''s payment: refused');

-- Dispute lost; second subscription; card from abroad ----------------------------------------------------------------
select tests.ba(:'ws3', 'charged', tests.ba_charge('sub_3', 'plan_t_inr_solo_year', '2027-12-16T00:00:00Z', 'pay_30',
  1499000, 'INR', null, 'US'), 'e30');
select is((tests.ba_row(:'ws3')).market_flag, 'inr_paid_by_foreign_card', 'INR paid by a foreign card: flagged');
select is((tests.ba_row(:'ws3')).status, 'active'::public.billing_status, 'INR paid by a foreign card: not cancelled');
select is(tests.ba(:'ws3', 'charged', tests.ba_charge('sub_3b', 'plan_t_inr_pro_month', '2027-01-16T00:00:00Z', 'pay_31',
  199900), 'e31') ->> 'reason', 'second_subscription', 'a second live subscription: refused');
select is((tests.ba_row(:'ws3')).tier_code, 'solo'::public.billing_tier, 'a second live subscription: tier kept');
select is((select workspace_id from public.billing_payments where razorpay_payment_id = 'pay_31'), :'ws3'::uuid,
  'a second live subscription: its charge is still recorded (money is never unrecorded)');
select is((select count(*)::int from public.billing_invoices i join public.billing_payments p on p.id = i.billing_payment_id
  where p.razorpay_payment_id = 'pay_31'), 1, 'a second live subscription: its charge is invoiced');
-- While that second payment is held it still covers the same days, so it goes back first.
select is(tests.ba(:'ws3', 'refund_full', '{"payment":{"id":"pay_31"}}', 'e31b') ->> 'flag', 'refund_full_not_current_payment',
  'a second live subscription: refunding its charge leaves the plan alone');
select is(tests.ba(:'ws3', 'dispute_lost', '{"payment":{"id":"pay_30"},"period_payment_ids":["pay_30"]}', 'e32') ->> 'flag', 'dispute_lost',
  'dispute lost: flagged');
select is((tests.ba_row(:'ws3')).status, 'lapsed'::public.billing_status, 'dispute lost: lapsed');
select tests.ba(:'ws3', 'charged', tests.ba_charge('sub_3', 'plan_t_inr_solo_year', '2027-12-16T00:00:00Z', 'pay_30',
  1499000), 'e33');
select is((select status from public.billing_payments where razorpay_payment_id = 'pay_30'), 'dispute_lost',
  'a re-delivered charge never moves a lost-dispute payment back to captured');

-- Comped is never downgraded ------------------------------------------------------------------------------------------
select is(tests.ba(:'ws4', 'halted', '{"subscription_id":"sub_4"}', 'e40') ->> 'flag', 'comped_with_subscription',
  'comped + halted: flagged');
select is(tests.ba(:'ws4', 'cancelled', '{"subscription_id":"sub_4"}', 'e41') ->> 'status', 'comped',
  'comped + cancelled: still comped');
select is(private.client_limit(:'ws4'), null, 'comped: still unlimited');
select tests.ba(:'ws4', 'charged', tests.ba_charge('sub_4', 'plan_t_inr_solo_month', '2027-01-16T00:00:00Z', 'pay_40'), 'e42');
select is((select status from public.billing_payments where razorpay_payment_id = 'pay_40'), 'captured',
  'comped: a charge on its subscription is still recorded');
select is(tests.ba(:'ws4', 'refund_full', '{"payment":{"id":"pay_40"},"event_at":"2000-01-01T00:00:00Z"}', 'e43') ->> 'reason',
  'stale', 'comped + an old refund event: the state change is refused');
select is((select status from public.billing_payments where razorpay_payment_id = 'pay_40'), 'refunded',
  'refund: the payment is marked refunded even when the state change is stale / comped');

-- Refusals: wrong market, foreign subscription, currency, another workspace's payment --------------------------------
select is(tests.ba(:'ws5', 'charged', tests.ba_charge('sub_5', 'plan_t_usd_solo_month', '2027-01-16T00:00:00Z', 'pay_50',
  2900, 'USD'), 'e50') ->> 'reason', 'unknown_plan', 'a plan of the other market: refused');
select is(tests.ba(:'ws5', 'charged', tests.ba_charge('sub_5', 'plan_nope', '2027-01-16T00:00:00Z', 'pay_50'), 'e51')
  ->> 'reason', 'unknown_plan', 'an unknown plan id: refused');
select is(tests.ba(:'ws5', 'charged', tests.ba_charge('sub_1', 'plan_t_inr_solo_month', '2027-09-16T00:00:00Z', 'pay_52'),
  'e52') ->> 'reason', 'unknown_subscription', 'another workspace''s subscription: refused');
select is(tests.ba(:'ws5', 'charged', tests.ba_charge('sub_zz', 'plan_t_inr_solo_month', '2027-01-16T00:00:00Z', 'pay_53'),
  'e53') ->> 'reason', 'unknown_subscription', 'a subscription we never created: refused');
select is(tests.ba(:'ws5', 'charged', tests.ba_charge('sub_5', 'plan_t_inr_solo_month', '2027-01-16T00:00:00Z', 'pay_54',
  149900, 'USD'), 'e54') ->> 'reason', 'currency_mismatch', 'currency other than the market: refused');
select is(tests.ba(:'ws5', 'charged', tests.ba_charge('sub_5', 'plan_t_inr_solo_month', '2027-01-16T00:00:00Z', 'pay_1'),
  'e55') ->> 'reason', 'payment_of_another_workspace', 'another workspace''s payment id: refused');
select is((select workspace_id from public.billing_payments where razorpay_payment_id = 'pay_1'), :'ws1'::uuid,
  'another workspace''s payment stays theirs');
select is((tests.ba_row(:'ws5')).status, 'trialing'::public.billing_status, 'after all refusals: still trialing');
select is((select array_agg(razorpay_payment_id order by razorpay_payment_id) from public.billing_payments
  where workspace_id = :'ws5'), array['pay_50', 'pay_54'],
  'refused charges on the workspace''s own subscription are still recorded (plan / currency flagged)');
select is((select count(*)::int from public.billing_payments where razorpay_payment_id in ('pay_52', 'pay_53')), 0,
  'charges on a subscription that is not the workspace''s record nothing');

-- A lapse rebalances (billing enforced) -------------------------------------------------------------------------------
select tests.create_user('ba-c6@t.local', 'BA Six') as c6 \gset
select tests.create_workspace('BA Six', :'c6') as ws6 \gset
update public.workspace_billing set market = 'inr', status = 'free' where workspace_id = :'ws6';
insert into public.billing_checkout_attempts (workspace_id, razorpay_subscription_id, tier_code, interval, market)
values (:'ws6', 'sub_6', 'pro', 'month', 'inr');
do $$
declare ws uuid := (select id from public.workspaces where name = 'BA Six');
begin
  for i in 1..7 loop
    perform tests.add_client(ws, tests.create_user('ba-k' || i || '@t.local', 'BA K' || i));
  end loop;
end;
$$;
select tests.ba(:'ws6', 'charged', tests.ba_charge('sub_6', 'plan_t_inr_pro_month', '2027-01-16T00:00:00Z', 'pay_60',
  199900), 'e60');
update public.app_config set billing_enforced = true;
select is((select count(*)::int from public.paused_clients where workspace_id = :'ws6'), 0, 'Pro with 7 clients: nobody paused');
select tests.ba(:'ws6', 'halted', '{"subscription_id":"sub_6"}', 'e61');
select is((select count(*)::int from public.paused_clients where workspace_id = :'ws6'), 2,
  'halted -> lapsed: rebalanced to the Free 5, 2 paused');
select is((select count(*)::int from public.workspace_members where workspace_id = :'ws6' and role = 'client'), 7,
  'lapse deletes nobody');

select * from finish();
rollback;
