-- 20261224235000_billing_renewal_consent.sql: the coach's agreement to renewals (who can touch it, what is refused, that it
-- is written with the checkout and outlives the account) and the countries where paid plans can't be bought. The country
-- cases are the same as packages/shared/test/billing/paid-countries.test.ts. The words used here are test words only.
begin;
select plan(79);

select tests.create_user('rc-o@t.local', 'RC Owner') as owner \gset
select tests.create_workspace('RC One', :'owner') as ws \gset
select tests.create_user('rc-s@t.local', 'RC Staff') as staff \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws', :'staff', 'staff');
select tests.create_user('rc-c@t.local', 'RC Client') as client \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws', :'client', 'client');
select tests.create_user('rc-o2@t.local', 'RC Other') as other \gset
select tests.create_workspace('RC Two', :'other') as ws2 \gset
update public.workspace_billing set market = 'inr', signup_ip_country = 'IN' where workspace_id in (:'ws', :'ws2');
update public.app_config set billing_enabled = true, billing_cancel_enabled = true, billing_checkout_enabled = true;
update public.billing_tiers set razorpay_plan_id = 'plan_rc_' || market || '_' || code || '_' || interval where interval is not null;

-- A call to the new record function: Pro monthly at the right price unless told otherwise.
create or replace function tests.rc(p_ws uuid, p_user uuid, p_sub text, p_version text default 'test-1',
  p_amount bigint default 199900, p_currency text default 'INR', p_tier public.billing_tier default 'pro') returns uuid
language sql as $$
  select public.billing_checkout_record(p_ws, p_user, p_sub, p_tier, 'month', p_version, p_amount, p_currency,
    private.billing_checkout_start(p_ws, p_tier)); $$;

-- No approved words ----------------------------------------------------------------------------------------------------
select is((select count(*)::int from public.billing_consent_versions), 0, 'no words are approved yet: the table starts empty');
select throws_ok(format($$select public.billing_checkout_prepare(%L, %L, 'pro', 'month')$$, :'ws', :'owner'), '55000',
  'consent_not_ready', 'without words, checkout stops before a subscription is created');
select throws_ok(format($$select tests.rc(%L, %L, 'sub_rc_0')$$, :'ws', :'owner'), '55000', 'consent_not_ready', 'and none can be recorded');
insert into public.billing_consent_versions (id, sentence) values ('test-1', 'Test words only.');
select lives_ok(format($$select public.billing_checkout_prepare(%L, %L, 'pro', 'month')$$, :'ws', :'owner'), 'with words: allowed');

-- The version without a consent is closed --------------------------------------------------------------------------------
select throws_ok(format($$select public.billing_checkout_record(%L, %L, 'sub_rc_0', 'pro', 'month')$$, :'ws', :'owner'), '55000',
  'consent_required', 'recording without a consent always refuses');
select ok(not has_function_privilege(r, 'public.billing_checkout_record(uuid, uuid, text, public.billing_tier, public.billing_interval)', 'execute'),
  r || ' may not run it') from unnest(array['anon', 'authenticated', 'service_role']) r;

