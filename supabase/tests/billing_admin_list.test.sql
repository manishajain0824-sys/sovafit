-- 20261224244000_billing_admin_list.sql: the admin's list of what needs a person, "mark handled", and the way out when a
-- coach can't be deleted: only a fresh, proven answer from Razorpay lets a deletion through, never a click.
begin;
select plan(112);

-- Helpers -------------------------------------------------------------------------------------------------------------
create or replace function tests.al_new(p_label text) returns uuid language plpgsql as $$
declare v uuid := tests.create_workspace('AL ' || p_label, tests.create_user('al-' || p_label || '@t.local', 'AL ' || p_label));
begin
  update public.workspace_billing set market = 'inr' where workspace_id = v;
  return v;
end; $$;
create or replace function tests.al_ws(p_label text) returns uuid language sql as $$
  select id from public.workspaces where name = 'AL ' || p_label; $$;
create or replace function tests.al_checkout(p_label text, p_sub text, p_age interval default '2 days', p_plan text default 'plan_al_pro')
returns void language sql as $$
  insert into public.billing_checkout_attempts (workspace_id, razorpay_subscription_id, tier_code, interval, market, created_at, razorpay_plan_id)
  values (tests.al_ws(p_label), p_sub, 'pro', 'month', 'inr', now() - p_age, p_plan); $$;
create or replace function tests.al(p_label text, p_intent text, p_facts jsonb, p_event text) returns text language plpgsql as $$
declare r jsonb;
begin
  insert into public.billing_events (razorpay_event_id, event_type, payload)
  values (p_event, 'test.' || p_intent, '{}') on conflict (razorpay_event_id) do nothing;
  r := public.billing_apply(tests.al_ws(p_label), p_intent, p_facts, p_event);
  -- Not 'ok': a select that only prints it would count as a test (TAP).
  return coalesce(r ->> 'flag', r ->> 'reason', 'applied');
end; $$;
create or replace function tests.al_sub(p_sub text) returns jsonb language sql as $$
  select jsonb_build_object('subscription_id', p_sub, 'plan_id', 'plan_al_pro', 'event_at', now(), 'ended_at', now()); $$;
-- A running plan: subscription sub_<label>, payment pay_<label>, paid 10 days ago for 30 days.
create or replace function tests.al_pay(p_label text) returns void language plpgsql as $$
begin
  perform tests.al_checkout(p_label, 'sub_' || p_label, '10 days');
  perform tests.al(p_label, 'charged', jsonb_build_object('subscription_id', 'sub_' || p_label, 'plan_id', 'plan_al_pro', 'event_at', now(),
    'period_end', now() + interval '20 days', 'payment', jsonb_build_object('id', 'pay_' || p_label, 'amount_minor', 199900,
      'currency', 'INR', 'status', 'captured', 'method', 'card', 'card_last4', '4242', 'card_issuer_country', 'IN',
      'paid_at', now() - interval '10 days', 'invoice_paid_at', now() - interval '10 days', 'period_start', now() - interval '10 days',
      'period_end', now() + interval '20 days')), p_label || '_paid');
end; $$;
create or replace function tests.al_second(p_label text, p_sub text) returns void language sql as $$
  insert into public.billing_payments (workspace_id, workspace_name, razorpay_payment_id, razorpay_subscription_id, amount_minor,
    currency, status, method, upi_id, paid_at, period_start, period_end)
  values (tests.al_ws(p_label), 'AL ' || p_label, 'pay2_' || p_label, p_sub, 199900, 'INR', 'captured', 'upi', 'secret@upi',
    now() - interval '1 day', now() - interval '1 day', now() + interval '29 days'); $$;
create or replace function tests.al_open(p_label text) returns uuid language sql as $$
  select (public.billing_cancel_open(tests.al_ws(p_label), (select user_id from public.workspace_members
    where workspace_id = tests.al_ws(p_label) and role = 'owner')) ->> 'request_id')::uuid; $$;
create or replace function tests.al_adm() returns uuid language sql as $$ select id from auth.users where email = 'al-adm@t.local'; $$;
create or replace function tests.al_blocked(p_label text) returns boolean language sql as $$
  select private.admin_delete_coach_blocker(tests.al_adm(), tests.al_ws(p_label)) like '%Razorpay may still charge%'; $$;
create or replace function tests.al_delete(p_label text) returns text language sql as $$
  select public.admin_delete_coach(tests.al_adm(), tests.al_ws(p_label), 'AL ' || p_label) ->> 'workspace_name'; $$;
