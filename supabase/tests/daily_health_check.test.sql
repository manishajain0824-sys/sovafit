-- The daily health check (public.health_checks, private.health_run, admin_health_latest, admin_run_health_check).
begin;
select plan(29);

select tests.create_user('hc-owner@t.local', 'Hana Owner') as owner \gset
select tests.create_user('hc-nobody@t.local', 'No Body') as nobody \gset
insert into public.admin_users (user_id, role) values (:'owner', 'owner');

-- 1. Access ------------------------------------------------------------------------------------------------------------
select ok(not has_table_privilege('authenticated', 'public.health_checks', 'select'), 'signed-in users cannot read the table');
select ok(not has_table_privilege('anon', 'public.health_checks', 'select'), 'anon cannot read the table');
select ok((select relrowsecurity from pg_class where oid = 'public.health_checks'::regclass), 'RLS is on');
select ok(not has_function_privilege('anon', 'public.admin_health_latest()', 'execute'), 'anon cannot read the latest run');
select ok(not has_function_privilege('anon', 'public.admin_run_health_check()', 'execute'), 'anon cannot run it');
select ok(not has_function_privilege('authenticated', 'private.health_run(boolean)', 'execute'), 'the run itself is not callable by users');

select tests.act_as_aal(:'nobody', 'aal2');
select throws_ok('select public.admin_health_latest()', '42501', 'admin: not authorised', 'a non-admin cannot read');
select throws_ok('select public.admin_run_health_check()', '42501', 'admin: not authorised', 'a non-admin cannot run');
reset role;
select tests.act_as_aal(:'owner', 'aal1');
select throws_ok('select public.admin_health_latest()', '42501', 'admin: not authorised', 'an admin without two-step is refused');
reset role;

-- 2. Pure rules at their thresholds ------------------------------------------------------------------------------------
select is(array[private.health_pct_status(69.9), private.health_pct_status(70), private.health_pct_status(89.9), private.health_pct_status(90)],
  array['ok', 'warn', 'warn', 'fail'], 'size: warn at 70, fail at 90');
select is(array[private.health_drop_status(1, 2, 3, 0.5), private.health_drop_status(1, 3, 3, 0.5), private.health_drop_status(1.5, 3, 3, 0.5),
    private.health_drop_status(0, null, 3, 0.5)],
  array['ok', 'warn', 'ok', 'ok'], 'drops: a tiny baseline never warns; under half of a real one does');
select is(array[private.health_push_status(9, 1, 0), private.health_push_status(10, 0.3, 0), private.health_push_status(10, 0.5, 0.3),
    private.health_push_status(10, 0.6, 0.3), private.health_push_status(19, 1, 0), private.health_push_status(20, 0.9, 0)],
  array['ok', 'warn', 'ok', 'warn', 'warn', 'fail'], 'push outcomes: minimum counts, 2x baseline, fail at 20 pushes and 90%');
select is(array[private.health_cron_interval('* * * * *'), private.health_cron_interval('*/15 * * * *'), private.health_cron_interval('1,16,31,46 * * * *'),
    private.health_cron_interval('17 * * * *'), private.health_cron_interval('40 6 * * *'), private.health_cron_interval('0 3 * * 1')],
  array[1, 15, 15, 60, 1440, 10080], 'cron expressions give an interval');

-- 3. Signals compute ---------------------------------------------------------------------------------------------------
select tests.create_user('hc-ann@t.local', 'Ann Coach') as ann \gset
select tests.create_workspace('HC Ws', :'ann') as ws \gset
select tests.create_user('hc-sam@t.local', 'Sam Lee') as sam \gset
select tests.add_client(:'ws', :'sam');
-- One finished log that looks like a save loop, one normal one.
insert into public.workout_logs (id, workspace_id, client_id, name, status, finished_at, revision)
values (gen_random_uuid(), :'ws', :'sam', 'A', 'completed', now(), 3546),
       (gen_random_uuid(), :'ws', :'sam', 'C', 'completed', now(), 1100), -- coach take-over bump: not a loop
       (gen_random_uuid(), :'ws', :'sam', 'B', 'completed', now() - interval '3 days', 12);
