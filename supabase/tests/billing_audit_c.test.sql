-- Billing audit 21 Dec 2026, PR C (20261222000000_billing_audit_c.sql): buyer details, place of supply from the buyer's
-- state, credit note on refund, live readiness list.
begin;
select plan(17);

update public.app_config set billing_enabled = true, supplier_state_code = '29';
select tests.create_user('cc-c@t.local', 'CC Coach') as c \gset
select tests.create_workspace('CC WS', :'c') as ws \gset
select tests.create_user('cc-o@t.local', 'CC Other') as o \gset
select tests.create_workspace('CC Other WS', :'o') as ws_o \gset
insert into public.billing_payments (razorpay_payment_id, workspace_id, workspace_name, amount_minor, currency, status, paid_at)
values ('cc_1', :'ws', 'CC WS', 118000, 'INR', 'captured', '2026-12-16T10:00:00Z'),
       ('cc_2', :'ws', 'CC WS', 118000, 'INR', 'captured', '2026-12-17T10:00:00Z'),
       ('cc_3', :'ws', 'CC WS', 118000, 'INR', 'captured', '2026-12-18T10:00:00Z');

-- Buyer details --------------------------------------------------------------------------------------------------------
select tests.act_as_aal(:'c', 'aal2');
select lives_ok(format($$select public.set_billing_buyer_details(%L, 'CC Fitness Pvt Ltd', '27AAAAA0000A1Z5', '27')$$, :'ws'), 'the owner sets buyer details');
select throws_ok(format($$select public.set_billing_buyer_details(%L, 'x', '27AAAAA0000A1Z5', '29')$$, :'ws'), '22023', null, 'GSTIN and state must agree');
select throws_ok(format($$select public.set_billing_buyer_details(%L, 'x', 'bad', null)$$, :'ws'), '23514', null, 'a malformed GSTIN is refused');
select throws_ok(format($$select public.set_billing_buyer_details(%L, 'x', null, '27')$$, :'ws_o'), '42501', null, 'not another workspace');
reset role;
select is((select buyer_state_code from public.workspace_billing where workspace_id = :'ws'), '27', 'state stored');
select ok(not has_column_privilege('authenticated', 'public.workspace_billing', 'buyer_gstin', 'select'), 'coaches read the GSTIN only through the app, not the table');

-- Place of supply -------------------------------------------------------------------------------------------------------
select private.billing_issue_invoice((select id from public.billing_payments where razorpay_payment_id = 'cc_1'), 'intra') as inv1 \gset
select results_eq(format($$select place_of_supply, cgst_minor, igst_minor, buyer_name, buyer_gstin, buyer_state_code from public.billing_invoices where id = %L$$, :'inv1'),
  $$values ('inter', 0::bigint, 18000::bigint, 'CC Fitness Pvt Ltd', '27AAAAA0000A1Z5', '27')$$, 'buyer in another state than ours: IGST, details on the invoice');
update public.workspace_billing set buyer_state_code = '29', buyer_gstin = null where workspace_id = :'ws';
select private.billing_issue_invoice((select id from public.billing_payments where razorpay_payment_id = 'cc_2'), 'inter') as inv2 \gset
select is((select place_of_supply from public.billing_invoices where id = :'inv2'), 'intra', 'same state as ours: CGST + SGST (the state wins over the caller)');
update public.workspace_billing set buyer_state_code = null where workspace_id = :'ws';
select private.billing_issue_invoice((select id from public.billing_payments where razorpay_payment_id = 'cc_3'), 'inter') as inv3 \gset
select is((select place_of_supply from public.billing_invoices where id = :'inv3'), 'inter', 'state unknown: the caller''s value as before');

-- Credit note -----------------------------------------------------------------------------------------------------------
select is((select count(*)::int from public.billing_credit_notes), 0, 'no credit note before a refund');
update public.billing_payments set status = 'refunded' where razorpay_payment_id = 'cc_1';
select results_eq(format($$select number, amount_minor, igst_minor, is_test from public.billing_credit_notes where billing_invoice_id = %L$$, :'inv1'),
  $$values ('CNT/26-27/000001', 118000::bigint, 18000::bigint, true)$$, 'a refund makes one credit note in the test series');
update public.billing_payments set status = 'refunded' where razorpay_payment_id = 'cc_1';
update public.billing_payments set status = 'captured' where razorpay_payment_id = 'cc_1';
update public.billing_payments set status = 'refunded' where razorpay_payment_id = 'cc_1';
select is((select count(*)::int from public.billing_credit_notes where billing_invoice_id = :'inv1'), 1, 'never two for the same invoice');
update public.billing_payments set status = 'dispute_lost' where razorpay_payment_id = 'cc_2';
select is((select number from public.billing_credit_notes where billing_invoice_id = :'inv2'), 'CNT/26-27/000002', 'a lost dispute too; the series goes on');
select is(char_length((select number from public.billing_credit_notes where billing_invoice_id = :'inv2')), 16, '16 characters');
select ok(not has_table_privilege('authenticated', 'public.billing_credit_notes', 'select'), 'coaches cannot read the table');

-- Readiness -------------------------------------------------------------------------------------------------------------
select is((select count(*)::int from public.billing_live_readiness()), 1, 'invoice switch off: one problem (our state is set)');
update public.app_config set billing_invoices_live = true;
select is((select count(*)::int from public.billing_live_readiness()), 0, 'ready');

select * from finish();
rollback;
