-- Trial expiry and the trial emails (20261130300100_billing_trial_jobs.sql). Nothing happens while billing is off.
begin;
select plan(20);

select tests.create_user('tj-due@t.local', 'Due Coach') as due_u \gset
select tests.create_workspace('TJ Due', :'due_u') as due \gset
select tests.create_user('tj-soon@t.local', 'Soon Coach') as soon_u \gset
select tests.create_workspace('TJ Soon', :'soon_u') as soon \gset
select tests.create_user('tj-later@t.local', 'Later Coach') as later_u \gset
select tests.create_workspace('TJ Later', :'later_u') as later \gset
select tests.create_user('tj-admin@t.local', 'Admin Made') as adm_u \gset
select tests.create_workspace('TJ Admin made', :'adm_u') as adm \gset
select tests.create_user('tj-comp@t.local', 'Comp Coach') as comp_u \gset
select tests.create_workspace('TJ Comped', :'comp_u') as comp \gset

update public.workspace_billing set status = 'trialing', trial_ends_at = now() - interval '1 hour', timezone = 'Asia/Kolkata' where workspace_id = :'due';
update public.workspace_billing set status = 'trialing', trial_ends_at = now() + interval '2 days' where workspace_id = :'soon';
update public.workspace_billing set status = 'trialing', trial_ends_at = now() + interval '20 days' where workspace_id = :'later';
update public.workspace_billing set status = 'trialing', trial_ends_at = null where workspace_id = :'adm';
update public.workspace_billing set status = 'comped', trial_ends_at = now() - interval '1 hour' where workspace_id = :'comp';

-- ---------- Grants ----------
select ok(not has_function_privilege('authenticated', 'public.claim_trial_emails()', 'execute')
  and not has_function_privilege('anon', 'public.claim_trial_emails()', 'execute')
  and has_function_privilege('service_role', 'public.claim_trial_emails()', 'execute'), 'only the service role claims trial emails');
select ok(not has_function_privilege('authenticated', 'public.unclaim_trial_email(uuid, text, timestamptz)', 'execute')
  and has_function_privilege('service_role', 'public.unclaim_trial_email(uuid, text, timestamptz)', 'execute'), 'only the service role unclaims');
select ok(not has_function_privilege('service_role', 'private.billing_expire_trials()', 'execute')
  and not has_function_privilege('service_role', 'public.billing_trial_dispatch()', 'execute'), 'the jobs run from pg_cron only');
select ok((select relrowsecurity from pg_class where oid = 'public.billing_email_log'::regclass)
  and not has_table_privilege('authenticated', 'public.billing_email_log', 'select'), 'the email log is closed to users');
select is((select count(*)::int from cron.job where jobname in ('billing-expire-trials', 'billing-trial-emails')), 2, 'both jobs are scheduled');

-- ---------- Billing off ----------
update public.app_config set billing_enabled = false;
select is(private.billing_expire_trials(), 0, 'billing off: no trial is ended');
select is((select status::text from public.workspace_billing where workspace_id = :'due'), 'trialing', 'billing off: still trialing');
select is((select count(*)::int from public.claim_trial_emails()), 0, 'billing off: no trial email is claimed');
select lives_ok('select public.billing_trial_dispatch()', 'billing off: the dispatch job does nothing (no Vault secrets needed)');

-- ---------- Billing on ----------
update public.app_config set billing_enabled = true;
select is(private.billing_expire_trials(), 1, 'billing on: one trial is due');
select is((select status::text from public.workspace_billing where workspace_id = :'due'), 'free', 'the ended trial is on Free');
select is(private.client_limit(:'due'), 5, 'Free allows 5 clients');
select is((select array_agg(status::text order by workspace_id) from public.workspace_billing where workspace_id in (:'adm', :'comp', :'later')),
  (select array_agg(s order by w) from (values (:'adm'::uuid, 'trialing'), (:'comp'::uuid, 'comped'), (:'later'::uuid, 'trialing')) v(w, s)),
  'admin-made trials without a date, comped and later trials are untouched');

create temp table claimed as select * from public.claim_trial_emails();
select is((select array_agg(kind || ':' || email order by kind) from claimed),
  array['trial_ended:tj-due@t.local', 'trial_ending:tj-soon@t.local'], 'ended and ending-in-3-days emails are claimed');
select is((select first_name || '/' || coalesce(timezone, '') from claimed where kind = 'trial_ended'), 'Due/Asia/Kolkata',
  'with the coach''s first name and time zone');
select is((select count(*)::int from public.claim_trial_emails()), 0, 'each email is claimed once');

select public.unclaim_trial_email(workspace_id, kind, about) from claimed where kind = 'trial_ending';
select is((select array_agg(kind) from public.claim_trial_emails()), array['trial_ending'], 'an unclaimed (failed) email is claimed again');

-- A trial extended by an admin gets its own reminder for the new date.
update public.workspace_billing set trial_ends_at = now() + interval '1 day' where workspace_id = :'soon';
select is((select count(*)::int from public.claim_trial_emails()), 1, 'a new end date gets a new reminder');

-- Old unfinished sign-ups are cleared.
insert into public.coach_signups (id, email, normalised_email, first_name, business_name, market, code_hash, expires_at, created_at)
values (gen_random_uuid(), 'old@t.local', 'old@t.local', 'Old', 'Old Biz', 'usd', 'h', now() - interval '8 days', now() - interval '8 days'),
       (gen_random_uuid(), 'new@t.local', 'new@t.local', 'New', 'New Biz', 'usd', 'h', now() + interval '5 minutes', now());
select private.billing_expire_trials();
select is((select array_agg(email) from public.coach_signups where email in ('old@t.local', 'new@t.local')), array['new@t.local'],
  'unfinished sign-ups older than 7 days are deleted');

select throws_ok('select public.billing_trial_dispatch()', '55000', null, 'billing on without the Vault secrets: the job fails loudly');

select * from finish();
rollback;
