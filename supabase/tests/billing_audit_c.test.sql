-- Billing audit 21 Dec 2026, PR C (20261224245000_billing_audit_c.sql): buyer details, place of supply from the buyer's
-- state, credit note on refund, live readiness list.
begin;
select plan(30);

update public.app_config set billing_enabled = true, supplier_state_code = '29';
select tests.create_user('cc-c@t.local', 'CC Coach') as c \gset
select tests.create_workspace('CC WS', :'c') as ws \gset
select tests.create_user('cc-o@t.local', 'CC Other') as o \gset
select tests.create_user('cc-s@t.local', 'CC Staff') as st \gset
select tests.create_user('cc-k@t.local', 'CC Client') as cl \gset
select tests.create_workspace('CC Other WS', :'o') as ws_o \gset
insert into public.billing_payments (razorpay_payment_id, workspace_id, workspace_name, amount_minor, currency, status, paid_at)
values ('cc_1', :'ws', 'CC WS', 118000, 'INR', 'captured', '2026-12-16T10:00:00Z'),
       ('cc_2', :'ws', 'CC WS', 118000, 'INR', 'captured', '2026-12-17T10:00:00Z'),
       ('cc_3', :'ws', 'CC WS', 118000, 'INR', 'captured', '2026-12-18T10:00:00Z');

select tests.add_client(:'ws', :'cl');
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws', :'st', 'staff');

-- What the caller and the log get to see of a refused call: the code, the message and the detail.
create function tests.refusal(p_ws uuid, p_name text, p_gstin text, p_state text) returns text language plpgsql as $$
declare v_code text; v_message text; v_detail text;
begin
  perform public.set_billing_buyer_details(p_ws, p_name, p_gstin, p_state);
  return 'saved';
exception when others then
  get stacked diagnostics v_code = returned_sqlstate, v_message = message_text, v_detail = pg_exception_detail;
  return concat_ws('|', v_code, v_message, v_detail);
end $$;
grant execute on function tests.refusal(uuid, text, text, text) to authenticated;

-- Buyer details --------------------------------------------------------------------------------------------------------
select tests.act_as_aal(:'c', 'aal2');
select lives_ok(format($$select public.set_billing_buyer_details(%L, 'CC Fitness Pvt Ltd', '27AAAAA0000A1Z5', '27')$$, :'ws'), 'the owner sets buyer details');
select throws_ok(format($$select public.set_billing_buyer_details(%L, 'x', '27AAAAA0000A1Z5', '29')$$, :'ws'), '22023', null, 'GSTIN and state must agree');
select is(tests.refusal(:'ws', 'x', '27-not-a-gstin', null), '22023|not a GSTIN|', 'a malformed GSTIN is refused, and the error names no value');
select is(tests.refusal(:'ws', 'x', null, '99'), '22023|not a state code|', 'a wrong state code: the same');
select is(tests.refusal(:'ws', 'x', '00AAAAA0000A1Z5', null), '22023|not a state code|', 'a GSTIN of a state that does not exist: the same');
select is(tests.refusal(:'ws', repeat('x', 201), null, '27'), '22023|the name is too long|', 'a name that is too long: the same');
select throws_ok(format($$select public.set_billing_buyer_details(%L, 'x', null, '27')$$, :'ws_o'), '42501', null, 'not another workspace');
reset role;
select is((select buyer_state_code from public.workspace_billing where workspace_id = :'ws'), '27', 'state stored');
update public.app_config set billing_enabled = false;
select tests.act_as_aal(:'c', 'aal2');
select is(tests.refusal(:'ws', 'x', null, '27'), '55000|billing is switched off|', 'refused while billing is off');
reset role;
update public.app_config set billing_enabled = true;
select ok(not has_column_privilege('authenticated', 'public.workspace_billing', col, 'select'), 'coaches cannot read ' || col)
from unnest(array['buyer_gstin', 'buyer_legal_name', 'buyer_state_code']) col;
select tests.act_as_aal(:'st', 'aal2');
select throws_ok(format($$select public.set_billing_buyer_details(%L, 'x', null, '27')$$, :'ws'), '42501', null, 'staff of the same workspace cannot');
reset role;
select tests.act_as(:'cl');
select throws_ok(format($$select public.set_billing_buyer_details(%L, 'x', null, '27')$$, :'ws'), '42501', null, 'a client cannot');
reset role;
select tests.act_as_anon();
select throws_ok(format($$select public.set_billing_buyer_details(%L, 'x', null, '27')$$, :'ws'), '42501', null, 'anon cannot');
reset role;
select throws_ok($$update public.workspace_billing set buyer_state_code = '00'$$, '23514', null, 'state code 00 is not a state');
select throws_ok($$update public.workspace_billing set buyer_state_code = '99'$$, '23514', null, 'state code 99 is not accepted');
select tests.act_as_aal(:'c', 'aal2');
select throws_ok(format($$select public.set_billing_buyer_details(%L, 'x', null, '27')$$, gen_random_uuid()), '42501', null, 'a workspace that does not exist: refused');
reset role;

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
select is((select count(*)::int from public.billing_live_readiness()), 2, 'invoice switch off, and CC WS paid in INR with no buyer state: two problems');
update public.workspace_billing set buyer_state_code = '27' where workspace_id = :'ws';
update public.app_config set billing_invoices_live = true;
select is((select count(*)::int from public.billing_live_readiness()), 0, 'ready');

select * from finish();
rollback;
