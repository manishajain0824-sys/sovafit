-- Client metrics, part 4: the coach's bell (2026-12-02).
--
-- When a client types in a value (or saves a weigh-in), every coach of the workspace (owner and
-- staff) gets a line: "<First> logged <Metric> <value>" or "<First> changed <Metric> to <value>". A change to a value
-- whose line is still unread updates that line (new value, moved to the top) instead of adding a second one. Apple
-- Health imports and coach edits add nothing. No email, no push: the coach site reads the table (and its realtime feed).
--
-- Access
--   each coach     reads their own lines of the workspaces they coach, and sets read_at on them (directly or through
--                  mark_coach_notifications_read). Nothing else is writable.
--   everyone else  nothing (other coaches, clients, anon). Lines are only written by the trigger below.

set local lock_timeout = '5s';

-- 1. Table ------------------------------------------------------------------------------------------------------------

create table public.coach_notifications (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces on delete cascade,
  recipient_id uuid not null references auth.users on delete cascade,
  client_id uuid not null references auth.users on delete cascade,
  kind text not null check (kind in ('metric_logged', 'metric_changed')),
  metric_key text not null,
  value numeric not null,
  body_metric_id uuid references public.body_metrics on delete cascade,
  measurement_id uuid references public.body_measurements on delete cascade,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  constraint coach_notifications_one_source check (num_nonnulls(body_metric_id, measurement_id) = 1)
);
create index coach_notifications_recipient_idx on public.coach_notifications (recipient_id, created_at desc);
create index coach_notifications_unread_idx on public.coach_notifications (recipient_id, client_id) where read_at is null;
create index coach_notifications_workspace_idx on public.coach_notifications (workspace_id);
create index coach_notifications_client_idx on public.coach_notifications (client_id);
create index coach_notifications_body_metric_idx on public.coach_notifications (body_metric_id);
create index coach_notifications_measurement_idx on public.coach_notifications (measurement_id);

-- 2. Privileges and policies --------------------------------------------------------------------------------------------

revoke all on table public.coach_notifications from public, anon, authenticated;
grant select, update (read_at) on public.coach_notifications to authenticated;
grant select, insert, update, delete on public.coach_notifications to service_role;

alter table public.coach_notifications enable row level security;

create policy coach_notifications_select on public.coach_notifications for select to authenticated
  using (recipient_id = (select auth.uid()) and workspace_id = any ((select public.my_coach_workspaces())::uuid[]));

create policy coach_notifications_update on public.coach_notifications for update to authenticated
  using (recipient_id = (select auth.uid()) and workspace_id = any ((select public.my_coach_workspaces())::uuid[]))
  with check (recipient_id = (select auth.uid()) and workspace_id = any ((select public.my_coach_workspaces())::uuid[]));

create policy coach_two_step on public.coach_notifications as restrictive for all to authenticated
  using (workspace_id is null or workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id is null or workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));

-- 3. Mark read ---------------------------------------------------------------------------------------------------------

-- Marks the caller's unread lines read: those in p_ids, those of p_client, those of p_workspace (the workspace the coach
-- is working in), any combination of these filters, or all of them when every filter is null. Returns how many changed.
-- Security invoker: the policies above keep it to the caller's own lines.
create function public.mark_coach_notifications_read(
  p_ids uuid[] default null, p_client uuid default null, p_workspace uuid default null
)
returns integer
language sql security invoker set search_path = '' as $$
  with marked as (
    update public.coach_notifications n set read_at = now()
    where n.recipient_id = (select auth.uid()) and n.read_at is null
      and (p_ids is null or n.id = any (p_ids))
      and (p_client is null or n.client_id = p_client)
      and (p_workspace is null or n.workspace_id = p_workspace)
    returning 1
  )
  select count(*)::integer from marked;
$$;
revoke execute on function public.mark_coach_notifications_read(uuid[], uuid, uuid) from public, anon;
grant execute on function public.mark_coach_notifications_read(uuid[], uuid, uuid) to authenticated, service_role;