-- The kinds of row a coach has, in the Delete dialog.
create or replace function tests.al_kinds(p_label text) returns text language sql as $$
  select coalesce(string_agg(l.kind, ' ' order by l.kind), 'none') from public.admin_billing_list(tests.al_ws(p_label)) l; $$;
create or replace function tests.al_event(p_id text, p_type text, p_sub text, p_flag text, p_error text, p_done boolean, p_attempts integer default 0)
returns uuid language sql as $$
  insert into public.billing_events (razorpay_event_id, event_type, payload, flag, error, attempts, processed_at)
  values (p_id, p_type, jsonb_build_object('payload', jsonb_build_object('subscription', jsonb_build_object('entity', jsonb_build_object('id', p_sub)))),
    p_flag, p_error, p_attempts, case when p_done then now() end) returning id; $$;

select tests.create_user('al-adm@t.local', 'AL Admin') as adm \gset
select tests.create_user('al-ro@t.local', 'AL Readonly') as ro \gset
select tests.create_user('al-sup@t.local', 'AL Support') as sup \gset
insert into public.admin_users (user_id, role) values (:'adm', 'owner'), (:'ro', 'readonly'), (:'sup', 'support');
update public.billing_tiers set razorpay_plan_id = 'plan_al_pro' where market = 'inr' and code = 'pro' and interval = 'month' and price_book = 1;
update public.app_config set billing_enabled = true, billing_cancel_enabled = true;

-- Access --------------------------------------------------------------------------------------------------------------
select tests.al_new('acc') as ws_acc \gset
select tests.create_user('al-staff@t.local', 'AL Staff') as staff \gset
select tests.create_user('al-client@t.local', 'AL Client') as client \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws_acc', :'staff', 'staff');
select tests.add_client(:'ws_acc', :'client');
select tests.al_event('al_acc', 'subscription.charged', 'sub_none', 'amount_mismatch', null, true) as ev_acc \gset
create or replace function tests.al_refused() returns text language plpgsql as $$
declare q text; v text := '';
begin
  foreach q in array array['select * from public.admin_billing_list()', 'select public.admin_billing_mark_handled(''event'', gen_random_uuid(), ''done'')'] loop
    begin
      execute q;
      v := v || 'allowed ';
    exception when insufficient_privilege then v := v || 'refused ';
    end;
  end loop;
  return btrim(v);
end; $$;
select tests.act_as_aal((select user_id from public.workspace_members where workspace_id = :'ws_acc' and role = 'owner'), 'aal2');
select is(tests.al_refused(), 'refused refused', 'a coach: refused');
reset role;
select tests.act_as_aal(:'staff', 'aal2');
select is(tests.al_refused(), 'refused refused', 'staff: refused');
reset role;
select tests.act_as_aal(:'client', 'aal2');
select is(tests.al_refused(), 'refused refused', 'a client: refused');
reset role;
select tests.act_as_anon();
select is(tests.al_refused(), 'refused refused', 'signed out: refused');
reset role;
select tests.act_as_aal(:'ro', 'aal2');
select is(tests.al_refused(), 'refused refused', 'a readonly admin: refused');
reset role;
select tests.act_as_aal(:'sup', 'aal2');
select is(tests.al_refused(), 'refused refused', 'a support admin: refused');
reset role;
select tests.act_as_aal(:'adm', 'aal1');
select is(tests.al_refused(), 'refused refused', 'an owner admin without two-step: refused');
reset role;
select tests.act_as_aal(:'adm', 'aal2');
select is((select reason from public.admin_billing_list() where handle_id = :'ev_acc'), 'amount_mismatch', 'an owner admin with two-step sees the list');
reset role;
select is((select count(*)::int from unnest(array['anon', 'authenticated']) r, unnest(array['public.billing_checkout_plan(text, text)',
  'public.billing_check_target(uuid, text)', 'public.billing_check_save(uuid, text, text, text, text)', 'public.claim_billing_running(integer)',
  'private.billing_subscription_workspace(text)', 'private.billing_not_found_until(uuid, text)', 'private.admin_delete_coach_blocker(uuid, uuid)']) f
  where has_function_privilege(r, f, 'execute')), 0, 'no user can save an answer or a plan, or run the checks');
select is((select count(*)::int from unnest(array['private.billing_not_found_until(uuid, text)', 'private.admin_delete_coach_blocker(uuid, uuid)',
  'private.billing_empty_old_events()']) f where has_function_privilege('service_role', f, 'execute')), 0, 'nor the server the private ones');
