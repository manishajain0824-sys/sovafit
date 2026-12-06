-- Client metrics, part 1: a custom metric is for every client of the workspace, or for one client (2026-12-02).
--
-- 1. custom_metrics gets:
--    client_id        null = all clients of the workspace; otherwise only that client's Metrics.
--    created_by_role  'coach' or 'client', set by the trigger below (never by the caller). A client-made metric is
--                     always one-client (custom_metrics_client_made_scoped).
--    created_by       who added it (the trigger sets it from auth.uid()).
--    client_id is written on insert only; widening a one-client metric to all clients goes through a later RPC.
-- 2. Names: an active metric's name (ignoring case) may not match another active metric that the same client would
--    see: an all-client metric clashes with every active metric of the workspace, a one-client metric with the
--    all-client ones and that client's own. Two clients may each have their own "Hips". Archived names are free
--    again (a client who removes "Hips" can add "Hips" again); un-archiving re-checks. The unique index covers the
--    same scope; the trigger covers the cross-scope cases, serialised per workspace by an advisory lock.
-- 3. Access
--    coaches of the workspace  read every metric, add all-client or one-client metrics (for a current client), and
--                              rename / archive any of them.
--    a client                  reads the all-client metrics and the ones for them; adds metrics for themselves only;
--                              renames / archives only the metrics they added themselves (nothing else changes).
--    everyone else             nothing (other workspaces, other clients, anon).
-- 4. The billing lock-out guard (20261130600000) now covers custom_metrics: a paused client adds nothing.
-- 5. save_body_measurement refuses a one-client metric on another client's scan (23514).

set local lock_timeout = '5s';

-- 1. Columns ------------------------------------------------------------------------------------------------------------

alter table public.custom_metrics
  add column client_id uuid references auth.users on delete cascade,
  add column created_by_role text not null default 'coach' check (created_by_role in ('coach', 'client')),
  add column created_by uuid default auth.uid() references auth.users on delete set null,
  add constraint custom_metrics_client_made_scoped check (created_by_role <> 'client' or client_id is not null);

create index custom_metrics_client_idx on public.custom_metrics (client_id);
create index custom_metrics_created_by_idx on public.custom_metrics (created_by);
-- The name index below is partial, so workspace_id (the foreign key, and every policy's filter) gets its own.
create index custom_metrics_workspace_idx on public.custom_metrics (workspace_id);

grant insert (client_id) on public.custom_metrics to authenticated;

-- 2. Names ---------------------------------------------------------------------------------------------------------------

drop index public.custom_metrics_name_idx;
create unique index custom_metrics_name_idx on public.custom_metrics (workspace_id, client_id, lower(name))
  nulls not distinct where archived_at is null;

-- Sets who added the metric, keeps a client's edits to name and archived_at, and refuses a name clash within what one
-- client sees. Security definer so it sees every metric of the workspace (other clients' ones too). The name check only
-- runs for a caller who may write the row (or the system), so nobody learns names they can't see from the error: RLS
-- refuses the rest with 42501.
create function private.custom_metrics_before_write() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_is_coach boolean := v_uid is not null
    and new.workspace_id = any ((select public.my_coach_workspaces())::uuid[]);
begin
  if tg_op = 'INSERT' then
    if v_uid is not null then
      new.created_by := v_uid;
      new.created_by_role := case when v_is_coach then 'coach' else 'client' end;
    end if;
  else
    -- created_by is left alone: nobody may update it (no grant), and deleting its user sets it to null (on delete
    -- set null runs as an update, which this trigger must not undo).
    new.created_by_role := old.created_by_role;
    -- A client only renames or removes (archives) their own metric: every other column stays as it is.
    if v_uid is not null and not v_is_coach
      and to_jsonb(new) - 'name' - 'archived_at' - 'created_by'
        is distinct from to_jsonb(old) - 'name' - 'archived_at' - 'created_by' then
      raise exception 'You can only rename or remove this metric.' using errcode = '42501';
    end if;
    -- Nothing that decides a name clash changed.
    if new.name = old.name and new.client_id is not distinct from old.client_id
      and (new.archived_at is null) = (old.archived_at is null) then
      return new;
    end if;
  end if;

  if new.archived_at is not null then
    return new;
  end if;
  -- Only for a caller who may write this row; RLS refuses the rest (42501) without a name check.
  if v_uid is not null and not v_is_coach
    and not coalesce(new.client_id = v_uid
      and new.workspace_id = any ((select public.my_client_workspaces())::uuid[]), false) then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(new.workspace_id::text, 42));
  if exists (
    select 1 from public.custom_metrics c
    where c.workspace_id = new.workspace_id
      and c.id <> new.id
      and c.archived_at is null
      and lower(c.name) = lower(new.name)
      and (c.client_id is null
        or c.client_id = new.client_id
        -- An all-client metric clashes with a one-client one only while that client is still in the workspace: a
        -- client who left sees neither, so their old metrics never block a name.
        or (new.client_id is null and exists (
          select 1 from public.workspace_members m
          where m.workspace_id = new.workspace_id and m.user_id = c.client_id and m.role = 'client')))
  ) then
    raise exception 'A metric with this name already exists.' using errcode = '23505';
  end if;
  return new;
end;
$$;
revoke execute on function private.custom_metrics_before_write() from public, anon, authenticated, service_role;
create trigger custom_metrics_before_write before insert or update on public.custom_metrics
  for each row execute function private.custom_metrics_before_write();

-- 3. Policies ------------------------------------------------------------------------------------------------------------

drop policy custom_metrics_select on public.custom_metrics;
drop policy custom_metrics_insert on public.custom_metrics;
drop policy custom_metrics_update on public.custom_metrics;

create policy custom_metrics_select on public.custom_metrics for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or (workspace_id = any ((select public.my_client_workspaces())::uuid[])
      and (client_id is null or client_id = (select auth.uid()))));

