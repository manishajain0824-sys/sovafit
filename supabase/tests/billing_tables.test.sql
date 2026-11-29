begin;
select plan(68);

select tests.create_user('bt-coach@t.local', 'BT Coach') as coach \gset
select tests.create_user('bt-coach2@t.local', 'BT Coach Two') as coach2 \gset
select tests.create_user('bt-client@t.local', 'BT Client') as client \gset
select tests.create_workspace('BT One', :'coach') as ws1 \gset
select tests.create_workspace('BT Two', :'coach2') as ws2 \gset
select tests.add_client(:'ws1', :'client');

-- Rows a statement returns/changes, or the SQLSTATE it failed with.
create function tests.bt_run(q text) returns text
language plpgsql as $$
declare n int;
begin
  execute q;
  get diagnostics n = row_count;
  return n::text;
exception when others then
  return sqlstate;
end;
$$;

-- Fixture rows (as the test owner, like the service role would write them)
insert into public.workspace_billing (workspace_id, market, status, tier_code) values
  (:'ws1', 'usd', 'trialing', 'free'), (:'ws2', 'inr', 'free', 'free')
  on conflict (workspace_id) do update set market = excluded.market, status = excluded.status, tier_code = excluded.tier_code;
insert into public.paused_clients (workspace_id, user_id) values (:'ws1', :'client'), (:'ws2', :'client');
insert into public.billing_events (razorpay_event_id, event_type, payload, workspace_id, workspace_name)
  values ('evt_1', 'subscription.charged', '{}', :'ws1', 'BT One');
insert into public.billing_payments (razorpay_payment_id, workspace_id, workspace_name, amount_minor, currency, status)
  values ('pay_1', :'ws1', 'BT One', 2900, 'USD', 'captured');
insert into public.referrals (referrer_workspace, referred_workspace, status) values (:'ws1', :'ws2', 'signed_up');
insert into public.promo_codes (code, kind, value) values ('BTPROMO', 'percent_off', 20);
insert into public.promo_redemptions (workspace_id, promo_code_id)
  values (:'ws1', (select id from public.promo_codes where code = 'BTPROMO'));

-- Structure: tables and RLS
select has_table('public', t, t || ' exists') from unnest(array['billing_tiers','workspace_billing','paused_clients',
  'billing_events','billing_payments','referrals','promo_codes','promo_redemptions']) t;
select ok((select relrowsecurity from pg_class where oid = ('public.' || t)::regclass), t || ' has RLS on')
  from unnest(array['billing_tiers','workspace_billing','paused_clients','billing_events','billing_payments',
  'referrals','promo_codes','promo_redemptions']) t;

-- Catalog
select is((select count(*)::int from public.billing_tiers), 14, 'billing_tiers has 14 rows');
select is((select count(*)::int from public.billing_tiers where code = 'free' and interval is null and amount_minor = 0
  and client_limit = 5 and price_book = 1 and razorpay_plan_id is null), 2, 'two free rows (usd, inr), null interval, 0, limit 5');
select results_eq($$select market::text, code::text, interval::text, amount_minor, client_limit from public.billing_tiers
  where code <> 'free' order by market::public.billing_market, client_limit, interval::public.billing_interval$$,
$$values
 ('usd','solo','month',2900::bigint,15),('usd','solo','year',29000,15),
 ('usd','pro','month',3900,30),('usd','pro','year',39000,30),
 ('usd','studio','month',4900,50),('usd','studio','year',49000,50),
 ('inr','solo','month',149900,15),('inr','solo','year',1499000,15),
 ('inr','pro','month',199900,30),('inr','pro','year',1999000,30),
 ('inr','studio','month',249900,50),('inr','studio','year',2499000,50)$$,
 'paid tier prices and limits are exact');
select is((select count(*)::int from public.billing_tiers where price_book = 1 and active and razorpay_plan_id is null), 14,
  'all rows are price book 1, active, with no Razorpay plan yet');
select throws_ok($$insert into public.billing_tiers (code, market, interval, amount_minor, client_limit)
  values ('solo', 'usd', null, 1, 1)$$, '23514', null, 'a paid tier needs an interval');
select throws_ok($$insert into public.billing_tiers (code, market, interval, amount_minor, client_limit)
  values ('solo', 'usd', 'month', 1, 1)$$, '23505', null, 'a tier row is unique per price book, market, tier, interval');

-- Uniques
select throws_ok(format($$insert into public.promo_redemptions (workspace_id, promo_code_id)
  values (%L, (select id from public.promo_codes where code = 'BTPROMO'))$$, :'ws1'), '23505', null, 'one promo per workspace');