select throws_ok(format($$select public.billing_check_target(%L, 'sub_x')$$, :'sup'), '42501', null, 'the server lookup checks the owner by id');
select throws_ok(format($$select public.billing_check_save(%L, 'sub_x', 'ended')$$, :'sup'), '42501', null, 'and so does saving an answer');
select is((select count(*)::int from pg_proc where oid in ('public.admin_billing_list(uuid, integer)'::regprocedure,
  'public.admin_billing_mark_handled(text, uuid, text)'::regprocedure, 'public.billing_checkout_plan(text, text)'::regprocedure,
  'public.billing_check_target(uuid, text)'::regprocedure, 'public.billing_check_save(uuid, text, text, text, text)'::regprocedure,
  'public.claim_billing_running(integer)'::regprocedure, 'private.billing_subscription_workspace(text)'::regprocedure,
  'private.billing_not_found_until(uuid, text)'::regprocedure, 'private.admin_delete_coach_blocker(uuid, uuid)'::regprocedure,
  'private.billing_empty_old_events()'::regprocedure) and prosecdef and 'search_path=""' = any (proconfig)), 10, 'every function: empty search_path');

-- From here on the signed-in person is the owner admin; the role is the test's own.

-- Double charges ----------------------------------------------------------------------------------------------------------
select tests.al_new('two') as ws_two \gset
select tests.al_pay('two');
select is(tests.al_kinds('two'), 'none', 'one payment, a running plan: nothing to look at');
select tests.al_checkout('two', 'sub_two_b');
select tests.al_second('two', 'sub_two_b');
select results_eq(format($$select payment_id, subscription_id, other_payment_id, amount_minor, currency, subscription_ended, can_check, handle_kind
  from public.admin_billing_list(%L) where kind like 'double%%'$$, :'ws_two'),
  $$values ('pay2_two'::text, 'sub_two_b'::text, 'pay_two'::text, 199900::bigint, 'INR'::text, false, true, null::text)$$,
  'two subscriptions: refund and cancel the one the plan does not run on');
select is((select kind from public.admin_billing_list(:'ws_two') where kind like 'double%'), 'double_charge_two_subscriptions', 'as its own kind');
select is((select string_agg(l.kind, ' ') from public.admin_billing_list() l where l.workspace_id = :'ws_two'), 'double_charge_two_subscriptions',
  'the big list: one row, it already says to cancel that subscription');
select results_eq(format($$select subscription_id, plan_running from public.admin_billing_list(%L) where kind = 'deletion_blocked'$$, :'ws_two'),
  $$values ('sub_two_b'::text, true)$$, 'the Delete dialog keeps its own row, and knows that another plan is running');
update public.billing_payments set status = 'refunded' where razorpay_payment_id = 'pay2_two';
select is((select string_agg(l.kind, ' ') from public.admin_billing_list() l where l.workspace_id = :'ws_two'), 'deletion_blocked',
  'refunded but not cancelled: it may still charge, so the big list shows that');
update public.billing_payments set status = 'captured' where razorpay_payment_id = 'pay2_two';
select tests.al('two', 'cancelled', tests.al_sub('sub_two_b'), 'al_two_b_end');
select results_eq(format($$select payment_id, subscription_id, subscription_ended, can_check from public.admin_billing_list(%L) where kind like 'double%%'$$, :'ws_two'),
  $$values ('pay2_two'::text, 'sub_two_b'::text, true, false)$$, 'one of the two has ended: the row says so');
-- The plan runs on the later one: the earlier payment is the one to refund.
update public.workspace_billing set razorpay_subscription_id = 'sub_two_b' where workspace_id = :'ws_two';
select results_eq(format($$select payment_id, subscription_id from public.admin_billing_list(%L) where kind like 'double%%'$$, :'ws_two'),
  $$values ('pay_two'::text, 'sub_two'::text)$$, 'never the subscription the plan runs on, whichever came first');
update public.billing_payments set status = 'refunded' where razorpay_payment_id = 'pay_two';
select is((select count(*)::int from public.admin_billing_list(:'ws_two') where kind like 'double%'), 0, 'refunded: it leaves the list');
update public.billing_payments set status = 'captured', razorpay_subscription_id = null where razorpay_payment_id = 'pay_two';
select results_eq(format($$select payment_id, subscription_id from public.admin_billing_list(%L) where kind like 'double%%'$$, :'ws_two'),
  $$values ('pay_two'::text, null::text)$$, 'subscription unknown: the row stays, only that id is empty');