-- created_by_role is already set by the trigger (BEFORE ROW triggers run before the WITH CHECK).
create policy custom_metrics_insert on public.custom_metrics for insert to authenticated
  with check ((created_by_role = 'coach'
      and workspace_id = any ((select public.my_coach_workspaces())::uuid[])
      and (client_id is null or public.is_client_in(workspace_id, client_id)))
    or (created_by_role = 'client'
      and client_id = (select auth.uid())
      and workspace_id = any ((select public.my_client_workspaces())::uuid[])));

create policy custom_metrics_update on public.custom_metrics for update to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or (created_by_role = 'client' and client_id = (select auth.uid())
      and workspace_id = any ((select public.my_client_workspaces())::uuid[])))
  with check (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or (created_by_role = 'client' and client_id = (select auth.uid())
      and workspace_id = any ((select public.my_client_workspaces())::uuid[])));

-- 4. Billing lock-out ----------------------------------------------------------------------------------------------------

create trigger billing_client_lock before insert or update or delete on public.custom_metrics
  for each row execute function private.billing_client_lock_guard();

-- 5. save_body_measurement: as in 20261106006000_body_scans.sql, plus the one-client check on custom metrics -----------

create or replace function public.save_body_measurement(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_ws uuid;
  v_client uuid;
  v_id uuid;
  v_on date;
  v_is_coach boolean;
  v_row public.body_measurements;
  v_attach text;
  v_set_attach boolean := false;
  v_vals jsonb;
  v_key text;
  v_val jsonb;
  v_num numeric;
  v_min numeric;
  v_max numeric;
  v_cm public.custom_metrics;
begin
  if v_uid is null then
    raise exception 'Sign in to save a measurement.' using errcode = '42501';
  end if;
  if jsonb_typeof(p) is distinct from 'object' then
    raise exception 'Measurement is not valid.' using errcode = '22023';
  end if;

  begin
    v_ws := (p ->> 'workspace_id')::uuid;
    v_client := (p ->> 'client_id')::uuid;
    v_id := coalesce((p ->> 'id')::uuid, gen_random_uuid());
    v_on := (p ->> 'measured_on')::date;
  exception when others then
    raise exception 'Measurement is not valid.' using errcode = '22023';
  end;
  if v_ws is null or v_client is null or v_on is null then
    raise exception 'Measurement is not valid.' using errcode = '22023';
  end if;

  v_is_coach := public.is_coach_of(v_ws);
  if not (v_is_coach or v_uid = v_client) or not public.is_client_in(v_ws, v_client) then
    raise exception 'You cannot save measurements for this client.' using errcode = '42501';
  end if;

  if v_on > (now() at time zone 'utc')::date + 1 or v_on < date '2000-01-01' then
    raise exception 'The date is not valid.' using errcode = '23514';
  end if;

  v_vals := p -> 'values';
  if jsonb_typeof(v_vals) is distinct from 'object' or v_vals = '{}'::jsonb then
    raise exception 'Enter at least one value.' using errcode = '23514';
  end if;

  if p ? 'attachment_path' then
    v_set_attach := true;
    if not v_is_coach then
      raise exception 'Only the coach can attach a printout.' using errcode = '42501';
    end if;
    v_attach := case when jsonb_typeof(p -> 'attachment_path') = 'null' then null else p ->> 'attachment_path' end;
    if v_attach is not null and v_attach not like v_ws::text || '/' || v_client::text || '/%' then
      raise exception 'The printout does not belong to this client.' using errcode = '23514';
    end if;
  end if;

  -- An existing row: lock it, and check the caller may change it.
  select * into v_row from public.body_measurements m where m.id = v_id for update;
  if found then
    if v_row.workspace_id <> v_ws or v_row.client_id <> v_client then
      raise exception 'You cannot save measurements for this client.' using errcode = '42501';
    end if;
    if v_is_coach and v_row.source = 'client' then
      raise exception 'Add a new scan instead.' using errcode = '42501';
    end if;
    if not v_is_coach and (v_row.source <> 'client' or v_row.entered_by is distinct from v_uid) then
      raise exception 'You can only change your own weight entries.' using errcode = '42501';
    end if;
  end if;

  for v_key, v_val in select * from jsonb_each(v_vals) loop
    if jsonb_typeof(v_val) <> 'number' then
      raise exception 'Each value must be a number.' using errcode = '23514';
    end if;
    v_num := (v_val #>> '{}')::numeric;
    if not v_is_coach and v_key <> 'weight_kg' then
      raise exception 'Clients can only log their weight.' using errcode = '42501';
    end if;

    if v_key like 'custom:%' then
      begin
        select * into v_cm from public.custom_metrics c
        where c.id = substr(v_key, 8)::uuid and c.workspace_id = v_ws;
      exception when others then
        v_cm := null;
      end;
      if v_cm.id is null then
        raise exception 'Unknown measure %.', v_key using errcode = '23514';
      end if;
      -- A one-client metric only takes that client's values.
      if v_cm.client_id is not null and v_cm.client_id <> v_client then
        raise exception 'The metric is not valid.' using errcode = '23514';
      end if;
      if v_cm.archived_at is not null and not exists (
        select 1 from public.body_measurement_values x where x.measurement_id = v_id and x.metric_key = v_key) then
        raise exception '% is archived.', v_cm.name using errcode = '23514';
      end if;
      v_min := v_cm.min;
      v_max := v_cm.max;
    else
      select r.lo, r.hi into v_min, v_max from (values
        ('weight_kg', 20, 400), ('body_fat_pct', 2, 75), ('smm_kg', 5, 120), ('lbm_kg', 10, 250),
        ('bmi', 10, 80), ('visceral_fat', 1, 20), ('bmr_kcal', 500, 5000)
      ) as r(k, lo, hi) where r.k = v_key;
      if v_min is null then
        raise exception 'Unknown measure %.', v_key using errcode = '23514';
      end if;
    end if;

    if v_num < v_min or v_num > v_max then
      raise exception '% must be between % and %.', v_key, v_min, v_max using errcode = '23514';
    end if;
  end loop;

  if v_row.id is null then
    insert into public.body_measurements (id, workspace_id, client_id, measured_on, entered_by, source, attachment_path)
    values (v_id, v_ws, v_client, v_on, v_uid, case when v_is_coach then 'coach' else 'client' end,
      case when v_set_attach then v_attach end);
  else
    update public.body_measurements m
    set measured_on = v_on,
        attachment_path = case when v_set_attach then v_attach else m.attachment_path end
    where m.id = v_id;
  end if;

  delete from public.body_measurement_values x
  where x.measurement_id = v_id and not (v_vals ? x.metric_key);
  insert into public.body_measurement_values (measurement_id, metric_key, value)
  select v_id, e.key, (e.value #>> '{}')::numeric from jsonb_each(v_vals) e
  on conflict (measurement_id, metric_key) do update set value = excluded.value;

  return v_id;
end;
$$;
revoke execute on function public.save_body_measurement(jsonb) from public, anon;
grant execute on function public.save_body_measurement(jsonb) to authenticated;
