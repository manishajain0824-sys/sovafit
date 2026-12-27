-- 20261224239000_billing_one_subscription.sql: no new checkout while an old subscription may still charge, and what the
-- workspace owner can read about it (my_billing -> payments).
begin;
select plan(53);

-- Helpers -------------------------------------------------------------------------------------------------------------
create or replace function tests.os_new(p_label text) returns uuid language plpgsql as $$
declare v uuid := tests.create_workspace('OS ' || p_label, tests.create_user('os-' || p_label || '@t.local', 'OS ' || p_label));
begin
  update public.workspace_billing set market = 'inr', signup_ip_country = 'IN' where workspace_id = v;
  return v;
end; $$;
create or replace function tests.os_ws(p_label text) returns uuid language sql as $$
  select id from public.workspaces where name = 'OS ' || p_label; $$;
create or replace function tests.os_user(p_label text) returns uuid language sql as $$
  select id from auth.users where email = 'os-' || p_label || '@t.local'; $$;
create or replace function tests.os_prepare(p_label text, p_tier public.billing_tier default 'pro') returns jsonb language sql as $$
  select public.billing_checkout_prepare(tests.os_ws(p_label), tests.os_user(p_label), p_tier, 'month'); $$;
create or replace function tests.os_record(p_label text, p_sub text, p_tier public.billing_tier default 'pro') returns text language sql as $$
  select case when public.billing_checkout_record(tests.os_ws(p_label), tests.os_user(p_label), p_sub, p_tier, 'month', 'test-1',
    case when p_tier = 'pro' then 199900 else 149900 end, 'INR', private.billing_checkout_start(tests.os_ws(p_label), p_tier)) is not null then 'recorded' end; $$;
create or replace function tests.os(p_label text, p_intent text, p_facts jsonb, p_event text) returns text language plpgsql as $$
declare r jsonb;
begin
  insert into public.billing_events (razorpay_event_id, event_type, payload)
  values (p_event, 'test.' || p_intent, '{}') on conflict (razorpay_event_id) do nothing;
  r := public.billing_apply(tests.os_ws(p_label), p_intent, p_facts, p_event);
  -- Not 'ok': a select that only prints it would count as a test (TAP).
  return coalesce(r ->> 'flag', r ->> 'reason', 'applied');
end; $$;
create or replace function tests.os_end(p_label text, p_sub text, p_event text, p_at timestamptz default null) returns text language sql as $$
  select tests.os(p_label, 'cancelled', jsonb_build_object('subscription_id', p_sub, 'plan_id', 'plan_os_pro', 'event_at', now(),
    'ended_at', p_at), p_event); $$;
create or replace function tests.os_pay(p_label text, p_sub text) returns text language sql as $$
  select tests.os(p_label, 'charged', jsonb_build_object('subscription_id', p_sub, 'plan_id', 'plan_os_pro', 'event_at', now(),
    'period_end', now() + interval '20 days', 'payment', jsonb_build_object('id', 'pay_' || p_sub, 'amount_minor', 199900,
      'currency', 'INR', 'status', 'captured', 'method', 'card', 'card_issuer_country', 'IN', 'paid_at', now() - interval '10 days',
      'invoice_paid_at', now() - interval '10 days', 'period_start', now() - interval '10 days', 'period_end', now() + interval '20 days')),
    p_sub || '_paid'); $$;
create or replace function tests.os_cancel(p_label text) returns uuid language sql as $$
  select (public.billing_cancel_open(tests.os_ws(p_label), tests.os_user(p_label)) ->> 'request_id')::uuid; $$;
-- my_billing's payments, as the signed-in person.
create or replace function tests.os_read(p_label text, p_user uuid) returns jsonb language plpgsql as $$
declare r jsonb; v_ws uuid := tests.os_ws(p_label);
begin
  perform tests.act_as(p_user);
  r := public.my_billing(v_ws);
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return r -> 'payments';
end; $$;
create or replace function tests.os_see(p_label text) returns text language sql as $$
  select concat_ws(' ', r ->> 'cancel_request', case when (r ->> 'may_still_charge')::boolean then 'may-charge' else 'safe' end,
    coalesce(r ->> 'new_plan_blocked', 'can-buy')) from tests.os_read(p_label, tests.os_user(p_label)) r; $$;

