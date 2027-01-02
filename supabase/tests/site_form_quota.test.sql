-- The public website's form quota (20261130030000_site_form_quota.sql; daily totals: 20261229100000). One transaction, so now() is fixed and every
-- call lands in the same hour and day window. Visitors are passed as the website passes them: already-salted hashes.
begin;
select plan(18);

-- ---------- Who can call it ----------
select ok(not has_function_privilege('anon', 'public.take_site_form_quota(text, text, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.take_site_form_quota(text, text, text)', 'execute'),
  'visitors and signed-in users cannot call take_site_form_quota (only the website server, as the service role)');
select ok(has_function_privilege('service_role', 'public.take_site_form_quota(text, text, text)', 'execute'), 'the service role can');
select ok(not has_function_privilege('authenticated', 'public.give_back_site_form_quota(text, text, text)', 'execute')
  and has_function_privilege('service_role', 'public.give_back_site_form_quota(text, text, text)', 'execute'),
  'only the service role can give quota back');
select ok(not has_function_privilege('service_role', 'private.site_form_key(text, text)', 'execute'), 'the key helper is private');
select throws_ok($$select public.take_site_form_quota('other', 'v', 'a@x.com')$$, '22023', null, 'an unknown form is refused');

-- ---------- Per email: 3 a day, whatever the letter case ----------
select lives_ok($$select public.take_site_form_quota('contact', 'visitor-e' || g, e)
  from unnest(array['a@x.com', 'A@X.com', ' a@x.com ']) with ordinality as t(e, g)$$, '3 messages from one email in a day are allowed');
select throws_ok($$select public.take_site_form_quota('contact', 'visitor-e9', 'a@x.com')$$, 'PT429', 'site_form_limit',
  'the 4th from that email is refused');
select is((select count(*)::int from private.rate_counters where key = private.rate_counter_key(private.site_form_key('ip_h', 'visitor-e9'), interval '1 hour')), 0,
  'the refused one did not use the visitor''s allowance');

-- ---------- Per visitor: 5 an hour ----------
delete from private.rate_counters where key = private.rate_counter_key('site_all_other', interval '1 day'); -- room for five
select lives_ok($$select public.take_site_form_quota('gym', 'visitor-1', 'p' || g || '@x.com') from generate_series(1, 5) g$$,
  '5 messages from one visitor in an hour are allowed');
select throws_ok($$select public.take_site_form_quota('gym', 'visitor-1', 'p6@x.com')$$, 'PT429', 'site_form_limit',
  'the 6th from that visitor is refused');
select is((select count(*)::int from private.rate_counters where key like '%@%' or key like '%visitor%'), 0,
  'counters never store an email address or visitor value (only hashes)');

-- ---------- Daily totals: contact + gym 5, request access 10 on its own ----------
-- The messages above are cleared, so this part counts the total from nothing.
delete from private.rate_counters where key = private.rate_counter_key('site_all_other', interval '1 day');
select lives_ok($$select public.take_site_form_quota('contact', null, 'q' || g || '@x.com') from generate_series(1, 5) g$$,
  'contact and gym plans share 5 a day');
select throws_ok($$select public.take_site_form_quota('gym', null, 'last@x.com')$$, 'PT429', 'site_form_busy',
  'the 6th contact or gym message of the day is refused as "busy"');
select lives_ok($$select public.take_site_form_quota('access', null, 'r' || g || '@x.com') from generate_series(1, 10) g$$,
  'requests for access still have their own 10 a day');
select throws_ok($$select public.take_site_form_quota('access', null, 'r11@x.com')$$, 'PT429', 'site_form_busy',
  'the 11th request for access is refused');

-- ---------- Give back: a send that failed returns its hits ----------
select public.give_back_site_form_quota('access', null, 'r10@x.com');
select lives_ok($$select public.take_site_form_quota('access', null, 'r11@x.com')$$,
  'after a failed send is given back, the next request for access fits again');
select public.give_back_site_form_quota('contact', 'visitor-1', 'p5@x.com');
select is((select hits from private.rate_counters where key = private.rate_counter_key(private.site_form_key('ip_h', 'visitor-1'), interval '1 hour')), 4,
  'the visitor gets that send back too');
select public.give_back_site_form_quota('contact', 'visitor-1', 'never@x.com');
select is((select hits from private.rate_counters where key = private.rate_counter_key(private.site_form_key('ip_h', 'visitor-1'), interval '1 hour')), 4,
  'giving back for an email that was never counted changes nothing');

select * from finish();
rollback;
