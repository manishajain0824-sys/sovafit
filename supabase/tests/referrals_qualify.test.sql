-- Coach referrals, R3 (20261219800000_referrals_qualify_job.sql): each payment keeps what it was for (tier, interval,
-- price book, list price, promo); the hourly job moves referrals signed_up -> paid_once -> qualified -> rewarded with
-- the same rules as referredQualification (2nd full-price monthly + 14 days, or full-price yearly + 45 days, B still
-- paying, nothing refunded or disputed), voids self (same UPI), refunds, disputes, the 4th referral and test/comped
-- referrers, flags a shared card, voids an unused month after a refund, expires months after 90 days, and does nothing
-- while switched off. Only pg_cron runs it.
begin;
select plan(50);

-- A workspace with its own owner, on the INR price book 1.
create or replace function tests.rq_ws(p_name text) returns uuid language plpgsql as $$
declare
  ws uuid := tests.create_workspace(p_name, tests.create_user(lower(replace(p_name, ' ', '-')) || '@rq.local', p_name || ' Owner'));
begin
  update public.workspace_billing set market = 'inr', price_book = 1 where workspace_id = ws;
  return ws;
end;
$$;
-- A payment on the workspace's monthly or yearly Solo subscription, `days_ago` days ago.
create or replace function tests.rq_pay(ws uuid, p_interval text, amount bigint, days_ago integer,
  p_status text default 'captured', p_upi text default null, p_last4 text default null) returns uuid
language plpgsql as $$
declare
  v_sub text := 'sub_' || p_interval || '_' || ws;
  v_id uuid;
begin
  if not exists (select 1 from public.billing_checkout_attempts where razorpay_subscription_id = v_sub) then
    insert into public.billing_checkout_attempts (workspace_id, razorpay_subscription_id, tier_code, interval, market)
    values (ws, v_sub, 'solo', p_interval::public.billing_interval, 'inr');
  end if;
  insert into public.billing_payments (razorpay_payment_id, workspace_id, workspace_name, razorpay_subscription_id,
    amount_minor, currency, status, upi_id, card_network, card_last4, card_issuer_country, paid_at)
  values ('pay_' || gen_random_uuid(), ws, 'x', v_sub, amount, 'INR', p_status, p_upi,
    case when p_last4 is not null then 'visa' end, p_last4, case when p_last4 is not null then 'IN' end,
    now() - make_interval(days => days_ago))
  returning id into v_id;
  return v_id;
end;
$$;
create or replace function tests.rq_refer(a uuid, b uuid) returns uuid language sql as $$
  insert into public.referrals (referrer_workspace, referred_workspace) values (a, b) returning id;
$$;
create or replace function tests.rq_status(b uuid) returns text language sql as $$
  select status || coalesce(':' || void_reason, '') from public.referrals where referred_workspace = b;
$$;

select tests.rq_ws('RQ A') as a \gset
select tests.rq_ws('RQ B') as b \gset
select tests.rq_ws('RQ C') as c \gset
select tests.rq_ws('RQ D') as d \gset
select tests.rq_ws('RQ E') as e \gset
select tests.rq_ws('RQ F') as f \gset
select tests.rq_ws('RQ K') as k \gset
select tests.rq_ws('RQ L') as l \gset
select tests.rq_ws('RQ M') as m \gset
select tests.rq_ws('RQ N') as n \gset
select tests.rq_ws('RQ P') as p \gset
select tests.rq_ws('RQ Q') as q \gset
select tests.rq_ws('RQ S') as s \gset
select tests.rq_ws('RQ T') as t \gset
select tests.rq_ws('RQ U') as u \gset
select tests.rq_ws('RQ V') as v \gset

-- Structure, grants, the job -------------------------------------------------------------------------------------------
select is((select count(*)::int from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
  cross join unnest(array['anon', 'authenticated', 'service_role']) r(role)
  where ns.nspname = 'private' and p.proname in ('referral_qualify', 'referral_qualify_one', 'billing_payments_snapshot')
    and has_function_privilege(r.role, p.oid, 'execute')), 0, 'no API role can run the job or the snapshot trigger');
