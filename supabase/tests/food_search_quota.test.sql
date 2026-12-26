-- Request quota for the food-search Edge Function (20261212300000_food_search_quota.sql): only the service role may call
-- it; per user 30 a minute and 400 a day; USDA 900 an hour and Open Food Facts 80 a minute for everyone together.
-- The file runs in one transaction, so now() (and with it every rate window) is fixed.
begin;
select plan(16);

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
select is((select count(*) filter (where r)::int from (select public.take_food_search_quota(:'ua', 'off') as r
  from generate_series(1, 30)) s), 30, '30 lookups in a minute are allowed');
select is(public.take_food_search_quota(:'ua', 'off'), false, 'the 31st in the minute is refused');
select is(public.take_food_search_quota(:'ub', 'off'), true, 'another user is not affected by that');
reset role;

-- The minute window rolls over: moving the counter back a minute lets the user in again (the day counter has room).
update private.rate_counters set window_start = window_start - interval '1 minute' where key = private.rate_counter_key('food_user_min:' || :'ua', interval '1 minute');
set local role service_role;
select is(public.take_food_search_quota(:'ua', 'off'), true, 'the next minute starts a fresh allowance');
reset role;

-- ---------- Per user: 400 a day ----------
update private.rate_counters set hits = 399 where key = private.rate_counter_key('food_user_day:' || :'ub', interval '1 day');
set local role service_role;
select is(public.take_food_search_quota(:'ub', 'off'), true, 'the 400th of the day is allowed');
select is(public.take_food_search_quota(:'ub', 'off'), false, 'the 401st of the day is refused');
reset role;

-- ---------- Shared allowance: refused users do not use it; the cap is enforced per provider ----------
-- Allowed calls so far: ua 30 + 1, ub 1 + 1 = 33. The refused ones (ua's 31st, ub's 401st) did not count.
select is((select hits from private.rate_counters where key = private.rate_counter_key('food_global_off', interval '1 minute')), 33,
  'only allowed calls count against the shared Open Food Facts allowance');
insert into private.rate_counters (key, window_start, hits)
  values (private.rate_counter_key('food_global_fdc', interval '1 hour'), to_timestamp(floor(extract(epoch from now()) / 3600) * 3600), 900);
set local role service_role;
select is(public.take_food_search_quota(:'uc', 'fdc'), false, 'when the shared USDA hour is used up, everyone is refused');
reset role;

select * from finish();
rollback;
