set local lock_timeout = '5s';

-- Billing: cancel requests, the period each payment covers, charges that arrive around a cancel, which refund ends a
-- plan, and three switches (all off). Mirrors packages/shared/src/billing/late-charges.ts and transitions.ts.
--
--   Charge after a confirmed cancel    recorded, flagged 'charge_after_cancel' (refund due); the plan never restarts.
--   Charge paid before it, event late  counts: the end date moves to the period it covers; the plan stays cancelled.
--   Late charge applied first          when the cancel arrives, the plan goes back to the end of the last period paid in
--                                      time, if the saved payments prove it; else the date stays ('..._check_date').
--   Refund or lost dispute             ends the plan only when private.billing_refund_verdict says so.
--   Anything we can't prove            changes nothing and is flagged '..._unverified' for a person.
--
-- Nothing here refunds money or calls Razorpay. New optional facts for billing_apply (a caller that does not send them
-- gets the unverified answer):
--   payment.period_start, payment.period_end, payment.invoice_paid_at    from the payment's invoice
--   ended_at                                                             cancelled / completed: when Razorpay ended it
--   period_payment_ids                                                   refunds: payment ids paid for the same period
-- A charge refused with 'cancel_in_progress' is saved and its event left for the retry job, which gives up after 10 tries
-- (about an hour). Closing the request makes such an event due again with its tries reset, however long that took.
--
-- Payments saved before this migration have no period. Nothing is filled in or rewritten: a refund of one, or of a
-- payment beside one, ends no plan and is flagged.
-- Deploy: this migration before any function that sends the new facts. Until billing-webhook sends them, a full refund
-- never ends a plan by itself, so billing_checkout_enabled must stay off.

-- 1. Switches ----------------------------------------------------------------------------------------------------------
-- New purchases can only be open while coaches can cancel; one statement that changes both is checked on its result.
alter table public.app_config
  add column billing_checkout_enabled boolean not null default false,
  add column billing_cancel_enabled boolean not null default false,
  add column billing_emails_enabled boolean not null default false,
  add constraint app_config_checkout_needs_cancel check (billing_cancel_enabled or not billing_checkout_enabled);

-- 2. Payments ----------------------------------------------------------------------------------------------------------
-- refund_mark is a person's note, written before the refund: 'our_mistake' never ends the plan; 'ends_plan' lets a
-- partial refund end it. No function sets it yet, and signed-in users have no rights on this table.
alter table public.billing_payments
  add column period_start timestamptz,
  add column period_end timestamptz,
  add column invoice_paid_at timestamptz,
  add column charge_after_cancel boolean not null default false,
  add column refund_mark text check (refund_mark in ('our_mistake', 'ends_plan')),
  add constraint billing_payments_period check (
    (period_start is null and period_end is null)
    or (period_start is not null and period_end is not null and period_start < period_end));

-- 3. Cancel requests ---------------------------------------------------------------------------------------------------
create table public.billing_cancel_requests (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  razorpay_subscription_id text not null,
  source text not null check (source in ('owner', 'razorpay')),  -- razorpay: ended there, or in the coach's bank app
  requested_by uuid references auth.users (id) on delete set null,
  requested_at timestamptz not null default now(),
  status text not null default 'open' check (status in ('open', 'confirmed', 'failed')),
  closed_at timestamptz,
  cancelled_at timestamptz,  -- confirmed only: the moment charges are compared with; null when it isn't known
  check ((status = 'open') = (closed_at is null)),
  check (cancelled_at is null or status = 'confirmed')
);
create unique index billing_cancel_requests_one_open on public.billing_cancel_requests (razorpay_subscription_id)
  where status = 'open';
create unique index billing_cancel_requests_one_confirmed on public.billing_cancel_requests (razorpay_subscription_id)
  where status = 'confirmed';
create index billing_cancel_requests_ws_idx on public.billing_cancel_requests (workspace_id, requested_at desc);
create index billing_cancel_requests_user_idx on public.billing_cancel_requests (requested_by);

alter table public.billing_cancel_requests enable row level security;
revoke all on table public.billing_cancel_requests from anon, authenticated, service_role;
grant select on table public.billing_cancel_requests to service_role;