select is((select count(*)::int from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
  where ns.nspname = 'private' and p.proname in ('referral_qualify', 'referral_qualify_one', 'billing_payments_snapshot')
    and p.prosecdef and p.proconfig @> array['search_path=""']), 3, 'all three run as definer with an empty search_path');
select is((select schedule || ' ' || command from cron.job where jobname = 'billing-referral-qualify'),
  '53 * * * * select private.referral_qualify()', 'hourly at :53 (off the quarter hours)');

-- What a payment was for ----------------------------------------------------------------------------------------------
select tests.rq_pay(:'k', 'month', 149900, 1) as pk \gset
select is((select array[tier_code::text, interval::text, price_book::text, list_amount_minor::text, coalesce(promo_code, '-')]
  from public.billing_payments where id = :'pk'), array['solo', 'month', '1', '149900', '-'],
  'a payment keeps its tier, interval, price book and list price');
update public.workspace_billing set promo_code = 'HALF' where workspace_id = :'k';
select tests.rq_pay(:'k', 'month', 74950, 0) as pk2 \gset
select is((select array[list_amount_minor::text, promo_code] from public.billing_payments where id = :'pk2'),
  array['149900', 'HALF'], 'a discounted payment keeps the promo that explains it');
select tests.rq_pay(:'k', 'month', 149900, 0) as pk3 \gset
select is((select promo_code from public.billing_payments where id = :'pk3'), null::text,
  'a full-price payment while a promo is on the account names no promo');
update public.workspace_billing set promo_code = null where workspace_id = :'k';
insert into public.billing_payments (razorpay_payment_id, workspace_id, workspace_name, razorpay_subscription_id, amount_minor,
  currency, status, paid_at) values ('rq_unknown', :'k', 'x', 'sub_nobody', 149900, 'INR', 'captured', now());
select is((select list_amount_minor from public.billing_payments where razorpay_payment_id = 'rq_unknown'), null::bigint,
  'a subscription without a checkout attempt has no list price (never full price)');
insert into public.billing_payments (razorpay_payment_id, workspace_id, workspace_name, razorpay_subscription_id, amount_minor,
  currency, status, paid_at) values ('rq_usd', :'k', 'x', 'sub_month_' || :'k', 149900, 'USD', 'captured', now());
select is((select list_amount_minor from public.billing_payments where razorpay_payment_id = 'rq_usd'), null::bigint,
  'a payment in the wrong currency has no list price');
select lives_ok($$insert into public.billing_payments (razorpay_payment_id, workspace_id, workspace_name, amount_minor,
  currency, status, paid_at) values ('rq_bare', null, 'gone', 100, 'INR', 'captured', now())$$,
  'a payment with no workspace or subscription still records');

-- Switched off --------------------------------------------------------------------------------------------------------
select tests.rq_refer(:'a', :'b');
select tests.rq_pay(:'b', 'month', 149900, 60);
select tests.rq_pay(:'b', 'month', 149900, 30);
update public.workspace_billing set status = 'active' where workspace_id = :'b';
update public.app_config set billing_enabled = true, referrals_enabled = false;
select is(private.referral_qualify(), 0, 'referrals off: the job does nothing');
select is(tests.rq_status(:'b'), 'signed_up', 'referrals off: nothing moved');
update public.app_config set billing_enabled = true, referrals_enabled = true;

