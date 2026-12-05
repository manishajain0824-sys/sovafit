-- Client metrics, part 4: the client customizes their Metrics; the coach picks which metrics are required (2026-12-05).
--
-- Owner, 5 Dec: "On the client end I want to be able to customize my metrics. The coach side should pick which metrics
-- are required. The rest the client can edit, delete and/or move around."
--
-- 1. client_metric_prefs: one row per client per workspace.
--      tile_order  the client's order of their Metrics rows (and the Log a metric chips). Keys not listed follow, in
--                  the usual order.
--      hidden      rows the client switched off. Their entries stay (nothing is deleted by hiding).
--      required    set by the coach only: these always show and can't be hidden; the client may still move them.
--    A required key is never hidden (constraint): requiring a metric un-hides it, and a hide the client sends for a
--    required metric is dropped (the coach's choice wins, also when the app was out of date).
--    No row = nothing required and the usual order: existing clients see exactly what they saw before (default chosen
--    5 Dec: "required = none" is the least surprising; nothing gets locked until the coach says so).
-- 2. Writes go through three security definer functions only (no insert / update / delete grant on the table):
--      save_my_metric_prefs(ws, order, hidden)        a current client of ws, for themselves; never touches required.
--      set_client_required_metrics(ws, client, keys)  a coach of ws (is_coach_of: secure-session check included), for
--                                                    a current client of ws.
--      set_required_metrics_for_all(ws, keys)         a coach of ws: the same keys for every current client ("Use for
--                                                    all clients"); a one-client metric only goes to its own client.
--    A required key is a built-in metric or an active coach-made custom metric of ws that the client sees (for all
--    clients, or for that client). A client's own metric is never required (they may delete it). Anything else: 23514.
-- 3. delete_my_metric(id): a client deletes a metric they made, with all its entries (body_metrics and any scan value),
--    and it leaves every layout and prefs row. Returns how many entries went. Only the client who made it, while a
--    current client (42501 otherwise, the same answer for an unknown id, so nothing leaks). Coach-made metrics are
--    never deleted here (the coach archives them on the web). The coach's layouts keep their updated_by.
-- 4. Reads: the client reads their own row while a current client; coaches of the workspace read every row. Nobody
--    else (other clients, other workspaces, anon). coach_two_step as on every workspace table.
-- 5. Paused clients: the billing_client_lock trigger guards the table (as metric_layouts); is_client_in refuses a
--    locked-out caller with client_paused; delete_my_metric is also stopped by the guards on custom_metrics and
--    body_metrics.
-- 6. Delete account: client_id cascades (the row goes with the user); updated_by is set null.

set local lock_timeout = '5s';

-- 1. Table ---------------------------------------------------------------------------------------------------------------

create table public.client_metric_prefs (
  workspace_id uuid not null references public.workspaces on delete cascade,
  client_id uuid not null references auth.users on delete cascade,
  tile_order text[] not null default '{}' check (public.metric_layout_keys_valid(tile_order)),
  hidden text[] not null default '{}' check (public.metric_layout_keys_valid(hidden)),
  required text[] not null default '{}' check (public.metric_layout_keys_valid(required)),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid() references auth.users on delete set null,
  primary key (workspace_id, client_id),
  constraint client_metric_prefs_required_shown check (not (hidden && required))
);
create index client_metric_prefs_client_idx on public.client_metric_prefs (client_id);
create index client_metric_prefs_updated_by_idx on public.client_metric_prefs (updated_by);

create function private.client_metric_prefs_before_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce((select auth.uid()), new.updated_by);
  return new;
end;
$$;
revoke execute on function private.client_metric_prefs_before_update() from public, anon, authenticated, service_role;
create trigger client_metric_prefs_before_update before update on public.client_metric_prefs
  for each row execute function private.client_metric_prefs_before_update();

create trigger billing_client_lock before insert or update or delete on public.client_metric_prefs
  for each row execute function private.billing_client_lock_guard();

revoke all on table public.client_metric_prefs from anon, authenticated, service_role;
grant select on public.client_metric_prefs to authenticated;
grant select, insert, update, delete on public.client_metric_prefs to service_role;

alter table public.client_metric_prefs enable row level security;

create policy client_metric_prefs_select on public.client_metric_prefs for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or (client_id = (select auth.uid()) and workspace_id = any ((select public.my_client_workspaces())::uuid[])));
create policy coach_two_step on public.client_metric_prefs as restrictive for all to authenticated
  using (workspace_id is null or workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id is null or workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));

