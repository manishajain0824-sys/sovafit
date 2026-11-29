-- Admin site: two-step codes checked by the admin site's server, with a lock-out, and an admin session cap.
-- Security review 2026-11-28 (H1, M4).
--
-- Before this, any session at aal2 passed private.admin_require. A session reaches aal2 by sending authenticator codes
-- straight to Supabase Auth (POST /auth/v1/factors/{id}/verify with the public anon key), which has no per-account
-- limit, so someone with an admin's password could guess the code from many addresses. Now:
--
--   1. admin_secure_sessions: one row per Supabase session (JWT session_id) whose code the admin site's server checked
--      itself, after taking a slot in admin_mfa_attempts (5 wrong codes, then 15 minutes locked). Written only through
--      public.admin_record_code (service role). A row lasts until 12 hours after the Supabase session was created
--      (auth.sessions.created_at), so a new code never renews an old session: then the admin signs in again.
--   2. private.admin_require (every admin_* function) also needs such a row for the caller's session, unexpired.
--   3. private.admin_require_fresh: the owner actions that change who is an admin, delete a workspace or reset a
--      coach's two-step need a code the admin site's server checked in the last 10 minutes (admin_secure_sessions.code_at,
--      not the JWT's amr time, which a code sent straight to Supabase Auth would move). admin_set_admin and
--      admin_remove_admin call it; the admin-coach Edge Function calls public.admin_require_owner_fresh() before a
--      delete or a two-step reset.
--
-- Kill switch, without a migration: `update public.app_config set admin_db_two_step = false;` (SQL editor) makes
-- the database skip check 2 (aal2 and the admin role are still required), and check 3 falls back to the JWT's amr time.
-- Only for an emergency (docs/runbooks/admin.md §1b); set it back to true once fixed.

-- 1. Tables ---------------------------------------------------------------------------------------------------------

create table public.admin_secure_sessions (
  -- auth.sessions.id = the JWT session_id claim: survives token refreshes and ends with sign-out.
  session_id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  -- Set by the database, never by the caller: 12 hours after the Supabase session began.
  expires_at timestamptz not null default now() + interval '12 hours',
  -- When the admin site's server last checked a code in this session (owner actions need one within 10 minutes).
  code_at timestamptz not null default now(),
  constraint admin_secure_sessions_12h check (expires_at <= created_at + interval '12 hours')
);
create index admin_secure_sessions_user_idx on public.admin_secure_sessions (user_id, expires_at);
comment on table public.admin_secure_sessions is
  'Admin sessions whose two-step code the admin site''s server checked (with the lock-out). Service role only.';
revoke all on table public.admin_secure_sessions from public, anon, authenticated, service_role;
grant select, delete on table public.admin_secure_sessions to service_role;
alter table public.admin_secure_sessions enable row level security;

-- Wrong two-step codes on the admin site, per account.
create table public.admin_mfa_attempts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  failed_attempts integer not null default 0 check (failed_attempts >= 0),
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);
comment on table public.admin_mfa_attempts is 'Admin site two-step code tries and lock-out. Service role only.';
revoke all on table public.admin_mfa_attempts from public, anon, authenticated, service_role;
grant select, insert, update, delete on table public.admin_mfa_attempts to service_role;
alter table public.admin_mfa_attempts enable row level security;

alter table public.app_config add column admin_db_two_step boolean not null default true;

-- 2. Attempts (service role only, called by the admin site's server before it asks Supabase Auth) -------------------

-- Takes a slot in ONE statement, so parallel requests can't slip past the limit: 5 tries, then 15 minutes locked.
-- Returns the try number, or null when locked (the 6th try locks). Same rule as coach_security_take_attempt.
create function public.admin_mfa_take_attempt(p_user_id uuid) returns integer
language plpgsql security invoker set search_path = '' as $$
declare
  v_count integer;
begin
  insert into public.admin_mfa_attempts (user_id) values (p_user_id) on conflict (user_id) do nothing;
  update public.admin_mfa_attempts a set failed_attempts = a.failed_attempts + 1, updated_at = now()
  where a.user_id = p_user_id and (a.locked_until is null or a.locked_until <= now())
  returning a.failed_attempts into v_count;
  if v_count is null then
    return null;
  end if;
  if v_count > 5 then
    update public.admin_mfa_attempts a set locked_until = now() + interval '15 minutes', failed_attempts = 0, updated_at = now()
    where a.user_id = p_user_id;
    return null;
  end if;
  return v_count;
end;
$$;

-- A wrong code: the 5th wrong one in a row locks straight away. Returns the lock time, or null.
create function public.admin_mfa_note_failure(p_user_id uuid) returns timestamptz
language plpgsql security invoker set search_path = '' as $$
declare
  v_until timestamptz;
begin
  update public.admin_mfa_attempts a set locked_until = now() + interval '15 minutes', failed_attempts = 0, updated_at = now()
  where a.user_id = p_user_id and a.failed_attempts >= 5
  returning a.locked_until into v_until;
  return v_until;
end;
$$;

-- A right code: the count starts again.
create function public.admin_mfa_clear_failures(p_user_id uuid) returns void
language sql security invoker set search_path = '' as $$
  update public.admin_mfa_attempts a set failed_attempts = 0, locked_until = null, updated_at = now()
  where a.user_id = p_user_id;
$$;

revoke execute on function public.admin_mfa_take_attempt(uuid), public.admin_mfa_note_failure(uuid),
  public.admin_mfa_clear_failures(uuid) from public, anon, authenticated;
grant execute on function public.admin_mfa_take_attempt(uuid), public.admin_mfa_note_failure(uuid),
  public.admin_mfa_clear_failures(uuid) to service_role;

-- The admin site's server checked a code in this session: record it (and the session, the first time). Returns the
-- session's end (12 hours after Supabase created it), or null when the session is already older than that or isn't
-- this user's: sign in again. A later code moves only code_at, never the end. Service role only.
create function public.admin_record_code(p_user_id uuid, p_session_id uuid) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  v_created timestamptz;
  v_expires timestamptz;
begin
  select s.created_at into v_created from auth.sessions s where s.id = p_session_id and s.user_id = p_user_id;
  if v_created is null or v_created <= now() - interval '12 hours' then
    return null;
  end if;
  insert into public.admin_secure_sessions as a (session_id, user_id, created_at, expires_at, code_at)
  values (p_session_id, p_user_id, v_created, v_created + interval '12 hours', now())
  on conflict (session_id) do update set code_at = now()
    where a.user_id = p_user_id and a.expires_at > now()
  returning a.expires_at into v_expires;
  return v_expires;
end;
$$;
revoke execute on function public.admin_record_code(uuid, uuid) from public, anon, authenticated;
grant execute on function public.admin_record_code(uuid, uuid) to service_role;

-- 3. The checks ---------------------------------------------------------------------------------------------------------

-- Does the caller's JWT name an admin session the admin site checked, not yet 12 hours old?
create function private.admin_secure_session() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.app_config c where not c.admin_db_two_step) or exists (
    select 1 from public.admin_secure_sessions s
    where s.session_id = nullif(auth.jwt() ->> 'session_id', '')::uuid
      and s.user_id = (select auth.uid())
      and s.expires_at > now()
  );