-- The rules -------------------------------------------------------------------------------------------------------------
-- B: 2nd full-price monthly 30 days ago, paying -> rewarded.
-- C: one full-price monthly -> paid_once.
-- D: 2nd monthly 10 days ago -> paid_once (14 days not up).
-- E: 2nd monthly 30 days ago but past_due -> paid_once.
-- F: only discounted payments -> signed_up.
select tests.rq_refer(:'a', :'c');
select tests.rq_pay(:'c', 'month', 149900, 5);
select tests.rq_refer(:'a', :'d');
select tests.rq_pay(:'d', 'month', 149900, 40);
select tests.rq_pay(:'d', 'month', 149900, 10);
update public.workspace_billing set status = 'active' where workspace_id = :'d';
select tests.rq_refer(:'l', :'e');
select tests.rq_pay(:'e', 'month', 149900, 60);
select tests.rq_pay(:'e', 'month', 149900, 30);
update public.workspace_billing set status = 'past_due' where workspace_id = :'e';
select tests.rq_refer(:'l', :'f');
select tests.rq_pay(:'f', 'month', 74950, 60);
select tests.rq_pay(:'f', 'month', 74950, 30);
update public.workspace_billing set status = 'active' where workspace_id = :'f';
-- M: yearly 46 days ago -> rewarded. N: yearly 40 days ago -> paid_once.
select tests.rq_refer(:'l', :'m');
select tests.rq_pay(:'m', 'year', 1499000, 46);
update public.workspace_billing set status = 'active' where workspace_id = :'m';
select tests.rq_refer(:'l', :'n');
select tests.rq_pay(:'n', 'year', 1499000, 40);
update public.workspace_billing set status = 'active' where workspace_id = :'n';
-- P: refunded -> void refund. Q: lost dispute -> void dispute. S: paid with A's UPI -> void self.
select tests.rq_refer(:'k', :'p');
select tests.rq_pay(:'p', 'month', 149900, 60, 'refunded');
select tests.rq_refer(:'k', :'q');
select tests.rq_pay(:'q', 'month', 149900, 60, 'dispute_lost');
select tests.rq_pay(:'k', 'month', 149900, 3, 'captured', 'Coach@okbank');
select tests.rq_refer(:'k', :'s');
select tests.rq_pay(:'s', 'month', 149900, 60, 'captured', ' coach@OKBANK');
-- T: same card as its referrer U, otherwise qualifies -> rewarded and flagged.
select tests.rq_pay(:'u', 'month', 149900, 3, 'captured', null, '4242');
select tests.rq_refer(:'u', :'t');
select tests.rq_pay(:'t', 'month', 149900, 60, 'captured', null, '4242');
select tests.rq_pay(:'t', 'month', 149900, 30);
update public.workspace_billing set status = 'active' where workspace_id = :'t';

select ok(private.referral_qualify() > 0, 'the job runs');
select is(tests.rq_status(:'b'), 'rewarded', '2nd full-price monthly + 14 days, still paying: rewarded');
select is((select array[c.status, c.source, (c.referrer_workspace = :'a')::text] from public.referral_credits c
  join public.referrals r on r.id = c.referral_id where r.referred_workspace = :'b'),
  array['pending', 'referral', 'true'], 'A got one pending month for B');
select is((select array[free_months_earned, free_months_used] from public.workspace_billing where workspace_id = :'a'),
  array[1, 0], 'A''s counts follow');
select ok((select qualified_at is not null and rewarded_at is not null and first_paid_at is not null
  from public.referrals where referred_workspace = :'b'), 'the dates are recorded');
select is(tests.rq_status(:'c'), 'paid_once', 'one full-price payment: paid once');
select is(tests.rq_status(:'d'), 'paid_once', '2nd payment 10 days ago: still waiting (14 days)');
select is(tests.rq_status(:'e'), 'paid_once', 'B past due: waits, earns nothing');
select is(tests.rq_status(:'f'), 'signed_up', 'discounted payments never count');
select is(tests.rq_status(:'m'), 'rewarded', 'full-price yearly + 45 days: rewarded');
select is(tests.rq_status(:'n'), 'paid_once', 'yearly 40 days ago: waiting');
select is(tests.rq_status(:'p'), 'void:refund', 'a refund voids it');
select is(tests.rq_status(:'q'), 'void:dispute', 'a lost dispute voids it');
select is(tests.rq_status(:'s'), 'void:self', 'the referrer''s UPI id paying for the invited coach voids it');
select is((select status || ':' || array_to_string(flags, ',') from public.referrals where referred_workspace = :'t'),
  'rewarded:card_match', 'the same card only flags it for an admin');
select is((select count(*)::int from public.referral_credits where referrer_workspace in (:'k', :'l')), 1,
  'only the earned ones made a month (L for M)');

select is(private.referral_qualify(), 0, 'running again changes nothing');
select is((select count(*)::int from public.referral_credits), 3, 'no second month for the same referral');

-- Waiting ones move on later
update public.billing_payments set paid_at = paid_at - interval '5 days' where workspace_id = :'d';
update public.workspace_billing set status = 'active' where workspace_id = :'e';
select is(private.referral_qualify(), 2, 'D''s 14 days are up and E pays again');
select is(tests.rq_status(:'d'), 'rewarded', 'D is rewarded');
select is(tests.rq_status(:'e'), 'rewarded', 'E is rewarded once paying again');

