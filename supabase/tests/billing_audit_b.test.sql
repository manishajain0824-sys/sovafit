-- Billing audit 21 Dec 2026, PR B (20261224231000_billing_audit_b.sql): M5 secrets columns of workspace_billing are not
-- readable by coaches; M1 a trial ending with a Solo subscription waiting keeps its limit for 48 h and sends no
-- "trial ended" email; M2 the reconcile claim and the admin "needs attention" list.
begin;
select plan(35);

select tests.create_user('bb-owner@t.local', 'BB Admin') as adm \gset
insert into public.admin_users (user_id, role) values (:'adm', 'owner');
select tests.create_user('bb-c1@t.local', 'BB One') as c1 \gset
select tests.create_workspace('BB One', :'c1') as ws1 \gset
select tests.create_user('bb-c2@t.local', 'BB Two') as c2 \gset
select tests.create_workspace('BB Two', :'c2') as ws2 \gset
select tests.create_user('bb-c3@t.local', 'BB Three') as c3 \gset
select tests.create_workspace('BB Three', :'c3') as ws3 \gset
select tests.create_user('bb-c4@t.local', 'BB Four') as c4 \gset
select tests.create_workspace('BB Four', :'c4') as ws4 \gset

-- M5 -------------------------------------------------------------------------------------------------------------------
select ok(not has_column_privilege('authenticated', 'public.workspace_billing', col, 'select'), 'M5: coaches cannot read ' || col)
from unnest(array['razorpay_customer_id', 'razorpay_subscription_id', 'replacement_subscription_id', 'normalised_email',
  'signup_ip_country', 'comp_reason', 'market_flag', 'promo_discount']) col;
select ok(has_column_privilege('authenticated', 'public.workspace_billing', col, 'select'), 'M5: coaches still read ' || col)
from unnest(array['status', 'trial_ends_at', 'market', 'tier_code', 'current_period_end']) col;

update public.app_config set billing_enabled = true;

-- M1: Solo waiting for its first charge ---------------------------------------------------------------------------------
update public.workspace_billing set status = 'trialing', trial_ends_at = now() - interval '1 hour',
  pending_tier_code = 'solo', razorpay_subscription_id = 'sub_bb1' where workspace_id = :'ws1';
update public.workspace_billing set status = 'trialing', trial_ends_at = now() - interval '1 hour' where workspace_id = :'ws2';
select is(private.client_limit(:'ws1'), 15, 'M1: one hour after the trial, with Solo waiting: still 15');
select is(private.client_limit(:'ws2'), 5, 'M1: one hour after the trial, nothing waiting: 5');
select is(private.billing_expire_trials(), 1, 'M1: the job ends only the trial with nothing waiting');
select is((select status::text from public.workspace_billing where workspace_id = :'ws1'), 'trialing', 'M1: the waiting one stays trialing');
select is((select status::text from public.workspace_billing where workspace_id = :'ws2'), 'free', 'M1: the other is on Free');
select is((select count(*)::int from public.claim_trial_emails() where workspace_id = :'ws2' and kind = 'trial_ended'), 1,
  'M1: "trial ended" goes to the coach with nothing waiting');
select is((select count(*)::int from public.claim_trial_emails() where workspace_id = :'ws1'), 0, 'M1: none to the one with Solo waiting');
update public.workspace_billing set trial_ends_at = now() - interval '49 hours' where workspace_id = :'ws1';
select is(private.client_limit(:'ws1'), 5, 'M1: after 48 h the limit drops');
select is(private.billing_expire_trials(), 1, 'M1: and the job ends the trial');
select is((select count(*)::int from public.claim_trial_emails() where workspace_id = :'ws1' and kind = 'trial_ended'), 0,
  'M1: still no "trial ended": a subscription is on its way');

-- M2: reconcile claim ---------------------------------------------------------------------------------------------------
update public.workspace_billing set status = 'active', tier_code = 'solo', interval = 'month',
  current_period_end = now() - interval '3 days', razorpay_subscription_id = 'sub_bb3' where workspace_id = :'ws3';
update public.workspace_billing set status = 'active', tier_code = 'solo', interval = 'month',
  current_period_end = now() + interval '10 days', razorpay_subscription_id = 'sub_bb4' where workspace_id = :'ws4';
