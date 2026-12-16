-- Billing Step 3, PR 2 (20261216600000_billing_apply.sql): invoice numbers are gap-free per financial year and series
-- (a second allocation waits for the first; a rolled-back one leaves no gap), test vs live series by
-- app_config.billing_invoices_live, one invoice per captured payment, GST split as shared/billing/tax.ts, and invoices
-- survive the workspace's deletion (tax records).
begin;
select plan(24);

-- Allocation ----------------------------------------------------------------------------------------------------------
select is(private.billing_alloc_invoice_no('2030-31', true), 'TST/30-31/000001', 'first test number');
select is(private.billing_alloc_invoice_no('2030-31', true), 'TST/30-31/000002', 'second test number');
do $$
begin
  perform private.billing_alloc_invoice_no('2030-31', true);
  raise exception 'roll this back';
exception when others then null;
end;
$$;
select is(private.billing_alloc_invoice_no('2030-31', true), 'TST/30-31/000003', 'a rolled-back allocation leaves no gap');
select is(private.billing_alloc_invoice_no('2030-31', false), 'SOV/30-31/000001', 'the live series counts on its own');
select is(char_length(private.billing_alloc_invoice_no('2030-31', false)), 16, 'numbers are 16 characters (GST limit)');
select is(private.billing_alloc_invoice_no('2031-32', true), 'TST/31-32/000001', 'a new financial year starts at 1');
select throws_ok($$select private.billing_alloc_invoice_no('2030', true)$$, '22023', null, 'a malformed year is refused');
update public.billing_invoice_counters set next_no = 1000000 where fy = '2031-32' and prefix = 'TST';
select throws_ok($$select private.billing_alloc_invoice_no('2031-32', true)$$, '23514', null,
  'past 999999 is refused, never wrapped');

-- Two allocations at once: the counter row is taken with INSERT ... ON CONFLICT DO UPDATE and stays locked until the
-- allocating transaction ends, so a second session's allocation waits (and then reads the committed or rolled-back
-- value: no duplicate, no gap). Local stack credentials only (the CLI's default postgres password).
create extension if not exists dblink with schema extensions;
select private.billing_alloc_invoice_no('2032-33', true);
select inet_server_addr() as dbhost \gset
select extensions.dblink_connect('inv2',
  format('host=%s port=5432 dbname=postgres user=postgres password=postgres', :'dbhost'));
select extensions.dblink_send_query('inv2', $$select private.billing_alloc_invoice_no('2032-33', true)$$);
select pg_sleep(0.5);
select is(extensions.dblink_is_busy('inv2'), 1, 'a concurrent allocation of the same series waits for this one');
select extensions.dblink_cancel_query('inv2');
select extensions.dblink_disconnect('inv2');

-- Financial year in India time ------------------------------------------------------------------------------------------
select is(private.billing_fy('2027-03-31T18:29:59Z'), '2026-27', '31 March 23:59 IST is still 2026-27');
select is(private.billing_fy('2027-03-31T18:30:00Z'), '2027-28', '1 April 00:00 IST starts 2027-28');

-- Invoices from payments ----------------------------------------------------------------------------------------------
update public.app_config set billing_enabled = true;
select tests.create_user('inv-c@t.local', 'Inv Coach') as c \gset
select tests.create_workspace('Inv WS', :'c') as ws \gset
insert into public.billing_payments (razorpay_payment_id, workspace_id, workspace_name, amount_minor, currency, status, paid_at)
values ('ip_1', :'ws', 'Inv WS', 199900, 'INR', 'captured', '2026-12-16T10:00:00Z'),
       ('ip_2', :'ws', 'Inv WS', 249900, 'INR', 'captured', '2026-12-16T10:00:00Z'),
       ('ip_3', :'ws', 'Inv WS', 3900, 'USD', 'captured', '2026-12-16T10:00:00Z'),
       ('ip_4', :'ws', 'Inv WS', 3900, 'USD', 'failed', '2026-12-16T10:00:00Z'),
       ('ip_5', :'ws', 'Inv WS', 149900, 'INR', 'captured', '2026-12-16T10:00:00Z');

select private.billing_issue_invoice((select id from public.billing_payments where razorpay_payment_id = 'ip_1'), null) as inv1 \gset
select results_eq(format($$select number, is_test, taxable_minor, cgst_minor, sgst_minor, igst_minor, place_of_supply
  from public.billing_invoices where id = %L$$, :'inv1'),
  $$values ('TST/26-27/000001', true, 169407::bigint, 15246::bigint, 15247::bigint, 0::bigint, 'intra')$$,
  'switch off: a TST/ test invoice, intra-state 9 + 9');
select is(private.billing_issue_invoice((select id from public.billing_payments where razorpay_payment_id = 'ip_1'), null),
  :'inv1'::uuid, 'one invoice per payment');
select is((select tax_minor from public.billing_payments where razorpay_payment_id = 'ip_1'), 30493::bigint,
  'the payment carries its GST');

select private.billing_issue_invoice((select id from public.billing_payments where razorpay_payment_id = 'ip_2'), 'inter') as inv2 \gset
select results_eq(format($$select taxable_minor, cgst_minor, sgst_minor, igst_minor, place_of_supply
  from public.billing_invoices where id = %L$$, :'inv2'),
  $$values (211780::bigint, 0::bigint, 0::bigint, 38120::bigint, 'inter')$$, 'inter-state: IGST 18');

select private.billing_issue_invoice((select id from public.billing_payments where razorpay_payment_id = 'ip_3'), null) as inv3 \gset
select results_eq(format($$select currency, taxable_minor, cgst_minor + sgst_minor + igst_minor, place_of_supply
  from public.billing_invoices where id = %L$$, :'inv3'),
  $$values ('USD', 3900::bigint, 0::bigint, 'export')$$, 'USD: export, no GST');
select is(private.billing_issue_invoice((select id from public.billing_payments where razorpay_payment_id = 'ip_4'), null),
  null, 'a failed payment gets no invoice');

update public.app_config set billing_invoices_live = true;
select private.billing_issue_invoice((select id from public.billing_payments where razorpay_payment_id = 'ip_5'), null) as inv5 \gset
select results_eq(format($$select number, is_test from public.billing_invoices where id = %L$$, :'inv5'),
  $$values ('SOV/26-27/000001', false)$$, 'switch on: the live SOV/ series');
select is((select count(*)::int from public.billing_invoices where workspace_id = :'ws'), 4, 'four invoices');

select throws_ok(format($$update public.billing_payments set status = 'refunded' where id = (select billing_payment_id
  from public.billing_invoices where id = %L); delete from public.billing_payments where razorpay_payment_id = 'ip_1'$$,
  :'inv1'), '23503', null, 'an invoiced payment cannot be deleted');

-- Survive the workspace -------------------------------------------------------------------------------------------------
delete from public.workspaces where id = :'ws';
select is((select count(*)::int from public.billing_invoices where id in (:'inv1', :'inv2', :'inv3', :'inv5')), 4,
  'workspace deleted: invoices kept');
select is((select workspace_id from public.billing_invoices where id = :'inv1'), null, 'workspace deleted: link cleared');
select is((select workspace_name from public.billing_invoices where id = :'inv1'), 'Inv WS',
  'workspace deleted: name snapshot kept');
select is((select count(*)::int from public.billing_payments where razorpay_payment_id like 'ip_%'), 5,
  'workspace deleted: payments kept');

select * from finish();
rollback;