-- The cap and the referrer
-- A has B and D. One more makes 3; the 4th is void.
select tests.rq_ws('RQ G') as g \gset
select tests.rq_ws('RQ H') as h \gset
select tests.rq_refer(:'a', :'g');
select tests.rq_pay(:'g', 'month', 149900, 60);
select tests.rq_pay(:'g', 'month', 149900, 30);
update public.workspace_billing set status = 'active' where workspace_id = :'g';
select private.referral_qualify();
select tests.rq_refer(:'a', :'h');
select tests.rq_pay(:'h', 'month', 149900, 60);
select tests.rq_pay(:'h', 'month', 149900, 30);
update public.workspace_billing set status = 'active' where workspace_id = :'h';
select private.referral_qualify();
select is(tests.rq_status(:'g'), 'rewarded', 'the 3rd referral earns');
select is(tests.rq_status(:'h'), 'void:cap_reached', 'the 4th is void: cap reached (D4)');
select is((select free_months_earned from public.workspace_billing where workspace_id = :'a'), 3, 'A has 3 months');

select tests.rq_ws('RQ W') as w \gset
update public.workspace_billing set status = 'comped' where workspace_id = :'v';
select tests.rq_refer(:'v', :'w');
select tests.rq_pay(:'w', 'month', 149900, 60);
select tests.rq_pay(:'w', 'month', 149900, 30);
update public.workspace_billing set status = 'active' where workspace_id = :'w';
select private.referral_qualify();
select is(tests.rq_status(:'w'), 'void:referrer_not_eligible', 'a comped (partner) referrer earns nothing');

-- After the month is granted
-- B refunds: A's unused month for B is void, and so is the referral.
update public.billing_payments set status = 'refunded'
where id = (select id from public.billing_payments where workspace_id = :'b' order by paid_at desc limit 1);
-- D's month was used before D disputed: not taken back, flagged.
update public.referral_credits set status = 'claiming', claimed_at = now()
where referral_id = (select id from public.referrals where referred_workspace = :'d');
update public.referral_credits set status = 'applied', applied_at = now(), period_end_after = now() + interval '30 days'
where referral_id = (select id from public.referrals where referred_workspace = :'d');
update public.billing_payments set status = 'dispute_lost'
where id = (select id from public.billing_payments where workspace_id = :'d' order by paid_at desc limit 1);
-- G's month is being claimed (R4) when G refunds: left alone, flagged.
update public.referral_credits set status = 'claiming', claimed_at = now()
where referral_id = (select id from public.referrals where referred_workspace = :'g');
update public.billing_payments set status = 'refunded'
where id = (select id from public.billing_payments where workspace_id = :'g' order by paid_at desc limit 1);
select is(private.referral_qualify(), 3, 'the job sees all three');
select is((select r.status || ':' || array_to_string(r.flags, ',') || ':' || c.status from public.referrals r
  join public.referral_credits c on c.referral_id = r.id where r.referred_workspace = :'g'),
  'rewarded:refund_after_reward:claiming', 'a month being claimed is never voided under the claim');
select is((select c.status || ':' || c.void_reason from public.referral_credits c
  join public.referrals r on r.id = c.referral_id where r.referred_workspace = :'b'), 'void:refund',
  'B refunded: A''s unused month is void');
select is(tests.rq_status(:'b'), 'void:refund', 'and the referral reads "not counted"');
select is((select r.status || ':' || array_to_string(r.flags, ',') || ':' || c.status from public.referrals r
  join public.referral_credits c on c.referral_id = r.id where r.referred_workspace = :'d'),
  'rewarded:refund_after_reward:applied', 'a used month is not taken back; the referral is flagged');
select is(private.referral_qualify(), 0, 'flagged once, not every hour');

