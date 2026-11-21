-- Coach sign-in security: passkeys, authenticator app (TOTP), recovery codes and trusted devices on the coach website.
-- Mockups SEC1–SEC4 (PO approved 2026-11-21). Clients (the iPhone app) are not affected: nothing here is read for them.
--
-- Who can touch what:
--   * coach_recovery_codes: nobody but the service role. The web app reads and writes it only inside the narrowly
--     scoped server functions in apps/web/src/lib/coach-security/store.ts (recovery code check, new codes, count).
--     The hashes are HMAC-SHA256 with a server-only pepper (RECOVERY_CODE_PEPPER), so even a leaked row is useless.
--   * coach_security, coach_passkeys, coach_trusted_devices: the coach may read their own rows (RLS), only the
--     service role writes. A password-only session (the thing we are protecting against) can't bump, lower or reset
--     anything here.
--   * The admin "Reset two-step sign-in" runs in the admin-coach Edge Function (service role) and records the change
--     with public.admin_reset_two_step below, which writes the audit row in the same transaction.
--
-- No new security definer function is callable by coaches. The one new definer function (admin_reset_two_step) is
-- service-role only and exists because the admin audit log is append-only and written only by definer functions
-- (20261109010000_admin_core.sql), like every other admin_* change.

-- 1. Per-coach state --------------------------------------------------------------------------------------------------

create table public.coach_security (
  user_id uuid primary key references auth.users (id) on delete cascade,
  -- Bumped by "Sign out everywhere" and the admin reset. A trusted-device cookie carries the epoch it was made in and
  -- stops working when it changes.
  device_epoch integer not null default 0 check (device_epoch >= 0),
  -- When the epoch last changed. A session whose sign-in (passkey, code, or password) is older than this no longer
  -- counts and is signed out of the coach site, except epoch_keep_session: the session that made the change itself
  -- (a recovery code or a new password ends every OTHER session, not the one in use).
  epoch_at timestamptz,
  epoch_keep_session uuid,
  -- Wrong codes in a row (authenticator or recovery code) on the coach site, and the lock-out they trigger.
  failed_attempts integer not null default 0 check (failed_attempts >= 0),
  locked_until timestamptz,
  -- Set when the coach saves a set of recovery codes (SEC2), cleared when a recovery code is used or an admin resets.
  -- Null = the set-up is not finished, so the coach site sends them back to it.
  codes_generated_at timestamptz,
  -- Shown on the admin coach page ("Last sign-in · Today 9:12 · passkey").
  last_signin_at timestamptz,
  last_signin_method text check (last_signin_method in ('passkey', 'totp', 'recovery', 'trusted_device', 'setup')),
  -- The authenticator-app factor (auth.mfa_factors.id) the coach set up through CalTracker. Like passkeys, Supabase lets
  -- a password-only session enrol an authenticator on an account that has none, so a code sign-in counts only while
  -- every verified authenticator on the account is this one (apps/web method check).
  totp_factor_id uuid,
  updated_at timestamptz not null default now()
);
comment on table public.coach_security is
  'Coach sign-in security state (device epoch, set-up finished, last sign-in). Read: owner. Write: service role.';

-- Passkeys this coach set up through the coach site. Supabase Auth keeps the credential itself (auth.webauthn_*); this
-- row says it was added from a secure session (or during the first set-up). A passkey sign-in counts only while every
-- passkey on the account is on this list: Supabase lets a password-only session add a passkey to an account without an
-- authenticator app, so an unlisted passkey is treated as an intruder's and removed (apps/web passkey check).
create table public.coach_passkeys (
  passkey_id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- "iPhone", "MacBook" … from the browser that added it (Supabase's own name is often just "Passkey").
  friendly_name text not null default '' check (char_length(friendly_name) <= 60),
  created_at timestamptz not null default now()
);
create index coach_passkeys_user_idx on public.coach_passkeys (user_id, created_at);

-- Devices told to skip the code for 30 days. The cookie is the real check (HMAC-signed, bound to user and epoch); these
-- rows only power "Trusted devices · 3 · for 30 days".
create table public.coach_trusted_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  label text not null default '' check (char_length(label) <= 60),
  device_epoch integer not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index coach_trusted_devices_user_idx on public.coach_trusted_devices (user_id, expires_at);

-- What happened to a coach's sign-in security (wrong codes, lock-outs, recovery codes used, resets), for support.
create table public.coach_security_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('code_failed', 'recovery_failed', 'locked', 'recovery_used', 'password_changed',
    'signed_out_everywhere', 'method_removed', 'admin_reset', 'email_code_sent')),
  at timestamptz not null default now(),
  details jsonb not null default '{}'
);
create index coach_security_events_user_idx on public.coach_security_events (user_id, id desc);

