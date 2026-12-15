-- Incident fix (b): production load spiked because several pg_cron jobs fired together on :00/:15/:30/:45.
-- Moves every job that ran on a quarter-hour mark to its own minute. Frequency and command stay identical: the
-- migration only changes the schedule, with cron.alter_job (keeps the job id, so cron.job_run_details history and
-- the daily health check's per-job "last success" keep working; it is a no-op for a job that does not exist).
-- Safe to run twice. Deploys standalone (no app change needed; apps never read these schedules).
--
--   job                   old               new                  note
--   automation-tick       */15 * * * *      1,16,31,46 * * * *   due-based (next_run_at <= now): sends run <= 1 min later
--   push-reminders        */15 * * * *      4,19,34,49 * * * *   reminder time is compared in the sender: <= 4 min later
--   push-task-reminders   */15 * * * *      9,24,39,54 * * * *   09:00-10:00 local window: unaffected
--   award-catchup         */15 * * * *      12,27,42,57 * * * *  retry sweep: unaffected
--   privacy-retention     15 3 * * *        50 3 * * *           daily
--
-- Left alone on purpose:
--   push-send             * * * * *         must stay every minute (push delivery latency); not a quarter-hour spike
--   already off-quarter:  auto-finish-stale-logs 7, push-cleanup 17, billing-expire-trials 5, billing-trial-emails 25,
--                         billing-rebalance 23 (hourly); automation-retention 03:25, group-photo-expire 03:35,
--                         group-photo-prune 03:40, health-check 06:40 (daily)
-- No two jobs now share a schedule (pgTAP: supabase/tests/cron_stagger.test.sql).

do $$
declare
  r record;
begin
  for r in
    select * from (values
      ('automation-tick',      '1,16,31,46 * * * *'),
      ('push-reminders',       '4,19,34,49 * * * *'),
      ('push-task-reminders',  '9,24,39,54 * * * *'),
      ('award-catchup',        '12,27,42,57 * * * *'),
      ('privacy-retention',    '50 3 * * *')
    ) as v(jobname, schedule)
  loop
    if exists (select 1 from cron.job j where j.jobname = r.jobname) then
      perform cron.alter_job((select j.jobid from cron.job j where j.jobname = r.jobname), schedule => r.schedule);
    end if;
  end loop;
end $$;

-- The daily health check derives each job's expected interval from its schedule. A comma list of minutes such as
-- '1,16,31,46 * * * *' used to fall into the "daily" bucket (1440), which would hide a stalled 15-minute job.
-- Same function as 20261204400000 plus one branch: n minutes listed in an hourly pattern = every 60 / n minutes.
create or replace function private.health_cron_interval(p_schedule text) returns integer
language sql immutable set search_path = '' as $$
  select case
    when p_schedule = '* * * * *' then 1
    when p_schedule ~ '^\*/[0-9]+ \* \* \* \*$' then substring(p_schedule from '^\*/([0-9]+)')::integer
    when p_schedule ~ '^[0-9]+ \* \* \* \*$' then 60
    when p_schedule ~ '^[0-9]+(,[0-9]+)+ \* \* \* \*$'
      then greatest(1, 60 / cardinality(string_to_array(split_part(p_schedule, ' ', 1), ','))) -- minute list
    when p_schedule ~ '^[0-9*/,]+ [0-9*/,]+ \* \* \*$' then 1440
    else 10080 end;
$$;