-- Keys of `a` that are not in `b`, in a's order.
create function private.text_array_minus(a text[], b text[]) returns text[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(k order by i), '{}') from unnest(a) with ordinality u(k, i) where not (k = any (coalesce(b, '{}')));
$$;
revoke execute on function private.text_array_minus(text[], text[]) from public, anon, authenticated, service_role;

-- True when `key` may be required for this client: a built-in metric, or an active coach-made custom metric of the
-- workspace for all clients or for this client.
create function private.metric_requirable(p_workspace uuid, p_client uuid, p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_key in ('weight_kg', 'body_fat_pct', 'smm_kg', 'vo2_max', 'waist_cm', 'resting_hr_bpm')
    or (p_key ~ '^custom:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' and exists (
      select 1 from public.custom_metrics c
      where c.id = substr(p_key, 8)::uuid and c.workspace_id = p_workspace and c.created_by_role = 'coach'
        and c.archived_at is null and (c.client_id is null or c.client_id = p_client)));
$$;
revoke execute on function private.metric_requirable(uuid, uuid, text) from public, anon, authenticated, service_role;

-- 2. Writes --------------------------------------------------------------------------------------------------------------

-- The client's own order and hidden rows. Returns the saved row as {"order", "hidden", "required"}.
create function public.save_my_metric_prefs(p_workspace uuid, p_order text[], p_hidden text[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.client_metric_prefs;
begin
  -- is_client_in refuses a locked-out (paused) caller with client_paused.
  if v_uid is null or p_workspace is null or not public.is_client_in(p_workspace, v_uid) then
    raise exception 'You cannot change these metrics.' using errcode = '42501';
  end if;
  if not public.metric_layout_keys_valid(coalesce(p_order, '{}')) or not public.metric_layout_keys_valid(coalesce(p_hidden, '{}')) then
    raise exception 'The metrics are not valid.' using errcode = '23514';
  end if;

  insert into public.client_metric_prefs as p (workspace_id, client_id, tile_order, hidden, updated_by)
  values (p_workspace, v_uid, coalesce(p_order, '{}'), coalesce(p_hidden, '{}'), v_uid)
  on conflict (workspace_id, client_id) do update
    -- A required metric is never hidden: the coach's choice wins over a stale hide.
    set tile_order = excluded.tile_order, hidden = private.text_array_minus(excluded.hidden, p.required)
  returning * into v_row;
  return jsonb_build_object('order', to_jsonb(v_row.tile_order), 'hidden', to_jsonb(v_row.hidden), 'required', to_jsonb(v_row.required));
end;
$$;
revoke execute on function public.save_my_metric_prefs(uuid, text[], text[]) from public, anon;
grant execute on function public.save_my_metric_prefs(uuid, text[], text[]) to authenticated;

-- Writes one client's required keys (already checked) and un-hides them.
create function private.put_required_metrics(p_workspace uuid, p_client uuid, p_required text[]) returns void
language sql security definer set search_path = '' as $$
  insert into public.client_metric_prefs as p (workspace_id, client_id, required, updated_by)
  values (p_workspace, p_client, p_required, (select auth.uid()))
  on conflict (workspace_id, client_id) do update
    set required = excluded.required, hidden = private.text_array_minus(p.hidden, excluded.required);
$$;
revoke execute on function private.put_required_metrics(uuid, uuid, text[]) from public, anon, authenticated, service_role;

create function public.set_client_required_metrics(p_workspace uuid, p_client uuid, p_required text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_key text;
begin
  if p_workspace is null or p_client is null or not public.is_coach_of(p_workspace)
    or not public.is_client_in(p_workspace, p_client) then
    raise exception 'You cannot change this client''s metrics.' using errcode = '42501';
  end if;
  if not public.metric_layout_keys_valid(coalesce(p_required, '{}')) then
    raise exception 'The metrics are not valid.' using errcode = '23514';
  end if;
  foreach v_key in array coalesce(p_required, '{}') loop
    if not private.metric_requirable(p_workspace, p_client, v_key) then
      raise exception 'The metric is not valid.' using errcode = '23514';
    end if;
  end loop;
  perform private.put_required_metrics(p_workspace, p_client, coalesce(p_required, '{}'));
end;
$$;
revoke execute on function public.set_client_required_metrics(uuid, uuid, text[]) from public, anon;
grant execute on function public.set_client_required_metrics(uuid, uuid, text[]) to authenticated;

-- "Use for all clients": every current client of the workspace gets these keys as their required set (each client only
-- the keys they see: a metric made for one client stays required for that client alone). Returns how many clients.
create function public.set_required_metrics_for_all(p_workspace uuid, p_required text[]) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_key text;
  v_count int := 0;
  v_client uuid;
begin
  if p_workspace is null or not public.is_coach_of(p_workspace) then
    raise exception 'You cannot change these metrics.' using errcode = '42501';
  end if;
  if not public.metric_layout_keys_valid(coalesce(p_required, '{}')) then
    raise exception 'The metrics are not valid.' using errcode = '23514';
  end if;
  -- Every key must be one the coach could require for some client: built-in or an active coach-made metric of ws.
  foreach v_key in array coalesce(p_required, '{}') loop
    if not (v_key in ('weight_kg', 'body_fat_pct', 'smm_kg', 'vo2_max', 'waist_cm', 'resting_hr_bpm') or exists (
      select 1 from public.custom_metrics c
      where v_key ~ '^custom:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        and c.id = substr(v_key, 8)::uuid and c.workspace_id = p_workspace and c.created_by_role = 'coach'
        and c.archived_at is null)) then
      raise exception 'The metric is not valid.' using errcode = '23514';
    end if;
  end loop;

  for v_client in
    select m.user_id from public.workspace_members m where m.workspace_id = p_workspace and m.role = 'client' order by m.user_id
  loop
    perform private.put_required_metrics(p_workspace, v_client, coalesce((
      select array_agg(k order by i) from unnest(coalesce(p_required, '{}')) with ordinality u(k, i)
      where private.metric_requirable(p_workspace, v_client, k)), '{}'));
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
revoke execute on function public.set_required_metrics_for_all(uuid, text[]) from public, anon;
grant execute on function public.set_required_metrics_for_all(uuid, text[]) to authenticated;

-- 3. A client deletes their own metric ----------------------------------------------------------------------------------

-- metric_layouts' update trigger stamps the caller as updated_by; during delete_my_metric's cleanup (flag set for that
-- one statement, inside the function) it keeps the coach who last arranged the layout.
create or replace function public.metric_layouts_before_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  if coalesce(current_setting('caltracker.metric_cleanup', true), '') = 'on' then
    new.updated_by := old.updated_by;
  else
    new.updated_by := (select auth.uid());
  end if;
  return new;
end;
$$;
revoke execute on function public.metric_layouts_before_update() from public, anon, authenticated;

create function public.delete_my_metric(p_id uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_cm public.custom_metrics;
  v_key text;
  v_count int := 0;
  v_n int;
begin
  select * into v_cm from public.custom_metrics c where c.id = p_id for update;
  -- Unknown, someone else's, or the coach's: one answer. is_client_in refuses a paused caller with client_paused.
  if v_uid is null or not found or v_cm.created_by_role <> 'client' or v_cm.client_id is distinct from v_uid
    or not public.is_client_in(v_cm.workspace_id, v_uid) then
    raise exception 'You cannot delete this metric.' using errcode = '42501';
  end if;
  v_key := 'custom:' || v_cm.id;

  delete from public.body_metrics b where b.metric_key = v_key and b.workspace_id = v_cm.workspace_id;
  get diagnostics v_count = row_count;
  -- Scan values typed on this metric (a one-client metric only ever takes this client's values).
  delete from public.body_measurement_values v using public.body_measurements m
  where v.measurement_id = m.id and m.workspace_id = v_cm.workspace_id and v.metric_key = v_key;
  get diagnostics v_n = row_count;
  v_count := v_count + v_n;

  -- Taking the key out of the coach's layouts is not the client editing them: keep the coach as their last author.
  perform set_config('caltracker.metric_cleanup', 'on', true);
  update public.metric_layouts l
  set tile_order = array_remove(l.tile_order, v_key), hidden = array_remove(l.hidden, v_key)
  where l.workspace_id = v_cm.workspace_id and (v_key = any (l.tile_order) or v_key = any (l.hidden));
  perform set_config('caltracker.metric_cleanup', '', true);
  update public.client_metric_prefs p
  set tile_order = array_remove(p.tile_order, v_key), hidden = array_remove(p.hidden, v_key),
      required = array_remove(p.required, v_key)
  where p.workspace_id = v_cm.workspace_id and p.client_id = v_uid
    and (v_key = any (p.tile_order) or v_key = any (p.hidden) or v_key = any (p.required));

  delete from public.custom_metrics c where c.id = v_cm.id;
  return v_count;
end;
$$;
revoke execute on function public.delete_my_metric(uuid) from public, anon;
grant execute on function public.delete_my_metric(uuid) to authenticated;
