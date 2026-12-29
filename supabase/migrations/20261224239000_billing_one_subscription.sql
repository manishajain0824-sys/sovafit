set local lock_timeout = '5s';

-- Billing: no new checkout while an old subscription may still charge, and what the workspace owner can read about it.
--
-- 1. private.billing_checkout_blocked: why a new plan is refused. One answer for checkout and for the page.
--      comped, already_subscribed, subscription_pending   as before
--      old_plan_not_ended                                 an approved, charged or halted subscription isn't proven ended
-- 2. A try nobody approved doesn't block. billing_checkout_prepare lists them; billing-checkout ends them at Razorpay first.
--    billing_checkout_record refuses while another one isn't proven ended ('old_checkout_not_ended'), under the billing row
--    lock, so of two checkouts at the same moment only one is recorded.
-- 3. my_billing -> payments, for the owner only (null for staff):
--      cancel_request        none, open, unconfirmed (open for 2 minutes without proof), confirmed, failed
--      cancel_requested_at   for open, unconfirmed and failed
--      payments_stopped_at   Razorpay's own time, null when it gave none
--      may_still_charge      an approved subscription isn't proven ended
--      new_plan_blocked      the answer of 1, or null
--
-- Deploy: this migration before the function billing-checkout. Billing stays off.

alter table public.billing_cancel_requests
  add column ended_at timestamptz,  -- when Razorpay says it ended; never our own time (cancelled_at can be the request's)
  add constraint billing_cancel_requests_ended_at check (ended_at is null or status = 'confirmed');

-- Checkouts nobody ever approved, as far as we know: not linked, no payment, and not proven ended.
create function private.billing_unapproved_checkouts(p_ws uuid) returns setof text
language sql stable security definer set search_path = '' as $$
  select u.sub from private.billing_unended_subscriptions(p_ws) u
  where u.place = 4 and not exists (select 1 from public.billing_payments bp where bp.razorpay_subscription_id = u.sub);
$$;

create function private.billing_checkout_blocked(p_ws uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when b.status = 'comped' then 'comped'
    when b.status in ('active', 'past_due') then 'already_subscribed'
    -- Cancelled, but the paid time is still running: a second purchase now would pay for the same days twice.
    when b.status = 'cancelled' and b.tier_code <> 'free' and b.current_period_end > now() then 'already_subscribed'
    -- Authenticated and waiting for its first charge, or kept after the trial ended.
    when b.razorpay_subscription_id is not null and b.status not in ('lapsed', 'cancelled')
      and exists (select 1 from private.billing_unended_subscriptions(p_ws) u where u.sub = b.razorpay_subscription_id)
      and not exists (select 1 from public.billing_checkout_attempts a
        where a.workspace_id = p_ws and a.razorpay_subscription_id = b.razorpay_subscription_id
          and a.status in ('superseded', 'abandoned')) then 'subscription_pending'
    when exists (select 1 from private.billing_unended_subscriptions(p_ws) u
      where u.sub not in (select x from private.billing_unapproved_checkouts(p_ws) x)) then 'old_plan_not_ended'
  end
  from public.workspace_billing b where b.workspace_id = p_ws;
$$;

-- As in 20261224235000; the checks on earlier subscriptions moved to billing_checkout_blocked.
create or replace function private.billing_checkout_tier(p_ws uuid, p_user uuid, p_tier public.billing_tier,
  p_interval public.billing_interval) returns public.billing_tiers
language plpgsql security definer set search_path = '' as $$
declare
  b public.workspace_billing%rowtype;
  t public.billing_tiers%rowtype;
  v_blocked text;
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
  -- After the lock, so a checkout that was just recorded is seen.
  v_blocked := private.billing_checkout_blocked(p_ws);
  if v_blocked is not null then
    raise exception '%', v_blocked using errcode = '55000';
  end if;
  -- A new purchase only: a coach who already pays was answered above, and keeps the plan and the cancel button.
  if not private.billing_country_allowed(b.signup_ip_country, b.market) then
    raise exception 'country_not_supported' using errcode = '55000';
  end if;
  -- No approved words, no checkout. Refused here so that no subscription is created at Razorpay first.
  if not exists (select 1 from public.billing_consent_versions) then
    raise exception 'consent_not_ready' using errcode = '55000';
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

-- As in 20261224233000; an ended subscription is never reused, and the unapproved ones are listed.
create or replace function public.billing_checkout_prepare(p_ws uuid, p_user uuid, p_tier public.billing_tier,
  p_interval public.billing_interval) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  t public.billing_tiers%rowtype := private.billing_checkout_tier(p_ws, p_user, p_tier, p_interval);
  b public.workspace_billing%rowtype;
  v_reuse text;
  v_recent jsonb;
  v_unapproved jsonb;
begin
  select * into b from public.workspace_billing wb where wb.workspace_id = p_ws;
  v_reuse := (select a.razorpay_subscription_id from public.billing_checkout_attempts a
      where a.workspace_id = p_ws and a.tier_code = t.code and a.interval = t.interval and a.status = 'created'
        and a.created_at > now() - interval '1 day'
        and a.razorpay_subscription_id in (select x from private.billing_unapproved_checkouts(p_ws) x)
      order by a.created_at desc limit 1);
  -- Everything else may only be a try nobody approved: the function ends these at Razorpay before it creates a new one.
  v_unapproved := coalesce((select jsonb_agg(x order by x) from private.billing_unapproved_checkouts(p_ws) x), '[]'::jsonb);
  v_recent := coalesce((select jsonb_agg(r.razorpay_subscription_id) from (
      select a.razorpay_subscription_id from public.billing_checkout_attempts a
      where a.workspace_id = p_ws and a.status in ('created', 'superseded') and a.created_at > now() - interval '1 day'
      order by a.created_at desc limit 5) r), '[]'::jsonb);
  if v_reuse is null and (select count(*) from public.billing_checkout_attempts a
      where a.workspace_id = p_ws and a.created_at > now() - interval '1 hour') >= 5 then
    raise exception 'too_many_attempts' using errcode = '55000';
  end if;
  return jsonb_build_object(
    'plan_id', t.razorpay_plan_id, 'amount_minor', t.amount_minor, 'currency', upper(t.market::text),
    'client_limit', t.client_limit, 'market', t.market,
    'start_at', case when b.status = 'trialing' and t.code = 'solo' and b.trial_ends_at > now() + interval '10 minutes'
                     then b.trial_ends_at end,
    'reuse_subscription_id', v_reuse, 'recent_subscription_ids', v_recent,
    'unapproved_subscription_ids', v_unapproved);
end;
$$;

-- As in 20261224235000; an ended subscription can't be opened again, and never two at once.
create or replace function public.billing_checkout_record(p_ws uuid, p_user uuid, p_subscription_id text,
  p_tier public.billing_tier, p_interval public.billing_interval, p_consent_version text, p_amount_minor bigint,
  p_currency text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  t public.billing_tiers%rowtype := private.billing_checkout_tier(p_ws, p_user, p_tier, p_interval);  -- locks the billing row
  a public.billing_checkout_attempts%rowtype;
begin
  if nullif(btrim(coalesce(p_subscription_id, '')), '') is null then
    raise exception 'subscription id required' using errcode = '22023';
  end if;
  if not exists (select 1 from public.billing_consent_versions v where v.id = p_consent_version) then
    raise exception 'unknown_consent_version' using errcode = '22023';
  end if;
  if p_amount_minor is distinct from t.amount_minor or upper(p_currency) is distinct from upper(t.market::text) then
    raise exception 'price_changed' using errcode = '55000';
  end if;

  select * into a from public.billing_checkout_attempts x where x.razorpay_subscription_id = p_subscription_id;
  if found then
    if a.workspace_id <> p_ws or a.status <> 'created' or a.tier_code <> t.code or a.interval <> t.interval
       or a.market <> t.market then
      raise exception 'checkout_changed' using errcode = '55000';
    end if;
  end if;
  if exists (select 1 from public.billing_cancel_requests c
      where c.razorpay_subscription_id = p_subscription_id and c.status = 'confirmed') then
    raise exception 'checkout_changed' using errcode = '55000';  -- it has ended
  end if;
  -- Never two at once. Two tabs can both prepare; the billing row is locked here, so only the first is recorded.
  if exists (select 1 from private.billing_unended_subscriptions(p_ws) u where u.sub <> p_subscription_id) then
    raise exception 'old_checkout_not_ended' using errcode = '55000';
  end if;
  if a.id is null then
    insert into public.billing_checkout_attempts (workspace_id, razorpay_subscription_id, tier_code, interval, market,
      created_by)
    values (p_ws, p_subscription_id, t.code, t.interval, t.market, p_user)
    returning * into a;
  end if;
  update public.billing_checkout_attempts set status = 'superseded'
  where workspace_id = p_ws and status = 'created' and razorpay_subscription_id <> p_subscription_id;

  insert into public.billing_renewal_consents (user_id, user_name, workspace_id, workspace_name, consent_version, tier_code,
    interval, amount_minor, currency, razorpay_subscription_id)
  values (p_user, private.admin_name(p_user), p_ws, (select w.name from public.workspaces w where w.id = p_ws),
    p_consent_version, t.code, t.interval, t.amount_minor, upper(t.market::text), p_subscription_id);
  return a.id;
end;
$$;

-- Every caller comes through here. private.billing_apply saves the end; this adds Razorpay's own time of it.
create or replace function public.billing_apply(p_ws uuid, p_intent text, p_facts jsonb, p_event_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb := private.billing_apply(p_ws, p_intent, p_facts, p_event_id);
begin
  if p_intent in ('cancelled', 'completed') and (p_facts ->> 'ended_at')::timestamptz <= now() then
    update public.billing_cancel_requests set ended_at = (p_facts ->> 'ended_at')::timestamptz
    where workspace_id = p_ws and razorpay_subscription_id = p_facts ->> 'subscription_id' and status = 'confirmed'
      and ended_at is null;
  end if;
  return r;
end;
$$;

-- For my_billing, which has checked that the caller is the owner. No ids and no reason text.
create function private.billing_owner_payments(p_ws uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_linked text := (select b.razorpay_subscription_id from public.workspace_billing b where b.workspace_id = p_ws);
  r public.billing_cancel_requests%rowtype;
begin
  -- The newest one still open, else the newest failed one whose subscription isn't proven ended. The end of another
  -- subscription doesn't clear a failure: the first may still charge.
  select * into r from public.billing_cancel_requests c
  where c.workspace_id = p_ws and (c.status = 'open' or (c.status = 'failed'
    and c.razorpay_subscription_id in (select u.sub from private.billing_unended_subscriptions(p_ws) u)))
  order by (c.status = 'open') desc, c.requested_at desc limit 1;
  if not found then
    -- The plan's own subscription, or without one the last the owner cancelled. A try that expired says nothing.
    select * into r from public.billing_cancel_requests c
    where c.workspace_id = p_ws and c.status = 'confirmed'
      and case when v_linked is null then c.source = 'owner' else c.razorpay_subscription_id = v_linked end
    order by c.closed_at desc limit 1;
  end if;
  return jsonb_build_object(
    'cancel_request', case when r.id is null then 'none'
      when r.status = 'open' and r.requested_at < now() - interval '2 minutes' then 'unconfirmed' else r.status end,
    'cancel_requested_at', case when r.status in ('open', 'failed') then r.requested_at end,
    'payments_stopped_at', r.ended_at,
    'may_still_charge', exists (select 1 from private.billing_unended_subscriptions(p_ws) u
      where u.sub not in (select x from private.billing_unapproved_checkouts(p_ws) x)),
    'new_plan_blocked', private.billing_checkout_blocked(p_ws));
end;
$$;

-- As in 20261130610000, plus payments.
create or replace function public.my_billing(p_ws uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  b public.workspace_billing%rowtype;
  v_limit integer;
  v_active integer;
  v_paused integer;
  v_open integer;
  v_free boolean;
begin
  if p_ws is null or not public.is_coach_of(p_ws) then
    raise exception 'not a coach of this workspace' using errcode = '42501';
  end if;
  select * into b from public.workspace_billing wb where wb.workspace_id = p_ws;
  v_limit := private.client_limit(p_ws);
  select count(*) filter (where p.user_id is null)::integer, count(p.user_id)::integer into v_active, v_paused
  from public.workspace_members m
  left join public.paused_clients p on p.workspace_id = m.workspace_id and p.user_id = m.user_id
  where m.workspace_id = p_ws and m.role = 'client';
  select count(*)::integer into v_open from public.client_invites i
  where i.workspace_id = p_ws and i.accepted_at is null and i.expires_at > now();
  v_free := b.active_choice_at is null or now() - b.active_choice_at >= interval '30 days'
    or exists (select 1 from public.paused_clients p where p.workspace_id = p_ws and p.paused_at > b.active_choice_at);
  return jsonb_build_object(
    'enforced', private.billing_enforced(),
    'enabled', coalesce((select c.billing_enabled from public.app_config c limit 1), false),
    -- Only the owner can choose who is active (choose_active_clients); staff see the choice read-only.
    'is_owner', exists (select 1 from public.workspace_members m
                        where m.workspace_id = p_ws and m.user_id = (select auth.uid()) and m.role = 'owner'),
    -- Paused clients are locked out of the app (and can't be messaged) only once this is on (20261130600000).
    'clients_locked_out', private.client_lock_on(),
    'status', b.status,
    'tier', b.tier_code,
    'interval', b.interval,
    'limit', v_limit,
    'active', v_active,
    'paused', v_paused,
    'open_invites', v_open,
    'seats_in_use', v_active + v_open,
    'trial_ends_at', b.trial_ends_at,
    'current_period_end', b.current_period_end,
    'cancel_at_period_end', coalesce(b.cancel_at_period_end, false),
    'active_choice_at', b.active_choice_at,
    'choice_free', v_free,
    'next_choice_at', case when v_free then null else b.active_choice_at + interval '30 days' end,
    'payments', case when private.is_workspace_owner(p_ws) then private.billing_owner_payments(p_ws) end);
end;
$$;

revoke execute on function private.billing_unapproved_checkouts(uuid), private.billing_checkout_blocked(uuid),
  private.billing_owner_payments(uuid),
  private.billing_checkout_tier(uuid, uuid, public.billing_tier, public.billing_interval)
  from public, anon, authenticated, service_role;
revoke execute on function public.billing_apply(uuid, text, jsonb, text),
  public.billing_checkout_prepare(uuid, uuid, public.billing_tier, public.billing_interval),
  public.billing_checkout_record(uuid, uuid, text, public.billing_tier, public.billing_interval, text, bigint, text)
  from public, anon, authenticated;
grant execute on function public.billing_apply(uuid, text, jsonb, text),
  public.billing_checkout_prepare(uuid, uuid, public.billing_tier, public.billing_interval),
  public.billing_checkout_record(uuid, uuid, text, public.billing_tier, public.billing_interval, text, bigint, text)
  to service_role;
revoke execute on function public.my_billing(uuid) from public, anon;
grant execute on function public.my_billing(uuid) to authenticated;
