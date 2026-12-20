-- Coach referrals, R2 (20261219600000_referrals_schema.sql): nobody signed in (owner, staff or client of A, owner of
-- B) and nobody anonymous can touch referrals or referral_credits directly; the owner-only RPCs refuse staff, clients,
-- other workspaces and anon, and show no payment data; attach_referral refuses self, test/comped, already referred,
-- mutual chains and late codes; the cap of 3 counts expired months and not admin months; what is kept when a
-- workspace is deleted; every new function has an empty search_path and the right grants.
begin;
select plan(94);

-- select / insert / update / delete on both tables; how many were refused with 42501.
create or replace function tests.rf_denied() returns integer language plpgsql as $$
declare
  t text;
  n integer := 0;
begin
  foreach t in array array['referrals', 'referral_credits'] loop
    begin execute format('select count(*) from public.%I', t);
    exception when insufficient_privilege then n := n + 1; end;
    begin execute format('insert into public.%I default values', t);
    exception when insufficient_privilege then n := n + 1; end;
    begin execute format('update public.%I set id = id', t);
    exception when insufficient_privilege then n := n + 1; end;
    begin execute format('delete from public.%I', t);
    exception when insufficient_privilege then n := n + 1; end;
  end loop;
  return n;
end;
$$;
-- The SQLSTATE a statement raises, or 'ok'.
create or replace function tests.rf_run(q text) returns text language plpgsql as $$
begin
  execute q;
  return 'ok';
exception when others then
  return sqlstate;
end;
$$;
grant execute on function tests.rf_denied(), tests.rf_run(text) to authenticated, anon;

select tests.create_user('ref.a@gmail.com', 'Asha Rao') as owner_a \gset
select tests.create_user('rf-s@t.local', 'RF Staff') as staff_a \gset
select tests.create_user('rf-k@t.local', 'RF Client') as client_a \gset
select tests.create_user('rf-b@t.local', 'Rob   van Bose') as owner_b \gset
select tests.create_user('refa+promo@googlemail.com', 'Same Person') as owner_e \gset
select tests.create_user('rf-h@t.local', 'Hana') as owner_h \gset
select tests.create_user('rf-x@t.local', '') as owner_x \gset
select tests.create_workspace('RF A', :'owner_a') as ws_a \gset
select tests.create_workspace('RF B', :'owner_b') as ws_b \gset
select tests.create_workspace('RF A2', :'owner_a') as ws_a2 \gset
select tests.create_workspace('RF E', :'owner_e') as ws_e \gset
select tests.create_workspace('RF H', :'owner_h') as ws_h \gset
select tests.create_workspace('RF T', :'owner_x') as ws_t \gset
select tests.create_workspace('RF L', :'owner_x') as ws_l \gset
select tests.create_workspace('RF P', :'owner_x') as ws_p \gset
select tests.create_workspace('RF X1', :'owner_x') as ws_x1 \gset
select tests.create_workspace('RF X2', :'owner_x') as ws_x2 \gset
select tests.create_workspace('RF X3', :'owner_x') as ws_x3 \gset
select tests.create_workspace('RF Y1', :'owner_x') as ws_y1 \gset
select tests.create_workspace('RF Y2', :'owner_x') as ws_y2 \gset
select tests.create_workspace('RF Y3', :'owner_x') as ws_y3 \gset
select tests.create_workspace('RF Y4', :'owner_x') as ws_y4 \gset
select tests.create_user('rf-y@t.local', 'Yan Li') as owner_y \gset
select tests.create_workspace('RF Y5', :'owner_y') as ws_y5 \gset
select tests.create_workspace('RF Y6', :'owner_x') as ws_y6 \gset
select tests.create_workspace('RF Y7', :'owner_x') as ws_y7 \gset
select tests.create_workspace('RF Z', :'owner_x') as ws_z \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws_a', :'staff_a', 'staff');
select tests.add_client(:'ws_a', :'client_a');
update public.workspaces set is_test = true where id = :'ws_t';
update public.workspaces set created_at = now() - interval '8 days' where id = :'ws_l';
insert into public.billing_payments (razorpay_payment_id, workspace_id, workspace_name, amount_minor, currency, status, paid_at)
values ('rf_pp', :'ws_p', 'RF P', 149900, 'INR', 'captured', now());

