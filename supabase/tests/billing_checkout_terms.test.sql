-- 20261224242000_billing_checkout_terms.sql: what the owner's page reads before offering a plan, and only the newest words
-- are accepted. Test words only.
begin;
select plan(20);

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
  select public.billing_checkout_record(p_ws, p_user, p_sub, 'pro', 'month', p_version, 199900, 'INR'); $$;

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

-- Country, and who may read ---------------------------------------------------------------------------------------------------
update public.workspace_billing set signup_ip_country = 'FR' where workspace_id = :'ws';
select is(tests.ct_read(:'ws', :'owner') -> 'checkout' -> 'country_supported', 'false'::jsonb, 'France: not yet');
select ok(tests.ct_read(:'ws', :'owner')::text not like '%"FR"%', 'the country itself is not sent');
select is(tests.ct_read(:'ws', :'staff'), 'null'::jsonb, 'staff: nothing');
select is((select count(*)::int from unnest(array['anon', 'authenticated', 'service_role']) r,
  unnest(array['private.billing_consent_current()', 'private.billing_owner_payments(uuid)']) f where has_function_privilege(r, f, 'execute')), 0, 'the helpers are called by nobody directly');
select is((select count(*)::int from unnest(array['anon', 'authenticated']) r, unnest(array[
  'public.billing_checkout_prepare(uuid, uuid, public.billing_tier, public.billing_interval)',
  'public.billing_checkout_record(uuid, uuid, text, public.billing_tier, public.billing_interval, text, bigint, text)']) f
  where has_function_privilege(r, f, 'execute')), 0, 'checkout stays for the server only');
select is((select count(*)::int from pg_proc p where p.oid in ('private.billing_consent_current()'::regprocedure, 'private.billing_owner_payments(uuid)'::regprocedure,
    'public.billing_checkout_prepare(uuid, uuid, public.billing_tier, public.billing_interval)'::regprocedure,
    'public.billing_checkout_record(uuid, uuid, text, public.billing_tier, public.billing_interval, text, bigint, text)'::regprocedure)
  and p.prosecdef and 'search_path=""' = any (p.proconfig)), 4, 'every function: empty search_path');

select * from finish();
rollback;