-- Refusals: nothing is recorded -----------------------------------------------------------------------------------------
select throws_ok(format($$select tests.rc(%L, %L, 'sub_rc_0')$$, :'ws', :'staff'), '42501', null, 'staff: refused');
select throws_ok(format($$select tests.rc(%L, %L, 'sub_rc_0')$$, :'ws', :'client'), '42501', null, 'a client: refused');
select throws_ok(format($$select tests.rc(%L, %L, 'sub_rc_0')$$, :'ws', :'other'), '42501', null, 'another workspace''s owner: refused');
select throws_ok(format($$select tests.rc(%L, null, 'sub_rc_0')$$, :'ws'), '42501', null, 'no user: refused');
select throws_ok(format($$select tests.rc(%L, %L, 'sub_rc_0', 'nope')$$, :'ws', :'owner'), '22023', 'unknown_consent_version', 'an unknown version: refused');
select throws_ok(format($$select tests.rc(%L, %L, 'sub_rc_0', null)$$, :'ws', :'owner'), '22023', 'unknown_consent_version', 'no version: refused');
select throws_ok(format($$select tests.rc(%L, %L, 'sub_rc_0', 'test-1', 199800)$$, :'ws', :'owner'), '55000', 'price_changed', 'another price: refused');
select throws_ok(format($$select tests.rc(%L, %L, 'sub_rc_0', 'test-1', null)$$, :'ws', :'owner'), '55000', 'price_changed', 'no price: refused');
select throws_ok(format($$select tests.rc(%L, %L, 'sub_rc_0', 'test-1', 199900, 'USD')$$, :'ws', :'owner'), '55000', 'price_changed', 'another currency: refused');
select throws_ok(format($$select tests.rc(%L, %L, 'sub_rc_0', 'test-1', 199900, null)$$, :'ws', :'owner'), '55000', 'price_changed', 'no currency: refused');
select throws_ok(format($$select tests.rc(%L, %L, 'sub_rc_0', 'test-1', 149900)$$, :'ws', :'owner'), '55000', 'price_changed', 'another plan''s price: refused');
select throws_ok(format($$select tests.rc(%L, %L, ' ')$$, :'ws', :'owner'), '22023', null, 'no subscription id: refused');
-- If the consent row can't be written, the subscription isn't recorded either.
create function tests.rc_fail() returns trigger language plpgsql as $$ begin raise exception 'no consent row' using errcode = 'P0001'; end; $$;
create trigger rc_fail before insert on public.billing_renewal_consents for each row execute function tests.rc_fail();
select throws_ok(format($$select tests.rc(%L, %L, 'sub_rc_0')$$, :'ws', :'owner'), 'P0001', 'no consent row', 'the consent row fails: the call fails');
drop trigger rc_fail on public.billing_renewal_consents;
select is((select count(*)::int from public.billing_checkout_attempts) + (select count(*)::int from public.billing_renewal_consents), 0,
  'after all of these: no subscription and no consent is recorded');

-- Recorded together -----------------------------------------------------------------------------------------------------
select tests.rc(:'ws', :'owner', 'sub_rc_1') as attempt \gset
select results_eq('select user_id, user_name, workspace_id, workspace_name, consent_version, tier_code::text, interval::text, amount_minor,
    currency, razorpay_subscription_id, agreed_at from public.billing_renewal_consents',
  format($$values (%L::uuid, 'RC Owner'::text, %L::uuid, 'RC One'::text, 'test-1'::text, 'pro'::text, 'month'::text, 199900::bigint,
    'INR'::text, 'sub_rc_1'::text, now())$$, :'owner', :'ws'), 'who, where, which words, what for and when (the server''s clock)');
select is((select razorpay_subscription_id || '/' || status from public.billing_checkout_attempts where id = :'attempt'),
  'sub_rc_1/created', 'with the subscription');
select is(tests.rc(:'ws', :'owner', 'sub_rc_1', p_currency => 'inr'), :'attempt'::uuid, 'opening the same unpaid checkout again: the same attempt');
select is((select count(*)::int from public.billing_renewal_consents where razorpay_subscription_id = 'sub_rc_1'), 2, 'and a new consent row');
select is((select count(*)::int from public.billing_checkout_attempts where workspace_id = :'ws'), 1, 'but no second attempt');
select throws_ok(format($$select tests.rc(%L, %L, 'sub_rc_1', 'test-1', 149900, 'INR', 'solo')$$, :'ws', :'owner'), '55000', 'checkout_changed',
  'the same subscription for another plan: refused');