-- Structure and grants ------------------------------------------------------------------------------------------------
select ok((select relrowsecurity from pg_class where oid = 'public.referral_credits'::regclass), 'referral_credits has RLS on');
select is((select count(*)::int from information_schema.role_table_grants
  where table_schema = 'public' and table_name in ('referrals', 'referral_credits')
    and grantee in ('anon', 'authenticated', 'PUBLIC')), 0, 'no table grant to anon, authenticated or public');
select ok(has_table_privilege('service_role', 'public.referral_credits', 'select')
  and not has_table_privilege('service_role', 'public.referral_credits', 'insert')
  and not has_table_privilege('service_role', 'public.referral_credits', 'update')
  and not has_table_privilege('service_role', 'public.referral_credits', 'delete'), 'credits: the service role reads only');
select ok(has_table_privilege('service_role', 'public.referrals', 'select')
  and not has_table_privilege('service_role', 'public.referrals', 'insert')
  and not has_table_privilege('service_role', 'public.referrals', 'update')
  and not has_table_privilege('service_role', 'public.referrals', 'delete'), 'referrals: the service role reads only now');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where p.proname in ('referrals_enabled', 'referral_credits_before_insert', 'referral_credits_before_update',
      'referral_credits_sync_cache', 'referrals_party_deleted', 'normalise_referral_code', 'ensure_referral_code',
      'referral_display_name', 'attach_referral', 'my_referral_code', 'my_referrals',
      'my_referral_credits')
    and n.nspname in ('public', 'private') and coalesce(p.proconfig, '{}') @> array['search_path=""']), 12,
  'all 12 new functions run with an empty search_path');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  cross join unnest(array['anon', 'authenticated', 'service_role']) r(role)
  where n.nspname = 'private' and p.proname in ('referrals_enabled', 'normalise_referral_code', 'ensure_referral_code',
      'referral_display_name', 'attach_referral')
    and has_function_privilege(r.role, p.oid, 'execute')), 0,
  'no API role can run the private referral functions (attach_referral included)');
select ok(not has_function_privilege('anon', 'public.my_referral_code(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.my_referrals(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.my_referral_credits(uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.my_referrals(uuid)', 'execute'),
  'the three coach RPCs: authenticated only, never anon');

-- Direct table access, as each kind of user ---------------------------------------------------------------------------
select tests.act_as(:'owner_a');
select is(tests.rf_denied(), 8, 'owner of A: every select/insert/update/delete on both tables refused');
reset role;
select tests.act_as(:'staff_a');
select is(tests.rf_denied(), 8, 'staff of A: all 8 refused');
reset role;
select tests.act_as(:'client_a');
select is(tests.rf_denied(), 8, 'client of A: all 8 refused');
reset role;
select tests.act_as(:'owner_b');
select is(tests.rf_denied(), 8, 'owner of B: all 8 refused');
reset role;
select tests.act_as_anon();
select is(tests.rf_denied(), 8, 'anonymous: all 8 refused');
reset role;

-- Switched off --------------------------------------------------------------------------------------------------------
update public.app_config set billing_enabled = true, referrals_enabled = false;
select tests.act_as(:'owner_a');
select is(tests.rf_run(format('select public.my_referral_code(%L)', :'ws_a')), '55000', 'referrals off: no code');
select is(tests.rf_run(format('select * from public.my_referrals(%L)', :'ws_a')), '55000', 'referrals off: no list');
select is(tests.rf_run(format('select * from public.my_referral_credits(%L)', :'ws_a')), '55000', 'referrals off: no months');
reset role;
select is(private.attach_referral(:'ws_b', 'ABCDEFGH'), 'off', 'referrals off: attach writes nothing');
update public.app_config set billing_enabled = false, referrals_enabled = true;
select is(private.attach_referral(:'ws_b', 'ABCDEFGH'), 'off', 'billing off: referrals are off too');
update public.app_config set billing_enabled = true, referrals_enabled = true;

-- Codes ---------------------------------------------------------------------------------------------------------------
select is(private.normalise_referral_code(' abcd-efgh '), 'ABCDEFGH', 'codes: spaces and dashes dropped, upper case');
select is(private.normalise_referral_code('ABCDEFG0'), null::text, 'codes: 0 is not a code letter');
select is(private.normalise_referral_code('ABCDEFGHJ'), null::text, 'codes: exactly 8 letters');
select is(private.normalise_referral_code(null), null::text, 'codes: null is not a code');

