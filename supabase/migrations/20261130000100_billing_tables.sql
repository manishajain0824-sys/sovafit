-- Coach billing, step 1, part 1: tables, tier catalog and the two switches (spec 8.1).
-- Everything here is inactive: app_config.billing_enabled and billing_enforced both start false, and nothing reads
-- these tables yet. Coaches may read their own workspace_billing and paused_clients rows; only service_role writes.
-- Naming: subscription / tier / billing (never "plan"). Money is bigint minor units (cents / paise).

create type public.billing_market as enum ('usd', 'inr');
create type public.billing_tier as enum ('free', 'solo', 'pro', 'studio');
create type public.billing_interval as enum ('month', 'year');
create type public.billing_status as enum ('trialing', 'free', 'active', 'past_due', 'lapsed', 'cancelled', 'comped');

-- Switches ---------------------------------------------------------------------------------------------------------
alter table public.app_config
  add column billing_enabled boolean not null default false,
  add column billing_enforced boolean not null default false;

-- Tier catalog (one row per price book, market, tier, interval; Free has no interval) -------------------------------
create table public.billing_tiers (
  id uuid primary key default gen_random_uuid(),
  code public.billing_tier not null,
  market public.billing_market not null,
  interval public.billing_interval,
  amount_minor bigint not null check (amount_minor >= 0),
  client_limit integer not null check (client_limit > 0),
  razorpay_plan_id text,
  price_book integer not null default 1,
  active boolean not null default true,
  sort integer not null default 0,
  check ((interval is null) = (code = 'free'))
);
create unique index billing_tiers_key on public.billing_tiers (price_book, market, code, interval) where interval is not null;
create unique index billing_tiers_free_key on public.billing_tiers (price_book, market, code) where interval is null;
create unique index billing_tiers_razorpay_plan on public.billing_tiers (razorpay_plan_id) where razorpay_plan_id is not null;

-- One row per workspace -------------------------------------------------------------------------------------------
create table public.workspace_billing (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  market public.billing_market not null default 'usd',
  market_flag text,
  status public.billing_status not null default 'trialing',
  tier_code public.billing_tier not null default 'free',
  interval public.billing_interval,
  price_book integer not null default 1,
  pending_tier_code public.billing_tier,
  client_limit_override integer check (client_limit_override is null or client_limit_override >= 0),
  trial_ends_at timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  cancelled_at timestamptz,
  razorpay_customer_id text,
  razorpay_subscription_id text,
  replacement_subscription_id text,
  subscription_ends_at timestamptz,
  past_due_since timestamptz,
  comp_reason text,
  comp_until timestamptz,
  referral_code text,
  referred_by_workspace uuid references public.workspaces (id) on delete set null,
  free_months_earned integer not null default 0 check (free_months_earned >= 0),
  free_months_used integer not null default 0 check (free_months_used >= 0),
  promo_code text,
  promo_discount jsonb,
  signup_ip_country text,
  normalised_email text,
  timezone text,
  active_choice_at timestamptz,
  updated_at timestamptz not null default now()
);
-- One live subscription per id, and a referral code names one workspace.
create unique index workspace_billing_subscription on public.workspace_billing (razorpay_subscription_id)
  where razorpay_subscription_id is not null;
create unique index workspace_billing_referral_code on public.workspace_billing (referral_code)
  where referral_code is not null;
create index workspace_billing_status_idx on public.workspace_billing (status);
create trigger workspace_billing_touch_updated_at before update on public.workspace_billing
  for each row execute function public.touch_updated_at();