-- One-time recovery codes, stored as HMAC hashes. used_at set = spent.
create table public.coach_recovery_codes (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  code_hash text not null check (code_hash ~ '^[0-9a-f]{64}$'),
  used_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, code_hash)
);

-- 2. Privileges and row-level security --------------------------------------------------------------------------------

revoke all on table public.coach_security, public.coach_passkeys, public.coach_trusted_devices, public.coach_recovery_codes,
  public.coach_security_events from public, anon, authenticated, service_role;
grant select, insert, update, delete on table
  public.coach_security, public.coach_passkeys, public.coach_trusted_devices, public.coach_recovery_codes to service_role;
grant select, insert on table public.coach_security_events to service_role;
-- The coach reads their own state (one row per request in requireCoach; the Settings card lists).
grant select on table public.coach_security, public.coach_passkeys, public.coach_trusted_devices to authenticated;

alter table public.coach_security enable row level security;
alter table public.coach_passkeys enable row level security;
alter table public.coach_trusted_devices enable row level security;
alter table public.coach_recovery_codes enable row level security;
alter table public.coach_security_events enable row level security;

create policy coach_security_own on public.coach_security for select to authenticated
  using (user_id = (select auth.uid()));
create policy coach_passkeys_own on public.coach_passkeys for select to authenticated
  using (user_id = (select auth.uid()));
create policy coach_trusted_devices_own on public.coach_trusted_devices for select to authenticated
  using (user_id = (select auth.uid()));
-- coach_recovery_codes and coach_security_events: no policy at all (service role only).

-- Authenticators that already exist (admins who also coach, set up on the admin site before this change) are
-- approved now: before this change an authenticator gave no access to the coach site, so nobody had a reason to plant one.
insert into public.coach_security (user_id, totp_factor_id)
select distinct on (f.user_id) f.user_id, f.id
from auth.mfa_factors f
where f.factor_type = 'totp' and f.status = 'verified'
  and exists (select 1 from public.workspace_members m where m.user_id = f.user_id and m.role in ('owner', 'staff'))
order by f.user_id, f.created_at
on conflict (user_id) do nothing;

-- 3. Epoch bump (service role) ----------------------------------------------------------------------------------------

-- "Sign out everywhere", a recovery code, a new password: one atomic increment (PostgREST can't express
-- epoch = epoch + 1). Every trusted device stops working and every session signed in before now stops counting,
-- except p_keep_session (the session making the change; null = none). Security invoker, service role only.
create function public.coach_security_bump_epoch(p_user_id uuid, p_keep_session uuid default null) returns integer
language sql security invoker set search_path = '' as $$
  insert into public.coach_security as s (user_id, device_epoch, epoch_at, epoch_keep_session)
  values (p_user_id, 1, now(), p_keep_session)
  on conflict (user_id) do update
    set device_epoch = s.device_epoch + 1, epoch_at = now(), epoch_keep_session = p_keep_session, updated_at = now()
  returning device_epoch;
$$;
revoke execute on function public.coach_security_bump_epoch(uuid, uuid) from public, anon, authenticated;
grant execute on function public.coach_security_bump_epoch(uuid, uuid) to service_role;

-- Code entry on the coach site (authenticator, recovery or email code). Before Supabase is asked, the attempt takes a
-- slot in ONE statement, so parallel requests can't slip past the limit: 5 tries, then code entry locks for 15
-- minutes. Returns the try number, or null when locked (the 6th try locks). A right code resets the count
-- (coach_security_clear_failures); a wrong one is logged (coach_security_note_failure). Service role only, invoker.
create function public.coach_security_take_attempt(p_user_id uuid) returns integer
language plpgsql security invoker set search_path = '' as $$
declare
  v_count integer;
  v_until timestamptz;
begin
  insert into public.coach_security (user_id) values (p_user_id) on conflict (user_id) do nothing;
  update public.coach_security s set failed_attempts = s.failed_attempts + 1, updated_at = now()
  where s.user_id = p_user_id and (s.locked_until is null or s.locked_until <= now())
  returning s.failed_attempts into v_count;
  if v_count is null then
    return null;
  end if;
  if v_count > 5 then
    update public.coach_security s set locked_until = now() + interval '15 minutes', failed_attempts = 0, updated_at = now()
    where s.user_id = p_user_id returning s.locked_until into v_until;
    insert into public.coach_security_events (user_id, kind, details) values (p_user_id, 'locked', jsonb_build_object('until', v_until));
    return null;
  end if;
  return v_count;
