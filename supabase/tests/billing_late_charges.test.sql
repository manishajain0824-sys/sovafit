-- 20261224234000_billing_late_charges.sql: the switches, cancel requests, charges that arrive around a cancel, and which
-- refund ends a plan. The same cases as packages/shared/test/billing/late-charges.test.ts. tests.lc sends every event
-- twice. What one connection can't show: two requests at the same instant (the row lock and the unique index are checked
-- one after the other here).
begin;
select plan(147);

-- Helpers -------------------------------------------------------------------------------------------------------------
-- A coach on INR with a Pro monthly checkout, found by its label.
create or replace function tests.lc_new(p_label text) returns uuid language plpgsql as $$
declare v uuid := tests.create_workspace('LC ' || p_label, tests.create_user('lc-' || p_label || '@t.local', 'LC ' || p_label));
begin
  update public.workspace_billing set market = 'inr' where workspace_id = v;
  insert into public.billing_checkout_attempts (workspace_id, razorpay_subscription_id, tier_code, interval, market)
  values (v, 'sub_' || p_label, 'pro', 'month', 'inr');
  return v;
end; $$;
create or replace function tests.lc_ws(p_label text) returns uuid language sql as $$
  select id from public.workspaces where name = 'LC ' || p_label; $$;
create or replace function tests.lc_owner(p_label text) returns uuid language sql as $$
  select user_id from public.workspace_members where workspace_id = tests.lc_ws(p_label) and role = 'owner'; $$;
-- Applies one event, then the same event again: the second time must change nothing. Returns the flag, reason or 'applied'.
create or replace function tests.lc(p_label text, p_intent text, p_facts jsonb, p_event text) returns text
language plpgsql as $$
declare r jsonb; again jsonb; before public.workspace_billing;
begin
  insert into public.billing_events (razorpay_event_id, event_type, payload)
  values (p_event, 'test.' || p_intent, '{}') on conflict (razorpay_event_id) do nothing;
  r := public.billing_apply(tests.lc_ws(p_label), p_intent, p_facts, p_event);
  select * into before from public.workspace_billing where workspace_id = tests.lc_ws(p_label);
  again := public.billing_apply(tests.lc_ws(p_label), p_intent, p_facts, p_event);
  if (r ->> 'reason') is distinct from 'cancel_in_progress' and (again ->> 'duplicate') is distinct from 'true' then
    raise exception 'event % was applied twice', p_event;
  end if;
  if before is distinct from (select b from public.workspace_billing b where b.workspace_id = tests.lc_ws(p_label)) then
    raise exception 'event % changed the plan the second time', p_event;
  end if;
  -- Not 'ok': a select that only prints it would count as a test (TAP).
  return coalesce(r ->> 'flag', r ->> 'reason', 'applied');