select throws_ok(format($$select tests.rc(%L, %L, 'sub_rc_1')$$, :'ws2', :'other'), '55000', 'checkout_changed', 'another workspace''s subscription: refused');
-- Only once the first is proven ended (20261224239000).
insert into public.billing_cancel_requests (workspace_id, razorpay_subscription_id, source, status, closed_at)
values (:'ws', 'sub_rc_1', 'razorpay', 'confirmed', now());
select tests.rc(:'ws', :'owner', 'sub_rc_2', 'test-1', 149900, 'INR', 'solo');
select is((select status from public.billing_checkout_attempts where razorpay_subscription_id = 'sub_rc_1'), 'superseded', 'a newer checkout replaces the unpaid one');
select throws_ok(format($$select tests.rc(%L, %L, 'sub_rc_1')$$, :'ws', :'owner'), '55000', 'checkout_changed', 'which can''t be opened again');
select is((select count(*)::int from public.billing_renewal_consents), 3, 'the refused calls added no consent');

-- Nobody reads or writes the tables directly ------------------------------------------------------------------------------
create or replace function tests.rc_denied(p_role text, p_user uuid) returns integer language plpgsql as $$
declare n integer := 0; q text;
begin
  if p_user is not null then perform tests.act_as(p_user); end if;
  execute format('set local role %I', p_role);
  foreach q in array array[
    'select 1 from public.billing_renewal_consents', 'select 1 from public.billing_consent_versions',
    'insert into public.billing_renewal_consents default values', $q$insert into public.billing_consent_versions values ('x', 'x')$q$,
    'update public.billing_renewal_consents set amount_minor = 1', $q$update public.billing_consent_versions set sentence = 'x'$q$,
    'delete from public.billing_renewal_consents', 'delete from public.billing_consent_versions'] loop
    begin
      execute q;
    exception when insufficient_privilege then n := n + 1;
    end;
  end loop;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return n;
end; $$;
select is(tests.rc_denied('anon', null), 8, 'signed out: denied everywhere');
select is(tests.rc_denied('authenticated', u::uuid), 8, l || ': denied everywhere')
from (values (:'client', 'a client'), (:'staff', 'staff'), (:'other', 'another workspace''s coach'), (:'owner', 'the owner')) x (u, l);
select is(tests.rc_denied('service_role', null), 6, 'the server can only read');
select is((select count(*)::int from pg_class c where c.oid in ('public.billing_renewal_consents'::regclass,
  'public.billing_consent_versions'::regclass) and c.relrowsecurity and not exists (select 1 from pg_policy p where p.polrelid = c.oid)),
  2, 'row security on, no policies');
select ok(not has_table_privilege(r, 'public.' || t, 'insert, update, delete, truncate'), r || ': no right to write ' || t)
from unnest(array['anon', 'authenticated', 'service_role']) r, unnest(array['billing_renewal_consents', 'billing_consent_versions']) t;
-- Not even the tables' owner.
select throws_ok('update public.billing_renewal_consents set amount_minor = 1', '42501', null, 'a consent is never edited');
select throws_ok('update public.billing_renewal_consents set user_id = null', '42501', null, 'nor its links emptied by hand');
select throws_ok('delete from public.billing_renewal_consents', '42501', null, 'nor deleted');
select throws_ok('truncate public.billing_renewal_consents', '42501', null, 'nor emptied');
select throws_ok($$update public.billing_consent_versions set sentence = 'x'$$, '42501', null, 'the words are never edited');
select throws_ok('delete from public.billing_consent_versions', '42501', null, 'nor deleted');
select is((select count(*)::int from pg_proc p where p.oid in (
    'public.billing_checkout_record(uuid, uuid, text, public.billing_tier, public.billing_interval, text, bigint, text, timestamptz)'::regprocedure,
    'private.billing_checkout_tier(uuid, uuid, public.billing_tier, public.billing_interval)'::regprocedure,
    'private.billing_consent_immutable()'::regprocedure, 'private.billing_blocked_countries()'::regprocedure,
    'private.billing_country_allowed(text, public.billing_market)'::regprocedure)
  and 'search_path=""' = any (p.proconfig) and not has_function_privilege('anon', p.oid, 'execute')
  and not has_function_privilege('authenticated', p.oid, 'execute')), 5, 'every function: empty search_path, not for users');