update public.app_config set billing_enabled = true, billing_cancel_enabled = true, billing_checkout_enabled = true;
insert into public.billing_consent_versions (id, sentence) values ('test-1', 'Test words only.');
update public.billing_tiers set razorpay_plan_id = 'plan_os_' || code where market = 'inr' and interval = 'month' and price_book = 1;

-- Their own unapproved try ----------------------------------------------------------------------------------------------
select tests.os_new('a');
select is(tests.os_see('a'), 'none safe can-buy', 'nothing yet');
select is(tests.os_prepare('a') -> 'unapproved_subscription_ids', '[]'::jsonb, 'first checkout: nothing to end');
select is(tests.os_record('a', 'sub_a1'), 'recorded', 'recorded');
select is(tests.os_see('a'), 'none safe can-buy', 'the window was closed: not blocked by their own try');
select is(tests.os_prepare('a') ->> 'reuse_subscription_id', 'sub_a1', 'the same plan again: reused');
select is(tests.os_prepare('a', 'solo') ->> 'reuse_subscription_id', null, 'another plan: not reused');
select is(tests.os_prepare('a', 'solo') -> 'unapproved_subscription_ids', '["sub_a1"]'::jsonb, 'but handed over to be ended first');
select throws_ok($$select tests.os_record('a', 'sub_a2', 'solo')$$, '55000', 'old_checkout_not_ended', 'not ended: the new one is refused');
select is((select count(*)::int from public.billing_checkout_attempts where razorpay_subscription_id = 'sub_a2'), 0, 'and not saved');
select is((select status from public.billing_checkout_attempts where razorpay_subscription_id = 'sub_a1'), 'created', 'and the old one is untouched');
select is(tests.os_record('a', 'sub_a1'), 'recorded', 'the same one opened again: allowed');
select tests.os_end('a', 'sub_a1', 'a1_end');
select is(tests.os_see('a'), 'none safe can-buy', 'a try that ended is not shown as a cancelled plan');
select is(tests.os_prepare('a') ->> 'reuse_subscription_id', null, 'one that ended is never reused');
select throws_ok($$select tests.os_record('a', 'sub_a1')$$, '55000', 'checkout_changed', 'nor opened again');
select is(tests.os_record('a', 'sub_a2', 'solo'), 'recorded', 'ended: the new one is recorded');
-- Too old to reuse.
update public.billing_checkout_attempts set created_at = now() - interval '25 hours' where razorpay_subscription_id = 'sub_a2';
select is(tests.os_prepare('a', 'solo') ->> 'reuse_subscription_id', null, 'too old: not reused');
select is(tests.os_prepare('a', 'solo') -> 'unapproved_subscription_ids', '["sub_a2"]'::jsonb, 'too old: ended first, however old');

-- Two checkouts at the same moment: both were prepared before either was recorded -----------------------------------------
select tests.os_new('b');
select is(tests.os_prepare('b') -> 'unapproved_subscription_ids', '[]'::jsonb, 'tab 1 may start');
select is(tests.os_prepare('b', 'solo') -> 'unapproved_subscription_ids', '[]'::jsonb, 'tab 2 may start');
select is(tests.os_record('b', 'sub_b1'), 'recorded', 'the first is recorded');
select throws_ok($$select tests.os_record('b', 'sub_b2', 'solo')$$, '55000', 'old_checkout_not_ended', 'the second is refused');
select throws_ok($$select tests.os_record('b', 'sub_b3')$$, '55000', 'old_checkout_not_ended', 'also for the same plan');
select ok((select prosrc ~ 'for update' from pg_proc where oid = 'private.billing_checkout_tier(uuid, uuid, public.billing_tier, public.billing_interval)'::regprocedure),
  'both go through the lock on the billing row');