end; $$;
-- Period 0 runs from 10 days ago to 20 days from now, period 1 the 30 days after it, and so on.
create or replace function tests.lc_charge(p_sub text, p_period integer, p_pay text,
  p_paid timestamptz default now() - interval '10 days', p_more jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('subscription_id', p_sub, 'plan_id', 'plan_t_inr_pro_month',
    'period_end', now() + make_interval(days => 20 + 30 * p_period), 'event_at', now(),
    'payment', jsonb_build_object('id', p_pay, 'amount_minor', 199900, 'currency', 'INR', 'status', 'captured',
      'method', 'card', 'card_issuer_country', 'IN', 'paid_at', p_paid, 'invoice_paid_at', p_paid,
      'period_start', now() + make_interval(days => 30 * p_period - 10),
      'period_end', now() + make_interval(days => 20 + 30 * p_period)) || coalesce(p_more -> 'payment', '{}'::jsonb))
    || (p_more - 'payment'); $$;
create or replace function tests.lc_refund(p_pay text, variadic p_known text[]) returns jsonb language sql as $$
  select jsonb_build_object('payment', jsonb_build_object('id', p_pay), 'event_at', now(), 'period_payment_ids', to_jsonb(p_known)); $$;
create or replace function tests.lc_sub(p_label text, p_more jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('subscription_id', 'sub_' || p_label, 'event_at', now()) || p_more; $$;
-- 'status/tier/days left'.
create or replace function tests.lc_state(p_label text) returns text language sql as $$
  select concat_ws('/', b.status, b.tier_code, round(extract(epoch from b.current_period_end - now()) / 86400))
  from public.workspace_billing b where b.workspace_id = tests.lc_ws(p_label); $$;
create or replace function tests.lc_open(p_label text) returns jsonb language sql as $$
  select public.billing_cancel_open(tests.lc_ws(p_label), tests.lc_owner(p_label)); $$;
create or replace function tests.lc_late(p_pay text) returns boolean language sql as $$
  select charge_after_cancel from public.billing_payments where razorpay_payment_id = p_pay; $$;

-- Switches ------------------------------------------------------------------------------------------------------------
select results_eq('select billing_checkout_enabled, billing_cancel_enabled, billing_emails_enabled from public.app_config',
  'values (false, false, false)', 'the three switches start off');
select throws_ok('update public.app_config set billing_checkout_enabled = true', '23514', null, 'checkout on while cancel is off: refused');
select throws_ok('update public.app_config set billing_checkout_enabled = true, billing_cancel_enabled = false', '23514', null,
  'checkout on and cancel off in one statement: refused');
select lives_ok('update public.app_config set billing_checkout_enabled = true, billing_cancel_enabled = true',
  'both on in one statement: allowed');
select throws_ok('update public.app_config set billing_cancel_enabled = false', '23514', null, 'cancel off while checkout is on: refused');
select lives_ok('update public.app_config set billing_checkout_enabled = false, billing_cancel_enabled = false',
  'both off in one statement: allowed');
select ok(not has_column_privilege('authenticated', 'public.app_config', 'billing_checkout_enabled', 'update')
  and not has_column_privilege('authenticated', 'public.app_config', 'billing_cancel_enabled', 'update')
  and not has_column_privilege('anon', 'public.app_config', 'billing_emails_enabled', 'update'), 'users cannot change the switches');

insert into public.billing_consent_versions (id, sentence) values ('test-1', 'Test words only.');
update public.billing_tiers set razorpay_plan_id = 'plan_t_' || market || '_' || code || '_' || interval where interval is not null;
select tests.lc_new('sw') as ws_sw \gset
select throws_ok(format('select public.billing_cancel_open(%L, %L)', :'ws_sw', tests.lc_owner('sw')), '55000', 'billing_disabled',
  'billing off: a cancel request is refused');
update public.app_config set billing_enabled = true;
select throws_ok(format('select public.billing_cancel_open(%L, %L)', :'ws_sw', tests.lc_owner('sw')), '55000', 'cancel_disabled',
  'cancel switch off: a cancel request is refused');
select throws_ok(format($$select public.billing_checkout_prepare(%L, %L, 'pro', 'month')$$, :'ws_sw', tests.lc_owner('sw')),
  '55000', 'billing_disabled', 'checkout switch off: prepare is refused');
select throws_ok(format($$select public.billing_checkout_record(%L, %L, 'sub_new', 'pro', 'month', 'test-1', 199900, 'INR', null)$$, :'ws_sw', tests.lc_owner('sw')),
  '55000', 'billing_disabled', 'checkout switch off: record is refused');
update public.app_config set billing_checkout_enabled = true, billing_cancel_enabled = true;
select lives_ok(format($$select public.billing_checkout_prepare(%L, %L, 'pro', 'month')$$, :'ws_sw', tests.lc_owner('sw')),
  'checkout switch on: prepare is allowed');

-- Access --------------------------------------------------------------------------------------------------------------
create or replace function tests.lc_denied(p_ws uuid, p_user uuid) returns integer language plpgsql as $$
declare n integer := 0; q text;
begin
  foreach q in array array['select count(*) from public.billing_cancel_requests',
      'insert into public.billing_cancel_requests default values', 'update public.billing_cancel_requests set closed_at = now()',
      'delete from public.billing_cancel_requests', 'select refund_mark from public.billing_payments',
      'update public.billing_payments set refund_mark = ''ends_plan''',
      format('select public.billing_cancel_open(%L, %L)', p_ws, p_user), 'select public.billing_cancel_failed(gen_random_uuid())'] loop
    begin execute q; exception when insufficient_privilege then n := n + 1; end;
  end loop;
  return n;
end; $$;
grant execute on function tests.lc_denied(uuid, uuid) to authenticated, anon;
select tests.lc_new('acc') as ws_acc \gset
select tests.lc_new('other') as ws_other \gset
select tests.lc_owner('acc') as acc_owner \gset
select tests.lc_owner('other') as other_owner \gset
select tests.create_user('lc-staff@t.local', 'LC Staff') as staff \gset
select tests.create_user('lc-client@t.local', 'LC Client') as client \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws_acc', :'staff', 'staff');
select tests.add_client(:'ws_acc', :'client');
select ok((select relrowsecurity from pg_class where oid = 'public.billing_cancel_requests'::regclass), 'cancel requests: RLS is on');
select is((select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'billing_cancel_requests'), 0,
  'cancel requests: no policy lets anyone in');
select ok(has_table_privilege('service_role', 'public.billing_cancel_requests', 'select')
  and not has_table_privilege('service_role', 'public.billing_cancel_requests', 'insert')
  and not has_table_privilege('service_role', 'public.billing_cancel_requests', 'update')
  and not has_table_privilege('service_role', 'public.billing_cancel_requests', 'delete'), 'cancel requests: the service role only reads');
select tests.act_as(:'acc_owner');
select is(tests.lc_denied(:'ws_acc', :'acc_owner'), 8, 'owner: no direct access to requests, the refund mark or the functions');
reset role;
select tests.act_as(:'staff');
select is(tests.lc_denied(:'ws_acc', :'acc_owner'), 8, 'staff: none either');
reset role;
select tests.act_as(:'client');
select is(tests.lc_denied(:'ws_acc', :'acc_owner'), 8, 'client: none either');
reset role;
select tests.act_as(:'other_owner');
select is(tests.lc_denied(:'ws_acc', :'acc_owner'), 8, 'another workspace''s coach: none either');
reset role;
select tests.act_as_anon();
select is(tests.lc_denied(:'ws_acc', :'acc_owner'), 8, 'signed out: none either');
reset role;
select set_config('request.jwt.claims', '', true);
select is((select count(*)::int from pg_proc p where p.oid in ('public.billing_cancel_open(uuid, uuid)'::regprocedure,
    'public.billing_cancel_failed(uuid)'::regprocedure, 'private.billing_checkout_tier(uuid, uuid, public.billing_tier, public.billing_interval)'::regprocedure,
    'private.billing_refund_verdict(uuid, uuid, text, timestamptz, jsonb)'::regprocedure,
    'private.billing_charge_timing(timestamptz, timestamptz, timestamptz, timestamptz)'::regprocedure,
    'private.billing_apply(uuid, text, jsonb, text)'::regprocedure, 'private.billing_wake_waiting(uuid)'::regprocedure)
  and 'search_path=""' = any (p.proconfig) and not has_function_privilege('anon', p.oid, 'execute')
  and not has_function_privilege('authenticated', p.oid, 'execute')), 7, 'every function: empty search_path, not for users');

-- Cancel requests -----------------------------------------------------------------------------------------------------
-- (a checkout that was never linked is a subscription too: billing_cancel_lapsed.test.sql)
select tests.lc_new('none') as ws_none \gset
delete from public.billing_checkout_attempts where workspace_id = :'ws_none';
select throws_ok($$select tests.lc_open('none')$$, '55000', 'nothing_to_cancel', 'no subscription: nothing to cancel');
select is(tests.lc('acc', 'charged', tests.lc_charge('sub_acc', 0, 'pay_acc'), 'acc1'), 'applied', 'setup: a paid plan');
select throws_ok(format('select public.billing_cancel_open(%L, %L)', :'ws_acc', :'staff'), '42501', null, 'staff cannot ask');
select throws_ok(format('select public.billing_cancel_open(%L, %L)', :'ws_acc', :'client'), '42501', null, 'a client cannot ask');
select throws_ok(format('select public.billing_cancel_open(%L, %L)', :'ws_acc', :'other_owner'), '42501', null,
  'another workspace''s owner cannot ask');
select throws_ok(format('select public.billing_cancel_open(%L, null)', :'ws_acc'), '42501', null, 'no user: refused');
select tests.lc_open('acc') as req \gset
select is(:'req'::jsonb ->> 'subscription_id', 'sub_acc', 'the owner''s request names the stored subscription');
select is((:'req'::jsonb ->> 'requested_at')::timestamptz, now(), 'its time is the server''s');
select is(tests.lc_open('acc') ->> 'request_id', :'req'::jsonb ->> 'request_id', 'a second tab gets the same request');
select is((select count(*)::int from public.billing_cancel_requests where workspace_id = :'ws_acc'), 1, 'one request is saved');
select throws_ok(format($$insert into public.billing_cancel_requests (workspace_id, razorpay_subscription_id, source)
  values (%L, 'sub_acc', 'owner')$$, :'ws_acc'), '23505', null, 'the index allows one open request per subscription');
select is(tests.lc_state('acc'), 'active/pro/20', 'asking changes nothing about the plan');
select is(public.billing_cancel_failed((:'req'::jsonb ->> 'request_id')::uuid), 'failed', 'it did not go through: closed as failed');
select isnt(tests.lc_open('acc') ->> 'request_id', :'req'::jsonb ->> 'request_id', 'after a failure the owner can ask again');
select is(tests.lc('acc', 'cancelled', tests.lc_sub('acc'), 'acc2'), 'applied', 'Razorpay confirms');
select results_eq(format('select status, cancelled_at from public.billing_cancel_requests where workspace_id = %L and status <> ''failed''', :'ws_acc'),
  $$values ('confirmed', now())$$, 'the open request is confirmed, with the time it was made');
select is(public.billing_cancel_failed((select id from public.billing_cancel_requests where workspace_id = :'ws_acc' and status = 'confirmed')),
  'confirmed', 'a confirmed request cannot be failed');
select is(tests.lc_state('acc'), 'cancelled/pro/20', 'the plan is kept to the period end');
select is(tests.lc_open('acc') ->> 'state', 'already_cancelled', 'asking again: already cancelled');
select is((tests.lc_open('acc') ->> 'period_end')::timestamptz, now() + interval '20 days', 'with the same date');
select throws_ok(format('select public.billing_cancel_failed(%L)', gen_random_uuid()), 'P0002', null, 'an unknown request: refused');
update public.workspace_billing set status = 'comped' where workspace_id = :'ws_other';
delete from public.billing_checkout_attempts where workspace_id = :'ws_other';
select throws_ok($$select tests.lc_open('other')$$, '55000', 'comped', 'comped without a subscription: refused');
select tests.lc_new('lim');
select tests.lc('lim', 'charged', tests.lc_charge('sub_lim', 0, 'pay_lim'), 'lim1');
insert into public.billing_cancel_requests (workspace_id, razorpay_subscription_id, source, status, closed_at)
select tests.lc_ws('lim'), 'sub_lim', 'owner', 'failed', now() from generate_series(1, 5);
select throws_ok($$select tests.lc_open('lim')$$, '55000', 'too_many_attempts', 'a sixth request in an hour: refused');

-- No second purchase while paid time is left ----------------------------------------------------------------------------
select throws_ok(format($$select public.billing_checkout_prepare(%L, %L, 'pro', 'month')$$, :'ws_acc', :'acc_owner'),
  '55000', 'already_subscribed', 'cancelled with paid time left: checkout refused');
select throws_ok(format($$select public.billing_checkout_record(%L, %L, 'sub_acc2', 'pro', 'month', 'test-1', 199900, 'INR', null)$$, :'ws_acc', :'acc_owner'),
  '55000', 'already_subscribed', 'cancelled with paid time left: recording one refused');
update public.workspace_billing set current_period_end = now() - interval '1 minute' where workspace_id = :'ws_acc';
select lives_ok(format($$select public.billing_checkout_prepare(%L, %L, 'pro', 'month')$$, :'ws_acc', :'acc_owner'),
  'the paid time is over: checkout allowed');

-- Double charge on one subscription -------------------------------------------------------------------------------------
select tests.lc_new('d1');
select tests.lc('d1', 'charged', tests.lc_charge('sub_d1', 0, 'pay_d1a'), 'd1a');
select is(tests.lc('d1', 'charged', tests.lc_charge('sub_d1', 0, 'pay_d1b'), 'd1b'), 'applied', 'double charge: recorded');
select is(tests.lc('d1', 'refund_full', tests.lc_refund('pay_d1a', 'pay_d1a', 'pay_d1b'), 'd1c'), 'refund_full_not_current_payment',
  'double charge, the first refunded: recorded only');
select is(tests.lc_state('d1'), 'active/pro/20', 'the plan runs to the same date');
select is(tests.lc('d1', 'refund_full', tests.lc_refund('pay_d1b', 'pay_d1a', 'pay_d1b'), 'd1d'), 'refund_full',
  'then the second refunded too: the plan ends');
select is(tests.lc_state('d1'), 'lapsed/free/20', 'both refunded: lapsed');
select tests.lc_new('d2');
select tests.lc('d2', 'charged', tests.lc_charge('sub_d2', 0, 'pay_d2a'), 'd2a');
select tests.lc('d2', 'charged', tests.lc_charge('sub_d2', 0, 'pay_d2b'), 'd2b');
select is(tests.lc('d2', 'refund_full', tests.lc_refund('pay_d2b', 'pay_d2a', 'pay_d2b') || jsonb_build_object('event_at', now() + interval '2 minutes'),
  'd2c'), 'refund_full_not_current_payment', 'double charge, the second refunded: recorded only');
select is(tests.lc_state('d2'), 'active/pro/20', 'the plan runs to the same date (other order)');
select is(tests.lc('d2', 'refund_full', tests.lc_refund('pay_d2a', 'pay_d2a', 'pay_d2b') || jsonb_build_object('event_at', now() + interval '1 minute'),
  'd2d'), 'refund_full', 'both refunded, the older event last: the plan still ends');
select is(tests.lc_state('d2'), 'lapsed/free/20', 'both refunded (other order): lapsed');
select tests.lc_new('d3');
select tests.lc('d3', 'charged', tests.lc_charge('sub_d3', 0, 'pay_d3a'), 'd3a');
select is(tests.lc('d3', 'refund_full', tests.lc_refund('pay_d3a', 'pay_d3a', 'pay_d3b'), 'd3b'), 'refund_full_not_current_payment',
  'the refund arrives before the second payment is saved: recorded only');
select is(tests.lc('d3', 'charged', tests.lc_charge('sub_d3', 0, 'pay_d3b'), 'd3c'), 'applied', 'the second payment is then saved');
select is(tests.lc_state('d3'), 'active/pro/20', 'and the plan runs');

-- Double charge across two subscriptions --------------------------------------------------------------------------------
select tests.lc_new('t1');
insert into public.billing_checkout_attempts (workspace_id, razorpay_subscription_id, tier_code, interval, market)
values (tests.lc_ws('t1'), 'sub_t1b', 'pro', 'month', 'inr');
select tests.lc('t1', 'charged', tests.lc_charge('sub_t1', 0, 'pay_t1a'), 't1a');
select is(tests.lc('t1', 'charged', tests.lc_charge('sub_t1b', 0, 'pay_t1b'), 't1b'), 'second_subscription',
  'a second subscription: refused with the reason the webhook acts on');
select is(tests.lc('t1', 'cancelled', tests.lc_sub('t1b'), 't1c'), 'unknown_subscription', 'its cancel does not touch the plan');
select is(tests.lc('t1', 'refund_full', tests.lc_refund('pay_t1b', 'pay_t1b'), 't1d'), 'refund_full_not_current_payment', 'its refund neither');
select is(tests.lc_state('t1'), 'active/pro/20', 'two subscriptions: the plan runs');
select is(tests.lc('t1', 'charged', tests.lc_charge('sub_t1b', 1, 'pay_t1c', now() + interval '1 day'), 't1e'), 'charge_after_cancel',
  'a later charge on the cancelled second subscription: refund due');
select is(tests.lc_state('t1'), 'active/pro/20', 'and the plan is still untouched');

-- Charge after a cancel -------------------------------------------------------------------------------------------------
select tests.lc_new('a1');
select tests.lc('a1', 'charged', tests.lc_charge('sub_a1', 0, 'pay_a1a'), 'a1a');
select tests.lc_open('a1');
select tests.lc('a1', 'cancelled', tests.lc_sub('a1'), 'a1b');
select is(tests.lc('a1', 'charged', tests.lc_charge('sub_a1', 1, 'pay_a1b', now()), 'a1c'), 'charge_after_cancel',
  'charged after the cancel (the same moment counts as after): flagged');
select is(tests.lc_state('a1'), 'cancelled/pro/20', 'the plan stays cancelled, the date too');
select ok(tests.lc_late('pay_a1b'), 'the payment is saved as refund due');
select is(tests.lc('a1', 'refund_full', tests.lc_refund('pay_a1b', 'pay_a1b'), 'a1d'), 'refund_full_not_current_payment', 'its refund: recorded only');
select is(tests.lc_state('a1'), 'cancelled/pro/20', 'after that refund: still unchanged');
select is(tests.lc('a1', 'charged', tests.lc_charge('sub_a1', 1, 'pay_a1c', now() + interval '1 hour', '{"mismatch":"refetch_disagrees"}'), 'a1e'),
  'charge_after_cancel', 'the same when the webhook also disagrees with the event');
select is(tests.lc('a1', 'refund_full', tests.lc_refund('pay_a1a', 'pay_a1a'), 'a1f'), 'refund_full',
  'a refund of the real payment still ends the plan, late charges or not');

-- The charge's event comes first, while the request is still open.
select tests.lc_new('a2');
select tests.lc('a2', 'charged', tests.lc_charge('sub_a2', 0, 'pay_a2a'), 'a2a');
select tests.lc_open('a2');
select is(tests.lc('a2', 'charged', tests.lc_charge('sub_a2', 1, 'pay_a2b', now() + interval '1 second'), 'a2b'), 'cancel_in_progress',
  'a charge during an open request: decided later');
select ok((select processed_at is null and next_retry_at > now() from public.billing_events where razorpay_event_id = 'a2b'),
  'its event waits for the retry job');
select is((select count(*)::int from public.billing_payments where razorpay_payment_id = 'pay_a2b'), 1, 'the payment is saved meanwhile');
select is(tests.lc_state('a2'), 'active/pro/20', 'the plan has not moved');
select is(tests.lc('a2', 'cancelled', tests.lc_sub('a2'), 'a2c'), 'charge_after_cancel', 'the cancel finds that charge');
select is(tests.lc('a2', 'charged', tests.lc_charge('sub_a2', 1, 'pay_a2b', now() + interval '1 second'), 'a2b'), 'charge_after_cancel',
  'the retried event: charged after the cancel');
select is(tests.lc_state('a2'), 'cancelled/pro/20', 'the plan is cancelled with its old date');

-- The same, but the request fails: an ordinary renewal.
select tests.lc_new('a3');
select tests.lc('a3', 'charged', tests.lc_charge('sub_a3', 0, 'pay_a3a'), 'a3a');
select tests.lc_open('a3') as req3 \gset
select tests.lc('a3', 'charged', tests.lc_charge('sub_a3', 1, 'pay_a3b', now() + interval '1 second'), 'a3b');
select public.billing_cancel_failed((:'req3'::jsonb ->> 'request_id')::uuid);
select is(tests.lc('a3', 'charged', tests.lc_charge('sub_a3', 1, 'pay_a3b', now() + interval '1 second'), 'a3b'), 'applied',
  'the request failed: the waiting charge is an ordinary renewal');
select is(tests.lc_state('a3'), 'active/pro/50', 'and the plan moves on');

-- The wait outlives the retry job's 10 tries: closing the request makes the event due again.
create or replace function tests.lc_claimed(p_event text) returns boolean language sql as $$
  select exists (select 1 from public.claim_billing_events_for_retry(50) where razorpay_event_id = p_event); $$;
select tests.lc_new(l) from unnest(array['w1', 'w2']) l;
select tests.lc(l, 'charged', tests.lc_charge('sub_' || l, 0, 'pay_' || l || 'a'), l || 'a') from unnest(array['w1', 'w2']) l;
select tests.lc_open('w1') as reqw \gset
select tests.lc_open('w2');
select tests.lc(l, 'charged', tests.lc_charge('sub_' || l, 1, 'pay_' || l || 'b', now() + interval '1 second'), l || 'b') from unnest(array['w1', 'w2']) l;
update public.billing_events set next_retry_at = now() where razorpay_event_id = 'w1b';
select ok(tests.lc_claimed('w1b'), 'the retry job takes the waiting event');
select is(tests.lc('w1', 'charged', tests.lc_charge('sub_w1', 1, 'pay_w1b', now() + interval '1 second'), 'w1b'), 'cancel_in_progress',
  'still open: it waits again');
select results_eq($$select processed_at, error, attempts, next_retry_at from public.billing_events where razorpay_event_id = 'w1b'$$,
  $$values (null::timestamptz, 'cancel_in_progress'::text, 1, now() + interval '5 minutes')$$, 'and is due again in 5 minutes');
update public.billing_events set attempts = 10, next_retry_at = now() where razorpay_event_id in ('w1b', 'w2b');
select ok(not tests.lc_claimed('w1b'), 'after 10 tries the retry job leaves it');
select public.billing_cancel_failed((:'reqw'::jsonb ->> 'request_id')::uuid);
select ok(tests.lc_claimed('w1b'), 'the request failed: the job takes it again');
select is(tests.lc('w1', 'charged', tests.lc_charge('sub_w1', 1, 'pay_w1b', now() + interval '1 second'), 'w1b'), 'applied', 'and it counts');
select is(tests.lc_state('w1'), 'active/pro/50', 'the renewal is not lost');
select is(tests.lc('w2', 'cancelled', tests.lc_sub('w2'), 'w2c'), 'charge_after_cancel', 'the request is confirmed after 10 tries');
select ok(tests.lc_claimed('w2b'), 'the job takes that event again too');
select is(tests.lc('w2', 'charged', tests.lc_charge('sub_w2', 1, 'pay_w2b', now() + interval '1 second'), 'w2b'), 'charge_after_cancel', 'refund due');
select is(tests.lc_state('w2'), 'cancelled/pro/20', 'the plan keeps its date');

-- Cancelled at Razorpay, no request of ours, and the late charge already moved the date before the cancel's event came.
create or replace function tests.lc_ended(p_label text) returns jsonb language sql as $$
  select tests.lc_sub(p_label, jsonb_build_object('ended_at', now() - interval '1 hour')); $$;
create or replace function tests.lc_late_charge(p_label text, p_more jsonb default '{}') returns jsonb language sql as $$
  select tests.lc_charge('sub_' || p_label, 1, 'pay_' || p_label || 'b', now() - interval '30 minutes', p_more); $$;
select tests.lc_new(l) from unnest(array['o1', 'o2', 'o3', 'o4', 'o5', 'o6', 'o7']) l;
select tests.lc(l, 'charged', tests.lc_charge('sub_' || l, 0, 'pay_' || l || 'a'), l || 'a') from unnest(array['o1', 'o2', 'o4', 'o7']) l;
select is(tests.lc('o1', 'charged', tests.lc_late_charge('o1'), 'o1b'), 'applied', 'late charge first: applied as a renewal');
select is(tests.lc_state('o1'), 'active/pro/50', 'the date moves on');
select is(tests.lc('o1', 'cancelled', tests.lc_ended('o1'), 'o1c'), 'charge_after_cancel', 'then the cancel: refund due');
select is(tests.lc_state('o1'), 'cancelled/pro/20', 'and the date goes back to the period paid in time');
select ok(tests.lc_late('pay_o1b') and not tests.lc_late('pay_o1a'), 'only the late payment is refund due');
select is(tests.lc('o1', 'refund_full', tests.lc_refund('pay_o1b', 'pay_o1b'), 'o1d'), 'refund_full_not_current_payment', 'its refund changes nothing');
select tests.lc('o2', 'cancelled', tests.lc_ended('o2'), 'o2b');
select is(tests.lc('o2', 'charged', tests.lc_late_charge('o2'), 'o2c'), 'charge_after_cancel', 'the other order: refund due');
select is(tests.lc_state('o2'), 'cancelled/pro/20', 'the other order: the same date');
-- Not proven: the date stays and a person looks.
select tests.lc('o3', 'charged', tests.lc_charge('sub_o3', 0, 'pay_o3a', now() - interval '10 days', '{"payment":{"invoice_paid_at":null}}'), 'o3a');
select tests.lc('o3', 'charged', tests.lc_late_charge('o3'), 'o3b');
select is(tests.lc('o3', 'cancelled', tests.lc_ended('o3'), 'o3c'), 'charge_after_cancel_check_date', 'the earlier payment proves nothing: flagged');
select tests.lc('o5', 'charged', tests.lc_late_charge('o5'), 'o5b');
select is(tests.lc('o5', 'cancelled', tests.lc_ended('o5'), 'o5c'), 'charge_after_cancel_check_date', 'no earlier payment: flagged');
select tests.lc('o7', 'charged', tests.lc_late_charge('o7') || jsonb_build_object('period_end', now() + interval '51 days'), 'o7b');
select is(tests.lc('o7', 'cancelled', tests.lc_ended('o7'), 'o7c'), 'charge_after_cancel_check_date', 'the date is not the late payment''s: flagged');
select tests.lc('o4', 'charged', tests.lc_late_charge('o4'), 'o4b');
select is(tests.lc('o4', 'cancelled', tests.lc_sub('o4'), 'o4c'), 'charge_after_cancel_unverified', 'when it was cancelled is not known: flagged');
select ok(not tests.lc_late('pay_o4b'), 'and no payment is called late');
select is((select string_agg(tests.lc_state(l), ' ' order by l) from unnest(array['o3', 'o4', 'o5', 'o7']) l),
  'cancelled/pro/50 cancelled/pro/50 cancelled/pro/50 cancelled/pro/51', 'none of those dates moved');
-- The period paid in time is already over: the plan is Free at once.
select tests.lc('o6', 'charged', tests.lc_charge('sub_o6', -1, 'pay_o6a', now() - interval '40 days'), 'o6a');
select tests.lc('o6', 'charged', tests.lc_charge('sub_o6', 0, 'pay_o6b', now() - interval '30 minutes'), 'o6b');
select is(tests.lc('o6', 'cancelled', tests.lc_ended('o6'), 'o6c'), 'charge_after_cancel', 'the time paid for is over: refund due');
select is(tests.lc_state('o6'), 'cancelled/free/-10', 'and the plan ends');

-- A cancel whose event is older than one already applied. The subscription has ended, so it still counts.
select tests.lc_new(l) from unnest(array['s1', 's2', 's3']) l;
select tests.lc(l, 'charged', tests.lc_charge('sub_' || l, 0, 'pay_' || l), l || 'a') from unnest(array['s1', 's2']) l;
select tests.lc_open('s1');
select is(tests.lc('s1', 'cancelled', tests.lc_sub('s1', jsonb_build_object('event_at', now() - interval '1 minute')), 's1b'), 'applied',
  'an older cancel event the coach asked for: applied');
select is(tests.lc_state('s1'), 'cancelled/pro/20', 'the plan is cancelled');
select is((select status from public.billing_cancel_requests where razorpay_subscription_id = 'sub_s1'), 'confirmed', 'and the request is closed');
select is(tests.lc('s2', 'cancelled', tests.lc_ended('s2') || jsonb_build_object('event_at', now() - interval '1 minute'), 's2b'),
  'applied', 'an older cancel event from Razorpay on a paid plan: applied');
select is(tests.lc_state('s2'), 'cancelled/pro/20', 'the plan is cancelled there too');
select tests.lc('s3', 'authenticated', tests.lc_sub('s3', '{"plan_id":"plan_t_inr_pro_month"}'), 's3a');
select tests.lc_open('s3');
select is(tests.lc('s3', 'cancelled', tests.lc_sub('s3', jsonb_build_object('event_at', now() - interval '1 minute')), 's3b'), 'applied',
  'a chosen plan in the trial, asked for by the coach: applied');
select is((select razorpay_subscription_id from public.workspace_billing where workspace_id = tests.lc_ws('s3')), null, 'and unlinked');

-- Cancelled at Razorpay or in the bank app: no request of ours.
select tests.lc_new('a4');
select tests.lc('a4', 'charged', tests.lc_charge('sub_a4', 0, 'pay_a4a'), 'a4a');
select is(tests.lc('a4', 'charged', tests.lc_charge('sub_a4', 1, 'pay_a4b', now() - interval '30 minutes', '{"mismatch":"refetch_disagrees"}'), 'a4b'),
  'refetch_disagrees', 'setup: the late charge comes before the cancel');
select is(tests.lc('a4', 'cancelled', tests.lc_sub('a4', jsonb_build_object('ended_at', now() - interval '1 hour')), 'a4c'),
  'charge_after_cancel', 'cancelled at Razorpay: that charge is found by its time');
select ok(tests.lc_late('pay_a4b') and not tests.lc_late('pay_a4a'), 'only the late one is refund due');
select is(tests.lc_state('a4'), 'cancelled/pro/20', 'the plan keeps its date');

-- Already Free.
select tests.lc_new('a5');
select tests.lc('a5', 'charged', tests.lc_charge('sub_a5', 0, 'pay_a5a'), 'a5a');
select tests.lc_open('a5');
select tests.lc('a5', 'cancelled', tests.lc_sub('a5'), 'a5b');
update public.workspace_billing set current_period_end = now() - interval '1 day' where workspace_id = tests.lc_ws('a5');
select private.billing_end_cancelled_plans();
select is(tests.lc('a5', 'charged', tests.lc_charge('sub_a5', 1, 'pay_a5b', now() + interval '1 minute'), 'a5c'), 'charge_after_cancel',
  'charged when the plan is already Free: flagged');
select is(tests.lc_state('a5'), 'cancelled/free/-1', 'and it stays Free');

-- Paid before the cancel, event after it ---------------------------------------------------------------------------------
select tests.lc_new('b1');
select tests.lc('b1', 'charged', tests.lc_charge('sub_b1', 0, 'pay_b1a'), 'b1a');
select tests.lc_open('b1');
select tests.lc('b1', 'cancelled', tests.lc_sub('b1'), 'b1b');
select is(tests.lc('b1', 'charged', tests.lc_charge('sub_b1', 1, 'pay_b1b', now() - interval '1 hour'), 'b1c'), 'applied',
  'a renewal paid before the cancel: counts');
select is(tests.lc_state('b1'), 'cancelled/pro/50', 'the date moves to the period it covers, the plan stays cancelled');
select tests.lc_new('b2');
select tests.lc('b2', 'charged', tests.lc_charge('sub_b2', 0, 'pay_b2a'), 'b2a');
select tests.lc_open('b2');
select is(tests.lc('b2', 'charged', tests.lc_charge('sub_b2', 1, 'pay_b2b', now() - interval '1 hour'), 'b2b'), 'applied',
  'paid before the request, event during it: an ordinary renewal, no wait');
select tests.lc('b2', 'cancelled', tests.lc_sub('b2'), 'b2c');
select is(tests.lc_state('b2'), 'cancelled/pro/50', 'the other order ends in the same place');
select tests.lc_new('b3');
select tests.lc('b3', 'charged', tests.lc_charge('sub_b3', 0, 'pay_b3a'), 'b3a');
select tests.lc('b3', 'cancelled', tests.lc_sub('b3'), 'b3b');
select is(tests.lc('b3', 'charged', tests.lc_charge('sub_b3', 1, 'pay_b3b', now() - interval '1 hour'), 'b3c'), 'charge_after_cancel_unverified',
  'the time of the cancel is not known: nothing changes, flagged');
select is(tests.lc('b3', 'charged', tests.lc_charge('sub_b3', 1, 'pay_b3c', now() + interval '1 minute'), 'b3d'), 'charge_after_cancel',
  'but a payment newer than our record of the cancel is certainly after it');
select is(tests.lc_state('b3'), 'cancelled/pro/20', 'the plan keeps its date');
select is(tests.lc('b1', 'charged', tests.lc_charge('sub_b1', 2, 'pay_b1c', now() - interval '1 hour',
  '{"payment":{"invoice_paid_at":null}}'), 'b1d'), 'charge_after_cancel_unverified', 'no invoice time: nothing changes, flagged');
select is(tests.lc('b1', 'charged', tests.lc_charge('sub_b1', 2, 'pay_b1d', now() - interval '1 hour',
  '{"payment":{"period_start":null,"period_end":null}}'), 'b1e'), 'charge_after_cancel_unverified', 'no invoice period: nothing changes, flagged');

-- A chosen plan cancelled in the trial ------------------------------------------------------------------------------------
select tests.lc_new('c1');
select tests.lc('c1', 'authenticated', tests.lc_sub('c1', '{"plan_id":"plan_t_inr_pro_month"}'), 'c1a');
select tests.lc_open('c1');
select is(tests.lc('c1', 'cancelled', tests.lc_sub('c1'), 'c1b'), 'applied', 'trial: the chosen plan is cancelled');
select is(tests.lc('c1', 'authenticated', tests.lc_sub('c1', '{"plan_id":"plan_t_inr_pro_month"}'), 'c1c'), 'stale',
  'a late "approved" event does not bring it back');
select is(tests.lc('c1', 'charged', tests.lc_charge('sub_c1', 0, 'pay_c1a', now() + interval '1 minute'), 'c1d'), 'charge_after_cancel',
  'a late charge on it: refund due');
select is((select (status, razorpay_subscription_id)::text from public.workspace_billing where workspace_id = tests.lc_ws('c1')), '(trialing,)',
  'the trial is untouched and nothing is linked');
select is(tests.lc('c1', 'charged', tests.lc_charge('sub_c1', 0, 'pay_c1b', now() - interval '1 minute'), 'c1e'), 'applied',
  'a first charge paid before the cancel: counts');
select is(tests.lc_state('c1'), 'cancelled/pro/20', 'as paid time on a cancelled plan');

-- One refund, one payment -------------------------------------------------------------------------------------------------
select tests.lc_new('r1');
select tests.lc('r1', 'charged', tests.lc_charge('sub_r1', 0, 'pay_r1a'), 'r1a');
select tests.lc('r1', 'charged', tests.lc_charge('sub_r1', 1, 'pay_r1b', now()), 'r1b');
select is(tests.lc('r1', 'refund_full', tests.lc_refund('pay_r1a', 'pay_r1a'), 'r1c'), 'refund_full_not_current_payment', 'an older payment: recorded only');
select is(tests.lc('r1', 'refund_full', tests.lc_refund('pay_r1b', 'pay_r1b'), 'r1d'), 'refund_full', 'the latest payment: the plan ends');
select is(tests.lc_state('r1'), 'lapsed/free/50', 'lapsed');

-- Things we can't prove, marks and partial refunds. Each on its own coach with one payment.
select tests.lc_new(l) from unnest(array['u1', 'u2', 'u3', 'm1', 'm2', 'm3']) l;
select tests.lc(l, 'charged', tests.lc_charge('sub_' || l, 0, 'pay_' || l), l || 'a') from unnest(array['u1', 'm1', 'm2', 'm3']) l;
select is(tests.lc('u1', 'refund_full', '{"payment":{"id":"pay_u1"}}', 'u1b'), 'refund_full_unverified', 'the invoices were not read: flagged only');
select tests.lc('u2', 'charged', tests.lc_charge('sub_u2', 0, 'pay_u2', now(), '{"payment":{"period_start":null,"period_end":null}}'), 'u2a');
select is(tests.lc('u2', 'refund_full', tests.lc_refund('pay_u2', 'pay_u2'), 'u2b'), 'refund_full_unverified', 'a payment without a period (saved before): flagged only');
select tests.lc('u3', 'charged', tests.lc_charge('sub_u3', 0, 'pay_u3', now(), '{"payment":{"amount_minor":500}}'), 'u3a');
select is(tests.lc('u3', 'refund_full', tests.lc_refund('pay_u3', 'pay_u3'), 'u3b'), 'refund_full_unverified', 'not the plan price (a card check): flagged only');
update public.billing_payments set refund_mark = 'our_mistake' where razorpay_payment_id = 'pay_m1';
select is(tests.lc('m1', 'refund_full', tests.lc_refund('pay_m1', 'pay_m1'), 'm1b'), 'refund_full_not_current_payment', 'marked as our mistake: recorded only');
select is(tests.lc('m2', 'refund_partial', tests.lc_refund('pay_m2', 'pay_m2'), 'm2b'), 'applied', 'a partial refund without a mark: nothing');
update public.billing_payments set refund_mark = 'ends_plan' where razorpay_payment_id = 'pay_m3';
select is(tests.lc('m3', 'refund_partial', tests.lc_refund('pay_m3', 'pay_m3'), 'm3b'), 'refund_partial', 'a partial refund with the mark: the plan ends');
select is((select string_agg(tests.lc_state(l), ' ' order by l) from unnest(array['m1', 'm2', 'm3', 'u1', 'u2', 'u3']) l),
  'active/pro/20 active/pro/20 lapsed/free/20 active/pro/20 active/pro/20 active/pro/20', 'only the marked partial refund ended a plan');
select is((select status from public.billing_payments where razorpay_payment_id = 'pay_m3'), 'captured', 'a partial refund is not saved as a full one');

select * from finish();
rollback;
