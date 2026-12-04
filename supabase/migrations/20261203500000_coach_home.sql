-- Coach Home redesign (3 Dec 2026; docs/superpowers/specs/2026-12-03-coach-home-redesign-design.md).
--
-- 1. coach_home_prefs     each coach's Home layout (section order, hidden, collapsed) and Client overview period, one
--                         row per coach and workspace, so it follows him across devices. Shaped like form_pins.
-- 2. coach_home_overview  the Client overview's numbers for a period in one call (never rows shipped to the browser).
-- 3. Indexes for the overview's reads.
--
-- Access
--   the coach himself  reads and writes his own row, only in a workspace he coaches (my_coach_workspaces, which needs a
--                      session the coach website vouched for), plus the coach_two_step restrictive policy.
--   everyone else      nothing: other coaches of the same workspace, other workspaces, clients, anon.

-- 1. Layout preferences ------------------------------------------------------------------------------------------------

-- Section keys are short lowercase words ("search", "overview"…), at most 20, none null or empty (array[''] would
-- otherwise pass: it joins to '', the empty list). Written out in each check: a check constraint runs as the writer,
-- who can't call private functions. The website ignores keys it doesn't know and adds
-- missing ones in their default place, so new sections need no migration.
-- The Client overview's period: an enum, so the generated types carry '7d' | '30d' | 'custom' through to the website.
create type public.coach_home_period as enum ('7d', '30d', 'custom');

create table public.coach_home_prefs (
  coach_id uuid not null default auth.uid() references auth.users on delete cascade,
  workspace_id uuid not null references public.workspaces on delete cascade,
  section_order text[] not null default '{}' check (cardinality(section_order) <= 20 and array_position(section_order, null) is null
    and array_position(section_order, '') is null and array_to_string(section_order, ',') ~ '^([a-z_]{1,24}(,[a-z_]{1,24})*)?$'),
  hidden text[] not null default '{}' check (cardinality(hidden) <= 20 and array_position(hidden, null) is null
    and array_position(hidden, '') is null and array_to_string(hidden, ',') ~ '^([a-z_]{1,24}(,[a-z_]{1,24})*)?$'),
  collapsed text[] not null default '{}' check (cardinality(collapsed) <= 20 and array_position(collapsed, null) is null
    and array_position(collapsed, '') is null and array_to_string(collapsed, ',') ~ '^([a-z_]{1,24}(,[a-z_]{1,24})*)?$'),
  period public.coach_home_period not null default '7d',
  period_from date,
  period_to date,
  updated_at timestamptz not null default now(),
  primary key (coach_id, workspace_id),
  constraint coach_home_prefs_custom check (
    case when period = 'custom'
      then period_from is not null and period_to is not null and period_from <= period_to and period_to - period_from <= 365
      else period_from is null and period_to is null
    end
  )
);
create index coach_home_prefs_workspace_idx on public.coach_home_prefs (workspace_id);

revoke all on table public.coach_home_prefs from anon, authenticated, service_role;
grant select, delete on public.coach_home_prefs to authenticated;
grant insert (workspace_id, section_order, hidden, collapsed, period, period_from, period_to) on public.coach_home_prefs to authenticated;
grant update (section_order, hidden, collapsed, period, period_from, period_to, updated_at) on public.coach_home_prefs to authenticated;
grant select, insert, update, delete on public.coach_home_prefs to service_role;

alter table public.coach_home_prefs enable row level security;

create policy coach_home_prefs_select on public.coach_home_prefs for select to authenticated
  using (coach_id = (select auth.uid()) and workspace_id = any ((select public.my_coach_workspaces())::uuid[]));
create policy coach_home_prefs_insert on public.coach_home_prefs for insert to authenticated
  with check (coach_id = (select auth.uid()) and workspace_id = any ((select public.my_coach_workspaces())::uuid[]));
