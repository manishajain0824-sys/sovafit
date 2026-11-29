-- The public website's form quota (20261130030000_site_form_quota.sql). One transaction, so now() is fixed and every
-- call lands in the same hour and day window.
begin;
select plan(11);

-- ---------- Who can call it ----------
select ok(not has_function_privilege('anon', 'public.take_site_form_quota(text, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.take_site_form_quota(text, text)', 'execute'),
  'visitors and signed-in users cannot call take_site_form_quota (only the website server, as the service role)');
select ok(has_function_privilege('service_role', 'public.take_site_form_quota(text, text)', 'execute'), 'the service role can');
select ok(not has_function_privilege('service_role', 'private.site_form_key(text, text)', 'execute'), 'the key helper is private');

-- ---------- Per email: 3 a day, whatever the letter case ----------
select lives_ok($$select public.take_site_form_quota('203.0.113.' || g, e)
  from unnest(array['a@x.com', 'A@X.com', ' a@x.com ']) with ordinality as t(e, g)$$, '3 messages from one email in a day are allowed');
select throws_ok($$select public.take_site_form_quota('203.0.113.9', 'a@x.com')$$, 'PT429', 'site_form_limit',
  'the 4th from that email is refused');
select is((select count(*)::int from private.rate_counters where key = private.site_form_key('ip_h', '203.0.113.9')), 0,
  'the refused one did not use the visitor address''s allowance');

-- ---------- Per visitor address: 5 an hour ----------
select lives_ok($$select public.take_site_form_quota('198.51.100.1', 'p' || g || '@x.com') from generate_series(1, 5) g$$,
  '5 messages from one address in an hour are allowed');
select throws_ok($$select public.take_site_form_quota('198.51.100.1', 'p6@x.com')$$, 'PT429', 'site_form_limit',
  'the 6th from that address is refused');
select is((select count(*)::int from private.rate_counters where key like '%@%' or key like '%198.51%'), 0,
  'counters never store an email or visitor address (only hashes)');

-- ---------- The daily total: 60 (8 used above) ----------
select lives_ok($$select public.take_site_form_quota(null, 'q' || g || '@x.com') from generate_series(1, 52) g$$,
  'up to 60 messages a day in total');
select throws_ok($$select public.take_site_form_quota(null, 'last@x.com')$$, 'PT429', 'site_form_limit',
  'the 61st of the day is refused');

select * from finish();
rollback;
