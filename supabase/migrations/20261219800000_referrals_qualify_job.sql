-- Coach referrals, R3: what a payment was worth when it was taken, and the hourly job that moves referrals along and
-- grants the free month. Needs R2 (20261219600000_referrals_schema.sql). Mirrors packages/shared/src/billing/referrals.ts
-- (PR #538): isFullPricePayment, referredQualification, grantVerdict, creditState, selfReferralVerdict (UPI / card part).
--
-- Inert while app_config.referrals_enabled = false: the job returns at once. The snapshot columns on billing_payments
-- fill whatever the switch says (billing is off in production, so there are no rows to backfill). Nothing here calls
-- Razorpay or sends email; claiming a month is R4, the reminder emails before a month expires are R6.

set lock_timeout = '5s';

-- 1. What each payment was for ------------------------------------------------------------------------------------------
-- "Full price" can't be read from today's billing_tiers row: the coach may have changed tier or price book since. So
-- each payment keeps its tier, interval, price book and list price, filled by a trigger from the subscription's checkout
-- attempt (one subscription = one plan: plan changes make a new subscription) and the workspace's price book. A trigger
-- rather than a change to billing_apply, so billing's open PRs and this one never replace each other's function.
alter table public.billing_payments
  add column tier_code public.billing_tier,
  add column interval public.billing_interval,
  add column price_book integer,
  add column list_amount_minor bigint check (list_amount_minor is null or list_amount_minor >= 0),
  add column promo_code text;

create function private.billing_payments_snapshot() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_attempt public.billing_checkout_attempts%rowtype;
  v_book integer;
  v_promo text;
begin
  select * into v_attempt from public.billing_checkout_attempts a
  where a.razorpay_subscription_id = new.razorpay_subscription_id and a.workspace_id = new.workspace_id
  order by a.created_at desc limit 1;
  select b.price_book, b.promo_code into v_book, v_promo
  from public.workspace_billing b where b.workspace_id = new.workspace_id;

  new.tier_code := v_attempt.tier_code;
  new.interval := v_attempt.interval;
  new.price_book := v_book;
  new.list_amount_minor := (select t.amount_minor from public.billing_tiers t
    where t.code = v_attempt.tier_code and t.interval = v_attempt.interval and t.market = v_attempt.market
      and t.price_book = v_book and upper(t.market::text) = upper(new.currency));
  -- The promo that explains a discounted payment. A promo that gave extra trial days leaves the price whole.
  new.promo_code := case when new.amount_minor is distinct from new.list_amount_minor then v_promo end;
  return new;
end;
$$;
create trigger billing_payments_snapshot before insert on public.billing_payments
  for each row execute function private.billing_payments_snapshot();

-- 2. The hourly job ---------------------------------------------------------------------------------------------------
-- For each referral not yet decided (private.referral_qualify_one):
--   the invited workspace is a test workspace          -> void (not_allowed)
--   refunded or lost dispute on any of B's payments    -> void (refund / dispute)
--   a UPI id that paid for A, or for another coach A invited, paid for B -> void (self); the same card (network, last 4,
--                                                         issuer) -> flag card_match only
--   no full-price payment                              -> signed_up
--   2nd full-price monthly + 14 days, or full-price yearly + 45 days, not reached yet, or B not paying -> paid_once
--   reached and B paying                               -> qualified, then the credit (cap and eligibility are the credit
--                                                         trigger's: cap -> void cap_reached; test/comped A -> void
--                                                         referrer_not_eligible), then rewarded
-- After a month is granted: B refunding or disputing voids a month still pending (the referral too); a month being
-- claimed, used or lapsed is not taken back, the referral is flagged for an admin.
-- Pending months past their 90 days become expired (D3).
alter table public.referrals add column checked_at timestamptz;
create index referrals_open_checked_idx on public.referrals (checked_at nulls first, id)
  where status in ('signed_up', 'paid_once', 'qualified');

-- One referral, already locked by the caller. Returns 1 when something changed.
create function private.referral_qualify_one(p_id uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  r public.referrals%rowtype;
  v_bad text;
  v_first timestamptz;
  v_second timestamptz;
  v_yearly timestamptz;
  v_eligible timestamptz;
  v_b_status public.billing_status;
  v_next text;
  v_flags text[];
  v_payers uuid[];
begin
  select * into r from public.referrals x where x.id = p_id;
  if not found or r.status not in ('signed_up', 'paid_once', 'qualified')
     or r.referrer_workspace is null or r.referred_workspace is null then
    return 0;
  end if;

  if exists (select 1 from public.workspaces w where w.id = r.referred_workspace and w.is_test) then
    v_bad := 'not_allowed';
  end if;
  if v_bad is null then
    v_bad := (select case when bool_or(p.status = 'refunded') then 'refund'
                          when bool_or(p.status = 'dispute_lost') then 'dispute' end
              from public.billing_payments p where p.workspace_id = r.referred_workspace);
  end if;
  -- The referrer and every other coach they invited: three "invited coaches" paid from one UPI id or card are one
  -- person (plan review M1, D8).
  v_payers := array(select r.referrer_workspace
                    union
                    select x.referred_workspace from public.referrals x
                    where x.referrer_workspace = r.referrer_workspace and x.referred_workspace is not null
                      and x.referred_workspace <> r.referred_workspace);
  if v_bad is null and exists (
      select 1 from public.billing_payments pa join public.billing_payments pb
        on lower(btrim(pa.upi_id)) = lower(btrim(pb.upi_id))
      where pa.workspace_id = any (v_payers) and pb.workspace_id = r.referred_workspace
        and btrim(coalesce(pa.upi_id, '')) <> '') then
    v_bad := 'self';
  end if;
  if v_bad is not null then
    update public.referrals set status = 'void', void_reason = v_bad, void_at = now() where id = r.id;
    return 1;
  end if;

  v_flags := r.flags;
  if not ('card_match' = any (v_flags)) and exists (
      select 1 from public.billing_payments pa join public.billing_payments pb
        on pa.card_network = pb.card_network and pa.card_last4 = pb.card_last4
       and pa.card_issuer_country is not distinct from pb.card_issuer_country
      where pa.workspace_id = any (v_payers) and pb.workspace_id = r.referred_workspace) then
    v_flags := array_append(v_flags, 'card_match');
  end if;

  -- Full price: captured, the list price at the time, no promo, already taken.
  select min(p.paid_at) into v_first from public.billing_payments p
  where p.workspace_id = r.referred_workspace and p.status = 'captured' and p.list_amount_minor > 0
    and p.amount_minor = p.list_amount_minor and p.promo_code is null and p.paid_at <= now();
  select p.paid_at into v_second from public.billing_payments p
  where p.workspace_id = r.referred_workspace and p.status = 'captured' and p.list_amount_minor > 0
    and p.amount_minor = p.list_amount_minor and p.promo_code is null and p.paid_at <= now() and p.interval = 'month'
  order by p.paid_at, p.id offset 1 limit 1;
  select min(p.paid_at) into v_yearly from public.billing_payments p
  where p.workspace_id = r.referred_workspace and p.status = 'captured' and p.list_amount_minor > 0
    and p.amount_minor = p.list_amount_minor and p.promo_code is null and p.paid_at <= now() and p.interval = 'year';
  v_eligible := least(v_second + interval '14 days', v_yearly + interval '45 days');
  select b.status into v_b_status from public.workspace_billing b where b.workspace_id = r.referred_workspace;

  v_next := case when v_first is null then 'signed_up'
                 when v_eligible is null or v_eligible > now() or v_b_status is distinct from 'active' then 'paid_once'
                 else 'qualified' end;
  -- Never back from paid_once / qualified to signed_up (a payment that later stops counting voids instead).
  if v_next = 'signed_up' and r.status <> 'signed_up' then
    v_next := r.status;
  end if;

  if v_next <> 'qualified' then
    if v_next is distinct from r.status or v_flags is distinct from r.flags
       or r.first_paid_at is distinct from coalesce(r.first_paid_at, v_first) then
      update public.referrals set status = v_next, flags = v_flags, first_paid_at = coalesce(first_paid_at, v_first)
      where id = r.id;
      return 1;
    end if;
    return 0;
  end if;

  update public.referrals set status = 'qualified', flags = v_flags, first_paid_at = coalesce(first_paid_at, v_first),
    qualified_at = coalesce(qualified_at, now())
  where id = r.id;
  begin
    insert into public.referral_credits (referrer_workspace, source, referral_id)
    values (r.referrer_workspace, 'referral', r.id);
    update public.referrals set status = 'rewarded', rewarded_at = now() where id = r.id;
  exception when check_violation then
    if sqlerrm = 'referral cap reached' then
      update public.referrals set status = 'void', void_reason = 'cap_reached', void_at = now() where id = r.id;
    elsif sqlerrm = 'this workspace cannot earn referral months' then
      update public.referrals set status = 'void', void_reason = 'referrer_not_eligible', void_at = now() where id = r.id;
    else
      raise;
    end if;
  end;
  return 1;
end;
$$;

create function private.referral_qualify(p_limit integer default 500) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_changed integer := 0;
  v_n integer;
begin
  if not private.referrals_enabled() then
    return 0;
  end if;
  if not pg_try_advisory_xact_lock(hashtextextended('referral_qualify', 0)) then
    return 0;
  end if;

  update public.referral_credits c set status = 'expired'
  where c.status = 'pending' and c.expires_at <= now();
  get diagnostics v_changed = row_count;

  -- Referrals still moving, least recently looked at first, so a long tail of coaches who never pay can't starve the
  -- newer ones. One that fails is logged and skipped; it never stops the run.
  for r in
    select x.id from public.referrals x
    where x.status in ('signed_up', 'paid_once', 'qualified')
      and x.referrer_workspace is not null and x.referred_workspace is not null
    order by x.checked_at nulls first, x.id
    limit p_limit
    for update skip locked
  loop
    begin
      v_changed := v_changed + private.referral_qualify_one(r.id);
    exception when others then
      raise warning 'referral_qualify: referral % failed (%)', r.id, sqlstate;
    end;
    update public.referrals set checked_at = now() where id = r.id;
  end loop;

  -- Rewarded referrals whose invited coach later refunded or lost a dispute.
  for r in
    select x.id, c.id as credit_id, c.status as credit_status,
      case when bool_or(p.status = 'refunded') then 'refund' else 'dispute' end as reason
    from public.referrals x
    join public.referral_credits c on c.referral_id = x.id
    join public.billing_payments p on p.workspace_id = x.referred_workspace and p.status in ('refunded', 'dispute_lost')
    where x.status = 'rewarded' and c.status in ('pending', 'claiming', 'applied', 'expired')
      and not ('refund_after_reward' = any (x.flags))
    group by x.id, c.id, c.status
  loop
    v_n := 0;
    if r.credit_status = 'pending' then
      -- Only while still pending: a claim (R4) that started meanwhile is left alone.
      update public.referral_credits set status = 'void', void_reason = r.reason
      where id = r.credit_id and status = 'pending';
      get diagnostics v_n = row_count;
    end if;
    if v_n = 1 then
      update public.referrals set status = 'void', void_reason = r.reason, void_at = now() where id = r.id;
    else
      -- Being claimed, used or lapsed: nothing to take back (D6); an admin looks at it.
      update public.referrals set flags = array_append(flags, 'refund_after_reward') where id = r.id;
    end if;
    v_changed := v_changed + 1;
  end loop;

  return v_changed;
end;
$$;

revoke execute on function private.billing_payments_snapshot(), private.referral_qualify(integer),
  private.referral_qualify_one(uuid)
  from public, anon, authenticated, service_role;

-- Hourly at :53, a minute no other job uses (cron_stagger.test.sql: nothing on a quarter-hour mark). Re-running this migration must not duplicate the job.
select cron.unschedule(jobid) from cron.job where jobname = 'billing-referral-qualify';
select cron.schedule('billing-referral-qualify', '53 * * * *', 'select private.referral_qualify()');
