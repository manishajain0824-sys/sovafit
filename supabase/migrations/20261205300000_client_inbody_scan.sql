-- Clients add their own InBody scan from the app; a coach's task can be an InBody scan task (2026-12-05).
--
-- Owner feedback 5 Dec: "On the client end it's very hard to find where to put my InBody scan" and "It's easy to mark a
-- task done, but not to fill out the actual thing." The client app gets the coach's scan form (the same measures, units
-- and ranges: packages/shared/src/body/scan-form.ts), and a task of kind 'inbody_scan' opens it; saving completes it.
-- No printout photo from clients (owner, 5 Dec): no storage change, the scan-attachments policies stay as they are.
--
-- 1. client_tasks.kind: 'general' (a to-do the client ticks) or 'inbody_scan'. The coach sets it (column grants as for
--    the other task fields; the existing coach-only insert/update policies apply). Existing tasks become 'general',
--    except those titled exactly "InBody scan" / "InBody", which become 'inbody_scan' (one-time update below).
-- 2. save_body_measurement (as in 20261203100000_custom_metric_scope.sql) with these changes, client side only:
--    * a client may save any InBody field (the built-in keys), not just weight. Custom measures are not part of a scan
--      (owner, 5 Dec): a client's custom key is refused (42501); the coach's edit of an old scan keeps its custom values. A row is still the client's own: source 'client', client_id = caller,
--      entered_by = caller, only while a current client (is_client_in; a paused, locked-out client is refused by it and
--      by the billing_client_lock trigger on body_measurements). Still no printout from a client (42501);
--    * for everyone: a client-made custom metric (custom_metrics.created_by_role 'client') takes no new value on a scan;
--      one already on the scan passes through an edit and is never removed by being left out (PR #214's metrics);
--    * a client's scan (any value besides weight) is never changed by the client: the same id sent again with the same
--      date and values (a retry) returns it unchanged; anything else is 42501 "Add a new scan instead." A weigh-in
--      can't be turned into a scan by an edit either. Weigh-ins are edited as before;
--    * at most 3 new scans per client per UTC day (private.rate_take, 20261128200000_rate_limits.sql): PT429 'scan_limit';
--    * optional task_id (+ task_occurred_on for a repeating task's occurrence): only the client, only their own InBody
--      scan task (kind 'inbody_scan') in that workspace (42501 otherwise); the task is completed in the same transaction
--      (client_task_completions' fill trigger checks the occurrence; an existing completion is kept). This is a
--      convenience, not a guard: a client may still complete their own task directly (the existing
--      client_task_completions insert policy, "Mark done" in the app), so completing it never proves a scan was saved.
--    Coach behaviour is unchanged.
-- 3. metric_entries (as in 20261128110000_metric_layouts.sql): a client's scan counts as an InBody scan (source 'inbody_scan') like a coach's, so the client's
--    Metrics show it as a scan (no Edit there) and the coach's Metrics label it the same way. A client's weigh-in stays
--    'manual'. Same columns as before.
-- 4. The InBody results-sheet measures (owner, 5 Dec: the scan form shows only values printed on the InBody sheet):
--    body fat mass, total body water, InBody score and segmental lean mass (arms, trunk, legs) join the
--    seven built-in keys. Mass values are stored in kg. Same keys and ranges as METRICS in
--    packages/shared/src/body/metrics.ts. Custom measures keep working on scans that already have them.
-- 5. scan_field_settings: which InBody fields the workspace's scan form shows (owner, 5 Dec: "I don't use all of them but
--    I want to be able to pick"). One row per workspace; no row = the default seven (DEFAULT_SCAN_FIELDS in
--    packages/shared/src/body/scan-form.ts). It applies to the coach's form on the website and the client's in the app.
--    A field that is off is only hidden from the form: old scans keep and show their values.
--    Access: coaches of the workspace (owner and staff, two-step as everywhere) insert and update it; every member of the
--    workspace (its clients too) reads it; nobody deletes it (choose the fields again instead); nothing for anon.
-- Reads are unchanged: body_measurements_select already lets a client read their own rows and the coach every row.
-- Deleting is unchanged: the coach deletes any scan; a client may delete rows they entered themselves.
-- Delete-account cleanup is unchanged (rows cascade with the user; there are no client files).

set local lock_timeout = '5s';

-- 1. Task kinds -----------------------------------------------------------------------------------------------------------

alter table public.client_tasks
  add column kind text not null default 'general' check (kind in ('general', 'inbody_scan'));
grant insert (kind), update (kind) on public.client_tasks to authenticated;

-- Tasks sent before task types existed whose whole title is "InBody scan" (or "InBody") were meant as scan tasks: they
-- become one, once. Any other to-do keeps its tick (the app decides by kind alone). Runs as the migration role with no
-- signed-in user: billing_pause_guard lets it through (no auth.uid()), client_tasks_touch sets updated_at.
update public.client_tasks set kind = 'inbody_scan'
where kind = 'general' and lower(trim(title)) in ('inbody scan', 'inbody');

-- 4 (first, the function below uses the keys). New built-in keys ------------------------------------------------------

alter table public.body_measurement_values drop constraint body_measurement_values_metric_key_check;
alter table public.body_measurement_values add constraint body_measurement_values_metric_key_check check (metric_key ~
  '^(weight_kg|body_fat_pct|smm_kg|lbm_kg|bmi|visceral_fat|bmr_kcal|bfm_kg|tbw_kg|inbody_score|seg_lean_ra_kg|seg_lean_la_kg|seg_lean_trunk_kg|seg_lean_rl_kg|seg_lean_ll_kg|custom:[0-9a-f-]{36})$')
  not valid;
alter table public.body_measurement_values validate constraint body_measurement_values_metric_key_check;

-- 2. save_body_measurement ------------------------------------------------------------------------------------------------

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
  v_new_scan boolean;
  v_row_scan boolean := false;
  v_task uuid;
  v_task_on date;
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

  -- A scan: any value besides weight. A weigh-in: weight alone.
  v_new_scan := exists (select 1 from jsonb_object_keys(v_vals) k where k <> 'weight_kg');

  -- The task the client's scan answers (an InBody scan task on Today): only the client themself, only their own task.
  if p ? 'task_id' and jsonb_typeof(p -> 'task_id') <> 'null' then
    if v_is_coach or v_uid <> v_client then
      raise exception 'Only the client completes their task with a scan.' using errcode = '42501';
    end if;
    begin
      v_task := (p ->> 'task_id')::uuid;
      v_task_on := (p ->> 'task_occurred_on')::date;
    exception when others then
      raise exception 'Measurement is not valid.' using errcode = '22023';
    end;
    if not exists (select 1 from public.client_tasks t
                   where t.id = v_task and t.workspace_id = v_ws and t.client_id = v_client
                     and t.kind = 'inbody_scan') then
      raise exception 'task not found' using errcode = '42501';
    end if;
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
    v_row_scan := exists (select 1 from public.body_measurement_values x
                          where x.measurement_id = v_id and x.metric_key <> 'weight_kg');
    if not v_is_coach and (v_row_scan or v_new_scan) then
      -- A client's scan is never changed by the client (the coach deletes a wrong one). The same scan sent again (a
      -- retry after a dropped connection) is a no-op that still completes the task.
      if v_row_scan and v_row.measured_on = v_on and v_row.attachment_path is null and not v_set_attach
         and (select coalesce(jsonb_object_agg(x.metric_key, x.value), '{}'::jsonb)
              from public.body_measurement_values x where x.measurement_id = v_id)
           = (select coalesce(jsonb_object_agg(e.key, (e.value #>> '{}')::numeric), '{}'::jsonb)
              from jsonb_each(v_vals) e where jsonb_typeof(e.value) = 'number') then
        if v_task is not null then
          insert into public.client_task_completions (task_id, occurred_on) values (v_task, v_task_on)
          on conflict on constraint client_task_completions_once do nothing;
        end if;
        return v_id;
      end if;
      raise exception 'Add a new scan instead.' using errcode = '42501';
    end if;
  end if;

  for v_key, v_val in select * from jsonb_each(v_vals) loop
    if jsonb_typeof(v_val) <> 'number' then
      raise exception 'Each value must be a number.' using errcode = '23514';
    end if;
    v_num := (v_val #>> '{}')::numeric;

    if v_key like 'custom:%' then
      if not v_is_coach then
        raise exception 'Custom measures are not part of a scan.' using errcode = '42501';
      end if;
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
      -- A metric a client made for themself (created_by_role 'client', 20261203100000) lives on Metrics, not on scans:
      -- no new value for it on a scan from anyone; a value already on this scan passes through (and is kept below).
      if v_cm.created_by_role = 'client' and not exists (
        select 1 from public.body_measurement_values x where x.measurement_id = v_id and x.metric_key = v_key) then
        raise exception 'A client''s own metric is not part of a scan.' using errcode = '23514';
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
        ('bmi', 10, 80), ('visceral_fat', 1, 20), ('bmr_kcal', 500, 5000),
        ('bfm_kg', 1, 250), ('tbw_kg', 10, 150), ('inbody_score', 0, 100),
        ('seg_lean_ra_kg', 0.3, 20), ('seg_lean_la_kg', 0.3, 20), ('seg_lean_trunk_kg', 5, 80),
        ('seg_lean_rl_kg', 1, 40), ('seg_lean_ll_kg', 1, 40)
      ) as r(k, lo, hi) where r.k = v_key;
      if v_min is null then
        raise exception 'Unknown measure %.', v_key using errcode = '23514';
      end if;
    end if;

    if v_num < v_min or v_num > v_max then
      raise exception '% must be between % and %.', v_key, v_min, v_max using errcode = '23514';
    end if;
  end loop;

  -- At most 3 new scans per client per day (UTC); weigh-ins are not counted.
  if v_row.id is null and not v_is_coach and v_new_scan
     and not private.rate_take('client_scan:' || v_uid::text, interval '1 day', 3) then
    raise exception 'scan_limit' using errcode = 'PT429', detail = 'At most 3 InBody scans a day.';
  end if;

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

  -- Values left out are removed, except a client-made metric's (never on the form, so never removed by omission).
  delete from public.body_measurement_values x
  where x.measurement_id = v_id and not (v_vals ? x.metric_key)
    and not exists (select 1 from public.custom_metrics c
                    where x.metric_key = 'custom:' || c.id::text and c.created_by_role = 'client');
  insert into public.body_measurement_values (measurement_id, metric_key, value)
  select v_id, e.key, (e.value #>> '{}')::numeric from jsonb_each(v_vals) e
  on conflict (measurement_id, metric_key) do update set value = excluded.value;

  -- Its task is done with it (the completion trigger checks the occurrence; already done stays done).
  if v_task is not null then
    insert into public.client_task_completions (task_id, occurred_on) values (v_task, v_task_on)
    on conflict on constraint client_task_completions_once do nothing;
  end if;

  return v_id;
end;
$$;
revoke execute on function public.save_body_measurement(jsonb) from public, anon;
grant execute on function public.save_body_measurement(jsonb) to authenticated;

-- 3. metric_entries: a scan is a scan whoever entered it -----------------------------------------------------------------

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
    case when m.attachment_path is not null or exists (
      select 1 from public.body_measurement_values o where o.measurement_id = m.id and o.metric_key <> 'weight_kg')
      then 'inbody_scan' else 'manual' end,
    m.source,
    m.entered_by,
    null::text,
    m.created_at
  from public.body_measurements m
  join public.body_measurement_values v on v.measurement_id = m.id
  where v.metric_key in ('weight_kg', 'body_fat_pct', 'smm_kg') or v.metric_key like 'custom:%';


-- 5. scan_field_settings ---------------------------------------------------------------------------------------------------

create table public.scan_field_settings (
  workspace_id uuid primary key references public.workspaces on delete cascade,
  fields text[] not null check (
    cardinality(fields) between 1 and 15
    and fields <@ array['weight_kg', 'body_fat_pct', 'smm_kg', 'bfm_kg', 'lbm_kg', 'tbw_kg', 'bmi', 'visceral_fat',
      'bmr_kcal', 'inbody_score', 'seg_lean_ra_kg', 'seg_lean_la_kg', 'seg_lean_trunk_kg', 'seg_lean_rl_kg',
      'seg_lean_ll_kg']::text[]),
  updated_by uuid default auth.uid() references auth.users on delete set null,
  updated_at timestamptz not null default now()
);
create index scan_field_settings_updated_by_idx on public.scan_field_settings (updated_by);

create trigger scan_field_settings_touch before update on public.scan_field_settings
  for each row execute function public.touch_updated_at();

-- Who changed it last is the signed-in caller (the column is not writable by them: see the grants below).
create function private.scan_field_settings_by() returns trigger
language plpgsql set search_path = '' as $$
begin
  if auth.uid() is not null then
    new.updated_by := auth.uid();
  end if;
  return new;
end;
$$;
revoke execute on function private.scan_field_settings_by() from public, anon, authenticated, service_role;
create trigger scan_field_settings_by before insert or update on public.scan_field_settings
  for each row execute function private.scan_field_settings_by();

revoke all on table public.scan_field_settings from anon, authenticated, service_role;
grant select on public.scan_field_settings to authenticated;
grant insert (workspace_id, fields), update (fields) on public.scan_field_settings to authenticated;
grant select, insert, update, delete on public.scan_field_settings to service_role;

alter table public.scan_field_settings enable row level security;

create policy scan_field_settings_select on public.scan_field_settings for select to authenticated
  using (workspace_id = any ((select public.my_workspaces())::uuid[]));
create policy scan_field_settings_insert on public.scan_field_settings for insert to authenticated
  with check (workspace_id = any ((select public.my_coach_workspaces())::uuid[]));
create policy scan_field_settings_update on public.scan_field_settings for update to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[]))
  with check (workspace_id = any ((select public.my_coach_workspaces())::uuid[]));

-- The coach two-step rule, as on every workspace table (20261121010000_coach_db_enforcement.sql).
create policy coach_two_step on public.scan_field_settings as restrictive for all to authenticated
  using (workspace_id is null or workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id is null or workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));
