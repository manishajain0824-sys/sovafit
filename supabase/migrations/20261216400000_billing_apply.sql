-- Coach billing, Step 3, PR 2 of 7 (plan ~/sovafit-ops/plans/razorpay-billing.md §2): the database side of Razorpay.
-- Nothing here calls Razorpay or holds a key. Everything is inactive while app_config.billing_enabled = false: every
-- new function refuses (55000) until it is switched on, and the two new switches start false.
--
-- 1. Switches: app_config.billing_usd_checkout (USD coaches can't start a checkout) and billing_invoices_live (invoice
--    numbers use the TST/ test series until the CA signs off the SOV/ format). Both false.
-- 2. workspace_billing.last_event_at (monotonic guard) and payment_method_kind (card / upi);
--    billing_events.flag (why an event changed nothing, or needs an admin look).
-- 3. billing_checkout_attempts: each Razorpay subscription our checkout created, so a second click reuses an unpaid
--    one and billing_apply knows the subscription belongs to the workspace.
-- 4. billing_invoices + billing_invoice_counters: one invoice per captured payment, numbered gap-free per financial
--    year and series inside the same transaction as the payment (a rollback takes the number back). Tax records:
--    kept when the workspace is deleted (set null + name snapshot), like billing_payments.
-- 5. private.billing_apply(ws, intent, facts, event_id): the ONLY writer of subscription state. Mirrors
--    packages/shared/src/billing/transitions.ts (applyBillingIntent). The caller (billing-webhook, PR 3) stores the
--    event first, re-reads the subscription / payment from Razorpay and passes that as facts; this function trusts
--    nothing about ownership: the subscription must already be the workspace's (or one of its checkout attempts), the
--    plan id must be a tier of the workspace's market, the currency must match. One event id changes state once.
--    public.billing_apply is the service-role wrapper (PostgREST exposes only public).
-- 6. Checkout guards for billing-checkout (PR 4): public.billing_checkout_prepare / billing_checkout_record, service
--    role only, workspace owner only (the edge function passes the signed-in user; the browser never sends a price,
--    plan id or currency).
-- 7. Owner-only reads for the coach website: public.my_billing_payments(ws), public.my_billing_invoices(ws). No full
--    card numbers or UPI ids (last 4 only).
--
-- Grants: the new tables are readable by service_role only (writes only through the functions above); anon and
-- authenticated get nothing. Every function has search_path = ''.

set lock_timeout = '5s';

-- 1, 2 ---------------------------------------------------------------------------------------------------------------
alter table public.app_config
  add column billing_usd_checkout boolean not null default false,
  add column billing_invoices_live boolean not null default false;

alter table public.workspace_billing
  add column last_event_at timestamptz,
  add column payment_method_kind text check (payment_method_kind in ('card', 'upi'));

alter table public.billing_events add column flag text;
create index billing_events_flag_idx on public.billing_events (received_at) where flag is not null;

-- 3 ------------------------------------------------------------------------------------------------------------------
create table public.billing_checkout_attempts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  razorpay_subscription_id text not null unique,
  tier_code public.billing_tier not null check (tier_code <> 'free'),
  interval public.billing_interval not null,
  market public.billing_market not null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  status text not null default 'created'
    check (status in ('created', 'authenticated', 'charged', 'superseded', 'abandoned'))
);
create index billing_checkout_attempts_ws_idx on public.billing_checkout_attempts (workspace_id, created_at desc);

-- 4 ------------------------------------------------------------------------------------------------------------------
create table public.billing_invoice_counters (
  fy text not null check (fy ~ '^\d{4}-\d{2}$'),
  prefix text not null check (prefix in ('SOV', 'TST')),
  next_no integer not null default 1 check (next_no between 1 and 1000000),
  primary key (fy, prefix)
);

create table public.billing_invoices (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid references public.workspaces (id) on delete set null,
  workspace_name text,
  billing_payment_id uuid not null unique references public.billing_payments (id) on delete restrict,
  number text not null unique check (char_length(number) <= 16),
  fy text not null check (fy ~ '^\d{4}-\d{2}$'),
  currency text not null,
  amount_minor bigint not null check (amount_minor >= 0),
  taxable_minor bigint not null check (taxable_minor >= 0),
  cgst_minor bigint not null default 0 check (cgst_minor >= 0),
  sgst_minor bigint not null default 0 check (sgst_minor >= 0),
  igst_minor bigint not null default 0 check (igst_minor >= 0),
  place_of_supply text check (place_of_supply in ('intra', 'inter', 'export')),
  buyer_name text,
  buyer_gstin text,
  issued_at timestamptz not null default now(),
  is_test boolean not null,
  check (taxable_minor + cgst_minor + sgst_minor + igst_minor = amount_minor)
);
create index billing_invoices_workspace_idx on public.billing_invoices (workspace_id);

