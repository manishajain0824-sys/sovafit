set local lock_timeout = '5s';

-- Billing: the queue for our own emails (receipt, plan cancelled, yearly reminder). It only decides and stores; nothing
-- here sends an email or calls anything outside the database. All of it needs app_config.billing_enabled and
-- billing_emails_enabled (both off): with either off nothing is queued or claimed, and switching on sends nothing about
-- the past.
--
--   receipt            queued by billing_apply with the payment it applied; key: the payment id
--   cancelled          queued by billing_apply when a paid plan is cancelled; key: the subscription id
--   renewal_reminder   queued hourly for active yearly plans that renew in 1 to 7 days; key: subscription id + date
--
-- Life of a row: queued -> sending (claimed) -> sent. A run that dies leaves 'sending'; after 30 minutes the row is
-- claimed again. The sender must pass email_key to the mail service as its idempotency key, so a second attempt is not a
-- second email. The service remembers keys for 24 hours, so tries stop 20 hours after the first: 'failed'.
-- 'skipped' rows are never sent; reason says why. For a person to look at:
--   double_charge      another payment for the same time already has a receipt
--   amount_differs     not the plan's price and no promo (possibly the card check)
--   period_unknown     the payment came without the period it covers
--   date_unverified    cancelled, but billing_apply could not prove the end date
-- Ordinary: payment_changed, plan_changed, no_longer_due, no_address, too_old.
-- The coach's address and name are looked up when a row is claimed and are never stored here.
-- Deploy: after 20261224234000; before the function that sends.

-- 1. The queue ---------------------------------------------------------------------------------------------------------
create table public.billing_email_outbox (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  kind text not null check (kind in ('receipt', 'cancelled', 'renewal_reminder')),
  email_key text not null unique,
  payment_id uuid references public.billing_payments (id) on delete cascade,
  razorpay_subscription_id text not null,
  plan_tier public.billing_tier,          -- the plan the email is about: a cancelled one may be Free by the time it goes
  plan_interval public.billing_interval,
  renews_at timestamptz,                  -- reminders: the renewal it is about
  status text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'skipped', 'failed')),
  reason text,
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  first_claimed_at timestamptz,
  claimed_at timestamptz,
  sent_at timestamptz,
  check ((kind = 'receipt') = (payment_id is not null)),
  check ((kind = 'renewal_reminder') = (renews_at is not null)),
  check ((status in ('skipped', 'failed')) = (reason is not null)),
  check ((status = 'sent') = (sent_at is not null)),
  check (status <> 'sending' or (claimed_at is not null and first_claimed_at is not null))
);
create index billing_email_outbox_due_idx on public.billing_email_outbox (attempts, created_at) where status in ('queued', 'sending');
create index billing_email_outbox_workspace_idx on public.billing_email_outbox (workspace_id);
create index billing_email_outbox_payment_idx on public.billing_email_outbox (payment_id);

alter table public.billing_email_outbox enable row level security;
revoke all on table public.billing_email_outbox from public, anon, authenticated, service_role;

-- 2. Queueing ----------------------------------------------------------------------------------------------------------
create function private.billing_emails_on() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.billing_enabled() and coalesce((select c.billing_emails_enabled from public.app_config c limit 1), false);
$$;

-- Called by billing_apply for a payment it applied. Everything comes from the saved payment.
create function private.billing_queue_receipt(p_payment uuid) returns void
language sql security definer set search_path = '' as $$
  insert into public.billing_email_outbox (workspace_id, kind, email_key, payment_id, razorpay_subscription_id, plan_tier,
    plan_interval, status, reason)
  select x.workspace_id, 'receipt', 'receipt:' || x.razorpay_payment_id, x.id, x.razorpay_subscription_id, x.tier_code,
    x.interval, case when x.hold is null then 'queued' else 'skipped' end, x.hold
  from (
    select bp.*, case
        when bp.period_end is null then 'period_unknown'
        when bp.amount_minor is distinct from bp.list_amount_minor and bp.promo_code is null then 'amount_differs'
        when exists (select 1 from public.billing_email_outbox r join public.billing_payments o on o.id = r.payment_id
          where r.workspace_id = bp.workspace_id and r.kind = 'receipt' and r.status <> 'skipped' and o.id <> bp.id
            and o.status = 'captured' and o.period_start < bp.period_end and o.period_end > bp.period_start)
          then 'double_charge'
      end as hold
    from public.billing_payments bp
    where bp.id = p_payment and bp.status = 'captured' and not bp.charge_after_cancel
      and bp.workspace_id is not null and bp.razorpay_subscription_id is not null
  ) x
  where private.billing_emails_on()
  on conflict (email_key) do nothing;
