-- Billing PR 6a: the webhook event retry job (billing plan §1.3 step 3-5, billing PR 6).
-- billing-webhook stores every event and answers 200; an event that then fails (or whose function died) stays with
-- processed_at null. Every 5 minutes pg_cron calls billing_retry_dispatch, which posts to the billing-retry Edge
-- Function; that claims the due events here and processes each again (billing_apply does nothing twice per event id).
-- Nothing happens while app_config.billing_enabled is false.

-- Due events: unfinished, fewer than 10 attempts, and either their retry time has come or (never scheduled: the
-- function died before recording a failure) they are 10+ minutes old. Each claimed event is leased for 15 minutes
-- by moving next_retry_at, so two overlapping runs never take the same one, and the attempt is counted right here, so a
-- crash mid-batch cannot repeat an event forever (10 claims at most). The function sets the real next time on failure
-- and billing_apply sets processed_at on success.
create function public.claim_billing_events_for_retry(p_limit integer default 20)
returns table (razorpay_event_id text, event_type text, payload jsonb, received_at timestamptz, attempts integer)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not private.billing_enabled() then
    return;
  end if;
  return query
  with due as (
    select e.id from public.billing_events e
    where e.processed_at is null and e.attempts < 10
      and ((e.next_retry_at is not null and e.next_retry_at <= now())
        or (e.next_retry_at is null and e.received_at <= now() - interval '10 minutes'))
    order by e.received_at
    limit greatest(1, least(coalesce(p_limit, 20), 50))
    for update skip locked
  )
  update public.billing_events e set next_retry_at = now() + interval '15 minutes', attempts = e.attempts + 1
  from due where e.id = due.id
  returning e.razorpay_event_id, e.event_type, e.payload, e.received_at, e.attempts;
end;
$$;
revoke execute on function public.claim_billing_events_for_retry(integer) from public, anon, authenticated;
grant execute on function public.claim_billing_events_for_retry(integer) to service_role;

-- Posts to the billing-retry Edge Function (like billing_trial_dispatch). Billing off: returns without a call.
-- Billing on without its Vault secrets (billing_retry_url, billing_retry_secret): fails loudly in cron.job_run_details.
create function public.billing_retry_dispatch() returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_url text;
  v_secret text;
begin
  if not private.billing_enabled() then
    return;
  end if;
  select s.decrypted_secret into v_url from vault.decrypted_secrets s where s.name = 'billing_retry_url';
  select s.decrypted_secret into v_secret from vault.decrypted_secrets s where s.name = 'billing_retry_secret';
  if coalesce(v_url, '') = '' or coalesce(v_secret, '') = '' then
    raise exception 'billing_retry_dispatch: create the Vault secrets billing_retry_url and billing_retry_secret '
      '(docs/runbooks/billing-retry.md)' using errcode = '55000';
  end if;
  perform net.http_post(
    url := v_url,
    body := '{}'::jsonb,
    headers := jsonb_build_object('content-type', 'application/json', 'x-billing-secret', v_secret),
    timeout_milliseconds := 55000
  );
end;
$$;
revoke execute on function public.billing_retry_dispatch() from public, anon, authenticated, service_role;

-- Re-running this migration must not duplicate the job.
select cron.unschedule(jobid) from cron.job where jobname = 'billing-event-retry';
select cron.schedule('billing-event-retry', '3,8,13,18,23,28,33,38,43,48,53,58 * * * *', 'select public.billing_retry_dispatch()');
