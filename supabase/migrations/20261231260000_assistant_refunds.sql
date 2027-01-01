-- Coach assistant (Sova): how many questions are left, which daily limit was hit, and giving a failed call back.
--
-- The limits and their numbers do not change (20261231220000_assistant_limits.sql): 20 a minute and 120 a day per
-- coach, 200 a day per workspace, 250 a day for everyone, UTC days. They now live in one place, private.assistant_cap().
--
--   assistant_start_call(workspace, coach): counts a call with assistant_take_call, and returns its result by name, a
--     call id, and the coach's count ({limit, left, reached, resets_at}).
--   assistant_refund_call(call, charged): gives a counted call back when the provider call failed. Once per call: it
--     deletes the call's row, so a second refund finds nothing. Never below zero. Only within an hour.
--     The minute counter is not given back: it stops a coach hammering a provider that is down.
--     charged = the provider may have billed the call (a timeout, an unusable answer): the everyone counter keeps it,
--     so it stays a true ceiling on spend.
--   assistant_quota(workspace, coach): the coach's count, without counting anything.
--
-- All three are for the assistant-proxy only (service role). A website user who could refund could ask without limit.
-- assistant_take_call keeps its name and answers, so the proxy already deployed works until the new one is out.

create function private.assistant_cap(p_scope text) returns integer
language sql immutable set search_path = '' as $$
  select case p_scope when 'coach_minute' then 20 when 'coach_day' then 120 when 'workspace_day' then 200 when 'global_day' then 250 end;
$$;

-- One row per counted call, for an hour or so: what a refund has to undo.
create table public.assistant_calls (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces on delete cascade,
  coach_id uuid not null references auth.users on delete cascade,
  started_at timestamptz not null default now()
);
create index assistant_calls_started_idx on public.assistant_calls (started_at);
create index assistant_calls_workspace_idx on public.assistant_calls (workspace_id);
create index assistant_calls_coach_idx on public.assistant_calls (coach_id);
alter table public.assistant_calls enable row level security;
revoke all on table public.assistant_calls from public, anon, authenticated, service_role;
comment on table public.assistant_calls is
  'Coach assistant calls counted in the last day (assistant_start_call), so a failed one can be given back once. No direct access.';

-- Body as in 20261231240000_assistant_access.sql, with the numbers from private.assistant_cap().
create or replace function public.assistant_take_call(p_workspace uuid, p_coach uuid) returns text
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

-- reached names the limit that stops the next call today, in the order assistant_take_call checks them. Null for a
-- coach without Sova in that workspace.
create function public.assistant_quota(p_workspace uuid, p_coach uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  day_at timestamptz := date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
  v_coach integer;
  v_workspace integer;
  v_global integer;
begin
  if not private.assistant_has_access(p_workspace, p_coach) then
    return null;
  end if;
  select coalesce(max(u.calls) filter (where u.scope = 'coach_day' and u.subject = p_coach), 0),
    coalesce(max(u.calls) filter (where u.scope = 'workspace_day' and u.subject = p_workspace), 0),
    coalesce(max(u.calls) filter (where u.scope = 'global_day'), 0)
  into v_coach, v_workspace, v_global
  from public.assistant_usage u where u.bucket = day_at;
  return jsonb_build_object(
    'limit', private.assistant_cap('coach_day'),
    'left', greatest(private.assistant_cap('coach_day') - v_coach, 0),
    'reached', case
      when v_coach >= private.assistant_cap('coach_day') then 'coach_day'
      when v_workspace >= private.assistant_cap('workspace_day') then 'workspace_day'
      when v_global >= private.assistant_cap('global_day') then 'global_day'
    end,
    'resets_at', day_at + interval '24 hours'
  );
end;
$$;

create function public.assistant_start_call(p_workspace uuid, p_coach uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_result text := public.assistant_take_call(p_workspace, p_coach);
  v_call uuid;
begin
  if v_result = 'ok' then
    insert into public.assistant_calls (workspace_id, coach_id) values (p_workspace, p_coach) returning id into v_call;
    delete from public.assistant_calls c where c.started_at < now() - interval '1 day';
  end if;
  return jsonb_build_object('result', v_result, 'call_id', v_call, 'quota', public.assistant_quota(p_workspace, p_coach));
end;
$$;

create function public.assistant_refund_call(p_call uuid, p_charged boolean) returns boolean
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
  -- The day it was counted in, also when midnight has passed since. Same lock order as assistant_take_call.
  day_at := date_trunc('day', v_call.started_at at time zone 'UTC') at time zone 'UTC';
  update public.assistant_usage u set calls = u.calls - 1
    where u.scope = 'coach_day' and u.subject = v_call.coach_id and u.bucket = day_at and u.calls > 0;
  update public.assistant_usage u set calls = u.calls - 1
    where u.scope = 'workspace_day' and u.subject = v_call.workspace_id and u.bucket = day_at and u.calls > 0;
  if p_charged is false then
    update public.assistant_usage u set calls = u.calls - 1
      where u.scope = 'global_day' and u.bucket = day_at and u.calls > 0;
  end if;
  return true;
end;
$$;

revoke execute on function private.assistant_cap(text) from public, anon, authenticated, service_role;
revoke execute on function public.assistant_start_call(uuid, uuid), public.assistant_refund_call(uuid, boolean),
  public.assistant_quota(uuid, uuid) from public, anon, authenticated;
grant execute on function public.assistant_start_call(uuid, uuid), public.assistant_refund_call(uuid, boolean),
  public.assistant_quota(uuid, uuid) to service_role;

comment on function public.assistant_start_call(uuid, uuid) is
  'Counts one coach assistant model call (assistant-proxy only, service role): {result, call_id, quota}.';
comment on function public.assistant_refund_call(uuid, boolean) is
  'Gives one counted coach assistant call back when the provider call failed, once (assistant-proxy only, service role).';
comment on function public.assistant_quota(uuid, uuid) is
  'A coach''s assistant questions today: {limit, left, reached, resets_at} (assistant-proxy only, service role).';
