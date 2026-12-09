-- Health Connect (Android) joins Apple Health as a source of imported Metrics readings (android-plan Phase C2).
-- Additive only: the iPhone app keeps calling sync_apple_health_metrics and writing source 'apple_health', unchanged.
--   1. body_metrics.source may be 'health_connect'. Every rule that applied to Apple Health rows now applies to both
--      device sources: an external id is required, only the client enters them, no InBody muscle mass (smm_kg), and the
--      five daily readings (steps, sleep, respiratory rate, lean body mass, HRV) come only from a device source.
--      Health Connect has no waist circumference type, so a health_connect waist row is refused.
--   2. sync_health_metrics(p_workspace_id, p_source, p_samples): the same import as sync_apple_health_metrics, with the
--      source named by the caller ('apple_health' or 'health_connect'). Security invoker, so RLS decides every row.
-- Nothing else changes: the RLS policies already treat every client-entered row alike, the metric_entries view passes
-- the source through, and coach notifications fire only for manual rows.
-- Constraints are added NOT VALID and then validated, so the table is only briefly locked while existing rows are checked.
set lock_timeout = '5s';

-- 1. body_metrics ------------------------------------------------------------------------------------------------------

alter table public.body_metrics drop constraint body_metrics_source_check;
alter table public.body_metrics add constraint body_metrics_source_check
  check (source in ('manual', 'apple_health', 'health_connect')) not valid;

alter table public.body_metrics drop constraint body_metrics_external_id_needed;
alter table public.body_metrics add constraint body_metrics_external_id_needed
  check ((source in ('apple_health', 'health_connect')) = (external_id is not null)) not valid;

-- Was body_metrics_apple_health_client: a device import is always the client's own.
alter table public.body_metrics drop constraint body_metrics_apple_health_client;
alter table public.body_metrics add constraint body_metrics_device_client
  check (source = 'manual' or entered_by_role = 'client') not valid;

-- Neither Apple Health nor Health Connect brings InBody skeletal muscle mass.
alter table public.body_metrics drop constraint body_metrics_source_allowed;
alter table public.body_metrics add constraint body_metrics_source_allowed
  check (not (source in ('apple_health', 'health_connect') and metric_key = 'smm_kg')) not valid;

-- Was body_metrics_apple_only: the five daily readings exist only as device imports.
alter table public.body_metrics drop constraint body_metrics_apple_only;
alter table public.body_metrics add constraint body_metrics_device_only
  check (metric_key not in ('steps_count', 'sleep_hours', 'resp_rate_bpm', 'lean_mass_kg', 'hrv_ms')
    or source in ('apple_health', 'health_connect')) not valid;

-- Health Connect has no waist circumference.
alter table public.body_metrics add constraint body_metrics_health_connect_keys
  check (not (source = 'health_connect' and metric_key = 'waist_cm')) not valid;

alter table public.body_metrics validate constraint body_metrics_source_check;
alter table public.body_metrics validate constraint body_metrics_external_id_needed;
alter table public.body_metrics validate constraint body_metrics_device_client;
alter table public.body_metrics validate constraint body_metrics_source_allowed;
alter table public.body_metrics validate constraint body_metrics_device_only;
alter table public.body_metrics validate constraint body_metrics_health_connect_keys;

-- 2. sync_health_metrics -----------------------------------------------------------------------------------------------

-- p_samples = [{ external_id, metric_key, value, measured_on 'YYYY-MM-DD', measured_at? }], at most 500 per call.
-- Adds new samples and updates ones already imported (matched by workspace + client + source + external_id), so a
-- re-sync never duplicates. The same external_id twice in one call keeps the later one. Returns how many rows it added
-- or changed. sync_apple_health_metrics stays as it is for the iPhone app.
create function public.sync_health_metrics(p_workspace_id uuid, p_source text, p_samples jsonb) returns integer
language plpgsql security invoker set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_count integer;
begin
  if v_uid is null then
    raise exception 'Sign in to import health readings.' using errcode = '42501';
  end if;
  if p_source is null or p_source not in ('apple_health', 'health_connect') then
    raise exception 'The source is not valid.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_samples) is distinct from 'array' then
    raise exception 'Samples are not valid.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_samples) > 500 then
    raise exception 'Send at most 500 samples at a time.' using errcode = '22023';
  end if;

  insert into public.body_metrics as b
    (workspace_id, client_id, metric_key, value, measured_on, measured_at, source, entered_by_role, entered_by,
     external_id)
  select distinct on (s.external_id) p_workspace_id, v_uid, s.metric_key, s.value, s.measured_on, s.measured_at,
    p_source, 'client', v_uid, s.external_id
  from rows from (jsonb_to_recordset(p_samples)
      as (external_id text, metric_key text, value numeric, measured_on date, measured_at timestamptz))
    with ordinality as s(external_id, metric_key, value, measured_on, measured_at, n)
  order by s.external_id, s.n desc
  on conflict (workspace_id, client_id, source, external_id) do update
    set value = excluded.value, measured_on = excluded.measured_on, measured_at = excluded.measured_at
    where (b.value, b.measured_on, b.measured_at) is distinct from
      (excluded.value, excluded.measured_on, excluded.measured_at);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke execute on function public.sync_health_metrics(uuid, text, jsonb) from public, anon;
grant execute on function public.sync_health_metrics(uuid, text, jsonb) to authenticated;
