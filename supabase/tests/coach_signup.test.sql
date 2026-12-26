-- Coach self sign-up (20261130300000_coach_signup.sql): off while billing_enabled is false; one trial per person and
-- per business; a 6-digit code (hashed by the website) with 5 tries; the trial workspace. One transaction.
begin;
select plan(64);

-- ---------- Helpers ----------
select is(private.normalise_email(' A.B+promo@GoogleMail.com '), 'ab@gmail.com', 'gmail: lower case, dots and +tag removed, googlemail = gmail');
select is(private.normalise_email('First.Last+x@Example.com'), 'first.last@example.com', 'other domains: lower case and +tag removed, dots kept');
select is(private.normalise_email('nobody'), 'nobody', 'not an address: just lower-cased');
select is(private.business_key('  Fit-Co  Studio! '), 'fitcostudio', 'business key: letters and digits only');
select is(private.business_key('Café Fit 2'), 'caféfit2', 'business key keeps accented letters');

-- ---------- Who can call it ----------
select ok(not has_function_privilege('anon', 'public.signup_start(uuid, text, text, text, text, text, text, text, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.signup_start(uuid, text, text, text, text, text, text, text, text)', 'execute')
  and has_function_privilege('service_role', 'public.signup_start(uuid, text, text, text, text, text, text, text, text)', 'execute'),
  'only the website server (service role) can start a sign-up');
select ok(not has_function_privilege('authenticated', 'public.signup_check_code(uuid, text)', 'execute')
  and has_function_privilege('service_role', 'public.signup_check_code(uuid, text)', 'execute'), 'only the service role checks codes');
select ok(not has_function_privilege('authenticated', 'public.signup_complete(uuid, uuid)', 'execute')
  and has_function_privilege('service_role', 'public.signup_complete(uuid, uuid)', 'execute'), 'only the service role completes');
select ok(not has_table_privilege('authenticated', 'public.coach_signups', 'select')
  and not has_table_privilege('anon', 'public.coach_signups', 'select')
  and not has_table_privilege('authenticated', 'public.trial_claims', 'select'), 'nobody signed in can read sign-ups or trial claims');
select ok((select relrowsecurity from pg_class where oid = 'public.coach_signups'::regclass)
  and (select relrowsecurity from pg_class where oid = 'public.trial_claims'::regclass), 'RLS is on for both tables');
select ok(not has_function_privilege('service_role', 'private.normalise_email(text)', 'execute'), 'helpers are private');

-- ---------- Billing off: everything refuses ----------
update public.app_config set billing_enabled = false;
select throws_ok($$select public.signup_start(gen_random_uuid(), 'off@t.local', 'Off', '', 'Off Fit', 'US', null, 'h', null)$$,
  '55000', 'signup_closed', 'billing off: sign-up is closed');
select throws_ok($$select public.signup_check_code(gen_random_uuid(), 'h')$$, '55000', 'signup_closed', 'billing off: no code checks');
select throws_ok($$select public.signup_complete(gen_random_uuid(), gen_random_uuid())$$, '55000', 'signup_closed', 'billing off: no completing');
select is((select count(*)::int from public.coach_signups), 0, 'billing off: nothing stored');

-- ---------- Billing on ----------
update public.app_config set billing_enabled = true;

select throws_ok($$select public.signup_start(gen_random_uuid(), 'x@t.local', 'X', '', '', 'US', null, 'h', null)$$,
  '22023', null, 'a business name is required');
select throws_ok($$select public.signup_start(gen_random_uuid(), 'x@t.local', 'X', '', repeat('b', 81), 'US', null, 'h', null)$$,
  '22023', null, 'business names over 80 characters are refused (workspace name limit)');

-- New person, India: a pending row with the inr market.
select public.signup_start('11111111-0000-4000-8000-000000000001', 'Maya.T+trial@GMail.com', 'Maya', 'T', 'Maya Fit', 'in', 'Asia/Kolkata', 'hash-1', 'v1') as st \gset
select is(:'st'::text, 'code', 'a new person gets a code');
select is((select market::text from public.coach_signups where id = '11111111-0000-4000-8000-000000000001'), 'inr', 'IN → inr');
select is((select normalised_email from public.coach_signups where id = '11111111-0000-4000-8000-000000000001'), 'mayat@gmail.com', 'normalised email stored');
select ok((select expires_at between now() + interval '14 minutes' and now() + interval '16 minutes' from public.coach_signups
  where id = '11111111-0000-4000-8000-000000000001'), 'the code works for 15 minutes');

