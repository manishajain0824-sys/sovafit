-- Rate limits: two windows of different length no longer share one counter.
--
-- A counter was found by (key, window_start). Windows start at fixed UTC times, so at 00:00-00:01 UTC a user's
-- per-minute and per-day windows start at the same moment and were ONE row: each message, post, comment, report and
-- broadcast counted twice and was refused at half the per-minute limit. An hour and a day window on one key would clash
-- for the whole first hour. Now the stored key ends with the window's length in seconds. The limits do not change.
--
-- Only functions change here: no table, row, policy or grant. Everything that writes or reads the counters is replaced:
-- rate_take, rate_take_n, rate_give_back, rate_room. The quotas for invites, site forms, sign-up, food search, body
-- scans and broadcasts all go through these four.
--
-- At deploy every counter starts over once, because rows saved before have no length in their key. Those rows are never
-- read again; the same 2-day clean-up removes them.

set local lock_timeout = '5s';

-- The stored key: '<key>#<seconds>'. The seconds are digits only, so the last '#' always marks where the key ends and
-- two different (key, length) pairs can never give the same text, even when a key itself contains '#'.
create function private.rate_counter_key(p_key text, p_window interval) returns text
language sql immutable set search_path = '' as $$
  select p_key || '#' || extract(epoch from p_window)::bigint::text;
$$;
revoke execute on function private.rate_counter_key(text, interval) from public, anon, authenticated, service_role;

create or replace function private.rate_take(p_key text, p_window interval, p_limit integer) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_key text := private.rate_counter_key(p_key, p_window);
  v_secs double precision := extract(epoch from p_window);
  v_start timestamptz := to_timestamp(floor(extract(epoch from now()) / v_secs) * v_secs);
begin
  if p_limit < 1 then
    return false;
  end if;
  insert into private.rate_counters as c (key, window_start, hits)
  values (v_key, v_start, 1)
  on conflict (key, window_start) do update set hits = c.hits + 1
    where c.hits < p_limit;
  if not found then
    return false;
  end if;
  -- Housekeeping: this key's old windows (p_key: rows saved before keys had a length), and now and then everyone's.
  delete from private.rate_counters c where c.key in (v_key, p_key) and c.window_start < now() - interval '2 days';
  if random() < 0.01 then
    delete from private.rate_counters c where c.window_start < now() - interval '2 days';
  end if;
  return true;
end;
$$;

create or replace function private.rate_take_n(p_key text, p_window interval, p_limit integer, p_n integer) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_key text := private.rate_counter_key(p_key, p_window);
  v_secs double precision := extract(epoch from p_window);
  v_start timestamptz := to_timestamp(floor(extract(epoch from now()) / v_secs) * v_secs);
begin
  if p_n < 1 then
    return true;
  end if;
  if p_n > p_limit then
    return false;
  end if;
  insert into private.rate_counters as c (key, window_start, hits)
  values (v_key, v_start, p_n)
  on conflict (key, window_start) do update set hits = c.hits + p_n
    where c.hits + p_n <= p_limit;
  return found;
end;
$$;

create or replace function private.rate_give_back(p_key text, p_window interval) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_secs double precision := extract(epoch from p_window);
begin
  update private.rate_counters c set hits = c.hits - 1
  where c.key = private.rate_counter_key(p_key, p_window) and c.hits > 0
    and c.window_start = to_timestamp(floor(extract(epoch from now()) / v_secs) * v_secs);
  return found;
end;
$$;

create or replace function private.rate_room(p_key text, p_window interval, p_limit integer) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select c.hits < p_limit from private.rate_counters c
                   where c.key = private.rate_counter_key(p_key, p_window)
                     and c.window_start = to_timestamp(floor(extract(epoch from now()) / extract(epoch from p_window))
                                                       * extract(epoch from p_window))), p_limit > 0);
$$;
