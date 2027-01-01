-- Which coaches have the coach assistant (Sova), set per coach from the admin dashboard (design spec, section 2 item 20).
-- Replaces the SOVA_WORKSPACE_ALLOWLIST function secret. Only adds, plus one replaced function (assistant_take_call,
-- same signature, one more refusal). Deploy BEFORE the assistant-proxy function that reads it: until this is live the
-- new proxy answers "off" for everyone (it fails closed), and the old proxy keeps working until it is replaced.
--
--   assistant_access                 one row per coach and workspace that has Sova. No row = off. Row-level security on,
--                                    no policies, no grants for website or app users: only the functions below (security
--                                    definer) and the service role touch it.
--   private.assistant_has_access     the one rule: a row AND the person is still a coach (owner or staff) there.
--   admin_assistant_access_list      admin dashboard, any admin role (emails masked for readonly).
--   admin_assistant_access_add       owner admin, checked session, code from the last 10 minutes; audit-logged.
--   admin_assistant_access_remove    owner admin, checked session (no fresh code: turning it off stays quick); audit-logged.
--   my_assistant_workspace           the proxy's question, with the coach's own token: the caller's workspace with Sova,
--                                    or null. Needs a two-step session (my_coach_workspaces()).
--   assistant_reaches_me             the phone's question: does Sova reach the signed-in client's coach?
--   assistant_take_call              as in 20261231220000, and now answers 'no_access' for a coach without access.
--
-- Until the clients' off switch is live in the app, only test accounts (workspaces.is_test) can be given Sova. When it
-- is live, a new migration:
--   create or replace function private.assistant_client_switch_live() returns boolean
--     language sql stable set search_path = '' as $$ select true $$;
--
-- Losing the coach role (removed from the workspace, or made a client) deletes the row, so getting the role back does
-- not bring Sova back. A deleted workspace or account deletes its rows (foreign keys).
--
-- Cap: at most 2 workspaces have Sova (the old "two pilot workspaces in production" rule, now in every environment).
-- Enforced by a trigger, so a service-role or SQL-editor insert can't pass it either. To raise it, a new migration:
--   create or replace function private.assistant_access_max_workspaces() returns integer
--     language sql immutable set search_path = '' as $$ select 5 $$;
-- after checking the spend ceiling in 20261231220000_assistant_limits.sql (global 250 calls a day) still fits.
set lock_timeout = '5s';

create table public.assistant_access (
  workspace_id uuid not null references public.workspaces on delete cascade,
  coach_id uuid not null references auth.users on delete cascade,
  added_by uuid references auth.users on delete set null,
  added_at timestamptz not null default now(),
  primary key (workspace_id, coach_id)
);
create index assistant_access_coach_idx on public.assistant_access (coach_id);
comment on table public.assistant_access is
  'Coaches who have the coach assistant (Sova). No row = off. Changed only by admin_assistant_access_add/remove.';
alter table public.assistant_access enable row level security;
revoke all on table public.assistant_access from public, anon, authenticated, service_role;
grant select, insert, delete on table public.assistant_access to service_role;

-- The cap ----------------------------------------------------------------------------------------------------------------

create function private.assistant_access_max_workspaces() returns integer
language sql immutable set search_path = '' as $$ select 2 $$;

-- Whether clients can turn Sova off in the app they have (the website and the phone update are out). The database can't
-- see that, so it is said here, by a migration. Not live: admin_assistant_access_add takes test accounts only.
create function private.assistant_client_switch_live() returns boolean
language sql stable set search_path = '' as $$ select false $$;

-- One lock for every insert, so two adds at the same time can't both take the last place. Each query in a plpgsql
-- function takes a new snapshot, so the count after the lock sees a concurrent add that has committed.
create function private.assistant_access_cap() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_max integer := private.assistant_access_max_workspaces();
begin
  perform pg_advisory_xact_lock(hashtextextended('public.assistant_access:cap', 0));
  if not exists (select 1 from public.assistant_access a where a.workspace_id = new.workspace_id)
    and (select count(distinct a.workspace_id) from public.assistant_access a) >= v_max then
    raise exception 'admin: Sova is on for % workspaces already', v_max using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger assistant_access_cap before insert or update of workspace_id on public.assistant_access
  for each row execute function private.assistant_access_cap();

-- Losing the coach role takes access away --------------------------------------------------------------------------------

create function private.assistant_access_follow_role() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' or new.role not in ('owner', 'staff')
    or new.user_id is distinct from old.user_id or new.workspace_id is distinct from old.workspace_id then
    delete from public.assistant_access a where a.workspace_id = old.workspace_id and a.coach_id = old.user_id;
  end if;
  return null;
end;
$$;
create trigger workspace_members_assistant_access after delete or update of role, user_id, workspace_id
  on public.workspace_members for each row execute function private.assistant_access_follow_role();

-- The rule ----------------------------------------------------------------------------------------------------------------

create function private.assistant_has_access(p_workspace uuid, p_coach uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.assistant_access a
    join public.workspace_members m on m.workspace_id = a.workspace_id and m.user_id = a.coach_id
    where a.workspace_id = p_workspace and a.coach_id = p_coach and m.role in ('owner', 'staff')
  );
$$;

-- Admin dashboard ---------------------------------------------------------------------------------------------------------

