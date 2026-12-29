-- 20261224241000_billing_page_facts.sql: the day the owner cancelled and the plan behind the cancel buttons, owner only.
begin;
select plan(24);

-- Helpers -------------------------------------------------------------------------------------------------------------
create or replace function tests.pf_ws(p_label text) returns uuid language sql as $$
  select id from public.workspaces where name = 'PF ' || p_label; $$;
create or replace function tests.pf_user(p_label text) returns uuid language sql as $$
  select id from auth.users where email = 'pf-' || p_label || '@t.local'; $$;
create or replace function tests.pf_new(p_label text) returns void language plpgsql as $$
declare v uuid := tests.create_workspace('PF ' || p_label, tests.create_user('pf-' || p_label || '@t.local', 'PF ' || p_label));
begin
  update public.workspace_billing set market = 'inr', signup_ip_country = 'IN', status = 'trialing',
    trial_ends_at = now() + interval '9 days' where workspace_id = v;
end; $$;
create or replace function tests.pf_apply(p_label text, p_intent text, p_sub text, p_tier text, p_more jsonb default '{}') returns text language plpgsql as $$
declare r jsonb; v_event text := p_sub || '_' || p_intent;
begin
  insert into public.billing_events (razorpay_event_id, event_type, payload)
  values (v_event, 'test.' || p_intent, '{}') on conflict (razorpay_event_id) do nothing;
  r := public.billing_apply(tests.pf_ws(p_label), p_intent, jsonb_build_object('subscription_id', p_sub, 'plan_id', 'plan_pf_' || p_tier,
    'event_at', now()) || p_more, v_event);
  -- Not 'ok': a select that only prints it would count as a test (TAP).
  return coalesce(r ->> 'flag', r ->> 'reason', 'applied');
end; $$;
create or replace function tests.pf_record(p_label text, p_sub text, p_tier public.billing_tier, p_amount bigint) returns text language sql as $$
  select case when public.billing_checkout_record(tests.pf_ws(p_label), tests.pf_user(p_label), p_sub, p_tier, 'month', 'pf-1',
    p_amount, 'INR', private.billing_checkout_start(tests.pf_ws(p_label), p_tier)) is not null then 'recorded' end; $$;
create or replace function tests.pf_pay(p_label text, p_sub text) returns text language sql as $$
  select tests.pf_apply(p_label, 'charged', p_sub, 'pro', jsonb_build_object('period_end', now() + interval '20 days', 'payment',
    jsonb_build_object('id', 'pay_' || p_sub, 'amount_minor', 199900, 'currency', 'INR', 'status', 'captured', 'method', 'card',
      'card_issuer_country', 'IN', 'paid_at', now() - interval '10 days', 'invoice_paid_at', now() - interval '10 days',
      'period_start', now() - interval '10 days', 'period_end', now() + interval '20 days'))); $$;
-- my_billing's payments, as the signed-in person.
create or replace function tests.pf_read(p_label text, p_user uuid) returns jsonb language plpgsql as $$
declare r jsonb; v_ws uuid := tests.pf_ws(p_label);
begin
  perform tests.act_as(p_user);
  r := public.my_billing(v_ws);
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return r -> 'payments';
end; $$;
-- "pro month" and whether the owner's day is known.
create or replace function tests.pf_see(p_label text) returns text language sql as $$
  select concat_ws(' ', coalesce(r -> 'subscription_plan' ->> 'tier', 'unknown'), r -> 'subscription_plan' ->> 'interval',
    case when r ->> 'cancelled_on' is null then 'no-day' else 'day' end)
  from tests.pf_read(p_label, tests.pf_user(p_label)) r; $$;

update public.app_config set billing_enabled = true, billing_cancel_enabled = true, billing_checkout_enabled = true;
insert into public.billing_consent_versions (id, sentence) values ('pf-1', 'Test words only.');
update public.billing_tiers set razorpay_plan_id = 'plan_pf_' || code where market = 'inr' and interval = 'month' and price_book = 1;

