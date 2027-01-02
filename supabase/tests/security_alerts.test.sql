-- The security alert email (20270102040000_security_alerts.sql): what raises an alert, that each is raised once, and that
-- nobody but the database itself can run it. One transaction, so now() is fixed.
begin;
select plan(13);

select ok(not has_function_privilege('anon', 'public.security_alert_dispatch()', 'execute')
  and not has_function_privilege('authenticated', 'public.security_alert_dispatch()', 'execute')
  and not has_function_privilege('service_role', 'public.security_alert_dispatch()', 'execute'),
  'only the database itself (pg_cron) can dispatch');
select ok(not has_table_privilege('authenticated', 'private.security_alerts', 'select')
  and not has_table_privilege('anon', 'private.security_alerts', 'select'), 'nobody can read what was sent');
select is((select relrowsecurity from pg_class where oid = 'private.security_alerts'::regclass), true, 'row level security is on');
select is((select schedule from cron.job where jobname = 'security-alert'), '6,16,26,36,46,56 * * * *', 'it runs every ten minutes');

delete from auth.audit_log_entries;
delete from public.coach_security_events;
delete from public.health_checks;
delete from private.security_alerts;
select is((select count(*)::int from private.security_alert_problems()), 0, 'quiet when nothing is wrong');

-- The Auth email limit: 10 an hour for the whole project.
insert into auth.audit_log_entries (id, payload, created_at)
  select gen_random_uuid(), json_build_object('action', 'user_recovery_requested'), now() - interval '5 minutes'
  from generate_series(1, 9);
insert into auth.audit_log_entries (id, payload, created_at)
  values (gen_random_uuid(), json_build_object('action', 'user_invited'), now() - interval '2 hours'),
         (gen_random_uuid(), json_build_object('action', 'login'), now());
select is((select count(*)::int from private.security_alert_problems()), 0, 'nine in the hour, an older one and a sign-in are not enough');
insert into auth.audit_log_entries (id, payload, created_at)
  values (gen_random_uuid(), json_build_object('action', 'user_invited'), now());
select results_eq($$select key, detail from private.security_alert_problems()$$,
  $$values ('auth_email_limit', '{"last_hour": 10}'::jsonb)$$, 'the tenth email of the hour raises it');

delete from auth.audit_log_entries;
insert into auth.users (id, email) values ('a1a10000-0000-0000-0000-000000000001', 'alerts@example.test');
insert into public.coach_security_events (user_id, kind) values
  ('a1a10000-0000-0000-0000-000000000001', 'code_failed'), ('a1a10000-0000-0000-0000-000000000001', 'locked');
insert into public.health_checks (run_at, check_key, status) values
  (now() - interval '1 day', 'db_size', 'fail'), (now(), 'cron_jobs', 'fail'), (now(), 'db_size', 'ok');
select results_eq($$select key, detail from private.security_alert_problems() order by key$$,
  $$values ('coach_lockout', '{"count": 1}'::jsonb), ('health_fail', '{"checks": ["cron_jobs"]}'::jsonb)$$,
  'a lockout and the latest run''s failed check are raised; no personal data in either');

-- Without the Vault secrets the job fails loudly and records nothing, so nothing is lost.
select throws_ok($$select public.security_alert_dispatch()$$, '55000', null, 'missing secrets are an error');
select is((select count(*)::int from private.security_alerts), 0, 'and nothing is marked as sent');

select vault.create_secret('http://127.0.0.1:9/health-alert', 'health_alert_url');
select vault.create_secret('test-secret', 'health_alert_secret');
select public.security_alert_dispatch();
select set_eq($$select key from private.security_alerts$$, array['coach_lockout', 'health_fail'], 'each is recorded once sent');
select public.security_alert_dispatch();
select is((select count(*)::int from private.security_alerts), 2, 'the same problems are not sent again');

insert into net._http_response (id, status_code) select max(request_id), 502 from private.security_alerts;
select is((select count(*)::int from private.security_alert_problems()), 2, 'a send that failed is tried again');

select * from finish();
rollback;
