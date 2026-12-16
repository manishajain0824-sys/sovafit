-- Food search cache (20261213200000_food_search_cache.sql): only the service role may read or write it, through the two
-- security-definer functions. anon and signed-in users can neither run them nor touch the table.
begin;
select plan(20);

select tests.create_user('fc-a@t.local', 'Fc A') as ua \gset

-- ---------- Structure ----------
select ok((select relrowsecurity from pg_class where oid = 'public.food_search_cache'::regclass), 'row level security is on');
select is((select count(*)::int from pg_policies where tablename = 'food_search_cache'), 0, 'and there are no policies');
select ok(not has_table_privilege('anon', 'public.food_search_cache', 'select')
  and not has_table_privilege('authenticated', 'public.food_search_cache', 'select')
  and not has_table_privilege('authenticated', 'public.food_search_cache', 'insert'), 'no table grants for anon or signed-in users');
select ok(not has_function_privilege('anon', 'public.get_food_search_cache(text, int)', 'execute')
  and not has_function_privilege('authenticated', 'public.get_food_search_cache(text, int)', 'execute')
  and not has_function_privilege('anon', 'public.put_food_search_cache(text, int, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.put_food_search_cache(text, int, jsonb)', 'execute'),
  'anon and signed-in users have no execute grant');
select ok(has_function_privilege('service_role', 'public.get_food_search_cache(text, int)', 'execute')
  and has_function_privilege('service_role', 'public.put_food_search_cache(text, int, jsonb)', 'execute'), 'the service role does');
select ok((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) from pg_proc p
  where p.oid in ('public.get_food_search_cache(text, int)'::regprocedure, 'public.put_food_search_cache(text, int, jsonb)'::regprocedure)),
  'both are security definer with an empty search_path');
select ok(not exists (select 1 from information_schema.columns where table_name = 'food_search_cache' and column_name ilike '%user%'),
  'the table has no user column');

-- ---------- Callers ----------
select tests.act_as_anon();
select throws_ok($$select * from public.get_food_search_cache('rice', 1)$$, '42501', null, 'anon cannot read through the function');
select throws_ok($$select public.put_food_search_cache('rice', 1, '{"hits":[],"total":0}')$$, '42501', null, 'anon cannot write');
select throws_ok($$select * from public.food_search_cache$$, '42501', null, 'anon cannot read the table');
reset role;
select tests.act_as(:'ua');
select throws_ok($$select * from public.get_food_search_cache('rice', 1)$$, '42501', null, 'a signed-in user cannot read through the function');
select throws_ok($$select public.put_food_search_cache('rice', 1, '{"hits":[],"total":0}')$$, '42501', null, 'a signed-in user cannot write');
select throws_ok($$select * from public.food_search_cache$$, '42501', null, 'a signed-in user cannot read the table');
reset role;
-- Even with the grant, a non-service caller is refused inside the functions.
grant execute on function public.put_food_search_cache(text, int, jsonb) to authenticated;
select tests.act_as(:'ua');
select throws_ok($$select public.put_food_search_cache('rice', 1, '{"hits":[],"total":0}')$$, '42501', 'Not allowed.', 'the function itself refuses a non-service role');
reset role;
revoke execute on function public.put_food_search_cache(text, int, jsonb) from authenticated;

-- ---------- Service role ----------
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select public.put_food_search_cache('rice', 1, '{"hits":[],"total":0}');
select is((select (response ->> 'total')::int from public.get_food_search_cache('rice', 1)), 0, 'a stored entry reads back');
select public.put_food_search_cache('rice', 1, '{"hits":[],"total":7}');
select is((select (response ->> 'total')::int from public.get_food_search_cache('rice', 1)), 7, 'a second write replaces it');
select throws_ok($$select public.put_food_search_cache(' Rice ', 1, '{"hits":[],"total":0}')$$, '22023', null, 'a key that is not normalized is refused');
select throws_ok($$select public.put_food_search_cache('rice', 99, '{"hits":[],"total":0}')$$, '22023', null, 'a bad page is refused');
reset role;

-- ---------- Cleanup keeps entries for 180 days ----------
insert into public.food_search_cache (q, page, response, fetched_at) values
  ('old term', 1, '{"hits":[],"total":0}', now() - interval '181 days'),
  ('mid term', 1, '{"hits":[],"total":0}', now() - interval '179 days');
set local role service_role;
select public.put_food_search_cache('new term', 1, '{"hits":[],"total":0}');
reset role;
select is((select count(*)::int from public.food_search_cache where q = 'old term'), 0, 'an entry untouched for 181 days is dropped');
select is((select count(*)::int from public.food_search_cache where q = 'mid term'), 1, 'one of 179 days is kept');

select * from finish();
rollback;
