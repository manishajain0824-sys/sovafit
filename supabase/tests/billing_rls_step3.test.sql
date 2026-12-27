-- Billing Step 3, PR 2 (20261217100000_billing_apply.sql): nobody signed in (coach of A, staff of A, client of A, coach
-- of B) and nobody anonymous can read or write the billing tables directly; payments and invoices reach a coach only
-- through the owner-only RPCs, for their own workspace; the state writer is service-role only; every new function has
-- an empty search_path and no grant to anon / public.
begin;
select plan(36);

-- Tries select / insert / update / delete on each billing table; returns how many were refused with 42501.
create or replace function tests.r3_denied() returns integer language plpgsql as $$
declare
  t record;
  n integer := 0;
begin
  for t in select * from (values ('billing_invoices', 'id'), ('billing_invoice_counters', 'fy'),
      ('billing_checkout_attempts', 'id'), ('billing_events', 'id'), ('billing_payments', 'id')) v(tbl, col) loop
    begin execute format('select count(*) from public.%I', t.tbl);
    exception when insufficient_privilege then n := n + 1; end;
    begin execute format('insert into public.%I default values', t.tbl);
    exception when insufficient_privilege then n := n + 1; end;
    begin execute format('update public.%I set %I = %I', t.tbl, t.col, t.col);
    exception when insufficient_privilege then n := n + 1; end;
    begin execute format('delete from public.%I', t.tbl);
    exception when insufficient_privilege then n := n + 1; end;
  end loop;
  return n;
end;
$$;
grant execute on function tests.r3_denied() to authenticated, anon;

select tests.create_user('r3-a@t.local', 'R3 Owner A') as owner_a \gset
select tests.create_user('r3-s@t.local', 'R3 Staff A') as staff_a \gset
select tests.create_user('r3-k@t.local', 'R3 Client A') as client_a \gset
select tests.create_user('r3-b@t.local', 'R3 Owner B') as owner_b \gset
select tests.create_workspace('R3 A', :'owner_a') as ws_a \gset
select tests.create_workspace('R3 B', :'owner_b') as ws_b \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws_a', :'staff_a', 'staff');
select tests.add_client(:'ws_a', :'client_a');

update public.app_config set billing_enabled = true;
insert into public.billing_payments (razorpay_payment_id, workspace_id, workspace_name, amount_minor, currency, status,
  card_last4, upi_id, paid_at)
values ('r3_pa', :'ws_a', 'R3 A', 149900, 'INR', 'captured', '4242', 'someone@okbank', now()),
       ('r3_pb', :'ws_b', 'R3 B', 199900, 'INR', 'captured', '1111', null, now());
select private.billing_issue_invoice(id, null) from public.billing_payments where razorpay_payment_id = 'r3_pa';
select private.billing_issue_invoice(id, null) from public.billing_payments where razorpay_payment_id = 'r3_pb';
insert into public.billing_events (razorpay_event_id, event_type, payload, workspace_id) values ('r3_e', 'x', '{}', :'ws_a');
insert into public.billing_checkout_attempts (workspace_id, razorpay_subscription_id, tier_code, interval, market)
values (:'ws_a', 'r3_sub', 'solo', 'month', 'inr');

-- Grants and RLS ------------------------------------------------------------------------------------------------------
select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relname in ('billing_invoices', 'billing_invoice_counters', 'billing_checkout_attempts')
    and c.relrowsecurity), 3, 'RLS is on for the three new tables');
select ok(has_table_privilege('service_role', 'public.billing_invoices', 'select')
  and not has_table_privilege('service_role', 'public.billing_invoices', 'insert')
  and not has_table_privilege('service_role', 'public.billing_invoices', 'update')
  and not has_table_privilege('service_role', 'public.billing_invoices', 'delete'),
  'invoices: the service role reads only (numbers come from billing_apply)');
select ok(has_table_privilege('service_role', 'public.billing_invoice_counters', 'select')
  and not has_table_privilege('service_role', 'public.billing_invoice_counters', 'update'),
  'invoice counters: the service role reads only');
select ok(has_table_privilege('service_role', 'public.billing_checkout_attempts', 'select')
  and not has_table_privilege('service_role', 'public.billing_checkout_attempts', 'insert'),
  'checkout attempts: the service role reads only (written by billing_checkout_record)');