alter table public.billing_checkout_attempts enable row level security;
alter table public.billing_invoice_counters enable row level security;
alter table public.billing_invoices enable row level security;
revoke all on table public.billing_checkout_attempts, public.billing_invoice_counters, public.billing_invoices
  from public, anon, authenticated, service_role;
grant select on table public.billing_checkout_attempts, public.billing_invoice_counters, public.billing_invoices
  to service_role;

-- Helpers --------------------------------------------------------------------------------------------------------------

-- The signed-in user is the workspace's owner (staff and clients aren't). Callers also check public.is_coach_of, which
-- adds the coach two-step session rule.
create function private.is_workspace_owner(p_ws uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_ws is not null and exists (
    select 1 from public.workspace_members m
    where m.workspace_id = p_ws and m.user_id = (select auth.uid()) and m.role = 'owner');
$$;

-- Indian financial year (April to March, India time) as '2026-27'. Mirrors financialYear() in shared/billing/tax.ts.
create function private.billing_fy(p_at timestamptz) returns text
language sql stable set search_path = '' as $$
  select s::text || '-' || right((s + 1)::text, 2)
  from (select case when extract(month from (p_at at time zone 'Asia/Kolkata')) >= 4
                    then extract(year from (p_at at time zone 'Asia/Kolkata'))::int
                    else extract(year from (p_at at time zone 'Asia/Kolkata'))::int - 1 end as s) x;
$$;

-- Next number of a series, gap-free: the counter row stays locked until the caller's transaction ends, and a rollback
-- takes the number back with it. SOV/26-27/000001 (live) or TST/26-27/000001 (test), as invoiceNumber() in shared.
create function private.billing_alloc_invoice_no(p_fy text, p_test boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_prefix text := case when p_test then 'TST' else 'SOV' end;
  v_no integer;
begin
  if p_fy is null or p_fy !~ '^\d{4}-\d{2}$' then
    raise exception 'financial year must look like 2026-27' using errcode = '22023';
  end if;
  insert into public.billing_invoice_counters as c (fy, prefix, next_no) values (p_fy, v_prefix, 2)
  on conflict (fy, prefix) do update set next_no = c.next_no + 1
  returning c.next_no - 1 into v_no;
  if v_no > 999999 then
    raise exception 'invoice sequence out of range' using errcode = '22003';
  end if;
  return v_prefix || '/' || substr(p_fy, 3) || '/' || lpad(v_no::text, 6, '0');
end;
$$;

-- One invoice for a captured payment (none twice). INR prices include 18% GST: taxable = round(amount / 1.18), GST =
-- the rest, split 9 + 9 intra-state or IGST inter-state (gstSplit() in shared); USD is an export (no GST). Place of
-- supply and the live format wait for the CA.
create function private.billing_issue_invoice(p_payment uuid, p_supply text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  p public.billing_payments%rowtype;
  v_id uuid;
  v_test boolean := not coalesce((select c.billing_invoices_live from public.app_config c limit 1), false);
  v_fy text;
  v_taxable bigint;
  v_gst bigint;
  v_supply text;
begin
  select * into p from public.billing_payments where id = p_payment for update;
  if not found or p.status <> 'captured' then
    return null;
  end if;
  select i.id into v_id from public.billing_invoices i where i.billing_payment_id = p_payment;
  if found then
    return v_id;
  end if;
  v_fy := private.billing_fy(coalesce(p.paid_at, now()));
  if upper(p.currency) = 'INR' then
    v_supply := case when p_supply = 'inter' then 'inter' else 'intra' end;
    v_taxable := round(p.amount_minor::numeric * 100 / 118)::bigint;
  else
    v_supply := 'export';
    v_taxable := p.amount_minor;
  end if;
  v_gst := p.amount_minor - v_taxable;
  insert into public.billing_invoices (workspace_id, workspace_name, billing_payment_id, number, fy, currency,
    amount_minor, taxable_minor, cgst_minor, sgst_minor, igst_minor, place_of_supply, issued_at, is_test)
  values (p.workspace_id, p.workspace_name, p.id, private.billing_alloc_invoice_no(v_fy, v_test), v_fy, upper(p.currency),
    p.amount_minor, v_taxable,
    case when v_supply = 'intra' then v_gst / 2 else 0 end,
    case when v_supply = 'intra' then v_gst - v_gst / 2 else 0 end,
    case when v_supply = 'inter' then v_gst else 0 end,
    v_supply, coalesce(p.paid_at, now()), v_test)
  returning id into v_id;
  update public.billing_payments set tax_minor = v_gst where id = p.id;
  return v_id;
end;
$$;

-- 5 ------------------------------------------------------------------------------------------------------------------
-- p_intent: authenticated | charged | pending | halted | cancelled | completed | cancel_scheduled | refund_full |
--   dispute_lost | ignore (what the RE-FETCHED Razorpay state means; never read from the event body).
-- p_facts (all from the re-fetch): subscription_id, plan_id (authenticated, charged), period_end (charged), event_at,
--   place_of_supply ('intra' | 'inter'), payment {id, amount_minor, currency, status, method, card_network, card_last4,
--   card_issuer_country, upi_id, fee_minor, paid_at} (charged; refund_full / dispute_lost need only payment.id).
-- p_event_id: a billing_events.razorpay_event_id the caller stored first. A second call with it changes nothing.
-- Returns {ok, status, flag?, reason?, duplicate?}. A refusal (ok = false) is final: the event is marked processed
-- with the reason in billing_events.flag. Bad input or a missing row raises, the whole call rolls back, and the
-- caller keeps the event for its retry job.
create function private.billing_apply(p_ws uuid, p_intent text, p_facts jsonb, p_event_id text) returns jsonb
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
        else
          v_reason := 'invalid';
        end if;
      when 'cancelled', 'completed' then
        if v_paid then
          update public.workspace_billing set status = 'cancelled', tier_code = 'free', interval = null,
            cancel_at_period_end = false, past_due_since = null, cancelled_at = now() where workspace_id = p_ws;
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

create function public.billing_apply(p_ws uuid, p_intent text, p_facts jsonb, p_event_id text) returns jsonb
language sql security definer set search_path = '' as $$
  select private.billing_apply(p_ws, p_intent, p_facts, p_event_id);
$$;

-- 6 ------------------------------------------------------------------------------------------------------------------
-- What a checkout may buy: the workspace owner (p_user, from the edge function's verified JWT), billing on, a paid tier
-- of the workspace's own market (USD only once billing_usd_checkout is on), with a Razorpay plan id set, and no live
-- subscription yet. Locks the billing row. Raises 55000 with a short reason, 42501 for anyone but the owner.
create function private.billing_checkout_tier(p_ws uuid, p_user uuid, p_tier public.billing_tier,
  p_interval public.billing_interval) returns public.billing_tiers
language plpgsql security definer set search_path = '' as $$
declare
  b public.workspace_billing%rowtype;
  t public.billing_tiers%rowtype;
begin
  if not private.billing_enabled() then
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

-- Returns {plan_id, amount_minor, currency, client_limit, market, start_at, reuse_subscription_id}. start_at: a Solo
-- checkout during a trial with more than 10 minutes left starts at the trial end (plan §1.2); null = charge now.
create function public.billing_checkout_prepare(p_ws uuid, p_user uuid, p_tier public.billing_tier,
  p_interval public.billing_interval) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  t public.billing_tiers%rowtype := private.billing_checkout_tier(p_ws, p_user, p_tier, p_interval);
  b public.workspace_billing%rowtype;
begin
  select * into b from public.workspace_billing wb where wb.workspace_id = p_ws;
  return jsonb_build_object(
    'plan_id', t.razorpay_plan_id, 'amount_minor', t.amount_minor, 'currency', upper(t.market::text),
    'client_limit', t.client_limit, 'market', t.market,
    'start_at', case when b.status = 'trialing' and t.code = 'solo' and b.trial_ends_at > now() + interval '10 minutes'
                     then b.trial_ends_at end,
    'reuse_subscription_id', (select a.razorpay_subscription_id from public.billing_checkout_attempts a
      where a.workspace_id = p_ws and a.tier_code = t.code and a.interval = t.interval and a.status = 'created'
        and a.created_at > now() - interval '1 day'
      order by a.created_at desc limit 1));
end;
$$;

-- Records a subscription billing-checkout just created; older unpaid attempts of the workspace are superseded.
create function public.billing_checkout_record(p_ws uuid, p_user uuid, p_subscription_id text,
  p_tier public.billing_tier, p_interval public.billing_interval) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  t public.billing_tiers%rowtype := private.billing_checkout_tier(p_ws, p_user, p_tier, p_interval);
  v_id uuid;
begin
  if nullif(btrim(coalesce(p_subscription_id, '')), '') is null then
    raise exception 'subscription id required' using errcode = '22023';
  end if;
  update public.billing_checkout_attempts set status = 'superseded'
  where workspace_id = p_ws and status = 'created' and razorpay_subscription_id <> p_subscription_id;
  insert into public.billing_checkout_attempts (workspace_id, razorpay_subscription_id, tier_code, interval, market,
    created_by)
  values (p_ws, p_subscription_id, t.code, t.interval, t.market, p_user)
  returning id into v_id;
  return v_id;
end;
$$;

-- 7 ------------------------------------------------------------------------------------------------------------------
create function public.my_billing_payments(p_ws uuid)
returns table (id uuid, paid_at timestamptz, amount_minor bigint, currency text, status text, method text,
  card_network text, card_last4 text, invoice_id uuid, invoice_number text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.billing_enabled() then
    raise exception 'billing is switched off' using errcode = '55000';
  end if;
  if not (public.is_coach_of(p_ws) and private.is_workspace_owner(p_ws)) then
    raise exception 'only the workspace owner can see payments' using errcode = '42501';
  end if;
  return query
    select p.id, p.paid_at, p.amount_minor, p.currency, p.status, p.method, p.card_network, right(p.card_last4, 4),
      i.id, i.number
    from public.billing_payments p
    left join public.billing_invoices i on i.billing_payment_id = p.id
    where p.workspace_id = p_ws
    order by p.paid_at desc nulls last, p.created_at desc;
end;
$$;

create function public.my_billing_invoices(p_ws uuid)
returns table (id uuid, number text, issued_at timestamptz, fy text, currency text, amount_minor bigint,
  taxable_minor bigint, cgst_minor bigint, sgst_minor bigint, igst_minor bigint, place_of_supply text,
  workspace_name text, buyer_name text, buyer_gstin text, is_test boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.billing_enabled() then
    raise exception 'billing is switched off' using errcode = '55000';
  end if;
  if not (public.is_coach_of(p_ws) and private.is_workspace_owner(p_ws)) then
    raise exception 'only the workspace owner can see invoices' using errcode = '42501';
  end if;
  return query
    select i.id, i.number, i.issued_at, i.fy, i.currency, i.amount_minor, i.taxable_minor, i.cgst_minor, i.sgst_minor,
      i.igst_minor, i.place_of_supply, i.workspace_name, i.buyer_name, i.buyer_gstin, i.is_test
    from public.billing_invoices i
    where i.workspace_id = p_ws
    order by i.issued_at desc, i.number desc;
end;
$$;

-- Grants -------------------------------------------------------------------------------------------------------------
revoke execute on function private.is_workspace_owner(uuid), private.billing_fy(timestamptz),
  private.billing_alloc_invoice_no(text, boolean), private.billing_issue_invoice(uuid, text),
  private.billing_apply(uuid, text, jsonb, text),
  private.billing_checkout_tier(uuid, uuid, public.billing_tier, public.billing_interval)
  from public, anon, authenticated, service_role;
revoke execute on function public.billing_apply(uuid, text, jsonb, text),
  public.billing_checkout_prepare(uuid, uuid, public.billing_tier, public.billing_interval),
  public.billing_checkout_record(uuid, uuid, text, public.billing_tier, public.billing_interval)
  from public, anon, authenticated;
grant execute on function public.billing_apply(uuid, text, jsonb, text),
  public.billing_checkout_prepare(uuid, uuid, public.billing_tier, public.billing_interval),
  public.billing_checkout_record(uuid, uuid, text, public.billing_tier, public.billing_interval)
  to service_role;
revoke execute on function public.my_billing_payments(uuid), public.my_billing_invoices(uuid)
  from public, anon, service_role;
grant execute on function public.my_billing_payments(uuid), public.my_billing_invoices(uuid) to authenticated;
