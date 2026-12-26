set local lock_timeout = '5s';

-- Billing: what the subscription page needs to ask for the renewal agreement, and only the newest words count.
--
--   my_billing -> payments -> checkout (workspace owner only)
--     country_supported   may this workspace buy a paid plan (the country saved at sign-up); the country itself is not sent
--     consent             version and sentence of the newest approved words, null while there are none
--   billing_checkout_prepare   also returns consent_version, so the function can refuse old words before it asks Razorpay
--   billing_checkout_record    refuses words that are not the newest: 55000 consent_changed
--                              and another first payment than the coach was shown: 55000 first_payment_changed. That day is
--                              saved with the agreement (billing_renewal_consents.first_payment_at).
--   my_billing -> payments -> ended_plan   also on a trial or the Free plan, where an old plan may still charge
--
-- The sentence has three blanks, filled in by the page: {plan}, {period} (month or year) and {price}. The page treats a
-- sentence without them as "no words yet". billing_consent_versions stays EMPTY here: the words are not approved yet.
--
-- Deploy: after 20261224241000, together with the billing-checkout function. Billing stays off.

-- 1. The newest words ---------------------------------------------------------------------------------------------------
create function private.billing_consent_current() returns text
language sql stable security definer set search_path = '' as $$
  select v.id from public.billing_consent_versions v order by v.created_at desc, v.id desc limit 1;
$$;

-- When the first payment of a new checkout is taken: the end of the free trial (Solo only), null = at once.
create function private.billing_checkout_start(p_ws uuid, p_tier public.billing_tier) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select b.trial_ends_at from public.workspace_billing b
  where b.workspace_id = p_ws and p_tier = 'solo' and b.status = 'trialing' and b.trial_ends_at > now() + interval '10 minutes';
$$;
alter table public.billing_renewal_consents add column first_payment_at timestamptz;
comment on column public.billing_renewal_consents.first_payment_at is
  'When the first payment would be taken, as the coach was shown it. Null: at once.';

-- 2. The owner's page: as in 20261224241000, plus 'checkout' ------------------------------------------------------------
create or replace function private.billing_owner_payments(p_ws uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  b public.workspace_billing%rowtype;
  r public.billing_cancel_requests%rowtype;
  v_next text;
begin
  select * into b from public.workspace_billing wb where wb.workspace_id = p_ws;
  -- The newest one still open, else the newest failed one whose subscription isn't proven ended. The end of another
  -- subscription doesn't clear a failure: the first may still charge.
  select * into r from public.billing_cancel_requests c
  where c.workspace_id = p_ws and (c.status = 'open' or (c.status = 'failed'
    and c.razorpay_subscription_id in (select u.sub from private.billing_unended_subscriptions(p_ws) u)))
  order by (c.status = 'open') desc, c.requested_at desc limit 1;
  if not found then
    -- The plan's own subscription. Without one: the last that the owner cancelled, or that was approved or charged and
    -- then ended by itself or by hand at Razorpay. A try nobody approved that expired says nothing.
    select * into r from public.billing_cancel_requests c
    where c.workspace_id = p_ws and c.status = 'confirmed'
      and case when b.razorpay_subscription_id is not null then c.razorpay_subscription_id = b.razorpay_subscription_id
        else c.source = 'owner'
          or exists (select 1 from public.billing_checkout_attempts a where a.workspace_id = p_ws
            and a.razorpay_subscription_id = c.razorpay_subscription_id and a.status in ('authenticated', 'charged', 'abandoned'))
          or exists (select 1 from public.billing_payments bp where bp.workspace_id = p_ws
            and bp.razorpay_subscription_id = c.razorpay_subscription_id) end
    order by c.closed_at desc limit 1;
  end if;
  -- The next one a press ends: the order of billing_cancel_open, without the tries nobody approved.
  select u.sub into v_next from private.billing_unended_subscriptions(p_ws) u
  where u.sub not in (select x from private.billing_unapproved_checkouts(p_ws) x)
  order by u.place, u.made desc nulls last, u.sub limit 1;
  return jsonb_build_object(
    'cancel_request', case when r.id is null then 'none'
      when r.status = 'open' and r.requested_at < now() - interval '2 minutes' then 'unconfirmed' else r.status end,
    'cancel_requested_at', case when r.status in ('open', 'failed') then r.requested_at end,
    'payments_stopped_at', r.ended_at,
    'may_still_charge', exists (select 1 from private.billing_unended_subscriptions(p_ws) u
      where u.sub not in (select x from private.billing_unapproved_checkouts(p_ws) x)),
    'new_plan_blocked', private.billing_checkout_blocked(p_ws),
    -- The paid plan that ended here, while nothing replaced it. ended_at: when the plan stopped, not the payments.
    'ended_plan', case when b.tier_code = 'free' and b.status in ('lapsed', 'cancelled', 'trialing', 'free')
        and b.plan_ended_tier is not null then
      jsonb_build_object('tier', b.plan_ended_tier, 'ended_at', b.plan_ended_at, 'reason', b.plan_ended_reason) end,
    'cancelled_on', case when r.status = 'confirmed' and r.source = 'owner' then r.requested_at end,
    'subscription_plan', (select jsonb_build_object('tier', a.tier_code, 'interval', a.interval)
      from public.billing_checkout_attempts a where a.workspace_id = p_ws
        and a.razorpay_subscription_id = case when r.status = 'open' then r.razorpay_subscription_id
          else coalesce(v_next, r.razorpay_subscription_id) end),
    -- What the page needs before it offers a plan. The words are shown exactly as saved, with the plan and price filled in.
    'checkout', jsonb_build_object(
      'country_supported', private.billing_country_allowed(b.signup_ip_country, b.market),
      'consent', (select jsonb_build_object('version', v.id, 'sentence', v.sentence) from public.billing_consent_versions v
        where v.id = private.billing_consent_current())));
end;
$$;

-- 3. Checkout: as in 20261224239000, plus the newest version ------------------------------------------------------------
create or replace function public.billing_checkout_prepare(p_ws uuid, p_user uuid, p_tier public.billing_tier,
  p_interval public.billing_interval) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  t public.billing_tiers%rowtype := private.billing_checkout_tier(p_ws, p_user, p_tier, p_interval);
  v_reuse text;
  v_recent jsonb;
  v_unapproved jsonb;
begin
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
    'start_at', private.billing_checkout_start(p_ws, t.code),
    'reuse_subscription_id', v_reuse, 'recent_subscription_ids', v_recent,
    'unapproved_subscription_ids', v_unapproved,
    'consent_version', private.billing_consent_current());