-- Countries -------------------------------------------------------------------------------------------------------------
select is(private.billing_country_allowed(c, m::public.billing_market), want, format('%s on %s: %s', coalesce(c, 'none'), m, want))
from (values ('IN', 'inr', true), ('IN', 'usd', true), ('US', 'usd', true), ('AE', 'usd', true), ('CH', 'usd', true), ('FR', 'usd', false),
  ('FR', 'inr', false), ('GB', 'usd', false), ('NO', 'usd', false), ('RE', 'usd', false), (' fr ', 'inr', false), (null, 'inr', true),
  (null, 'usd', false), ('', 'usd', false), ('XX', 'inr', true), ('XX', 'usd', false), ('T1', 'usd', false)) x (c, m, want);
select is(cardinality(private.billing_blocked_countries()), 38, '27 EU countries, the UK, 3 more and 7 territories');
-- At checkout, on the second workspace.
update public.app_config set billing_usd_checkout = true;
update public.workspace_billing set signup_ip_country = 'FR' where workspace_id = :'ws2';
select throws_ok(format($$select public.billing_checkout_prepare(%L, %L, 'pro', 'month')$$, :'ws2', :'other'), '55000',
  'country_not_supported', 'France, even on rupees: checkout refused');
select throws_ok(format($$select tests.rc(%L, %L, 'sub_rc_3')$$, :'ws2', :'other'), '55000', 'country_not_supported', 'and recording one directly refused');
update public.workspace_billing set signup_ip_country = null where workspace_id = :'ws2';
select lives_ok(format($$select public.billing_checkout_prepare(%L, %L, 'pro', 'month')$$, :'ws2', :'other'), 'unknown country on rupees: allowed');
update public.workspace_billing set market = 'usd' where workspace_id = :'ws2';
select throws_ok(format($$select public.billing_checkout_prepare(%L, %L, 'pro', 'month')$$, :'ws2', :'other'), '55000',
  'country_not_supported', 'unknown country on dollars: refused');
update public.workspace_billing set signup_ip_country = 'US' where workspace_id = :'ws2';
select lives_ok(format($$select tests.rc(%L, %L, 'sub_rc_4', 'test-1', 3900, 'USD')$$, :'ws2', :'other'), 'the US on dollars: recorded');
-- A coach who already pays is left alone.
update public.workspace_billing set signup_ip_country = 'FR', status = 'active', tier_code = 'pro', interval = 'month',
  razorpay_subscription_id = 'sub_rc_4', current_period_end = now() + interval '20 days' where workspace_id = :'ws2';
select throws_ok(format($$select public.billing_checkout_prepare(%L, %L, 'pro', 'month')$$, :'ws2', :'other'), '55000',
  'already_subscribed', 'already paying in France: the usual answer, not the country one');
select is(public.billing_cancel_open(:'ws2', :'other') ->> 'state', 'open', 'and can still cancel');

-- The record outlives the account ------------------------------------------------------------------------------------------
delete from public.workspaces where id = :'ws';
select results_eq(format($$select distinct user_id = %L, workspace_id from public.billing_renewal_consents where workspace_name = 'RC One'$$, :'owner'),
  $$values (true, null::uuid)$$, 'workspace deleted: that link is emptied, the person''s stays');
delete from auth.users where id = :'owner';
select results_eq($$select user_id, user_name, workspace_id, workspace_name, razorpay_subscription_id, amount_minor from public.billing_renewal_consents
    where workspace_name = 'RC One' order by razorpay_subscription_id$$,
  $$values (null::uuid, 'RC Owner'::text, null::uuid, 'RC One'::text, 'sub_rc_1'::text, 199900::bigint),
           (null, 'RC Owner', null, 'RC One', 'sub_rc_1', 199900), (null, 'RC Owner', null, 'RC One', 'sub_rc_2', 149900)$$,
  'then the account too: every record stays, with the names and the subscription id');

select * from finish();
rollback;
