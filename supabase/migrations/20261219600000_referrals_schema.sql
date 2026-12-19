-- Coach referrals, R2: schema, the free-month ledger, the coach's own reads and attaching a code at sign-up.
-- Plan: ~/sovafit-ops/plans/admin-referrals/coach-referrals-plan.md + coach-referrals-review.md. Owner decisions
-- (decisions-log, 18 Dec): D3 an earned month is kept 90 days, then lapses and still counts toward the cap; D4 at most
-- 3 referral months for life, months an admin gives don't count; D7 the referrer sees the invited coach as "Priya S."
-- and never their payment progress; D8 a credit is always one full month (the next payment date moves later).
-- Pure rules mirrored here live in packages/shared/src/billing/referrals.ts (PR #538): normaliseReferralCode,
-- attachVerdict, grantVerdict, creditState, referrerVisibleStage.
--
-- Everything is inert while app_config.referrals_enabled = false (and billing_enabled = false): the coach RPCs refuse
-- and attach_referral writes nothing. Nothing here moves money or calls Razorpay. The qualification job (R3) and the
-- claim (R4) are later PRs.
--
-- Data kept after a workspace is deleted: a referral that earned a month and every credit, with name snapshots (the
-- same rule as billing_payments: the free month is part of the billing record). Referrals that never earned anything
-- are deleted with either workspace.

set lock_timeout = '5s';

create extension if not exists pgcrypto with schema extensions;

-- Switch ---------------------------------------------------------------------------------------------------------------
alter table public.app_config add column referrals_enabled boolean not null default false;

create function private.referrals_enabled() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.billing_enabled() and coalesce((select c.referrals_enabled from public.app_config c limit 1), false);
$$;

-- Referrals: new columns, and rows that earned a month outlive the workspaces -----------------------------------------
alter table public.referrals
  add column code_used text,
  add column referrer_name text,
  add column referred_display text,
  add column flags text[] not null default '{}',
  add column void_at timestamptz,
  add column updated_at timestamptz not null default now();

alter table public.referrals
  alter column referrer_workspace drop not null,
  alter column referred_workspace drop not null,
  drop constraint referrals_referrer_workspace_fkey,
  drop constraint referrals_referred_workspace_fkey;
alter table public.referrals
  add constraint referrals_referrer_workspace_fkey foreign key (referrer_workspace)
    references public.workspaces (id) on delete set null,
  add constraint referrals_referred_workspace_fkey foreign key (referred_workspace)
    references public.workspaces (id) on delete set null,
  add constraint referrals_void_reason check (status <> 'void' or void_reason is not null);

create trigger referrals_touch_updated_at before update on public.referrals
  for each row execute function public.touch_updated_at();

-- Credits: one row per free month (D8: always a whole month) ---------------------------------------------------------
create table public.referral_credits (
  id uuid primary key default gen_random_uuid(),
  referrer_workspace uuid references public.workspaces (id) on delete set null,
  referrer_name text,
  -- The referrer owner's normalised email when the month was earned: the cap of 3 is per person, so deleting the
  -- workspace and signing up again does not start a new 3 (D4). Kept after the workspace is deleted.
  referrer_key text,
  source text not null check (source in ('referral', 'admin')),
  referral_id uuid unique references public.referrals (id) on delete restrict,
  status text not null default 'pending' check (status in ('pending', 'claiming', 'applied', 'void', 'expired')),
  earned_at timestamptz not null default now(),
  expires_at timestamptz not null,
  note text,
  claimed_at timestamptz,
  applied_at timestamptz,
  applied_subscription_id text unique,
  period_end_before timestamptz,
  period_end_after timestamptz,
  void_reason text,
  void_at timestamptz,
  attempts integer not null default 0 check (attempts >= 0),
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((source = 'referral') = (referral_id is not null)),
  check (expires_at > earned_at),
  check (status <> 'applied' or (applied_at is not null and period_end_after is not null)),
  check (status <> 'void' or void_reason is not null)
);
create index referral_credits_referrer_idx on public.referral_credits (referrer_workspace);
create index referral_credits_referrer_key_idx on public.referral_credits (referrer_key) where referrer_key is not null;
create index referral_credits_pending_idx on public.referral_credits (expires_at) where status = 'pending';

-- Insert: the server sets the dates, the name and the person key; at most 3 referral months per person, ever (D3,
-- D4), only for a qualified referral and a referrer that may earn (not a test or comped workspace: grantVerdict
-- 'not_eligible'). The referrer's billing row is locked first (same lock order as billing_apply), and a lock on the
-- person key covers their other workspaces, so two grants at once can't both pass.
create function private.referral_credits_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_used integer;
begin
  if new.referrer_workspace is null then
    raise exception 'a credit needs a referrer' using errcode = '23502';
  end if;
  if new.status <> 'pending' then
    raise exception 'a credit starts pending' using errcode = '23514';
  end if;
  new.earned_at := coalesce(new.earned_at, now());
  new.expires_at := new.earned_at + interval '90 days';
  new.referrer_name := (select w.name from public.workspaces w where w.id = new.referrer_workspace);
  new.referrer_key := (select private.normalise_email(u.email)
                       from public.workspace_members m join auth.users u on u.id = m.user_id
                       where m.workspace_id = new.referrer_workspace and m.role = 'owner'
                       order by m.created_at limit 1);
  new.claimed_at := null;
  new.applied_at := null;
  new.applied_subscription_id := null;
  new.period_end_before := null;
  new.period_end_after := null;
  new.attempts := 0;
  perform 1 from public.workspace_billing b where b.workspace_id = new.referrer_workspace for update;
  if not found then
    raise exception 'no billing row for the referrer' using errcode = 'P0002';
  end if;
  if new.source = 'referral' then
    if not exists (select 1 from public.referrals r
                   where r.id = new.referral_id and r.referrer_workspace = new.referrer_workspace) then
      raise exception 'the referral belongs to another referrer' using errcode = '23514';
    end if;
    if not exists (select 1 from public.referrals r where r.id = new.referral_id and r.status = 'qualified') then
      raise exception 'the referral has not qualified' using errcode = '23514';
    end if;
    if exists (select 1 from public.workspaces w where w.id = new.referrer_workspace and w.is_test)
       or exists (select 1 from public.workspace_billing b
                  where b.workspace_id = new.referrer_workspace and b.status = 'comped') then
      raise exception 'this workspace cannot earn referral months' using errcode = '23514';
    end if;
    if new.referrer_key is not null then
      perform pg_advisory_xact_lock(hashtextextended('referral_cap:' || new.referrer_key, 0));
    end if;
    -- Every referral month that is not void counts, expired ones too (D3), across the person's workspaces, deleted
    -- ones included. Admin months never count (D4).
    select count(*) into v_used from public.referral_credits c
    where (c.referrer_workspace = new.referrer_workspace or c.referrer_key = new.referrer_key)
      and c.source = 'referral' and c.status <> 'void';
    if v_used >= 3 then
      raise exception 'referral cap reached' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;
create trigger referral_credits_before_insert before insert on public.referral_credits
  for each row execute function private.referral_credits_before_insert();

-- Update: who, what and when a month was earned never change; status only moves forward.
create function private.referral_credits_before_update() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.source is distinct from old.source or new.referral_id is distinct from old.referral_id
     or new.earned_at is distinct from old.earned_at or new.expires_at is distinct from old.expires_at
     or new.created_at is distinct from old.created_at or new.referrer_key is distinct from old.referrer_key
     or (new.referrer_workspace is distinct from old.referrer_workspace and new.referrer_workspace is not null) then
    raise exception 'a credit''s owner, source and dates are fixed' using errcode = '23514';
  end if;
  if new.status is distinct from old.status and not (
       (old.status = 'pending' and new.status in ('claiming', 'void', 'expired'))
    or (old.status = 'claiming' and new.status in ('applied', 'pending', 'void'))) then
    raise exception 'a credit cannot go from % to %', old.status, new.status using errcode = '23514';
  end if;
  if new.status = 'void' and old.status <> 'void' then
    new.void_at := coalesce(new.void_at, now());
  end if;
  new.updated_at := now();
  return new;
end;
$$;
create trigger referral_credits_before_update before update on public.referral_credits
  for each row execute function private.referral_credits_before_update();

-- workspace_billing.free_months_earned / _used are caches of this ledger: earned = credits not void (any source),
-- used = applied. Only this trigger writes them.
create function private.referral_credits_sync_cache() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_ws uuid;
begin
  foreach v_ws in array array_remove(array[
      case when tg_op <> 'DELETE' then new.referrer_workspace end,
      case when tg_op <> 'INSERT' then old.referrer_workspace end], null) loop
    update public.workspace_billing b
    set free_months_earned = (select count(*) from public.referral_credits c
                              where c.referrer_workspace = v_ws and c.status <> 'void'),
        free_months_used = (select count(*) from public.referral_credits c
                            where c.referrer_workspace = v_ws and c.status = 'applied')
    where b.workspace_id = v_ws;
  end loop;
  return null;
end;
$$;
create trigger referral_credits_sync_cache after insert or update or delete on public.referral_credits
  for each row execute function private.referral_credits_sync_cache();

-- A referral that never earned a month goes with either workspace (the foreign key sets the id to null, then this
-- deletes the row). One that earned a month stays, with its name snapshots, like a payment.
create function private.referrals_party_deleted() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (new.referrer_workspace is null or new.referred_workspace is null)
     and not exists (select 1 from public.referral_credits c where c.referral_id = new.id) then
    delete from public.referrals r where r.id = new.id;
  end if;
  return null;
end;
$$;
create trigger referrals_party_deleted after update of referrer_workspace, referred_workspace on public.referrals
  for each row execute function private.referrals_party_deleted();

-- Codes ----------------------------------------------------------------------------------------------------------------
-- Mirrors normaliseReferralCode: spaces and dashes dropped, upper case, 8 characters from A-Z and 2-9 without the
-- look-alikes O, 0, I and 1. Null when it isn't a code.
create function private.normalise_referral_code(p text) returns text
language sql immutable set search_path = '' as $$
  select case when c ~ '^[A-HJ-NP-Z2-9]{8}$' then c end
  from (select upper(regexp_replace(coalesce(p, ''), '[[:space:]-]', '', 'g')) as c) x;
$$;

-- The workspace's code, made the first time it is asked for. 32 letters, so each random byte maps evenly (256 / 32).
create function private.ensure_referral_code(p_ws uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_alpha constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_code text;
  v_bytes bytea;
  v_try integer := 0;
begin
  select b.referral_code into v_code from public.workspace_billing b where b.workspace_id = p_ws for update;
  if not found then
    raise exception 'no billing row for this workspace' using errcode = 'P0002';
  end if;
  if v_code is not null then
    return v_code;
  end if;
  loop
    v_try := v_try + 1;
    v_bytes := extensions.gen_random_bytes(8);
    v_code := '';
    for i in 0..7 loop
      v_code := v_code || substr(v_alpha, (get_byte(v_bytes, i) % 32) + 1, 1);
    end loop;
    begin
      update public.workspace_billing b set referral_code = v_code where b.workspace_id = p_ws;
      return v_code;
    exception when unique_violation then
      if v_try >= 5 then
        raise;
      end if;
    end;
  end loop;
end;
$$;

-- "Priya S.": the owner's first name and the first letter of their last name (D7). Never the email.
create function private.referral_display_name(p_ws uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select case
       when array_length(n.parts, 1) > 1 then n.parts[1] || ' ' || upper(left(n.parts[array_length(n.parts, 1)], 1)) || '.'
       else n.parts[1] end
     from public.workspace_members m
     join public.profiles p on p.id = m.user_id
     cross join lateral (select regexp_split_to_array(btrim(p.full_name), '[[:space:]]+') as parts) n
     where m.workspace_id = p_ws and m.role = 'owner' and btrim(p.full_name) <> ''
     order by m.created_at
     limit 1),
    'A coach');
$$;

-- Attach a code to a new coach's workspace. Called only from the sign-up completion (R5), never by a coach with a
-- workspace id of their choosing. Mirrors attachVerdict, plus the time rules: within 7 days of the workspace being
-- made and before its first payment. The answer is for logs and tests: callers must show the coach one generic
-- message for everything but 'ok' (no way to tell an unknown code from a refused one).
create function private.attach_referral(p_referred_ws uuid, p_code text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_code text := private.normalise_referral_code(p_code);
  v_referrer uuid;
begin
  if not private.referrals_enabled() then
    return 'off';
  end if;
  if v_code is null or p_referred_ws is null then
    return 'unknown';
  end if;
  select b.workspace_id into v_referrer from public.workspace_billing b where b.referral_code = v_code;
  if v_referrer is null or not exists (select 1 from public.workspaces w where w.id = p_referred_ws) then
    return 'unknown';
  end if;
  if v_referrer = p_referred_ws then
    return 'self';
  end if;
  -- Both billing rows, in a fixed order, so two attaches between the same pair can't cross.
  if (select count(*) from (select 1 from public.workspace_billing b where b.workspace_id in (v_referrer, p_referred_ws)
        order by b.workspace_id for update) x) <> 2 then
    return 'unknown';
  end if;

  if exists (select 1 from public.workspace_members a
             join public.workspace_members b on b.user_id = a.user_id
             where a.workspace_id = v_referrer and a.role = 'owner'
               and b.workspace_id = p_referred_ws and b.role = 'owner')
     or exists (select 1 from public.workspace_members a
                join auth.users ua on ua.id = a.user_id
                join public.workspace_members b on b.workspace_id = p_referred_ws and b.role = 'owner'
                join auth.users ub on ub.id = b.user_id
                where a.workspace_id = v_referrer and a.role = 'owner'
                  and private.normalise_email(ua.email) = private.normalise_email(ub.email)) then
    return 'self';
  end if;
  if exists (select 1 from public.workspaces w where w.id in (v_referrer, p_referred_ws) and w.is_test)
     or exists (select 1 from public.workspace_billing b
                where b.workspace_id in (v_referrer, p_referred_ws) and b.status = 'comped') then
    return 'not_allowed';
  end if;
  if exists (select 1 from public.referrals r where r.referred_workspace = p_referred_ws) then
    return 'already_referred';
  end if;
  -- Walk up from the referrer: meeting the new coach means the two invite each other, directly or in a chain.
  if exists (
    with recursive up (ws, depth) as (
      select v_referrer, 0
      union
      select r.referrer_workspace, up.depth + 1
      from public.referrals r join up on r.referred_workspace = up.ws
      where r.referrer_workspace is not null and up.depth < 100
    )
    select 1 from up where up.ws = p_referred_ws) then
    return 'mutual';
  end if;
  if (select w.created_at from public.workspaces w where w.id = p_referred_ws) < now() - interval '7 days'
     or exists (select 1 from public.billing_payments p where p.workspace_id = p_referred_ws) then
    return 'too_late';
  end if;

  insert into public.referrals (referrer_workspace, referred_workspace, status, code_used, referrer_name, referred_display)
  values (v_referrer, p_referred_ws, 'signed_up', v_code,
          (select w.name from public.workspaces w where w.id = v_referrer), private.referral_display_name(p_referred_ws));
  update public.workspace_billing b set referred_by_workspace = v_referrer where b.workspace_id = p_referred_ws;
  return 'ok';
end;
$$;

-- Coach reads: owner only, own workspace, two-step rule (is_coach_of, written in each function so the two-step audit
-- in coach_db_enforcement.test.sql sees it) ---------------------------------------------------------------------------
-- The owner's code (made on first use). Test workspaces and comped (partner) workspaces have none.
create function public.my_referral_code(p_ws uuid) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if not private.referrals_enabled() then
    raise exception 'referrals are switched off' using errcode = '55000';
  end if;
  if not (public.is_coach_of(p_ws) and private.is_workspace_owner(p_ws)) then
    raise exception 'only the workspace owner can see referrals' using errcode = '42501';
  end if;
  if exists (select 1 from public.workspaces w where w.id = p_ws and w.is_test)
     or exists (select 1 from public.workspace_billing b where b.workspace_id = p_ws and b.status = 'comped') then
    raise exception 'referrals are not available for this workspace' using errcode = '42501';
  end if;
  return private.ensure_referral_code(p_ws);
end;
$$;

-- Coaches this workspace invited: "Priya S.", when they signed up, and invited / earned / not_counted only (D7: never
-- whether or how much they paid, never why a referral did not count).
create function public.my_referrals(p_ws uuid)
returns table (id uuid, display_name text, stage text, signed_up_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.referrals_enabled() then
    raise exception 'referrals are switched off' using errcode = '55000';
  end if;
  if not (public.is_coach_of(p_ws) and private.is_workspace_owner(p_ws)) then
    raise exception 'only the workspace owner can see referrals' using errcode = '42501';
  end if;
  return query
    select r.id, coalesce(r.referred_display, 'A coach'),
      case when r.status in ('qualified', 'rewarded') then 'earned'
           when r.status = 'void' then 'not_counted'
           else 'invited' end,
      r.signed_up_at
    from public.referrals r
    where r.referrer_workspace = p_ws
    order by r.signed_up_at desc, r.id;
end;
$$;

-- This workspace's free months. A pending month past its date reads as expired before the nightly job marks it.
create function public.my_referral_credits(p_ws uuid)
returns table (id uuid, source text, status text, earned_at timestamptz, expires_at timestamptz,
  applied_at timestamptz, period_end_after timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.referrals_enabled() then
    raise exception 'referrals are switched off' using errcode = '55000';
  end if;
  if not (public.is_coach_of(p_ws) and private.is_workspace_owner(p_ws)) then
    raise exception 'only the workspace owner can see referrals' using errcode = '42501';
  end if;
  return query
    select c.id, c.source,
      case when c.status = 'pending' and now() >= c.expires_at then 'expired' else c.status end,
      c.earned_at, c.expires_at, c.applied_at, c.period_end_after
    from public.referral_credits c
    where c.referrer_workspace = p_ws
    order by c.earned_at desc, c.id;
end;
$$;

-- RLS and grants -------------------------------------------------------------------------------------------------------
alter table public.referral_credits enable row level security;
revoke all on table public.referral_credits from anon, authenticated, service_role;
grant select on table public.referral_credits to service_role;
-- workspace_billing: signed-in coaches read their own row (workspace_billing_coach_read), but not the referral
-- columns: staff must not see the owner's code or free months, and an invited coach's staff must not see who invited
-- them. A column list instead of the table grant (the web reads status and trial_ends_at, billing-read.ts); a column
-- added later is not readable until it is added here.
revoke select on table public.workspace_billing from authenticated;
grant select (workspace_id, market, market_flag, status, tier_code, interval, price_book, pending_tier_code,
  client_limit_override, trial_ends_at, current_period_end, cancel_at_period_end, cancelled_at, razorpay_customer_id,
  razorpay_subscription_id, replacement_subscription_id, subscription_ends_at, past_due_since, comp_reason, comp_until,
  promo_code, promo_discount, signup_ip_country, normalised_email, timezone, active_choice_at, payment_method_kind,
  last_event_at, updated_at) on public.workspace_billing to authenticated;
-- Referrals were service-role writable (step 1); now only these functions write them.
revoke insert, update, delete on table public.referrals from service_role;

revoke execute on function private.referrals_enabled(), private.referral_credits_before_insert(),
  private.referral_credits_before_update(), private.referral_credits_sync_cache(), private.referrals_party_deleted(),
  private.normalise_referral_code(text), private.ensure_referral_code(uuid), private.referral_display_name(uuid),
  private.attach_referral(uuid, text)
  from public, anon, authenticated, service_role;
revoke execute on function public.my_referral_code(uuid), public.my_referrals(uuid), public.my_referral_credits(uuid)
  from public, anon, service_role;
grant execute on function public.my_referral_code(uuid), public.my_referrals(uuid), public.my_referral_credits(uuid)
  to authenticated;
