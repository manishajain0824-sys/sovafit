-- 20261224238000_billing_delete_guard.sql: a workspace can't be deleted while Razorpay may still charge it, and there is
-- always a way out: a cancel that failed keeps its reason, and a subscription ended by hand at Razorpay is found.
begin;
select plan(47);

-- Helpers -------------------------------------------------------------------------------------------------------------
create or replace function tests.dg_new(p_label text) returns uuid language plpgsql as $$
declare v uuid := tests.create_workspace('DG ' || p_label, tests.create_user('dg-' || p_label || '@t.local', 'DG ' || p_label));
begin
  update public.workspace_billing set market = 'inr' where workspace_id = v;
  return v;
end; $$;
create or replace function tests.dg_ws(p_label text) returns uuid language sql as $$
  select id from public.workspaces where name = 'DG ' || p_label; $$;
create or replace function tests.dg_checkout(p_label text, p_sub text, p_age interval default '2 days') returns void language sql as $$
  insert into public.billing_checkout_attempts (workspace_id, razorpay_subscription_id, tier_code, interval, market, created_at)
  values (tests.dg_ws(p_label), p_sub, 'pro', 'month', 'inr', now() - p_age); $$;
create or replace function tests.dg(p_label text, p_intent text, p_facts jsonb, p_event text) returns text language plpgsql as $$
declare r jsonb;
begin
  insert into public.billing_events (razorpay_event_id, event_type, payload)
  values (p_event, 'test.' || p_intent, '{}') on conflict (razorpay_event_id) do nothing;
  r := public.billing_apply(tests.dg_ws(p_label), p_intent, p_facts, p_event);
  -- Not 'ok': a select that only prints it would count as a test (TAP).
  return coalesce(r ->> 'flag', r ->> 'reason', 'applied');
end; $$;
create or replace function tests.dg_sub(p_sub text) returns jsonb language sql as $$
  select jsonb_build_object('subscription_id', p_sub, 'plan_id', 'plan_dg_pro', 'event_at', now(), 'ended_at', now()); $$;
create or replace function tests.dg_pay(p_label text) returns void language plpgsql as $$
begin
  perform tests.dg_checkout(p_label, 'sub_' || p_label, '10 days');
  perform tests.dg(p_label, 'charged', jsonb_build_object('subscription_id', 'sub_' || p_label, 'plan_id', 'plan_dg_pro', 'event_at', now(),
    'period_end', now() + interval '20 days', 'payment', jsonb_build_object('id', 'pay_' || p_label, 'amount_minor', 199900,
      'currency', 'INR', 'status', 'captured', 'method', 'card', 'card_issuer_country', 'IN', 'paid_at', now() - interval '10 days',
      'invoice_paid_at', now() - interval '10 days', 'period_start', now() - interval '10 days', 'period_end', now() + interval '20 days')),
    p_label || '_paid');
end; $$;
create or replace function tests.dg_open(p_label text) returns jsonb language sql as $$
  select public.billing_cancel_open(tests.dg_ws(p_label), (select user_id from public.workspace_members
    where workspace_id = tests.dg_ws(p_label) and role = 'owner')); $$;
create or replace function tests.dg_blocker(p_label text) returns text language sql as $$
  select private.admin_delete_coach_blocker((select user_id from public.admin_users au join auth.users u on u.id = au.user_id
    where u.email = 'dg-adm@t.local'), tests.dg_ws(p_label)); $$;
create or replace function tests.dg_blocked(p_label text) returns boolean language sql as $$
  select tests.dg_blocker(p_label) like '%Razorpay may still charge%'; $$;
create or replace function tests.dg_delete(p_label text) returns text language sql as $$
  select public.admin_delete_coach((select id from auth.users where email = 'dg-adm@t.local'), tests.dg_ws(p_label), 'DG ' || p_label) ->> 'workspace_name'; $$;
-- What the daily check is given for one workspace.
create or replace function tests.dg_claim(p_label text, p_limit integer default 100) returns text language sql as $$
  select coalesce(string_agg(c.subscription_id, ' ' order by c.subscription_id), 'none')
  from public.claim_billing_unended(p_limit) c where c.workspace_id = tests.dg_ws(p_label); $$;

select tests.create_user('dg-adm@t.local', 'DG Admin') as adm \gset
insert into public.admin_users (user_id, role) values (:'adm', 'owner');
update public.billing_tiers set razorpay_plan_id = 'plan_dg_pro' where market = 'inr' and code = 'pro' and interval = 'month' and price_book = 1;
update public.app_config set billing_enabled = true, billing_cancel_enabled = true;