select tests.act_as(:'owner_a');
select public.my_referral_code(:'ws_a') as code_a \gset
select matches(:'code_a'::text, '^[A-HJ-NP-Z2-9]{8}$', 'the owner gets an 8-letter code without look-alikes');
select is(public.my_referral_code(:'ws_a'), :'code_a', 'the same code every time');
reset role;
select is((select referral_code from public.workspace_billing where workspace_id = :'ws_a'), :'code_a', 'stored on the billing row');
select tests.act_as(:'owner_a');
select is(tests.rf_run(format('select status, trial_ends_at from public.workspace_billing where workspace_id = %L', :'ws_a')),
  'ok', 'the owner still reads status and trial end (billing-read.ts)');
select is(tests.rf_run('select referral_code from public.workspace_billing'), '42501',
  'the referral columns of workspace_billing are not readable directly, even by the owner (RPC only)');
reset role;
select tests.act_as(:'staff_a');
select is(tests.rf_run('select referral_code from public.workspace_billing'), '42501', 'staff of A cannot read the code');
select is(tests.rf_run('select free_months_earned, free_months_used from public.workspace_billing'), '42501',
  'staff of A cannot read the free months');
select is(tests.rf_run('select * from public.workspace_billing'), '42501', 'nor with select *');
reset role;

select tests.act_as(:'staff_a');
select is(tests.rf_run(format('select public.my_referral_code(%L)', :'ws_a')), '42501', 'staff of A: no code');
select is(tests.rf_run(format('select * from public.my_referrals(%L)', :'ws_a')), '42501', 'staff of A: no list');
select is(tests.rf_run(format('select * from public.my_referral_credits(%L)', :'ws_a')), '42501', 'staff of A: no credits');
reset role;
select tests.act_as(:'client_a');
select is(tests.rf_run(format('select public.my_referral_code(%L)', :'ws_a')), '42501', 'client of A: no code');
select is(tests.rf_run(format('select * from public.my_referrals(%L)', :'ws_a')), '42501', 'client of A: no list');
reset role;
select tests.act_as(:'owner_b');
select is(tests.rf_run(format('select public.my_referral_code(%L)', :'ws_a')), '42501', 'owner of B: not A''s code');
select is(tests.rf_run(format('select * from public.my_referrals(%L)', :'ws_a')), '42501', 'owner of B: not A''s list');
select is(tests.rf_run(format('select * from public.my_referral_credits(%L)', :'ws_a')), '42501', 'owner of B: not A''s credits');
reset role;
select tests.act_as_anon();
select is(tests.rf_run(format('select public.my_referral_code(%L)', :'ws_a')), '42501', 'anonymous: no code');
reset role;
select tests.act_as(:'owner_x');
select is(tests.rf_run(format('select public.my_referral_code(%L)', :'ws_t')), '42501', 'a test workspace has no code');
reset role;
update public.workspace_billing set status = 'comped' where workspace_id = :'ws_x3';
select tests.act_as(:'owner_x');
select is(tests.rf_run(format('select public.my_referral_code(%L)', :'ws_x3')), '42501', 'a comped workspace has no code');
reset role;
update public.workspace_billing set status = 'trialing' where workspace_id = :'ws_x3';

