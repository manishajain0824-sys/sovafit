-- Cron stagger (incident fix b): the 15-minute and daily jobs no longer fire on :00/:15/:30/:45 together.
begin;
select plan(14);

select is((select schedule from cron.job where jobname = 'automation-tick'), '1,16,31,46 * * * *', 'automation-tick at :01');
select is((select schedule from cron.job where jobname = 'push-reminders'), '4,19,34,49 * * * *', 'push-reminders at :04');
select is((select schedule from cron.job where jobname = 'push-task-reminders'), '9,24,39,54 * * * *', 'push-task-reminders at :09');
select is((select schedule from cron.job where jobname = 'award-catchup'), '12,27,42,57 * * * *', 'award-catchup at :12');
select is((select schedule from cron.job where jobname = 'privacy-retention'), '50 3 * * *', 'privacy-retention at 03:50');

-- Commands are untouched.
select is((select command from cron.job where jobname = 'automation-tick'), 'select private.automation_tick()', 'tick command unchanged');
select is((select command from cron.job where jobname = 'push-reminders'), 'select public.push_dispatch(''reminders'')', 'reminders command unchanged');
select is((select command from cron.job where jobname = 'push-task-reminders'), 'select private.enqueue_task_reminders()', 'task reminders command unchanged');
select is((select command from cron.job where jobname = 'award-catchup'), 'select public.award_catchup()', 'catch-up command unchanged');
select is((select command from cron.job where jobname = 'privacy-retention'), 'select private.privacy_retention()', 'retention command unchanged');

-- No two jobs share a schedule, except push-send which must stay every minute.
select is((select count(*)::int from (select schedule from cron.job where jobname <> 'push-send'
  group by schedule having count(*) > 1) d), 0, 'no two jobs share the same schedule');
-- Nothing but the every-minute sender runs on a quarter-hour mark.
select is((select count(*)::int from cron.job where jobname <> 'push-send'
  and (schedule ~ '^\*/' or string_to_array(split_part(schedule, ' ', 1), ',') && array['0', '15', '30', '45'])), 0,
  'no job (except push-send) runs on :00/:15/:30/:45');
select is((select schedule from cron.job where jobname = 'push-send'), '* * * * *', 'push-send stays every minute');

-- The health check still reads a comma list as every 15 minutes (not daily).
select is(array[private.health_cron_interval('1,16,31,46 * * * *'), private.health_cron_interval('50 3 * * *')],
  array[15, 1440], 'health check understands the staggered schedules');

select * from finish();
rollback;