-- Still allowed -----------------------------------------------------------------------------------------------------------
select tests.dg_new('free');
select is(tests.dg_blocker('free'), '', 'a coach who never paid: can be deleted');
select is(tests.dg_delete('free'), 'DG free', 'and is deleted');
select tests.dg_new('done');
select tests.dg_pay('done');
select ok(tests.dg_blocked('done'), 'a paid plan: blocked');
select tests.dg_open('done');
select ok(tests.dg_blocked('done'), 'asked to cancel, no answer yet: still blocked');
select tests.dg('done', 'cancelled', tests.dg_sub('sub_done'), 'done_end');
select is(tests.dg_blocker('done'), '', 'fully cancelled: can be deleted, also with paid time left');
select is(tests.dg_delete('done'), 'DG done', 'and is deleted');

-- Every stored subscription blocks, whatever the plan ----------------------------------------------------------------------
select tests.dg_new('l');
select tests.dg_pay('l');
select tests.dg('l', 'halted', tests.dg_sub('sub_l'), 'l_halted');
select is((select status::text from public.workspace_billing where workspace_id = tests.dg_ws('l')), 'lapsed', 'setup: payment failed for good');
select ok(tests.dg_blocked('l'), 'payment failed for good: blocked');
select is(tests.dg_blocker('l'), 'You can’t delete this coach'||chr(160)||'yet. Razorpay may still charge this coach. Stop the payments first: '
  || 'Ask the coach to open Settings › Subscription and choose “Cancel plan” or “Stop the payments”. Or cancel the subscription in the '
  || 'Razorpay dashboard. Then come back and delete.', 'the approved words, nothing else');
update public.workspace_billing set status = 'comped' where workspace_id = tests.dg_ws('l');
select ok(tests.dg_blocked('l'), 'comped: blocked too');
update public.workspace_billing set status = 'cancelled' where workspace_id = tests.dg_ws('l');
select ok(tests.dg_blocked('l'), 'marked cancelled, but not proven at Razorpay: blocked');
update public.workspace_billing set status = 'lapsed', replacement_subscription_id = 'sub_l2' where workspace_id = tests.dg_ws('l');
select results_eq($$select u.sub from private.billing_unended_subscriptions(tests.dg_ws('l')) u order by 1$$, $$values ('sub_l'::text), ('sub_l2')$$, 'a replacement counts');
update public.workspace_billing set replacement_subscription_id = null where workspace_id = tests.dg_ws('l');
select results_eq($$select u.sub from private.billing_unended_subscriptions(tests.dg_ws('l')) u$$, $$values ('sub_l'::text)$$,
  'a subscription that is linked and has its checkout is listed once');
select tests.dg_new('other');
select is(tests.dg_blocker('other'), '', 'another workspace''s subscription does not block');

-- The full way out: blocked, refused, ended by hand, deletable ----------------------------------------------------------------
select tests.dg_open('l') as req \gset
select is(tests.dg_claim('l'), 'none', 'an open request has its own daily check');
select is(public.billing_cancel_failed((:'req'::jsonb ->> 'request_id')::uuid, 'still halted at Razorpay'), 'failed', 'Razorpay refused: closed as failed');
select results_eq($$select status, failed_reason from public.billing_cancel_requests where workspace_id = tests.dg_ws('l')$$,
  $$values ('failed'::text, 'still halted at Razorpay'::text)$$, 'with its reason, for the admin list');
select ok(tests.dg_blocked('l'), 'a failed cancel still blocks');
select throws_ok($$select tests.dg_delete('l')$$, '55000', null, 'the delete itself is refused');
select is(tests.dg_claim('l'), 'sub_l', 'the daily check reads it again');
select is(tests.dg('l', 'cancelled', tests.dg_sub('sub_l'), 'l_hand'), 'applied', 'ended by hand in the dashboard: the event is applied');
select results_eq($$select status, source from public.billing_cancel_requests where workspace_id = tests.dg_ws('l') order by status$$,
  $$values ('confirmed'::text, 'razorpay'::text), ('failed', 'owner')$$, 'our record says ended, the failed one stays');
select is(tests.dg_claim('l'), 'none', 'nothing left to check');
select is(tests.dg_blocker('l'), '', 'can be deleted');
select is(tests.dg_delete('l'), 'DG l', 'and is deleted');

-- The same for a checkout that was never linked --------------------------------------------------------------------------------
select tests.dg_new('n');
select tests.dg_checkout('n', 'sub_n');
select ok(tests.dg_blocked('n'), 'a checkout nobody finished: blocked until it is proven ended');
select tests.dg_open('n') as reqn \gset
select is(public.billing_cancel_failed((:'reqn'::jsonb ->> 'request_id')::uuid, 'still created at Razorpay'), 'failed', 'never linked: refused');
select ok(tests.dg_blocked('n'), 'never linked: still blocked');
select is(tests.dg_claim('n'), 'sub_n', 'never linked: the daily check reads it');
select tests.dg('n', 'cancelled', tests.dg_sub('sub_n'), 'n_end');
select is(tests.dg_blocker('n'), '', 'never linked: expired or ended by hand, can be deleted');
select is(tests.dg_delete('n'), 'DG n', 'never linked: and is deleted');

