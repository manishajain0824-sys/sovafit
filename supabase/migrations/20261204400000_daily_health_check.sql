-- Daily app health check (2026-12-04).
--
-- Once a day pg_cron job `health-check` (06:40 UTC) runs private.health_run(): a handful of cheap counts written as one
-- row per signal into public.health_checks (run_at, check_key, value, baseline, status ok|warn|fail, detail). No
-- personal content, only counts and ids-free numbers. The admin Overview shows the newest run; an admin can run it
-- again on demand (public.admin_run_health_check, at most once a minute). Rows older than 90 days are deleted by the run.
--
-- Signals (thresholds keep a minimum count so ~10 users cannot cause a false alarm):
--   push_devices_fresh   devices updated in 48 h. FAIL: 0 while people signed in in 48 h and devices exist.
--   push_bad_outcomes    share of no_device/failed/expired among push outcomes, 24 h vs the 7 days before.
--                        WARN: >= 10 pushes and share >= max(30%, 2x baseline). FAIL: >= 20 pushes and share >= 90%.
--   app_build            newest build seen on a device updated in 48 h (WARN: below app_config.ios_min_build).
--   active_users_24h     people who signed in or opened the app (device refresh) in 24 h vs the average of earlier runs.
--                        WARN: baseline >= 3 and today under half of it.
--   workouts_24h         completed workouts in 24 h vs the 7-day daily average. WARN: baseline >= 2 and under 40%.
--   workout_revisions    logs touched in 7 days with revision % 1000 > 500 (save loops; a coach take-over or hand-back
--                        adds 1000, so that is ignored). WARN: any (count and max only).
--   uploads_24h / messages_24h / posts_24h / apple_health_24h
--                        counts vs the 7-day daily average. WARN: baseline >= 5 and under 25% of it.
--   db_size / storage_size  share of the Free limits (500 MB database, 1 GB storage). WARN 70%, FAIL 90%.
--   cron_jobs            every active pg_cron job needs a success within 2x its interval (at least 15 minutes).
--                        FAIL: stale, or it has run but never succeeded.
-- There is no server-side trace of client sync failures (they stay on the phone), so none is checked.
--
-- Access: the table has RLS on and no policies and no grants: only the SECURITY DEFINER functions below read it, and
-- they call private.admin_require (admin + two-step session) first.
--
-- pg_cron also keeps every run in cron.job_run_details forever (the push sender alone adds 1,440 rows a day), so the
-- daily run trims it to 7 days (keeping each job's newest success).

set local lock_timeout = '5s';

-- 1. Table and the few indexes the counts need ------------------------------------------------------------------------

create table public.health_checks (
  id bigint generated always as identity primary key,
  run_at timestamptz not null,
  check_key text not null check (char_length(check_key) between 1 and 40),
  value numeric,
  baseline numeric,
  status text not null check (status in ('ok', 'warn', 'fail')),
  detail jsonb not null default '{}',
  manual boolean not null default false, -- started by an admin (Run now): left out of baselines
  unique (run_at, check_key)
);
create index health_checks_key_idx on public.health_checks (check_key, run_at desc);

revoke all on table public.health_checks from public, anon, authenticated, service_role;
alter table public.health_checks enable row level security;

-- Completed workouts by finish time (never changes on a save, so saves stay HOT updates; no index on revision: the daily
-- save-loop scan reads the table once instead); append-only created_at as BRIN (a few kB).
create index workout_logs_finished_idx on public.workout_logs (finished_at) where status = 'completed';
create index messages_created_brin on public.messages using brin (created_at);
create index community_posts_created_brin on public.community_posts using brin (created_at);
create index body_metrics_created_brin on public.body_metrics using brin (created_at);

-- 2. Pure status rules (tested at their thresholds) -------------------------------------------------------------------

-- 'warn' when there is a real baseline (>= p_min) and today is under p_ratio of it.
create function private.health_drop_status(p_value numeric, p_baseline numeric, p_min numeric, p_ratio numeric)
returns text language sql immutable set search_path = '' as $$
  select case when p_baseline is not null and p_baseline >= p_min and p_value < p_baseline * p_ratio
    then 'warn' else 'ok' end;
$$;

-- Percent of a Free limit used: warn at 70, fail at 90.
create function private.health_pct_status(p_pct numeric) returns text
language sql immutable set search_path = '' as $$
  select case when p_pct >= 90 then 'fail' when p_pct >= 70 then 'warn' else 'ok' end;
$$;

-- Bad push outcomes: p_n pushes with an outcome, p_share of them bad, p_base the earlier share.
create function private.health_push_status(p_n integer, p_share numeric, p_base numeric) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_n >= 20 and p_share >= 0.9 then 'fail'
    when p_n >= 10 and p_share >= greatest(0.3, 2 * coalesce(p_base, 0)) then 'warn'
    else 'ok' end;
$$;

-- Minutes between runs, read from the cron expression (the shapes this project uses; anything else counts as a week).
create function private.health_cron_interval(p_schedule text) returns integer
language sql immutable set search_path = '' as $$
  select case
    when p_schedule = '* * * * *' then 1
    when p_schedule ~ '^\*/[0-9]+ \* \* \* \*$' then substring(p_schedule from '^\*/([0-9]+)')::integer
    when p_schedule ~ '^[0-9]+ \* \* \* \*$' then 60
    when p_schedule ~ '^[0-9*/,]+ [0-9*/,]+ \* \* \*$' then 1440
    else 10080 end;
$$;

-- 3. The run -----------------------------------------------------------------------------------------------------------

create function private.health_put(p_run timestamptz, p_key text, p_value numeric, p_baseline numeric, p_status text,
  p_detail jsonb default '{}') returns void
language sql set search_path = '' as $$
  insert into public.health_checks (run_at, check_key, value, baseline, status, detail)
  values (p_run, p_key, p_value, p_baseline, p_status, coalesce(p_detail, '{}'));
$$;

-- Computes every signal, stores them under one run_at, trims old rows, returns run_at. Runs from pg_cron as the
-- migration owner, and from admin_run_health_check.
create function private.health_run(p_manual boolean default false) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  v_run timestamptz := clock_timestamp();
  v_now timestamptz := clock_timestamp();
  v_n numeric;
  v_b numeric;
  v_m numeric;
  v_dev48 integer;
  v_dev_all integer;
  v_active48 integer;
  v_min integer;
  v_bytes bigint;
  v_stale text[];
  v_never text[];
  r record;
begin
  -- push: devices alive
  select count(*) filter (where updated_at >= v_now - interval '48 hours'), count(*)
    into v_dev48, v_dev_all from public.push_devices;
  select count(*) into v_active48 from auth.users where last_sign_in_at >= v_now - interval '48 hours';
  perform private.health_put(v_run, 'push_devices_fresh', v_dev48, v_dev_all,
    case when v_dev48 = 0 and v_dev_all > 0 and v_active48 > 0 then 'fail' else 'ok' end,
    jsonb_build_object('devices_total', v_dev_all, 'signed_in_48h', v_active48));

  -- push: bad outcomes, today vs the 7 days before
  select count(*) filter (where created_at >= v_now - interval '24 hours') as n24,
         count(*) filter (where created_at >= v_now - interval '24 hours' and outcome in ('no_device', 'failed', 'expired')) as bad24,
         count(*) filter (where created_at < v_now - interval '24 hours') as n7,
         count(*) filter (where created_at < v_now - interval '24 hours' and outcome in ('no_device', 'failed', 'expired')) as bad7
    into r
  from public.push_outbox where created_at >= v_now - interval '8 days' and outcome is not null;
  v_n := r.n24; v_m := r.bad24;
  v_b := case when r.n7 > 0 then round(r.bad7::numeric / r.n7, 3) end;
  perform private.health_put(v_run, 'push_bad_outcomes', case when v_n > 0 then round(v_m / v_n, 3) end, v_b,
    private.health_push_status(v_n::integer, case when v_n > 0 then v_m / v_n else 0 end, v_b),
    jsonb_build_object('pushes_24h', v_n, 'bad_24h', v_m, 'pushes_prior_7d', r.n7));

  -- push: newest build
  select max(app_build) filter (where updated_at >= v_now - interval '48 hours'), max(app_build)
    into v_n, v_b from public.push_devices;
  select c.ios_min_build into v_min from public.app_config c limit 1;
  perform private.health_put(v_run, 'app_build', v_n, v_b,
    case when v_n is not null and coalesce(v_min, 0) > 0 and v_n < v_min then 'warn' else 'ok' end,
    jsonb_build_object('min_build', coalesce(v_min, 0), 'newest_ever', v_b));

  -- people active today vs the average of earlier runs (no per-day sign-in history exists)
  select count(*) into v_n from (
    select id from auth.users where last_sign_in_at >= v_now - interval '24 hours'
    union
    select user_id from public.push_devices where updated_at >= v_now - interval '24 hours') u;
  select round(avg(h.value), 2) into v_b from public.health_checks h
  where h.check_key = 'active_users_24h' and not h.manual and h.run_at >= v_now - interval '8 days';
  perform private.health_put(v_run, 'active_users_24h', v_n, v_b, private.health_drop_status(v_n, v_b, 3, 0.5));

  -- workouts
  select count(*) filter (where finished_at >= v_now - interval '24 hours'),
         round(count(*) filter (where finished_at < v_now - interval '24 hours') / 7.0, 2)
    into v_n, v_b
  from public.workout_logs where status = 'completed' and finished_at >= v_now - interval '8 days';
  perform private.health_put(v_run, 'workouts_24h', v_n, v_b, private.health_drop_status(v_n, v_b, 2, 0.4));

  -- A coach take-over or hand-back adds 1000 to the phone's counter, so only the part under 1000 counts.
  select count(*), max(revision) into v_n, v_m from public.workout_logs
  where revision % 1000 > 500 and updated_at >= v_now - interval '7 days';
  perform private.health_put(v_run, 'workout_revisions', v_n, 500, case when v_n > 0 then 'warn' else 'ok' end,
    jsonb_build_object('logs_over_500', v_n, 'max_revision', v_m));

  -- activity counts, today vs the 7-day daily average
  select count(*) filter (where created_at >= v_now - interval '24 hours'),
         round(count(*) filter (where created_at < v_now - interval '24 hours') / 7.0, 2)
    into v_n, v_b from storage.objects where created_at >= v_now - interval '8 days';
  perform private.health_put(v_run, 'uploads_24h', v_n, v_b, private.health_drop_status(v_n, v_b, 5, 0.25));

  select count(*) filter (where created_at >= v_now - interval '24 hours'),
         round(count(*) filter (where created_at < v_now - interval '24 hours') / 7.0, 2)
    into v_n, v_b from public.messages where created_at >= v_now - interval '8 days';
  perform private.health_put(v_run, 'messages_24h', v_n, v_b, private.health_drop_status(v_n, v_b, 5, 0.25));

  select count(*) filter (where created_at >= v_now - interval '24 hours'),
         round(count(*) filter (where created_at < v_now - interval '24 hours') / 7.0, 2)
    into v_n, v_b from public.community_posts where created_at >= v_now - interval '8 days';
  perform private.health_put(v_run, 'posts_24h', v_n, v_b, private.health_drop_status(v_n, v_b, 5, 0.25));

  select count(*) filter (where created_at >= v_now - interval '24 hours'),
         round(count(*) filter (where created_at < v_now - interval '24 hours') / 7.0, 2)
    into v_n, v_b from public.body_metrics where source = 'apple_health' and created_at >= v_now - interval '8 days';
  perform private.health_put(v_run, 'apple_health_24h', v_n, v_b, private.health_drop_status(v_n, v_b, 5, 0.25));

  -- size against the Free limits
  v_bytes := pg_database_size(current_database());
  v_n := round(v_bytes * 100.0 / (500 * 1024 * 1024), 1);
  perform private.health_put(v_run, 'db_size', v_n, 70, private.health_pct_status(v_n),
    jsonb_build_object('mb', round(v_bytes / 1048576.0, 1), 'limit_mb', 500));
  select coalesce(sum((metadata ->> 'size')::bigint), 0) into v_bytes from storage.objects;
  v_n := round(v_bytes * 100.0 / (1024 * 1024 * 1024), 1);
  perform private.health_put(v_run, 'storage_size', v_n, 70, private.health_pct_status(v_n),
    jsonb_build_object('mb', round(v_bytes / 1048576.0, 1), 'limit_mb', 1024));

  -- scheduled jobs: a success within 2x the interval (at least 15 minutes)
  for r in
    select j.jobname, private.health_cron_interval(j.schedule) as mins,
      (select max(d.end_time) from cron.job_run_details d where d.jobid = j.jobid and d.status = 'succeeded') as last_ok,
      exists (select 1 from cron.job_run_details d where d.jobid = j.jobid) as ran
    from cron.job j where j.active and j.jobname is not null
  loop
    if r.last_ok is null then
      if r.ran then v_never := v_never || r.jobname; end if;
    elsif r.last_ok < v_now - greatest(2 * r.mins, 15) * interval '1 minute' then
      v_stale := v_stale || r.jobname;
    end if;
  end loop;
  perform private.health_put(v_run, 'cron_jobs', coalesce(cardinality(v_stale), 0) + coalesce(cardinality(v_never), 0), 0,
    case when v_stale is null and v_never is null then 'ok' else 'fail' end,
    jsonb_build_object('stale', coalesce(to_jsonb(v_stale), '[]'), 'never_succeeded', coalesce(to_jsonb(v_never), '[]')));

  -- retention
  delete from public.health_checks where run_at < v_now - interval '90 days';
  -- Keep each job's newest success however old, so a job that stopped running can still be flagged.
  delete from cron.job_run_details d where d.end_time < v_now - interval '7 days'
    and d.runid not in (select distinct on (k.jobid) k.runid from cron.job_run_details k
                        where k.status = 'succeeded' order by k.jobid, k.end_time desc);
  if p_manual then
    update public.health_checks set manual = true where run_at = v_run;
  end if;
  return v_run;
end;
$$;

-- 4. What the admin site calls ----------------------------------------------------------------------------------------

create function private.health_latest() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'run_at', (select max(run_at) from public.health_checks),
    'checks', coalesce((select jsonb_agg(jsonb_build_object('check_key', h.check_key, 'value', h.value,
        'baseline', h.baseline, 'status', h.status, 'detail', h.detail) order by h.id)
      from public.health_checks h where h.run_at = (select max(run_at) from public.health_checks)), '[]'));