select is((select count(*)::int from information_schema.role_table_grants
  where table_schema = 'public' and grantee in ('anon', 'authenticated', 'PUBLIC')
    and table_name in ('billing_invoices', 'billing_invoice_counters', 'billing_checkout_attempts', 'billing_events',
                       'billing_payments')), 0, 'no grant at all to anon, authenticated or public');

-- Direct access, as each kind of user ---------------------------------------------------------------------------------
select tests.act_as(:'owner_a');
select is(tests.r3_denied(), 20, 'owner of A: every select/insert/update/delete on the 5 billing tables refused');
reset role;
select tests.act_as(:'staff_a');
select is(tests.r3_denied(), 20, 'staff of A: all 20 refused');
reset role;
select tests.act_as(:'client_a');
select is(tests.r3_denied(), 20, 'client of A: all 20 refused');
reset role;
select tests.act_as(:'owner_b');
select is(tests.r3_denied(), 20, 'owner of B: all 20 refused');
reset role;
select tests.act_as_anon();
select is(tests.r3_denied(), 20, 'anonymous: all 20 refused');
reset role;

-- Owner-only reads ----------------------------------------------------------------------------------------------------
select tests.act_as(:'owner_a');
select results_eq(format($$select amount_minor, card_last4, invoice_number from public.my_billing_payments(%L)$$, :'ws_a'),
  $$values (149900::bigint, '4242', 'TST/26-27/000001')$$, 'owner of A: A''s payment only, with its invoice');
select results_eq(format($$select number, amount_minor from public.my_billing_invoices(%L)$$, :'ws_a'),
  $$values ('TST/26-27/000001', 149900::bigint)$$, 'owner of A: A''s invoice only');
select throws_ok(format($$select * from public.my_billing_payments(%L)$$, :'ws_b'), '42501', null,
  'owner of A: B''s payments refused');
select throws_ok(format($$select * from public.my_billing_invoices(%L)$$, :'ws_b'), '42501', null,
  'owner of A: B''s invoices refused');
select throws_ok(format($$select public.billing_apply(%L, 'ignore', '{}', 'r3_e')$$, :'ws_a'), '42501', null,
  'owner of A: billing_apply not executable');
select throws_ok(format($$select public.billing_checkout_prepare(%L, %L, 'solo', 'month')$$, :'ws_a', :'owner_a'), '42501',
  null, 'owner of A: checkout guard not callable directly (only through the edge function)');
select throws_ok(format($$select private.billing_apply(%L, 'ignore', '{}', 'r3_e')$$, :'ws_a'), '42501', null,
  'owner of A: private.billing_apply not reachable');
reset role;

select tests.act_as(:'staff_a');
select throws_ok(format($$select * from public.my_billing_payments(%L)$$, :'ws_a'), '42501', null,
  'staff of A (a coach, not the owner): payments refused');
select throws_ok(format($$select * from public.my_billing_invoices(%L)$$, :'ws_a'), '42501', null,
  'staff of A: invoices refused');
reset role;

select tests.act_as(:'client_a');
select throws_ok(format($$select * from public.my_billing_payments(%L)$$, :'ws_a'), '42501', null,
  'client of A: payments refused');
select throws_ok(format($$select * from public.my_billing_invoices(%L)$$, :'ws_a'), '42501', null,
  'client of A: invoices refused');
reset role;

select tests.act_as(:'owner_b');
select throws_ok(format($$select * from public.my_billing_payments(%L)$$, :'ws_a'), '42501', null,
  'owner of B: A''s payments refused');
select throws_ok(format($$select * from public.my_billing_invoices(%L)$$, :'ws_a'), '42501', null,
  'owner of B: A''s invoices refused');
select is((select count(*)::int from public.my_billing_invoices(:'ws_b')), 1, 'owner of B: own invoice only');
reset role;

select tests.act_as_anon();
select throws_ok(format($$select * from public.my_billing_payments(%L)$$, :'ws_a'), '42501', null,
  'anonymous: payments refused');
select throws_ok(format($$select * from public.my_billing_invoices(%L)$$, :'ws_a'), '42501', null,
  'anonymous: invoices refused');