-- The clients the caller has unread lines about (the "New value" mark on the Clients list), only in p_workspace when
-- given (the workspace the coach is working in). One row per client, so a busy coach's many unread lines never hit the
-- API's row cap. Security invoker: the policies above still apply.
create function public.unread_notification_client_ids(p_workspace uuid default null)
returns setof uuid
language sql stable security invoker set search_path = '' as $$
  select distinct n.client_id from public.coach_notifications n
  where n.recipient_id = (select auth.uid()) and n.read_at is null
    and (p_workspace is null or n.workspace_id = p_workspace);
$$;
revoke execute on function public.unread_notification_client_ids(uuid) from public, anon;
grant execute on function public.unread_notification_client_ids(uuid) to authenticated, service_role;

-- 4. Triggers ----------------------------------------------------------------------------------------------------------

-- One line per coach (owner or staff) of the workspace, or the new value on that coach's still-unread line for the same
-- value. Only for the client themself typing it in: a coach's edit of a client's value, the system (no signed-in user)
-- Apple Health imports (source 'apple_health') and a coach's scans (body_measurements.source 'coach') add nothing.
-- Updates notify only when the value changes (a date-only edit adds nothing).
create function private.notify_coaches_of_client_value() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_ws uuid;
  v_client uuid;
  v_kind text := 'metric_logged';
  v_bm uuid;
  v_ms uuid;
  v_coach uuid;
begin
  -- Only a new value notifies: a date-only change would read "changed Hips to <the same value>".
  if tg_op = 'UPDATE' then
    if new.value is not distinct from old.value then
      return null;
    end if;
    v_kind := 'metric_changed';
  end if;
  if tg_table_name = 'body_metrics' then
    if v_uid is distinct from new.client_id then
      return null;
    end if;
    v_ws := new.workspace_id;
    v_client := new.client_id;
    v_bm := new.id;
  else
    -- body_measurement_values: a weigh-in saved through save_body_measurement (source 'client', by the client
    -- themself). A re-save with a new weight updates the value row (its on conflict), hence the update trigger.
    select m.workspace_id, m.client_id into v_ws, v_client
    from public.body_measurements m
    where m.id = new.measurement_id and m.source = 'client';
    if not found or v_uid is distinct from v_client then
      return null;
    end if;
    v_ms := new.measurement_id;
  end if;

  for v_coach in
    select wm.user_id from public.workspace_members wm
    where wm.workspace_id = v_ws and wm.role in ('owner', 'staff')
  loop
    update public.coach_notifications n set value = new.value, created_at = now()
    where n.recipient_id = v_coach and n.read_at is null and n.metric_key = new.metric_key
      and (n.body_metric_id = v_bm or n.measurement_id = v_ms);
    if not found then
      insert into public.coach_notifications (workspace_id, recipient_id, client_id, kind, metric_key, value,
        body_metric_id, measurement_id)
      values (v_ws, v_coach, v_client, v_kind, new.metric_key, new.value, v_bm, v_ms);
    end if;
  end loop;
  return null;
end;
$$;
revoke execute on function private.notify_coaches_of_client_value() from public, anon, authenticated, service_role;

create trigger body_metrics_notify_coaches
  after insert or update of value on public.body_metrics
  for each row when (new.source = 'manual' and new.entered_by_role = 'client')
  execute function private.notify_coaches_of_client_value();

create trigger body_measurement_values_notify_coaches
  after insert on public.body_measurement_values
  for each row execute function private.notify_coaches_of_client_value();

create trigger body_measurement_values_notify_coaches_on_change
  after update of value on public.body_measurement_values
  for each row when (old.value is distinct from new.value)
  execute function private.notify_coaches_of_client_value();

-- 5. Realtime: the bell updates live -----------------------------------------------------------------------------------

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'coach_notifications'
    ) then
    alter publication supabase_realtime add table public.coach_notifications;
  end if;
end;
$$;
