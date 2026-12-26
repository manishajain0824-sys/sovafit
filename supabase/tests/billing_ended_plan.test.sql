-- 20261224240000_billing_ended_plan.sql: the ended plan the owner sees (name, when, why), payments that stopped without
-- their request, and the daily check's turns for a subscription without a checkout.
begin;
select plan(46);

-- Helpers -------------------------------------------------------------------------------------------------------------
create or replace function tests.ep_new(p_label text) returns uuid language plpgsql as $$
declare v uuid := tests.create_workspace('EP ' || p_label, tests.create_user('ep-' || p_label || '@t.local', 'EP ' || p_label));
begin
  update public.workspace_billing set market = 'inr', signup_ip_country = 'IN' where workspace_id = v;
  return v;
end; $$;
create or replace function tests.ep_ws(p_label text) returns uuid language sql as $$
  select id from public.workspaces where name = 'EP ' || p_label; $$;
create or replace function tests.ep_user(p_label text) returns uuid language sql as $$
  select id from auth.users where email = 'ep-' || p_label || '@t.local'; $$;
create or replace function tests.ep_prepare(p_label text, p_tier public.billing_tier default 'pro') returns jsonb language sql as $$
  select public.billing_checkout_prepare(tests.ep_ws(p_label), tests.ep_user(p_label), p_tier, 'month'); $$;
create or replace function tests.ep_record(p_label text, p_sub text, p_tier public.billing_tier default 'pro') returns text language sql as $$
  select case when public.billing_checkout_record(tests.ep_ws(p_label), tests.ep_user(p_label), p_sub, p_tier, 'month', 'test-1',
    case when p_tier = 'pro' then 199900 else 149900 end, 'INR', private.billing_checkout_start(tests.ep_ws(p_label), p_tier)) is not null then 'recorded' end; $$;
create or replace function tests.ep(p_label text, p_intent text, p_facts jsonb, p_event text) returns text language plpgsql as $$
declare r jsonb;
begin
  insert into public.billing_events (razorpay_event_id, event_type, payload)
  values (p_event, 'test.' || p_intent, '{}') on conflict (razorpay_event_id) do nothing;
  r := public.billing_apply(tests.ep_ws(p_label), p_intent, p_facts, p_event);
  -- Not 'ok': a select that only prints it would count as a test (TAP).
  return coalesce(r ->> 'flag', r ->> 'reason', 'applied');
end; $$;
create or replace function tests.ep_end(p_label text, p_sub text, p_event text, p_at timestamptz default null) returns text language sql as $$
  select tests.ep(p_label, 'cancelled', jsonb_build_object('subscription_id', p_sub, 'plan_id', 'plan_ep_pro', 'event_at', now(),
    'ended_at', p_at), p_event); $$;
create or replace function tests.ep_pay(p_label text, p_sub text) returns text language sql as $$
  select tests.ep(p_label, 'charged', jsonb_build_object('subscription_id', p_sub, 'plan_id', 'plan_ep_pro', 'event_at', now(),
    'period_end', now() + interval '20 days', 'payment', jsonb_build_object('id', 'pay_' || p_sub, 'amount_minor', 199900,
      'currency', 'INR', 'status', 'captured', 'method', 'card', 'card_issuer_country', 'IN', 'paid_at', now() - interval '10 days',
      'invoice_paid_at', now() - interval '10 days', 'period_start', now() - interval '10 days', 'period_end', now() + interval '20 days')),
    p_sub || '_paid'); $$;
create or replace function tests.ep_cancel(p_label text) returns uuid language sql as $$
  select (public.billing_cancel_open(tests.ep_ws(p_label), tests.ep_user(p_label)) ->> 'request_id')::uuid; $$;
-- my_billing's payments, as the signed-in person.
create or replace function tests.ep_read(p_label text, p_user uuid) returns jsonb language plpgsql as $$
declare r jsonb; v_ws uuid := tests.ep_ws(p_label);
begin
  perform tests.act_as(p_user);
  r := public.my_billing(v_ws);
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return r -> 'payments';
end; $$;
create or replace function tests.ep_see(p_label text) returns text language sql as $$
  select concat_ws(' ', r ->> 'cancel_request', case when (r ->> 'may_still_charge')::boolean then 'may-charge' else 'safe' end,
    coalesce(r ->> 'new_plan_blocked', 'can-buy')) from tests.ep_read(p_label, tests.ep_user(p_label)) r; $$;

