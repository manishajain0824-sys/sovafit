-- One email to support when something needs a look: many sign-in emails were requested, a coach sign-in was
-- locked, or the daily health check failed. pg_cron looks every ten minutes and posts to the health-alert Edge Function. The message holds counts and
-- check names only.
--
-- Vault secrets health_alert_url and health_alert_secret switch it on (docs/runbooks/security-alerts.md); without them
-- the job fails in cron.job_run_details and nothing is marked as sent. Free tier ($0): at most a few emails a day, a few
-- bytes a row. The sign-in email count needs Auth audit logs written to the database (Supabase's default).
set local lock_timeout = '5s';

create table private.security_alerts (
  id bigint generated always as identity primary key,
  key text not null check (key in ('auth_email_limit', 'coach_lockout', 'health_fail')),
  detail jsonb not null default '{}',
  request_id bigint,
  sent_at timestamptz not null default now()
);
create index security_alerts_key_idx on private.security_alerts (key, sent_at desc);
alter table private.security_alerts enable row level security;
revoke all on table private.security_alerts from public, anon, authenticated, service_role;

-- Alerts that count as sent. One whose request failed is not, so the next run tries again (pg_net keeps its answers
-- for some hours; after that the row counts as sent).
create function private.security_alerts_delivered() returns setof private.security_alerts
language sql stable set search_path = '' as $$
  select a.* from private.security_alerts a
  where not exists (select 1 from net._http_response r
    where r.id = a.request_id and coalesce(r.status_code, 0) <> 200);
$$;
revoke execute on function private.security_alerts_delivered() from public, anon, authenticated, service_role;

-- What is wrong now and has not been sent yet.
create function private.security_alert_problems() returns table (key text, detail jsonb)
language sql stable set search_path = '' as $$
  -- Sign-in emails in the last hour: one alert a day is enough.
  select 'auth_email_limit', jsonb_build_object('last_hour', m.n)
  from (select count(*)::int as n from auth.audit_log_entries e
        where e.created_at >= now() - interval '1 hour' and e.payload ->> 'action' in
          ('user_recovery_requested', 'user_invited', 'user_confirmation_requested', 'user_reauthenticate_requested')) m
  where m.n >= 10 and not exists (select 1 from private.security_alerts_delivered() a
    where a.key = 'auth_email_limit' and a.sent_at > now() - interval '24 hours')
  union all
  select 'coach_lockout', jsonb_build_object('count', l.n)
  from (select count(*)::int as n from public.coach_security_events e
        where e.kind = 'locked' and e.at > now() - interval '24 hours'
          and e.at > coalesce((select max(a.sent_at) from private.security_alerts_delivered() a where a.key = 'coach_lockout'), '-infinity')) l
  where l.n > 0
  union all
  select 'health_fail', jsonb_build_object('checks', jsonb_agg(h.check_key order by h.check_key))
  from public.health_checks h
  where h.status = 'fail' and h.run_at = (select max(run_at) from public.health_checks)
    and h.run_at > coalesce((select max(a.sent_at) from private.security_alerts_delivered() a where a.key = 'health_fail'), '-infinity')
  having count(*) > 0;
$$;
revoke execute on function private.security_alert_problems() from public, anon, authenticated, service_role;

create function public.security_alert_dispatch() returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_alerts jsonb;
  v_request bigint;
  v_url text;
  v_secret text;
begin
  select jsonb_agg(jsonb_build_object('key', p.key, 'detail', p.detail)) into v_alerts
  from private.security_alert_problems() p;
  if v_alerts is null then
    return;
  end if;
  select s.decrypted_secret into v_url from vault.decrypted_secrets s where s.name = 'health_alert_url';
  select s.decrypted_secret into v_secret from vault.decrypted_secrets s where s.name = 'health_alert_secret';
  if coalesce(v_url, '') = '' or coalesce(v_secret, '') = '' then
    raise exception 'security_alert_dispatch: create the Vault secrets health_alert_url and health_alert_secret '
      '(docs/runbooks/security-alerts.md)' using errcode = '55000';
  end if;
  v_request := net.http_post(
    url := v_url,
    body := jsonb_build_object('alerts', v_alerts),
    headers := jsonb_build_object('content-type', 'application/json', 'x-health-alert-secret', v_secret),
    timeout_milliseconds := 20000
  );
  insert into private.security_alerts (key, detail, request_id)
    select a.value ->> 'key', a.value -> 'detail', v_request from jsonb_array_elements(v_alerts) a;
end;
$$;
revoke execute on function public.security_alert_dispatch() from public, anon, authenticated, service_role;

-- Re-running this migration must not duplicate the job.
select cron.unschedule(jobid) from cron.job where jobname = 'security-alert';
select cron.schedule('security-alert', '6,16,26,36,46,56 * * * *', 'select public.security_alert_dispatch()');
