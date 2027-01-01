-- Coach assistant (Sova): uses and cost per coach per UTC day, for the admin's Sova use page.
--
-- assistant_coach_day holds numbers only: a coach, a UTC day, how many calls were counted and what they cost in
-- micro-dollars (never a question, an answer, a client or a workspace). It follows assistant_spend exactly:
--   assistant_start_call   one use and the call's worst case are added, in the same statement as the month total;
--   assistant_settle_call  the real cost replaces the worst case, on the day the call was counted;
--   assistant_refund_call  the use and the worst case are taken back.
-- Kept 35 days, today included (a whole month and some slack), then deleted on the next counted call and by a daily pg_cron job; deleted at
-- once with the coach's account. The month total (assistant_spend) has no person in it and keeps a deleted coach's cost.
--
-- assistant_spend.stopped_at: when this month's total first left no room for a full-size call (Sova stopped for
-- everyone), cleared when real costs make room again. Shown as "It stopped at 10:42 UTC".
--
-- admin_assistant_usage(): the page's one read, for admins only, with the Coaches page's check.

create table public.assistant_coach_day (
  coach_id uuid not null references auth.users on delete cascade,
  day date not null,
  calls integer not null default 0 check (calls >= 0),
  micro_usd bigint not null default 0 check (micro_usd >= 0),
  primary key (coach_id, day)
);
create index assistant_coach_day_day_idx on public.assistant_coach_day (day);
alter table public.assistant_coach_day enable row level security;
revoke all on table public.assistant_coach_day from public, anon, authenticated, service_role;
comment on table public.assistant_coach_day is
  'Coach assistant uses and cost (micro-dollars) per coach per UTC day, 35 days, numbers only. Read through admin_assistant_usage(). No direct access.';

alter table public.assistant_spend add column stopped_at timestamptz;
comment on column public.assistant_spend.stopped_at is
  'When this month''s total first left no room for a full-size call; null while there is room.';

-- True when a full-size call no longer fits in a month total of p_micro_usd.
create function private.assistant_month_full(p_micro_usd bigint) returns boolean
language sql stable set search_path = '' as $$
  select p_micro_usd + private.assistant_cap('call_micro_usd') > private.assistant_cap('global_month_micro_usd');
$$;

-- Body as in 20261231260000_assistant_refunds.sql, plus the coach's day and stopped_at.
create or replace function public.assistant_start_call(p_workspace uuid, p_coach uuid, p_reserve_micro_usd bigint) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_result text;
  v_call uuid;
  counted integer;
  v_day date := (now() at time zone 'UTC')::date;
  v_month date := date_trunc('month', now() at time zone 'UTC')::date;
begin
  if p_reserve_micro_usd is null or p_reserve_micro_usd < 1 or p_reserve_micro_usd > private.assistant_cap('call_micro_usd') then
    raise exception 'bad_reserve' using errcode = '22023';
  end if;
  -- No room left this month undoes the counts too (the exception handler rolls back to the start of this block).
  begin
    v_result := private.assistant_count_call(p_workspace, p_coach);
    if v_result = 'ok' then
      insert into public.assistant_spend as s (month, micro_usd)
        values (v_month, p_reserve_micro_usd)
        on conflict (month) do update set micro_usd = s.micro_usd + excluded.micro_usd
          where s.micro_usd + excluded.micro_usd <= private.assistant_cap('global_month_micro_usd');
      get diagnostics counted = row_count;
      if counted = 0 then raise exception 'monthly_limit' using errcode = 'SV429'; end if;
      insert into public.assistant_calls (workspace_id, coach_id, reserved_micro_usd)
        values (p_workspace, p_coach, p_reserve_micro_usd) returning id into v_call;
      -- Older calls never got an answer: their worst case stays in the month's total.
      delete from public.assistant_calls c where c.started_at < now() - interval '1 day';
      insert into public.assistant_coach_day as d (coach_id, day, calls, micro_usd)
        values (p_coach, v_day, 1, p_reserve_micro_usd)
        on conflict (coach_id, day) do update set calls = d.calls + 1, micro_usd = d.micro_usd + excluded.micro_usd;
      delete from public.assistant_coach_day d where d.day <= v_day - 35;
    end if;
  exception when sqlstate 'SV429' then
    v_result := sqlerrm;
  end;
  -- Sova stops for everyone once a full-size call no longer fits, or the month refused one.
  update public.assistant_spend s set stopped_at = now()
    where s.month = v_month and s.stopped_at is null
      and (v_result = 'monthly_limit' or private.assistant_month_full(s.micro_usd));
  return jsonb_build_object('result', v_result, 'call_id', v_call, 'quota', public.assistant_quota(p_workspace, p_coach));
end;
$$;

create or replace function public.assistant_settle_call(p_call uuid, p_micro_usd bigint) returns boolean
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
  update public.assistant_spend s set micro_usd = greatest(s.micro_usd - v_call.reserved_micro_usd + p_micro_usd, 0),
      stopped_at = case when private.assistant_month_full(greatest(s.micro_usd - v_call.reserved_micro_usd + p_micro_usd, 0))
        then s.stopped_at end
    where s.month = date_trunc('month', v_call.started_at at time zone 'UTC')::date;
  update public.assistant_coach_day d set micro_usd = greatest(d.micro_usd - v_call.reserved_micro_usd + p_micro_usd, 0)
    where d.coach_id = v_call.coach_id and d.day = (v_call.started_at at time zone 'UTC')::date;
  return true;
end;
$$;

