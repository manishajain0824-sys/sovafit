-- Coach assistant (Sova): how many uses are left, which limit was hit, giving a failed call back, and a monthly money
-- stop.
--
-- The daily limits and their numbers do not change (20261231220000_assistant_limits.sql): 20 a minute and 120 a day per
-- coach, 200 a day per workspace, 250 a day for everyone, UTC days. They now live in one place, private.assistant_cap().
--
-- New: all coaches together never spend more than $100 in a UTC month. Money is whole micro-dollars ($1 = 1,000,000).
-- assistant_spend holds one total per month: what calls really cost, plus the worst case of every call whose cost is
-- not known. The worst case is added before the call, in the same statement that checks the cap, so calls running at
-- the same time cannot pass it together. The proxy works out both amounts (packages/shared/src/assistant/request.ts).
--
--   assistant_start_call(workspace, coach, worst case): counts a call and reserves its worst case, all or nothing.
--     Returns the result by name, a call id, and the coach's count ({limit, left, reached, resets_at}).
--   Then at most one of these, once; each deletes the call's row, so the other, or a second one, finds nothing:
--   assistant_settle_call(call, cost): the provider answered and said what it used: its real cost replaces the worst
--     case. The call stays counted, also when the answer was unusable.
--   assistant_refund_call(call): the provider refused with an error status, so it charged nothing: the day counts and
--     the reserved money go back. Never below zero. Only within an hour. The minute counter is not given back: it stops
--     a coach hammering a provider that is down.
--   Neither: a timeout or a dropped connection. The provider may have charged, so the count and the worst case stay.
--   assistant_quota(workspace, coach): the coach's count, without counting anything.
--
-- All of them are for the assistant-proxy only (service role). A website user who could refund could ask without limit.
-- assistant_take_call keeps its name for the proxy already deployed, which cannot report a cost: each of its calls is
-- held at the most one call may cost.

create function private.assistant_cap(p_scope text) returns bigint
language sql immutable set search_path = '' as $$
  select case p_scope
    when 'coach_minute' then 20 when 'coach_day' then 120 when 'workspace_day' then 200 when 'global_day' then 250
    -- Micro-dollars: $100 a month for everyone, $0.02 for one call (ASSISTANT_LIMITS.maxCostPerCallUsd).
    when 'global_month_micro_usd' then 100000000 when 'call_micro_usd' then 20000
  end;
$$;

-- One total per UTC month. No link to a coach or a workspace: deleting one must not give its money back.
create table public.assistant_spend (
  month date primary key,
  micro_usd bigint not null check (micro_usd >= 0)
);
alter table public.assistant_spend enable row level security;
revoke all on table public.assistant_spend from public, anon, authenticated, service_role;
comment on table public.assistant_spend is
  'Coach assistant spend per UTC month in micro-dollars, all coaches, unknown costs at their worst case. No direct access.';

-- One row per counted call whose cost is not known yet, for a day: what a settle or a refund has to change.
create table public.assistant_calls (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces on delete cascade,
  coach_id uuid not null references auth.users on delete cascade,
  reserved_micro_usd bigint not null check (reserved_micro_usd > 0),
  started_at timestamptz not null default now()
);
create index assistant_calls_started_idx on public.assistant_calls (started_at);
create index assistant_calls_workspace_idx on public.assistant_calls (workspace_id);
create index assistant_calls_coach_idx on public.assistant_calls (coach_id);
alter table public.assistant_calls enable row level security;
revoke all on table public.assistant_calls from public, anon, authenticated, service_role;
comment on table public.assistant_calls is
  'Coach assistant calls of the last day without a known cost (assistant_start_call), so each is settled or given back once. No direct access.';

-- Body as in 20261231240000_assistant_access.sql, with the numbers from private.assistant_cap(). No money here.
create function private.assistant_count_call(p_workspace uuid, p_coach uuid) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  everyone constant uuid := '00000000-0000-0000-0000-000000000000';
  minute_at timestamptz := date_trunc('minute', now());
  day_at timestamptz := date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
  counted integer;
