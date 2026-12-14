-- Privacy controls: the usage-statistics switch (20261130500000_privacy_prefs.sql) and the daily deletion of old
-- sign-up records (20261130500100_trial_record_retention.sql).
begin;
select plan(26);

select tests.create_user('pc-coach@t.local', 'Pia Coach') as coach \gset
select tests.create_workspace('PC Coaching', :'coach') as ws \gset
select tests.create_user('pc-coach2@t.local', 'Other Coach') as coach2 \gset
select tests.create_workspace('PC Other', :'coach2') as ws2 \gset
select tests.create_user('pc-sam@t.local', 'Sam Lee') as sam \gset
select tests.add_client(:'ws', :'sam');
select tests.create_user('pc-lee@t.local', 'Lee Other') as lee \gset
select tests.add_client(:'ws2', :'lee');

-- ---------- Usage statistics switch: structure ----------
select ok((select relrowsecurity from pg_class where oid = 'public.privacy_prefs'::regclass), 'privacy_prefs has RLS');
select table_privs_are('public', 'privacy_prefs', 'authenticated', array['SELECT'], 'people only read it (changes go through set_share_usage)');
select table_privs_are('public', 'privacy_prefs', 'anon', array[]::text[], 'anon has nothing on privacy_prefs');
select ok(not has_function_privilege('anon', 'public.set_share_usage(boolean)', 'execute')
  and has_function_privilege('authenticated', 'public.set_share_usage(boolean)', 'execute'), 'only signed-in people call set_share_usage');
select is((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p where p.oid = 'public.set_share_usage(boolean)'::regprocedure),
  true, 'set_share_usage is security definer with an empty search_path');

-- ---------- Usage statistics switch: behaviour ----------
select tests.act_as(:'sam');
select is((select count(*)::int from public.privacy_prefs), 0, 'no row yet: sharing is on by default');
select lives_ok('select public.set_share_usage(false)', 'sam switches sharing off');
select is((select share_usage from public.privacy_prefs where user_id = :'sam'), false, 'sam sees it off');
select lives_ok('select public.set_share_usage(true)', 'and on again');
select is((select share_usage from public.privacy_prefs), true, 'one row, now on');
select lives_ok('select public.set_share_usage(false)', 'and off');
select throws_ok('select public.set_share_usage(null)', '22004', null, 'null is refused');
select throws_ok(format('insert into public.privacy_prefs (user_id, share_usage) values (%L, false)', :'lee'), '42501', null,
  'nobody writes the table directly (not even for someone else)');
reset role;

select tests.act_as(:'coach');
select is((select count(*)::int from public.privacy_prefs), 0, 'the coach cannot see their client''s choice');
select lives_ok('select public.set_share_usage(false)', 'the coach switches their own off');
select is((select array_agg(user_id) from public.privacy_prefs), array[:'coach'::uuid], 'the coach sees only their own row');
reset role;

select tests.act_as(:'lee');
select is((select count(*)::int from public.privacy_prefs), 0, 'a client of another workspace sees nothing');
reset role;

select tests.act_as(:'coach2');
select is((select count(*)::int from public.privacy_prefs), 0, 'another coach sees nothing');
reset role;

set local role anon;
select throws_ok('select public.set_share_usage(false)', '42501', null, 'anon cannot call set_share_usage');
reset role;

select is((select array_agg(user_id::text || ':' || share_usage::text order by user_id) from public.privacy_prefs),
  (select array_agg(v order by v) from unnest(array[:'sam' || ':false', :'coach' || ':false']) v), 'each person changed only their own row');

-- ---------- Retention job ----------
select ok(not has_function_privilege('service_role', 'private.privacy_retention()', 'execute')
  and not has_function_privilege('authenticated', 'private.privacy_retention()', 'execute'), 'the retention job runs from pg_cron only');
select is((select schedule || ' ' || command from cron.job where jobname = 'privacy-retention'),
  '15 3 * * * select private.privacy_retention(); select private.automation_retention();', 'the retention job runs daily');

-- Billing switched off: the job still runs (billing-expire-trials does not).
update public.app_config set billing_enabled = false;

insert into public.trial_claims (normalised_email, business_key, claimed_at) values
  ('old@t.local', 'oldfit', now() - interval '3 years 1 day'),
  ('recent@t.local', 'recentfit', now() - interval '2 years 364 days');

insert into public.coach_signups (id, email, normalised_email, first_name, business_name, market, code_hash, expires_at,
                                  completed_at, decoy, created_at) values
  ('00000000-0000-4000-8000-000000000001', 'a@t.local', 'a@t.local', 'Abandoned', 'A', 'usd', 'h', now(), null, false, now() - interval '8 days'),
  ('00000000-0000-4000-8000-000000000002', 'd@t.local', 'd@t.local', 'Decoy', 'D', 'usd', 'h', now(), null, true, now() - interval '8 days'),
  ('00000000-0000-4000-8000-000000000003', 'p@t.local', 'p@t.local', 'Pending', 'P', 'usd', 'h', now(), null, false, now() - interval '6 days'),
  ('00000000-0000-4000-8000-000000000004', 'f@t.local', 'f@t.local', 'OldDone', 'F', 'usd', 'h', now(), now() - interval '3 years 1 day', false, now() - interval '3 years 2 days'),
  ('00000000-0000-4000-8000-000000000005', 'g@t.local', 'g@t.local', 'Done', 'G', 'usd', 'h', now(), now() - interval '1 year', false, now() - interval '1 year');

select is((select row(r.trial_claims, r.unfinished_signups, r.finished_signups)::text from private.privacy_retention() r),
  '(1,2,1)', 'one old claim, two abandoned and one old finished sign-up are deleted');
select is((select array_agg(normalised_email) from public.trial_claims where normalised_email in ('old@t.local', 'recent@t.local')),
  array['recent@t.local'], 'a trial claim under 3 years old is kept');
select is((select array_agg(first_name order by first_name) from public.coach_signups
           where id::text like '00000000-0000-4000-8000-00000000000%'),
  array['Done', 'Pending'], 'a sign-up in its first 7 days and a finished one under 3 years old are kept');

select is((select row(r.trial_claims, r.unfinished_signups, r.finished_signups)::text from private.privacy_retention() r),
  '(0,0,0)', 'running it again deletes nothing more');

select * from finish();
rollback;
