-- Coach billing, step 1, part 5: keep the active/paused split right as membership changes (spec 6).
-- Inactive while app_config.billing_enforced = false: nobody is paused or un-paused and choose_active_clients changes
-- nothing. Comped workspaces (client_limit null) never pause.
--
-- Pausing counts active (not paused) client members only: open invites are NOT counted, unlike seats_in_use(), so a
-- pending invite never pushes an existing client into a pause. Un-pausing uses seats_in_use() (active members plus open
-- invites): a seat an invite already holds (reserve_invite_seat) is not handed to a paused client.
--   - a client joining an over-limit workspace is paused (joining is never rejected);
--   - a client leaving frees a seat: paused clients are un-paused, most recent workout activity first
--     (max workout_logs.last_activity_at in the workspace), then the most recently joined, while seats are free;
--   - the coach may choose who stays active (choose_active_clients), once per 30 days; the first choice after the
--     workspace goes over the limit is free.
--   - over the limit with no choice made (a lower limit), the most recently active clients stay active: those with
--     no workout activity (or the oldest) are paused first, then the most recently joined.
-- Lock order, everywhere: invite row (FOR UPDATE) -> per-user lock -> workspace lock. accept_invite_for / claim_invites
-- lock the invite row, then the user, then billing_rebalance takes the workspace lock; reserve_invite_seat locks the
-- invite row before the workspace lock. The workspace advisory lock is always taken last, so seat counting and pausing
-- for one workspace are serialised without a lock-order deadlock.

create schema if not exists private;

-- Pauses active clients beyond the limit, least recently active first (no activity first, then the oldest
-- max(workout_logs.last_activity_at), then the most recently joined); when p_joined is null (a seat may have freed up, or the
-- limit changed), also un-pauses paused clients while seats are free (seats_in_use: active members + open invites). p_joined (the insert path) is the client who
-- just joined: they are paused first, so they never displace an existing active client, and nobody is un-paused.
create function private.billing_rebalance(p_ws uuid, p_joined uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_limit integer;
  v_active integer;
  v_free integer;
begin
  if not private.billing_enforced() then
    return;
  end if;
  -- Gone (e.g. members cascading from a workspace delete): nothing to keep in balance.
  if not exists (select 1 from public.workspaces w where w.id = p_ws) then
    return;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('billing_ws:' || p_ws::text, 0));

  v_limit := private.client_limit(p_ws);
  if v_limit is null then
    return;
  end if;

  select count(*)::integer into v_active
  from public.workspace_members m
  where m.workspace_id = p_ws and m.role = 'client'
    and not exists (select 1 from public.paused_clients p where p.workspace_id = m.workspace_id and p.user_id = m.user_id);

  if v_active > v_limit then
    insert into public.paused_clients (workspace_id, user_id)
    select m.workspace_id, m.user_id
    from public.workspace_members m
    where m.workspace_id = p_ws and m.role = 'client'
      and not exists (select 1 from public.paused_clients p where p.workspace_id = m.workspace_id and p.user_id = m.user_id)
    order by (m.user_id = p_joined) desc nulls last,
             (select max(l.last_activity_at) from public.workout_logs l
              where l.workspace_id = m.workspace_id and l.client_id = m.user_id) asc nulls first,
             m.created_at desc nulls last, m.user_id desc
    limit v_active - v_limit
    on conflict do nothing;
  elsif p_joined is null then
    v_free := greatest(0, v_limit - private.seats_in_use(p_ws));
    if v_free = 0 then
      return;
    end if;
    delete from public.paused_clients p
    using (
      select m.user_id
      from public.workspace_members m
      join public.paused_clients pc on pc.workspace_id = m.workspace_id and pc.user_id = m.user_id
      where m.workspace_id = p_ws and m.role = 'client'
      order by (select max(l.last_activity_at) from public.workout_logs l
                where l.workspace_id = m.workspace_id and l.client_id = m.user_id) desc nulls last,
               m.created_at desc nulls last, m.user_id
      limit v_free
    ) pick
    where p.workspace_id = p_ws and p.user_id = pick.user_id;
  end if;