update public.app_config set billing_enabled = true, billing_cancel_enabled = true, billing_checkout_enabled = true;
insert into public.billing_consent_versions (id, sentence) values ('test-1', 'Test words only.');
update public.billing_tiers set razorpay_plan_id = 'plan_ep_' || code where market = 'inr' and interval = 'month' and price_book = 1;

-- ended_plan as the owner reads it: tier, reason and whether it ended just now.
create or replace function tests.ep_ended(p_label text) returns text language sql as $$
  select case when e is null then 'none' else concat_ws(' ', e ->> 'tier', coalesce(e ->> 'reason', 'unknown'),
    case when (e ->> 'ended_at')::timestamptz = now() then 'now' else 'earlier' end) end
  from (select nullif(tests.ep_read(p_label, tests.ep_user(p_label)) -> 'ended_plan', 'null'::jsonb) as e) x; $$;
-- A paid Pro plan.
create or replace function tests.ep_paid(p_label text) returns void language plpgsql as $$
begin
  perform tests.ep_new(p_label);
  perform tests.ep_record(p_label, 'sub_' || p_label);
  perform tests.ep_pay(p_label, 'sub_' || p_label);
end; $$;
create or replace function tests.ep_halt(p_label text) returns text language sql as $$
  select tests.ep(p_label, 'halted', jsonb_build_object('subscription_id', 'sub_' || p_label, 'plan_id', 'plan_ep_pro', 'event_at', now()), p_label || '_halt'); $$;
create or replace function tests.ep_back(p_label text, p_intent text) returns text language sql as $$
  select tests.ep(p_label, p_intent, jsonb_build_object('event_at', now(), 'payment', jsonb_build_object('id', 'pay_sub_' || p_label),
    'period_payment_ids', jsonb_build_array('pay_sub_' || p_label)), p_label || '_back'); $$;

-- Why it ended --------------------------------------------------------------------------------------------------------------
select tests.ep_paid('f');
select is(tests.ep_ended('f'), 'none', 'a running plan has not ended');
select tests.ep('f', 'pending', jsonb_build_object('subscription_id', 'sub_f', 'plan_id', 'plan_ep_pro', 'event_at', now()), 'f_pending');
select is(tests.ep_ended('f'), 'none', 'nor while a payment is being tried again');
select tests.ep_halt('f');
select is(tests.ep_ended('f'), 'pro payments_failed now', 'payment failed for good: the name, when it stopped here and why');
select is(tests.ep_see('f'), 'none may-charge old_plan_not_ended', 'stop-1: may still charge, no picker');
select is(tests.ep_read('f', tests.ep_user('f')) ->> 'payments_stopped_at', null, 'the plan''s end is not the payments'' end');

select tests.ep_paid('g');
select tests.ep_back('g', 'refund_full');
select is((select status::text from public.workspace_billing where workspace_id = tests.ep_ws('g')), 'lapsed', 'setup: a refund ended the plan');
select is(tests.ep_ended('g'), 'pro refunded now', 'a refund is not a failed payment');
select tests.ep_halt('g');
select is(tests.ep_ended('g'), 'pro refunded now', 'and stays one when the payments fail later');

select tests.ep_paid('h');
select tests.ep_back('h', 'dispute_lost');
select is(tests.ep_ended('h'), 'pro other now', 'a lost dispute: other');

select tests.ep_paid('i');
select tests.ep_halt('i');
select tests.ep_back('i', 'refund_full');
select is(tests.ep_ended('i'), 'pro payments_failed now', 'a refund after the plan ended does not change why it ended');

-- Cancelled with paid time left: ended when that time ran out, not when the hourly job ran.
select tests.ep_paid('j');
select tests.ep_end('j', 'sub_j', 'j_end', now());
select is(tests.ep_ended('j'), 'none', 'cancelled, paid time left: not ended yet');
update public.workspace_billing set current_period_end = now() - interval '40 minutes' where workspace_id = tests.ep_ws('j');
select private.billing_end_cancelled_plans();
select is(tests.ep_ended('j'), 'pro other earlier', 'cancelled: other');
select is((tests.ep_read('j', tests.ep_user('j')) -> 'ended_plan' ->> 'ended_at')::timestamptz, now() - interval '40 minutes', 'the end of the paid time');

