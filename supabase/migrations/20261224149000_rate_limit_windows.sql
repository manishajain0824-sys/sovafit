-- Rate limits: two windows of different length no longer share one counter.
--
-- A counter was found by (key, window_start). Windows start at fixed UTC times, so at 00:00-00:01 UTC a user's
-- per-minute and per-day windows start at the same moment and were ONE row: each message, post, comment, report and
-- broadcast counted twice and was refused at half the per-minute limit. An hour and a day window on one key would clash
-- for the whole first hour. Now the window's length is part of the key. The limits themselves do not change.
--
-- Counters already running keep their count. Their length is worked out from their start: midnight UTC is a day window,
-- another full hour is an hour window, anything else is a minute window. A minute window that started on the hour is
-- labelled as an hour (or, at midnight, stays inside the day's count, as today); it can only lose the rest of its own minute.
--
-- Everything that writes or reads the table is replaced here: rate_take, rate_take_n, rate_give_back, rate_room. The
-- quotas for invites, site forms, sign-up, food search, body scans and broadcasts all go through these four.
-- Private table and functions only: no policy, grant or app-facing function changes. Any deploy order works.

set local lock_timeout = '5s';

alter table private.rate_counters add column window_secs integer check (window_secs > 0);
update private.rate_counters set window_secs = case
  when mod(extract(epoch from window_start), 86400) = 0 then 86400
  when mod(extract(epoch from window_start), 3600) = 0 then 3600
  else 60 end;
alter table private.rate_counters alter column window_secs set not null;
alter table private.rate_counters drop constraint rate_counters_pkey;
alter table private.rate_counters add constraint rate_counters_pkey primary key (key, window_secs, window_start);

create or replace function private.rate_take(p_key text, p_window interval, p_limit integer) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_secs double precision := extract(epoch from p_window);
  v_start timestamptz := to_timestamp(floor(extract(epoch from now()) / v_secs) * v_secs);
begin
  if p_limit < 1 then
    return false;
  end if;
  insert into private.rate_counters as c (key, window_secs, window_start, hits)
  values (p_key, v_secs, v_start, 1)
  on conflict (key, window_secs, window_start) do update set hits = c.hits + 1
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

create or replace function private.rate_take_n(p_key text, p_window interval, p_limit integer, p_n integer) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_secs double precision := extract(epoch from p_window);
  v_start timestamptz := to_timestamp(floor(extract(epoch from now()) / v_secs) * v_secs);
begin
  if p_n < 1 then
    return true;
  end if;
  if p_n > p_limit then
    return false;
  end if;
  insert into private.rate_counters as c (key, window_secs, window_start, hits)
  values (p_key, v_secs, v_start, p_n)
  on conflict (key, window_secs, window_start) do update set hits = c.hits + p_n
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
  where c.key = p_key and c.window_secs = v_secs and c.hits > 0
    and c.window_start = to_timestamp(floor(extract(epoch from now()) / v_secs) * v_secs);
  return found;
end;
$$;

create or replace function private.rate_room(p_key text, p_window interval, p_limit integer) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select c.hits < p_limit from private.rate_counters c
                   where c.key = p_key
                     and c.window_secs = extract(epoch from p_window)
                     and c.window_start = to_timestamp(floor(extract(epoch from now()) / extract(epoch from p_window))
                                                       * extract(epoch from p_window))), p_limit > 0);
$$;