select tests.al_new('one') as ws_one \gset
select tests.al_pay('one');
select tests.al_second('one', 'sub_one');
select results_eq(format($$select kind, payment_id, other_payment_id, can_check from public.admin_billing_list(%L)$$, :'ws_one'),
  $$values ('double_charge_one_subscription'::text, 'pay2_one'::text, 'pay_one'::text, false)$$, 'one subscription charged twice: refund the later one, nothing to cancel');
update public.billing_payments set period_start = now() + interval '20 days', period_end = now() + interval '50 days' where razorpay_payment_id = 'pay2_one';
select is(tests.al_kinds('one'), 'none', 'the next period is not a double charge');

-- Held receipts -------------------------------------------------------------------------------------------------------------
select tests.al_new('mail') as ws_mail \gset
select tests.al_pay('mail');
insert into public.billing_email_outbox (workspace_id, kind, email_key, payment_id, razorpay_subscription_id, status, reason)
select :'ws_mail', 'receipt', 'receipt:pay_mail', p.id, 'sub_mail', 'skipped', 'amount_differs' from public.billing_payments p where p.razorpay_payment_id = 'pay_mail'
returning id as held \gset
insert into public.billing_email_outbox (workspace_id, kind, email_key, razorpay_subscription_id, status, reason)
values (:'ws_mail', 'cancelled', 'cancelled:sub_mail', 'sub_mail', 'skipped', 'too_old');
select results_eq(format($$select kind, reason, payment_id, handle_kind, handle_id::text from public.admin_billing_list(%L)$$, :'ws_mail'),
  format($$values ('receipt_held'::text, 'amount_differs'::text, 'pay_mail'::text, 'receipt'::text, %L::text)$$, :'held'), 'a held receipt, with its reason; an ordinary skip is not listed');

select is((select paid_twice_listed from public.admin_billing_list(:'ws_mail') where kind = 'receipt_held'), false, 'no paid-twice row for this coach');
select tests.al_second('mail', 'sub_mail');
select is((select paid_twice_listed from public.admin_billing_list(:'ws_mail') where kind = 'receipt_held'), true, 'now there is one, and the receipt row can point to it');
delete from public.billing_payments where razorpay_payment_id = 'pay2_mail';

-- Cancels ---------------------------------------------------------------------------------------------------------------------
select tests.al_new('can') as ws_can \gset
select tests.al_pay('can');
select tests.al_open('can') as req \gset
select is(tests.al_kinds('can'), 'none', 'asked just now: the answer may still come');
update public.billing_cancel_requests set requested_at = now() - interval '16 minutes' where id = :'req';
select is(tests.al_kinds('can'), 'cancel_waiting', 'no answer after 15 minutes');
select public.billing_cancel_failed(:'req', 'still active at Razorpay');
select results_eq(format($$select kind, reason, subscription_id, can_check, handle_kind from public.admin_billing_list(%L)$$, :'ws_can'),
  $$values ('cancel_failed'::text, 'still active at Razorpay'::text, 'sub_can'::text, true, null::text)$$, 'failed, with the reason; it cannot be marked handled away');
select tests.al('can', 'cancelled', tests.al_sub('sub_can'), 'al_can_end');
select is(tests.al_kinds('can'), 'none', 'saved as ended: it leaves the list');

-- Events ------------------------------------------------------------------------------------------------------------------------
select tests.al_new('ev') as ws_ev \gset
select tests.al_pay('ev');
select tests.al_event('al_dead', 'subscription.cancelled', 'sub_ev', null, 'razorpay subscriptions call failed (500)', false, 10) as ev_dead \gset
select tests.al_event('al_try', 'subscription.cancelled', 'sub_ev', null, 'razorpay subscriptions call failed (500)', false, 9) as ev_try \gset
select tests.al_event('al_flag', 'subscription.charged', 'sub_ev', 'charge_after_cancel', null, true) as ev_flag \gset
select tests.al_event('al_fine', 'subscription.charged', 'sub_ev', null, null, true) as ev_fine \gset
select tests.al_event('al_noise', 'subscription.cancelled', 'sub_never_ours', 'unknown_subscription', null, true) as ev_noise \gset
select tests.al_event('al_unknown', 'subscription.charged', 'sub_never_ours', 'unknown_subscription', null, true) as ev_unknown \gset
select results_eq(format($$select kind, reason, event_type, subscription_id, can_check, handle_kind from public.admin_billing_list(%L) order by kind$$, :'ws_ev'),
  $$values ('flagged'::text, 'charge_after_cancel'::text, 'subscription.charged'::text, 'sub_ev'::text, false, 'event'::text),
    ('gave_up', 'razorpay_failed', 'subscription.cancelled', 'sub_ev', true, null)$$,
  'given up after 10 tries, and flagged; not one that is still tried, not one that went well');