-- Opens a cancel request, or returns the one already open (two tabs, a double click). Service role only: the caller has
-- checked the sign-in and two-step (is_coach_of) and passes the user; the owner check is here, as for checkout. The
-- subscription and the time come from the database, never from the caller.
create function public.billing_cancel_open(p_ws uuid, p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  b public.workspace_billing%rowtype;
  r public.billing_cancel_requests%rowtype;
begin
  if not private.billing_enabled() then
    raise exception 'billing_disabled' using errcode = '55000';
  end if;
  if not coalesce((select c.billing_cancel_enabled from public.app_config c limit 1), false) then
    raise exception 'cancel_disabled' using errcode = '55000';
  end if;
  if p_ws is null or p_user is null or not exists (select 1 from public.workspace_members m
      where m.workspace_id = p_ws and m.user_id = p_user and m.role = 'owner') then
    raise exception 'only the workspace owner can cancel the plan' using errcode = '42501';
  end if;
  -- Billing row lock first, as in billing_apply: a second request waits here, then finds the first one.
  select * into b from public.workspace_billing wb where wb.workspace_id = p_ws for update;
  if not found then
    raise exception 'no billing row for this workspace' using errcode = 'P0002';
  end if;
  if b.status = 'comped' then
    raise exception 'comped' using errcode = '55000';
  end if;
  if b.status = 'cancelled' then
    return jsonb_build_object('state', 'already_cancelled', 'subscription_id', b.razorpay_subscription_id,
      'period_end', case when b.tier_code <> 'free' and b.current_period_end > now() then b.current_period_end end);
  end if;
  if b.razorpay_subscription_id is null or b.status not in ('active', 'past_due', 'trialing', 'free') then
    raise exception 'nothing_to_cancel' using errcode = '55000';
  end if;
  select * into r from public.billing_cancel_requests c
  where c.workspace_id = p_ws and c.razorpay_subscription_id = b.razorpay_subscription_id and c.status = 'open';
  if not found then
    if (select count(*) from public.billing_cancel_requests c
        where c.workspace_id = p_ws and c.source = 'owner' and c.requested_at > now() - interval '1 hour') >= 5 then
      raise exception 'too_many_attempts' using errcode = '55000';
    end if;
    insert into public.billing_cancel_requests (workspace_id, razorpay_subscription_id, source, requested_by)
    values (p_ws, b.razorpay_subscription_id, 'owner', p_user)
    returning * into r;
  end if;
  return jsonb_build_object('state', 'open', 'request_id', r.id, 'subscription_id', r.razorpay_subscription_id,
    'requested_at', r.requested_at);
end;
$$;

-- Makes the events that waited for a cancel request due now. Only an event billing_apply left waiting is unprocessed and has
-- a workspace. One being processed right now is skipped: it waits for the billing row and then sees the closed request.
create function private.billing_wake_waiting(p_ws uuid) returns void
language sql security definer set search_path = '' as $$
  update public.billing_events e set next_retry_at = now(), attempts = 0
  where e.id in (select w.id from public.billing_events w where w.workspace_id = p_ws and w.processed_at is null
    for update skip locked);
$$;

-- Closes an open request that did not go through (Razorpay still shows the subscription running). Confirming one is
-- never done here: only billing_apply does that, from a stored event. Returns the request's status.
create function public.billing_cancel_failed(p_request uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_ws uuid := (select c.workspace_id from public.billing_cancel_requests c where c.id = p_request);
begin
  if v_ws is null then
    raise exception 'unknown cancel request' using errcode = 'P0002';
  end if;
  perform 1 from public.workspace_billing wb where wb.workspace_id = v_ws for update;
  update public.billing_cancel_requests set status = 'failed', closed_at = now() where id = p_request and status = 'open';
  if found then
    perform private.billing_wake_waiting(v_ws);  -- a charge that waited is an ordinary renewal
  end if;
  return (select c.status from public.billing_cancel_requests c where c.id = p_request);
end;
$$;

-- 4. The two decisions, as in late-charges.ts --------------------------------------------------------------------------
-- p_created_at: a payment is never paid before it is created, so it can prove 'after' but never 'before'.
-- p_confirmed_at: when we saved the cancel, never earlier than the cancel itself. The same moment counts as after.
create function private.billing_charge_timing(p_invoice_paid_at timestamptz, p_created_at timestamptz,
  p_cancelled_at timestamptz, p_confirmed_at timestamptz) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_cancelled_at is not null and p_invoice_paid_at is not null
      then case when p_invoice_paid_at < p_cancelled_at then 'before' else 'after' end
    when p_invoice_paid_at >= coalesce(p_cancelled_at, p_confirmed_at)
      or p_created_at >= coalesce(p_cancelled_at, p_confirmed_at) then 'after'
    else 'unknown' end;
$$;

-- 'ends_plan', 'not_current_payment' (recorded only) or 'unverified' (recorded, a person must look).
create function private.billing_refund_verdict(p_ws uuid, p_payment uuid, p_subscription text, p_period_end timestamptz,
  p_period_payment_ids jsonb) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.billing_payments%rowtype;
begin
  select * into me from public.billing_payments bp where bp.id = p_payment and bp.workspace_id = p_ws;
  if not found then
    return 'unverified';
  end if;
  -- It pays for the current subscription, and was not a mistake or a charge after a cancel.
  if me.razorpay_subscription_id is null or me.razorpay_subscription_id is distinct from p_subscription
     or me.refund_mark is not distinct from 'our_mistake' or me.charge_after_cancel then
    return 'not_current_payment';
  end if;
  -- It pays for the current period.
  if me.period_end is null or p_period_end is null then
    return 'unverified';
  elsif me.period_end < p_period_end then
    return 'not_current_payment';
  elsif me.period_end > p_period_end then
    return 'unverified';
  end if;
  -- Nothing else pays for that period, and this subscription has no newer payment.
  if exists (select 1 from public.billing_payments o
      where o.workspace_id = p_ws and o.id <> me.id and o.status = 'captured'
        and ((o.period_start < me.period_end and o.period_end > me.period_start)
          or (o.period_start >= me.period_end and o.razorpay_subscription_id = me.razorpay_subscription_id
              and not o.charge_after_cancel))) then
    return 'not_current_payment';
  end if;
  if p_period_payment_ids is null or jsonb_typeof(p_period_payment_ids) <> 'array' then
    return 'unverified';
  end if;
  -- Razorpay lists another payment for the period that we have not saved, or not seen refunded.
  if exists (select 1 from jsonb_array_elements_text(p_period_payment_ids) k (payment_id)
      where k.payment_id <> me.razorpay_payment_id and not exists (select 1 from public.billing_payments o
        where o.razorpay_payment_id = k.payment_id and o.workspace_id = p_ws and o.status in ('refunded', 'dispute_lost'))) then
    return 'not_current_payment';
  end if;
  -- Not the plan's price (possibly Razorpay's small card check, which it refunds by itself), or a payment with no period.
  if me.amount_minor is distinct from me.list_amount_minor or exists (select 1 from public.billing_payments o
      where o.workspace_id = p_ws and o.id <> me.id and o.status = 'captured' and o.period_end is null) then
    return 'unverified';
  end if;
  return 'ends_plan';
end;
$$;

-- 5. The state writer: the body of 20261224230000 plus the rules above ---------------------------------------------------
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

-- 6. Checkout: the body of 20261217100000 plus the switch and "no second purchase while paid time is left" ----------------
-- Both prepare and record go through this function. The two refusals use answers billing-checkout already knows.
create or replace function private.billing_checkout_tier(p_ws uuid, p_user uuid, p_tier public.billing_tier,
  p_interval public.billing_interval) returns public.billing_tiers
language plpgsql security definer set search_path = '' as $$
declare
  b public.workspace_billing%rowtype;
  t public.billing_tiers%rowtype;
begin
  if not private.billing_enabled()
     or not coalesce((select c.billing_checkout_enabled from public.app_config c limit 1), false) then
    raise exception 'billing_disabled' using errcode = '55000';
  end if;
  if p_ws is null or p_user is null or not exists (select 1 from public.workspace_members m
      where m.workspace_id = p_ws and m.user_id = p_user and m.role = 'owner') then
    raise exception 'only the workspace owner can choose a subscription' using errcode = '42501';
  end if;
  if p_tier is null or p_tier = 'free' or p_interval is null then
    raise exception 'choose a paid tier and an interval' using errcode = '22023';
  end if;
  select * into b from public.workspace_billing wb where wb.workspace_id = p_ws for update;
  if not found then
    raise exception 'no billing row for this workspace' using errcode = 'P0002';
  end if;
  if b.status = 'comped' then
    raise exception 'comped' using errcode = '55000';
  end if;
  if b.market = 'usd' and not coalesce((select c.billing_usd_checkout from public.app_config c limit 1), false) then
    raise exception 'usd_checkout_off' using errcode = '55000';
  end if;
  if b.status in ('active', 'past_due') then
    raise exception 'already_subscribed' using errcode = '55000';
  end if;
  -- Cancelled, but the paid time is still running: a second purchase now would pay for the same days twice.
  if b.status = 'cancelled' and b.tier_code <> 'free' and b.current_period_end > now() then
    raise exception 'already_subscribed' using errcode = '55000';
  end if;
  -- No second live subscription: one already linked (authenticated, waiting for its first charge, or kept after the
  -- trial ended) blocks a new checkout unless its attempt was superseded / abandoned or the subscription has ended
  -- (lapsed, cancelled).
  if b.razorpay_subscription_id is not null and b.status not in ('lapsed', 'cancelled') and not exists (
      select 1 from public.billing_checkout_attempts a
      where a.workspace_id = p_ws and a.razorpay_subscription_id = b.razorpay_subscription_id
        and a.status in ('superseded', 'abandoned')) then
    raise exception 'subscription_pending' using errcode = '55000';
  end if;
  select * into t from public.billing_tiers bt
  where bt.code = p_tier and bt.interval = p_interval and bt.market = b.market and bt.price_book = b.price_book
    and bt.active and bt.razorpay_plan_id is not null;
  if not found then
    raise exception 'plan_not_configured' using errcode = '55000';
  end if;
  return t;
end;
$$;

revoke execute on function private.billing_checkout_tier(uuid, uuid, public.billing_tier, public.billing_interval),
  private.billing_charge_timing(timestamptz, timestamptz, timestamptz, timestamptz),
  private.billing_refund_verdict(uuid, uuid, text, timestamptz, jsonb), private.billing_wake_waiting(uuid)
  from public, anon, authenticated, service_role;
revoke execute on function public.billing_cancel_open(uuid, uuid), public.billing_cancel_failed(uuid)
  from public, anon, authenticated;
grant execute on function public.billing_cancel_open(uuid, uuid), public.billing_cancel_failed(uuid) to service_role;
