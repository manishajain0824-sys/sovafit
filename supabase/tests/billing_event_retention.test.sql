-- Stored Razorpay messages are emptied 180 days after the event was finished (20261224243000_billing_event_retention.sql):
-- the switch, the time limit, what is never emptied, the batch size, and who may call it.
begin;
select plan(28);

select tests.create_user('er-c1@t.local', 'ER One') as c1 \gset
select tests.create_workspace('ER One', :'c1') as ws1 \gset

create or replace function tests.er_add(p_id text, p_age interval, p_type text default 'subscription.charged',
  p_error text default null, p_flag text default null) returns void language sql as $$
  insert into public.billing_events (razorpay_event_id, event_type, payload, received_at, processed_at, error, flag)
  values (p_id, p_type, '{"created_at":1790000100,"payload":{"payment":{"entity":{"id":"pay_er"}}}}', now() - p_age - interval '1 minute',
    now() - p_age, p_error, p_flag); $$;
-- True when the message is still there.
create or replace function tests.er_kept(p_id text) returns boolean language sql as $$
  select payload <> '{}'::jsonb from public.billing_events where razorpay_event_id = p_id; $$;

-- The switch --------------------------------------------------------------------------------------------------------------
select is((select billing_event_cleanup_enabled from public.app_config), false, 'the clean-up starts off');
select ok(not has_column_privilege('anon', 'public.app_config', 'billing_event_cleanup_enabled', 'update')
  and not has_column_privilege('authenticated', 'public.app_config', 'billing_event_cleanup_enabled', 'update'), 'users cannot switch it on');
select tests.er_add('er_old', interval '181 days');
select is(private.billing_empty_old_events(), 0, 'off: it empties nothing');
select ok(tests.er_kept('er_old'), 'off: an old message is still there');
update public.app_config set billing_enabled = true;
select is(private.billing_empty_old_events(), 0, 'billing on is not enough: it has its own switch');
update public.app_config set billing_enabled = false, billing_event_cleanup_enabled = true;

-- The time limit and what is never emptied ----------------------------------------------------------------------------------
select tests.er_add('er_young', interval '179 days');
select tests.er_add('er_edge', interval '180 days');
select tests.er_add('er_error', interval '400 days', p_error => 'razorpay down');
select tests.er_add('er_flag', interval '400 days', p_flag => 'second_subscription_refund_due');
select tests.er_add('er_note', interval '400 days', p_type => 'trial_flag_business_name');
insert into public.billing_events (razorpay_event_id, event_type, payload, received_at, attempts, next_retry_at, error, workspace_id) values
  ('er_new', 'subscription.charged', '{"payload":{}}', now() - interval '400 days', 0, null, null, null),
  ('er_dead', 'subscription.charged', '{"payload":{}}', now() - interval '400 days', 10, null, 'razorpay down', null),
  ('er_held', 'subscription.charged', '{"payload":{}}', now() - interval '400 days', 1, now(), 'cancel_in_progress', :'ws1');
-- Waited long, finished only now: the time counts from the end.
insert into public.billing_events (razorpay_event_id, event_type, payload, received_at, processed_at) values
  ('er_late', 'subscription.charged', '{"payload":{}}', now() - interval '400 days', now() - interval '1 day');
insert into public.billing_payments (workspace_id, workspace_name, razorpay_payment_id, amount_minor, currency, status, method, card_last4, paid_at)
values (:'ws1', 'ER One', 'pay_er', 149900, 'INR', 'captured', 'card', '4242', now() - interval '400 days');
create temp table er_pay as select to_jsonb(p) as was from public.billing_payments p where p.razorpay_payment_id = 'pay_er';
create temp table er_row as select to_jsonb(e) - 'payload' as was from public.billing_events e where e.razorpay_event_id = 'er_old';

select is(private.billing_empty_old_events(), 1, 'on: only the finished message older than 180 days');
select ok(not tests.er_kept('er_old'), 'its message is empty');
select is((select to_jsonb(e) - 'payload' from public.billing_events e where e.razorpay_event_id = 'er_old'), (select was from er_row),
  'the rest of the row is as it was: id, type, times and result');
select ok(tests.er_kept(id), 'not emptied: ' || id)
from unnest(array['er_young', 'er_edge', 'er_error', 'er_flag', 'er_note', 'er_new', 'er_dead', 'er_held', 'er_late']) id;
select is((select to_jsonb(p) from public.billing_payments p where p.razorpay_payment_id = 'pay_er'), (select was from er_pay), 'payments are not touched');
insert into public.billing_events (razorpay_event_id, event_type, payload) values ('er_old', 'subscription.charged', '{"again":1}')
on conflict (razorpay_event_id) do nothing;
select ok(not tests.er_kept('er_old') and (select processed_at is not null from public.billing_events where razorpay_event_id = 'er_old'),
  'the same event sent again is recognised as finished');

-- Handled by a person: an error or a flag no longer keeps the message, 180 days after that moment ------------------------------
select tests.er_add('er_done', interval '400 days', p_flag => 'second_subscription_refund_due');
select tests.er_add('er_done_error', interval '400 days', p_error => 'razorpay down');
select tests.er_add('er_done_late', interval '400 days', p_flag => 'second_subscription_refund_due');
update public.billing_events set handled_by = :'c1', handled_note = 'Refunded', handled_at = now() - case when razorpay_event_id = 'er_done_late'
  then interval '179 days' else interval '181 days' end where razorpay_event_id like 'er\_done%';
select is(private.billing_empty_old_events(), 2, 'handled over 180 days ago: emptied');
select ok(not tests.er_kept('er_done') and not tests.er_kept('er_done_error'), 'with a flag and with an error');
select ok(tests.er_kept('er_done_late'), 'handled 179 days ago: kept, however old the event is');
select is((select flag || ' ' || handled_note from public.billing_events where razorpay_event_id = 'er_done'), 'second_subscription_refund_due Refunded',
  'the flag and the note stay');

-- Small batches -------------------------------------------------------------------------------------------------------------
select tests.er_add('er_many_' || n, interval '200 days' + n * interval '1 minute') from generate_series(1, 501) n;
select is(private.billing_empty_old_events(), 500, '500 a run');
select is(private.billing_empty_old_events(), 1, 'then the rest');
select is(private.billing_empty_old_events(), 0, 'then nothing');

-- Who may run it ------------------------------------------------------------------------------------------------------------
select is((select count(*)::int from unnest(array['anon', 'authenticated', 'service_role']) r
  where has_function_privilege(r, 'private.billing_empty_old_events()', 'execute')), 0, 'nobody but the job may run it');
select results_eq($$select schedule, command from cron.job where jobname = 'billing-event-cleanup'$$,
  $$values ('52 3 * * *', 'select private.billing_empty_old_events()')$$, 'scheduled once, daily');

select * from finish();
rollback;
