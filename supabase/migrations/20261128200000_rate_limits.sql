-- Abuse limits (security review 28 Nov 2026, findings M1 and L8).
--
-- M1: a coach could send unlimited invite emails (50 per call, any number of calls, the same address every 2 minutes).
--     Now send-invite takes a quota before every email: at most 200 invite emails per workspace per day (the CSV
--     upload's limit, so a full CSV import still works) and at most 3 per address per workspace per day.
-- L8: messages, community posts, comments and reports had no frequency limit (each one can become a push or an in-app
--     notification). Now each signed-in user gets a per-minute and a per-day allowance per kind.
--
-- One small counter table holds both. A counter is a (key, window) row: the window is a fixed bucket (one UTC minute
-- or one UTC day), so a limit resets at the start of the next bucket. Keys never hold an email address: the invite
-- key uses the SHA-256 of the address.
--
-- Over the limit raises SQLSTATE PT429: PostgREST turns a PTxyz code into HTTP status xyz, so callers get a real
-- 429 (error code 'PT429'). The message is a stable keyword the apps can match:
--   invite_limit_workspace / invite_limit_address  (only send-invite sees these; it turns them into a row message)
--   rate_limited                                   (messages, posts, comments, reports: "slow down, try in a minute")

create schema if not exists private;

create table private.rate_counters (
  key text not null check (char_length(key) <= 200),
  window_start timestamptz not null,
  hits integer not null check (hits >= 0),
  primary key (key, window_start)
);
create index rate_counters_window_idx on private.rate_counters (window_start);
-- Only definer functions below touch it.
revoke all on private.rate_counters from public, anon, authenticated, service_role;

-- Adds one hit to p_key's current window when that stays within p_limit. True when taken, false when the window is
-- already full (nothing changes then). Callers raise, so a refused action rolls back every counter it already took.
create function private.rate_take(p_key text, p_window interval, p_limit integer) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_secs double precision := extract(epoch from p_window);
  v_start timestamptz := to_timestamp(floor(extract(epoch from now()) / v_secs) * v_secs);
begin
  if p_limit < 1 then
    return false;
  end if;
  insert into private.rate_counters as c (key, window_start, hits)
  values (p_key, v_start, 1)
  on conflict (key, window_start) do update set hits = c.hits + 1
    where c.hits < p_limit;
  if not found then
    return false;
  end if;
  -- Housekeeping: this key's old windows, and now and then everyone's.
  delete from private.rate_counters c where c.key = p_key and c.window_start < now() - interval '2 days';
  if random() < 0.01 then
    delete from private.rate_counters c where c.window_start < now() - interval '2 days';
  end if;
  return true;
end;
$$;
revoke execute on function private.rate_take(text, interval, integer) from public, anon, authenticated, service_role;

-- Takes back one hit from p_key's current window (never below 0): for an action that was counted but did not happen.
-- True when there was a hit to take back.
create function private.rate_give_back(p_key text, p_window interval) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_secs double precision := extract(epoch from p_window);
begin
  update private.rate_counters c set hits = c.hits - 1
  where c.key = p_key and c.hits > 0
    and c.window_start = to_timestamp(floor(extract(epoch from now()) / v_secs) * v_secs);
  return found;
end;
$$;
revoke execute on function private.rate_give_back(text, interval) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- M1: invite quota (send-invite calls this, as the service role, right before it writes the invite and emails it)
-- ---------------------------------------------------------------------------------------------------------------

create function private.invite_address_key(p_workspace_id uuid, p_email text) returns text
language sql immutable set search_path = '' as $$
  select 'invite_addr:' || p_workspace_id::text || ':'
    || encode(pg_catalog.sha256(convert_to(lower(btrim(p_email)), 'UTF8')), 'hex');
$$;
revoke execute on function private.invite_address_key(uuid, text) from public, anon, authenticated, service_role;

create function public.take_invite_quota(p_workspace_id uuid, p_email text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_workspace_id is null or btrim(coalesce(p_email, '')) = '' then
    raise exception 'workspace and email are required' using errcode = '22023';
  end if;
  if not private.rate_take(private.invite_address_key(p_workspace_id, p_email), interval '1 day', 3) then
    raise exception 'invite_limit_address' using errcode = 'PT429',
      detail = 'At most 3 invite emails per address per day.';
  end if;
  -- If this one is refused, the exception also undoes the address hit just taken.
  if not private.rate_take('invite_ws:' || p_workspace_id::text, interval '1 day', 200) then
    raise exception 'invite_limit_workspace' using errcode = 'PT429',
      detail = 'At most 200 invite emails per workspace per day.';
  end if;
end;
$$;
revoke execute on function public.take_invite_quota(uuid, text) from public, anon, authenticated;
grant execute on function public.take_invite_quota(uuid, text) to service_role;

-- send-invite calls this when a counted email did not go out after all (Resend failed, or a concurrent request had
-- already sent a fresh link), so failures don't use up the day's quota.
create function public.give_back_invite_quota(p_workspace_id uuid, p_email text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_workspace_id is null or btrim(coalesce(p_email, '')) = '' then
    raise exception 'workspace and email are required' using errcode = '22023';
  end if;
  -- Only an email that was counted today gives its workspace hit back.
  if private.rate_give_back(private.invite_address_key(p_workspace_id, p_email), interval '1 day') then
    perform private.rate_give_back('invite_ws:' || p_workspace_id::text, interval '1 day');
  end if;
end;
$$;
revoke execute on function public.give_back_invite_quota(uuid, text) from public, anon, authenticated;
grant execute on function public.give_back_invite_quota(uuid, text) to service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- L8: per-user limits on messages, community posts, comments and reports
-- ---------------------------------------------------------------------------------------------------------------

-- BEFORE INSERT trigger. Arguments: kind, per-minute limit, per-day limit. Counts the signed-in caller (auth.uid());
-- inserts with no signed-in user (the service role, cron jobs) are not limited.
create function private.rate_limit_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_kind text := tg_argv[0];
begin
  if v_uid is null then
    return new;
  end if;
  if not private.rate_take(v_kind || ':' || v_uid::text, interval '1 minute', tg_argv[1]::integer)
    or not private.rate_take(v_kind || ':' || v_uid::text, interval '1 day', tg_argv[2]::integer) then
    raise exception 'rate_limited' using errcode = 'PT429',
      detail = format('Too many %s right now. Try again in a minute.', replace(v_kind, '_', ' ')),
      hint = 'Wait a minute and try again.';
  end if;
  return new;
end;
$$;
revoke execute on function private.rate_limit_insert() from public, anon, authenticated, service_role;

-- Generous for people, tight for scripts. Triggers fire in name order, so the tables' own before-insert checks
-- (messages_before_insert, community_comments_before_insert) refuse a stranger first; a refused insert rolls its
-- hit back anyway.
create trigger rate_limit_messages before insert on public.messages
  for each row execute function private.rate_limit_insert('messages', '30', '1000');
create trigger rate_limit_community_posts before insert on public.community_posts
  for each row execute function private.rate_limit_insert('community_posts', '10', '100');
create trigger rate_limit_community_comments before insert on public.community_comments
  for each row execute function private.rate_limit_insert('community_comments', '30', '500');
create trigger rate_limit_community_reports before insert on public.community_reports
  for each row execute function private.rate_limit_insert('community_reports', '10', '50');