-- Attaching a code at sign-up -----------------------------------------------------------------------------------------
select is(private.attach_referral(:'ws_b', 'ZZZZZZZZ'), 'unknown', 'an unknown code');
select is(private.attach_referral(:'ws_b', 'nonsense'), 'unknown', 'not a code at all');
select is(private.attach_referral(:'ws_a', :'code_a'), 'self', 'a workspace cannot use its own code');
select is(private.attach_referral(:'ws_a2', :'code_a'), 'self', 'the same owner''s second workspace cannot');
select is(private.attach_referral(:'ws_e', :'code_a'), 'self', 'the same email written differently (dots, +tag, googlemail) cannot');
select is(private.attach_referral(:'ws_t', :'code_a'), 'not_allowed', 'a test workspace cannot be referred');
select private.ensure_referral_code(:'ws_t') as code_t \gset
select is(private.attach_referral(:'ws_y5', :'code_t'), 'not_allowed', 'a test workspace''s code is refused');
select private.ensure_referral_code(:'ws_x2') as code_x2 \gset
update public.workspace_billing set status = 'comped' where workspace_id = :'ws_x2';
select is(private.attach_referral(:'ws_y5', :'code_x2'), 'not_allowed', 'a comped (partner) workspace''s code is refused');
update public.workspace_billing set status = 'trialing' where workspace_id = :'ws_x2';
update public.workspace_billing set status = 'comped' where workspace_id = :'ws_y6';
select is(private.attach_referral(:'ws_y6', :'code_a'), 'not_allowed', 'a comped workspace cannot be referred');
delete from public.workspace_billing where workspace_id = :'ws_z';
select is(private.attach_referral(:'ws_z', :'code_a'), 'unknown', 'no billing row: nothing is written');
select is(private.attach_referral(:'ws_l', :'code_a'), 'too_late', 'more than 7 days after the workspace was made');
select is(private.attach_referral(:'ws_p', :'code_a'), 'too_late', 'after the first payment');
select is(private.attach_referral(:'ws_b', lower(:'code_a')), 'ok', 'B signs up with A''s code (any case)');
select is((select array[code_used, referrer_name, referred_display, status]
  from public.referrals where referred_workspace = :'ws_b'), array[:'code_a', 'RF A', 'Rob B.', 'signed_up'],
  'the referral keeps the code, A''s workspace name and "Rob B." (first name, last initial)');
select is((select referred_by_workspace from public.workspace_billing where workspace_id = :'ws_b'), :'ws_a'::uuid,
  'B''s billing row points at A');
select tests.act_as(:'owner_b');
select is(tests.rf_run('select referred_by_workspace from public.workspace_billing'), '42501',
  'owner of B cannot read who invited them from the billing row');
reset role;
select is((select count(*)::int from public.referrals
  where referred_workspace in (:'ws_a', :'ws_a2', :'ws_e', :'ws_t', :'ws_l', :'ws_p', :'ws_y5', :'ws_y6', :'ws_z')),
  0, 'no row for any refused attach');

select tests.act_as(:'owner_b');
select public.my_referral_code(:'ws_b') as code_b \gset
reset role;
select tests.act_as(:'owner_h');
select public.my_referral_code(:'ws_h') as code_h \gset
reset role;
select is(private.attach_referral(:'ws_b', :'code_h'), 'already_referred', 'a workspace is referred once');
select is(private.attach_referral(:'ws_h', :'code_b'), 'ok', 'H signs up with B''s code');
select is(private.attach_referral(:'ws_a', :'code_h'), 'mutual', 'A cannot join through H (A invited B, B invited H)');
select is(private.attach_referral(:'ws_a', :'code_b'), 'mutual', 'nor through B directly');

-- What the referrer sees ----------------------------------------------------------------------------------------------
select tests.act_as(:'owner_a');
select is((select array_agg(display_name || ':' || stage) from public.my_referrals(:'ws_a')), array['Rob B.:invited'],
  'A sees "Rob B." as invited');
reset role;
select is((select array_agg(x order by x) from unnest((select proargnames from pg_proc
  where oid = 'public.my_referrals(uuid)'::regprocedure)) x), array['display_name', 'id', 'p_ws', 'signed_up_at', 'stage'],
  'my_referrals returns no payment or reason column');
update public.referrals set status = 'paid_once', first_paid_at = now() where referred_workspace = :'ws_b';
select tests.act_as(:'owner_a');
select is((select stage from public.my_referrals(:'ws_a')), 'invited', 'a first payment still reads "invited" (D7)');
reset role;
update public.referrals set status = 'qualified', qualified_at = now() where referred_workspace = :'ws_b';
select tests.act_as(:'owner_a');
select is((select stage from public.my_referrals(:'ws_a')), 'earned', 'qualified reads "earned"');
reset role;
select tests.act_as(:'owner_b');
select is((select array_agg(display_name) from public.my_referrals(:'ws_b')), array['Hana'],
  'B sees only its own invitee (a one-word name stays as it is)');
reset role;
select throws_ok(format($$update public.referrals set status = 'void' where referred_workspace = %L$$, :'ws_h'),
  '23514', null, 'a void referral needs a reason');
update public.referrals set status = 'void', void_reason = 'refund' where referred_workspace = :'ws_h';
select tests.act_as(:'owner_b');
select is((select stage from public.my_referrals(:'ws_b')), 'not_counted', 'void reads "not counted", without the reason');
reset role;

