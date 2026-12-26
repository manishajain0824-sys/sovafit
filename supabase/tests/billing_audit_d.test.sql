-- Billing audit 21 Dec 2026, PR D (20261222100000_billing_audit_d.sql), M4: a coach with a live Razorpay subscription
-- cannot be deleted until it is cancelled.
begin;
select plan(10);

select tests.create_user('dd-adm@t.local', 'DD Admin') as adm \gset
insert into public.admin_users (user_id, role) values (:'adm', 'owner');
select tests.create_user('dd-c@t.local', 'DD Coach') as c \gset
select tests.create_workspace('DD WS', :'c') as ws \gset

select is(private.admin_delete_coach_blocker(:'adm', :'ws'), '', 'no subscription: can be deleted');
update public.workspace_billing set razorpay_subscription_id = 'sub_dd', status = 'active' where workspace_id = :'ws';
select ok(private.admin_delete_coach_blocker(:'adm', :'ws') like '%live Razorpay subscription%', 'active with a subscription: blocked');
update public.workspace_billing set status = 'past_due' where workspace_id = :'ws';
select ok(private.admin_delete_coach_blocker(:'adm', :'ws') like '%live Razorpay subscription%', 'past due: blocked');
update public.workspace_billing set status = 'trialing' where workspace_id = :'ws';
select ok(private.admin_delete_coach_blocker(:'adm', :'ws') like '%live Razorpay subscription%', 'trialing with a Solo subscription waiting: blocked');
update public.workspace_billing set razorpay_subscription_id = null, replacement_subscription_id = 'sub_new' where workspace_id = :'ws';
select ok(private.admin_delete_coach_blocker(:'adm', :'ws') like '%live Razorpay subscription%', 'a replacement subscription counts');
update public.workspace_billing set status = 'cancelled', razorpay_subscription_id = 'sub_dd' where workspace_id = :'ws';
select is(private.admin_delete_coach_blocker(:'adm', :'ws'), '', 'cancelled: can be deleted');
update public.workspace_billing set status = 'free' where workspace_id = :'ws';
select ok(private.admin_delete_coach_blocker(:'adm', :'ws') like '%live Razorpay subscription%', 'free with a subscription waiting for its first charge: blocked');
update public.workspace_billing set status = 'comped' where workspace_id = :'ws';
select is(private.admin_delete_coach_blocker(:'adm', :'ws'), '', 'comped is not blocked (runbook: check Razorpay first)');
update public.workspace_billing set status = 'active' where workspace_id = :'ws';
select throws_ok(format($$select public.admin_delete_coach(%L, %L, 'DD WS')$$, :'adm', :'ws'), '55000', null, 'the delete itself is refused');

-- Another workspace's live subscription does not block this one.
select tests.create_user('dd-c2@t.local', 'DD Coach Two') as c2 \gset
select tests.create_workspace('DD WS Two', :'c2') as ws2 \gset
update public.workspace_billing set razorpay_subscription_id = 'sub_other', status = 'active' where workspace_id = :'ws2';
update public.workspace_billing set status = 'cancelled' where workspace_id = :'ws';
select is(private.admin_delete_coach_blocker(:'adm', :'ws'), '', 'another workspace''s live subscription does not block');

select * from finish();
rollback;