-- Comped, ended by hand ------------------------------------------------------------------------------------------------------------
select tests.dg_new('c');
select tests.dg_pay('c');
update public.workspace_billing set status = 'comped' where workspace_id = tests.dg_ws('c');
select is(tests.dg_claim('c'), 'sub_c', 'comped: checked');
select tests.dg('c', 'cancelled', tests.dg_sub('sub_c'), 'c_end');
select is(tests.dg_blocker('c'), '', 'comped, ended by hand: can be deleted');

-- What the daily check is given ------------------------------------------------------------------------------------------------------
select tests.dg_new('run');
select tests.dg_pay('run');
select is(tests.dg_claim('run'), 'none', 'a running plan has its own check');
select tests.dg_checkout('run', 'sub_run_old');
select is(tests.dg_claim('run'), 'sub_run_old', 'an older checkout next to it is checked');
select tests.dg_new('new');
select tests.dg_checkout('new', 'sub_new', '1 hour');
select is(tests.dg_claim('new'), 'none', 'a checkout from today is left alone');
select ok(tests.dg_blocked('new'), 'but blocks');
-- Everyone gets a turn: the one checked longest ago comes first.
update public.billing_checkout_attempts set checked_at = now() - interval '1 day';
update public.billing_checkout_attempts set checked_at = now() - interval '9 days' where razorpay_subscription_id = 'sub_run_old';
select results_eq('select subscription_id from public.claim_billing_unended(1)', $$values ('sub_run_old'::text)$$, 'the longest unchecked first');
select is((select checked_at from public.billing_checkout_attempts where razorpay_subscription_id = 'sub_run_old'), now(), 'and then it waits its turn');
update public.app_config set billing_enabled = false;
select is((select count(*)::int from public.claim_billing_unended()), 0, 'billing off: nothing is claimed');

-- The reason, and who may do what ---------------------------------------------------------------------------------------------------------
select throws_ok(format($$insert into public.billing_cancel_requests (workspace_id, razorpay_subscription_id, source, failed_reason)
  values (%L, 'sub_x', 'owner', 'no')$$, tests.dg_ws('other')), '23514', null, 'a reason only on a failed request');
insert into public.billing_cancel_requests (workspace_id, razorpay_subscription_id, source) values (tests.dg_ws('other'), 'sub_y', 'owner') returning id as reqy \gset
select is(public.billing_cancel_failed(:'reqy'), 'failed', 'the call without a reason still works');
select throws_ok($$select public.billing_cancel_failed(gen_random_uuid(), 'x')$$, 'P0002', null, 'an unknown request: refused');
select is((select count(*)::int from unnest(array['anon', 'authenticated']) r, unnest(array['public.claim_billing_unended(integer)',
  'public.billing_cancel_failed(uuid, text)', 'public.billing_cancel_failed(uuid)', 'public.billing_cancel_open(uuid, uuid)',
  'private.billing_unended_subscriptions(uuid)', 'private.admin_delete_coach_blocker(uuid, uuid)']) f
  where has_function_privilege(r, f, 'execute')), 0, 'users can call none of it');
select ok(has_function_privilege('service_role', 'public.claim_billing_unended(integer)', 'execute')
  and has_function_privilege('service_role', 'public.billing_cancel_failed(uuid, text)', 'execute'), 'the service role can');
select is((select count(*)::int from pg_proc where oid in ('public.claim_billing_unended(integer)'::regprocedure,
  'public.billing_cancel_failed(uuid, text)'::regprocedure, 'public.billing_cancel_failed(uuid)'::regprocedure, 'public.billing_cancel_open(uuid, uuid)'::regprocedure,
  'private.billing_unended_subscriptions(uuid)'::regprocedure, 'private.admin_delete_coach_blocker(uuid, uuid)'::regprocedure)
  and prosecdef and 'search_path=""' = any (proconfig)), 6, 'every function: empty search_path');
select is((select count(*)::int from pg_proc where oid in ('public.billing_cancel_open(uuid, uuid)'::regprocedure,
  'private.admin_delete_coach_blocker(uuid, uuid)'::regprocedure, 'public.claim_billing_unended(integer)'::regprocedure)
  and prosrc like '%private.billing_unended_subscriptions(%'), 3, 'cancel, delete and the daily check share one rule');

select * from finish();
rollback;