end;
$$;

-- A wrong code: logged. The 5th wrong one in a row locks code entry straight away. Returns the lock time, or null.
create function public.coach_security_note_failure(p_user_id uuid, p_kind text) returns timestamptz
language plpgsql security invoker set search_path = '' as $$
declare
  v_until timestamptz;
begin
  insert into public.coach_security_events (user_id, kind) values (p_user_id, p_kind);
  update public.coach_security s set locked_until = now() + interval '15 minutes', failed_attempts = 0, updated_at = now()
  where s.user_id = p_user_id and s.failed_attempts >= 5
  returning s.locked_until into v_until;
  if v_until is not null then
    insert into public.coach_security_events (user_id, kind, details) values (p_user_id, 'locked', jsonb_build_object('until', v_until));
  end if;
  return v_until;
end;
$$;

-- An email code for the first set-up: at most 3 per 15 minutes, and none while code entry is locked. The row lock
-- makes parallel requests wait their turn. True = send it (and it is logged).
create function public.coach_security_take_email_send(p_user_id uuid) returns boolean
language plpgsql security invoker set search_path = '' as $$
declare
  v_locked timestamptz;
begin
  insert into public.coach_security (user_id) values (p_user_id) on conflict (user_id) do nothing;
  select s.locked_until into v_locked from public.coach_security s where s.user_id = p_user_id for update;
  if v_locked is not null and v_locked > now() then
    return false;
  end if;
  if (select count(*) from public.coach_security_events e
      where e.user_id = p_user_id and e.kind = 'email_code_sent' and e.at > now() - interval '15 minutes') >= 3 then
    return false;
  end if;
  insert into public.coach_security_events (user_id, kind) values (p_user_id, 'email_code_sent');
  return true;
end;
$$;

revoke execute on function public.coach_security_take_attempt(uuid), public.coach_security_note_failure(uuid, text),
  public.coach_security_take_email_send(uuid) from public, anon, authenticated;
grant execute on function public.coach_security_take_attempt(uuid), public.coach_security_note_failure(uuid, text),
  public.coach_security_take_email_send(uuid) to service_role;

-- 4. Admin reset (service role, called by the admin-coach Edge Function) -----------------------------------------------