create function public.admin_assistant_access_list()
returns table (workspace_id uuid, workspace_name text, coach_id uuid, coach_email text, coach_name text, coach_role text,
  added_at timestamptz, added_by_email text)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_role public.admin_role;
begin
  v_role := private.admin_require('readonly');
  return query
    select a.workspace_id, w.name::text, a.coach_id, private.admin_email_for(v_role, u.email::text),
      nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''), m.role::text, a.added_at,
      private.admin_email_for(v_role, b.email::text)
    from public.assistant_access a
    join public.workspaces w on w.id = a.workspace_id
    join public.workspace_members m on m.workspace_id = a.workspace_id and m.user_id = a.coach_id
      and m.role in ('owner', 'staff')
    left join auth.users u on u.id = a.coach_id
    left join public.profiles p on p.id = a.coach_id
    left join auth.users b on b.id = a.added_by
    order by w.name, a.workspace_id, u.email, a.coach_id;
end;
$$;

-- What the Coaches page shows: a note and greyed switches while this is false.
create function public.admin_assistant_client_switch_live() returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.admin_require('readonly');
  return private.assistant_client_switch_live();
end;
$$;

-- True when added, false when the coach already had it. The membership row is locked until this commits, so a role
-- change at the same moment waits and its trigger then removes the new row.
create function public.admin_assistant_access_add(p_workspace uuid, p_coach uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_found uuid;
  v_added integer;
begin
  perform private.admin_require('owner');
  perform private.admin_require_fresh();
  select m.user_id into v_found from public.workspace_members m
  where m.workspace_id = p_workspace and m.user_id = p_coach and m.role in ('owner', 'staff')
  for share;
  if v_found is null then
    raise exception 'admin: not a coach of that workspace' using errcode = 'P0002';
  end if;
  if not private.assistant_client_switch_live()
    and not exists (select 1 from public.workspaces w where w.id = p_workspace and w.is_test) then
    raise exception 'admin: clients can''t turn Sova off yet, so only test accounts' using errcode = 'P0001';
  end if;
  insert into public.assistant_access (workspace_id, coach_id, added_by) values (p_workspace, p_coach, auth.uid())
  on conflict (workspace_id, coach_id) do nothing;
  get diagnostics v_added = row_count;
  if v_added = 0 then
    return false;
  end if;
  perform private.admin_audit('assistant_access_add', p_coach, jsonb_build_object('workspace_id', p_workspace));
  return true;
end;
$$;

-- True when removed, false when the coach didn't have it.
create function public.admin_assistant_access_remove(p_workspace uuid, p_coach uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_removed integer;
begin
  perform private.admin_require('owner');
  delete from public.assistant_access a where a.workspace_id = p_workspace and a.coach_id = p_coach;
  get diagnostics v_removed = row_count;
  if v_removed = 0 then
    return false;
  end if;
  perform private.admin_audit('assistant_access_remove', p_coach, jsonb_build_object('workspace_id', p_workspace));
  return true;
end;
$$;

-- The proxy and the phone ---------------------------------------------------------------------------------------------------

-- The caller's own workspace with Sova (lowest id when more than one, so it is the same every time), or null.
-- my_coach_workspaces() is empty without a two-step session and holds only owner/staff memberships.
create function public.my_assistant_workspace() returns uuid
language sql stable security definer set search_path = '' as $$
  select a.workspace_id from public.assistant_access a
  where a.coach_id = (select auth.uid())
    and a.workspace_id = any ((select public.my_coach_workspaces())::uuid[])
  order by a.workspace_id
  limit 1;
$$;

-- Yes or no only: whether a coach of one of the caller's client workspaces has Sova (the phone's notice and Profile row).
create function public.assistant_reaches_me() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspace_members m
    join public.assistant_access a on a.workspace_id = m.workspace_id
    where m.user_id = (select auth.uid()) and m.role = 'client'
      and private.assistant_has_access(a.workspace_id, a.coach_id)
  );
$$;

-- assistant_take_call: body as in 20261231220000_assistant_limits.sql, plus the access check before anything is counted.
create or replace function public.assistant_take_call(p_workspace uuid, p_coach uuid) returns text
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
  if not private.assistant_has_access(p_workspace, p_coach) then
    return 'no_access';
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
comment on function public.assistant_take_call(uuid, uuid) is
  'Counts one coach assistant model call for a coach of a workspace (assistant-proxy only, service role): ok, '
  'no_access, rate_limited, coach_daily_limit, workspace_daily_limit or global_daily_limit. 42501 when not a coach there.';

-- Grants --------------------------------------------------------------------------------------------------------------------

revoke execute on function private.assistant_access_max_workspaces(), private.assistant_access_cap(),
  private.assistant_access_follow_role(), private.assistant_has_access(uuid, uuid), private.assistant_client_switch_live()
  from public, anon, authenticated, service_role;
revoke execute on function public.admin_assistant_access_list(), public.admin_assistant_access_add(uuid, uuid),
  public.admin_assistant_access_remove(uuid, uuid), public.my_assistant_workspace(), public.assistant_reaches_me(),
  public.admin_assistant_client_switch_live()
  from public, anon, service_role;
grant execute on function public.admin_assistant_access_list(), public.admin_assistant_access_add(uuid, uuid),
  public.admin_assistant_access_remove(uuid, uuid), public.my_assistant_workspace(), public.assistant_reaches_me(),
  public.admin_assistant_client_switch_live()
  to authenticated;