reset role;

-- An owner whose coach session was never vouched (two-step not passed) is not let in either.
select tests.act_as_session(:'owner_a', gen_random_uuid());
select throws_ok(format($$select * from public.my_billing_payments(%L)$$, :'ws_a'), '42501', null,
  'owner of A without a vouched session: refused');
reset role;

select ok(not ('upi_id' = any (p.proargnames)) and not ('razorpay_payment_id' = any (p.proargnames))
  and not ('fee_minor' = any (p.proargnames)), 'my_billing_payments returns no UPI id, Razorpay id or fee')
from pg_proc p where p.oid = 'public.my_billing_payments(uuid)'::regprocedure;

-- Functions: who may run them, search_path, security definer ---------------------------------------------------------
create temp table r3_fns (sig text, definer boolean) on commit drop;
insert into r3_fns values
  ('private.is_workspace_owner(uuid)', true), ('private.billing_fy(timestamptz)', false),
  ('private.billing_alloc_invoice_no(text, boolean)', true), ('private.billing_issue_invoice(uuid, text)', true),
  ('private.billing_apply(uuid, text, jsonb, text)', true), ('public.billing_apply(uuid, text, jsonb, text)', true),
  ('private.billing_checkout_tier(uuid, uuid, public.billing_tier, public.billing_interval)', true),
  ('public.billing_checkout_prepare(uuid, uuid, public.billing_tier, public.billing_interval)', true),
  ('public.billing_checkout_record(uuid, uuid, text, public.billing_tier, public.billing_interval)', true),  -- closed by 20261224235000
  ('public.billing_checkout_record(uuid, uuid, text, public.billing_tier, public.billing_interval, text, bigint, text)', true),  -- closed by 20261224242000
  ('public.billing_checkout_record(uuid, uuid, text, public.billing_tier, public.billing_interval, text, bigint, text, timestamptz)', true),
  ('public.my_billing_payments(uuid)', true), ('public.my_billing_invoices(uuid)', true);

select is((select count(*)::int from r3_fns f join pg_proc p on p.oid = f.sig::regprocedure
  where p.proconfig is null or not ('search_path=""' = any (p.proconfig))), 0, 'every new function: search_path = ''''');
select is((select count(*)::int from r3_fns f join pg_proc p on p.oid = f.sig::regprocedure
  where p.prosecdef <> f.definer), 0, 'security definer exactly where intended');
select is((select count(*)::int from r3_fns f where has_function_privilege('anon', f.sig, 'execute')), 0,
  'anon may run none of them');
select is((select count(*)::int from r3_fns f join pg_proc p on p.oid = f.sig::regprocedure
  where exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0)), 0,
  'public (every role) may run none of them');
select is((select array_agg(f.sig order by f.sig) from r3_fns f where has_function_privilege('authenticated', f.sig, 'execute')),
  array['public.my_billing_invoices(uuid)', 'public.my_billing_payments(uuid)'],
  'signed-in users may run only the two owner-only reads');
select is((select array_agg(f.sig order by f.sig) from r3_fns f where has_function_privilege('service_role', f.sig, 'execute')),
  array['public.billing_apply(uuid, text, jsonb, text)',
        'public.billing_checkout_prepare(uuid, uuid, public.billing_tier, public.billing_interval)',
        'public.billing_checkout_record(uuid, uuid, text, public.billing_tier, public.billing_interval, text, bigint, text, timestamptz)'],
  'the service role runs only the three public entry points (nothing in private)');
select ok(not has_function_privilege('authenticated', 'public.billing_apply(uuid, text, jsonb, text)', 'execute')
  and not has_function_privilege('anon', 'public.billing_apply(uuid, text, jsonb, text)', 'execute'),
  'billing_apply: not executable by signed-in or anonymous users');

-- Switch columns are readable (the website shows "Plans open soon") but not writable by users.
select ok(not has_column_privilege('authenticated', 'public.app_config', 'billing_usd_checkout', 'update')
  and not has_column_privilege('authenticated', 'public.app_config', 'billing_invoices_live', 'update'),
  'the new switches: users cannot change them');

select * from finish();
rollback;