-- The database half of "Reset two-step sign-in": after the Edge Function has checked owner + aal2 with the admin's JWT
-- (admin_require_owner) and before it deletes the Supabase Auth factors and passkeys. Clears recovery codes, approved
-- passkeys and trusted devices, bumps the epoch (every session of the coach stops counting at once) and writes the
-- audit row, and ends every Supabase session of the coach, all in one transaction. The password is not touched. p_details: what the Edge Function found
-- ({passkeys, authenticator}), stored in the audit row.
-- Security definer: the audit log is append-only and written only by definer functions (admin_core).
create function public.admin_reset_two_step(p_admin_id uuid, p_user_id uuid, p_details jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_codes integer;
  v_passkeys integer;
  v_devices integer;
  v_sessions integer := 0;
  v_sessions_ended boolean := true;
begin
  perform private.admin_require_owner_id(p_admin_id);
  if not exists (select 1 from public.workspace_members m where m.user_id = p_user_id and m.role in ('owner', 'staff')) then
    raise exception 'admin: not a coach' using errcode = 'P0002';
  end if;
  if p_admin_id = p_user_id then
    raise exception 'admin: you can''t reset your own two-step sign-in here' using errcode = '22023';
  end if;

  delete from public.coach_recovery_codes c where c.user_id = p_user_id and c.used_at is null;
  get diagnostics v_codes = row_count;
  delete from public.coach_recovery_codes c where c.user_id = p_user_id;
  delete from public.coach_passkeys p where p.user_id = p_user_id;
  get diagnostics v_passkeys = row_count;
  delete from public.coach_trusted_devices d where d.user_id = p_user_id and d.expires_at > now();
  get diagnostics v_devices = row_count;
  delete from public.coach_trusted_devices d where d.user_id = p_user_id;

  insert into public.coach_security as s (user_id, device_epoch, epoch_at, codes_generated_at)
  values (p_user_id, 1, now(), null)
  on conflict (user_id) do update
    set device_epoch = s.device_epoch + 1, epoch_at = now(), epoch_keep_session = null, codes_generated_at = null,
      totp_factor_id = null, failed_attempts = 0, locked_until = null, updated_at = now();
  insert into public.coach_security_events (user_id, kind, details) values (p_user_id, 'admin_reset', jsonb_build_object('admin_id', p_admin_id));

  -- End every Supabase session of the coach (their refresh tokens go with them), so no app or browser stays signed in.
  -- If this database doesn't let us (hosted grants on auth.sessions), the epoch bump above still locks every session
  -- out of the coach site, and the reset goes on; the audit row says which.
  begin
    delete from auth.sessions x where x.user_id = p_user_id;
    get diagnostics v_sessions = row_count;
  exception when insufficient_privilege then
    v_sessions_ended := false;
  end;

  perform private.admin_audit_as(p_admin_id, 'reset_two_step', p_user_id,
    coalesce(p_details, '{}'::jsonb) || jsonb_build_object(
      'recovery_codes_left', v_codes, 'approved_passkeys', v_passkeys, 'trusted_devices', v_devices,
      'sessions_ended', v_sessions, 'sessions_end_failed', not v_sessions_ended));
  return jsonb_build_object('recovery_codes_left', v_codes, 'approved_passkeys', v_passkeys, 'trusted_devices', v_devices,
    'sessions_ended', v_sessions, 'sessions_end_failed', not v_sessions_ended);
end;
$$;
revoke execute on function public.admin_reset_two_step(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.admin_reset_two_step(uuid, uuid, jsonb) to service_role;

-- 5. Admin coach page: the "Two-step sign-in" panel (SEC4) ---------------------------------------------------------------

-- Same as 20261109010100_admin_reads.sql plus 'two_step'. The authenticator flag reads auth.mfa_factors (verified TOTP);
-- passkeys are the approved ones (coach_passkeys), which is what the coach site trusts.
create or replace function public.admin_coach(p_user_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_ws uuid[];
begin
  perform private.admin_require('readonly');
  select array_agg(m.workspace_id) into v_ws
  from public.workspace_members m where m.user_id = p_user_id and m.role in ('owner', 'staff');
  if v_ws is null then
    raise exception 'admin: not a coach' using errcode = 'P0002';
  end if;

  return jsonb_build_object(
    'user_id', p_user_id,
    'name', private.admin_name(p_user_id),
    'clients', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', c.user_id, 'name', c.name) order by c.name, c.user_id)
      from (select distinct m.user_id, private.admin_name(m.user_id) as name
            from public.workspace_members m where m.workspace_id = any (v_ws) and m.role = 'client') c), '[]'::jsonb),
    'programs', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'weeks', p.weeks) order by p.name, p.id)
      from public.programs p where p.workspace_id = any (v_ws)), '[]'::jsonb),
    'meals_shared', (select count(*) from public.coach_meals cm where cm.workspace_id = any (v_ws) and cm.deleted_at is null),
    'median_reply_minutes_30d', (
      with msgs as (
        select m.conversation_id, m.created_at, m.sender_id = c.client_id as from_client,
          lag(m.sender_id = c.client_id) over (partition by m.conversation_id order by m.created_at, m.id) as prev_from_client
        from public.messages m join public.conversations c on c.id = m.conversation_id
        where c.workspace_id = any (v_ws) and m.created_at >= now() - interval '30 days'
      ), gaps as (
        select extract(epoch from (
          select min(r.created_at) from public.messages r
          where r.conversation_id = s.conversation_id and r.sender_id = p_user_id and r.created_at > s.created_at
        ) - s.created_at) / 60 as minutes
        from msgs s
        where s.from_client and s.prev_from_client is distinct from true
      )
      select round(percentile_cont(0.5) within group (order by g.minutes))::integer from gaps g where g.minutes is not null
    ),
    'two_step', jsonb_build_object(
      'passkeys', coalesce((
        select jsonb_agg(p.friendly_name order by p.created_at, p.passkey_id)
        from public.coach_passkeys p where p.user_id = p_user_id), '[]'::jsonb),
      'authenticator', exists (
        select 1 from auth.mfa_factors f
        where f.user_id = p_user_id and f.factor_type = 'totp' and f.status = 'verified'),
      'recovery_codes_left', (
        select count(*) from public.coach_recovery_codes r where r.user_id = p_user_id and r.used_at is null),
      'set_up', (select s.codes_generated_at is not null from public.coach_security s where s.user_id = p_user_id),
      'last_signin_at', (select s.last_signin_at from public.coach_security s where s.user_id = p_user_id),
      'last_signin_method', (select s.last_signin_method from public.coach_security s where s.user_id = p_user_id)
    )
  );
end;
$$;
