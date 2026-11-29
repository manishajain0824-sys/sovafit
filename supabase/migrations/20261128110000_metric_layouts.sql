-- Metrics tab: the coach chooses which tiles show and in what order, and adds his own metrics (2026-11-28, coach
-- feedback).
--
-- 1. custom_metrics (from 20261106006000_body_scans.sql, already used by the InBody scan form) gets:
--    `decimals` (0-2), so a coach's own metric shows the way he wants ("12", "12.5" or "12.25"); existing ones keep 1.
--    `kind`, what it is measured as: 'length' (stored in cm), 'weight' (stored in kg), 'percent' (0-100) or 'number'
--    (shown with its own unit label). Length and weight are converted to each viewer's units like the built-in
--    metrics. Their unit_label is fixed to the stored unit ('cm', 'kg', '%'), so the client app already installed,
--    which shows unit_label as it is, still reads them right. Existing measures become 'number' with their label.
-- 2. body_metrics also takes custom:<uuid> keys, so the coach can log a custom metric on its own from the Metrics tab.
--    Only the coach logs them (clients only log their weight, as in save_body_measurement). A custom value is always
--    typed in by hand (source 'manual': Apple Health has no such metric), must belong to a custom metric of the same
--    workspace, stay inside that metric's range, and an archived metric takes no new values. The built-in keys and
--    ranges are unchanged. Once a custom metric has values, its kind and unit can't change and its range can only
--    widen, so no value is ever stranded outside it or read in the wrong unit.
-- 3. metric_entries also passes through the custom values of InBody scans, so a custom measure the coach typed on the
--    scan form shows on its Metrics tile too. Installed client apps drop rows with a key they don't know
--    (toMetricEntry in packages/shared), so they keep working.
-- 4. metric_layouts: the tile order and the hidden tiles. One row per workspace with client_id null (the coach's
--    default for every client) and at most one per client (that client's own layout, which wins over the default).
--    No row at all means the standard six tiles in their usual order.
--
-- Access (metric_layouts)
--   coaches of the workspace  read, save and delete both kinds of row (is_coach_of, which includes the secure-session
--                             check); a client's own row only for a current client of the workspace.
--   everyone else             nothing: other workspaces, clients (also their own row), anon.
--   Column grants keep workspace_id and client_id fixed after insert; save_metric_layout does the insert-or-update.

-- 1. custom_metrics.decimals and kind ----------------------------------------------------------------------------------

alter table public.custom_metrics
  add column decimals smallint not null default 1 check (decimals between 0 and 2),
  add column kind text not null default 'number' check (kind in ('length', 'weight', 'percent', 'number')),
  add constraint custom_metrics_kind_unit check (case kind
    when 'length' then unit_label = 'cm'
    when 'weight' then unit_label = 'kg'
    when 'percent' then unit_label = '%' and min >= 0 and max <= 100
    else true
  end);
grant insert (decimals, kind), update (decimals, kind) on public.custom_metrics to authenticated;

-- 2. body_metrics: custom keys -----------------------------------------------------------------------------------------

alter table public.body_metrics drop constraint body_metrics_metric_key_check;
alter table public.body_metrics add constraint body_metrics_metric_key_check check (
  metric_key in ('weight_kg', 'body_fat_pct', 'smm_kg', 'vo2_max', 'waist_cm', 'resting_hr_bpm')
  or metric_key ~ '^custom:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$');
-- body_metrics_value_range has no branch for custom keys (its case gives null, which passes): the trigger below
-- checks them against the metric's own range.
alter table public.body_metrics add constraint body_metrics_custom_manual check (
  metric_key not like 'custom:%' or source = 'manual');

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
    -- Clients only log their weight (save_body_measurement); custom metrics are the coach's.
    if new.entered_by_role <> 'coach' then
      raise exception 'Only the coach logs this metric.' using errcode = '42501';
    end if;
    -- The format first, so a malformed key is a check failure (23514) and not a failed uuid cast.
    if new.metric_key !~ '^custom:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'The metric is not valid.' using errcode = '23514';
    end if;
    -- Read as the caller: RLS lets members of the workspace see its custom metrics, and the workspace must match the
    -- row's own, so a metric of another workspace is never accepted.
    select * into v_cm from public.custom_metrics c
    where c.id = substr(new.metric_key, 8)::uuid and c.workspace_id = new.workspace_id;
    if not found then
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
  new.updated_at := now();
  return new;
end;
$$;
revoke execute on function public.body_metrics_before_write() from public, anon, authenticated;

-- A custom metric with values: its kind and unit stay, and its range may widen but never narrow past a value already logged
-- (in body_metrics or on a scan). Security definer, so every value counts, whoever can see it.
create function private.custom_metrics_keep_values() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_key text := 'custom:' || old.id;
begin
  if (new.unit_label is distinct from old.unit_label or new.kind is distinct from old.kind) and (
    exists (select 1 from public.body_metrics b where b.metric_key = v_key)
    or exists (select 1 from public.body_measurement_values v where v.metric_key = v_key)) then
    raise exception 'This metric already has values, so what it is measured in can''t change.' using errcode = '23514';
  end if;
  if (new.min > old.min or new.max < old.max) and (
    exists (select 1 from public.body_metrics b where b.metric_key = v_key and (b.value < new.min or b.value > new.max))
    or exists (select 1 from public.body_measurement_values v
      where v.metric_key = v_key and (v.value < new.min or v.value > new.max))) then
    raise exception 'Some values are outside the new range.' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke execute on function private.custom_metrics_keep_values() from public, anon, authenticated, service_role;
create trigger custom_metrics_keep_values before update of unit_label, kind, min, max on public.custom_metrics
  for each row execute function private.custom_metrics_keep_values();

-- 3. metric_entries: custom values of scans ----------------------------------------------------------------------------

create or replace view public.metric_entries with (security_invoker = true) as
  select
    'body_metrics'::text as origin,
    b.id,
    b.workspace_id,
    b.client_id,
    b.metric_key,
    b.value,
    b.measured_on,
    b.measured_at,
    b.source,
    b.entered_by_role,
    b.entered_by,
    b.external_id,
    b.created_at
  from public.body_metrics b
  union all
  select
    'body_measurements'::text,
    m.id,
    m.workspace_id,
    m.client_id,
    v.metric_key,
    v.value,
    m.measured_on,
    null::timestamptz,
    case when m.source = 'coach' and (m.attachment_path is not null or exists (
      select 1 from public.body_measurement_values o where o.measurement_id = m.id and o.metric_key <> 'weight_kg'))
      then 'inbody_scan' else 'manual' end,
    m.source,
    m.entered_by,
    null::text,
    m.created_at
  from public.body_measurements m
  join public.body_measurement_values v on v.measurement_id = m.id
  where v.metric_key in ('weight_kg', 'body_fat_pct', 'smm_kg') or v.metric_key like 'custom:%';

-- 4. metric_layouts ----------------------------------------------------------------------------------------------------

-- True when every key is a Metrics tile key (a built-in one or custom:<uuid>), none is repeated, and there are at
-- most 100. Immutable, so it can sit in a check constraint.
create function public.metric_layout_keys_valid(p_keys text[]) returns boolean
language sql immutable set search_path = '' as $$
  select p_keys is not null and cardinality(p_keys) <= 100
    and not exists (
      select 1 from unnest(p_keys) k
      where k is null or not (k in ('weight_kg', 'body_fat_pct', 'smm_kg', 'vo2_max', 'waist_cm', 'resting_hr_bpm')
        or k ~ '^custom:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'))
    and (select count(distinct k) from unnest(p_keys) k) = cardinality(p_keys);
$$;
grant execute on function public.metric_layout_keys_valid(text[]) to authenticated, service_role;

create table public.metric_layouts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces on delete cascade,
  -- null: the coach's default for every client of the workspace. Otherwise that client's own layout.
  client_id uuid references auth.users on delete cascade,
  -- Tiles in the order shown. Built-in tiles not listed show after these; custom ones not listed stay hidden.
  tile_order text[] not null default '{}' check (public.metric_layout_keys_valid(tile_order)),
  hidden text[] not null default '{}' check (public.metric_layout_keys_valid(hidden)),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid() references auth.users on delete set null,
  constraint metric_layouts_one_per_client unique nulls not distinct (workspace_id, client_id)
);
create index metric_layouts_client_idx on public.metric_layouts (client_id);
create index metric_layouts_updated_by_idx on public.metric_layouts (updated_by);

