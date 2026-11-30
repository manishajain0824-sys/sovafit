-- Coach billing, step 2: coach self sign-up with a 30-day trial (spec §4 step 2, §7, §8.1, §8.3, §15).
-- Inactive while app_config.billing_enabled = false: every function here refuses with signup_closed (55000).
--
-- Supabase's public sign-up stays off ([auth] enable_signup = false). The website's server (service role) runs the
-- whole flow (apps/web/src/app/marketing/signup/actions.ts):
--   1. signup_start      checks, limits, and (for a new person) a pending row holding the hash of a 6-digit code;
--                        the website emails the code, or a notice when the email already has an account or had a
--                        trial, and answers the same either way (no account enumeration);
--   2. signup_check_code the code (5 tries, 15 minutes);
--   3. Supabase Auth admin createUser (email confirmed: the code proved the inbox), then
--   4. signup_complete   trial claim, workspace, owner membership and the billing row: trialing for 30 days, up to
--                        15 clients (private.client_limit), market from the visitor's country.
-- One trial per person: trial_claims keeps the normalised email (and the business key), and outlives the workspace;
-- an existing account counts too. A business name already used by another workspace or trial does not stop a new
-- person (owner decision, 30 Nov): the trial starts and a 'trial_flag_business_name' row in billing_events lets the
-- admins look at it.

create schema if not exists private;

-- Helpers ----------------------------------------------------------------------------------------------------------

create function private.billing_enabled() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select c.billing_enabled from public.app_config c limit 1), false);
$$;

-- "A.B+promo@GoogleMail.com" -> "ab@gmail.com": lower case, +tag dropped; for Gmail also the dots, googlemail = gmail.
create function private.normalise_email(p text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  v text := lower(btrim(coalesce(p, '')));
  v_at integer := length(v) - position('@' in reverse(v)) + 1;
  v_local text;
  v_domain text;
begin
  if position('@' in v) = 0 then
    return v;
  end if;
  v_local := regexp_replace(left(v, v_at - 1), '\+.*$', '');
  v_domain := substr(v, v_at + 1);
  if v_domain in ('gmail.com', 'googlemail.com') then
    v_local := replace(v_local, '.', '');
    v_domain := 'gmail.com';
  end if;
  return v_local || '@' || v_domain;
end;
$$;

-- "Fit-Co  Studio!" -> "fitcostudio": lower case without spaces or punctuation.
create function private.business_key(p text) returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(lower(coalesce(p, '')), '[[:space:][:punct:]]+', '', 'g');
$$;

-- Is there room left in p_key's current window (fewer than p_limit hits)? Looks only; takes nothing.
create function private.rate_room(p_key text, p_window interval, p_limit integer) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select c.hits < p_limit from private.rate_counters c
                   where c.key = p_key
                     and c.window_start = to_timestamp(floor(extract(epoch from now()) / extract(epoch from p_window))
                                                       * extract(epoch from p_window))), p_limit > 0);
$$;

revoke execute on function private.billing_enabled(), private.normalise_email(text), private.business_key(text),
  private.rate_room(text, interval, integer) from public, anon, authenticated, service_role;

-- Tables -----------------------------------------------------------------------------------------------------------

-- Who has had a trial. Kept when the workspace is deleted, so deleting and signing up again is not a new trial.
create table public.trial_claims (
  normalised_email text primary key,
  business_key text not null,
  workspace_id uuid references public.workspaces (id) on delete set null,
  claimed_at timestamptz not null default now()
);
-- For the business-name flag (signup_complete): several people may share a business name.
create index trial_claims_business_idx on public.trial_claims (business_key);

-- Sign-ups in progress. No password: the browser keeps it until the code step.
create table public.coach_signups (
  id uuid primary key,
  email text not null,
  normalised_email text not null,
  first_name text not null,
  last_name text not null default '',
  business_name text not null,
  market public.billing_market not null,
  country text,
  timezone text,
  code_hash text not null,
  attempts integer not null default 0 check (attempts >= 0),
  expires_at timestamptz not null,
  verified_at timestamptz,
  completed_at timestamptz,
  user_id uuid references auth.users (id) on delete cascade,
  workspace_id uuid references public.workspaces (id) on delete set null,
  -- A stand-in for an email that already has an account or had a trial (see signup_start): it never verifies.
  decoy boolean not null default false,
  created_at timestamptz not null default now()
);
create index coach_signups_open_idx on public.coach_signups (normalised_email) where completed_at is null;
create index coach_signups_created_idx on public.coach_signups (created_at);

alter table public.trial_claims enable row level security;
alter table public.coach_signups enable row level security;
-- Read and written only by the security definer functions below.
revoke all on table public.trial_claims, public.coach_signups from public, anon, authenticated, service_role;