select results_eq($$select event_type, workspace_id from public.admin_billing_list() where subscription_id = 'sub_never_ours'$$,
  $$values ('subscription.charged'::text, null::uuid)$$, 'a charge on an unknown subscription is listed, the end of one is not');

-- Errors are our own words: text from the database or Razorpay never leaves it.
select tests.al_event('al_err_' || k, 'refund.processed', 'sub_err_' || k, null, e, false, 10)
from (values ('time', 'Signal timed out.'), ('key', 'key mode: a test key'), ('apply', 'billing_apply: 23505 Key (email)=(ann@x.y)'), ('else', 'ann@x.y said no')) v (k, e);
select is((select string_agg(reason, ' ' order by reason) from public.admin_billing_list() where subscription_id like 'sub_err_%'), 'not_saved other timeout wrong_key', 'an error is one of our words');
insert into public.billing_events (razorpay_event_id, event_type, payload, attempts, error)
values ('al_refund', 'refund.processed', '{"payload":{"refund":{"entity":{"payment_id":"pay_ev"}}}}', 10, 'Signal timed out.');
select results_eq(format($$select workspace_id, payment_id, subscription_id from public.admin_billing_list(%L) where event_type = 'refund.processed'$$, :'ws_ev'),
  format($$values (%L::uuid, 'pay_ev'::text, null::text)$$, :'ws_ev'), 'a refund names only the payment: the coach comes from there');
delete from public.billing_events where razorpay_event_id = 'al_refund';

-- What blocks a deletion ---------------------------------------------------------------------------------------------------------
select tests.al_new('lap') as ws_lap \gset
select tests.al_pay('lap');
select tests.al('lap', 'halted', tests.al_sub('sub_lap'), 'al_lap_halted');
select results_eq(format($$select kind, subscription_id, last_answer, can_check from public.admin_billing_list(%L) where kind <> 'flagged'$$, :'ws_lap'),
  $$values ('deletion_blocked'::text, 'sub_lap'::text, null::text, true)$$, 'no running plan, not proven ended: the deletion is blocked');
select is((select plan_running from public.admin_billing_list(:'ws_lap') where kind = 'deletion_blocked'), false, 'and no plan is running');
select public.billing_check_save(null, 'sub_lap', 'there', 'halted');
select results_eq(format($$select last_answer, last_status, last_answered_at from public.admin_billing_list(%L) where kind = 'deletion_blocked'$$, :'ws_lap'),
  $$values ('there'::text, 'halted'::text, now())$$, 'with what Razorpay answered last, and when');
select is(public.admin_coach_delete_preview(:'ws_lap') ->> 'blocker_kind', 'may_charge', 'the Delete window: it may still charge');
select tests.al_new('try') as ws_try \gset
update public.workspace_billing set status = 'free', trial_ends_at = now() - interval '1 day' where workspace_id = :'ws_try';
select tests.al_checkout('try', 'sub_try', '1 hour');
select is(tests.al_kinds('try'), 'never_approved', 'only a checkout nobody approved: its own row, in the Delete dialog');
select is(public.admin_coach_delete_preview(:'ws_try') ->> 'blocker_kind', 'never_approved', 'the Delete window: nobody approved it');
update public.workspace_billing set status = 'trialing', trial_ends_at = now() + interval '5 days' where workspace_id = :'ws_try';
select is((select ends_with_trial from public.admin_billing_list(:'ws_try')), false, 'Pro in the trial: 48 hours');
update public.billing_checkout_attempts set tier_code = 'solo' where razorpay_subscription_id = 'sub_try';
select is((select ends_with_trial from public.admin_billing_list(:'ws_try')), true, 'Solo in the trial: when the trial ends');
update public.billing_checkout_attempts set tier_code = 'pro' where razorpay_subscription_id = 'sub_try';
update public.workspace_billing set status = 'free', trial_ends_at = now() - interval '1 day' where workspace_id = :'ws_try';
select is((select count(*)::int from public.admin_billing_list() where subscription_id = 'sub_try'), 0, 'not on the big list: it ends by itself');
update public.billing_checkout_attempts set created_at = now() - interval '4 days' where razorpay_subscription_id = 'sub_try';
select is((select kind from public.admin_billing_list() where subscription_id = 'sub_try'), 'never_approved', 'until it should have ended by now');

