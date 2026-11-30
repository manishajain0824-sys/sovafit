-- Coach billing, step 2: the end of the trial (spec §4 steps 3 and 5, §8.2 scheduled jobs, §8.4 emails).
-- Inactive while app_config.billing_enabled = false: no trial is ended, no email claimed, no HTTP call made.
--
--   billing-expire-trials (hourly, SQL): trialing workspaces past trial_ends_at move to 'free' (5 clients; the limit
--     already applies from trial_ends_at via private.client_limit, this makes the status say so). Also clears
--     unfinished sign-ups (coach_signups) older than 7 days.
--   billing-trial-emails (hourly): public.billing_trial_dispatch posts to the billing-trial Edge Function, which calls
--     claim_trial_emails and sends "trial ends soon" (3 days before) and "trial ended" through Resend.
-- Workspaces without a trial date (admin-made before launch) are never touched. Comped and paid ones neither.

create schema if not exists private;

-- What was sent, so each email goes once per trial end date (an admin extending a trial gets a new reminder).
create table public.billing_email_log (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  kind text not null check (kind in ('trial_ending', 'trial_ended')),
  about timestamptz not null,
  sent_at timestamptz not null default now(),
  primary key (workspace_id, kind, about)
);
alter table public.billing_email_log enable row level security;
revoke all on table public.billing_email_log from public, anon, authenticated, service_role;

-- Runs from pg_cron as the migration owner. Returns how many trials it ended.
create function private.billing_expire_trials() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
begin
  if not private.billing_enabled() then
    return 0;
  end if;
  update public.workspace_billing b set status = 'free'
  where b.status = 'trialing' and b.trial_ends_at is not null and b.trial_ends_at <= now();
  get diagnostics v_count = row_count;
  delete from public.coach_signups s where s.completed_at is null and s.created_at < now() - interval '7 days';
  return v_count;
end;
$$;
revoke execute on function private.billing_expire_trials() from public, anon, authenticated, service_role;

-- The trial emails due now, each returned once (the log row is written here; unclaim_trial_email undoes it when the
-- send fails). trial_ending: still trialing and ending within 3 days. trial_ended: on Free after a trial that ended in
-- the last 7 days (a short outage still sends it; older ones are skipped rather than sent late).
create function public.claim_trial_emails()
returns table (workspace_id uuid, kind text, about timestamptz, email text, first_name text, timezone text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not private.billing_enabled() then
    return;
  end if;
  return query
  with due as (
    select b.workspace_id, 'trial_ending'::text as kind, b.trial_ends_at as about, b.timezone
    from public.workspace_billing b
    where b.status = 'trialing' and b.trial_ends_at > now() and b.trial_ends_at <= now() + interval '3 days'
    union all
    select b.workspace_id, 'trial_ended', b.trial_ends_at, b.timezone
    from public.workspace_billing b
    where b.status = 'free' and b.trial_ends_at is not null
      and b.trial_ends_at <= now() and b.trial_ends_at > now() - interval '7 days'
  ),
  claimed as (
    insert into public.billing_email_log as l (workspace_id, kind, about)
    select d.workspace_id, d.kind, d.about from due d
    on conflict do nothing
    returning l.workspace_id, l.kind, l.about
  )
  select c.workspace_id, c.kind, c.about, u.email::text, coalesce(p.first_name, ''), d.timezone
  from claimed c
  join due d on d.workspace_id = c.workspace_id and d.kind = c.kind
  join lateral (
    select m.user_id from public.workspace_members m
    where m.workspace_id = c.workspace_id and m.role = 'owner'
    order by m.created_at, m.user_id limit 1
  ) o on true
  join auth.users u on u.id = o.user_id
  left join public.profiles p on p.id = o.user_id;
end;
$$;

create function public.unclaim_trial_email(p_workspace uuid, p_kind text, p_about timestamptz) returns void
language sql security definer set search_path = '' as $$
  delete from public.billing_email_log l where l.workspace_id = p_workspace and l.kind = p_kind and l.about = p_about;
$$;

revoke execute on function public.claim_trial_emails(), public.unclaim_trial_email(uuid, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.claim_trial_emails(), public.unclaim_trial_email(uuid, text, timestamptz) to service_role;

-- Posts to the billing-trial Edge Function (as push_dispatch does for send-push). Billing off: returns without a call.
-- Billing on without its Vault secrets (billing_trial_url, billing_trial_secret): fails loudly in cron.job_run_details.
create function public.billing_trial_dispatch() returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_url text;
  v_secret text;
begin
  if not private.billing_enabled() then
    return;
  end if;
  select s.decrypted_secret into v_url from vault.decrypted_secrets s where s.name = 'billing_trial_url';
  select s.decrypted_secret into v_secret from vault.decrypted_secrets s where s.name = 'billing_trial_secret';
  if coalesce(v_url, '') = '' or coalesce(v_secret, '') = '' then
    raise exception 'billing_trial_dispatch: create the Vault secrets billing_trial_url and billing_trial_secret '
      '(docs/runbooks/coach-signup.md)' using errcode = '55000';
  end if;
  perform net.http_post(
    url := v_url,
    body := '{}'::jsonb,
    headers := jsonb_build_object('content-type', 'application/json', 'x-billing-secret', v_secret),
    timeout_milliseconds := 55000
  );
end;
$$;
revoke execute on function public.billing_trial_dispatch() from public, anon, authenticated, service_role;

-- Re-running this migration must not duplicate the jobs.
select cron.unschedule(jobid) from cron.job where jobname in ('billing-expire-trials', 'billing-trial-emails');
select cron.schedule('billing-expire-trials', '5 * * * *', 'select private.billing_expire_trials()');
select cron.schedule('billing-trial-emails', '25 * * * *', 'select public.billing_trial_dispatch()');
