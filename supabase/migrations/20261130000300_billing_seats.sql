-- Coach billing, step 1, part 3: client limits, seats and race-free invite reservation (spec 6, 8.1).
-- Inactive while app_config.billing_enforced = false: reserve_invite_seat then never refuses, and nothing calls it
-- yet (send-invite switches to it in Step 4).
--
-- A seat is a client member who is not paused, or an open invite (not accepted, not expired). Over the limit raises
-- SQLSTATE PT429 with message 'client_limit' (same style as take_invite_quota, 20261128200000_rate_limits.sql).

create schema if not exists private;

-- Is billing enforced? (The single app_config row; off when missing.)
create function private.billing_enforced() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select c.billing_enforced from public.app_config c limit 1), false);
$$;

-- How many seats a workspace may use; null = unlimited.
--   comped -> unlimited; client_limit_override when set; trialing -> 15 (until trial_ends_at, when set);
--   active / past_due / cancelled before current_period_end -> the tier's client_limit; anything else -> 5.
create function private.client_limit(p_ws uuid) returns integer
language plpgsql stable security definer set search_path = '' as $$
declare
  b public.workspace_billing%rowtype;
  v_limit integer;
begin
  select * into b from public.workspace_billing wb where wb.workspace_id = p_ws;
  if not found then
    return 5;
  end if;
  if b.status = 'comped' then
    return null;
  end if;
  if b.client_limit_override is not null then
    return b.client_limit_override;
  end if;
  if b.status = 'trialing' then
    return case when b.trial_ends_at is null or b.trial_ends_at > now() then 15 else 5 end;
  end if;
  if b.status in ('active', 'past_due')
     or (b.status = 'cancelled' and b.current_period_end is not null and b.current_period_end > now()) then
    select t.client_limit into v_limit
    from public.billing_tiers t
    where t.code = b.tier_code and t.market = b.market and t.price_book = b.price_book
    order by (t.interval is not distinct from b.interval) desc, t.interval nulls first
    limit 1;
    return coalesce(v_limit, 5);
  end if;
  return 5;
end;
$$;

-- Seats in use: unpaused client members plus open invites.
create function private.seats_in_use(p_ws uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select (
    (select count(*) from public.workspace_members m
     where m.workspace_id = p_ws and m.role = 'client'
       and not exists (select 1 from public.paused_clients p where p.workspace_id = m.workspace_id and p.user_id = m.user_id))
    +
    (select count(*) from public.client_invites i
     where i.workspace_id = p_ws and i.accepted_at is null and i.expires_at > now())
  )::integer;
$$;

create function private.is_paused(p_ws uuid, p_client uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.paused_clients p where p.workspace_id = p_ws and p.user_id = p_client);
$$;

-- Writes the invite for (workspace, email) and returns its id, taking a seat only when one is free.
--   open invite (unexpired)   -> new token, sent now; no new seat
--   expired, unaccepted invite -> re-activated with the new token; counts as a new seat
--   none                       -> inserted; counts as a new seat
-- Concurrent calls for one workspace are serialised by an advisory lock, so two calls can't both take the last seat.
-- Lock order, everywhere: invite row (FOR UPDATE) -> per-user lock -> workspace advisory lock. accept_invite_for /
-- claim_invites lock the invite row, then the user, then billing_rebalance takes the workspace lock; here the existing
-- invite row is locked before the workspace lock. The workspace lock is always taken last (no lock-order deadlock).
-- p_first_name / p_last_name / p_created_by are optional: names default to the stored ones (or ''), the sender to
-- the workspace owner.
create function public.reserve_invite_seat(
  p_ws uuid, p_email text, p_token_hash text, p_expires_at timestamptz,
  p_first_name text default null, p_last_name text default null, p_created_by uuid default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_inv public.client_invites%rowtype;
  v_limit integer;
  v_created_by uuid := p_created_by;
  v_id uuid;
begin
  if p_ws is null or v_email = '' or coalesce(p_token_hash, '') = '' or p_expires_at is null then
    raise exception 'workspace, email, token hash and expiry are required' using errcode = '22023';
  end if;

  -- Lock order (same as accept_invite_for / claim_invites): invite row first, the workspace lock last.
  select * into v_inv from public.client_invites i
  where i.workspace_id = p_ws and i.email = v_email and i.accepted_at is null
  order by i.created_at, i.id
  limit 1
  for update;

  if found and v_inv.expires_at > now() then
    -- An open invite already holds its seat: refreshing it changes no seat count, so no workspace lock is needed.
    update public.client_invites i
    set token_hash = p_token_hash, sent_at = now(), expires_at = p_expires_at,
        first_name = coalesce(p_first_name, i.first_name), last_name = coalesce(p_last_name, i.last_name)
    where i.id = v_inv.id;
    return v_inv.id;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('billing_ws:' || p_ws::text, 0));

  if v_inv.id is null then
    -- A concurrent call may have inserted this invite between the read above and the lock. Never wait for a row lock
    -- while holding the workspace lock (that would invert the order): take it without waiting, or ask for a retry.
    begin
      select * into v_inv from public.client_invites i
      where i.workspace_id = p_ws and i.email = v_email and i.accepted_at is null
      order by i.created_at, i.id
      limit 1
      for update nowait;
    exception when lock_not_available then
      raise exception 'invite is being changed, try again' using errcode = '40001';
    end;
    if found and v_inv.expires_at > now() then
      update public.client_invites i
      set token_hash = p_token_hash, sent_at = now(), expires_at = p_expires_at,
          first_name = coalesce(p_first_name, i.first_name), last_name = coalesce(p_last_name, i.last_name)
      where i.id = v_inv.id;
      return v_inv.id;
    end if;
  end if;

  if private.billing_enforced() then
    v_limit := private.client_limit(p_ws);
    if v_limit is not null and private.seats_in_use(p_ws) + 1 > v_limit then
      raise exception 'client_limit' using errcode = 'PT429',
        detail = format('This workspace can have at most %s active clients and open invites.', v_limit);
    end if;
  end if;

  if v_inv.id is not null then
    update public.client_invites i
    set token_hash = p_token_hash, sent_at = now(), expires_at = p_expires_at,
        first_name = coalesce(p_first_name, i.first_name), last_name = coalesce(p_last_name, i.last_name)
    where i.id = v_inv.id;
    return v_inv.id;
  end if;

  if v_created_by is null then
    select m.user_id into v_created_by from public.workspace_members m
    where m.workspace_id = p_ws and m.role = 'owner'
    order by m.created_at, m.user_id
    limit 1;
    if v_created_by is null then
      raise exception 'workspace has no owner to send the invite' using errcode = '22023';
    end if;
  end if;

  insert into public.client_invites (workspace_id, email, first_name, last_name, token_hash, sent_at, expires_at, created_by)
  values (p_ws, v_email, coalesce(p_first_name, ''), coalesce(p_last_name, ''), p_token_hash, now(), p_expires_at, v_created_by)
  returning id into v_id;
  return v_id;
end;
$$;

revoke execute on function private.billing_enforced(), private.client_limit(uuid), private.seats_in_use(uuid),
  private.is_paused(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.reserve_invite_seat(uuid, text, text, timestamptz, text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.reserve_invite_seat(uuid, text, text, timestamptz, text, text, uuid) to service_role;
