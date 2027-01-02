-- Request quota for the food-search Edge Function (20261212300000_food_search_quota.sql): only the service role may call
-- it; per user 30 a minute and 400 a day; USDA 900 an hour and Open Food Facts 2 every 10 seconds for everyone together (4 a minute per user).
-- The file runs in one transaction, so now() (and with it every rate window) is fixed.
begin;
select plan(25);

select tests.create_user('fq-a@t.local', 'Fq A') as ua \gset
select tests.create_user('fq-b@t.local', 'Fq B') as ub \gset
select tests.create_user('fq-c@t.local', 'Fq C') as uc \gset

-- ---------- Structure ----------
select ok(not has_function_privilege('anon', 'public.take_food_search_quota(uuid, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.take_food_search_quota(uuid, text)', 'execute'),
  'anon and signed-in users have no execute grant');
select ok(has_function_privilege('service_role', 'public.take_food_search_quota(uuid, text)', 'execute'),
  'the service role does');
select ok((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p
  where p.oid = 'public.take_food_search_quota(uuid, text)'::regprocedure), 'security definer with an empty search_path');

-- ---------- Callers (the grant is the first wall, the role check inside the function the second) ----------
select tests.act_as_anon();
select throws_ok(format($$select public.take_food_search_quota(%L, 'fdc')$$, :'ua'), '42501', null, 'anon is refused');
reset role;
select tests.act_as(:'ua');
select throws_ok(format($$select public.take_food_search_quota(%L, 'fdc')$$, :'ua'), '42501', null, 'a signed-in user is refused');
reset role;
-- Even with the grant, a non-service caller is refused inside the function.
grant execute on function public.take_food_search_quota(uuid, text) to authenticated;
select tests.act_as(:'ua');
select throws_ok(format($$select public.take_food_search_quota(%L, 'fdc')$$, :'ua'), '42501', 'Not allowed.',
  'the function itself refuses a non-service role');
reset role;
revoke execute on function public.take_food_search_quota(uuid, text) from authenticated;

select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select throws_ok(format($$select public.take_food_search_quota(%L, 'bing')$$, :'ua'), '22023', null, 'an unknown provider is refused');
select throws_ok($$select public.take_food_search_quota(null, 'fdc')$$, '22023', null, 'no user is refused');

-- ---------- Per user: 30 a minute ----------
select is((select count(*) filter (where r)::int from (select public.take_food_search_quota(:'ua', 'fdc') as r
  from generate_series(1, 30)) s), 30, '30 lookups in a minute are allowed');
select is(public.take_food_search_quota(:'ua', 'fdc'), false, 'the 31st in the minute is refused');
select is(public.take_food_search_quota(:'ub', 'fdc'), true, 'another user is not affected by that');
reset role;

-- The minute window rolls over: moving the counter back a minute lets the user in again (the day counter has room).
update private.rate_counters set window_start = window_start - interval '1 minute' where key = private.rate_counter_key('food_user_min:' || :'ua', interval '1 minute');
set local role service_role;
select is(public.take_food_search_quota(:'ua', 'fdc'), true, 'the next minute starts a fresh allowance');
reset role;

-- ---------- Per user: 400 a day ----------
update private.rate_counters set hits = 399 where key = private.rate_counter_key('food_user_day:' || :'ub', interval '1 day');
set local role service_role;
select is(public.take_food_search_quota(:'ub', 'fdc'), true, 'the 400th of the day is allowed');
select is(public.take_food_search_quota(:'ub', 'fdc'), false, 'the 401st of the day is refused');
reset role;

-- ---------- Open Food Facts: 15 a minute per IP address, so 2 per 10 s for everyone (at most 14 in any 60 s) ----------
set local role service_role;
select is((select count(*) filter (where r)::int from (select public.take_food_search_quota(:'uc', 'off') as r
  from generate_series(1, 2)) s), 2, 'two Open Food Facts lookups in 10 seconds are allowed');
select is(public.take_food_search_quota(:'ua', 'off'), false, 'a third within 10 seconds is refused, whoever asks');
reset role;
select is((select hits from private.rate_counters where key = private.rate_counter_key('food_global_off', interval '10 seconds')), 2,
  'only allowed calls count against the shared Open Food Facts allowance');
update private.rate_counters set window_start = window_start - interval '10 seconds' where key = private.rate_counter_key('food_global_off', interval '10 seconds');
set local role service_role;
select is(public.take_food_search_quota(:'ua', 'off'), true, 'the next 10 seconds start a fresh allowance');
reset role;

-- ---------- Open Food Facts per user: 4 a minute, so one account cannot hold the shared allowance ----------
select tests.create_user('fq-d@t.local', 'Fq D') as ud \gset
delete from private.rate_counters where key = private.rate_counter_key('food_global_off', interval '10 seconds');
set local role service_role;
select is((select count(*) filter (where r)::int from (select public.take_food_search_quota(:'ud', 'off') as r
  from generate_series(1, 2)) s), 2, 'a user is allowed two Open Food Facts lookups');
reset role;
delete from private.rate_counters where key = private.rate_counter_key('food_global_off', interval '10 seconds');
set local role service_role;
select is((select count(*) filter (where r)::int from (select public.take_food_search_quota(:'ud', 'off') as r
  from generate_series(1, 2)) s), 2, 'and two more in the same minute');
reset role;
delete from private.rate_counters where key = private.rate_counter_key('food_global_off', interval '10 seconds');
set local role service_role;
select is(public.take_food_search_quota(:'ud', 'off'), false, 'the 5th in the minute is refused');
select is(public.take_food_search_quota(:'uc', 'off'), true, 'another user still gets Open Food Facts');
reset role;
select is((select hits from private.rate_counters where key = private.rate_counter_key('food_global_off', interval '10 seconds')), 1,
  'a user over their own limit does not use the shared allowance');

-- ---------- Shared USDA allowance ----------
-- Allowed USDA calls so far: ua 30 + 1, ub 1 + 1. Refused ones did not count.
select is((select hits from private.rate_counters where key = private.rate_counter_key('food_global_fdc', interval '1 hour')), 33,
  'only allowed calls count against the shared USDA allowance');
insert into private.rate_counters (key, window_start, hits)
  values (private.rate_counter_key('food_global_fdc', interval '1 hour'), to_timestamp(floor(extract(epoch from now()) / 3600) * 3600), 900)
  on conflict (key, window_start) do update set hits = 900;
set local role service_role;
select is(public.take_food_search_quota(:'uc', 'fdc'), false, 'when the shared USDA hour is used up, everyone is refused');
reset role;

select * from finish();
rollback;