begin
  if not exists (
    select 1 from public.workspace_members m
    where m.workspace_id = p_workspace and m.user_id = p_coach and m.role in ('owner', 'staff')
  ) then
    raise exception 'not_coach' using errcode = '42501';
  end if;
  if not private.assistant_has_access(p_workspace, p_coach) then
    return 'no_access';
  end if;

  -- Any refusal below undoes this block's increments (the exception handler rolls back to its start).
  begin
    insert into public.assistant_usage as u (scope, subject, bucket, calls) values ('coach_minute', p_coach, minute_at, 1)
      on conflict (scope, subject, bucket) do update set calls = u.calls + 1 where u.calls < private.assistant_cap('coach_minute');
    get diagnostics counted = row_count;
    if counted = 0 then raise exception 'rate_limited' using errcode = 'SV429'; end if;

    insert into public.assistant_usage as u (scope, subject, bucket, calls) values ('coach_day', p_coach, day_at, 1)
      on conflict (scope, subject, bucket) do update set calls = u.calls + 1 where u.calls < private.assistant_cap('coach_day');
    get diagnostics counted = row_count;
    if counted = 0 then raise exception 'coach_daily_limit' using errcode = 'SV429'; end if;

    insert into public.assistant_usage as u (scope, subject, bucket, calls) values ('workspace_day', p_workspace, day_at, 1)
      on conflict (scope, subject, bucket) do update set calls = u.calls + 1 where u.calls < private.assistant_cap('workspace_day');
    get diagnostics counted = row_count;
    if counted = 0 then raise exception 'workspace_daily_limit' using errcode = 'SV429'; end if;

    insert into public.assistant_usage as u (scope, subject, bucket, calls) values ('global_day', everyone, day_at, 1)
      on conflict (scope, subject, bucket) do update set calls = u.calls + 1 where u.calls < private.assistant_cap('global_day');
    get diagnostics counted = row_count;
    if counted = 0 then raise exception 'global_daily_limit' using errcode = 'SV429'; end if;
  exception when sqlstate 'SV429' then
    return sqlerrm;
  end;

  -- Keep a week of counters; older ones are never read again.
  delete from public.assistant_usage where bucket < day_at - interval '7 days';
  return 'ok';
end;
$$;

