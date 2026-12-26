set local lock_timeout = '5s';

-- Billing audit (21 Dec 2026), PR A: H1, H2 and the database half of H3.
--   H1  a refund / lost dispute lapses the plan only when it is the latest payment of the CURRENT subscription;
--       any other refunded payment is marked refunded and the event flagged '<intent>_not_current_payment'.
--   H2  a cancel (UPI mandate revoked, dashboard cancel) keeps the tier until current_period_end (status 'cancelled',
--       private.client_limit already allows that); billing_end_cancelled_plans, hourly, then drops it to Free.
--   H3  a charge the webhook refused (facts.mismatch: amount, refetch disagrees) is still recorded and invoiced;
--       billing_events.flag carries the reason and the admin Billing log shows it (flagged-only filter).
-- Deploy: this migration before the billing-webhook function. Billing stays off.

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
  v_pay_sub text;      -- the subscription a refunded / disputed payment was charged on
  v_latest boolean := false;
  v_live boolean;      -- a plan in force: paid, or cancelled with the paid period still running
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
  v_live := v_paid or (b.status = 'cancelled' and b.tier_code <> 'free' and b.current_period_end > now());

  -- Ownership: never by notes or the event body; only ids we stored ourselves.
  if p_intent in ('refund_full', 'dispute_lost') then
    select bp.id, bp.razorpay_subscription_id into v_payment, v_pay_sub from public.billing_payments bp
    where bp.razorpay_payment_id = v_pay_key and bp.workspace_id = p_ws;
    if v_payment is null then
      v_reason := 'unknown_payment';
    else
      -- The payment's own status follows the refund / dispute whatever the subscription state does (stale, comped).
      update public.billing_payments
      set status = case when p_intent = 'refund_full' then 'refunded' else 'dispute_lost' end
      where id = v_payment;
      -- Only the plan's own latest payment can end the plan: a refunded duplicate or older charge is marked and flagged.
      v_latest := not exists (
        select 1 from public.billing_payments o, public.billing_payments me
        where me.id = v_payment and o.workspace_id = p_ws and o.id <> me.id
          and o.razorpay_subscription_id is not distinct from me.razorpay_subscription_id
          and (coalesce(o.paid_at, '-infinity'::timestamptz), o.id) > (coalesce(me.paid_at, '-infinity'::timestamptz), me.id));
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
  if v_reason is null and p_intent = 'charged' and nullif(v_facts ->> 'mismatch', '') is not null then
    v_reason := v_facts ->> 'mismatch';  -- a captured payment of ours whose state change the webhook refused: recorded below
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
      when 'refund_full', 'dispute_lost' then
        if v_live and v_latest and v_pay_sub is not distinct from b.razorpay_subscription_id then
          update public.workspace_billing set status = 'lapsed', tier_code = 'free', interval = null,
            cancel_at_period_end = false, past_due_since = null where workspace_id = p_ws;
          v_flag := p_intent;
        elsif v_live then
          v_flag := p_intent || '_not_current_payment';  -- marked refunded above; the plan stays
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

revoke execute on function private.billing_apply(uuid, text, jsonb, text) from public, anon, authenticated;

create or replace function private.billing_end_cancelled_plans() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_n integer;
begin
  -- Nothing while billing is off, like the other billing jobs.
  if not private.billing_enabled() then
    return 0;
  end if;
  -- The rebalance trigger follows the tier change and pauses clients above the Free limit.
  update public.workspace_billing set tier_code = 'free', interval = null
  where status = 'cancelled' and tier_code <> 'free' and current_period_end is not null and current_period_end <= now();
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke execute on function private.billing_end_cancelled_plans() from public, anon, authenticated;

-- Hourly at :19 (cron_stagger.test.sql: nothing on a quarter-hour mark). Re-running must not duplicate the job.
select cron.unschedule(jobid) from cron.job where jobname = 'billing-end-cancelled';
select cron.schedule('billing-end-cancelled', '19 * * * *', 'select private.billing_end_cancelled_plans()');

-- Admin Billing log: the flag column and a flagged-only filter.
-- Owner only, as 20261223800000_admin_billing_owner_only.sql made them: these newer versions must keep that check.
drop function public.admin_billing_events(uuid, text, integer, boolean);
drop function public.admin_billing_events_export(uuid, text, boolean);
drop function private.admin_billing_event_rows(uuid, text, integer, boolean);

create function private.admin_billing_event_rows(p_ws uuid, p_type text, p_limit integer, p_show_test boolean,
  p_flagged_only boolean)
returns table (id uuid, received_at timestamptz, event_type text, workspace_id uuid, workspace_name text,
  processed_at timestamptz, error text, attempts integer, next_retry_at timestamptz, razorpay_event_id text, flag text)
language sql stable security definer set search_path = '' as $$
  select e.id, e.received_at, e.event_type, e.workspace_id, coalesce(w.name, e.workspace_name), e.processed_at, e.error,
    e.attempts, e.next_retry_at, e.razorpay_event_id, e.flag
  from public.billing_events e
  left join public.workspaces w on w.id = e.workspace_id
  where (p_ws is null or e.workspace_id = p_ws) and (p_type is null or e.event_type = p_type)
    and (p_show_test or not coalesce(w.is_test, false))
    and (not p_flagged_only or e.flag is not null)
  order by e.received_at desc, e.id
  limit p_limit;
$$;
revoke execute on function private.admin_billing_event_rows(uuid, text, integer, boolean, boolean) from public, anon, authenticated;

create function public.admin_billing_events(p_ws uuid default null, p_type text default null, p_limit integer default 200,
  p_show_test boolean default false, p_flagged_only boolean default false)
returns table (id uuid, received_at timestamptz, event_type text, workspace_id uuid, workspace_name text,
  processed_at timestamptz, error text, attempts integer, next_retry_at timestamptz, razorpay_event_id text, flag text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.admin_require('owner');
  return query select * from private.admin_billing_event_rows(p_ws, p_type,
    least(greatest(coalesce(p_limit, 200), 1), 1000), coalesce(p_show_test, false), coalesce(p_flagged_only, false));
end;
$$;

create function public.admin_billing_events_export(p_ws uuid default null, p_type text default null,
  p_show_test boolean default false, p_flagged_only boolean default false)
returns table (id uuid, received_at timestamptz, event_type text, workspace_id uuid, workspace_name text,
  processed_at timestamptz, error text, attempts integer, next_retry_at timestamptz, razorpay_event_id text, flag text)
language plpgsql security definer set search_path = '' as $$
declare
  v_rows integer;
begin
  perform private.admin_require('owner');
  return query select * from private.admin_billing_event_rows(p_ws, p_type, 10000, coalesce(p_show_test, false),
    coalesce(p_flagged_only, false));
  get diagnostics v_rows = row_count;
  perform private.admin_audit('export_billing_log', null,
    jsonb_build_object('workspace_id', p_ws, 'event_type', p_type, 'show_test', coalesce(p_show_test, false),
      'flagged_only', coalesce(p_flagged_only, false), 'rows', v_rows));
end;
$$;

revoke execute on function public.admin_billing_events(uuid, text, integer, boolean, boolean),
  public.admin_billing_events_export(uuid, text, boolean, boolean) from public, anon;
grant execute on function public.admin_billing_events(uuid, text, integer, boolean, boolean),
  public.admin_billing_events_export(uuid, text, boolean, boolean) to authenticated;
