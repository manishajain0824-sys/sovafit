# Security alert email

Every ten minutes the database job `security-alert` looks for three things and, if one is new, the Edge Function
`health-alert` emails support@sovafit.app. The email holds counts and check names only.

| Alert | When | Repeats |
|---|---|---|
| sign-in email limit | 10 or more password-reset, invite or code emails requested in the last hour (the project-wide limit) | once in 24 hours |
| coach sign-in locked | a `locked` row in `coach_security_events` | for each new lockout |
| health check failed | a `fail` row in the latest `health_checks` run | once per run |

## Switch it on (once per environment, staging first)

1. Make a long random value. Set it as the function secret `HEALTH_ALERT_SECRET`
   (`supabase secrets set HEALTH_ALERT_SECRET=… --project-ref <ref>`). `RESEND_API_KEY` must already be set.
2. In the SQL editor, create the two Vault secrets:
   `select vault.create_secret('https://<ref>.supabase.co/functions/v1/health-alert', 'health_alert_url');`
   `select vault.create_secret('<the same value>', 'health_alert_secret');`
3. In the dashboard, Authentication > Audit Logs, check that audit logs are written to the database. The email-limit
   alert reads them; without them it never fires.

Until step 2 the job changes nothing, and it shows as failed in `cron.job_run_details` only when there is something to
send.

## If no email arrives

- `select * from cron.job_run_details where jobid = (select jobid from cron.job where jobname = 'security-alert') order by start_time desc limit 5;`
- `private.security_alerts` lists what was posted. A post that got no 200 answer is tried again at the next run, for as
  long as pg_net keeps the answer (some hours).
- Function logs of `health-alert`: a refused send names Resend's status.

Cost: free tier. At most a few emails a day.
