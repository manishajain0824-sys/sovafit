-- 20261224236000_billing_email_outbox.sql: which payments and cancels queue an email, that each is sent once, the yearly
-- reminder, and who can touch any of it. What one connection can't show: two claims at the same instant. The second
-- claim here comes after the first in the same transaction, and the row lock is checked in the function's text.
begin;
select plan(86);

-- Helpers -------------------------------------------------------------------------------------------------------------
-- A coach on INR with one checkout ('month' or 'year', Pro), found by its label.
create or replace function tests.eo_new(p_label text, p_every public.billing_interval default 'month') returns uuid
language plpgsql as $$
declare v uuid := tests.create_workspace('EO ' || p_label, tests.create_user('eo-' || p_label || '@t.local', 'Eo ' || p_label));
begin
  update public.workspace_billing set market = 'inr' where workspace_id = v;
  insert into public.billing_checkout_attempts (workspace_id, razorpay_subscription_id, tier_code, interval, market)
  values (v, 'sub_' || p_label, 'pro', p_every, 'inr');
  return v;
end; $$;
create or replace function tests.eo_ws(p_label text) returns uuid language sql as $$
  select id from public.workspaces where name = 'EO ' || p_label; $$;
create or replace function tests.eo(p_label text, p_intent text, p_facts jsonb, p_event text) returns text
language plpgsql as $$
declare r jsonb;
begin
  insert into public.billing_events (razorpay_event_id, event_type, payload)
  values (p_event, 'test.' || p_intent, '{}') on conflict (razorpay_event_id) do nothing;
  r := public.billing_apply(tests.eo_ws(p_label), p_intent, p_facts, p_event);
  -- Not 'ok': a select that only prints it would count as a test (TAP).
  return coalesce(r ->> 'flag', r ->> 'reason', case when r ? 'duplicate' then 'duplicate' end, 'applied');