$$;

-- The newest run (run_at null and no checks before the first one).
create function public.admin_health_latest() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.admin_require('readonly');
  return private.health_latest();
end;
$$;

-- Runs the check now and returns it. Within a minute of the last run it returns that run instead (cost guard).
create function public.admin_run_health_check() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.admin_require('support');
  -- The lock makes a second click at the same moment skip the run (it just reads the latest).
  if pg_try_advisory_xact_lock(hashtext('health_run'))
    and not exists (select 1 from public.health_checks where run_at >= clock_timestamp() - interval '1 minute') then
    perform private.health_run(true);
  end if;
  return private.health_latest();
end;
$$;

revoke execute on function private.health_drop_status(numeric, numeric, numeric, numeric), private.health_pct_status(numeric),
  private.health_push_status(integer, numeric, numeric), private.health_cron_interval(text),
  private.health_put(timestamptz, text, numeric, numeric, text, jsonb), private.health_run(boolean), private.health_latest()
  from public, anon, authenticated, service_role;
revoke execute on function public.admin_health_latest(), public.admin_run_health_check() from public, anon, authenticated;
grant execute on function public.admin_health_latest(), public.admin_run_health_check() to authenticated;

-- 5. Schedule -----------------------------------------------------------------------------------------------------------

select cron.unschedule(jobid) from cron.job where jobname = 'health-check';
select cron.schedule('health-check', '40 6 * * *', 'select private.health_run()');