$$;

-- Called by billing_apply when a cancel ended a paid plan. p_hold: why a person must look first, or null.
create function private.billing_queue_cancelled(p_ws uuid, p_subscription text, p_tier public.billing_tier,
  p_interval public.billing_interval, p_hold text) returns void
language sql security definer set search_path = '' as $$
  insert into public.billing_email_outbox (workspace_id, kind, email_key, razorpay_subscription_id, plan_tier, plan_interval,
    status, reason)
  select p_ws, 'cancelled', 'cancelled:' || p_subscription, p_subscription, p_tier, p_interval,
    case when p_hold is null then 'queued' else 'skipped' end, p_hold
  where private.billing_emails_on() and p_subscription is not null
  on conflict (email_key) do nothing;
$$;

-- One rule for queueing a reminder and for checking it again just before sending.
create function private.billing_reminder_due(b public.workspace_billing) returns boolean
language sql stable set search_path = '' as $$
  select coalesce(b.status = 'active' and b.interval = 'year' and not b.cancel_at_period_end
    and b.razorpay_subscription_id is not null
    and b.current_period_end >= now() + interval '1 day' and b.current_period_end <= now() + interval '7 days', false);
$$;

-- Hourly, database only. A missed run is caught up by the next one. Returns how many reminders it queued.
create function private.billing_queue_reminders() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
begin
  if not private.billing_emails_on() then
    return 0;
  end if;
  insert into public.billing_email_outbox (workspace_id, kind, email_key, razorpay_subscription_id, plan_tier, plan_interval, renews_at)
  select b.workspace_id, 'renewal_reminder',
    'reminder:' || b.razorpay_subscription_id || ':' || to_char(b.current_period_end at time zone 'utc', 'YYYY-MM-DD'),
    b.razorpay_subscription_id, b.tier_code, b.interval, b.current_period_end
  from public.workspace_billing b
  where private.billing_reminder_due(b) and not exists (select 1 from public.billing_cancel_requests c
    where c.workspace_id = b.workspace_id and c.razorpay_subscription_id = b.razorpay_subscription_id and c.status <> 'failed')
  on conflict (email_key) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- 3. Sending (service role) ----------------------------------------------------------------------------------------------
-- The same person as in claim_trial_emails.
create function private.billing_owner_contact(p_ws uuid) returns table (email text, first_name text)
language sql stable security definer set search_path = '' as $$
  select u.email::text, coalesce(p.first_name, '')
  from (select m.user_id from public.workspace_members m where m.workspace_id = p_ws and m.role = 'owner'
    order by m.created_at, m.user_id limit 1) o
  join auth.users u on u.id = o.user_id
  left join public.profiles p on p.id = o.user_id
  where u.email <> '';
$$;

-- Takes up to 20 emails to send now and returns what they say. Two runs at the same moment never get the same row: each
-- passes over the rows the other has locked. Every row is checked again first; one that is no longer true is dropped.
-- A reminder waits while a cancel request is open.
create function public.claim_billing_emails()
returns table (id uuid, kind text, email_key text, email text, first_name text, timezone text,
  plan_tier public.billing_tier, plan_interval public.billing_interval, currency text,
  payment_id text, amount_minor bigint, paid_at timestamptz, period_start timestamptz, period_end timestamptz,  -- receipt
  method text, card_network text, card_last4 text,         -- receipt; reminder: how the last payment was made
  renews_at timestamptz, renews_amount_minor bigint,       -- null when the plan does not renew
  cancelled_at timestamptz, paid_until timestamptz,        -- cancelled; paid_until null: the plan ended today
  active_clients integer)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  r public.billing_email_outbox%rowtype;
  b public.workspace_billing%rowtype;
  p public.billing_payments%rowtype;
  v_email text;
  v_first text;
  v_drop text;
  v_renews boolean;
  v_count integer := 0;