-- The way out: "not found" ---------------------------------------------------------------------------------------------------------
select ok(tests.al_blocked('try'), 'blocked before the check');
select is(public.billing_check_save(null, 'sub_try', 'not_found') ->> 'delete_allowed_until', null, 'not found, no proof of the right key: not allowed');
select ok(tests.al_blocked('try'), 'and still blocked');
select is(tests.al_kinds('try'), 'not_found', 'the list says so');
select is((select happened_at from public.admin_billing_list(:'ws_try')), (select created_at from public.billing_checkout_attempts where razorpay_subscription_id = 'sub_try'),
  'with the date it began, not the date of the answer');
select is(public.billing_check_save(:'adm', 'sub_try', 'not_found', null, 'plan_other') ->> 'delete_allowed_until', null, 'another plan proves nothing');
select ok(tests.al_blocked('try'), 'still blocked');
select is((public.billing_check_save(:'adm', 'sub_try', 'not_found', null, 'plan_al_pro') ->> 'delete_allowed_until')::timestamptz, now() + interval '1 hour',
  'not found, and the same key read its own plan: allowed for an hour');
select ok(not tests.al_blocked('try'), 'no longer blocked');
select is(public.admin_coach_delete_preview(:'ws_try') ->> 'blocker_kind', '', 'and the Delete window has no blocker');
select is((select delete_allowed_until from public.admin_billing_list(:'ws_try')), now() + interval '1 hour', 'the list says until when');
update private.billing_subscription_checks set answered_at = now() - interval '61 minutes' where subscription_id = 'sub_try';
select ok(tests.al_blocked('try'), 'an hour later it blocks again');
select results_eq(format('select right_account, delete_allowed_until from public.admin_billing_list(%L)', :'ws_try'), 'values (true, null::timestamptz)', 'the hour is over, but the right account answered');
select throws_ok($$select tests.al_delete('try')$$, '55000', null, 'and the delete itself is refused');
select public.billing_check_save(:'adm', 'sub_try', 'not_found', null, 'plan_al_pro');
select public.billing_check_save(:'adm', 'sub_try', 'unreadable');
select ok(tests.al_blocked('try'), 'a check without an answer ends the proof');
select results_eq(format('select last_answer, right_account from public.admin_billing_list(%L)', :'ws_try'), $$values ('not_found'::text, false)$$, 'but the last answer stays');
select public.billing_check_save(:'adm', 'sub_try', 'there', 'created', 'plan_al_pro');
select ok(tests.al_blocked('try'), 'still there: blocked, whatever plan goes along');
select public.billing_check_save(:'adm', 'sub_try', 'ended', 'expired');
select ok(tests.al_blocked('try'), 'an "ended" answer that is not saved by billing_apply does not open it either');
select is(tests.al_kinds('try'), 'ended_not_saved', 'it is listed as not saved');
select public.billing_check_save(:'adm', 'sub_try', 'not_found', null, 'plan_al_pro');
update public.billing_checkout_attempts set created_at = now() - interval '23 hours' where razorpay_subscription_id = 'sub_try';
select ok(tests.al_blocked('try'), 'a checkout from today: blocked');
update public.billing_checkout_attempts set created_at = now() - interval '4 days', status = 'authenticated' where razorpay_subscription_id = 'sub_try';
select ok(tests.al_blocked('try'), 'Razorpay told us once that it was approved: "not found" contradicts that, blocked');
update public.billing_checkout_attempts set status = 'superseded', razorpay_plan_id = null where razorpay_subscription_id = 'sub_try';
select public.billing_check_save(:'adm', 'sub_try', 'not_found', null, 'plan_al_pro');
select ok(tests.al_blocked('try'), 'an older checkout without a saved plan: can never be proven');
select public.billing_checkout_plan('sub_try', 'bad plan!');
select public.billing_checkout_plan('sub_try', 'plan_al_pro');
select public.billing_checkout_plan('sub_try', 'plan_changed');
select is((select razorpay_plan_id from public.billing_checkout_attempts where razorpay_subscription_id = 'sub_try'), 'plan_al_pro', 'the plan of a checkout is saved once and never changes');
select public.billing_check_save(:'adm', 'sub_try', 'not_found', null, 'plan_al_pro');
select tests.al_checkout('try', 'sub_try_2');
select ok(tests.al_blocked('try'), 'another subscription that may charge still blocks');
delete from public.billing_checkout_attempts where razorpay_subscription_id = 'sub_try_2';
insert into public.billing_payments (workspace_id, razorpay_payment_id, razorpay_subscription_id, amount_minor, currency, status)
values (:'ws_try', 'pay_try', 'sub_try', 199900, 'INR', 'captured');
select ok(tests.al_blocked('try'), 'a payment on it: blocked');
delete from public.billing_payments where razorpay_payment_id = 'pay_try';
update public.workspace_billing set razorpay_subscription_id = 'sub_try' where workspace_id = :'ws_try';
select ok(tests.al_blocked('try'), 'linked to the plan: blocked');
update public.workspace_billing set razorpay_subscription_id = null where workspace_id = :'ws_try';
select is(tests.al_delete('try'), 'AL try', 'all of it holds: the coach can be deleted');