-- When it is not shown ----------------------------------------------------------------------------------------------------------
update public.workspace_billing set status = 'comped' where workspace_id = tests.ep_ws('i');
select is(tests.ep_ended('i'), 'none', 'comped: no ended plan');
update public.workspace_billing set tier_code = 'pro' where workspace_id = tests.ep_ws('i');
update public.workspace_billing set status = 'free', tier_code = 'free' where workspace_id = tests.ep_ws('i');
select is((select plan_ended_tier::text from public.workspace_billing where workspace_id = tests.ep_ws('i')), null, 'a comp that ends is not a paid plan that ended');
update public.workspace_billing set status = 'active', tier_code = 'solo', interval = 'month' where workspace_id = tests.ep_ws('j');
select is((select num_nulls(plan_ended_tier, plan_ended_at, plan_ended_reason) from public.workspace_billing where workspace_id = tests.ep_ws('j')), 3, 'a new plan clears the old one');
select tests.ep_new('k');
update public.workspace_billing set status = 'lapsed' where workspace_id = tests.ep_ws('k');
select is(tests.ep_ended('k'), 'none', 'ended before we kept it: unknown, not a guess');
select throws_ok($$update public.workspace_billing set plan_ended_reason = 'other' where workspace_id = tests.ep_ws('k')$$, '23514', null, 'a reason only with an ended plan');

-- Failed or not confirmed ---------------------------------------------------------------------------------------------------------
select tests.ep_cancel('f') as req \gset
update public.billing_cancel_requests set requested_at = now() - interval '2 days' where id = :'req';
select is(tests.ep_see('f'), 'unconfirmed may-charge old_plan_not_ended', 'wait-2: no clear answer, however long: unconfirmed, never failed');
select public.billing_cancel_failed(:'req', 'still halted at Razorpay');
select is(tests.ep_see('f'), 'failed may-charge old_plan_not_ended', 'stop-5: Razorpay still had it after the request');
select is(tests.ep_ended('f'), 'pro payments_failed now', 'the ended plan stays the same');
select tests.ep_paid('w');
select tests.ep_cancel('w') as reqw \gset
update public.billing_cancel_requests set requested_at = now() - interval '2 days' where id = :'reqw';
select is(tests.ep_see('w'), 'unconfirmed may-charge already_subscribed', 'wait-1: a running plan, no clear answer');
select public.billing_cancel_failed(:'reqw', 'still active at Razorpay');
select is(tests.ep_see('w'), 'failed may-charge already_subscribed', 'wait-3: a running plan, still there after the request');

-- Stopped, date unknown: not the same as not known to be stopped -----------------------------------------------------------------------
select tests.ep_cancel('f');
select tests.ep_end('f', 'sub_f', 'f_end');
select is(tests.ep_see('f'), 'confirmed safe can-buy', 'stop-6, asked by the owner: stopped');
select is(tests.ep_read('f', tests.ep_user('f')) -> 'payments_stopped_at', 'null'::jsonb, 'and the date is unknown');
select tests.ep_end('g', 'sub_g', 'g_end');
select is(tests.ep_see('g'), 'confirmed safe can-buy', 'stop-6, halted, then ended at Razorpay without a request: stopped');
select is(tests.ep_read('g', tests.ep_user('g')) -> 'payments_stopped_at', 'null'::jsonb, 'and the date is unknown');
select tests.ep_paid('m');
select tests.ep_end('m', 'sub_m', 'm_end');
update public.workspace_billing set current_period_end = now() - interval '1 minute' where workspace_id = tests.ep_ws('m');
select private.billing_end_cancelled_plans();
select is(tests.ep_see('m'), 'confirmed safe can-buy', 'stop-6, cancelled by hand at Razorpay: stopped');
select is(tests.ep_read('m', tests.ep_user('m')) -> 'payments_stopped_at', 'null'::jsonb, 'and the date is unknown');
-- Approved during the trial, never charged, released when the payment failed, then ended by hand.
select tests.ep_new('t');
select tests.ep_record('t', 'sub_t', 'solo');
select tests.ep('t', 'authenticated', jsonb_build_object('subscription_id', 'sub_t', 'plan_id', 'plan_ep_solo', 'event_at', now()), 't_auth');
select tests.ep_halt('t');
select is(tests.ep_see('t'), 'none may-charge old_plan_not_ended', 'approved, then given up here: may still charge');
select tests.ep_end('t', 'sub_t', 't_end');
select is(tests.ep_see('t'), 'confirmed safe can-buy', 'ended by hand: stopped');
select is(tests.ep_ended('t'), 'none', 'and no plan ended: it never ran');

