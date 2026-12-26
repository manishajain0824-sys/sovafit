-- 20261224242000_billing_checkout_terms.sql: what the owner's page reads before offering a plan, and only the newest words
-- are accepted. Test words only.
begin;
select plan(34);

select tests.create_user('ct-o@t.local', 'CT Owner') as owner \gset
select tests.create_workspace('CT One', :'owner') as ws \gset
select tests.create_user('ct-s@t.local', 'CT Staff') as staff \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws', :'staff', 'staff');
update public.workspace_billing set market = 'inr', signup_ip_country = 'IN' where workspace_id = :'ws';
update public.app_config set billing_enabled = true, billing_cancel_enabled = true, billing_checkout_enabled = true;
update public.billing_tiers set razorpay_plan_id = 'plan_ct_' || code where market = 'inr' and interval = 'month' and price_book = 1;

create or replace function tests.ct_read(p_ws uuid, p_user uuid) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform tests.act_as(p_user);
  r := public.my_billing(p_ws);
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return r -> 'payments';
end; $$;
create or replace function tests.ct_record(p_ws uuid, p_user uuid, p_sub text, p_version text) returns uuid language sql as $$
  select public.billing_checkout_record(p_ws, p_user, p_sub, 'pro', 'month', p_version, 199900, 'INR', null); $$;

-- No words ----------------------------------------------------------------------------------------------------------------
select is(private.billing_consent_current(), null, 'no approved words come with this migration');
select is(tests.ct_read(:'ws', :'owner') -> 'checkout', '{"country_supported": true, "consent": null}'::jsonb, 'the owner sees that there are none');
select throws_ok(format($$select public.billing_checkout_prepare(%L, %L, 'pro', 'month')$$, :'ws', :'owner'), '55000', 'consent_not_ready', 'and checkout stays refused');

-- The newest words ------------------------------------------------------------------------------------------------------------
insert into public.billing_consent_versions (id, sentence, created_at) values ('ct-old', 'Test {plan} {period} {price}', now() - interval '2 days');
select is(tests.ct_read(:'ws', :'owner') -> 'checkout' -> 'consent', '{"version": "ct-old", "sentence": "Test {plan} {period} {price}"}'::jsonb, 'shown exactly as saved');
select is(public.billing_checkout_prepare(:'ws', :'owner', 'pro', 'month') ->> 'consent_version', 'ct-old', 'and checkout names them');
select isnt(tests.ct_record(:'ws', :'owner', 'sub_ct_1', 'ct-old'), null, 'accepted');
insert into public.billing_consent_versions (id, sentence, created_at) values ('ct-new', 'Newer {plan} {period} {price}', now() - interval '1 day');
select is(tests.ct_read(:'ws', :'owner') -> 'checkout' -> 'consent' ->> 'version', 'ct-new', 'new words: the page shows those');
select is(public.billing_checkout_prepare(:'ws', :'owner', 'pro', 'month') ->> 'consent_version', 'ct-new', 'checkout names those');
select is(public.billing_checkout_prepare(:'ws', :'owner', 'pro', 'month') ->> 'reuse_subscription_id', 'sub_ct_1', 'the unpaid checkout is still reused');
select throws_ok(format($$select tests.ct_record(%L, %L, 'sub_ct_1', 'ct-old')$$, :'ws', :'owner'), '55000', 'consent_changed', 'the old words are refused, on a reused checkout too');
select throws_ok(format($$select tests.ct_record(%L, %L, 'sub_ct_1', 'ct-none')$$, :'ws', :'owner'), '22023', 'unknown_consent_version', 'unknown words: refused as before');
select is((select count(*)::int from public.billing_renewal_consents where workspace_id = :'ws'), 1, 'neither left a record');
select isnt(tests.ct_record(:'ws', :'owner', 'sub_ct_1', 'ct-new'), null, 'the newest words: accepted again');
select results_eq(format($$select consent_version from public.billing_renewal_consents where workspace_id = %L order by consent_version$$, :'ws'),
  $$values ('ct-new'::text), ('ct-old')$$, 'one record per tick');

-- The first payment: what the coach was shown is compared under the lock, and saved with the agreement --------------------------
select tests.create_user('ct-t@t.local', 'CT Trial') as t_owner \gset
select tests.create_workspace('CT Trial', :'t_owner') as t_ws \gset
update public.workspace_billing set market = 'inr', signup_ip_country = 'IN', status = 'trialing',
  trial_ends_at = now() + interval '3 days 0.4 seconds' where workspace_id = :'t_ws';
create or replace function tests.ct_solo(p_ws uuid, p_user uuid, p_first timestamptz, p_tier public.billing_tier default 'solo') returns uuid language sql as $$
  select public.billing_checkout_record(p_ws, p_user, 'sub_ct_t', p_tier, 'month', 'ct-new', case p_tier when 'solo' then 149900 else 199900 end, 'INR', p_first); $$;
