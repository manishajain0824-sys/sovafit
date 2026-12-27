set local lock_timeout = '5s';

-- Billing: the coach's agreement to renewals, and where paid plans can be bought.
--
-- Consent. Before paying, the coach ticks a box that says the plan renews at a price until it is cancelled. Each tick is one
-- row in billing_renewal_consents, written in the same step that records the checkout, so there is never a recorded
-- subscription without it. Rows are never edited or deleted. When an account or workspace is deleted only the link is
-- emptied: the names and the subscription id stay, as for payments.
-- Country. A workspace that signed up in a listed country can't buy a paid plan yet. The database decides, by the country
-- saved at sign-up (not today's visit).
--
-- New refusals from checkout, all 55000: country_not_supported, consent_not_ready (no approved words yet), price_changed
-- (the price the coach saw is not the price table's), checkout_changed (that subscription is not this unpaid checkout any
-- more); 22023 unknown_consent_version.
--
-- Additive. billing_consent_versions starts EMPTY on purpose: the words are not approved yet, and until a later migration
-- adds them every checkout is refused. Checkout is off by default anyway (app_config.billing_checkout_enabled). The
-- billing-checkout function that sends the consent must go live with this file.

-- 1. The words ------------------------------------------------------------------------------------------------------------
-- The sentence next to the box, exactly as shown. The plan and price in it are blanks; each consent row holds their values.
-- New words are a new row, added by a migration.
create table public.billing_consent_versions (
  id text primary key check (id ~ '^[a-z0-9][a-z0-9._-]{0,63}$'),
  sentence text not null check (btrim(sentence) <> ''),
  created_at timestamptz not null default now()
);

-- 2. One row per tick -----------------------------------------------------------------------------------------------------
create table public.billing_renewal_consents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete set null,
  user_name text not null,  -- as it was then; '' if the profile had none
  workspace_id uuid references public.workspaces (id) on delete set null,
  workspace_name text not null,
  consent_version text not null references public.billing_consent_versions (id),
  tier_code public.billing_tier not null check (tier_code <> 'free'),
  interval public.billing_interval not null,
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  razorpay_subscription_id text not null,
  agreed_at timestamptz not null default now()  -- the server's clock, never the caller's
);
create index billing_renewal_consents_ws_idx on public.billing_renewal_consents (workspace_id, agreed_at desc);
create index billing_renewal_consents_user_idx on public.billing_renewal_consents (user_id);
create index billing_renewal_consents_sub_idx on public.billing_renewal_consents (razorpay_subscription_id);

alter table public.billing_consent_versions enable row level security;
alter table public.billing_renewal_consents enable row level security;
revoke all on table public.billing_consent_versions, public.billing_renewal_consents from anon, authenticated, service_role;
grant select on table public.billing_consent_versions, public.billing_renewal_consents to service_role;

-- Holds for every role, the table owner included. The one change let through is a deleted account's or workspace's link
-- being emptied, which only the foreign key does (a trigger inside a trigger).
create function private.billing_consent_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and tg_table_name = 'billing_renewal_consents' and pg_trigger_depth() > 1 then
    if (new.user_id is null or new.user_id = old.user_id) and (new.workspace_id is null or new.workspace_id = old.workspace_id)
       and to_jsonb(new) - array['user_id', 'workspace_id'] = to_jsonb(old) - array['user_id', 'workspace_id'] then
      return new;
    end if;
  end if;
  raise exception 'consent records cannot be changed' using errcode = '42501';
end;
$$;
create trigger billing_consent_versions_immutable before update or delete on public.billing_consent_versions
  for each row execute function private.billing_consent_immutable();
create trigger billing_consent_versions_no_truncate before truncate on public.billing_consent_versions
  for each statement execute function private.billing_consent_immutable();
create trigger billing_renewal_consents_immutable before update or delete on public.billing_renewal_consents
  for each row execute function private.billing_consent_immutable();
create trigger billing_renewal_consents_no_truncate before truncate on public.billing_renewal_consents
  for each statement execute function private.billing_consent_immutable();

-- 3. Where paid plans can't be bought ------------------------------------------------------------------------------------
-- The only list in the database. DRAFT: it has not been legally reviewed yet. The 27 EU countries; the UK; Iceland,
-- Liechtenstein and Norway; the EU territories with a code of their own. packages/shared/src/billing/paid-countries.ts has
-- the same list for the screens, and a test compares the two.
create function private.billing_blocked_countries() returns text[]
language sql immutable set search_path = '' as $$
  select array[
    'AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT',
    'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK',
    'GB',
    'IS', 'LI', 'NO',
    'AX', 'GF', 'GP', 'MF', 'MQ', 'RE', 'YT'];
$$;

-- canBuyPaidPlan. An unknown country (none saved, or Cloudflare's XX) is fine on rupees only.
create function private.billing_country_allowed(p_country text, p_market public.billing_market) returns boolean
language sql immutable set search_path = '' as $$
  select case
    when upper(btrim(p_country)) = any (private.billing_blocked_countries()) then false
    when upper(btrim(p_country)) ~ '^[A-Z]{2}$' and upper(btrim(p_country)) <> 'XX' then true
    else coalesce(p_market = 'inr', false) end;
$$;

-- 4. Checkout: the body of 20261224234000 plus the country and "words are ready" -----------------------------------------
-- Both prepare and record go through this function.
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

-- 5. Recording a checkout, now with the consent ---------------------------------------------------------------------------
-- The old version, without a consent, is closed rather than dropped: nobody may run it, and it always refuses.
create or replace function public.billing_checkout_record(p_ws uuid, p_user uuid, p_subscription_id text,
  p_tier public.billing_tier, p_interval public.billing_interval) returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'consent_required' using errcode = '55000';
end;
$$;

-- p_amount_minor and p_currency are what the coach saw. They are only compared with the price table, never used as the price.
-- Called for a new subscription and again when an unpaid one is reused: every opening is a new tick, so a new row.
create function public.billing_checkout_record(p_ws uuid, p_user uuid, p_subscription_id text,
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
  else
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

revoke execute on function private.billing_consent_immutable(), private.billing_blocked_countries(),
  private.billing_country_allowed(text, public.billing_market),
  private.billing_checkout_tier(uuid, uuid, public.billing_tier, public.billing_interval),
  public.billing_checkout_record(uuid, uuid, text, public.billing_tier, public.billing_interval)
  from public, anon, authenticated, service_role;
revoke execute on function
  public.billing_checkout_record(uuid, uuid, text, public.billing_tier, public.billing_interval, text, bigint, text)
  from public, anon, authenticated;
grant execute on function
  public.billing_checkout_record(uuid, uuid, text, public.billing_tier, public.billing_interval, text, bigint, text)
  to service_role;