create function public.metric_layouts_before_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := (select auth.uid());
  return new;
end;
$$;
revoke execute on function public.metric_layouts_before_update() from public, anon, authenticated;
create trigger metric_layouts_before_update before update on public.metric_layouts
  for each row execute function public.metric_layouts_before_update();

revoke all on table public.metric_layouts from anon, authenticated, service_role;
grant select, delete on public.metric_layouts to authenticated;
grant insert (workspace_id, client_id, tile_order, hidden) on public.metric_layouts to authenticated;
grant update (tile_order, hidden) on public.metric_layouts to authenticated;
grant select, insert, update, delete on public.metric_layouts to service_role;

alter table public.metric_layouts enable row level security;

create policy metric_layouts_select on public.metric_layouts for select to authenticated
  using (public.is_coach_of(workspace_id));
create policy metric_layouts_insert on public.metric_layouts for insert to authenticated
  with check (public.is_coach_of(workspace_id)
    and (client_id is null or public.is_client_in(workspace_id, client_id)));
create policy metric_layouts_update on public.metric_layouts for update to authenticated
  using (public.is_coach_of(workspace_id))
  with check (public.is_coach_of(workspace_id)
    and (client_id is null or public.is_client_in(workspace_id, client_id)));
create policy metric_layouts_delete on public.metric_layouts for delete to authenticated
  using (public.is_coach_of(workspace_id));
-- Coach two-step (20261121010000_coach_db_enforcement.sql), like every other table with a workspace_id.
create policy coach_two_step on public.metric_layouts as restrictive for all to authenticated
  using (workspace_id is null or workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id is null or workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));

-- Save a layout in one call: the default (p_client left out or null) or one client's own. Adds the row or replaces its order and
-- hidden tiles. Security invoker: the policies and column grants above decide (42501 for anyone but a coach of the
-- workspace, or for a user who is not a current client of it).
create function public.save_metric_layout(p_workspace uuid, p_order text[], p_hidden text[], p_client uuid default null)
returns void
language sql security invoker set search_path = '' as $$
  insert into public.metric_layouts (workspace_id, client_id, tile_order, hidden)
  values (p_workspace, p_client, coalesce(p_order, '{}'), coalesce(p_hidden, '{}'))
  on conflict (workspace_id, client_id) do update
    set tile_order = excluded.tile_order, hidden = excluded.hidden;
$$;
revoke execute on function public.save_metric_layout(uuid, text[], text[], uuid) from public, anon;
grant execute on function public.save_metric_layout(uuid, text[], text[], uuid) to authenticated, service_role;