-- The way out: the last message got lost ---------------------------------------------------------------------------------------------
select tests.al_new('lost') as ws_lost \gset
select tests.al_pay('lost');
select results_eq(format($$select subscription_id from public.claim_billing_running() where workspace_id = %L$$, :'ws_lost'), $$values ('sub_lost'::text)$$,
  'a running plan is read by the daily check');
select is((select count(*)::int from public.claim_billing_running() where workspace_id = :'ws_lost'), 0, 'and then not again');
update private.billing_subscription_checks set checked_at = now() - interval '7 days' where subscription_id = 'sub_lost';
select is((select count(*)::int from public.claim_billing_running() where workspace_id = :'ws_lost'), 1, 'until a week later');
update private.billing_subscription_checks set checked_at = now() - interval '7 days';
select is((select bool_and(b.status in ('active', 'past_due')) from public.claim_billing_running(100) c join public.workspace_billing b using (workspace_id)), true, 'only running plans: the others have their own check');
select public.billing_check_save(null, 'sub_lost', 'ended', 'cancelled');
select is(tests.al_kinds('lost'), 'ended_not_saved', 'ended at Razorpay, not saved here: listed, also while the plan runs');
select ok(tests.al_blocked('lost'), 'and it blocks until it is saved');
select tests.al('lost', 'cancelled', tests.al_sub('sub_lost'), 'al_lost_end');
select is(tests.al_kinds('lost'), 'none', 'saved: gone from the list');
select is(tests.al_delete('lost'), 'AL lost', 'and the coach can be deleted');
update public.app_config set billing_enabled = false;
select is((select count(*)::int from public.claim_billing_running()), 0, 'billing off: nothing is claimed');
update public.app_config set billing_enabled = true;

-- What is saved about a check -------------------------------------------------------------------------------------------------------------
select throws_ok(format($$select public.billing_check_save(%L, 'sub_never_ours', 'ended')$$, :'adm'), 'P0002', null, 'not one of our subscriptions: refused');
select throws_ok(format($$select public.billing_check_save(%L, 'sub_lap', 'fine')$$, :'adm'), '23514', null, 'an answer we do not know: refused');
select public.billing_check_save(:'adm', 'sub_lap', 'there', 'a new status, or text');
select is((select last_status from public.admin_billing_list(:'ws_lap') where kind = 'deletion_blocked'), 'other', 'an unknown status is not saved as it came');
select results_eq(format($$select admin_id::text, details ->> 'subscription_id', details ->> 'answer', details ->> 'workspace_id' from public.admin_audit_log
  where action = 'check_billing_subscription' and details ->> 'subscription_id' = 'sub_lap'$$),
  format($$values (%L::text, 'sub_lap'::text, 'there'::text, %L::text)$$, :'adm', :'ws_lap'), 'a press of an admin is in the audit trail; the daily check is not');
select is(public.billing_check_target(:'adm', 'sub_lap'), jsonb_build_object('workspace_id', :'ws_lap', 'plan_id', 'plan_al_pro'), 'the lookup gives the coach and the plan');