select throws_ok(format($$insert into public.referrals (referrer_workspace, referred_workspace, status)
  values (%L, %L, 'signed_up')$$, :'ws1', :'ws2'), '23505', null, 'one referral per referred workspace');
select throws_ok($$insert into public.billing_events (razorpay_event_id, event_type, payload) values ('evt_1', 'x', '{}')$$,
  '23505', null, 'webhook event id is unique');
select throws_ok($$insert into public.billing_payments (razorpay_payment_id, amount_minor, currency, status)
  values ('pay_1', 1, 'USD', 'captured')$$, '23505', null, 'payment id is unique');
update public.workspace_billing set razorpay_subscription_id = 'sub_1' where workspace_id = :'ws1';
select throws_ok(format($$update public.workspace_billing set razorpay_subscription_id = 'sub_1' where workspace_id = %L$$, :'ws2'),
  '23505', null, 'a subscription id belongs to one workspace');

-- Switches
select is((select billing_enabled from public.app_config), false, 'billing_enabled starts false');
select is((select billing_enforced from public.app_config), false, 'billing_enforced starts false');

-- Tax records survive workspace deletion
select tests.create_user('bt-coach3@t.local', 'BT Coach Three') as coach3 \gset
select tests.create_workspace('BT Gone', :'coach3') as ws3 \gset
insert into public.billing_payments (razorpay_payment_id, workspace_id, workspace_name, amount_minor, currency, status)
  values ('pay_gone', :'ws3', 'BT Gone', 100, 'USD', 'captured');
insert into public.billing_events (razorpay_event_id, event_type, payload, workspace_id, workspace_name)
  values ('evt_gone', 'subscription.charged', '{}', :'ws3', 'BT Gone');
insert into public.workspace_billing (workspace_id, market, status, tier_code) values (:'ws3', 'usd', 'free', 'free')
  on conflict (workspace_id) do update set status = excluded.status;
delete from public.workspaces where id = :'ws3';
select is((select workspace_id is null and workspace_name = 'BT Gone' from public.billing_payments where razorpay_payment_id = 'pay_gone'),
  true, 'payment survives workspace deletion with a name snapshot');
select is((select count(*)::int from public.workspace_billing where workspace_id = :'ws3'), 0, 'billing row cascades with the workspace');
select is((select workspace_id is null and workspace_name = 'BT Gone' from public.billing_events where razorpay_event_id = 'evt_gone'),
  true, 'webhook event survives workspace deletion with a name snapshot');

-- Coach reads
select tests.act_as(:'coach');
select is((select count(*)::int from public.workspace_billing where workspace_id = :'ws1'), 1, 'coach reads own workspace_billing');
select is((select count(*)::int from public.workspace_billing where workspace_id = :'ws2'), 0, 'coach cannot read another workspace_billing');
select is((select count(*)::int from public.paused_clients where workspace_id = :'ws1'), 1, 'coach reads own paused_clients');
select is((select count(*)::int from public.paused_clients where workspace_id = :'ws2'), 0, 'coach cannot read another paused_clients');
select is(tests.bt_run('select 1 from public.' || t), '42501', 'coach cannot read ' || t)
  from unnest(array['billing_events','billing_payments','referrals','promo_codes','promo_redemptions']) t;
reset role;

-- Client reads nothing
select tests.act_as(:'client');
select is((select count(*)::int from public.workspace_billing), 0, 'client sees no workspace_billing');
select is((select count(*)::int from public.paused_clients), 0, 'client sees no paused_clients');
reset role;

-- Authenticated cannot write anywhere
select tests.act_as(:'coach');
select is(tests.bt_run(format('insert into public.%I select * from public.%I limit 0', t, t)), '42501', 'authenticated cannot insert into ' || t)
  from unnest(array['billing_tiers','workspace_billing','paused_clients','billing_events','billing_payments','referrals',
  'promo_codes','promo_redemptions']) t;
select is(tests.bt_run(format('update public.%1$I set %2$I = %2$I', t,
  (select a.attname from pg_attribute a where a.attrelid = ('public.' || t)::regclass and a.attnum = 1))),
  '42501', 'authenticated cannot update ' || t)
  from unnest(array['billing_tiers','workspace_billing','paused_clients','billing_events','billing_payments','referrals',
  'promo_codes','promo_redemptions']) t;
select is(tests.bt_run(format('delete from public.%I', t)), '42501', 'authenticated cannot delete from ' || t)
  from unnest(array['billing_tiers','workspace_billing','paused_clients','billing_events','billing_payments','referrals',
  'promo_codes','promo_redemptions']) t;
select is(tests.bt_run('update public.app_config set billing_enforced = true'), '42501', 'authenticated cannot flip a switch');
reset role;

select * from finish();
rollback;