create or replace function public.assistant_refund_call(p_call uuid) returns boolean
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
  update public.assistant_spend s set micro_usd = greatest(s.micro_usd - v_call.reserved_micro_usd, 0),
      stopped_at = case when private.assistant_month_full(greatest(s.micro_usd - v_call.reserved_micro_usd, 0)) then s.stopped_at end
    where s.month = date_trunc('month', v_call.started_at at time zone 'UTC')::date;
  update public.assistant_coach_day d set calls = greatest(d.calls - 1, 0),
      micro_usd = greatest(d.micro_usd - v_call.reserved_micro_usd, 0)
    where d.coach_id = v_call.coach_id and d.day = (v_call.started_at at time zone 'UTC')::date;
  return true;
end;
$$;

-- The admin's Sova use page: this UTC month per coach (with Sova on, or used this month or today), today's uses, the
-- month total and the money stop. Names and workspace names only, no email. Same check as the Coaches page.
create function public.admin_assistant_usage() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  day_at timestamptz := date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
  v_day date := (now() at time zone 'UTC')::date;
  v_month date := date_trunc('month', now() at time zone 'UTC')::date;
  v_spend public.assistant_spend;
  v_today integer;
  v_coaches jsonb;
begin
  perform private.admin_require('readonly');
  select * into v_spend from public.assistant_spend s where s.month = v_month;
  select coalesce(max(u.calls), 0) into v_today
    from public.assistant_usage u where u.scope = 'global_day' and u.bucket = day_at;

  with month_use as (
    select d.coach_id, sum(d.calls)::int as uses, sum(d.micro_usd)::bigint as micro_usd
    from public.assistant_coach_day d where d.day >= v_month and d.day <= v_day group by d.coach_id
  ), today_use as (
    select u.subject as coach_id, u.calls as today
    from public.assistant_usage u where u.scope = 'coach_day' and u.bucket = day_at
  ), people as (
    select a.coach_id from public.assistant_access a
    union select coach_id from month_use
    union select coach_id from today_use
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'coach_id', p.coach_id,
      'name', nullif(btrim(concat_ws(' ', pr.first_name, pr.last_name)), ''),
      'workspace_name', ws.name,
      'is_test', coalesce(ws.is_test, false),
      'sova_on', coalesce(ws.on_access, false),
      'off_since', case when not coalesce(ws.on_access, false) then (
        select max(l.at) from public.admin_audit_log l
        where l.action = 'assistant_access_remove' and l.target_user_id = p.coach_id) end,
      'today', coalesce(t.today, 0),
      'month_uses', coalesce(m.uses, 0),
      'month_micro_usd', coalesce(m.micro_usd, 0)
    ) order by coalesce(m.micro_usd, 0) desc, coalesce(t.today, 0) desc, pr.first_name, p.coach_id), '[]'::jsonb)
  into v_coaches
  from people p
  -- A coach who was deleted has no user left: their rows are gone too, so only existing coaches are listed.
  join auth.users au on au.id = p.coach_id
  left join public.profiles pr on pr.id = p.coach_id
  left join month_use m on m.coach_id = p.coach_id
  left join today_use t on t.coach_id = p.coach_id
  -- The workspace Sova is on in, else the coach's own workspace.
  left join lateral (
    select w.name::text as name, w.is_test, (a.coach_id is not null) as on_access
    from public.workspace_members wm
    join public.workspaces w on w.id = wm.workspace_id
    left join public.assistant_access a on a.workspace_id = wm.workspace_id and a.coach_id = wm.user_id
    where wm.user_id = p.coach_id and wm.role in ('owner', 'staff')
    order by (a.coach_id is not null) desc, (wm.role = 'owner') desc, wm.created_at
    limit 1
  ) ws on true;

  return jsonb_build_object(
    'month', v_month,
    'spent_micro_usd', coalesce(v_spend.micro_usd, 0),
    'stopped', private.assistant_month_full(coalesce(v_spend.micro_usd, 0)),
    'stopped_at', case when private.assistant_month_full(coalesce(v_spend.micro_usd, 0)) then v_spend.stopped_at end,
    'resets_at', (v_month + interval '1 month')::timestamp at time zone 'UTC',
    'today_uses', v_today,
    'limits', jsonb_build_object('coach_day', private.assistant_cap('coach_day'), 'global_day', private.assistant_cap('global_day'),
      'budget_micro_usd', private.assistant_cap('global_month_micro_usd'), 'call_micro_usd', private.assistant_cap('call_micro_usd')),
    'coaches', v_coaches
  );
end;
$$;

revoke execute on function private.assistant_month_full(bigint) from public, anon, authenticated, service_role;

-- Runs from pg_cron as the migration owner, so days go after 35 days also when nobody uses Sova.
-- Same cut-off as assistant_start_call: today and the 34 days before it are kept.
create function private.assistant_coach_day_delete_old() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_deleted integer;
begin
  delete from public.assistant_coach_day d where d.day <= (now() at time zone 'UTC')::date - 35;
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;
revoke execute on function private.assistant_coach_day_delete_old() from public, anon, authenticated, service_role;

-- Re-running this migration must not duplicate the job.
select cron.unschedule(jobid) from cron.job where jobname = 'assistant-coach-day-cleanup';
select cron.schedule('assistant-coach-day-cleanup', '41 3 * * *', 'select private.assistant_coach_day_delete_old()');
revoke execute on function public.admin_assistant_usage() from public, anon, service_role;
grant execute on function public.admin_assistant_usage() to authenticated;

comment on function public.admin_assistant_usage() is
  'Admin Sova use page: this UTC month''s uses and cost per coach, today''s uses, the month total and the money stop. Admins only; numbers, names and workspace names only.';
