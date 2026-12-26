-- Billing step 3, PR 4 review fix (20261224233000): at most 5 checkout subscriptions per workspace per hour; reusing an
-- unpaid one is never counted; only the owner can ask; other workspaces are unaffected.
begin;
select plan(9);

select tests.create_user('rl-o@t.local', 'RL Owner') as owner_in \gset
select tests.create_workspace('RL INR', :'owner_in') as ws \gset
select tests.create_user('rl-o2@t.local', 'RL Owner 2') as owner2 \gset
select tests.create_workspace('RL Other', :'owner2') as ws2 \gset
update public.app_config set billing_enabled = true, billing_cancel_enabled = true, billing_checkout_enabled = true;
update public.workspace_billing set market = 'inr' where workspace_id in (:'ws', :'ws2');
insert into public.billing_consent_versions (id, sentence) values ('test-1', 'Test words only.');
update public.billing_tiers set razorpay_plan_id = 'plan_rl_' || market || '_' || code || '_' || interval where interval is not null;

select lives_ok(format($$select public.billing_checkout_prepare(%L, %L, 'solo', 'month')$$, :'ws', :'owner_in'), 'first checkout allowed');
insert into public.billing_checkout_attempts (workspace_id, razorpay_subscription_id, tier_code, interval, market, status)
select :'ws', 'sub_rl_' || g, 'solo', 'month', 'inr', 'superseded' from generate_series(1, 5) g;
select throws_ok(format($$select public.billing_checkout_prepare(%L, %L, 'pro', 'year')$$, :'ws', :'owner_in'),
  '55000', 'too_many_attempts', '5 attempts in the last hour: a sixth is refused');
select lives_ok(format($$select public.billing_checkout_prepare(%L, %L, 'solo', 'month')$$, :'ws2', :'owner2'),
  'another workspace is not affected');

update public.billing_checkout_attempts set created_at = now() - interval '2 hours' where workspace_id = :'ws';
select lives_ok(format($$select public.billing_checkout_prepare(%L, %L, 'pro', 'year')$$, :'ws', :'owner_in'),
  'attempts older than an hour do not count');

-- A reusable unpaid subscription is handed back even at the limit.
update public.billing_checkout_attempts set created_at = now() where workspace_id = :'ws';
update public.billing_checkout_attempts set status = 'created', tier_code = 'studio', interval = 'year'
where razorpay_subscription_id = 'sub_rl_1';
select is(public.billing_checkout_prepare(:'ws', :'owner_in', 'studio', 'year') ->> 'reuse_subscription_id', 'sub_rl_1',
  'at the limit, an unpaid same-plan subscription is reused, not refused');
select is((select jsonb_agg(x order by x) from jsonb_array_elements_text(public.billing_checkout_prepare(:'ws', :'owner_in', 'studio', 'year') -> 'recent_subscription_ids') x),
  '["sub_rl_1","sub_rl_2","sub_rl_3","sub_rl_4","sub_rl_5"]'::jsonb,
  'the recent attempts, created and superseded alike, are listed (a superseded one may be the one the coach paid in another tab)');
select is(public.billing_checkout_prepare(:'ws2', :'owner2', 'solo', 'month') -> 'recent_subscription_ids', '[]'::jsonb, 'none for a workspace without attempts');
select throws_ok(format($$select public.billing_checkout_prepare(%L, %L, 'solo', 'month')$$, :'ws', :'owner2'),
  '42501', null, 'not the owner: refused');
select throws_ok(format($$select public.billing_checkout_prepare(%L, %L, 'solo', 'month')$$, :'ws', :'owner_in'),
  '55000', 'too_many_attempts', 'a different plan at the limit is still refused');

select * from finish();
rollback;
