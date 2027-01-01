-- A client can stop their coach's assistant (Sova) from reading their data (design spec, section 2 item 20).
-- Only adds: one table and functions. Nothing existing changes. Deploy BEFORE the assistant-proxy function, the website
-- and the phone update that call it.
--   client_assistant_choices   one answer per client and workspace; no row = on (as today). No direct access for anyone
--                              signed in: the client answers through set_my_assistant_choice, so a coach has no way to
--                              change it.
--   private.assistant_allows   the one rule every function below uses (a different default goes here).
--   my_assistant_choices, set_my_assistant_choice              the client's own switch.
--   assistant_clients_off, assistant_client_allowed            what the coach's pages show.
--   assistant_ids_off                                          the proxy's check of a whole conversation.
--   assistant_read_*                                           the only reads the assistant uses.
set lock_timeout = '5s';

create table public.client_assistant_choices (
  workspace_id uuid not null references public.workspaces on delete cascade,
  client_id uuid not null references auth.users on delete cascade,
  allowed boolean not null,
  updated_at timestamptz not null default now(),
  primary key (workspace_id, client_id)
);
create index client_assistant_choices_client_idx on public.client_assistant_choices (client_id);
comment on table public.client_assistant_choices is
  'May the coach''s assistant read this client''s data? No row = yes. Only the client writes it (set_my_assistant_choice).';
alter table public.client_assistant_choices enable row level security;
revoke all on table public.client_assistant_choices from anon, authenticated, service_role;
grant select, insert, update, delete on public.client_assistant_choices to service_role;

create function private.assistant_allows(p_workspace uuid, p_client uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select c.allowed from public.client_assistant_choices c
    where c.workspace_id = p_workspace and c.client_id = p_client), true);
$$;

-- The client's own switch. Read from the memberships themselves, so a client whose coach's billing has lapsed can still
-- switch it off.
create function public.my_assistant_choices()
returns table (workspace_id uuid, allowed boolean, decided boolean)
language sql stable security definer set search_path = '' as $$
  select m.workspace_id, private.assistant_allows(m.workspace_id, m.user_id),
    exists (select 1 from public.client_assistant_choices c where c.workspace_id = m.workspace_id and c.client_id = m.user_id)
  from public.workspace_members m
  where m.user_id = (select auth.uid()) and m.role = 'client'
  order by m.created_at, m.workspace_id;
$$;