-- A running plan ------------------------------------------------------------------------------------------------------------
select tests.pf_new('a');
select is(tests.pf_see('a'), 'unknown no-day', 'nothing bought: nothing');
select is(tests.pf_record('a', 'sub_pf_a', 'pro', 199900), 'recorded', 'setup: a checkout');
select is(tests.pf_see('a'), 'unknown no-day', 'a checkout nobody approved is no plan');
select is(tests.pf_pay('a', 'sub_pf_a'), 'applied', 'setup: paid');
select is(tests.pf_see('a'), 'pro month no-day', 'a running plan');
select isnt(public.billing_cancel_open(tests.pf_ws('a'), tests.pf_user('a')) ->> 'request_id', null, 'setup: the owner cancels');
update public.billing_cancel_requests set requested_at = now() - interval '3 hours' where workspace_id = tests.pf_ws('a');
select is(tests.pf_see('a'), 'pro month no-day', 'asked, not confirmed: no day yet');
select is(tests.pf_apply('a', 'cancelled', 'sub_pf_a', 'pro'), 'applied', 'setup: confirmed');
select is(tests.pf_see('a'), 'pro month day', 'cancel-7: confirmed');
select is((tests.pf_read('a', tests.pf_user('a')) ->> 'cancelled_on')::timestamptz, now() - interval '3 hours', 'the time the owner asked, not when it was confirmed');
select is(tests.pf_read('a', tests.pf_user('a')) -> 'cancel_requested_at', 'null'::jsonb, 'cancel_requested_at stays for open requests only');

-- Ended by hand at Razorpay ------------------------------------------------------------------------------------------------------
select tests.pf_new('b');
select tests.pf_record('b', 'sub_pf_b', 'pro', 199900);
select tests.pf_pay('b', 'sub_pf_b');
-- With the time it ended, as Razorpay sends it: without one the end is flagged for a person (billing_late_charges o4).
select is(tests.pf_apply('b', 'cancelled', 'sub_pf_b', 'pro', jsonb_build_object('ended_at', now())), 'applied', 'setup: ended without a request');
select is(tests.pf_see('b'), 'pro month no-day', 'the owner did not cancel it: no day');

-- Chosen during the trial, then given up before the first charge ----------------------------------------------------------------------
select tests.pf_new('c');
select tests.pf_record('c', 'sub_pf_c', 'solo', 149900);
select is(tests.pf_apply('c', 'authenticated', 'sub_pf_c', 'solo'), 'applied', 'setup: approved, first charge after the trial');
select is(tests.pf_see('c'), 'solo month no-day', 'cancel-10: the chosen plan');
select is(tests.pf_read('c', tests.pf_user('c')) ->> 'new_plan_blocked', 'subscription_pending', 'and it is waiting for its first charge');
select is(tests.pf_apply('c', 'halted', 'sub_pf_c', 'solo'), 'applied', 'setup: given up');
select is(tests.pf_see('c'), 'solo month no-day', 'old-1: the old plan has a name');
select is(tests.pf_read('c', tests.pf_user('c')) -> 'ended_plan', 'null'::jsonb, 'and no end date: it never ran');

-- Only the owner ---------------------------------------------------------------------------------------------------------------------------
select tests.create_user('pf-staff@t.local', 'PF Staff') as staff \gset
insert into public.workspace_members (workspace_id, user_id, role) values (tests.pf_ws('a'), :'staff', 'staff');
select tests.create_user('pf-client@t.local', 'PF Client') as client \gset
insert into public.workspace_members (workspace_id, user_id, role) values (tests.pf_ws('a'), :'client', 'client');
select is(tests.pf_read('a', :'staff'), 'null'::jsonb, 'staff: nothing');
select throws_ok(format('select tests.pf_read(%L, %L)', 'a', :'client'), '42501', null, 'a client: refused');
select throws_ok($$select tests.pf_read('a', tests.pf_user('b'))$$, '42501', null, 'another coach: refused');
select is((select count(*)::int from unnest(array['anon', 'authenticated', 'service_role']) r
  where has_function_privilege(r, 'private.billing_owner_payments(uuid)', 'execute')), 0, 'nobody calls the function directly');
select ok((select prosecdef and 'search_path=""' = any (proconfig) from pg_proc where oid = 'private.billing_owner_payments(uuid)'::regprocedure), 'empty search_path');

select * from finish();
rollback;