-- 1. Start ---------------------------------------------------------------------------------------------------------
-- p_id: chosen by the website (the code hash is bound to it). p_country: CF-IPCountry as sent by Cloudflare (never the
-- site's ?region= override); IN -> inr, anything else -> usd. p_visitor: the visitor's salted address hash, or null.
-- Returns 'code' (email the code), 'exists' (the email has an account) or 'trial_used' (this person had a trial).
-- Every outcome stores a row under p_id (a decoy for the last two), so the code step can't tell them apart. A business
-- name already in use is not a reason to refuse (see signup_complete). Limits (SQLSTATE PT429): signup_limit per
-- email (5 a day) and per visitor (5 an hour, 20 a day); signup_busy, for every outcome alike, when today's 60 codes or
-- 40 notices are used up (keeping Resend's 100 a day for invites).
create function public.signup_start(
  p_id uuid, p_email text, p_first_name text, p_last_name text, p_business text, p_country text, p_timezone text,
  p_code_hash text, p_visitor text
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_norm text := private.normalise_email(p_email);
  v_first text := btrim(coalesce(p_first_name, ''));
  v_last text := btrim(coalesce(p_last_name, ''));
  v_business text := btrim(coalesce(p_business, ''));
  v_key text := private.business_key(p_business);
  v_country text := upper(btrim(coalesce(p_country, '')));
  v_tz text := nullif(btrim(coalesce(p_timezone, '')), '');
  v_visitor text := nullif(btrim(coalesce(p_visitor, '')), '');
  v_status text;
begin
  if not private.billing_enabled() then
    raise exception 'signup_closed' using errcode = '55000';
  end if;
  if p_id is null or coalesce(p_code_hash, '') = '' or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 254
     or v_first = '' or length(v_first) > 100 or length(v_last) > 100
     or v_business = '' or length(v_business) > 80 or v_key = '' then
    raise exception 'name, business (1 to 80 characters), email and code are required' using errcode = '22023';
  end if;
  if v_country !~ '^[A-Z]{2}$' then
    v_country := null;
  end if;
  if length(v_tz) > 64 then
    v_tz := null;
  end if;

  -- One exception undoes every hit already taken in this call.
  if not private.rate_take('signup_email:' || encode(pg_catalog.sha256(convert_to(v_norm, 'UTF8')), 'hex'), interval '1 day', 5)
     or (v_visitor is not null and not private.rate_take(private.site_form_key('signup_ip_h', v_visitor), interval '1 hour', 5))
     or (v_visitor is not null and not private.rate_take(private.site_form_key('signup_ip_d', v_visitor), interval '1 day', 20)) then
    raise exception 'signup_limit' using errcode = 'PT429', detail = 'Too many sign-up attempts from here today.';
  end if;
  if exists (select 1 from auth.users u where private.normalise_email(u.email) = v_norm) then
    v_status := 'exists';
  elsif exists (select 1 from public.trial_claims c where c.normalised_email = v_norm) then
    v_status := 'trial_used';
  else
    v_status := 'code';
  end if;

  -- Daily totals: 60 code emails (signup_all) and 40 notice emails (signup_notice), so neither can use up Resend's
  -- allowance and known emails can't close sign-up for new people. "Busy" is decided the same way for every outcome
  -- (either total full), so it can't tell anyone which kind of email it was; only the matching total is spent.
  if not private.rate_room('signup_all', interval '1 day', 60) or not private.rate_room('signup_notice', interval '1 day', 40)
     or not private.rate_take(case when v_status = 'code' then 'signup_all' else 'signup_notice' end, interval '1 day',
                              case when v_status = 'code' then 60 else 40 end) then
    raise exception 'signup_busy' using errcode = 'PT429', detail = 'The daily total of sign-up emails is used up.';
  end if;

  -- A new code replaces this person's older ones.
  update public.coach_signups s set expires_at = now()
  where s.normalised_email = v_norm and s.completed_at is null and s.expires_at > now();

  -- Known emails get a decoy row: its hash matches no code, so the code step answers exactly as for a real sign-up
  -- ('wrong', then 'expired' after 5 tries) and can't tell anyone the email is known.
  insert into public.coach_signups (id, email, normalised_email, first_name, last_name, business_name, market, country,
                                    timezone, code_hash, expires_at, decoy)
  values (p_id, v_email, v_norm, v_first, v_last, v_business,
          case when v_country = 'IN' then 'inr'::public.billing_market else 'usd'::public.billing_market end,
          v_country, v_tz,
          case when v_status = 'code' then p_code_hash else 'decoy:' || gen_random_uuid()::text end,
          now() + interval '15 minutes', v_status <> 'code');
  return v_status;
end;
$$;

-- 2. Check the code ------------------------------------------------------------------------------------------------
-- Returns { ok: true, email, first_name, last_name, business_name } or { ok: false, reason: 'wrong' | 'expired' }.
-- Not an exception, so a wrong try is counted. The 5th wrong try ends the sign-up. A right code may be checked again
-- (the website retries if creating the account failed) until it expires.
create function public.signup_check_code(p_id uuid, p_code_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r public.coach_signups%rowtype;
begin
  if not private.billing_enabled() then
    raise exception 'signup_closed' using errcode = '55000';
  end if;
  select * into r from public.coach_signups s where s.id = p_id for update;
  if not found or r.completed_at is not null or r.expires_at <= now() or r.attempts >= 5 then
    return jsonb_build_object('ok', false, 'reason', 'expired');
  end if;
  if r.decoy or r.code_hash <> coalesce(p_code_hash, '') then
    update public.coach_signups s set attempts = s.attempts + 1,
      expires_at = case when s.attempts + 1 >= 5 then now() else s.expires_at end
    where s.id = p_id;
    return jsonb_build_object('ok', false, 'reason', 'wrong');
  end if;
  update public.coach_signups s set verified_at = now() where s.id = p_id;
  return jsonb_build_object('ok', true, 'email', r.email, 'first_name', r.first_name, 'last_name', r.last_name,
    'business_name', r.business_name);
end;
$$;

-- 3. Complete ------------------------------------------------------------------------------------------------------
-- p_user_id: the account the website just created for the sign-up's email. Returns the new workspace id.
-- Raises signup_not_verified (22023) unless the code was checked in the last 30 minutes and the sign-up isn't
-- complete; signup_wrong_account (22023) when the account has another email, a workspace or is an admin;
-- trial_used (23505) when this person already has a trial (a race with another sign-up of the same inbox).
create function public.signup_complete(p_id uuid, p_user_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  r public.coach_signups%rowtype;
  v_user_email text;
  v_ws uuid;
  v_key text;
  v_same_name boolean;
begin
  if not private.billing_enabled() then
    raise exception 'signup_closed' using errcode = '55000';
  end if;
  select * into r from public.coach_signups s where s.id = p_id for update;
  if not found or r.completed_at is not null or r.verified_at is null or r.verified_at < now() - interval '30 minutes' then
    raise exception 'signup_not_verified' using errcode = '22023';
  end if;
  select lower(u.email::text) into v_user_email from auth.users u where u.id = p_user_id;
  if v_user_email is distinct from r.email
     or exists (select 1 from public.workspace_members m where m.user_id = p_user_id)
     or exists (select 1 from public.admin_users a where a.user_id = p_user_id) then
    raise exception 'signup_wrong_account' using errcode = '22023';
  end if;

  v_key := private.business_key(r.business_name);
  -- Checked before this workspace exists, so it never matches itself.
  v_same_name := exists (select 1 from public.trial_claims c where c.business_key = v_key)
    or exists (select 1 from public.workspaces w where private.business_key(w.name) = v_key);

  insert into public.workspaces (name) values (r.business_name) returning id into v_ws;
  begin
    insert into public.trial_claims (normalised_email, business_key, workspace_id)
    values (r.normalised_email, v_key, v_ws);
  exception when unique_violation then
    -- Another sign-up of the same person (another spelling of the inbox) finished first. The whole call is undone.
    raise exception 'trial_used' using errcode = '23505';
  end;
  insert into public.workspace_members (workspace_id, user_id, role) values (v_ws, p_user_id, 'owner');
  -- The billing row comes from the workspaces trigger (private.create_billing_row); this makes it the trial.
  update public.workspace_billing b
  set market = r.market, status = 'trialing', tier_code = 'free', price_book = 1,
      trial_ends_at = now() + interval '30 days', signup_ip_country = r.country,
      normalised_email = r.normalised_email, timezone = r.timezone
  where b.workspace_id = v_ws;
  -- Same business name as another workspace or trial, another person: allowed, flagged for the admins. Stored as an
  -- already-processed billing event (kept with a name snapshot if the workspace goes); the id can't clash with
  -- Razorpay's (evt_...).
  if v_same_name then
    insert into public.billing_events (razorpay_event_id, event_type, payload, workspace_id, workspace_name, processed_at)
    values ('sovafit:trial_flag_business_name:' || v_ws, 'trial_flag_business_name',
            jsonb_build_object('business_key', v_key, 'business_name', r.business_name, 'signup_id', r.id),
            v_ws, r.business_name, now());
  end if;
  update public.coach_signups s set completed_at = now(), user_id = p_user_id, workspace_id = v_ws where s.id = p_id;
  return v_ws;
end;
$$;

-- 4. Did it finish? -------------------------------------------------------------------------------------------------
-- The workspace a completed sign-up made for this account, or null. When signup_complete's answer was lost (network),
-- the website asks this before undoing the account, so a committed sign-up is never left without its coach.
create function public.signup_result(p_id uuid, p_user_id uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select s.workspace_id from public.coach_signups s
  where s.id = p_id and s.user_id = p_user_id and s.completed_at is not null;
$$;

revoke execute on function public.signup_start(uuid, text, text, text, text, text, text, text, text),
  public.signup_check_code(uuid, text), public.signup_complete(uuid, uuid), public.signup_result(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.signup_start(uuid, text, text, text, text, text, text, text, text),
  public.signup_check_code(uuid, text), public.signup_complete(uuid, uuid), public.signup_result(uuid, uuid)
  to service_role;
