-- 20261224237000_billing_cancel_lapsed.sql: billing_cancel_open opens a request for any subscription of the workspace that
-- isn't proven ended, whatever state the plan is in. Cancelling a plan that is over changes nothing about it and sends no
-- email; a late charge on it follows the usual rule (20261224234000).
begin;
select plan(55);

-- Helpers -------------------------------------------------------------------------------------------------------------
create or replace function tests.cl_new(p_label text) returns uuid language plpgsql as $$
declare v uuid := tests.create_workspace('CL ' || p_label, tests.create_user('cl-' || p_label || '@t.local', 'CL ' || p_label));
begin
  update public.workspace_billing set market = 'inr' where workspace_id = v;
  return v;
end; $$;
create or replace function tests.cl_ws(p_label text) returns uuid language sql as $$
  select id from public.workspaces where name = 'CL ' || p_label; $$;
create or replace function tests.cl_owner(p_label text) returns uuid language sql as $$
  select user_id from public.workspace_members where workspace_id = tests.cl_ws(p_label) and role = 'owner'; $$;
create or replace function tests.cl_checkout(p_label text, p_sub text, p_status text default 'created', p_age interval default '0')
returns void language sql as $$
  insert into public.billing_checkout_attempts (workspace_id, razorpay_subscription_id, tier_code, interval, market, status, created_at)
  values (tests.cl_ws(p_label), p_sub, 'pro', 'month', 'inr', p_status, now() - p_age); $$;
create or replace function tests.cl(p_label text, p_intent text, p_facts jsonb, p_event text) returns text language plpgsql as $$
declare r jsonb;
begin
  insert into public.billing_events (razorpay_event_id, event_type, payload)
  values (p_event, 'test.' || p_intent, '{}') on conflict (razorpay_event_id) do nothing;
  r := public.billing_apply(tests.cl_ws(p_label), p_intent, p_facts, p_event);
  -- Not 'ok': a select that only prints it would count as a test (TAP).
  return coalesce(r ->> 'flag', r ->> 'reason', 'applied');