-- Only the owner ---------------------------------------------------------------------------------------------------------------------------
select tests.create_user('ep-staff@t.local', 'EP Staff') as staff \gset
insert into public.workspace_members (workspace_id, user_id, role) values (tests.ep_ws('g'), :'staff', 'staff');
select tests.create_user('ep-client@t.local', 'EP Client') as client \gset
insert into public.workspace_members (workspace_id, user_id, role) values (tests.ep_ws('g'), :'client', 'client');
select is(tests.ep_ended('g'), 'pro refunded now', 'the owner reads it');
select is(tests.ep_read('g', :'staff'), 'null'::jsonb, 'staff: nothing');
select throws_ok(format('select tests.ep_read(%L, %L)', 'g', :'client'), '42501', null, 'a client: refused');
select throws_ok($$select tests.ep_read('g', tests.ep_user('f'))$$, '42501', null, 'another coach: refused');
select is((select count(*)::int from unnest(array['anon', 'authenticated']) r, unnest(array['plan_ended_tier', 'plan_ended_at', 'plan_ended_reason']) c
  where has_column_privilege(r, 'public.workspace_billing', c, 'select')), 0, 'nor straight from the table');

-- The daily check: a subscription without a checkout waits its turn too ----------------------------------------------------------------------
select tests.ep_new('x');
update public.workspace_billing set status = 'lapsed', razorpay_subscription_id = 'sub_x1', replacement_subscription_id = 'sub_x2' where workspace_id = tests.ep_ws('x');
select tests.ep_new('y');
update public.workspace_billing set status = 'lapsed', razorpay_subscription_id = 'sub_y1' where workspace_id = tests.ep_ws('y');
select tests.ep_new('z');
insert into public.billing_checkout_attempts (workspace_id, razorpay_subscription_id, tier_code, interval, market, created_at, checked_at)
values (tests.ep_ws('z'), 'sub_z1', 'pro', 'month', 'inr', now() - interval '9 days', now() - interval '9 days');
-- Everything else in the database was read today.
update public.billing_checkout_attempts set checked_at = now() where razorpay_subscription_id <> 'sub_z1';
create temp table ep_turns (n integer generated always as identity, sub text);
insert into ep_turns (sub) select subscription_id from public.claim_billing_unended(1);
insert into ep_turns (sub) select subscription_id from public.claim_billing_unended(1);
insert into ep_turns (sub) select subscription_id from public.claim_billing_unended(1);
insert into ep_turns (sub) select subscription_id from public.claim_billing_unended(1);
select results_eq('select sub from ep_turns order by n', $$values ('sub_x1'::text), ('sub_x2'), ('sub_y1'), ('sub_z1')$$,
  'one a day: each gets its turn, also behind three without a checkout');
select is((select count(*)::int from private.billing_subscription_checks where checked_at = now()), 3, 'their check is saved');
update private.billing_subscription_checks set checked_at = now() - interval '5 days' where subscription_id = 'sub_x2';
select results_eq('select subscription_id from public.claim_billing_unended(1)', $$values ('sub_x2'::text)$$, 'then the one read longest ago');
select is((select checked_at from private.billing_subscription_checks where subscription_id = 'sub_x2'), now(), 'and saved again');

-- Rights ------------------------------------------------------------------------------------------------------------------------------------
select is((select count(*)::int from unnest(array['anon', 'authenticated', 'service_role']) r
  where has_table_privilege(r, 'private.billing_subscription_checks', 'select, insert, update, delete')), 0, 'the check times: nobody');
select ok((select relrowsecurity from pg_class where oid = 'private.billing_subscription_checks'::regclass), 'and row level security is on');
select is((select count(*)::int from unnest(array['anon', 'authenticated']) r, unnest(array['private.billing_plan_ended()', 'private.billing_owner_payments(uuid)',
  'private.admin_delete_coach_blocker(uuid, uuid)', 'public.billing_apply(uuid, text, jsonb, text)', 'public.claim_billing_unended(integer)']) f
  where has_function_privilege(r, f, 'execute')), 0, 'users can call none of the functions');
select ok(has_function_privilege('service_role', 'public.billing_apply(uuid, text, jsonb, text)', 'execute')
  and has_function_privilege('service_role', 'public.claim_billing_unended(integer)', 'execute'), 'the service role keeps its two');
select is((select count(*)::int from pg_proc where oid in ('private.billing_plan_ended()'::regprocedure, 'private.billing_owner_payments(uuid)'::regprocedure,
  'private.admin_delete_coach_blocker(uuid, uuid)'::regprocedure, 'public.billing_apply(uuid, text, jsonb, text)'::regprocedure,
  'public.claim_billing_unended(integer)'::regprocedure) and prosecdef and 'search_path=""' = any (proconfig)), 5, 'every function: empty search_path');

select * from finish();
rollback;