create policy coach_home_prefs_update on public.coach_home_prefs for update to authenticated
  using (coach_id = (select auth.uid()) and workspace_id = any ((select public.my_coach_workspaces())::uuid[]))
  with check (coach_id = (select auth.uid()) and workspace_id = any ((select public.my_coach_workspaces())::uuid[]));
create policy coach_home_prefs_delete on public.coach_home_prefs for delete to authenticated
  using (coach_id = (select auth.uid()) and workspace_id = any ((select public.my_coach_workspaces())::uuid[]));
-- Coach two-step (20261121010000_coach_db_enforcement.sql), like every other table with a workspace_id.
create policy coach_two_step on public.coach_home_prefs as restrictive for all to authenticated
  using (workspace_id is null or workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id is null or workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));

-- Save the whole layout in one call (insert or replace). Security invoker: RLS and the column grants apply, so it
-- only ever writes the caller's own row in a workspace he coaches (42501 otherwise). p_from and p_to are only for a
-- custom period (default null, so the generated types make them optional).
create function public.save_coach_home_prefs(
  p_workspace uuid, p_order text[], p_hidden text[], p_collapsed text[], p_period public.coach_home_period,
  p_from date default null, p_to date default null
) returns void
language sql security invoker set search_path = '' as $$
  insert into public.coach_home_prefs (workspace_id, section_order, hidden, collapsed, period, period_from, period_to)
  values (p_workspace, p_order, p_hidden, p_collapsed, p_period, p_from, p_to)
  on conflict (coach_id, workspace_id) do update set
    section_order = excluded.section_order, hidden = excluded.hidden, collapsed = excluded.collapsed,
    period = excluded.period, period_from = excluded.period_from, period_to = excluded.period_to, updated_at = now();
$$;
revoke execute on function public.save_coach_home_prefs(uuid, text[], text[], text[], public.coach_home_period, date, date) from public, anon;
grant execute on function public.save_coach_home_prefs(uuid, text[], text[], text[], public.coach_home_period, date, date) to authenticated, service_role;

-- A coach removed from a workspace (or no longer owner/staff there) loses his layout in it.
create function private.coach_home_prefs_member_gone() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' or new.role not in ('owner', 'staff') then
    delete from public.coach_home_prefs where coach_id = old.user_id and workspace_id = old.workspace_id;
  end if;
  return null;
end;
$$;
revoke execute on function private.coach_home_prefs_member_gone() from public, anon, authenticated, service_role;
create trigger workspace_members_coach_home_prefs_gone after delete or update of role on public.workspace_members
  for each row execute function private.coach_home_prefs_member_gone();

-- 2. Client overview ---------------------------------------------------------------------------------------------------

