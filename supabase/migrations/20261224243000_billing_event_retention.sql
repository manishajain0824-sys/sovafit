set local lock_timeout = '5s';
-- An end date for stored Razorpay messages (billing_events.payload); docs/runbooks/billing-retry.md, "How long messages
-- are kept".
--
-- billing-webhook stores only ids and the event time since this change; older rows may hold the whole message. 180 days
-- after an event was finished its message is emptied. The row stays, with its event id, type, times and result, so the
-- same event sent again is still recognised. Payments and tax records (billing_payments) are not touched.
--
-- Emptying can't be undone: it has its own switch, off by default. While it is off the daily job does nothing.

alter table public.app_config add column billing_event_cleanup_enabled boolean not null default false;

-- Runs from pg_cron as the migration owner. Returns how many messages it emptied, 500 a run at most, oldest first.
-- Left alone, whatever their age:
--   not finished     (processed_at null): new, waiting for a cancel request, being retried, or given up after 10 tries;
--   error or flag    something failed or a person has to look (a refund that is due, a cancel that failed);
--   not Razorpay's   our own notes for the admins have no dot in their type (trial_flag_business_name).
create function private.billing_empty_old_events() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_emptied integer;
begin
  if not exists (select 1 from public.app_config c where c.billing_event_cleanup_enabled) then
    return 0;
  end if;
  update public.billing_events e set payload = '{}'::jsonb
  where e.id in (
    select o.id from public.billing_events o
    where o.processed_at < now() - interval '180 days'
      and o.error is null and o.flag is null
      and position('.' in o.event_type) > 0
      and o.payload <> '{}'::jsonb
    order by o.processed_at
    limit 500
    for update skip locked);
  get diagnostics v_emptied = row_count;
  return v_emptied;
end;
$$;
revoke execute on function private.billing_empty_old_events() from public, anon, authenticated, service_role;

-- Re-running this migration must not duplicate the job.
select cron.unschedule(jobid) from cron.job where jobname = 'billing-event-cleanup';
select cron.schedule('billing-event-cleanup', '52 3 * * *', 'select private.billing_empty_old_events()');