-- Signed in, one device that has not refreshed in 3 days: the alarm.
update auth.users set last_sign_in_at = now() where id = :'sam';
insert into public.push_devices (token, user_id, updated_at)
values (repeat('a', 64), :'sam', now() - interval '3 days');
-- Pushes: 12 in the last day, 7 of them bad.
insert into public.push_outbox (user_id, type, group_key, outcome, created_at)
select :'sam', 'message', 'g' || g, case when g <= 7 then 'no_device' else 'sent' end, now() - interval '1 hour'
from generate_series(1, 12) g;

select tests.vouch_admin_session(:'owner', tests.session_of(:'owner'));
select tests.act_as_aal(:'owner', 'aal2');
select public.admin_run_health_check() as run1 \gset
reset role;

select is((select count(*)::int from public.health_checks where run_at = (:'run1'::jsonb ->> 'run_at')::timestamptz), 13,
  'one run stores 13 signals');
select is((select status from public.health_checks where check_key = 'push_devices_fresh' order by id desc limit 1), 'fail',
  'push: no device refreshed in 48 h while people signed in is a fail');
select is((select status from public.health_checks where check_key = 'push_bad_outcomes' order by id desc limit 1), 'warn',
  'push: 7 of 12 bad is a warn');
select is((select status || ':' || (detail ->> 'max_revision') from public.health_checks where check_key = 'workout_revisions' order by id desc limit 1),
  'warn:3546', 'a save loop shows as a warn with the max revision only');
select ok((select value >= 1 from public.health_checks where check_key = 'workouts_24h' order by id desc limit 1), 'workouts are counted');
select ok((select status in ('ok', 'warn', 'fail') and value is not null from public.health_checks where check_key = 'db_size' order by id desc limit 1),
  'database size is measured');
select is((select (detail ->> 'logs_over_500')::int from public.health_checks where check_key = 'workout_revisions' order by id desc limit 1),
  1, 'a +1000 coach bump is not counted as a save loop');
select ok(not (to_jsonb((select h from public.health_checks h where h.check_key = 'workout_revisions' order by id desc limit 1))::text like '%Sam%'),
  'no personal content in a row');

-- 4. Run guard and reading ---------------------------------------------------------------------------------------------
select tests.act_as_aal(:'owner', 'aal2');
select is((public.admin_run_health_check() ->> 'run_at'), (:'run1'::jsonb ->> 'run_at'), 'a second run within a minute returns the first');
select is(jsonb_array_length(public.admin_health_latest() -> 'checks'), 13, 'the latest run is readable by an admin');
reset role;

-- Run now is marked manual, and manual runs never feed baselines.
select is((select bool_and(manual) from public.health_checks where run_at = (:'run1'::jsonb ->> 'run_at')::timestamptz), true, 'Run now is marked manual');
select is((select count(*)::int from public.health_checks where check_key = 'active_users_24h' and baseline is not null and not manual), 0,
  'no baseline is built from manual runs');

-- 5. Retention and the schedule ----------------------------------------------------------------------------------------
insert into public.health_checks (run_at, check_key, status) values (now() - interval '91 days', 'old', 'ok');
select private.health_run();
select is((select count(*)::int from public.health_checks where check_key = 'old'), 0, 'rows older than 90 days are deleted');
select is((select schedule from cron.job where jobname = 'health-check'), '40 6 * * *', 'scheduled daily in pg_cron');

-- The trim keeps each job's newest success even when older than 7 days.
select jobid as hcjob from cron.job where jobname = 'health-check' \gset
insert into cron.job_run_details (runid, jobid, status, start_time, end_time)
values (9000001, :hcjob, 'succeeded', now() - interval '30 days', now() - interval '30 days'),
       (9000002, :hcjob, 'succeeded', now() - interval '20 days', now() - interval '20 days'),
       (9000003, :hcjob, 'failed', now() - interval '15 days', now() - interval '15 days');
select private.health_run();
select is((select array_agg(status || ':' || (end_time < now() - interval '19 days')::text order by end_time) from cron.job_run_details where jobid = :hcjob),
  array['succeeded:true'], 'the newest success is kept, older runs are trimmed');
select is((select count(*)::int from cron.job_run_details where jobid = :hcjob and end_time < now() - interval '7 days'), 1, 'exactly one old run remains');

select * from finish();
rollback;
