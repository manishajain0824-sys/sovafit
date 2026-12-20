-- Audit 2026-12-19 db 1: a trial / Free workspace whose subscription was authenticated and then cancelled, halted or
-- completed before the first charge must be able to start a new checkout (it used to stay "subscription_pending" forever).
begin;
select plan(12);

create or replace function tests.ba(p_ws uuid, p_intent text, p_facts jsonb, p_event text) returns jsonb
language plpgsql as $$
begin
  insert into public.billing_events (razorpay_event_id, event_type, payload)
  values (p_event, 'test.' || p_intent, '{}') on conflict (razorpay_event_id) do nothing;
  return public.billing_apply(p_ws, p_intent, p_facts, p_event);
end;
$$;
create or replace function tests.ba_row(p_ws uuid) returns public.workspace_billing language sql as $$
  select * from public.workspace_billing where workspace_id = p_ws;
$$;
update public.billing_tiers set razorpay_plan_id = 'plan_t_' || market || '_' || code || '_' || interval where interval is not null;
update public.app_config set billing_enabled = true;

select tests.create_user('sc-c1@t.local', 'SC One') as c1 \gset
select tests.create_workspace('SC One', :'c1') as ws1 \gset
select tests.create_user('sc-c2@t.local', 'SC Two') as c2 \gset
select tests.create_workspace('SC Two', :'c2') as ws2 \gset
select tests.create_user('sc-c3@t.local', 'SC Three') as c3 \gset
select tests.create_workspace('SC Three', :'c3') as ws3 \gset
select tests.create_user('sc-c4@t.local', 'SC Four') as c4 \gset
select tests.create_workspace('SC Four', :'c4') as ws4 \gset
update public.workspace_billing set market = 'inr' where workspace_id in (:'ws1', :'ws2', :'ws3', :'ws4');
update public.workspace_billing set status = 'free' where workspace_id = :'ws3';
insert into public.billing_checkout_attempts (workspace_id, razorpay_subscription_id, tier_code, interval, market) values
  (:'ws1', 'sc_1', 'solo', 'month', 'inr'), (:'ws2', 'sc_2', 'solo', 'month', 'inr'),
  (:'ws3', 'sc_3', 'solo', 'month', 'inr'), (:'ws4', 'sc_4', 'solo', 'month', 'inr');

-- Cancelled before the first charge (trialing) ----------------------------------------------------------------------
select tests.ba(:'ws1', 'authenticated', '{"subscription_id":"sc_1","plan_id":"plan_t_inr_solo_month"}', 'sc_e1');
select is((tests.ba_row(:'ws1')).razorpay_subscription_id, 'sc_1', 'setup: the subscription is linked while it waits for its first charge');
select throws_ok(format($$select private.billing_checkout_tier(%L, %L, 'solo', 'month')$$, :'ws1', :'c1'), '55000', 'subscription_pending',
  'setup: a new checkout is refused while that subscription is live');
select is(tests.ba(:'ws1', 'cancelled', '{"subscription_id":"sc_1"}', 'sc_e2') ->> 'ok', 'true', 'cancelled before the first charge: applied');
select is((tests.ba_row(:'ws1')).razorpay_subscription_id, null, 'cancelled before the first charge: the dead subscription is unlinked');
select is((tests.ba_row(:'ws1')).pending_tier_code, null, 'cancelled before the first charge: no tier left pending');
select is((select status from public.billing_checkout_attempts where razorpay_subscription_id = 'sc_1'), 'abandoned', 'cancelled before the first charge: the attempt is abandoned');
select lives_ok(format($$select private.billing_checkout_tier(%L, %L, 'solo', 'month')$$, :'ws1', :'c1'), 'cancelled before the first charge: a new checkout is allowed');
select is((tests.ba_row(:'ws1')).status, 'trialing'::public.billing_status, 'cancelled before the first charge: the trial is untouched');

-- Halted, then completed, on a trial and on a Free workspace --------------------------------------------------------
select tests.ba(:'ws2', 'authenticated', '{"subscription_id":"sc_2","plan_id":"plan_t_inr_solo_month"}', 'sc_e3');
select tests.ba(:'ws2', 'halted', '{"subscription_id":"sc_2"}', 'sc_e4');
select lives_ok(format($$select private.billing_checkout_tier(%L, %L, 'solo', 'month')$$, :'ws2', :'c2'), 'halted before the first charge: a new checkout is allowed');
select tests.ba(:'ws3', 'authenticated', '{"subscription_id":"sc_3","plan_id":"plan_t_inr_solo_month"}', 'sc_e5');
select tests.ba(:'ws3', 'completed', '{"subscription_id":"sc_3"}', 'sc_e6');
select lives_ok(format($$select private.billing_checkout_tier(%L, %L, 'solo', 'month')$$, :'ws3', :'c3'), 'completed before the first charge on a Free workspace: a new checkout is allowed');

-- An event for a subscription that is not the stored one unlinks nothing -------------------------------------------
select tests.ba(:'ws4', 'authenticated', '{"subscription_id":"sc_4","plan_id":"plan_t_inr_solo_month"}', 'sc_e7');
select is(tests.ba(:'ws4', 'cancelled', '{"subscription_id":"someone_elses"}', 'sc_e8') ->> 'reason', 'unknown_subscription', 'a cancel for another subscription is refused');
select is((tests.ba_row(:'ws4')).razorpay_subscription_id, 'sc_4', 'and leaves the live one linked');

select * from finish();
rollback;