-- Market for other countries.
select public.signup_start('11111111-0000-4000-8000-000000000002', 'us@t.local', 'Sam', '', 'Sam Fit', 'US', null, 'hash-2', null);
select public.signup_start('11111111-0000-4000-8000-000000000003', 'nowhere@t.local', 'Ana', '', 'Ana Fit', null, null, 'hash-3', null);
select is((select array_agg(market::text order by id) from public.coach_signups
  where id in ('11111111-0000-4000-8000-000000000002', '11111111-0000-4000-8000-000000000003')), array['usd', 'usd'],
  'US → usd; no country → usd');

-- A second start for the same person replaces the first code.
select public.signup_start('11111111-0000-4000-8000-000000000004', 'mayat@gmail.com', 'Maya', 'T', 'Maya Fit', 'IN', 'Asia/Kolkata', 'hash-4', null);
select is((select public.signup_check_code('11111111-0000-4000-8000-000000000001', 'hash-1') ->> 'reason'), 'expired',
  'an older code stops working when a new one is sent');

-- Existing account (another spelling) → 'exists', with a decoy row under the same id.
select tests.create_user('Jo.Coach@gmail.com', 'Jo Coach') as jo \gset
select is(public.signup_start('11111111-0000-4000-8000-000000000006', 'jocoach+new@googlemail.com', 'Jo', '', 'Jo New Biz', 'US', null, 'hash-6', null), 'exists',
  'an email that already has an account (any spelling) → exists');
-- Existing business name (another spelling), another person: allowed (owner decision 30 Nov), flagged at completion.
select tests.create_workspace('Pump Daddy Coaching', :'jo') as jows \gset
select is(public.signup_start('11111111-0000-4000-8000-000000000005', 'other@t.local', 'Other', '', 'pump-daddy coaching', 'US', null, 'hash-5', null),
  'code', 'a business name already in use by someone else still gets a code');
select is((select array_agg(email || ':' || decoy order by email) from public.coach_signups where email in ('jocoach+new@googlemail.com', 'other@t.local')),
  array['jocoach+new@googlemail.com:true', 'other@t.local:false'], 'a decoy row for the existing account; a real row for the same-named business');
select is((select code_hash <> 'hash-6' from public.coach_signups where id = '11111111-0000-4000-8000-000000000006'), true,
  'the decoy does not keep the hash it was given');

-- ---------- The code step can't tell a decoy from a real sign-up ----------
select public.signup_start('11111111-0000-4000-8000-000000000007', 'twin@t.local', 'Twin', '', 'Twin Fit', 'US', null, 'hash-7', null);
select is(
  (select array_agg(public.signup_check_code('11111111-0000-4000-8000-000000000006', 'guess-' || g) ->> 'reason' order by g) from generate_series(1, 6) g),
  (select array_agg(public.signup_check_code('11111111-0000-4000-8000-000000000007', 'guess-' || g) ->> 'reason' order by g) from generate_series(1, 6) g),
  'decoy and real rows answer the same: wrong ×5, then expired');
select is((select array_agg(public.signup_check_code('11111111-0000-4000-8000-000000000006', 'guess') ->> 'reason')),
  array['expired'], 'and the decoy stays locked');
select is((public.signup_check_code('11111111-0000-4000-8000-000000000006', 'hash-6') ->> 'ok'), 'false',
  'a decoy never verifies, even with the hash it was started with');

-- ---------- The daily total counts real codes only ----------
select is((select hits from private.rate_counters where key = private.rate_counter_key('signup_all', interval '1 day')),
  (select count(*)::int from public.coach_signups where not decoy), 'known emails (decoys) do not use up the daily total');