end; $$;
-- A charge paid 10 days ago for a period of p_days that ends p_left days from now, at the full price.
create or replace function tests.eo_charge(p_label text, p_pay text, p_left integer default 20, p_days integer default 30,
  p_more jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('subscription_id', 'sub_' || p_label, 'plan_id', bt.razorpay_plan_id,
    'period_end', now() + make_interval(days => p_left), 'event_at', now(),
    'payment', jsonb_build_object('id', p_pay, 'amount_minor', bt.amount_minor, 'currency', 'INR', 'status', 'captured',
      'method', 'card', 'card_network', 'Visa', 'card_last4', '4242', 'card_issuer_country', 'IN', 'upi_id', 'secret@upi',
      'paid_at', now() - interval '10 days', 'invoice_paid_at', now() - interval '10 days',
      'period_start', now() + make_interval(days => p_left - p_days), 'period_end', now() + make_interval(days => p_left))
      || p_more)
  from public.billing_checkout_attempts a join public.billing_tiers bt
    on bt.code = a.tier_code and bt.interval = a.interval and bt.market = 'inr' and bt.price_book = 1
  where a.razorpay_subscription_id = 'sub_' || p_label; $$;
create or replace function tests.eo_sub(p_label text, p_more jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('subscription_id', 'sub_' || p_label, 'event_at', now(), 'ended_at', now()) || p_more; $$;
create or replace function tests.eo_open(p_label text) returns uuid language sql as $$
  select (public.billing_cancel_open(tests.eo_ws(p_label), (select user_id from public.workspace_members
    where workspace_id = tests.eo_ws(p_label) and role = 'owner')) ->> 'request_id')::uuid; $$;
-- Every row of a workspace: 'receipt:queued cancelled:skipped/date_unverified'.
create or replace function tests.eo_rows(p_label text) returns text language sql as $$
  select coalesce(string_agg(kind || ':' || status || coalesce('/' || reason, ''), ' ' order by kind, email_key), 'none')
  from public.billing_email_outbox where workspace_id = tests.eo_ws(p_label); $$;
-- Claims, and returns the keys it got for one workspace.
create or replace function tests.eo_claim(p_label text) returns text language sql as $$
  select coalesce(string_agg(c.email_key, ' ' order by c.email_key), 'none') from public.claim_billing_emails() c
  join public.billing_email_outbox o on o.id = c.id where o.workspace_id = tests.eo_ws(p_label); $$;
-- Nothing left over from an earlier block may take part in the next claim.
create or replace function tests.eo_clear() returns void language sql as $$
  update public.billing_email_outbox set status = 'sent', reason = null, sent_at = now() where status in ('queued', 'sending'); $$;

update public.billing_tiers set razorpay_plan_id = 'plan_eo_' || market || '_' || code || '_' || interval
where interval is not null and price_book = 1;

-- Access --------------------------------------------------------------------------------------------------------------
select tests.eo_new('acc') as ws \gset
select tests.eo_new('other') as ws2 \gset
select user_id as owner from public.workspace_members where workspace_id = :'ws' and role = 'owner' \gset
select user_id as other from public.workspace_members where workspace_id = :'ws2' and role = 'owner' \gset
select tests.create_user('eo-staff@t.local', 'EO Staff') as staff \gset
select tests.create_user('eo-client@t.local', 'EO Client') as client \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws', :'staff', 'staff'), (:'ws', :'client', 'client');

create or replace function tests.eo_denied(p_role text, p_user uuid) returns integer language plpgsql as $$
declare n integer := 0; q text;
begin
  if p_user is not null then perform tests.act_as(p_user); end if;
  execute format('set local role %I', p_role);
  foreach q in array array['select 1 from public.billing_email_outbox', 'insert into public.billing_email_outbox default values',
      'update public.billing_email_outbox set attempts = 0', 'delete from public.billing_email_outbox',
      'select 1 from public.claim_billing_emails()', 'select public.billing_email_sent(gen_random_uuid())',
      'select public.billing_email_retry(gen_random_uuid())'] loop
    begin execute q; exception when insufficient_privilege then n := n + 1; when others then null; end;
  end loop;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return n;
end; $$;
select is(tests.eo_denied('anon', null), 7, 'signed out: denied everywhere');
select is(tests.eo_denied('authenticated', u::uuid), 7, l || ': denied everywhere')
from (values (:'client', 'a client'), (:'staff', 'staff'), (:'other', 'another workspace''s coach'), (:'owner', 'the owner')) x (u, l);
select is(tests.eo_denied('service_role', null), 4, 'the server has the three functions and no direct access to the table');
select ok((select c.relrowsecurity and not exists (select 1 from pg_policy p where p.polrelid = c.oid)
  from pg_class c where c.oid = 'public.billing_email_outbox'::regclass), 'row security on, no policies');
select ok(not has_table_privilege(r, 'public.billing_email_outbox', 'select, insert, update, delete, truncate'), r || ': no right on the table')
from unnest(array['anon', 'authenticated', 'service_role']) r;
select is((select count(*)::int from pg_proc p where p.oid in ('private.billing_emails_on()'::regprocedure,
    'private.billing_queue_receipt(uuid)'::regprocedure,
    'private.billing_queue_cancelled(uuid, text, public.billing_tier, public.billing_interval, text)'::regprocedure,
    'private.billing_reminder_due(public.workspace_billing)'::regprocedure, 'private.billing_queue_reminders()'::regprocedure,
    'private.billing_owner_contact(uuid)'::regprocedure, 'private.billing_apply(uuid, text, jsonb, text)'::regprocedure)
  and 'search_path=""' = any (p.proconfig) and not has_function_privilege('anon', p.oid, 'execute')
  and not has_function_privilege('authenticated', p.oid, 'execute')), 7, 'the private functions: empty search_path, not for users');
select is((select count(*)::int from pg_proc p where p.oid in ('public.claim_billing_emails()'::regprocedure,
    'public.billing_email_sent(uuid)'::regprocedure, 'public.billing_email_retry(uuid)'::regprocedure)
  and p.prosecdef and 'search_path=""' = any (p.proconfig)), 3, 'the public functions: definer, empty search_path');
select is((select array_agg(a.attname::text) from pg_attribute a where a.attrelid = 'public.billing_email_outbox'::regclass
  and a.attnum > 0 and a.attname ~ '(address|name|upi|card|phone|recipient|user)'), null, 'the table has no column for a person or a payment method');

-- Everything off --------------------------------------------------------------------------------------------------------
select results_eq('select billing_enabled, billing_emails_enabled from public.app_config', 'values (false, false)', 'both switches start off');
update public.workspace_billing set status = 'active', tier_code = 'pro', interval = 'year', razorpay_subscription_id = 'sub_other',
  current_period_end = now() + interval '5 days' where workspace_id = :'ws2';
select is(private.billing_queue_reminders(), 0, 'billing off: the reminder job does nothing');
update public.app_config set billing_emails_enabled = true;
select is(private.billing_queue_reminders(), 0, 'billing off, emails on: still nothing');
update public.app_config set billing_enabled = true, billing_cancel_enabled = true, billing_emails_enabled = false;
select is(private.billing_queue_reminders(), 0, 'billing on, emails off: nothing');
select tests.eo_new('off');
select is(tests.eo('off', 'charged', tests.eo_charge('off', 'pay_off'), 'off1'), 'applied', 'emails off: a payment is applied');
select is(tests.eo('off', 'cancelled', tests.eo_sub('off'), 'off2'), 'applied', 'and a cancel');
select is((select count(*)::int from public.billing_email_outbox), 0, 'emails off: nothing is queued');
update public.app_config set billing_emails_enabled = true;
select is((select count(*)::int from public.claim_billing_emails()), 0, 'switching on later sends nothing about the past');
update public.workspace_billing set status = 'free', tier_code = 'free', interval = null where workspace_id = :'ws2';
select is((select command || ' @ ' || schedule from cron.job where jobname = 'billing-yearly-reminders'),
  'select private.billing_queue_reminders() @ 41 * * * *', 'the hourly job only calls a database function');
select is((select count(*)::int from pg_proc p where p.oid in ('private.billing_queue_reminders()'::regprocedure,
    'public.claim_billing_emails()'::regprocedure, 'private.billing_queue_receipt(uuid)'::regprocedure)
  and p.prosrc ~* '(net\.|http|vault)'), 0, 'nothing here calls outside the database');

-- Receipts --------------------------------------------------------------------------------------------------------------
select is(tests.eo('acc', 'charged', tests.eo_charge('acc', 'pay_acc'), 'acc1'), 'applied', 'a payment is applied');
select is(tests.eo_rows('acc'), 'receipt:queued', 'and queues one receipt');
select is(tests.eo('acc', 'charged', tests.eo_charge('acc', 'pay_acc'), 'acc1'), 'duplicate', 'the same event again');
select is(tests.eo('acc', 'charged', tests.eo_charge('acc', 'pay_acc'), 'acc1b'), 'applied', 'the same payment in another event');
select is(tests.eo_rows('acc'), 'receipt:queued', 'still one receipt');
select results_eq($$select o.email_key, o.plan_tier::text, o.plan_interval::text, bp.razorpay_payment_id from public.billing_email_outbox o
  join public.billing_payments bp on bp.id = o.payment_id$$, $$values ('receipt:pay_acc'::text, 'pro'::text, 'month'::text, 'pay_acc'::text)$$,
  'it belongs to the saved payment');
-- Random ids and clock fractions can hold '4242' by chance: they are cut out, every other value is still searched.
select ok(not exists (select 1 from public.billing_email_outbox o where regexp_replace(o::text,
  '[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|:\d\d\.\d+', '', 'g') ~ '(@|4242|Eo acc)'), 'no address, name or card in the row');
select throws_ok(format($$insert into public.billing_email_outbox (workspace_id, kind, email_key, razorpay_subscription_id, plan_tier, plan_interval)
  values (%L, 'receipt', 'receipt:x', 'sub_acc', 'pro', 'month')$$, :'ws'), '23514', null, 'a receipt without a saved payment is impossible');
select throws_ok(format($$insert into public.billing_email_outbox (workspace_id, kind, email_key, payment_id, razorpay_subscription_id, plan_tier, plan_interval)
  values (%L, 'receipt', 'receipt:y', gen_random_uuid(), 'sub_acc', 'pro', 'month')$$, :'ws'), '23503', null, 'also with a made-up payment');
select is(tests.eo('acc', 'charged', tests.eo_charge('acc', 'x') - 'payment', 'acc2'), 'applied', 'a charge event without a payment');
select is(tests.eo_rows('acc'), 'receipt:queued', 'queues nothing');
select is(tests.eo('acc', 'charged', tests.eo_charge('acc', 'pay_acc_twice'), 'acc3'), 'applied', 'a double charge is recorded');
select is(tests.eo_rows('acc'), 'receipt:queued receipt:skipped/double_charge', 'its receipt is held for a person');
select tests.eo_new(l) from unnest(array['np', 'cc', 'cu']) l;
select tests.eo('np', 'charged', tests.eo_charge('np', 'pay_np', 20, 30, '{"period_start":null,"period_end":null}'), 'np1');
select is(tests.eo_rows('np'), 'receipt:skipped/period_unknown', 'a payment without its period: held');
select tests.eo('cc', 'charged', tests.eo_charge('cc', 'pay_cc', 20, 30, '{"amount_minor":500}'), 'cc1');
select is(tests.eo_rows('cc'), 'receipt:skipped/amount_differs', 'not the plan''s price (a card check): held');
select tests.eo('cc', 'charged', tests.eo_charge('cc', 'pay_cc2'), 'cc2');
select is(tests.eo_rows('cc'), 'receipt:skipped/amount_differs receipt:queued', 'the real payment for that time still gets its receipt');
select is(tests.eo('cu', 'charged', tests.eo_charge('cu', 'pay_cu', 20, 30, '{"currency":"USD"}'), 'cu1'), 'currency_mismatch', 'a refused charge');
select is(tests.eo_rows('cu'), 'none', 'is saved, without a receipt');

-- Cancelled -------------------------------------------------------------------------------------------------------------
select tests.eo_new(l) from unnest(array['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7']) l;
select tests.eo(l, 'charged', tests.eo_charge(l, 'pay_' || l), l || 'a') from unnest(array['c1', 'c2', 'c4', 'c5', 'c7']) l;
select tests.eo_open('c1');
select is(tests.eo_rows('c1'), 'receipt:queued', 'asking to cancel queues nothing yet');
select tests.eo('c1', 'cancelled', tests.eo_sub('c1'), 'c1b');
select is(tests.eo_rows('c1'), 'cancelled:queued receipt:queued', 'the confirmed cancel queues one email');
select tests.eo('c1', 'cancelled', tests.eo_sub('c1'), 'c1c');
select is(tests.eo_rows('c1'), 'cancelled:queued receipt:queued', 'a second cancel event: no second email');
select is(tests.eo('c1', 'charged', tests.eo_charge('c1', 'pay_c1late', 50, 30, jsonb_build_object('paid_at', now(), 'invoice_paid_at', now())),
  'c1d'), 'charge_after_cancel', 'charged after the cancel');
select is(tests.eo_rows('c1'), 'cancelled:queued receipt:queued', 'no receipt for it');
select tests.eo('c2', 'completed', tests.eo_sub('c2'), 'c2b');
select is(tests.eo_rows('c2'), 'receipt:queued', 'a plan that ran its full course was not cancelled: no such email');
select tests.eo('c3', 'authenticated', tests.eo_sub('c3', '{"plan_id":"plan_eo_inr_pro_month"}'), 'c3a');
select tests.eo('c3', 'cancelled', tests.eo_sub('c3'), 'c3b');
select is(tests.eo_rows('c3'), 'none', 'a chosen plan cancelled in the trial: no email');
update public.workspace_billing set status = 'comped' where workspace_id = tests.eo_ws('c4');
select tests.eo('c4', 'cancelled', tests.eo_sub('c4'), 'c4b');
select is(tests.eo_rows('c4'), 'receipt:queued', 'a comped workspace: no email');
-- c5: the charge has no invoice time, so the end date is not certain.
update public.billing_payments set invoice_paid_at = null where razorpay_payment_id = 'pay_c5';
select is(tests.eo('c5', 'cancelled', tests.eo_sub('c5'), 'c5b'), 'charge_after_cancel_unverified', 'the end date is not proven');
select is(tests.eo_rows('c5'), 'cancelled:skipped/date_unverified receipt:queued', 'so the email is held for a person');
-- c6: payment failed and the paid time is over.
select tests.eo('c6', 'charged', tests.eo_charge('c6', 'pay_c6', -1), 'c6a');
select tests.eo('c6', 'pending', tests.eo_sub('c6'), 'c6b');
select tests.eo('c6', 'cancelled', tests.eo_sub('c6'), 'c6c');
select is(tests.eo_rows('c6'), 'cancelled:queued receipt:queued', 'cancelled after a failed payment: one email');

-- What a claim returns ----------------------------------------------------------------------------------------------------
-- c7: a refund before the email goes out.
update public.billing_payments set status = 'refunded' where razorpay_payment_id = 'pay_c7';
update public.billing_email_outbox set created_at = now() - interval '7 days' where email_key = 'receipt:pay_c4';
select tests.add_client(tests.eo_ws('c1'), tests.create_user('eo-client2@t.local', 'EO Client Two'));
create temp table eo_got as select * from public.claim_billing_emails();
select results_eq($$select email, first_name, amount_minor, currency, method, card_network, card_last4, payment_id, period_end, renews_at, renews_amount_minor
  from eo_got where email_key = 'receipt:pay_acc'$$,
  $$select 'eo-acc@t.local'::text, coalesce(p.first_name, ''), bt.amount_minor, 'INR'::text, 'card'::text, 'Visa'::text, '4242'::text, 'pay_acc'::text,
      now() + interval '20 days', now() + interval '20 days', bt.amount_minor
    from public.billing_tiers bt, public.profiles p join auth.users u on u.id = p.id
    where bt.code = 'pro' and bt.interval = 'month' and bt.market = 'inr' and bt.price_book = 1 and u.email = 'eo-acc@t.local'$$,
  'a receipt: the owner''s address, looked up now, the payment and the next one');
select results_eq($$select plan_tier::text, plan_interval::text, cancelled_at, paid_until, active_clients, renews_at, amount_minor
  from eo_got where email_key = 'cancelled:sub_c1'$$,
  $$values ('pro'::text, 'month'::text, now(), now() + interval '20 days', 1, null::timestamptz, null::bigint)$$, 'a cancel: the plan, until when, no next payment');
select results_eq($$select plan_tier::text, paid_until from eo_got where email_key = 'cancelled:sub_c6'$$,
  $$values ('pro'::text, null::timestamptz)$$, 'no paid time left: the plan''s name without a date');
select is((select renews_at from eo_got where email_key = 'receipt:pay_c1'), null, 'a receipt on a cancelled plan names no next payment');
select is(tests.eo_rows('c7'), 'receipt:skipped/payment_changed', 'refunded before it was sent: no receipt');
select is(tests.eo_rows('c4'), 'receipt:skipped/too_old', 'waiting for a week: not sent any more');
select is((select count(*)::int from eo_got where email_key in ('receipt:pay_c7', 'receipt:pay_c4', 'cancelled:sub_c5', 'receipt:pay_acc_twice')), 0,
  'nothing held or dropped is returned');

-- Sent once -------------------------------------------------------------------------------------------------------------
select is(tests.eo_claim('acc'), 'none', 'a second claim gets nothing the first one took');
select ok((select p.prosrc ~ 'for update skip locked' from pg_proc p where p.oid = 'public.claim_billing_emails()'::regprocedure),
  'and at the same moment it passes over locked rows');
select id as mail from public.billing_email_outbox where email_key = 'receipt:pay_acc' \gset
update public.billing_email_outbox set claimed_at = now() - interval '29 minutes' where id = :'mail';
select is(tests.eo_claim('acc'), 'none', 'the run may still be sending: 29 minutes');
update public.billing_email_outbox set claimed_at = now() - interval '30 minutes', first_claimed_at = now() - interval '30 minutes' where id = :'mail';
select is(tests.eo_claim('acc'), 'receipt:pay_acc', 'the run died: after 30 minutes it is taken again, with the same key');
select is((select attempts from public.billing_email_outbox where id = :'mail'), 2, 'the second attempt');
select public.billing_email_retry(:'mail');
select is(tests.eo_claim('acc'), 'receipt:pay_acc', 'the send was refused: the next run takes it, same key');
select is((select first_claimed_at from public.billing_email_outbox where id = :'mail'), now() - interval '30 minutes', 'the first attempt''s time is kept');
select public.billing_email_sent(:'mail');
select public.billing_email_retry(:'mail');
update public.billing_email_outbox set claimed_at = now() - interval '2 hours' where id = :'mail';
select is(tests.eo_claim('acc'), 'none', 'sent: never again, not even after a late failure report');
select results_eq(format('select status, sent_at from public.billing_email_outbox where id = %L', :'mail'), $$values ('sent'::text, now())$$, 'it stays sent');
select throws_ok('select public.billing_email_sent(gen_random_uuid())', 'P0002', null, 'an unknown email: refused');
select id as mail2 from public.billing_email_outbox where email_key = 'receipt:pay_c2' \gset
update public.billing_email_outbox set claimed_at = now() - interval '1 hour', first_claimed_at = now() - interval '20 hours' where id = :'mail2';
select is(tests.eo_claim('c2'), 'none', '20 hours after the first attempt: no more tries');
select is(tests.eo_rows('c2'), 'receipt:failed/gave_up', 'and it is marked for a person');
select tests.eo_new('q');
select throws_ok('select public.billing_email_sent(' || quote_literal((select id from public.billing_email_outbox where email_key = 'receipt:pay_acc_twice')) || ')',
  'P0002', null, 'an email nobody claimed can''t be marked sent');

-- 20 per run
select tests.eo_clear();
select tests.eo_new('n' || i) from generate_series(1, 22) i;
select tests.eo('n' || i, 'charged', tests.eo_charge('n' || i, 'pay_n' || i), 'n' || i || 'a') from generate_series(1, 22) i;
update public.app_config set billing_emails_enabled = false;
select is((select count(*)::int from public.claim_billing_emails()), 0, 'emails switched off: a claim returns nothing');
update public.app_config set billing_emails_enabled = true;
select is((select count(*)::int from public.claim_billing_emails()), 20, 'one run takes 20 at most');
select is((select count(*)::int from public.claim_billing_emails()), 2, 'the next one takes the rest');

-- An owner without an address
select tests.eo_clear();
select tests.eo('q', 'charged', tests.eo_charge('q', 'pay_q'), 'q1');
delete from public.workspace_members where workspace_id = tests.eo_ws('q') and role = 'owner';
select is(tests.eo_claim('q'), 'none', 'no owner: nobody to write to');
select is(tests.eo_rows('q'), 'receipt:skipped/no_address', 'and the row says so');

-- The yearly reminder ---------------------------------------------------------------------------------------------------
select tests.eo_new(l, 'year') from unnest(array['y7', 'y8', 'y1', 'y0', 'yc', 'yo', 'yn', 'yp']) l;
select tests.eo_new('m7');
select tests.eo(l, 'charged', tests.eo_charge(l, 'pay_' || l, d, 365), l || 'a')
from (values ('y7', 7), ('y8', 8), ('y1', 1), ('y0', 0), ('yc', 5), ('yo', 5), ('yn', 5), ('yp', 5)) x (l, d);
select tests.eo('m7', 'charged', tests.eo_charge('m7', 'pay_m7', 5), 'm7a');
select tests.eo_clear();
update public.workspace_billing set cancel_at_period_end = true where workspace_id = tests.eo_ws('yn');
update public.workspace_billing set status = 'past_due' where workspace_id = tests.eo_ws('yp');
select tests.eo('yc', 'cancelled', tests.eo_sub('yc'), 'yc0');
select private.billing_queue_reminders();
select is((select string_agg(email_key, ' ' order by email_key) from public.billing_email_outbox where kind = 'renewal_reminder'),
  (select string_agg('reminder:sub_' || l || ':' || to_char((now() + make_interval(days => d)) at time zone 'utc', 'YYYY-MM-DD'), ' ' order by l)
   from (values ('y1', 1), ('y7', 7), ('yo', 5)) x (l, d)),
  'active yearly plans that renew in 1 to 7 days; not monthly, sooner, later, cancelled, ending or past due');
select is(private.billing_queue_reminders(), 0, 'the next run adds none');
select tests.eo_open('yo') as req \gset
select is((select string_agg(c.email_key, ' ') from public.claim_billing_emails() c where c.kind = 'renewal_reminder' and c.email_key like '%sub_yo:%'), null,
  'a cancel in progress: the reminder waits');
select is(tests.eo_rows('yo'), 'receipt:sent renewal_reminder:queued', 'it is still queued');
select public.billing_cancel_failed(:'req');
select ok(exists (select 1 from public.claim_billing_emails() c where c.email_key like 'reminder:sub_yo:%' and c.renews_at = now() + interval '5 days'
  and c.renews_amount_minor > 0 and c.card_last4 = '4242'), 'the cancel did not go through: the reminder goes, with the date, price and card');
-- Cancelled after a run died: the second attempt sends nothing.
update public.billing_email_outbox set claimed_at = now() - interval '31 minutes' where kind = 'renewal_reminder' and email_key like '%sub_yo:%';
select tests.eo('yo', 'cancelled', tests.eo_sub('yo'), 'yoc');
select is(tests.eo_claim('yo'), 'cancelled:sub_yo', 'after a cancel only the cancel email goes');
select is(tests.eo_rows('yo'), 'cancelled:sending receipt:sent renewal_reminder:skipped/no_longer_due', 'and the reminder is dropped');
-- Queued, then the renewal date moves on: about the wrong date.
update public.billing_email_outbox set status = 'queued', claimed_at = null where email_key like 'reminder:sub_y7:%';
update public.workspace_billing set current_period_end = now() + interval '372 days' where workspace_id = tests.eo_ws('y7');
select is(tests.eo_claim('y7'), 'none', 'already renewed: no reminder');

-- Deleting the workspace
delete from public.workspaces where id = :'ws';
select is((select count(*)::int from public.billing_email_outbox where workspace_id = :'ws'), 0, 'its emails go with the workspace');

select * from finish();
rollback;
