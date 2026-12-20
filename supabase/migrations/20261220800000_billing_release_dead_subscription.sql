-- Audit 2026-12-19 db 1: a trial / Free workspace whose subscription was authenticated and then cancelled, halted or
-- completed before its first charge kept razorpay_subscription_id (and an 'authenticated' attempt) forever, so every
-- new checkout was refused as subscription_pending. billing_apply now unlinks that dead subscription and marks its
-- attempt abandoned. Only the subscription stored on the row is released (an event for any other id is unchanged),
-- and only while the workspace is still trialing or Free (a paid, lapsed or cancelled workspace keeps its own path). Nothing else in
-- billing_apply changes; the body below is the 20261217100000 definition plus that one branch.

create function private.billing_release_subscription(p_ws uuid, p_sub text) returns void
language sql security definer set search_path = '' as $f$
  update public.workspace_billing set razorpay_subscription_id = null, pending_tier_code = null where workspace_id = p_ws;
  update public.billing_checkout_attempts set status = 'abandoned'
  where workspace_id = p_ws and razorpay_subscription_id = p_sub and status <> 'charged';
$f$;
revoke all on function private.billing_release_subscription(uuid, text) from public, anon, authenticated;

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
  v_name text;
begin
  if not private.billing_enabled() then
    raise exception 'billing is switched off' using errcode = '55000';
  end if;
  if p_ws is null or p_event_id is null or p_intent is null or p_intent not in ('authenticated', 'charged', 'pending',
      'halted', 'cancelled', 'completed', 'cancel_scheduled', 'refund_full', 'dispute_lost', 'ignore') then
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

  -- Ownership: never by notes or the event body; only ids we stored ourselves.
  if p_intent in ('refund_full', 'dispute_lost') then
    select bp.id into v_payment from public.billing_payments bp
    where bp.razorpay_payment_id = v_pay_key and bp.workspace_id = p_ws;
    if v_payment is null then
      v_reason := 'unknown_payment';
    else
      -- The payment's own status follows the refund / dispute whatever the subscription state does (stale, comped).
      update public.billing_payments
      set status = case when p_intent = 'refund_full' then 'refunded' else 'dispute_lost' end
      where id = v_payment;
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

  -- The plan must be a paid tier of this workspace's market and price book; the currency must match.
  if v_reason is null and p_intent in ('authenticated', 'charged') then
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
  if v_reason is null and p_intent = 'charged' then
    v_period_end := (v_facts ->> 'period_end')::timestamptz;
    if v_period_end is null then
      v_reason := 'invalid';
    end if;
  end if;

  -- Money is never left unrecorded: a charge on one of this workspace's own subscriptions is recorded (and invoiced)
  -- even when the state change is refused (second subscription, unknown plan, stale period, comped).
  if v_own and p_intent = 'charged' and v_pay_key is not null then
    insert into public.billing_payments as bp (razorpay_payment_id, workspace_id, workspace_name, razorpay_subscription_id,
      amount_minor, currency, fee_minor, method, card_network, card_last4, card_issuer_country, upi_id, status,
      initiated_by, paid_at)
    values (v_pay_key, p_ws, v_name, v_sub, (v_pay ->> 'amount_minor')::bigint, upper(v_pay ->> 'currency'),
      (v_pay ->> 'fee_minor')::bigint, v_pay ->> 'method', v_pay ->> 'card_network', right(v_pay ->> 'card_last4', 4),
      upper(v_pay ->> 'card_issuer_country'), v_pay ->> 'upi_id', coalesce(v_pay ->> 'status', 'captured'), 'customer',
      coalesce((v_pay ->> 'paid_at')::timestamptz, v_event_at))
    -- A refunded or lost-dispute payment never goes back to captured.
    on conflict (razorpay_payment_id) do update
    set status = case when bp.status in ('refunded', 'dispute_lost') then bp.status else excluded.status end,
      fee_minor = coalesce(excluded.fee_minor, bp.fee_minor)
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

  -- Events can arrive out of order: nothing but a charge (which has its own period check) moves state backwards.
  if v_reason is null and p_intent <> 'charged' and b.last_event_at is not null and v_event_at < b.last_event_at then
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
        if b.current_period_end is not null and (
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
        if v_paid then
          update public.workspace_billing set status = 'cancelled', tier_code = 'free', interval = null,
            cancel_at_period_end = false, past_due_since = null, cancelled_at = now() where workspace_id = p_ws;
        elsif v_sub is not null and v_sub = b.razorpay_subscription_id and b.status in ('trialing', 'free') then
          perform private.billing_release_subscription(p_ws, v_sub);
        end if;
      when 'cancel_scheduled' then
        if v_paid then
          update public.workspace_billing set cancel_at_period_end = true where workspace_id = p_ws;
        end if;
      when 'refund_full', 'dispute_lost' then
        if v_paid then
          update public.workspace_billing set status = 'lapsed', tier_code = 'free', interval = null,
            cancel_at_period_end = false, past_due_since = null where workspace_id = p_ws;
          v_flag := p_intent;
        end if;
    end case;
  end if;

  if v_reason is null and v_flag is null and p_intent in ('authenticated', 'charged') then
    update public.billing_checkout_attempts
    set status = case when p_intent = 'charged' then 'charged' else 'authenticated' end
    where workspace_id = p_ws and razorpay_subscription_id = v_sub and status <> 'charged';
  end if;
  if v_reason is null then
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