end;
$$;

create function private.billing_member_joined() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.billing_rebalance(new.workspace_id, new.user_id);
  return null;
end;
$$;

-- A leaving client's own pause row goes with them (also while billing is off: it pauses nobody, and a stale row
-- would otherwise pause them on rejoining). Then the freed seat is handed out.
create function private.billing_member_left() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.paused_clients p where p.workspace_id = old.workspace_id and p.user_id = old.user_id;
  perform private.billing_rebalance(old.workspace_id);
  return null;
end;
$$;

create trigger workspace_members_billing_joined after insert on public.workspace_members
  for each row when (new.role = 'client') execute function private.billing_member_joined();
create trigger workspace_members_billing_left after delete on public.workspace_members
  for each row when (old.role = 'client') execute function private.billing_member_left();

-- The coach chooses which clients stay active: everyone listed is un-paused, every other client is paused.
--   - caller must coach the workspace (42501); every id must be a client of it (22023); at most the limit (PT429
--     client_limit);
--   - once per 30 days (PT429 active_choice_wait), except the first choice ever and the first after the workspace went
--     over again (a pause created after the last choice, e.g. a client joining over the limit or a lower limit);
--   - billing off or comped: validated, then nothing changes and nothing is recorded (so the free first choice is
--     still there when billing is switched on).
create function public.choose_active_clients(p_ws uuid, p_active uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_ids uuid[];
  v_limit integer;
  v_choice_at timestamptz;
begin
  if p_ws is null or not public.is_coach_of(p_ws) then
    raise exception 'not a coach of this workspace' using errcode = '42501';
  end if;
  if p_active is null then
    raise exception 'a list of client ids is required' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct x), '{}'::uuid[]) into v_ids from unnest(p_active) x where x is not null;

  -- Validate under the workspace lock, so membership can't change between the check and the pausing.
  perform pg_advisory_xact_lock(hashtextextended('billing_ws:' || p_ws::text, 0));

  if cardinality(v_ids) <> (select count(*) from public.workspace_members m
                            where m.workspace_id = p_ws and m.role = 'client' and m.user_id = any (v_ids)) then
    raise exception 'every id must be a client of this workspace' using errcode = '22023';
  end if;

  v_limit := private.client_limit(p_ws);
  if v_limit is not null and cardinality(v_ids) > v_limit then
    raise exception 'client_limit' using errcode = 'PT429',
      detail = format('This workspace can have at most %s active clients.', v_limit);
  end if;
  if not private.billing_enforced() or v_limit is null then
    return;
  end if;

  select b.active_choice_at into v_choice_at from public.workspace_billing b where b.workspace_id = p_ws for update;
  if not found then
    raise exception 'workspace has no billing row' using errcode = 'P0002';
  end if;
  if v_choice_at is not null and now() - v_choice_at < interval '30 days'
     and not exists (select 1 from public.paused_clients p where p.workspace_id = p_ws and p.paused_at > v_choice_at) then
    raise exception 'active_choice_wait' using errcode = 'PT429',
      detail = format('The active clients can be changed again after %s.', v_choice_at + interval '30 days');
  end if;

  update public.workspace_billing b set active_choice_at = now(), updated_at = now() where b.workspace_id = p_ws;

  delete from public.paused_clients p where p.workspace_id = p_ws and p.user_id = any (v_ids);
  insert into public.paused_clients (workspace_id, user_id)
  select m.workspace_id, m.user_id from public.workspace_members m
  where m.workspace_id = p_ws and m.role = 'client' and m.user_id <> all (v_ids)
  on conflict do nothing;
end;
$$;

revoke execute on function private.billing_rebalance(uuid, uuid), private.billing_member_joined(),
  private.billing_member_left() from public, anon, authenticated, service_role;
revoke execute on function public.choose_active_clients(uuid, uuid[]) from public, anon;
grant execute on function public.choose_active_clients(uuid, uuid[]) to authenticated;
