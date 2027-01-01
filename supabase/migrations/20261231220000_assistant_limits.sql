-- Coach assistant (Sova) rate and spend limits (design spec, section 2 item 20).
--
-- The assistant-proxy Edge Function calls assistant_take_call(workspace, coach) with the service-role key before every
-- model call, after checking the caller with their own token (a coach with a secure session, in a workspace on the
-- allowlist). Website users can't call it: otherwise any coach of any workspace could use up the shared daily limit.
-- It counts the call and refuses it when any limit is reached:
--   per coach:      20 a minute, 120 a day
--   per workspace:  200 a day
--   everyone:       250 a day
-- A model call costs at most $0.02 (the proxy's per-call cap, packages/shared ASSISTANT_LIMITS.maxCostPerCallUsd) and
-- usually $0.0002 to $0.002, so the whole assistant can spend at most 250 x $0.02 = $5 a day (usually under $0.50).
-- Days are UTC days; minutes are clock minutes.
--
-- Counting is all or nothing: a refused call adds to no counter. Each counter is one row per scope, subject and window,
-- raised with a single upsert whose "calls < limit" test runs on the locked, latest row, so calls at the same time
-- can never both take the last slot. Rows are always locked in the same order (minute, coach day, workspace day,
-- global day), so two calls can't deadlock.
--
-- The table has row-level security on, no policies and no grants for website users: only this function (security
-- definer, service role only) writes it.

create table public.assistant_usage (
  scope text not null check (scope in ('coach_minute', 'coach_day', 'workspace_day', 'global_day')),
  -- coach user id, workspace id, or the nil uuid for the global counter.
  subject uuid not null,
  -- Start of the minute or the UTC day.
  bucket timestamptz not null,
  calls integer not null check (calls >= 0),
  primary key (scope, subject, bucket)
);
create index assistant_usage_bucket on public.assistant_usage (bucket);

alter table public.assistant_usage enable row level security;
revoke all on table public.assistant_usage from public, anon, authenticated;
grant select, delete on table public.assistant_usage to service_role;

comment on table public.assistant_usage is
  'Coach assistant call counters (assistant_take_call). No direct access for website users.';

create function public.assistant_take_call(p_workspace uuid, p_coach uuid) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  per_coach_minute constant integer := 20;
  per_coach_day constant integer := 120;
  per_workspace_day constant integer := 200;
  global_day constant integer := 250;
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

  -- Any refusal below undoes this block's increments (the exception handler rolls back to its start).
  begin
    insert into public.assistant_usage as u (scope, subject, bucket, calls) values ('coach_minute', p_coach, minute_at, 1)
      on conflict (scope, subject, bucket) do update set calls = u.calls + 1 where u.calls < per_coach_minute;
    get diagnostics counted = row_count;
    if counted = 0 then raise exception 'rate_limited' using errcode = 'SV429'; end if;

    insert into public.assistant_usage as u (scope, subject, bucket, calls) values ('coach_day', p_coach, day_at, 1)
      on conflict (scope, subject, bucket) do update set calls = u.calls + 1 where u.calls < per_coach_day;
    get diagnostics counted = row_count;
    if counted = 0 then raise exception 'coach_daily_limit' using errcode = 'SV429'; end if;

    insert into public.assistant_usage as u (scope, subject, bucket, calls) values ('workspace_day', p_workspace, day_at, 1)
      on conflict (scope, subject, bucket) do update set calls = u.calls + 1 where u.calls < per_workspace_day;
    get diagnostics counted = row_count;
    if counted = 0 then raise exception 'workspace_daily_limit' using errcode = 'SV429'; end if;

    insert into public.assistant_usage as u (scope, subject, bucket, calls) values ('global_day', everyone, day_at, 1)
      on conflict (scope, subject, bucket) do update set calls = u.calls + 1 where u.calls < global_day;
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

revoke execute on function public.assistant_take_call(uuid, uuid) from public, anon, authenticated;
grant execute on function public.assistant_take_call(uuid, uuid) to service_role;

comment on function public.assistant_take_call(uuid, uuid) is
  'Counts one coach assistant model call for a coach of a workspace (assistant-proxy only, service role): ok, '
  'rate_limited, coach_daily_limit, workspace_daily_limit or global_daily_limit. 42501 when not a coach there.';