create function public.set_my_assistant_choice(p_workspace uuid, p_allowed boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_allowed is null then
    raise exception 'no_choice' using errcode = '22004';
  end if;
  if not exists (select 1 from public.workspace_members m
    where m.workspace_id = p_workspace and m.user_id = (select auth.uid()) and m.role = 'client') then
    raise exception 'not_a_client' using errcode = '42501';
  end if;
  insert into public.client_assistant_choices as c (workspace_id, client_id, allowed)
  values (p_workspace, (select auth.uid()), p_allowed)
  on conflict (workspace_id, client_id) do update set allowed = excluded.allowed, updated_at = now()
    where c.allowed is distinct from excluded.allowed;
end;
$$;

-- The coach's side. my_coach_workspaces() is empty unless the session passed two-step. These see the choices table,
-- which the caller can't, so each checks the workspace itself.
create function public.assistant_client_allowed(p_workspace uuid, p_client uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_workspace = any ((select public.my_coach_workspaces())::uuid[])
    and exists (select 1 from public.workspace_members m
      where m.workspace_id = p_workspace and m.user_id = p_client and m.role = 'client')
    and private.assistant_allows(p_workspace, p_client);
$$;

create function public.assistant_clients_off(p_workspace uuid)
returns table (client_id uuid, first_name text, last_name text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_workspace is null or not p_workspace = any (public.my_coach_workspaces()) then
    raise exception 'not_coach' using errcode = '42501';
  end if;
  return query
    select m.user_id, p.first_name, p.last_name
    from public.workspace_members m
    left join public.profiles p on p.id = m.user_id
    where m.workspace_id = p_workspace and m.role = 'client' and not private.assistant_allows(p_workspace, m.user_id)
    order by p.first_name, p.last_name, m.user_id;
end;
$$;

-- Which of these ids belong to someone who switched it off, past clients included: an old chat can still hold them.
-- Raises (never an empty answer) when the caller can't ask, so the proxy can't mistake that for "nobody".
create function public.assistant_ids_off(p_workspace uuid, p_ids uuid[]) returns uuid[]
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_workspace is null or not p_workspace = any (public.my_coach_workspaces()) then
    raise exception 'not_coach' using errcode = '42501';
  end if;
  return coalesce((select array_agg(distinct i.id) from unnest(p_ids) as i(id)
    where not private.assistant_allows(p_workspace, i.id)), '{}'::uuid[]);
end;
$$;

-- The assistant's reads. The list of readable clients is the base of the others.
create function public.assistant_read_clients(p_workspace uuid)
returns table (client_id uuid, first_name text, last_name text, joined_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select m.user_id, p.first_name, p.last_name, m.created_at
  from public.workspace_members m
  left join public.profiles p on p.id = m.user_id
  where m.workspace_id = p_workspace and m.role = 'client'
    and p_workspace = any ((select public.my_coach_workspaces())::uuid[])
    and private.assistant_allows(p_workspace, m.user_id)
  order by p.first_name, p.last_name, m.user_id;
$$;

-- Each client's last finished workout since p_since.
create function public.assistant_read_finished(p_workspace uuid, p_since timestamptz)
returns table (client_id uuid, finished_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  select l.client_id, max(l.finished_at)
  from public.workout_logs l
  join public.assistant_read_clients(p_workspace) c on c.client_id = l.client_id
  where l.workspace_id = p_workspace and l.status = 'completed' and l.finished_at >= p_since
  group by l.client_id;
$$;

-- Unread counts only, no message text.
create function public.assistant_read_inbox(p_workspace uuid)
returns table (client_id uuid, last_message_at timestamptz, last_from_client boolean, unread integer)
language sql stable security invoker set search_path = '' as $$
  select i.client_id, i.last_message_at, coalesce(i.last_sender_id = i.client_id, false), i.unread
  from public.coach_inbox(p_workspace) i
  join public.assistant_read_clients(p_workspace) c on c.client_id = i.client_id;
$$;

-- One client: refused, not empty, when they are off (or not a current client), so "off" never reads as "no workouts".
create function public.assistant_read_week(p_workspace uuid, p_client uuid, p_from date, p_to date)
returns table (scheduled_on date, name text, done boolean)
language plpgsql stable security invoker set search_path = '' as $$
begin
  if public.assistant_client_allowed(p_workspace, p_client) is not true then
    raise exception 'client_not_allowed' using errcode = '42501';
  end if;
  return query
    select w.scheduled_on, w.name,
      exists (select 1 from public.workout_logs l where l.workout_id = w.id and l.status = 'completed')
    from public.workouts w
    where w.workspace_id = p_workspace and w.client_id = p_client and w.scheduled_on between p_from and p_to
    order by w.scheduled_on, w.id;
end;
$$;

-- The newest messages, oldest first. Text only, never photos.
create function public.assistant_read_messages(p_workspace uuid, p_client uuid, p_limit integer)
returns table (from_client boolean, sent_at timestamptz, body text)
language plpgsql stable security invoker set search_path = '' as $$
begin
  if public.assistant_client_allowed(p_workspace, p_client) is not true then
    raise exception 'client_not_allowed' using errcode = '42501';
  end if;
  return query
    select r.sender_id = p_client, r.created_at, r.body
    from (select m.id, m.sender_id, m.created_at, m.body
      from public.conversations k
      join public.messages m on m.conversation_id = k.id
      where k.workspace_id = p_workspace and k.client_id = p_client and m.deleted_at is null
      order by m.created_at desc, m.id desc
      limit least(greatest(coalesce(p_limit, 20), 1), 20)) r
    where btrim(r.body) <> ''
    order by r.created_at, r.id;
end;
$$;

revoke execute on function private.assistant_allows(uuid, uuid) from public, anon, authenticated, service_role;
revoke execute on function
  public.my_assistant_choices(), public.set_my_assistant_choice(uuid, boolean), public.assistant_client_allowed(uuid, uuid),
  public.assistant_clients_off(uuid), public.assistant_ids_off(uuid, uuid[]), public.assistant_read_clients(uuid),
  public.assistant_read_finished(uuid, timestamptz), public.assistant_read_inbox(uuid),
  public.assistant_read_week(uuid, uuid, date, date), public.assistant_read_messages(uuid, uuid, integer)
  from public, anon, service_role;
grant execute on function
  public.my_assistant_choices(), public.set_my_assistant_choice(uuid, boolean), public.assistant_client_allowed(uuid, uuid),
  public.assistant_clients_off(uuid), public.assistant_ids_off(uuid, uuid[]), public.assistant_read_clients(uuid),
  public.assistant_read_finished(uuid, timestamptz), public.assistant_read_inbox(uuid),
  public.assistant_read_week(uuid, uuid, date, date), public.assistant_read_messages(uuid, uuid, integer)
  to authenticated;