begin
  if not private.billing_emails_on() then
    return;
  end if;
  for r in
    select o.* from public.billing_email_outbox o
    where (o.status = 'queued' or (o.status = 'sending' and o.claimed_at <= now() - interval '30 minutes'))
      and not (o.kind = 'renewal_reminder' and exists (select 1 from public.billing_cancel_requests c
        where c.workspace_id = o.workspace_id and c.razorpay_subscription_id = o.razorpay_subscription_id and c.status = 'open'))
    order by o.attempts, o.created_at, o.id
    for update skip locked
  loop
    if r.first_claimed_at <= now() - interval '20 hours' then
      update public.billing_email_outbox o set status = 'failed', reason = 'gave_up' where o.id = r.id;
      continue;
    end if;
    select * into b from public.workspace_billing wb where wb.workspace_id = r.workspace_id;
    v_email := null;
    select c.email, c.first_name into v_email, v_first from private.billing_owner_contact(r.workspace_id) c;
    if r.kind = 'receipt' then
      select * into p from public.billing_payments bp where bp.id = r.payment_id;
    else
      select * into p from public.billing_payments bp
      where bp.workspace_id = r.workspace_id and bp.razorpay_subscription_id = r.razorpay_subscription_id and bp.status = 'captured'
      order by bp.paid_at desc nulls last limit 1;
    end if;
    v_drop := case
      when v_email is null then 'no_address'
      when r.attempts = 0 and r.created_at <= now() - interval '7 days' then 'too_old'
      when r.kind = 'receipt' and (p.status is distinct from 'captured' or p.charge_after_cancel) then 'payment_changed'
      when r.kind = 'cancelled' and (b.status is distinct from 'cancelled'
        or b.razorpay_subscription_id is distinct from r.razorpay_subscription_id) then 'plan_changed'
      when r.kind = 'renewal_reminder' and not (private.billing_reminder_due(b)
        and b.razorpay_subscription_id = r.razorpay_subscription_id
        and (b.current_period_end at time zone 'utc')::date = (r.renews_at at time zone 'utc')::date) then 'no_longer_due'
    end;
    if v_drop is not null then
      update public.billing_email_outbox o set status = 'skipped', reason = v_drop where o.id = r.id;
      continue;
    end if;

    update public.billing_email_outbox o set status = 'sending', attempts = o.attempts + 1, claimed_at = now(),
      first_claimed_at = coalesce(o.first_claimed_at, now())
    where o.id = r.id;
    v_renews := r.kind <> 'cancelled' and b.status = 'active' and not b.cancel_at_period_end
      and b.razorpay_subscription_id = r.razorpay_subscription_id;
    return query select r.id, r.kind, r.email_key, v_email, v_first, b.timezone, r.plan_tier, r.plan_interval, upper(b.market::text),
      case when r.kind = 'receipt' then p.razorpay_payment_id end, case when r.kind = 'receipt' then p.amount_minor end,
      case when r.kind = 'receipt' then p.paid_at end, case when r.kind = 'receipt' then p.period_start end,
      case when r.kind = 'receipt' then p.period_end end,
      case when r.kind <> 'cancelled' then p.method end, case when r.kind <> 'cancelled' then p.card_network end,
      case when r.kind <> 'cancelled' then p.card_last4 end,
      case when v_renews then b.current_period_end end,
      case when v_renews then (select t.amount_minor from public.billing_tiers t where t.code = b.tier_code
        and t.interval = b.interval and t.market = b.market and t.price_book = b.price_book) end,
      case when r.kind = 'cancelled' then coalesce((select c.cancelled_at from public.billing_cancel_requests c
        where c.razorpay_subscription_id = r.razorpay_subscription_id and c.status = 'confirmed'), b.cancelled_at) end,
      case when r.kind = 'cancelled' and b.tier_code <> 'free' and b.current_period_end > now() then b.current_period_end end,
      (select count(*)::integer from public.workspace_members m where m.workspace_id = r.workspace_id and m.role = 'client'
        and not exists (select 1 from public.paused_clients pc where pc.workspace_id = m.workspace_id and pc.user_id = m.user_id));
    v_count := v_count + 1;
    exit when v_count >= 20;
  end loop;
end;
$$;