-- Mark handled ----------------------------------------------------------------------------------------------------------------------------
update public.admin_secure_sessions set code_at = now() - interval '11 minutes' where user_id = :'adm';
select throws_ok(format($$select public.admin_billing_mark_handled('event', %L, 'done')$$, :'ev_flag'), '42501', 'admin: fresh code needed', 'a code over 10 minutes old: asked again');
select lives_ok('select * from public.admin_billing_list()', 'the list itself needs no new code');
update public.admin_secure_sessions set code_at = now() where user_id = :'adm';
select throws_ok(format($$select public.admin_billing_mark_handled('event', %L, '  x ')$$, :'ev_flag'), '22023', 'note_required', 'a note is required');
select throws_ok(format($$select public.admin_billing_mark_handled('event', %L, null)$$, :'ev_flag'), '22023', 'note_required', 'no note at all: refused');
select throws_ok(format($$select public.admin_billing_mark_handled('event', %L, %L)$$, :'ev_flag', repeat('x', 501)), '22023', 'note_required', 'nor a note that is too long');
select throws_ok(format($$select public.admin_billing_mark_handled('event', %L, 'refunded to ann@upi')$$, :'ev_flag'), '22023', 'note_private', 'an email or UPI id in the note: refused');
select throws_ok(format($$select public.admin_billing_mark_handled('event', %L, 'called 98765 43210')$$, :'ev_flag'), '22023', 'note_private', 'a phone number: refused');
select throws_ok(format($$select public.admin_billing_mark_handled('event', %L, 'card 4111 1111 1111 1111')$$, :'ev_flag'), '22023', 'note_private', 'a card number: refused');
select throws_ok(format($$select public.admin_billing_mark_handled('plan', %L, 'done')$$, :'ev_flag'), '22023', 'unknown_kind', 'another kind of row: refused');
select throws_ok(format($$select public.admin_billing_mark_handled('event', %L, 'done')$$, :'ev_dead'), '55000', 'not_on_the_list', 'given up, so nothing is saved yet: refused');
select throws_ok(format($$select public.admin_billing_mark_handled('event', %L, 'done')$$, :'ev_fine'), '55000', 'not_on_the_list', 'nothing wrong with it: refused');
select public.admin_billing_mark_handled('event', :'ev_flag', ' Refunded pay_x on 2026-12-26 10:30 ');
select results_eq(format($$select handled_at, handled_by::text, handled_note, flag from public.billing_events where id = %L$$, :'ev_flag'),
  format($$values (now(), %L::text, 'Refunded pay_x on 2026-12-26 10:30'::text, 'charge_after_cancel'::text)$$, :'adm'), 'saved: when, who and the note; the flag stays');
select is(tests.al_kinds('ev'), 'gave_up', 'and it leaves the list');
select throws_ok(format($$select public.admin_billing_mark_handled('event', %L, 'again')$$, :'ev_flag'), '55000', 'not_on_the_list', 'the first note is never replaced');
select public.admin_billing_mark_handled('receipt', :'held', 'Sent by hand');
select is(tests.al_kinds('mail'), 'none', 'a held receipt can be handled too');
select is((select status || ' ' || reason from public.billing_email_outbox where id = :'held'), 'skipped amount_differs', 'it is not sent');
select results_eq($$select details ->> 'kind', details ->> 'about' from public.admin_audit_log where action = 'handle_billing_item' order by id$$,
  $$values ('event'::text, 'al_flag'::text), ('receipt', 'receipt:pay_mail')$$, 'both are in the audit trail');
select ok(not exists (select 1 from public.admin_audit_log where action = 'handle_billing_item' and details::text ~ 'Refunded|Sent by hand'), 'without the note');
select throws_ok(format($$update public.billing_events set handled_at = now() where id = %L$$, :'ev_unknown'), '23514', null, 'handled without who and a note: impossible');

-- The big list, and what it never shows -------------------------------------------------------------------------------------------------------
select ok(exists (select 1 from public.admin_billing_list() where workspace_id = :'ws_lap' and kind = 'deletion_blocked'), 'the big list has every coach');
select ok((select min(n) filter (where kind = 'gave_up') > max(n) filter (where kind = 'deletion_blocked') and min(n) filter (where kind = 'flagged') > max(n) filter (where kind = 'deletion_blocked')
  from (select kind, row_number() over () as n from public.admin_billing_list()) l), 'money first, what is stuck last');
update public.workspaces set is_test = true where id = :'ws_lap';
select ok(not exists (select 1 from public.admin_billing_list() where workspace_id = :'ws_lap'), 'but no test workspaces');
select ok(exists (select 1 from public.admin_billing_list(:'ws_lap') where kind = 'deletion_blocked'), 'which the Delete dialog does show');
select is((select count(*)::int from public.admin_billing_list(null, 1)), 1, 'the limit counts');
select tests.al_second('mail', 'sub_mail');
select ok((select string_agg(to_jsonb(l)::text, ' ') from (select * from public.admin_billing_list() union all select * from public.admin_billing_list(:'ws_mail')) l)
  !~ '"4242"|@|IN"|card_|upi|payload', 'no card, UPI, email or message anywhere in it');

select * from finish();
rollback;
