-- Admin billing reads (20261130200000_admin_billing_reads.sql): limits and seats from private.client_limit /
-- private.seats_in_use, paused clients, billing events (and the audited export), payments.
begin;
select plan(44);

select tests.create_user('ab-owner@t.local', 'Ola Owner') as owner \gset
select tests.create_user('ab-nobody@t.local', 'No Body') as nobody \gset
insert into public.admin_users (user_id, role) values (:'owner', 'owner');

-- Ann's workspace: 3 clients (Pia paused), 1 open invite, 1 expired invite. Bob's workspace has nothing.
select tests.create_user('ab-ann@t.local', 'Ann Coach') as ann \gset
select tests.create_workspace('AB Ann Fit', :'ann') as ws \gset
select tests.create_user('ab-bob@t.local', 'Bob Coach') as bob \gset
select tests.create_workspace('AB Bob Fit', :'bob') as ws_b \gset
select tests.create_user('ab-sam@t.local', 'Sam Lee') as sam \gset
select tests.create_user('ab-kim@t.local', 'Kim Park') as kim \gset
select tests.create_user('ab-pia@t.local', 'Pia Paused') as pia \gset
select tests.add_client(:'ws', :'sam');
select tests.add_client(:'ws', :'kim');
select tests.add_client(:'ws', :'pia');
insert into public.paused_clients (workspace_id, user_id) values (:'ws', :'pia');
select tests.create_invite(:'ws', 'ab-new@t.local', 'New One', :'ann', 'tok-ab-new-00000000000000');
select tests.create_invite(:'ws', 'ab-old@t.local', 'Old One', :'ann', 'tok-ab-old-00000000000000', now() - interval '1 day');
update public.workspace_billing set trial_ends_at = now() + interval '2 days', market = 'inr' where workspace_id = :'ws';

insert into public.billing_events (razorpay_event_id, event_type, payload, workspace_id, workspace_name, received_at, processed_at)
values ('ab-ev-1', 'subscription.activated', '{"secret": "x"}', :'ws', 'AB Ann Fit', now() - interval '2 hours', now()),
  ('ab-ev-2', 'payment.failed', '{}', :'ws', 'AB Ann Fit', now() - interval '1 hour', null),
  ('ab-ev-3', 'subscription.activated', '{}', :'ws_b', 'AB Bob Fit', now(), now());
insert into public.billing_payments (razorpay_payment_id, workspace_id, workspace_name, amount_minor, currency, status, paid_at)
values ('ab-pay-1', :'ws', 'AB Ann Fit', 149900, 'INR', 'captured', now());

-- Access ---------------------------------------------------------------------------------------------------------------
select ok(not has_function_privilege('anon', f, 'execute'), 'anon cannot call ' || f)
from unnest(array['public.admin_billing_coaches()', 'public.admin_billing_paused(uuid)',
  'public.admin_billing_events(uuid, text, integer, boolean, boolean)', 'public.admin_billing_event_types()',
  'public.admin_billing_events_export(uuid, text, boolean, boolean)', 'public.admin_billing_payments(uuid, integer)']) f;
select tests.act_as_aal(:'nobody', 'aal2');
select throws_ok('select * from public.admin_billing_coaches()', '42501', 'admin: not authorised', 'a non-admin is refused');
select throws_ok(format('select * from public.admin_billing_paused(%L)', :'ws'), '42501', 'admin: not authorised', 'non-admin: paused');
select throws_ok('select * from public.admin_billing_events()', '42501', 'admin: not authorised', 'non-admin: events');
select throws_ok('select * from public.admin_billing_event_types()', '42501', 'admin: not authorised', 'non-admin: event types');
select throws_ok('select * from public.admin_billing_events_export()', '42501', 'admin: not authorised', 'non-admin: export');
select throws_ok('select * from public.admin_billing_payments()', '42501', 'admin: not authorised', 'non-admin: payments');
reset role;
select tests.act_as_aal(:'owner', 'aal1');
select throws_ok('select * from public.admin_billing_coaches()', '42501', 'admin: not authorised', 'aal1 is refused');
reset role;

-- Owner only: a readonly and a support admin (aal2) are refused by every read -------------------------------------------
select tests.create_user('ab-ro@t.local', 'Rae Readonly') as ro \gset
select tests.create_user('ab-sup@t.local', 'Sue Support') as sup \gset
insert into public.admin_users (user_id, role) values (:'ro', 'readonly'), (:'sup', 'support');
select tests.act_as_aal(:'ro', 'aal2');
select throws_ok('select * from public.admin_billing_coaches()', '42501', 'admin: not authorised', 'readonly: admin_billing_coaches() refused');
select throws_ok('select * from public.admin_billing_events()', '42501', 'admin: not authorised', 'readonly: admin_billing_events() refused');
select throws_ok('select * from public.admin_billing_payments()', '42501', 'admin: not authorised', 'readonly: admin_billing_payments() refused');
select throws_ok('select * from public.admin_billing_events_export()', '42501', 'admin: not authorised', 'readonly: admin_billing_events_export() refused');
select throws_ok('select * from public.admin_billing_event_types()', '42501', 'admin: not authorised', 'readonly: admin_billing_event_types() refused');
select throws_ok(format('select * from public.admin_billing_paused(%L)', :'ws'), '42501', 'admin: not authorised', 'readonly: admin_billing_paused refused');
reset role;
select tests.act_as_aal(:'sup', 'aal2');
select throws_ok('select * from public.admin_billing_coaches()', '42501', 'admin: not authorised', 'support: admin_billing_coaches() refused');
select throws_ok('select * from public.admin_billing_events()', '42501', 'admin: not authorised', 'support: admin_billing_events() refused');
select throws_ok('select * from public.admin_billing_payments()', '42501', 'admin: not authorised', 'support: admin_billing_payments() refused');
select throws_ok('select * from public.admin_billing_events_export()', '42501', 'admin: not authorised', 'support: admin_billing_events_export() refused');
select throws_ok('select * from public.admin_billing_event_types()', '42501', 'admin: not authorised', 'support: admin_billing_event_types() refused');
select throws_ok(format('select * from public.admin_billing_paused(%L)', :'ws'), '42501', 'admin: not authorised', 'support: admin_billing_paused refused');
reset role;