-- ---------- Codes ----------
select is((public.signup_check_code('11111111-0000-4000-8000-000000000004', 'wrong') ->> 'reason'), 'wrong', 'a wrong code is wrong');
select is((public.signup_check_code(gen_random_uuid(), 'hash-4') ->> 'reason'), 'expired', 'an unknown sign-up is expired');
select public.signup_check_code('11111111-0000-4000-8000-000000000002', 'w') from generate_series(1, 5);
select is((public.signup_check_code('11111111-0000-4000-8000-000000000002', 'hash-2') ->> 'reason'), 'expired',
  'after 5 wrong codes even the right one is refused');
update public.coach_signups set expires_at = now() - interval '1 second' where id = '11111111-0000-4000-8000-000000000003';
select is((public.signup_check_code('11111111-0000-4000-8000-000000000003', 'hash-3') ->> 'reason'), 'expired', 'an expired code is refused');
select throws_ok($$select public.signup_complete('11111111-0000-4000-8000-000000000004', gen_random_uuid())$$,
  '22023', 'signup_not_verified', 'completing before the code is checked is refused');

select public.signup_check_code('11111111-0000-4000-8000-000000000004', 'hash-4') as ok \gset
select is((:'ok'::jsonb) ->> 'ok', 'true', 'the right code is accepted');
select is((:'ok'::jsonb) ->> 'business_name', 'Maya Fit', 'and returns the details to create the account with');

-- ---------- Complete ----------
select throws_ok(format($$select public.signup_complete('11111111-0000-4000-8000-000000000004', %L)$$, :'jo'),
  '22023', null, 'an account with another email can''t take the sign-up');
select tests.create_user('mayat@gmail.com', 'Maya T') as maya \gset
select public.signup_complete('11111111-0000-4000-8000-000000000004', :'maya') as ws \gset
select is((select name from public.workspaces where id = :'ws'), 'Maya Fit', 'the workspace has the business name');
select is((select role::text from public.workspace_members where workspace_id = :'ws' and user_id = :'maya'), 'owner', 'the coach owns it');
select is((select status::text || '/' || market::text || '/' || tier_code::text from public.workspace_billing where workspace_id = :'ws'),
  'trialing/inr/free', 'billing: trialing, India, no paid tier');
select ok((select trial_ends_at between now() + interval '30 days' - interval '1 minute' and now() + interval '30 days'
  from public.workspace_billing where workspace_id = :'ws'), 'the trial ends in 30 days');
select is(private.client_limit(:'ws'), 15, 'the trial allows 15 clients');
select is((select signup_ip_country || '/' || normalised_email || '/' || timezone from public.workspace_billing where workspace_id = :'ws'),
  'IN/mayat@gmail.com/Asia/Kolkata', 'country, normalised email and time zone recorded');
select throws_ok(format($$select public.signup_complete('11111111-0000-4000-8000-000000000004', %L)$$, :'maya'),
  '22023', 'signup_not_verified', 'a sign-up completes once');
select is((select count(*)::int from public.billing_events where workspace_id = :'ws'), 0, 'a new business name is not flagged');

-- The same-named business: a trial too, with a flag for the admins.
select is((public.signup_check_code('11111111-0000-4000-8000-000000000005', 'hash-5') ->> 'ok'), 'true', 'the other person''s code is accepted');
select tests.create_user('other@t.local', 'Other Coach') as other \gset
select public.signup_complete('11111111-0000-4000-8000-000000000005', :'other') as ows \gset
select is((select b.status::text || '/' || e.event_type || '/' || (e.payload ->> 'business_key') || '/' || (e.processed_at is not null)::text
  from public.workspace_billing b join public.billing_events e on e.workspace_id = b.workspace_id where b.workspace_id = :'ows'),
  'trialing/trial_flag_business_name/pumpdaddycoaching/true', 'it gets the trial, and a business-name flag for the admins');
select is(public.signup_result('11111111-0000-4000-8000-000000000005', :'other'), :'ows'::uuid, 'signup_result finds the finished sign-up');
select is(public.signup_result('11111111-0000-4000-8000-000000000005', :'jo'), null, 'but not for another account');
select is(public.signup_result('11111111-0000-4000-8000-000000000007', :'other'), null, 'nor for an unfinished one');