select trial_ends_at as t_end from public.workspace_billing where workspace_id = :'t_ws' \gset
select is((public.billing_checkout_prepare(:'t_ws', :'t_owner', 'solo', 'month') ->> 'start_at')::timestamptz, :'t_end'::timestamptz, 'Solo in a trial: the first payment is at its end');
select is(public.billing_checkout_prepare(:'t_ws', :'t_owner', 'pro', 'month') -> 'start_at', 'null'::jsonb, 'Pro: paid at once');
select throws_ok(format('select tests.ct_solo(%L, %L, null)', :'t_ws', :'t_owner'), '55000', 'first_payment_changed', 'the coach was shown "you pay today": refused');
select throws_ok(format('select tests.ct_solo(%L, %L, %L)', :'t_ws', :'t_owner', :'t_end'::timestamptz + interval '1 day'), '55000', 'first_payment_changed', 'another day: refused');
select throws_ok(format('select tests.ct_solo(%L, %L, %L, %L)', :'t_ws', :'t_owner', :'t_end', 'pro'), '55000', 'first_payment_changed', 'Pro never waits for the trial: refused');
select is((select count(*)::int from public.billing_checkout_attempts where workspace_id = :'t_ws'), 0, 'none was recorded');
select isnt(tests.ct_solo(:'t_ws', :'t_owner', date_trunc('second', :'t_end'::timestamptz)), null, 'the same second: accepted');
select is((select date_trunc('second', first_payment_at) from public.billing_renewal_consents where workspace_id = :'t_ws'), date_trunc('second', :'t_end'::timestamptz), 'and saved with the agreement');
select is((select count(*)::int from public.billing_renewal_consents where workspace_id = :'ws' and first_payment_at is not null), 0, 'paid at once: no day saved');
update public.workspace_billing set trial_ends_at = now() + interval '9 minutes' where workspace_id = :'t_ws';
select throws_ok(format('select tests.ct_solo(%L, %L, %L)', :'t_ws', :'t_owner', now() + interval '9 minutes'), '55000', 'first_payment_changed', 'under 10 minutes left, "Nothing" was shown: refused');
select isnt(tests.ct_solo(:'t_ws', :'t_owner', null), null, 'and accepted once "you pay today" was');
select throws_ok(format($$select public.billing_checkout_record(%L, %L, 'sub_ct_t', 'solo', 'month', 'ct-new', 149900, 'INR')$$, :'t_ws', :'t_owner'), '55000',
  'first_payment_changed', 'the version without a first payment is closed');

-- The old plan's end date, also on a trial or on the Free plan (old-1, old-2) ------------------------------------------------------
update public.workspace_billing set plan_ended_tier = 'pro', plan_ended_at = '2026-12-23T08:00:00Z', plan_ended_reason = 'payments_failed' where workspace_id = :'t_ws';
select is((tests.ct_read(:'t_ws', :'t_owner') -> 'ended_plan' ->> 'ended_at')::timestamptz, '2026-12-23T08:00:00Z'::timestamptz, 'on a trial: when the old plan ended');
update public.workspace_billing set status = 'free' where workspace_id = :'t_ws';
select is(tests.ct_read(:'t_ws', :'t_owner') -> 'ended_plan' ->> 'tier', 'pro', 'on the Free plan too');

-- Country, and who may read ---------------------------------------------------------------------------------------------------
update public.workspace_billing set signup_ip_country = 'FR' where workspace_id = :'ws';
select is(tests.ct_read(:'ws', :'owner') -> 'checkout' -> 'country_supported', 'false'::jsonb, 'France: not yet');
select ok(tests.ct_read(:'ws', :'owner')::text not like '%"FR"%', 'the country itself is not sent');
select is(tests.ct_read(:'ws', :'staff'), 'null'::jsonb, 'staff: nothing');
select is((select count(*)::int from unnest(array['anon', 'authenticated', 'service_role']) r,
  unnest(array['private.billing_consent_current()', 'private.billing_owner_payments(uuid)',
    'private.billing_checkout_start(uuid, public.billing_tier)', 'public.billing_checkout_record(uuid, uuid, text, public.billing_tier, public.billing_interval, text, bigint, text)']) f where has_function_privilege(r, f, 'execute')), 0, 'the helpers are called by nobody directly');
select is((select count(*)::int from unnest(array['anon', 'authenticated']) r, unnest(array[
  'public.billing_checkout_prepare(uuid, uuid, public.billing_tier, public.billing_interval)',
  'public.billing_checkout_record(uuid, uuid, text, public.billing_tier, public.billing_interval, text, bigint, text, timestamptz)']) f
  where has_function_privilege(r, f, 'execute')), 0, 'checkout stays for the server only');
select is((select count(*)::int from pg_proc p where p.oid in ('private.billing_consent_current()'::regprocedure, 'private.billing_owner_payments(uuid)'::regprocedure,
    'private.billing_checkout_start(uuid, public.billing_tier)'::regprocedure,
    'public.billing_checkout_prepare(uuid, uuid, public.billing_tier, public.billing_interval)'::regprocedure,
    'public.billing_checkout_record(uuid, uuid, text, public.billing_tier, public.billing_interval, text, bigint, text, timestamptz)'::regprocedure)
  and p.prosecdef and 'search_path=""' = any (p.proconfig)), 5, 'every function: empty search_path');

select * from finish();
rollback;