-- Clients over the limit ---------------------------------------------------------------------------------------------
create table public.paused_clients (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  paused_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

-- Webhooks as received (kept after the workspace is deleted) -----------------------------------------------------------
create table public.billing_events (
  id uuid primary key default gen_random_uuid(),
  razorpay_event_id text not null unique,
  event_type text not null,
  payload jsonb not null,
  workspace_id uuid references public.workspaces (id) on delete set null,
  workspace_name text,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  error text,
  attempts integer not null default 0 check (attempts >= 0),
  next_retry_at timestamptz
);
create index billing_events_workspace_idx on public.billing_events (workspace_id);
create index billing_events_pending_idx on public.billing_events (next_retry_at) where processed_at is null;

-- Payments: tax records, not deleted with the workspace ---------------------------------------------------------------
create table public.billing_payments (
  id uuid primary key default gen_random_uuid(),
  razorpay_payment_id text not null unique,
  workspace_id uuid references public.workspaces (id) on delete set null,
  workspace_name text,
  razorpay_subscription_id text,
  amount_minor bigint not null check (amount_minor >= 0),
  currency text not null,
  fee_minor bigint check (fee_minor is null or fee_minor >= 0),
  tax_minor bigint check (tax_minor is null or tax_minor >= 0),
  method text,
  card_network text,
  card_last4 text,
  card_issuer_country text,
  upi_id text,
  status text not null,
  initiated_by text check (initiated_by in ('customer', 'admin', 'system')),
  paid_at timestamptz,
  created_at timestamptz not null default now()
);
create index billing_payments_workspace_idx on public.billing_payments (workspace_id);

-- Referrals ------------------------------------------------------------------------------------------------------------
create table public.referrals (
  id uuid primary key default gen_random_uuid(),
  referrer_workspace uuid not null references public.workspaces (id) on delete cascade,
  referred_workspace uuid not null unique references public.workspaces (id) on delete cascade,
  status text not null default 'signed_up' check (status in ('signed_up', 'paid_once', 'qualified', 'rewarded', 'void')),
  signed_up_at timestamptz not null default now(),
  first_paid_at timestamptz,
  qualified_at timestamptz,
  rewarded_at timestamptz,
  void_reason text,
  check (referrer_workspace <> referred_workspace)
);
create index referrals_referrer_idx on public.referrals (referrer_workspace);

-- Promo codes ----------------------------------------------------------------------------------------------------------
create table public.promo_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  kind text not null check (kind in ('percent_off', 'extra_trial_days')),
  value integer not null check (value > 0),
  market public.billing_market,
  months integer check (months is null or months > 0),
  max_uses integer check (max_uses is null or max_uses > 0),
  expires_at timestamptz,
  partner_label text,
  razorpay_offer_id text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check (kind <> 'percent_off' or value < 100)
);

create table public.promo_redemptions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null unique references public.workspaces (id) on delete cascade,
  promo_code_id uuid not null references public.promo_codes (id),
  redeemed_at timestamptz not null default now()
);
create index promo_redemptions_code_idx on public.promo_redemptions (promo_code_id);

-- RLS and grants -------------------------------------------------------------------------------------------------------
alter table public.billing_tiers enable row level security;
alter table public.workspace_billing enable row level security;
alter table public.paused_clients enable row level security;
alter table public.billing_events enable row level security;
alter table public.billing_payments enable row level security;
alter table public.referrals enable row level security;
alter table public.promo_codes enable row level security;
alter table public.promo_redemptions enable row level security;

revoke all on table public.billing_tiers, public.workspace_billing, public.paused_clients, public.billing_events,
  public.billing_payments, public.referrals, public.promo_codes, public.promo_redemptions
  from anon, authenticated, service_role;
grant select, insert, update, delete on table public.billing_tiers, public.workspace_billing, public.paused_clients,
  public.billing_events, public.billing_payments, public.referrals, public.promo_codes, public.promo_redemptions
  to service_role;
grant select on public.workspace_billing, public.paused_clients to authenticated;

create policy workspace_billing_coach_read on public.workspace_billing for select to authenticated
  using (public.is_coach_of(workspace_id));
create policy paused_clients_coach_read on public.paused_clients for select to authenticated
  using (public.is_coach_of(workspace_id));
-- The same restrictive two-step rule every other coach-readable workspace table has (coach_db_enforcement).
create policy coach_two_step on public.workspace_billing as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));
create policy coach_two_step on public.paused_clients as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));

-- Catalog (price book 1). Yearly = 10 x monthly. INR includes GST. Free has no interval and no Razorpay plan.
insert into public.billing_tiers (code, market, interval, amount_minor, client_limit, price_book, sort)
select p.code::public.billing_tier, p.market::public.billing_market, i.interval::public.billing_interval,
       p.monthly * i.factor, p.client_limit, 1, p.sort + i.sort
from (values
  ('solo',   'usd',   2900, 15, 10), ('pro',   'usd',   3900, 30, 20), ('studio', 'usd',   4900, 50, 30),
  ('solo',   'inr', 149900, 15, 40), ('pro',   'inr', 199900, 30, 50), ('studio', 'inr', 249900, 50, 60)
) as p(code, market, monthly, client_limit, sort)
cross join (values ('month', 1, 0), ('year', 10, 1)) as i(interval, factor, sort);

insert into public.billing_tiers (code, market, interval, amount_minor, client_limit, price_book, sort)
values ('free', 'usd', null, 0, 5, 1, 0), ('free', 'inr', null, 0, 5, 1, 1);