$$;

-- Same signature and checks as before, plus the checked session.
create or replace function private.admin_require(p_min public.admin_role) returns public.admin_role
language plpgsql stable security definer set search_path = '' as $$
declare
  v_role public.admin_role;
begin
  select a.role into v_role from public.admin_users a where a.user_id = auth.uid();
  if v_role is null or v_role < p_min or coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then
    raise exception 'admin: not authorised' using errcode = '42501';
  end if;
  if not private.admin_secure_session() then
    raise exception 'admin: sign in again' using errcode = '42501';
  end if;
  return v_role;
end;
$$;

-- A code the admin site's server checked in this session in the last 10 minutes. With the kill switch off there may be
-- no row, so it falls back to the JWT's amr totp time.
create function private.admin_require_fresh() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if exists (select 1 from public.app_config c where not c.admin_db_two_step) then
    if exists (
      select 1 from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) e
      where jsonb_typeof(e) = 'object' and e ->> 'method' = 'totp'
        and (e ->> 'timestamp') ~ '^\d+$'
        and (e ->> 'timestamp')::bigint between floor(extract(epoch from now()))::bigint - 600
          and floor(extract(epoch from now()))::bigint + 60
    ) then
      return;
    end if;
  elsif exists (
    select 1 from public.admin_secure_sessions s
    where s.session_id = nullif(auth.jwt() ->> 'session_id', '')::uuid
      and s.user_id = (select auth.uid())
      and s.code_at > now() - interval '10 minutes'
  ) then
    return;
  end if;
  raise exception 'admin: fresh code needed' using errcode = '42501';
end;
$$;

revoke execute on function private.admin_secure_session(), private.admin_require_fresh()
  from public, anon, authenticated, service_role;

-- The admin-coach Edge Function's first check before a delete or a two-step reset: owner, checked session, fresh code.
create function public.admin_require_owner_fresh() returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.admin_require('owner');
  perform private.admin_require_fresh();
  return true;
end;
$$;
revoke execute on function public.admin_require_owner_fresh() from public, anon, authenticated;
grant execute on function public.admin_require_owner_fresh() to authenticated;

-- 4. Owner changes to the admin list need a fresh code (bodies as in 20261109010000_admin_core.sql, plus the check) ---

create or replace function public.admin_set_admin(p_email text, p_role public.admin_role) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid;
  v_email text;
  v_previous public.admin_role;
begin
  perform private.admin_require('owner');
  perform private.admin_require_fresh();
  if p_role is null then
    raise exception 'admin: role is required' using errcode = '22023';
  end if;

  select u.id, u.email into v_user, v_email from auth.users u
  where lower(u.email) = lower(btrim(p_email)) and u.email_confirmed_at is not null;
  if v_user is null then
    raise exception 'admin: no account with that email' using errcode = 'P0002';
  end if;

  select a.role into v_previous from public.admin_users a where a.user_id = v_user for update;
  insert into public.admin_users (user_id, role, created_by)
  values (v_user, p_role, auth.uid())
  on conflict (user_id) do update set role = excluded.role;
  if v_previous = 'owner' and p_role <> 'owner' then
    perform private.admin_keep_an_owner();
  end if;

  perform private.admin_audit('set_admin', v_user,
    jsonb_build_object('email', v_email, 'role', p_role, 'previous_role', v_previous));
  return v_user;
end;
$$;

create or replace function public.admin_remove_admin(p_user_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_role public.admin_role;
begin
  perform private.admin_require('owner');
  perform private.admin_require_fresh();
  delete from public.admin_users a where a.user_id = p_user_id returning a.role into v_role;
  if v_role is null then
    raise exception 'admin: not an admin' using errcode = 'P0002';
  end if;
  if v_role = 'owner' then
    perform private.admin_keep_an_owner();
  end if;
  perform private.admin_audit('remove_admin', p_user_id, jsonb_build_object('role', v_role));
end;
$$;