end;
$$;

-- The version without a first payment day is closed like the one before it: nobody may run it, and it always refuses.
create or replace function public.billing_checkout_record(p_ws uuid, p_user uuid, p_subscription_id text,
  p_tier public.billing_tier, p_interval public.billing_interval, p_consent_version text, p_amount_minor bigint,
  p_currency text) returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'first_payment_changed' using errcode = '55000';
end;
$$;

-- p_first_payment_at is what the coach was shown (null: "you pay today"), and what Razorpay was asked for.
create function public.billing_checkout_record(p_ws uuid, p_user uuid, p_subscription_id text,
  p_tier public.billing_tier, p_interval public.billing_interval, p_consent_version text, p_amount_minor bigint,
  p_currency text, p_first_payment_at timestamptz) returns uuid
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
  if p_consent_version is distinct from private.billing_consent_current() then
    raise exception 'consent_changed' using errcode = '55000';
  end if;
  if p_amount_minor is distinct from t.amount_minor or upper(p_currency) is distinct from upper(t.market::text) then
    raise exception 'price_changed' using errcode = '55000';
  end if;
  -- To the second, as Razorpay keeps it.
  if date_trunc('second', p_first_payment_at) is distinct from date_trunc('second', private.billing_checkout_start(p_ws, t.code)) then
    raise exception 'first_payment_changed' using errcode = '55000';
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
    interval, amount_minor, currency, razorpay_subscription_id, first_payment_at)
  values (p_user, private.admin_name(p_user), p_ws, (select w.name from public.workspaces w where w.id = p_ws),
    p_consent_version, t.code, t.interval, t.amount_minor, upper(t.market::text), p_subscription_id,
    p_first_payment_at);
  return a.id;
end;
$$;

-- 4. Rights: as before ----------------------------------------------------------------------------------------------------
revoke execute on function private.billing_consent_current(), private.billing_owner_payments(uuid),
  private.billing_checkout_start(uuid, public.billing_tier),
  public.billing_checkout_record(uuid, uuid, text, public.billing_tier, public.billing_interval, text, bigint, text)
  from public, anon, authenticated, service_role;
revoke execute on function
  public.billing_checkout_prepare(uuid, uuid, public.billing_tier, public.billing_interval),
  public.billing_checkout_record(uuid, uuid, text, public.billing_tier, public.billing_interval, text, bigint, text, timestamptz)
  from public, anon, authenticated;
grant execute on function
  public.billing_checkout_prepare(uuid, uuid, public.billing_tier, public.billing_interval),
  public.billing_checkout_record(uuid, uuid, text, public.billing_tier, public.billing_interval, text, bigint, text, timestamptz)
  to service_role;
