-- Security review 28 Nov 2026, findings L1 and L3.
--
-- L1: a push token with no device secret (rows written by builds before 20261114000100) could be moved to any
--     signed-in user who knew the token. Now moving a token to another user always needs the install's secret.
--     A row with no secret stays with its owner: the owner's phone keeps refreshing it (old build) or records its
--     secret on the next register (new build). Nothing is backfilled or deleted: the one such row on production
--     (an old test build) keeps working for its owner and simply can no longer be claimed by anyone else.
--     Trade-off: another person signing in on that same phone while it still runs the old build gets no pushes there
--     until the owner signs out (sign-out unregisters the token) or the phone updates. Accepted.
--
-- L3: tables that migrations create in public (owner postgres) got TRUNCATE, REFERENCES, TRIGGER and MAINTAIN for
--     anon and authenticated by default. None of today's tables uses them (each migration grants what it needs), but a
--     future table whose migration forgot its revokes would leave TRUNCATE, which ignores RLS. Remove those four from
--     the defaults and from every existing public table. SELECT/INSERT/UPDATE/DELETE grants are not touched.
--
-- L2 (pg_net's net.http_* executable by anon/authenticated) cannot be fixed here: the net schema and its functions
-- belong to supabase_admin, and the migration role (postgres) holds no grant option on them, so a REVOKE would be a
-- silent no-op. The net schema is not exposed through the API. See the PR for the follow-up.

-- ---------------------------------------------------------------------------------------------------------------
-- L1: register_push_device (as in 20261120000200_admin_owner_overview.sql, with the claim rule tightened)
-- ---------------------------------------------------------------------------------------------------------------

create or replace function public.register_push_device(p_token text, p_app_version text, p_secret text default null,
  p_app_build integer default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_hash text;
  v_row public.push_devices%rowtype;
  v_build integer := case when p_app_build > 0 then p_app_build end;
begin
  if v_uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_secret is not null then
    if p_secret !~ '^[A-Za-z0-9_-]{32,128}$' then
      raise exception 'bad device secret' using errcode = '22023';
    end if;
    v_hash := encode(pg_catalog.sha256(convert_to(p_secret, 'UTF8')), 'hex');
  end if;

  for v_try in 1..2 loop
    select * into v_row from public.push_devices d where d.token = p_token for update;
    exit when found;
    insert into public.push_devices (token, user_id, app_version, secret_hash, app_build)
    values (p_token, v_uid, p_app_version, v_hash, v_build)
    on conflict (token) do nothing;
    if found then
      return;
    end if;
  end loop;
  if v_row.token is null then
    raise exception 'could not register the push token, try again' using errcode = '40001';
  end if;

  if v_row.user_id = v_uid then
    -- Already the caller's: refresh it, and record (or renew) the secret when one is sent.
    update public.push_devices
    set app_version = p_app_version, app_build = v_build, secret_hash = coalesce(v_hash, secret_hash), updated_at = now()
    where token = p_token;
  elsif v_hash is not null and v_row.secret_hash = v_hash then
    -- The same install proving itself: the phone changed hands.
    update public.push_devices
    set user_id = v_uid, app_version = p_app_version, app_build = v_build, updated_at = now()
    where token = p_token;
  else
    -- Someone else's token: wrong secret, no secret, or a row that has none yet.
    raise exception 'this push token belongs to another device' using errcode = '42501';
  end if;
end;
$$;
revoke execute on function public.register_push_device(text, text, text, integer) from public, anon, authenticated;
grant execute on function public.register_push_device(text, text, text, integer) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- L3: default privileges and existing tables
-- ---------------------------------------------------------------------------------------------------------------

alter default privileges for role postgres in schema public
  revoke truncate, references, trigger, maintain on tables from anon, authenticated;

revoke truncate, references, trigger, maintain on all tables in schema public from anon, authenticated;
