-- Billing PR 6a: the event retry job. claim_billing_events_for_retry hands out stored events that never finished
-- (processed_at null) once they are due, leases them for 15 minutes so two runs never take the same one, and stops
-- after 10 attempts. The dispatcher posts to the billing-retry function and does nothing while billing is off.
begin;
select plan(19);

select ok(not has_function_privilege('anon', 'public.claim_billing_events_for_retry(integer)', 'execute')
  and not has_function_privilege('authenticated', 'public.claim_billing_events_for_retry(integer)', 'execute')
  and has_function_privilege('service_role', 'public.claim_billing_events_for_retry(integer)', 'execute'), 'only the service role may claim events');
select ok(not has_function_privilege('service_role', 'public.billing_retry_dispatch()', 'execute'), 'the dispatcher runs from pg_cron only');
select ok(not has_function_privilege('anon', 'public.billing_retry_dispatch()', 'execute')
  and not has_function_privilege('authenticated', 'public.billing_retry_dispatch()', 'execute'), 'anon and authenticated cannot run the dispatcher');

insert into public.billing_events (razorpay_event_id, event_type, payload, received_at, next_retry_at, attempts, processed_at) values
  ('r_due',     't', '{"a":1}', now() - interval '1 hour',    now() - interval '1 minute', 1, null),
  ('r_future',  't', '{}',      now() - interval '1 hour',    now() + interval '1 hour',   1, null),
  ('r_stuck',   't', '{}',      now() - interval '30 minutes', null,                        0, null),
  ('r_fresh',   't', '{}',      now() - interval '1 minute',  null,                        0, null),
  ('r_done',    't', '{}',      now() - interval '1 hour',    now() - interval '1 minute', 1, now()),
  ('r_gaveup',  't', '{}',      now() - interval '1 hour',    now() - interval '1 minute', 10, null);

update public.app_config set billing_enabled = false;
select is((select count(*) from public.claim_billing_events_for_retry(20)), 0::bigint, 'billing off: nothing is claimed');
select lives_ok('select public.billing_retry_dispatch()', 'billing off: the dispatcher does nothing (no Vault secrets needed)');

update public.app_config set billing_enabled = true;
select is((select array_agg(razorpay_event_id order by razorpay_event_id) from public.claim_billing_events_for_retry(20)),
  array['r_due', 'r_stuck'], 'due ones and ones stuck 10+ minutes with no retry are claimed; future, fresh, done and given-up ones are not');
select is((select next_retry_at > now() + interval '14 minutes' from public.billing_events where razorpay_event_id = 'r_due'), true, 'a claimed event is leased for about 15 minutes');
select is((select count(*) from public.claim_billing_events_for_retry(20)), 0::bigint, 'a second run takes nothing: the first one holds the lease');
select is((select attempts from public.billing_events where razorpay_event_id = 'r_due'), 2, 'claiming counts the attempt');
select is((select attempts from public.billing_events where razorpay_event_id = 'r_fresh'), 0, 'an event not claimed keeps its count');
select is((select payload ->> 'a' from public.billing_events where razorpay_event_id = 'r_due'), '1', 'the stored event body is untouched');

select is((select count(*) from public.claim_billing_events_for_retry(0)), 0::bigint, 'a limit of 0 still works (clamped to 1) and finds nothing new');
update public.billing_events set next_retry_at = now() - interval '1 minute' where razorpay_event_id in ('r_due', 'r_stuck');
select is((select count(*) from public.claim_billing_events_for_retry(1)), 1::bigint, 'the limit caps how many are claimed per run');
select is((select count(*) from public.claim_billing_events_for_retry(null)), 1::bigint, 'a null limit uses the default');

update public.billing_events set processed_at = now() where razorpay_event_id = 'r_due';
update public.billing_events set next_retry_at = now() - interval '1 minute' where razorpay_event_id = 'r_stuck';
select is((select count(*) from public.claim_billing_events_for_retry(20)), 1::bigint, 'an event finished meanwhile is not claimed again; an unfinished due one is');
update public.billing_events set attempts = 10, next_retry_at = now() - interval '1 minute' where razorpay_event_id = 'r_stuck';
select is((select count(*) from public.claim_billing_events_for_retry(20)), 0::bigint, 'after 10 attempts an event is left for the admin');

select throws_ok($$select public.billing_retry_dispatch()$$, '55000', null, 'billing on without the Vault secrets: the dispatcher fails loudly');
select is((select schedule from cron.job where jobname = 'billing-event-retry'), '3,8,13,18,23,28,33,38,43,48,53,58 * * * *', 'retry job runs every 5 minutes, off the quarter-hour marks');
select is((select command from cron.job where jobname = 'billing-event-retry'), 'select public.billing_retry_dispatch()', 'retry job command');

select * from finish();
rollback;