-- The four Client overview numbers (and what the small lines under them need) for p_from..p_to, days read in the
-- coach's time zone p_tz. Every number covers active clients only: current client members not paused (billing).
--   due/done   planned workouts from p_from to yesterday (or p_to, if earlier), plus today's when done. Done = a
--              completed log of it, or, while no log of its own is in progress, a completed swap log done instead of
--              it (the website's isDealtWith, #173).
--   forms      forms sent to a client to fill in, created in the period; returned = submitted.
--   new_prs    lifts improved: one per client, workout and exercise however many records it broke (prsThisWeek).
-- Security definer (one set of counts, no per-row policy cost) with the same check as every coach policy:
-- is_coach_of, which includes the vouched-session rule. 42501 for anyone else; 22023 for a bad period.
create function public.coach_home_overview(p_workspace uuid, p_from date, p_to date, p_tz text)
returns table (
  active_clients integer, paused_clients integer, due_workouts integer, done_workouts integer,
  forms_sent integer, forms_returned integer, new_prs integer
)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_today date;
  v_from timestamptz;
  v_to timestamptz;
begin
  if p_workspace is null or not public.is_coach_of(p_workspace) then
    raise exception 'not a coach of this workspace' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 365 then
    raise exception 'bad period' using errcode = '22023';
  end if;
  -- An unknown time zone raises 22023 here.
  v_today := (now() at time zone p_tz)::date;
  v_from := p_from::timestamp at time zone p_tz;
  v_to := (p_to + 1)::timestamp at time zone p_tz;

  return query
  with members as (
    select m.user_id, exists (
      select 1 from public.paused_clients p where p.workspace_id = p_workspace and p.user_id = m.user_id
    ) as paused
    from public.workspace_members m
    where m.workspace_id = p_workspace and m.role = 'client'
  ),
  active as (select user_id from members where not paused),
  planned as (
    select w.scheduled_on, (
      exists (select 1 from public.workout_logs l where l.workout_id = w.id and l.status = 'completed')
      or (
        not exists (select 1 from public.workout_logs l where l.workout_id = w.id and l.status = 'in_progress')
        and exists (
          select 1 from public.workout_logs l
          where l.replaces_workout_id = w.id and l.status = 'completed' and l.swap_kind in ('past', 'own')
        )
      )
    ) as done
    from public.workouts w
    -- client_id is not null: lets any plan use the partial workouts_workspace_calendar_idx.
    where w.workspace_id = p_workspace and w.client_id is not null and w.client_id in (select user_id from active)
      and w.scheduled_on between p_from and least(p_to, v_today)
  ),
  due as (select done from planned where scheduled_on < v_today or done),
  forms as (
    select f.status
    from public.client_forms f
    where f.workspace_id = p_workspace and f.filled_by = 'client' and f.client_id in (select user_id from active)
      and f.created_at >= v_from and f.created_at < v_to
  ),
  prs as (
    select distinct a.client_id, pr ->> 'logId', pr ->> 'exerciseId'
    from public.awards a
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(a.result -> 'prs') = 'array' then a.result -> 'prs' else '[]'::jsonb end
    ) pr
    -- Awards are written when the workout finishes; a day either side is a safe superset of the period.
    where a.workspace_id = p_workspace and a.client_id in (select user_id from active)
      and a.created_at >= v_from - interval '1 day' and a.created_at < v_to + interval '1 day'
      and jsonb_typeof(pr) = 'object'
      and pr ->> 'logId' is not null and pr ->> 'exerciseId' is not null
      -- The cast only runs on a valid timestamp (a bad one in old data, like 2026-13-45T99:99, never breaks the
      -- overview): the shape check keeps out words like 'now', pg_input_is_valid out-of-range parts.
      and case when pr ->> 'achievedAt' ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}'
          and pg_catalog.pg_input_is_valid(pr ->> 'achievedAt', 'timestamptz')
        then (pr ->> 'achievedAt')::timestamptz >= v_from and (pr ->> 'achievedAt')::timestamptz < v_to
        else false end
  )
  select
    (select count(*)::integer from members where not paused),
    (select count(*)::integer from members where paused),
    (select count(*)::integer from due),
    (select count(*)::integer from due where done),
    (select count(*)::integer from forms),
    (select count(*)::integer from forms where status = 'submitted'),
    (select count(*)::integer from prs);
end;
$$;
revoke execute on function public.coach_home_overview(uuid, date, date, text) from public, anon;
grant execute on function public.coach_home_overview(uuid, date, date, text) to authenticated, service_role;

-- 3. Indexes -----------------------------------------------------------------------------------------------------------

-- Client calendars by workspace and day (the overview, and Home's planned-workouts read).
create index workouts_workspace_calendar_idx on public.workouts (workspace_id, scheduled_on) where client_id is not null;
-- Forms sent in a period.
create index client_forms_sent_idx on public.client_forms (workspace_id, created_at) where filled_by = 'client';
-- Awards in a period (Home's PR read too); replaces the plain workspace index, which it covers.
create index awards_workspace_created_idx on public.awards (workspace_id, created_at);
drop index public.awards_workspace_idx;