-- Coaches: seats and limits ------------------------------------------------------------------------------------------
select tests.act_as_aal(:'owner', 'aal2');
select results_eq(
  format('select status::text, market::text, client_limit, active_clients, paused_clients, open_invites, seats_in_use, has_billing
          from public.admin_billing_coaches() where workspace_id = %L', :'ws'),
  $$values ('trialing', 'inr', 15, 2, 1, 1, 3, true)$$,
  'trialing: limit 15, 2 active + 1 open invite = 3 seats, 1 paused');
select results_eq(
  format('select client_limit, seats_in_use from public.admin_billing_coaches() where workspace_id = %L', :'ws_b'),
  $$values (15, 0)$$, 'an empty workspace has no seats in use');
select ok((select trial_ends_at > now() + interval '1 day' from public.admin_billing_coaches() where workspace_id = :'ws'),
  'trial end date comes through');
reset role;

update public.workspace_billing set client_limit_override = 4 where workspace_id = :'ws';
select tests.act_as_aal(:'owner', 'aal2');
select is((select client_limit from public.admin_billing_coaches() where workspace_id = :'ws'), 4, 'a custom limit wins');
reset role;

update public.workspace_billing set status = 'comped', comp_reason = 'partner' where workspace_id = :'ws';
select tests.act_as_aal(:'owner', 'aal2');
select results_eq(format('select client_limit, comp_reason from public.admin_billing_coaches() where workspace_id = %L', :'ws'),
  $$values (null::integer, 'partner')$$, 'comped = unlimited, with the reason');
reset role;

delete from public.workspace_billing where workspace_id = :'ws_b';
select tests.act_as_aal(:'owner', 'aal2');
select results_eq(format('select has_billing, status::text, client_limit from public.admin_billing_coaches() where workspace_id = %L', :'ws_b'),
  $$values (false, null::text, 5)$$, 'no billing row: still listed, limit 5');

-- Paused clients -------------------------------------------------------------------------------------------------------
select results_eq(format('select user_id, name from public.admin_billing_paused(%L)', :'ws'),
  format('values (%L::uuid, %L)', :'pia', 'Pia Paused'), 'the paused client by name');

-- Events -----------------------------------------------------------------------------------------------------------------
select results_eq(format('select razorpay_event_id from public.admin_billing_events(%L)', :'ws'),
  $$values ('ab-ev-2'), ('ab-ev-1')$$, 'events for a workspace, newest first');
select results_eq(format('select razorpay_event_id from public.admin_billing_events(%L, %L)', :'ws', 'payment.failed'),
  $$values ('ab-ev-2')$$, 'filtered by type');
select results_eq($$select razorpay_event_id from public.admin_billing_events(null, 'subscription.activated') where razorpay_event_id like 'ab-%'$$,
  $$values ('ab-ev-3'), ('ab-ev-1')$$, 'all workspaces, one type');
select ok((select count(*) from public.admin_billing_event_types() t where t in ('payment.failed', 'subscription.activated')) = 2,
  'event types for the filter');
reset role;
select is((select count(*)::integer from public.admin_audit_log where admin_id = :'owner'), 0, 'reading is not audited');
select tests.act_as_aal(:'owner', 'aal2');
select results_eq(format('select razorpay_event_id from public.admin_billing_events_export(%L)', :'ws'),
  $$values ('ab-ev-2'), ('ab-ev-1')$$, 'export returns the same rows');
reset role;
select results_eq(format('select action, details from public.admin_audit_log where admin_id = %L', :'owner'),
  format('values (%L, %L::jsonb)', 'export_billing_log', json_build_object('workspace_id', :'ws', 'event_type', null, 'show_test', false, 'flagged_only', false, 'rows', 2)),
  'the export writes one audit row');

-- Test workspaces' events only with Show test accounts --------------------------------------------------------------
update public.workspaces set is_test = true where id = :'ws_b';
select tests.act_as_aal(:'owner', 'aal2');
select is((select count(*)::integer from public.admin_billing_events(null, 'subscription.activated') where razorpay_event_id = 'ab-ev-3'), 0,
  'a test workspace''s events are hidden by default');
select is((select count(*)::integer from public.admin_billing_events(null, 'subscription.activated', 200, true) where razorpay_event_id = 'ab-ev-3'), 1,
  'and shown with p_show_test');
select is((select count(*)::integer from public.admin_billing_events_export(:'ws_b')), 0, 'the export hides them too');
reset role;

-- Payments -------------------------------------------------------------------------------------------------------------
select tests.act_as_aal(:'owner', 'aal2');
select results_eq(format('select amount_minor, currency, status, is_test from public.admin_billing_payments(%L)', :'ws'),
  $$values (149900::bigint, 'INR', 'captured', false)$$, 'payments for a workspace');
select is((select count(*)::integer from public.admin_billing_payments(:'ws', 5000)), 1,
  'a large limit is clamped, not refused');
reset role;

select * from finish();
rollback;