-- Credits and the cap -------------------------------------------------------------------------------------------------
insert into public.referrals (referrer_workspace, referred_workspace, status)
values (:'ws_a', :'ws_x1', 'qualified'), (:'ws_a', :'ws_x2', 'qualified'), (:'ws_a', :'ws_x3', 'qualified');
insert into public.referral_credits (referrer_workspace, source, referral_id)
select :'ws_a', 'referral', id from public.referrals where referred_workspace = :'ws_b';
select is((select array[referrer_name, (expires_at - earned_at)::text, status]
  from public.referral_credits where referral_id = (select id from public.referrals where referred_workspace = :'ws_b')),
  array['RF A', '90 days', 'pending'], 'a credit keeps A''s name and lasts 90 days (D3)');
select throws_ok(format($$insert into public.referral_credits (referrer_workspace, source, referral_id)
  select %L, 'referral', id from public.referrals where referred_workspace = %L$$, :'ws_b', :'ws_x1'),
  '23514', null, 'a credit cannot name another coach''s referral');
select throws_ok(format($$insert into public.referral_credits (referrer_workspace, source) values (%L, 'referral')$$, :'ws_a'),
  '23514', null, 'a referral credit needs its referral');
select throws_ok(format($$insert into public.referral_credits (referrer_workspace, source, referral_id)
  select %L, 'referral', id from public.referrals where referred_workspace = %L$$, :'ws_a', :'ws_b'),
  '23505', null, 'one credit per referral');
insert into public.referral_credits (referrer_workspace, source, referral_id)
select :'ws_a', 'referral', id from public.referrals where referred_workspace = :'ws_x1';
insert into public.referral_credits (referrer_workspace, source, referral_id)
select :'ws_a', 'referral', id from public.referrals where referred_workspace = :'ws_x2';
update public.referral_credits set status = 'expired'
where referral_id = (select id from public.referrals where referred_workspace = :'ws_x2');
select throws_ok(format($$insert into public.referral_credits (referrer_workspace, source, referral_id)
  select %L, 'referral', id from public.referrals where referred_workspace = %L$$, :'ws_a', :'ws_x3'),
  '23514', 'referral cap reached', 'a 4th referral month is refused, an expired one still counts (D3, D4)');
select lives_ok(format($$insert into public.referral_credits (referrer_workspace, source, note, earned_at)
  values (%L, 'admin', 'thank you', now() - interval '91 days')$$, :'ws_a'), 'a month from an admin is not capped (D4)');
select is((select array[free_months_earned, free_months_used] from public.workspace_billing where workspace_id = :'ws_a'),
  array[4, 0], 'the billing row''s counts follow the ledger');
update public.referral_credits set status = 'void', void_reason = 'refund'
where referral_id = (select id from public.referrals where referred_workspace = :'ws_x1');
select lives_ok(format($$insert into public.referral_credits (referrer_workspace, source, referral_id)
  select %L, 'referral', id from public.referrals where referred_workspace = %L$$, :'ws_a', :'ws_x3'),
  'a void month frees a place under the cap');

-- Status only moves forward; dates and owner are fixed
select throws_ok(format($$update public.referral_credits set status = 'pending'
  where referral_id = (select id from public.referrals where referred_workspace = %L)$$, :'ws_x2'),
  '23514', null, 'expired cannot go back to pending');
select throws_ok(format($$update public.referral_credits set expires_at = expires_at + interval '1 year'
  where referral_id = (select id from public.referrals where referred_workspace = %L)$$, :'ws_b'),
  '23514', null, 'the expiry date is fixed');
select throws_ok(format($$update public.referral_credits set referrer_workspace = %L
  where referral_id = (select id from public.referrals where referred_workspace = %L)$$, :'ws_b', :'ws_b'),
  '23514', null, 'the credit cannot move to another coach');
select throws_ok(format($$update public.referral_credits set status = 'applied'
  where referral_id = (select id from public.referrals where referred_workspace = %L)$$, :'ws_b'),
  '23514', null, 'pending cannot jump to applied');
update public.referral_credits set status = 'claiming', claimed_at = now()
where referral_id = (select id from public.referrals where referred_workspace = :'ws_b');
select throws_ok(format($$update public.referral_credits set status = 'applied'
  where referral_id = (select id from public.referrals where referred_workspace = %L)$$, :'ws_b'),
  '23514', null, 'applied needs the dates it moved');
update public.referral_credits set status = 'applied', applied_at = now(), applied_subscription_id = 'sub_rf',
  period_end_before = now() + interval '10 days', period_end_after = now() + interval '40 days'