-- Alias accounts: the referrer's other invited coaches count as the referrer (plan review M1)
select tests.rq_ws('RQ Y') as y \gset
select tests.rq_ws('RQ Y1') as y1 \gset
select tests.rq_ws('RQ Y2') as y2 \gset
select tests.rq_ws('RQ Y3') as y3 \gset
select tests.rq_ws('RQ Y4') as y4 \gset
select tests.rq_refer(:'y', :'y1');
select tests.rq_refer(:'y', :'y2');
select tests.rq_refer(:'y', :'y3');
select tests.rq_refer(:'y', :'y4');
select tests.rq_pay(:'y1', 'month', 149900, 20, 'captured', 'twin@okbank');
select tests.rq_pay(:'y2', 'month', 149900, 20, 'captured', 'TWIN@okbank');
select tests.rq_pay(:'y3', 'month', 149900, 20, 'captured', null, '1111');
select tests.rq_pay(:'y4', 'month', 149900, 20, 'captured', null, '1111');
select private.referral_qualify();
select is(array[tests.rq_status(:'y1'), tests.rq_status(:'y2')], array['void:self', 'void:self'],
  'two coaches A invited, paid from one UPI id: both void');
select is((select array_agg(status || ':' || array_to_string(flags, ',') order by referred_workspace = :'y4')
  from public.referrals where referred_workspace in (:'y3', :'y4')), array['paid_once:card_match', 'paid_once:card_match'],
  'two of A''s invited coaches on one card: both flagged');

-- A test workspace is never counted, even if it became one after signing up
select tests.rq_ws('RQ Z') as z \gset
select tests.rq_refer(:'y', :'z');
select tests.rq_pay(:'z', 'month', 149900, 60);
select tests.rq_pay(:'z', 'month', 149900, 30);
update public.workspace_billing set status = 'active' where workspace_id = :'z';
update public.workspaces set is_test = true where id = :'z';
select private.referral_qualify();
select is(tests.rq_status(:'z'), 'void:not_allowed', 'an invited test workspace: void');

-- One failing referral is logged and skipped; the rest of the run goes on
select tests.rq_ws('RQ O') as o \gset
select tests.rq_ws('RQ O1') as o1 \gset
select tests.rq_ws('RQ O2') as o2 \gset
select tests.rq_refer(:'o', :'o1') as o1_ref \gset
select tests.rq_refer(:'o', :'o2');
select tests.rq_pay(:'o1', 'month', 149900, 60);
select tests.rq_pay(:'o1', 'month', 149900, 30);
select tests.rq_pay(:'o2', 'month', 149900, 60);
select tests.rq_pay(:'o2', 'month', 149900, 30);
update public.workspace_billing set status = 'active' where workspace_id in (:'o1', :'o2');
create function tests.rq_boom() returns trigger language plpgsql as $$
begin
  if new.referral_id::text = current_setting('tests.rq_fail', true) then
    raise exception 'boom';
  end if;
  return new;
end;
$$;
create trigger rq_boom before insert on public.referral_credits for each row execute function tests.rq_boom();
select set_config('tests.rq_fail', :'o1_ref', true);
select lives_ok('select private.referral_qualify()', 'a referral that fails does not stop the hourly run');
select is(array[tests.rq_status(:'o1'), tests.rq_status(:'o2')], array['signed_up', 'rewarded'],
  'the failing one is left as it was, the next one is rewarded');
select ok((select checked_at is not null from public.referrals where id = :'o1_ref'),
  'the failing one is marked as looked at, so it can''t hold the front of the queue');
drop trigger rq_boom on public.referral_credits;

-- Small batches still reach every referral (least recently looked at first)
select tests.rq_ws('RQ R1') as r1 \gset
select tests.rq_ws('RQ R2') as r2 \gset
select tests.rq_refer(:'y', :'r1');
select tests.rq_refer(:'y', :'r2');
select private.referral_qualify(1);
select private.referral_qualify(1);
select is((select count(*)::int from public.referrals where referred_workspace in (:'r1', :'r2') and checked_at is not null),
  2, 'two runs of 1 look at both new referrals, not the same old one twice');

-- 90 days (D3)
insert into public.referral_credits (referrer_workspace, source, earned_at) values (:'u', 'admin', now() - interval '91 days');
select private.referral_qualify();
select is((select status from public.referral_credits where referrer_workspace = :'u' and source = 'admin'), 'expired',
  'a month not used in 90 days expires');

select * from finish();
rollback;