-- reached names the limit that stops the next call, the month first because it lasts longest, then in the order
-- assistant_count_call checks them. The month counts as reached when a full-size call no longer fits. resets_at is when
-- that limit ends, or the end of the day when none is reached. Null for a coach without Sova in that workspace.
create function public.assistant_quota(p_workspace uuid, p_coach uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  day_at timestamptz := date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
  month_at timestamp := date_trunc('month', now() at time zone 'UTC');
  v_coach integer;
  v_workspace integer;
  v_global integer;
  v_month boolean;
begin
  if not private.assistant_has_access(p_workspace, p_coach) then
    return null;
  end if;
  select coalesce(max(u.calls) filter (where u.scope = 'coach_day' and u.subject = p_coach), 0),
    coalesce(max(u.calls) filter (where u.scope = 'workspace_day' and u.subject = p_workspace), 0),
    coalesce(max(u.calls) filter (where u.scope = 'global_day'), 0)
  into v_coach, v_workspace, v_global
  from public.assistant_usage u where u.bucket = day_at;
  v_month := exists (
    select 1 from public.assistant_spend s
    where s.month = month_at::date
      and s.micro_usd + private.assistant_cap('call_micro_usd') > private.assistant_cap('global_month_micro_usd')
  );
  return jsonb_build_object(
    'limit', private.assistant_cap('coach_day'),
    'left', greatest(private.assistant_cap('coach_day') - v_coach, 0),
    'reached', case
      when v_month then 'global_month'
      when v_coach >= private.assistant_cap('coach_day') then 'coach_day'
      when v_workspace >= private.assistant_cap('workspace_day') then 'workspace_day'
      when v_global >= private.assistant_cap('global_day') then 'global_day'
    end,
    'resets_at', case when v_month then (month_at + interval '1 month') at time zone 'UTC' else day_at + interval '24 hours' end
  );
end;
$$;

create function public.assistant_start_call(p_workspace uuid, p_coach uuid, p_reserve_micro_usd bigint) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_result text;
  v_call uuid;
  counted integer;
begin
  if p_reserve_micro_usd is null or p_reserve_micro_usd < 1 or p_reserve_micro_usd > private.assistant_cap('call_micro_usd') then
    raise exception 'bad_reserve' using errcode = '22023';
  end if;
  -- No room left this month undoes the counts too (the exception handler rolls back to the start of this block).
  begin
    v_result := private.assistant_count_call(p_workspace, p_coach);
    if v_result = 'ok' then
      insert into public.assistant_spend as s (month, micro_usd)
        values (date_trunc('month', now() at time zone 'UTC')::date, p_reserve_micro_usd)
        on conflict (month) do update set micro_usd = s.micro_usd + excluded.micro_usd
          where s.micro_usd + excluded.micro_usd <= private.assistant_cap('global_month_micro_usd');
      get diagnostics counted = row_count;
      if counted = 0 then raise exception 'monthly_limit' using errcode = 'SV429'; end if;
      insert into public.assistant_calls (workspace_id, coach_id, reserved_micro_usd)
        values (p_workspace, p_coach, p_reserve_micro_usd) returning id into v_call;
      -- Older calls never got an answer: their worst case stays in the month's total.
      delete from public.assistant_calls c where c.started_at < now() - interval '1 day';
    end if;
  exception when sqlstate 'SV429' then
    v_result := sqlerrm;
  end;
  return jsonb_build_object('result', v_result, 'call_id', v_call, 'quota', public.assistant_quota(p_workspace, p_coach));
end;
$$;

-- The proxy deployed before 20261231260000 calls this and never reports a cost.
create or replace function public.assistant_take_call(p_workspace uuid, p_coach uuid) returns text
language sql volatile security definer set search_path = '' as $$
  select public.assistant_start_call(p_workspace, p_coach, private.assistant_cap('call_micro_usd')) ->> 'result';
$$;

create function public.assistant_settle_call(p_call uuid, p_micro_usd bigint) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_call public.assistant_calls;
begin
  if p_micro_usd is null or p_micro_usd < 0 then
    raise exception 'bad_cost' using errcode = '22023';
  end if;
  delete from public.assistant_calls c where c.id = p_call returning * into v_call;
  if v_call.id is null then
    return false;
  end if;
  -- The month it was reserved in, also when a new month has started since. A cost above the worst case counts in full.
  update public.assistant_spend s set micro_usd = greatest(s.micro_usd - v_call.reserved_micro_usd + p_micro_usd, 0)
    where s.month = date_trunc('month', v_call.started_at at time zone 'UTC')::date;
  return true;
end;
$$;

create function public.assistant_refund_call(p_call uuid) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_call public.assistant_calls;
  day_at timestamptz;
begin
  -- Two refunds of one call at once: the second waits for the first, then finds no row.
  delete from public.assistant_calls c
    where c.id = p_call and c.started_at > now() - interval '1 hour'
    returning * into v_call;
  if v_call.id is null then
    return false;
  end if;
  -- The day it was counted in, also when midnight has passed since. Same lock order as assistant_start_call.
  day_at := date_trunc('day', v_call.started_at at time zone 'UTC') at time zone 'UTC';
  update public.assistant_usage u set calls = u.calls - 1
    where u.scope = 'coach_day' and u.subject = v_call.coach_id and u.bucket = day_at and u.calls > 0;
  update public.assistant_usage u set calls = u.calls - 1
    where u.scope = 'workspace_day' and u.subject = v_call.workspace_id and u.bucket = day_at and u.calls > 0;
  update public.assistant_usage u set calls = u.calls - 1
    where u.scope = 'global_day' and u.bucket = day_at and u.calls > 0;
  update public.assistant_spend s set micro_usd = greatest(s.micro_usd - v_call.reserved_micro_usd, 0)
    where s.month = date_trunc('month', v_call.started_at at time zone 'UTC')::date;
  return true;
end;
$$;

revoke execute on function private.assistant_cap(text), private.assistant_count_call(uuid, uuid)
  from public, anon, authenticated, service_role;
revoke execute on function public.assistant_start_call(uuid, uuid, bigint), public.assistant_settle_call(uuid, bigint),
  public.assistant_refund_call(uuid), public.assistant_quota(uuid, uuid) from public, anon, authenticated;
grant execute on function public.assistant_start_call(uuid, uuid, bigint), public.assistant_settle_call(uuid, bigint),
  public.assistant_refund_call(uuid), public.assistant_quota(uuid, uuid) to service_role;

comment on function public.assistant_start_call(uuid, uuid, bigint) is
  'Counts one coach assistant model call and reserves its worst-case cost (assistant-proxy only, service role): {result, call_id, quota}.';
comment on function public.assistant_settle_call(uuid, bigint) is
  'Replaces a coach assistant call''s reserved cost with its real cost, once (assistant-proxy only, service role).';
comment on function public.assistant_refund_call(uuid) is
  'Gives one counted coach assistant call and its reserved cost back when the provider refused it, once (assistant-proxy only, service role).';
comment on function public.assistant_quota(uuid, uuid) is
  'A coach''s assistant uses today: {limit, left, reached, resets_at} (assistant-proxy only, service role).';
