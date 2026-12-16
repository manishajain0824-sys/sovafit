-- Apple Health daily readings: steps, sleep, respiratory rate, lean body mass and HRV join body_metrics. They come only
-- from Apple Health (never typed in), one row per metric per day (external_id 'daily:<key>:<date>'), so the 500 MB free
-- plan is not stressed. Lean body mass is Apple's estimate, NOT InBody skeletal muscle mass (smm_kg). Keys and ranges
-- mirror METRIC_CATALOGUE in packages/shared/src/metrics/catalogue.ts.
set lock_timeout = '5s';

-- 1. body_metrics ------------------------------------------------------------------------------------------------------

alter table public.body_metrics drop constraint body_metrics_metric_key_check;
alter table public.body_metrics add constraint body_metrics_metric_key_check check (
  metric_key in ('weight_kg', 'body_fat_pct', 'smm_kg', 'vo2_max', 'waist_cm', 'resting_hr_bpm',
    'steps_count', 'sleep_hours', 'resp_rate_bpm', 'lean_mass_kg', 'hrv_ms')
  or metric_key ~ '^custom:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$');

alter table public.body_metrics drop constraint body_metrics_value_range;
alter table public.body_metrics add constraint body_metrics_value_range check (case metric_key
  when 'weight_kg' then value between 20 and 400
  when 'body_fat_pct' then value between 2 and 75
  when 'smm_kg' then value between 5 and 120
  when 'vo2_max' then value between 10 and 100
  when 'waist_cm' then value between 40 and 250
  when 'resting_hr_bpm' then value between 25 and 220
  when 'steps_count' then value between 0 and 200000
  when 'sleep_hours' then value between 0 and 24
  when 'resp_rate_bpm' then value between 4 and 60
  when 'lean_mass_kg' then value between 10 and 250
  when 'hrv_ms' then value between 1 and 500
end);

-- These five exist only as Apple Health readings.
alter table public.body_metrics add constraint body_metrics_apple_only check (
  metric_key not in ('steps_count', 'sleep_hours', 'resp_rate_bpm', 'lean_mass_kg', 'hrv_ms') or source = 'apple_health');

-- 2. Layouts and client prefs may list the new tiles (the app saves every tile in order) --------------------------------

create or replace function public.metric_layout_keys_valid(p_keys text[]) returns boolean
language sql immutable set search_path = '' as $$
  select p_keys is not null and cardinality(p_keys) <= 100
    and not exists (
      select 1 from unnest(p_keys) k
      where k is null or not (k in ('weight_kg', 'body_fat_pct', 'smm_kg', 'vo2_max', 'waist_cm', 'resting_hr_bpm',
          'steps_count', 'sleep_hours', 'resp_rate_bpm', 'lean_mass_kg', 'hrv_ms')
        or k ~ '^custom:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'))
    and (select count(distinct k) from unnest(p_keys) k) = cardinality(p_keys);
$$;