-- ---------- Race: two spellings of one inbox both get to the last step; one wins, the other gets trial_used ----------
select public.signup_start('11111111-0000-4000-8000-000000000008', 'race.one@gmail.com', 'R', '', 'Race Biz 1', 'US', null, 'hash-8', null);
select public.signup_check_code('11111111-0000-4000-8000-000000000008', 'hash-8');
select public.signup_start('11111111-0000-4000-8000-000000000009', 'raceone@gmail.com', 'R', '', 'Race Biz 2', 'US', null, 'hash-9', null);
select public.signup_check_code('11111111-0000-4000-8000-000000000009', 'hash-9');
select tests.create_user('race.one@gmail.com', 'Race One') as r1 \gset
select tests.create_user('raceone@gmail.com', 'Race Two') as r2 \gset
select lives_ok(format($$select public.signup_complete('11111111-0000-4000-8000-000000000008', %L)$$, :'r1'), 'the first to finish gets the trial');
select throws_ok(format($$select public.signup_complete('11111111-0000-4000-8000-000000000009', %L)$$, :'r2'),
  '23505', 'trial_used', 'the second gets a clean trial_used');
select is((select count(*)::int from public.workspaces where name = 'Race Biz 2'), 0, 'and leaves no workspace behind');

-- One trial per person, even after the workspace is gone.
delete from public.workspaces where id = :'ws';
delete from auth.users where id = :'maya';
select is(public.signup_start(gen_random_uuid(), 'maya.t@gmail.com', 'Maya', '', 'Brand New Biz', 'US', null, 'h', null), 'trial_used',
  'the same person can''t start a second trial (claim kept after the workspace is deleted)');
select is(public.signup_start(gen_random_uuid(), 'someone@else.com', 'S', '', 'MAYA  fit', 'US', null, 'h', null), 'code',
  'another person may use the same business name (flagged when they finish)');

-- ---------- Rate limits ----------
select public.signup_start(gen_random_uuid(), 'rl@t.local', 'R', '', 'RL ' || g, 'US', null, 'h', null) from generate_series(1, 5) g;
select throws_ok($$select public.signup_start(gen_random_uuid(), 'RL@t.local', 'R', '', 'RL 6', 'US', null, 'h', null)$$,
  'PT429', 'signup_limit', 'the 6th start for one email in a day is refused');

-- ---------- Daily totals: "busy" looks the same for new and known emails ----------
select is((select hits from private.rate_counters where key = private.rate_counter_key('signup_notice', interval '1 day')),
  (select count(*)::int from public.coach_signups where decoy), 'notices count toward their own total');
update private.rate_counters set hits = 60 where key = private.rate_counter_key('signup_all', interval '1 day');
select throws_ok($$select public.signup_start(gen_random_uuid(), 'busy-new@t.local', 'B', '', 'Busy Biz', 'US', null, 'h', null)$$,
  'PT429', 'signup_busy', 'codes used up: a new person is told it is busy');
select throws_ok($$select public.signup_start(gen_random_uuid(), 'jo.coach@gmail.com', 'J', '', 'Busy Biz', 'US', null, 'h', null)$$,
  'PT429', 'signup_busy', 'and so is a known email (no oracle)');
update private.rate_counters set hits = 0 where key = private.rate_counter_key('signup_all', interval '1 day');
update private.rate_counters set hits = 40 where key = private.rate_counter_key('signup_notice', interval '1 day');
select throws_ok($$select public.signup_start(gen_random_uuid(), 'jo.coach@gmail.com', 'J', '', 'Busy Biz', 'US', null, 'h', null)$$,
  'PT429', 'signup_busy', 'notices used up: a known email is told it is busy');
select throws_ok($$select public.signup_start(gen_random_uuid(), 'busy-new@t.local', 'B', '', 'Busy Biz', 'US', null, 'h', null)$$,
  'PT429', 'signup_busy', 'and so is a new person (no oracle)');
select ok(not has_function_privilege('service_role', 'private.rate_room(text, interval, integer)', 'execute'), 'rate_room is private');

select * from finish();
rollback;