-- The mail service accepted it. Wins over a late failure report and over 'failed'.
create function public.billing_email_sent(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.billing_email_outbox o set status = 'sent', reason = null, sent_at = coalesce(o.sent_at, now())
  where o.id = p_id and o.first_claimed_at is not null;
  if not found then
    raise exception 'unknown or unclaimed email' using errcode = 'P0002';
  end if;
end;
$$;

-- The mail service refused it: the next run tries again, until 20 hours after the first try. Not for a lost answer: that
-- email may have gone, so leave the row and it is claimed again after 30 minutes with the same key.
create function public.billing_email_retry(p_id uuid) returns void
language sql security definer set search_path = '' as $$
  update public.billing_email_outbox o set status = 'queued' where o.id = p_id and o.status = 'sending';
$$;

revoke execute on function private.billing_emails_on(), private.billing_queue_receipt(uuid),
  private.billing_queue_cancelled(uuid, text, public.billing_tier, public.billing_interval, text),
  private.billing_reminder_due(public.workspace_billing), private.billing_queue_reminders(), private.billing_owner_contact(uuid)
  from public, anon, authenticated, service_role;
revoke execute on function public.claim_billing_emails(), public.billing_email_sent(uuid), public.billing_email_retry(uuid)
  from public, anon, authenticated;
grant execute on function public.claim_billing_emails(), public.billing_email_sent(uuid), public.billing_email_retry(uuid) to service_role;

-- 4. The state writer: the body of 20261224234000 plus the block marked "Emails" near its end ------------------------------
create or replace function private.billing_apply(p_ws uuid, p_intent text, p_facts jsonb, p_event_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  ev public.billing_events%rowtype;
  b public.workspace_billing%rowtype;
  t public.billing_tiers%rowtype;
  v_facts jsonb := coalesce(p_facts, '{}'::jsonb);
  v_sub text := nullif(v_facts ->> 'subscription_id', '');
  v_pay jsonb := v_facts -> 'payment';
  v_pay_key text := nullif(v_facts -> 'payment' ->> 'id', '');
  v_event_at timestamptz;
  v_period_end timestamptz;
  v_adopt boolean := false;
  v_own boolean := false;  -- the subscription is this workspace's (stored, replacement or its own checkout attempt)
  v_paid boolean;
  v_reason text;
  v_flag text;
  v_payment uuid;
  v_verdict text;      -- refunds: may this one end the plan? (private.billing_refund_verdict)
  v_mark text;
  v_pay_start timestamptz;       -- the period the payment's invoice covers; both or neither
  v_pay_end timestamptz;
  v_invoice_paid_at timestamptz;
  v_ended_at timestamptz;        -- when Razorpay ended the subscription, if the caller knows
  v_ended boolean := false;      -- a charge on a subscription that was cancelled
  v_cut timestamptz;
  v_confirmed timestamptz;
  v_timing text;                 -- that charge: paid 'before' the cancel, 'after' it, or 'unknown'
  v_last public.billing_payments%rowtype;  -- cancel: the newest period paid in time
  v_late_end timestamptz;        -- cancel: the end of the newest period charged after it
  v_live boolean;      -- a plan in force: paid, or cancelled with the paid period still running
  v_name text;
begin
  if not private.billing_enabled() then
    raise exception 'billing is switched off' using errcode = '55000';
  end if;
  if p_ws is null or p_event_id is null or p_intent is null or p_intent not in ('authenticated', 'charged', 'pending',
      'halted', 'cancelled', 'completed', 'cancel_scheduled', 'refund_full', 'refund_partial', 'dispute_lost', 'ignore') then
    raise exception 'workspace, a known intent and the event id are required' using errcode = '22023';
  end if;

  select * into ev from public.billing_events e where e.razorpay_event_id = p_event_id for update;
  if not found then
    raise exception 'store the event before applying it' using errcode = 'P0002';
  end if;
  if ev.processed_at is not null then
    return jsonb_build_object('ok', true, 'duplicate', true);
  end if;

  -- Billing row lock first (same order as billing_rebalance and choose_active_clients).
  select * into b from public.workspace_billing wb where wb.workspace_id = p_ws for update;
  if not found then
    raise exception 'no billing row for this workspace' using errcode = 'P0002';
  end if;
  select w.name into v_name from public.workspaces w where w.id = p_ws;
  v_event_at := coalesce((v_facts ->> 'event_at')::timestamptz, ev.received_at);
  v_paid := b.status in ('active', 'past_due');
  v_live := v_paid or (b.status = 'cancelled' and b.tier_code <> 'free' and b.current_period_end > now());

  v_invoice_paid_at := (v_pay ->> 'invoice_paid_at')::timestamptz;
  if (v_pay ->> 'period_start')::timestamptz < (v_pay ->> 'period_end')::timestamptz then
    v_pay_start := (v_pay ->> 'period_start')::timestamptz;
    v_pay_end := (v_pay ->> 'period_end')::timestamptz;
  end if;
  if (v_facts ->> 'ended_at')::timestamptz <= now() then
    v_ended_at := (v_facts ->> 'ended_at')::timestamptz;
  end if;

  -- Ownership: never by notes or the event body; only ids we stored ourselves.
  if p_intent in ('refund_full', 'refund_partial', 'dispute_lost') then
    select bp.id, bp.refund_mark into v_payment, v_mark from public.billing_payments bp
    where bp.razorpay_payment_id = v_pay_key and bp.workspace_id = p_ws;
    if v_payment is null then
      v_reason := 'unknown_payment';
    else
      -- The payment's own status follows the refund / dispute whatever the subscription state does (stale, comped).
      if p_intent <> 'refund_partial' then
        update public.billing_payments
        set status = case when p_intent = 'refund_full' then 'refunded' else 'dispute_lost' end
        where id = v_payment;
      end if;
      -- A partial refund changes nothing unless a person marked the payment 'ends_plan' first.
      if p_intent <> 'refund_partial' or v_mark = 'ends_plan' then
        v_verdict := private.billing_refund_verdict(p_ws, v_payment, b.razorpay_subscription_id, b.current_period_end,
          v_facts -> 'period_payment_ids');
      end if;
    end if;
  elsif p_intent <> 'ignore' then
    if v_sub is not null and (v_sub = b.razorpay_subscription_id or v_sub = b.replacement_subscription_id) then
      v_own := true;
    elsif v_sub is not null and p_intent in ('authenticated', 'charged') and exists (
        select 1 from public.billing_checkout_attempts a where a.workspace_id = p_ws and a.razorpay_subscription_id = v_sub) then
      v_own := true;
      if b.razorpay_subscription_id is not null and v_paid then
        v_reason := 'second_subscription';  -- upgrades by replacement come with billing-manage (PR 5)
      else
        v_adopt := true;
      end if;
    else
      v_reason := 'unknown_subscription';
    end if;
  end if;

  -- A subscription that was cancelled never starts a plan again. What it charged before the cancel still counts.
  if v_own and p_intent in ('authenticated', 'charged') then
    select true, c.cancelled_at, c.closed_at into v_ended, v_cut, v_confirmed from public.billing_cancel_requests c
    where c.workspace_id = p_ws and c.razorpay_subscription_id = v_sub and c.status = 'confirmed';
    if not found then
      v_ended := b.status = 'cancelled' and v_sub = b.razorpay_subscription_id;  -- cancelled before requests were saved
      v_confirmed := b.cancelled_at;
    end if;
    if v_ended and p_intent = 'authenticated' then
      v_reason := 'stale';
    elsif v_ended then
      v_timing := private.billing_charge_timing(v_invoice_paid_at, (v_pay ->> 'paid_at')::timestamptz, v_cut, v_confirmed);
      if v_timing = 'before' and v_pay_end is null then
        v_timing := 'unknown';  -- paid in time, but for which period?
      end if;
      -- A plan is running on something else: whose time this money bought is for a person to decide.
      v_reason := case when v_timing = 'before' and (v_paid or b.razorpay_subscription_id <> v_sub)
                       then 'charge_on_ended_subscription' end;
    end if;
  end if;

  -- The plan must be a paid tier of this workspace's market and price book; the currency must match.
  if v_reason is null and p_intent in ('authenticated', 'charged') and v_timing is distinct from 'after' then
    select * into t from public.billing_tiers bt
    where bt.razorpay_plan_id = nullif(v_facts ->> 'plan_id', '') and bt.market = b.market
      and bt.price_book = b.price_book and bt.code <> 'free';
    if not found then
      v_reason := 'unknown_plan';
    elsif p_intent = 'charged' and v_pay is not null
          and upper(coalesce(v_pay ->> 'currency', '')) <> upper(b.market::text) then
      v_reason := 'currency_mismatch';
    end if;
  end if;
  if v_reason is null and p_intent = 'charged' and v_timing is distinct from 'after'
     and nullif(v_facts ->> 'mismatch', '') is not null then
    v_reason := v_facts ->> 'mismatch';  -- a captured payment of ours whose state change the webhook refused: recorded below
  end if;
  if v_reason is null and p_intent = 'charged' then
    v_period_end := case when v_timing = 'before' then v_pay_end else (v_facts ->> 'period_end')::timestamptz end;
    if v_period_end is null and coalesce(v_timing, 'before') = 'before' then
      v_reason := 'invalid';
    end if;
  end if;

  -- Money is never left unrecorded: a charge on one of this workspace's own subscriptions is recorded (and invoiced)
  -- even when the state change is refused (second subscription, unknown plan, stale period, comped).
  if v_own and p_intent = 'charged' and v_pay_key is not null then
    insert into public.billing_payments as bp (razorpay_payment_id, workspace_id, workspace_name, razorpay_subscription_id,
      amount_minor, currency, fee_minor, method, card_network, card_last4, card_issuer_country, upi_id, status,
      initiated_by, paid_at, period_start, period_end, invoice_paid_at, charge_after_cancel)
    values (v_pay_key, p_ws, v_name, v_sub, (v_pay ->> 'amount_minor')::bigint, upper(v_pay ->> 'currency'),
      (v_pay ->> 'fee_minor')::bigint, v_pay ->> 'method', v_pay ->> 'card_network', right(v_pay ->> 'card_last4', 4),
      upper(v_pay ->> 'card_issuer_country'), v_pay ->> 'upi_id', coalesce(v_pay ->> 'status', 'captured'), 'customer',
      coalesce((v_pay ->> 'paid_at')::timestamptz, v_event_at), v_pay_start, v_pay_end, v_invoice_paid_at,
      v_timing is not distinct from 'after')
    -- A refunded or lost-dispute payment never goes back to captured.
    on conflict (razorpay_payment_id) do update
    set status = case when bp.status in ('refunded', 'dispute_lost') then bp.status else excluded.status end,
      fee_minor = coalesce(excluded.fee_minor, bp.fee_minor),
      -- Filled when they were missing, never changed. The two period dates always come together.
      period_start = case when bp.period_end is null then excluded.period_start else bp.period_start end,
      period_end = coalesce(bp.period_end, excluded.period_end),
      invoice_paid_at = coalesce(bp.invoice_paid_at, excluded.invoice_paid_at),
      charge_after_cancel = bp.charge_after_cancel or excluded.charge_after_cancel
    where bp.workspace_id is not distinct from excluded.workspace_id
    returning bp.id into v_payment;
    if v_payment is null then
      v_reason := 'payment_of_another_workspace';  -- overrides any other reason: nothing of theirs is touched
    else
      perform private.billing_issue_invoice(v_payment, v_facts ->> 'place_of_supply');
      -- An INR subscription paid with a card issued abroad: flag for the admin, never cancel (spec §7).
      if b.market = 'inr' and nullif(v_pay ->> 'card_issuer_country', '') is not null
         and upper(v_pay ->> 'card_issuer_country') <> 'IN' then
        update public.workspace_billing set market_flag = 'inr_paid_by_foreign_card' where workspace_id = p_ws;
      end if;
    end if;
  end if;

  -- The coach asked to cancel and Razorpay has not answered yet. A charge not known to be paid before that request is
  -- saved (above) but decided later: the event stays unprocessed and the retry job brings it back once the request is
  -- confirmed (then it came after the cancel) or failed (then it is an ordinary charge).
  if v_own and p_intent = 'charged' and b.status <> 'comped' and v_reason is distinct from 'payment_of_another_workspace'
     and exists (select 1 from public.billing_cancel_requests c
       where c.workspace_id = p_ws and c.razorpay_subscription_id = v_sub and c.status = 'open'
         and (v_invoice_paid_at is null or v_invoice_paid_at >= c.requested_at)) then
    update public.billing_events
    set workspace_id = p_ws, workspace_name = v_name, error = 'cancel_in_progress', next_retry_at = now() + interval '5 minutes'
    where id = ev.id;
    return jsonb_build_object('ok', false, 'status', b.status, 'reason', 'cancel_in_progress');
  end if;

  -- Events can arrive out of order: nothing but a charge (which has its own period check) moves state backwards. A
  -- refund that ends the plan is decided from the saved payments, not from the order of events (both halves of a double
  -- charge refunded, the later event first), and a partial refund without a mark changes nothing.
  -- A subscription that ended never runs again, so an old cancel for a paid plan, or one the coach asked for, still counts.
  if v_reason is null and p_intent <> 'charged' and b.last_event_at is not null and v_event_at < b.last_event_at
     and not (coalesce(v_live, false) and coalesce(v_verdict, '') = 'ends_plan')
     and not (p_intent = 'refund_partial' and v_verdict is null)
     and not (p_intent in ('cancelled', 'completed') and v_sub = b.razorpay_subscription_id
       and (v_paid or exists (select 1 from public.billing_cancel_requests c
         where c.workspace_id = p_ws and c.razorpay_subscription_id = v_sub and c.status = 'open'))) then
    v_reason := 'stale';
  end if;

  if v_reason is null and b.status = 'comped' and p_intent <> 'ignore' then
    -- An admin comp overrides everything; a live subscription on it is flagged, never cancelled.
    v_flag := 'comped_with_subscription';
  elsif v_reason is null then
    case p_intent
      when 'ignore' then
        null;
      when 'authenticated' then
        -- Status and limit stay (not revenue yet); a trial / Free workspace remembers the tier it is waiting for.
        update public.workspace_billing set pending_tier_code = case when v_paid then pending_tier_code else t.code end,
          razorpay_subscription_id = case when v_adopt then v_sub else razorpay_subscription_id end
        where workspace_id = p_ws;
      when 'charged' then
        if v_timing = 'after' then
          v_flag := 'charge_after_cancel';  -- refund due: recorded above, the plan and its date stay
        elsif v_timing = 'unknown' then
          v_flag := 'charge_after_cancel_unverified';
        elsif v_timing = 'before' then
          if b.current_period_end is not null and v_period_end <= b.current_period_end then
            v_reason := 'stale';
          else
            -- Paid before the cancel: the coach gets that period, on a plan that stays cancelled.
            update public.workspace_billing set status = 'cancelled',
              tier_code = case when v_period_end > now() then t.code else 'free' end,
              interval = case when v_period_end > now() then t.interval end,
              current_period_end = v_period_end, cancel_at_period_end = false, past_due_since = null,
              pending_tier_code = null, cancelled_at = coalesce(b.cancelled_at, v_confirmed),
              payment_method_kind = case when v_pay ->> 'method' in ('card', 'upi') then v_pay ->> 'method'
                                         else payment_method_kind end,
              razorpay_subscription_id = v_sub
            where workspace_id = p_ws;
          end if;
        elsif b.current_period_end is not null and (
             (b.status in ('lapsed', 'cancelled') and v_period_end <= b.current_period_end)
             or v_period_end < b.current_period_end) then
          v_reason := 'stale';
        else
          update public.workspace_billing set status = 'active', tier_code = t.code, interval = t.interval,
            current_period_end = v_period_end,
            cancel_at_period_end = b.cancel_at_period_end and b.status = 'active' and b.tier_code = t.code,
            past_due_since = null, pending_tier_code = null,
            payment_method_kind = case when v_pay ->> 'method' in ('card', 'upi') then v_pay ->> 'method'
                                       else payment_method_kind end,
            razorpay_subscription_id = case when v_adopt then v_sub else razorpay_subscription_id end
          where workspace_id = p_ws;
        end if;
      when 'pending' then
        if b.status = 'active' then
          update public.workspace_billing set status = 'past_due', past_due_since = now() where workspace_id = p_ws;
        elsif b.status <> 'past_due' then
          v_reason := 'invalid';
        end if;
      when 'halted' then
        if v_paid then
          update public.workspace_billing set status = 'lapsed', tier_code = 'free', interval = null,
            cancel_at_period_end = false, past_due_since = null where workspace_id = p_ws;
        elsif v_sub is not null and v_sub = b.razorpay_subscription_id and b.status in ('trialing', 'free') then
          perform private.billing_release_subscription(p_ws, v_sub);
        else
          v_reason := 'invalid';
        end if;
      when 'cancelled', 'completed' then
        if v_paid and b.current_period_end is not null and b.current_period_end > now() then
          -- The coach paid for this period: the plan stays until it ends (billing_end_cancelled_plans, hourly).
          update public.workspace_billing set status = 'cancelled', cancel_at_period_end = false, past_due_since = null,
            cancelled_at = now() where workspace_id = p_ws;
        elsif v_paid then
          update public.workspace_billing set status = 'cancelled', tier_code = 'free', interval = null,
            cancel_at_period_end = false, past_due_since = null, cancelled_at = now() where workspace_id = p_ws;
        elsif v_sub is not null and v_sub = b.razorpay_subscription_id and b.status in ('trialing', 'free') then
          perform private.billing_release_subscription(p_ws, v_sub);
        end if;
      when 'cancel_scheduled' then
        if v_paid then
          update public.workspace_billing set cancel_at_period_end = true where workspace_id = p_ws;
        end if;
      when 'refund_full', 'refund_partial', 'dispute_lost' then
        if v_live and v_verdict = 'ends_plan' then
          update public.workspace_billing set status = 'lapsed', tier_code = 'free', interval = null,
            cancel_at_period_end = false, past_due_since = null where workspace_id = p_ws;
          v_flag := p_intent;
        elsif v_live and v_verdict is not null then
          v_flag := p_intent || '_' || v_verdict;  -- marked refunded above; the plan stays
        end if;
    end case;
  end if;

  -- Remember that this subscription has ended, and when: the coach's own request if there is one, else Razorpay's time.
  -- Also for a second subscription of this workspace that was never linked, so a late charge on it starts nothing.
  if p_intent in ('cancelled', 'completed') and v_sub is not null and (v_reason is null
      or (v_reason = 'unknown_subscription' and exists (select 1 from public.billing_checkout_attempts a
        where a.workspace_id = p_ws and a.razorpay_subscription_id = v_sub))) then
    update public.billing_cancel_requests set status = 'confirmed', closed_at = now(), cancelled_at = requested_at
    where workspace_id = p_ws and razorpay_subscription_id = v_sub and status = 'open';
    if found then
      perform private.billing_wake_waiting(p_ws);
    else
      insert into public.billing_cancel_requests (workspace_id, razorpay_subscription_id, source, status, closed_at, cancelled_at)
      values (p_ws, v_sub, 'razorpay', 'confirmed', now(), v_ended_at)
      on conflict (razorpay_subscription_id) where status = 'confirmed' do nothing;
    end if;
    -- A charge whose event came before the cancel's.
    update public.billing_payments bp set charge_after_cancel = true
    from public.billing_cancel_requests c
    where c.razorpay_subscription_id = v_sub and c.status = 'confirmed' and bp.workspace_id = p_ws
      and bp.razorpay_subscription_id = v_sub and bp.status = 'captured' and not bp.charge_after_cancel
      and bp.invoice_paid_at >= c.cancelled_at;
    if found and v_reason is null then
      v_flag := coalesce(v_flag, 'charge_after_cancel');
      if v_paid then
        -- That charge may have moved the date. Go back to the end of the newest period paid in time, but only when that
        -- payment proves it (its period and invoice time are known, it was not refunded) and the date is the late one's.
        select * into v_last from public.billing_payments bp
        where bp.workspace_id = p_ws and bp.razorpay_subscription_id = v_sub and not bp.charge_after_cancel
        order by bp.period_end desc nulls first, (bp.status = 'captured') desc limit 1;
        select case when bool_and(bp.period_end is not null) then max(bp.period_end) end into v_late_end
        from public.billing_payments bp
        where bp.workspace_id = p_ws and bp.razorpay_subscription_id = v_sub and bp.charge_after_cancel and bp.status = 'captured';
        if v_last.status is distinct from 'captured' or v_last.period_end is null or v_last.invoice_paid_at is null
           or b.current_period_end is null then
          v_flag := 'charge_after_cancel_check_date';
        elsif b.current_period_end > v_last.period_end then
          if v_late_end = b.current_period_end then
            update public.workspace_billing set current_period_end = v_last.period_end,
              tier_code = case when v_last.period_end > now() then b.tier_code else 'free' end,
              interval = case when v_last.period_end > now() then b.interval end
            where workspace_id = p_ws;
          else
            v_flag := 'charge_after_cancel_check_date';
          end if;
        end if;
      end if;
    elsif v_reason is null and v_paid and exists (select 1 from public.billing_payments bp, public.billing_cancel_requests c
        where c.razorpay_subscription_id = v_sub and c.status = 'confirmed' and bp.workspace_id = p_ws
          and bp.razorpay_subscription_id = v_sub and bp.status = 'captured' and not bp.charge_after_cancel
          and (c.cancelled_at is null or bp.invoice_paid_at is null)) then
      v_flag := 'charge_after_cancel_unverified';  -- a counted charge may have come after the cancel: the date stays
    end if;
  end if;

  if v_reason is null and v_flag is null and p_intent in ('authenticated', 'charged') then
    update public.billing_checkout_attempts
    set status = case when p_intent = 'charged' then 'charged' else 'authenticated' end
    where workspace_id = p_ws and razorpay_subscription_id = v_sub and status <> 'charged';
  end if;
  -- A charge that changed nothing because its subscription had ended must not make a later event look old.
  if v_reason is null and coalesce(v_timing, 'before') = 'before' then
    update public.workspace_billing
    set last_event_at = greatest(coalesce(last_event_at, v_event_at), v_event_at)
    where workspace_id = p_ws;
  end if;
  -- Emails: only what was applied above, in the same transaction. A receipt needs a saved payment.
  if v_reason is null and v_flag is null and p_intent = 'charged' and v_payment is not null then
    perform private.billing_queue_receipt(v_payment);
  elsif v_reason is null and p_intent = 'cancelled' and v_paid then
    perform private.billing_queue_cancelled(p_ws, v_sub, b.tier_code, b.interval,
      case when v_flag in ('charge_after_cancel_check_date', 'charge_after_cancel_unverified') then 'date_unverified' end);
  end if;

  -- The limit follows by itself: the workspace_billing_rebalance trigger rebalances on every status / tier change.

  update public.billing_events
  set processed_at = now(), workspace_id = p_ws, workspace_name = v_name, error = null,
      flag = coalesce(v_reason, v_flag)
  where id = ev.id;

  return jsonb_strip_nulls(jsonb_build_object('ok', v_reason is null,
    'status', (select wb.status from public.workspace_billing wb where wb.workspace_id = p_ws),
    'reason', v_reason, 'flag', v_flag));
end;
$$;

revoke execute on function private.billing_apply(uuid, text, jsonb, text) from public, anon, authenticated;

-- 5. The hourly job. Re-running this migration must not duplicate it -------------------------------------------------------
select cron.unschedule(jobid) from cron.job where jobname = 'billing-yearly-reminders';
select cron.schedule('billing-yearly-reminders', '41 * * * *', 'select private.billing_queue_reminders()');
