-- Coach billing, step 4, part 3: send-invite reserves seats through reserve_invite_seat (spec 6, 17; must-do 2, 10, 12).
-- Same function as 20261130000300, plus a compare-and-swap so send-invite keeps its sent_at guard: with p_cas, the
-- invite is written only if it is as the caller last read it (p_expect_sent_at = its sent_at, or null = there was
-- none); otherwise nothing is written and null is returned. Without p_cas it behaves exactly as before.
-- The expiry is capped at the database's now() + 14 days (client_invites_expiry_window), so a caller whose clock runs a
-- little ahead of the database's (send-invite computes it) never trips the check.
-- Still inactive while app_config.billing_enforced = false: seats are then never refused.

drop function public.reserve_invite_seat(uuid, text, text, timestamptz, text, text, uuid);

create function public.reserve_invite_seat(
  p_ws uuid, p_email text, p_token_hash text, p_expires_at timestamptz,
  p_first_name text default null, p_last_name text default null, p_created_by uuid default null,
  p_cas boolean default false, p_expect_sent_at timestamptz default null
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

  -- Lock order (same as accept_invite_for / claim_invites): invite row first, then the workspace lock, taken before
  -- any open/expired decision so that seat counting and refreshing for one workspace are serialised.
  -- LIMIT 1 FOR UPDATE can return no row if the invite it waited on was accepted meanwhile; the re-check below covers it.
  select * into v_inv from public.client_invites i
  where i.workspace_id = p_ws and i.email = v_email and i.accepted_at is null
  order by i.created_at, i.id
  limit 1
  for update;

  perform pg_advisory_xact_lock(hashtextextended('billing_ws:' || p_ws::text, 0));

  if v_inv.id is null then
    -- Still needed: a concurrent call may have inserted this invite (and committed) between the read above and the
    -- lock, or the row we waited on was accepted. Never wait for a row lock while holding the workspace lock (that
    -- would invert the order and could deadlock with invite acceptance): take it without waiting, or ask for a retry.
    begin
      select * into v_inv from public.client_invites i
      where i.workspace_id = p_ws and i.email = v_email and i.accepted_at is null
      order by i.created_at, i.id
      limit 1
      for update nowait;
    exception when lock_not_available then
      raise exception 'invite is being changed, try again' using errcode = '40001';
    end;
  end if;

  -- Compare-and-swap (send-invite's double-click / retry guard, must-do 2): the caller read the invite (or that there
  -- was none) and only writes if nothing changed since. Null = another send won (its link is the good one), or the
  -- invite was accepted meanwhile (resending must never open a new invite for someone who just joined).
  if p_cas and (
       (p_expect_sent_at is null and v_inv.id is not null)
       or (p_expect_sent_at is not null and (v_inv.id is null or v_inv.sent_at is distinct from p_expect_sent_at))) then
    return null;
  end if;

  -- Re-activating an expired invite or inserting a new one takes a seat; refreshing an open one does not.
  if (v_inv.id is null or v_inv.expires_at <= now()) and private.billing_enforced() then
    v_limit := private.client_limit(p_ws);
    if v_limit is not null and private.seats_in_use(p_ws) + 1 > v_limit then
      raise exception 'client_limit' using errcode = 'PT429',
        detail = format('This workspace can have at most %s active clients and open invites.', v_limit);
    end if;
  end if;

  if v_inv.id is not null then
    update public.client_invites i
    set token_hash = p_token_hash, sent_at = now(), expires_at = least(p_expires_at, now() + interval '14 days'),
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
  values (p_ws, v_email, coalesce(p_first_name, ''), coalesce(p_last_name, ''), p_token_hash, now(),
          least(p_expires_at, now() + interval '14 days'), v_created_by)
  returning id into v_id;
  return v_id;
end;
$$;

revoke execute on function public.reserve_invite_seat(uuid, text, text, timestamptz, text, text, uuid, boolean, timestamptz)
  from public, anon, authenticated;
grant execute on function public.reserve_invite_seat(uuid, text, text, timestamptz, text, text, uuid, boolean, timestamptz)
  to service_role;