select is((select count(*)::int from public.claim_billing_reconcile() where workspace_id = :'ws3'), 1, 'M2: a paid plan a day past its period end is checked');
select is((select count(*)::int from public.claim_billing_reconcile() where workspace_id = :'ws4'), 0, 'M2: a plan inside its period is not');
update public.workspace_billing set status = 'past_due', past_due_since = now() - interval '5 days',
  current_period_end = now() + interval '10 days' where workspace_id = :'ws4';
select is((select count(*)::int from public.claim_billing_reconcile() where workspace_id = :'ws4'), 1, 'M2: past due for 4 days is checked');
insert into public.billing_events (razorpay_event_id, event_type, payload, received_at, processed_at, flag)
values ('reconcile_sub_bb3_period_behind_2026-12-20', 'reconcile.period_behind', '{}', now() - interval '1 day', now(), 'reconcile_period_behind');
select is((select count(*)::int from public.claim_billing_reconcile() where workspace_id = :'ws3'), 0, 'M2: flagged period-behind in the last 7 days: skipped');
update public.billing_events set received_at = now() - interval '8 days' where razorpay_event_id like 'reconcile_sub_bb3%';
select is((select count(*)::int from public.claim_billing_reconcile() where workspace_id = :'ws3'), 1, 'M2: checked again after 7 days');
select ok(not has_function_privilege('authenticated', 'public.claim_billing_reconcile(integer)', 'execute')
  and has_function_privilege('service_role', 'public.claim_billing_reconcile(integer)', 'execute'), 'M2: only the service role claims');
select ok(exists (select 1 from cron.job where jobname = 'billing-reconcile' and schedule = '47 4 * * *'), 'M2: the daily job is scheduled');

update public.app_config set billing_enabled = false;
select is((select count(*)::int from public.claim_billing_reconcile()), 0, 'M2: billing off: nothing is claimed');
update public.app_config set billing_enabled = true;

-- M2: admin list ---------------------------------------------------------------------------------------------------------
insert into public.billing_events (razorpay_event_id, event_type, payload, workspace_id, workspace_name, received_at, processed_at, attempts, flag)
values ('bb-dead', 'subscription.charged', '{}', :'ws3', 'BB Three', now() - interval '1 day', null, 10, null),
  ('bb-retrying', 'subscription.charged', '{}', :'ws3', 'BB Three', now() - interval '1 day', null, 3, null),
  ('bb-flag', 'subscription.charged', '{}', :'ws3', 'BB Three', now() - interval '1 day', now(), 1, 'amount_mismatch'),
  ('bb-oldflag', 'subscription.charged', '{}', :'ws3', 'BB Three', now() - interval '40 days', now(), 1, 'amount_mismatch'),
  ('bb-fine', 'subscription.charged', '{}', :'ws3', 'BB Three', now() - interval '1 day', now(), 1, null);
select tests.act_as_aal(:'c1', 'aal2');
select throws_ok('select * from public.admin_billing_attention()', '42501', 'admin: not authorised', 'M2: a coach cannot read the list');
reset role;
select tests.create_user('bb-ro@t.local', 'BB Readonly') as ro \gset
select tests.create_user('bb-sup@t.local', 'BB Support') as sup \gset
insert into public.admin_users (user_id, role) values (:'ro', 'readonly'), (:'sup', 'support');
select tests.act_as_aal(:'ro', 'aal2');
select throws_ok('select * from public.admin_billing_attention()', '42501', 'admin: not authorised', 'M2: a readonly admin is refused (owner only)');
reset role;
select tests.act_as_aal(:'sup', 'aal2');
select throws_ok('select * from public.admin_billing_attention()', '42501', 'admin: not authorised', 'M2: a support admin is refused (owner only)');
reset role;
select tests.act_as_aal(:'adm', 'aal2');
select results_eq($$select razorpay_event_id from public.admin_billing_attention() where razorpay_event_id like 'bb-%' order by 1$$,
  $$values ('bb-dead'), ('bb-flag')$$, 'M2: the list holds the dead and the recently flagged, not the retrying, old-flagged or fine ones');
reset role;

select * from finish();
rollback;
