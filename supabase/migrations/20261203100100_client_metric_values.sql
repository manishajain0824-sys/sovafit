-- Client metrics, part 2: clients log custom metric values; the coach edits every typed value (2026-12-02).
--
-- 1. body_metrics gets who last changed a value:
--    edited_by       the user who last changed the value or its date (null until the first change).
--    edited_by_role  'coach' or 'client' (null until the first change).
--    Both are set by the trigger only (no grant). entered_by / entered_by_role keep saying who first entered it, so a
--    value the coach corrects stays the client's entry.
-- 2. body_metrics_before_write (last defined in 20261128110000_metric_layouts.sql) no longer limits custom metrics to
--    the coach: a client logs values of every custom metric they see (all-client ones, their coach's one-client ones for
--    them, the ones they added). A one-client metric only takes values for that client (23514), for client and coach
--    alike. Apple Health still never brings a custom metric (constraint body_metrics_custom_manual).
-- 3. Access
--    coaches of the workspace  change every typed (manual) value of a current client, whoever entered it; delete every
--                              value of the workspace, Apple Health imports included. Apple Health values are never
--                              changed by the coach.
--    a client                  changes and deletes only their own entries (typed by hand, or imported: the Apple Health
--                              re-sync updates them; the app shows no Edit on those).
--    everyone else             nothing (other workspaces, other clients, anon). Insert policy unchanged.

set local lock_timeout = '5s';

-- 1. Columns ------------------------------------------------------------------------------------------------------------

alter table public.body_metrics
  add column edited_by uuid references auth.users on delete set null,
  add column edited_by_role text check (edited_by_role in ('coach', 'client'));

create index body_metrics_edited_by_idx on public.body_metrics (edited_by);

-- 2. Trigger -------------------------------------------------------------------------------------------------------------

create or replace function public.body_metrics_before_write() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_cm public.custom_metrics;
begin
  if new.measured_on > (now() at time zone 'utc')::date + 1 then
    raise exception 'The date is not valid.' using errcode = '23514';
  end if;
  if new.measured_at is not null and (new.measured_at > now() + interval '1 day'
    or abs((new.measured_at at time zone 'utc')::date - new.measured_on) > 1) then
    raise exception 'The time is not valid.' using errcode = '23514';
  end if;
  if new.metric_key like 'custom:%' then
    -- The format first, so a malformed key is a check failure (23514) and not a failed uuid cast.
    if new.metric_key !~ '^custom:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'The metric is not valid.' using errcode = '23514';
    end if;
    -- Read as the caller: RLS lets members of the workspace see its custom metrics (a client only the all-client ones
    -- and their own), and the workspace must match the row's own, so a metric of another workspace is never accepted.
    select * into v_cm from public.custom_metrics c
    where c.id = substr(new.metric_key, 8)::uuid and c.workspace_id = new.workspace_id;
    if not found then
      raise exception 'The metric is not valid.' using errcode = '23514';
    end if;
    -- A one-client metric takes values for that client only.
    if v_cm.client_id is not null and v_cm.client_id <> new.client_id then
      raise exception 'The metric is not valid.' using errcode = '23514';
    end if;
    -- An archived metric keeps its history (and old entries can still be corrected), but takes no new values.
    if v_cm.archived_at is not null and (tg_op = 'INSERT' or new.metric_key is distinct from old.metric_key) then
      raise exception 'The metric is archived.' using errcode = '23514';
    end if;
    if new.value < v_cm.min or new.value > v_cm.max then
      raise exception 'The value is out of range.' using errcode = '23514';
    end if;
  end if;
  -- Who last changed the value or its date. Not for the system (no signed-in user), not for an update that changes
  -- neither (e.g. on delete set null of a user), and not for an Apple Health re-sync (an import, not an edit).
  if tg_op = 'UPDATE' and new.source = 'manual' and (select auth.uid()) is not null
    and (new.value, new.measured_on, new.measured_at) is distinct from (old.value, old.measured_on, old.measured_at) then
    new.edited_by := (select auth.uid());
    new.edited_by_role := case when (select auth.uid()) = new.client_id then 'client' else 'coach' end;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke execute on function public.body_metrics_before_write() from public, anon, authenticated;

-- 3. Policies ------------------------------------------------------------------------------------------------------------

-- Change: the coach changes every typed value of a current client of the workspace; the client changes their own
-- entries (typed, and Apple Health ones when a re-sync brings a changed sample).
drop policy body_metrics_update on public.body_metrics;
create policy body_metrics_update on public.body_metrics for update to authenticated
  using ((source = 'manual' and workspace_id = any ((select public.my_coach_workspaces())::uuid[])
      and public.is_client_in(workspace_id, client_id))
    or (entered_by_role = 'client' and client_id = (select auth.uid())
      and workspace_id = any ((select public.my_client_workspaces())::uuid[])))
  with check ((source = 'manual' and workspace_id = any ((select public.my_coach_workspaces())::uuid[])
      and public.is_client_in(workspace_id, client_id))
    or (entered_by_role = 'client' and client_id = (select auth.uid())
      and workspace_id = any ((select public.my_client_workspaces())::uuid[])));

-- Delete: the coach deletes every value of the workspace (also a removed client's, and Apple Health imports); the
-- client deletes their own entries.
drop policy body_metrics_delete on public.body_metrics;
create policy body_metrics_delete on public.body_metrics for delete to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or (entered_by_role = 'client' and client_id = (select auth.uid())
      and workspace_id = any ((select public.my_client_workspaces())::uuid[])));