end; $$;
create or replace function tests.cl_sub(p_sub text, p_more jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('subscription_id', p_sub, 'plan_id', 'plan_cl_pro', 'event_at', now(), 'ended_at', now()) || p_more; $$;
-- Period 0 runs from 10 days ago to 20 days from now, period 1 the 30 days after it.
create or replace function tests.cl_charge(p_sub text, p_period integer, p_pay text, p_paid timestamptz) returns jsonb language sql as $$
  select jsonb_build_object('subscription_id', p_sub, 'plan_id', 'plan_cl_pro', 'event_at', now(),
    'period_end', now() + make_interval(days => 20 + 30 * p_period),
    'payment', jsonb_build_object('id', p_pay, 'amount_minor', 199900, 'currency', 'INR', 'status', 'captured', 'method', 'card',
      'card_issuer_country', 'IN', 'paid_at', p_paid, 'invoice_paid_at', p_paid,
      'period_start', now() + make_interval(days => 30 * p_period - 10), 'period_end', now() + make_interval(days => 20 + 30 * p_period))); $$;
-- A paid plan whose payment then failed for good.
create or replace function tests.cl_lapse(p_label text) returns uuid language plpgsql as $$
declare v uuid := tests.cl_new(p_label);
begin
  perform tests.cl_checkout(p_label, 'sub_' || p_label);
  perform tests.cl(p_label, 'charged', tests.cl_charge('sub_' || p_label, 0, 'pay_' || p_label, now() - interval '10 days'), p_label || '_paid');
  perform tests.cl(p_label, 'halted', tests.cl_sub('sub_' || p_label), p_label || '_halted');
  return v;
end; $$;
-- Everything a cancel could change about the plan.
create or replace function tests.cl_state(p_label text) returns text language sql as $$
  select concat_ws('/', b.status, b.tier_code, coalesce(b.interval::text, '-'),
    coalesce(round(extract(epoch from b.current_period_end - now()) / 86400)::text, '-'), case when b.cancelled_at is null then 'never' else 'cancelled' end)
  from public.workspace_billing b where b.workspace_id = tests.cl_ws(p_label); $$;
create or replace function tests.cl_open(p_label text) returns jsonb language sql as $$
  select public.billing_cancel_open(tests.cl_ws(p_label), tests.cl_owner(p_label)); $$;
-- 'open sub_x', or the state alone.
create or replace function tests.cl_opens(p_label text) returns text language sql as $$
  select case when r ->> 'state' = 'open' then 'open ' || (r ->> 'subscription_id') else r ->> 'state' end from tests.cl_open(p_label) r; $$;
create or replace function tests.cl_mails(p_label text) returns integer language sql as $$
  select count(*)::int from public.billing_email_outbox where workspace_id = tests.cl_ws(p_label) and kind = 'cancelled'; $$;

update public.billing_tiers set razorpay_plan_id = 'plan_cl_pro' where market = 'inr' and code = 'pro' and interval = 'month' and price_book = 1;
update public.app_config set billing_enabled = true, billing_cancel_enabled = true, billing_emails_enabled = true;

-- Switches ------------------------------------------------------------------------------------------------------------
select tests.cl_lapse('a') as ws_a \gset
select is(tests.cl_state('a'), 'lapsed/free/-/20/never', 'setup: the payment failed for good, the plan is over');
update public.app_config set billing_enabled = false;
select throws_ok($$select tests.cl_open('a')$$, '55000', 'billing_disabled', 'billing off: refused');
update public.app_config set billing_cancel_enabled = false;
select throws_ok($$select tests.cl_open('a')$$, '55000', 'billing_disabled', 'both switches off: refused');
update public.app_config set billing_enabled = true;
select throws_ok($$select tests.cl_open('a')$$, '55000', 'cancel_disabled', 'cancel switch off: refused');
update public.app_config set billing_cancel_enabled = true;
select is((select count(*)::int from public.billing_cancel_requests where workspace_id = :'ws_a'), 0, 'nothing was opened');

-- Only the owner --------------------------------------------------------------------------------------------------------
select tests.cl_lapse('b') as ws_b \gset
select tests.create_user('cl-staff@t.local', 'CL Staff') as staff \gset
select tests.create_user('cl-client@t.local', 'CL Client') as client \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws_a', :'staff', 'staff'), (:'ws_a', :'client', 'client');
select throws_ok(format('select public.billing_cancel_open(%L, %L)', :'ws_a', :'staff'), '42501', null, 'staff: refused');
select throws_ok(format('select public.billing_cancel_open(%L, %L)', :'ws_a', :'client'), '42501', null, 'a client: refused');
select throws_ok(format('select public.billing_cancel_open(%L, %L)', :'ws_a', tests.cl_owner('b')), '42501', null,
  'another workspace''s owner: refused');
select is(tests.cl_opens('b'), 'open sub_b', 'who gets their own subscription, never this one');
select ok(not has_function_privilege('authenticated', 'public.billing_cancel_open(uuid, uuid)', 'execute')
  and not has_function_privilege('anon', 'public.billing_cancel_open(uuid, uuid)', 'execute')
  and has_function_privilege('service_role', 'public.billing_cancel_open(uuid, uuid)', 'execute'), 'still only for the service role');
select ok((select prosecdef and 'search_path=""' = any (proconfig) from pg_proc
  where oid = 'public.billing_cancel_open(uuid, uuid)'::regprocedure), 'still with an empty search_path');

-- Payment failed for good -------------------------------------------------------------------------------------------------
select tests.cl_open('a') as req \gset
select is(:'req'::jsonb ->> 'subscription_id', 'sub_a', 'payment failed for good: a request is opened');
select is(tests.cl_open('a') ->> 'request_id', :'req'::jsonb ->> 'request_id', 'twice in a row: the same request');
select is(tests.cl_state('a'), 'lapsed/free/-/20/never', 'asking changes nothing about the plan');
select is(tests.cl('a', 'charged', tests.cl_charge('sub_a', 1, 'pay_a_wait', now() + interval '1 minute'), 'a_wait'), 'cancel_in_progress',
  'a charge while the answer is open: saved, decided later');
select is(tests.cl('a', 'cancelled', tests.cl_sub('sub_a', jsonb_build_object('event_at', now() - interval '1 hour')), 'a_cancel'),
  'charge_after_cancel', 'the cancel counts, also with an older event time, and marks that charge as refund due');
select is(tests.cl_state('a'), 'lapsed/free/-/20/never', 'no paid time given or taken, the same tier');
select is(tests.cl_mails('a'), 0, 'no "plan cancelled" email');
select is((select status from public.billing_cancel_requests where razorpay_subscription_id = 'sub_a'), 'confirmed', 'the request is confirmed');
select is(tests.cl_open('a'), '{"state": "already_cancelled", "period_end": null, "subscription_id": "sub_a"}'::jsonb,
  'asking again: already cancelled, no paid time');
select is(tests.cl('a', 'charged', tests.cl_charge('sub_a', 1, 'pay_a_wait', now() + interval '1 minute'), 'a_wait'), 'charge_after_cancel',
  'the charge that waited: refund due');
select is(tests.cl('a', 'charged', tests.cl_charge('sub_a', 2, 'pay_a_late', now() + interval '2 minutes'), 'a_late'), 'charge_after_cancel',
  'a later charge: refund due');
select is((select count(*)::int from public.billing_payments where workspace_id = :'ws_a' and charge_after_cancel), 2, 'both are saved and marked');
select is(tests.cl_state('a'), 'lapsed/free/-/20/never', 'and start nothing');
select is(tests.cl('a', 'charged', tests.cl_charge('sub_a', 1, 'pay_a_before', now() - interval '1 hour'), 'a_before'), 'applied',
  'a charge paid before the coach asked: the usual rule, that time counts');
select is(tests.cl_state('a'), 'cancelled/pro/month/50/cancelled', 'on a plan that stays cancelled');

-- It did not go through ---------------------------------------------------------------------------------------------------
select is(public.billing_cancel_failed((select id from public.billing_cancel_requests where razorpay_subscription_id = 'sub_b')), 'failed',
  'still there at Razorpay: closed as failed');
select is(tests.cl_state('b'), 'lapsed/free/-/20/never', 'which changes nothing either');
select is(tests.cl_opens('b'), 'open sub_b', 'a failed request proves nothing: the coach can ask again');

-- A refund ended the plan ---------------------------------------------------------------------------------------------------
select tests.cl_new('r');
select tests.cl_checkout('r', 'sub_r');
select tests.cl('r', 'charged', tests.cl_charge('sub_r', 0, 'pay_r', now() - interval '10 days'), 'r1');
select is(tests.cl('r', 'refund_full', jsonb_build_object('payment', '{"id":"pay_r"}'::jsonb, 'event_at', now(),
  'period_payment_ids', '["pay_r"]'::jsonb), 'r2'), 'refund_full', 'setup: a refund ended the plan');
select is(tests.cl_opens('r'), 'open sub_r', 'after a refund: a request is opened');
select tests.cl('r', 'cancelled', tests.cl_sub('sub_r'), 'r3');
select is(tests.cl_state('r'), 'lapsed/free/-/20/never', 'after a refund: the cancel changes nothing');
select is(tests.cl_mails('r'), 0, 'after a refund: no email');
select is(tests.cl_opens('r'), 'already_cancelled', 'after a refund: then already cancelled');

-- A checkout that was never linked --------------------------------------------------------------------------------------------
select tests.cl_new('n');
select throws_ok($$select tests.cl_open('n')$$, '55000', 'nothing_to_cancel', 'no subscription at all: nothing to cancel');
select tests.cl_checkout('n', 'sub_n_new');
select tests.cl_checkout('n', 'sub_n_old', 'superseded', '2 days');
select tests.cl_checkout('n', 'sub_n_paid', 'charged', '9 days');
select is(tests.cl_opens('n'), 'open sub_n_paid', 'never linked: the one that was paid first');
select tests.cl('n', 'cancelled', tests.cl_sub('sub_n_paid'), 'n1');
select is(tests.cl_opens('n'), 'open sub_n_new', 'then the newest');
select tests.cl('n', 'cancelled', tests.cl_sub('sub_n_new'), 'n2');
select is(tests.cl_opens('n'), 'open sub_n_old', 'then the older one');
select tests.cl('n', 'cancelled', tests.cl_sub('sub_n_old'), 'n3');
select throws_ok($$select tests.cl_open('n')$$, '55000', 'nothing_to_cancel', 'all proven ended: nothing to cancel');
select is(tests.cl_state('n'), 'trialing/free/-/-/never', 'the trial is untouched');
select is(tests.cl_mails('n'), 0, 'never linked: no email');

-- Payment failed before the first charge: the plan row lets go of the subscription, Razorpay does not -------------------------
select tests.cl_new('h');
select tests.cl_checkout('h', 'sub_h');
select tests.cl('h', 'authenticated', tests.cl_sub('sub_h'), 'h1');
select tests.cl('h', 'halted', tests.cl_sub('sub_h'), 'h2');
select ok((select razorpay_subscription_id is null from public.workspace_billing where workspace_id = tests.cl_ws('h')), 'setup: released');
select is(tests.cl_opens('h'), 'open sub_h', 'halted in the trial: a request is opened');

-- A replacement subscription (no code writes one yet) -------------------------------------------------------------------------
select tests.cl_lapse('p');
update public.workspace_billing set replacement_subscription_id = 'sub_p2' where workspace_id = tests.cl_ws('p');
select is(tests.cl_opens('p'), 'open sub_p', 'with a replacement: the linked one first');
select tests.cl('p', 'cancelled', tests.cl_sub('sub_p'), 'p1');
select is(tests.cl_opens('p'), 'open sub_p2', 'then the replacement');
select tests.cl('p', 'cancelled', tests.cl_sub('sub_p2'), 'p2');
select is(tests.cl_opens('p') || ' ' || tests.cl_state('p'), 'already_cancelled lapsed/free/-/20/never', 'then nothing is left, the plan row is the same');

-- Paid plan with a second subscription ------------------------------------------------------------------------------------------
select tests.cl_new('s');
select tests.cl_checkout('s', 'sub_s');
select tests.cl('s', 'charged', tests.cl_charge('sub_s', 0, 'pay_s', now() - interval '10 days'), 's1');
select tests.cl_checkout('s', 'sub_s2', 'charged');
select is(tests.cl_opens('s'), 'open sub_s', 'a running plan: its own subscription first');
select tests.cl('s', 'cancelled', tests.cl_sub('sub_s'), 's2');
select is(tests.cl_mails('s'), 1, 'a running plan still gets its one email');
select is(tests.cl_opens('s'), 'open sub_s2', 'cancelled, but a second subscription may still charge: a request for that one');
select tests.cl('s', 'cancelled', tests.cl_sub('sub_s2'), 's3');
select is(tests.cl_opens('s') || ' ' || tests.cl_state('s'), 'already_cancelled cancelled/pro/month/20/cancelled', 'then already cancelled, with the paid time kept');
select is(tests.cl_mails('s'), 1, 'and no second email');

-- Comped --------------------------------------------------------------------------------------------------------------------------
select tests.cl_lapse('c');
update public.workspace_billing set status = 'comped', tier_code = 'pro' where workspace_id = tests.cl_ws('c');
select is(tests.cl_opens('c'), 'open sub_c', 'comped, but Razorpay may still charge: a request is opened');
select is(tests.cl('c', 'cancelled', tests.cl_sub('sub_c'), 'c1'), 'comped_with_subscription', 'comped: the cancel is saved');
select is(tests.cl_state('c'), 'comped/pro/-/20/never', 'comped: the plan stays');
select throws_ok($$select tests.cl_open('c')$$, '55000', 'comped', 'comped with nothing left at Razorpay: refused as before');

select * from finish();
rollback;