-- Ever approved, charged or halted: the coach must cancel it ----------------------------------------------------------------
update public.billing_checkout_attempts set status = 'authenticated' where razorpay_subscription_id = 'sub_b1';
select throws_ok($$select tests.os_prepare('b')$$, '55000', 'old_plan_not_ended', 'approved: refused, never ended silently');
update public.billing_checkout_attempts set status = 'abandoned' where razorpay_subscription_id = 'sub_b1';
select throws_ok($$select tests.os_prepare('b')$$, '55000', 'old_plan_not_ended', 'given up here, not proven at Razorpay: refused');
select is(tests.os_see('b'), 'none may-charge old_plan_not_ended', 'and the owner sees why');
update public.billing_checkout_attempts set status = 'superseded' where razorpay_subscription_id = 'sub_b1';
insert into public.billing_payments (workspace_id, razorpay_payment_id, razorpay_subscription_id, amount_minor, currency, status)
values (tests.os_ws('b'), 'pay_b1', 'sub_b1', 199900, 'INR', 'captured');
select throws_ok($$select tests.os_prepare('b')$$, '55000', 'old_plan_not_ended', 'one with a payment is never "unapproved"');

-- The whole road: paid, asked, failed for good, refused, asked again, ended ---------------------------------------------------
select tests.os_new('p');
select tests.os_record('p', 'sub_p');
select tests.os_pay('p', 'sub_p');
select is(tests.os_see('p'), 'none may-charge already_subscribed', 'a running plan');
select tests.os_cancel('p') as req \gset
select is(tests.os_see('p'), 'open may-charge already_subscribed', 'asked just now: open');
update public.billing_cancel_requests set requested_at = now() - interval '3 minutes' where id = :'req';
select is(tests.os_see('p'), 'unconfirmed may-charge already_subscribed', 'no proof after a while: unconfirmed');
select tests.os('p', 'halted', jsonb_build_object('subscription_id', 'sub_p', 'plan_id', 'plan_os_pro', 'event_at', now()), 'p_halt');
select is(tests.os_see('p'), 'unconfirmed may-charge old_plan_not_ended', 'the plan is over, the old subscription is not');
select throws_ok($$select tests.os_prepare('p')$$, '55000', 'old_plan_not_ended', 'and a new plan is refused');
select public.billing_cancel_failed(:'req', 'still halted at Razorpay');
select is(tests.os_see('p'), 'failed may-charge old_plan_not_ended', 'refused: failed');
select ok(tests.os_read('p', tests.os_user('p'))::text !~ 'halted|sub_p|Razorpay', 'no reason text and no id reaches the owner');
select is((tests.os_read('p', tests.os_user('p')) ->> 'cancel_requested_at')::timestamptz, now() - interval '3 minutes', 'when they asked');
select tests.os_cancel('p');
select is(tests.os_see('p'), 'open may-charge old_plan_not_ended', 'asked again: the old failure is gone');
select is(tests.os_read('p', tests.os_user('p')) ->> 'payments_stopped_at', null, 'no date while nothing is proven');
select tests.os_end('p', 'sub_p', 'p_end', now() - interval '1 hour');
select is(tests.os_see('p'), 'confirmed safe can-buy', 'confirmed: the failure stays gone, a new plan is possible');
select is((tests.os_read('p', tests.os_user('p')) ->> 'payments_stopped_at')::timestamptz, now() - interval '1 hour', 'the date is Razorpay''s, not when they asked');
select is(tests.os_prepare('p') -> 'unapproved_subscription_ids', '[]'::jsonb, 'checkout allowed again');