where referral_id = (select id from public.referrals where referred_workspace = :'ws_b');
select is((select array[free_months_earned, free_months_used] from public.workspace_billing where workspace_id = :'ws_a'),
  array[4, 1], 'used counts the applied month');

-- Only qualified referrals, only referrers that may earn, and 3 per person across their workspaces
insert into public.referrals (referrer_workspace, referred_workspace, status) values (:'ws_a2', :'ws_y1', 'signed_up');
select throws_ok(format($$insert into public.referral_credits (referrer_workspace, source, referral_id)
  select %L, 'referral', id from public.referrals where referred_workspace = %L$$, :'ws_a2', :'ws_y1'),
  '23514', 'the referral has not qualified', 'no month before the referral qualifies');
update public.referrals set status = 'qualified' where referred_workspace = :'ws_y1';
select throws_ok(format($$insert into public.referral_credits (referrer_workspace, source, referral_id)
  select %L, 'referral', id from public.referrals where referred_workspace = %L$$, :'ws_a2', :'ws_y1'),
  '23514', 'referral cap reached', 'the cap is per person: A''s owner has 3 already from another workspace');
insert into public.referrals (referrer_workspace, referred_workspace, status) values (:'ws_t', :'ws_y3', 'qualified');
select throws_ok(format($$insert into public.referral_credits (referrer_workspace, source, referral_id)
  select %L, 'referral', id from public.referrals where referred_workspace = %L$$, :'ws_t', :'ws_y3'),
  '23514', 'this workspace cannot earn referral months', 'a test workspace earns nothing');
update public.workspace_billing set status = 'comped' where workspace_id = :'ws_p';
insert into public.referrals (referrer_workspace, referred_workspace, status) values (:'ws_p', :'ws_y4', 'qualified');
select throws_ok(format($$insert into public.referral_credits (referrer_workspace, source, referral_id)
  select %L, 'referral', id from public.referrals where referred_workspace = %L$$, :'ws_p', :'ws_y4'),
  '23514', 'this workspace cannot earn referral months', 'a comped (partner) workspace earns nothing');
select throws_ok(format($$insert into public.referral_credits (referrer_workspace, source) values (%L, 'admin')$$, :'ws_z'),
  'P0002', 'no billing row for the referrer', 'no billing row: no month (the lock would hold nothing)');

select tests.act_as(:'owner_a');
select is((select array_agg(source || ':' || status order by source, status) from public.my_referral_credits(:'ws_a')),
  array['admin:expired', 'referral:applied', 'referral:expired', 'referral:pending', 'referral:void'],
  'A sees its five months; a pending month past its date reads expired');
reset role;
select tests.act_as(:'owner_b');
select is((select count(*)::int from public.my_referral_credits(:'ws_b')), 0, 'B sees none of A''s months');
reset role;

-- Deleting a workspace ------------------------------------------------------------------------------------------------
delete from public.workspaces where id = :'ws_h';
select is((select count(*)::int from public.referrals where referrer_workspace = :'ws_b' or referred_workspace is null),
  0, 'a referral that earned nothing goes with the workspace');
delete from public.workspaces where id = :'ws_b';
select is((select array[referrer_workspace::text, coalesce(referred_workspace::text, 'gone'), referred_display]
  from public.referrals where code_used = :'code_a'), array[:'ws_a', 'gone', 'Rob B.'],
  'a referral that earned a month stays, with the name snapshot');
delete from public.workspaces where id = :'ws_a';
select is((select count(*)::int from public.referral_credits where referrer_workspace is null and referrer_name = 'RF A'),
  5, 'the referrer''s months stay with its name when it is deleted');
select is((select count(*)::int from public.referrals where referrer_workspace is null and referred_workspace is null), 1,
  'the earned referral with both sides gone is still kept (billing record)');
insert into public.referrals (referrer_workspace, referred_workspace, status) values (:'ws_e', :'ws_y2', 'qualified');
select throws_ok(format($$insert into public.referral_credits (referrer_workspace, source, referral_id)
  select %L, 'referral', id from public.referrals where referred_workspace = %L$$, :'ws_e', :'ws_y2'),
  '23514', 'referral cap reached',
  'deleting the workspace does not reset the cap: the same email signing up again still has 3 (D4)');

select * from finish();
rollback;