-- No date from Razorpay: unknown, not a guess ------------------------------------------------------------------------------------
select tests.os_new('q');
select tests.os_record('q', 'sub_q');
select tests.os_pay('q', 'sub_q');
select tests.os_cancel('q');
select tests.os_end('q', 'sub_q', 'q_end');
select is(tests.os_see('q'), 'confirmed safe already_subscribed', 'cancelled with paid time left: no second purchase');
select is(tests.os_read('q', tests.os_user('q')) ->> 'payments_stopped_at', null, 'no time from Razorpay: null');
select tests.os_end('q', 'sub_q', 'q_end2', now() + interval '1 day');
select is(tests.os_read('q', tests.os_user('q')) ->> 'payments_stopped_at', null, 'a time in the future is not used');
select tests.os_end('q', 'sub_q', 'q_end3', now() - interval '2 hours');
select is((tests.os_read('q', tests.os_user('q')) ->> 'payments_stopped_at')::timestamptz, now() - interval '2 hours', 'a later answer fills it in');
-- Another subscription's end does not hide a failure that still matters.
select tests.os_new('r');
select tests.os_record('r', 'sub_r');
select tests.os_pay('r', 'sub_r');
select tests.os('r', 'halted', jsonb_build_object('subscription_id', 'sub_r', 'plan_id', 'plan_os_pro', 'event_at', now()), 'r_halt');
select public.billing_cancel_failed(tests.os_cancel('r'), 'still halted at Razorpay');
insert into public.billing_checkout_attempts (workspace_id, razorpay_subscription_id, tier_code, interval, market)
values (tests.os_ws('r'), 'sub_r2', 'pro', 'month', 'inr');
select tests.os_end('r', 'sub_r2', 'r2_end');
select is(tests.os_see('r'), 'failed may-charge old_plan_not_ended', 'only the end of the same subscription clears the failure');
update public.workspace_billing set status = 'comped' where workspace_id = tests.os_ws('r');
select is(tests.os_see('r'), 'failed may-charge comped', 'comped: still told that it may charge');

-- Only the owner --------------------------------------------------------------------------------------------------------------------
select tests.create_user('os-staff@t.local', 'OS Staff') as staff \gset
insert into public.workspace_members (workspace_id, user_id, role) values (tests.os_ws('p'), :'staff', 'staff');
select tests.create_user('os-client@t.local', 'OS Client') as client \gset
insert into public.workspace_members (workspace_id, user_id, role) values (tests.os_ws('p'), :'client', 'client');
select is(tests.os_read('p', :'staff'), 'null'::jsonb, 'staff: nothing');
select throws_ok(format('select tests.os_read(%L, %L)', 'p', :'client'), '42501', null, 'a client: refused');
select throws_ok($$select tests.os_read('p', tests.os_user('q'))$$, '42501', null, 'another workspace''s owner: refused');
select is((select count(*)::int from unnest(array['anon', 'authenticated', 'service_role']) r, unnest(array['private.billing_owner_payments(uuid)',
  'private.billing_checkout_blocked(uuid)', 'private.billing_unapproved_checkouts(uuid)',
  'private.billing_checkout_tier(uuid, uuid, public.billing_tier, public.billing_interval)']) f where has_function_privilege(r, f, 'execute')), 0,
  'the helpers: nobody');
select ok(not has_function_privilege('anon', 'public.my_billing(uuid)', 'execute') and not has_function_privilege('authenticated',
  'public.billing_apply(uuid, text, jsonb, text)', 'execute') and has_function_privilege('service_role', 'public.billing_apply(uuid, text, jsonb, text)', 'execute'),
  'the replaced functions keep their rights');
select is((select count(*)::int from pg_proc where oid in ('private.billing_owner_payments(uuid)'::regprocedure,
  'private.billing_checkout_blocked(uuid)'::regprocedure, 'private.billing_unapproved_checkouts(uuid)'::regprocedure,
  'public.my_billing(uuid)'::regprocedure, 'public.billing_apply(uuid, text, jsonb, text)'::regprocedure)
  and prosecdef and 'search_path=""' = any (proconfig)), 5, 'every function: empty search_path');
select throws_ok(format($$insert into public.billing_cancel_requests (workspace_id, razorpay_subscription_id, source, ended_at)
  values (%L, 'sub_z', 'owner', now())$$, tests.os_ws('a')), '23514', null, 'an end time only on a confirmed request');

select * from finish();
rollback;
