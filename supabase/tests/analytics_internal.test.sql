-- Internal analytics accounts (20261201100000_analytics_internal_flag.sql): the list is closed to everyone signed in;
-- analytics_internal() answers only about the caller's own email; only the service role can replace the list.
begin;
select plan(12);

-- ---------- Who can reach what ----------
select ok(not has_table_privilege('anon', 'private.analytics_internal_hashes', 'select')
  and not has_table_privilege('authenticated', 'private.analytics_internal_hashes', 'select')
  and not has_table_privilege('authenticated', 'private.analytics_internal_hashes', 'insert'),
  'visitors and signed-in users cannot read or write the list');
select ok((select relrowsecurity from pg_class where oid = 'private.analytics_internal_hashes'::regclass), 'the list has RLS on');
select ok(has_function_privilege('authenticated', 'public.analytics_internal()', 'execute')
  and not has_function_privilege('anon', 'public.analytics_internal()', 'execute'),
  'signed-in users (only) can ask about themselves');
select ok(not has_function_privilege('authenticated', 'public.replace_analytics_internal_hashes(text[])', 'execute')
  and not has_function_privilege('anon', 'public.replace_analytics_internal_hashes(text[])', 'execute')
  and has_function_privilege('service_role', 'public.replace_analytics_internal_hashes(text[])', 'execute'),
  'only the service role can replace the list');

-- ---------- Replacing the list ----------
set local role service_role;
select is(public.replace_analytics_internal_hashes(array[
  encode(sha256(convert_to('owner@example.com', 'UTF8')), 'hex'),
  encode(sha256(convert_to('owner@example.com', 'UTF8')), 'hex')
]), 1, 'the service role replaces the list (duplicates kept once)');
select throws_ok($$select public.replace_analytics_internal_hashes(array['owner@example.com'])$$, '22023', null,
  'a plain address (not a hash) is refused');
reset role;
select is((select count(*)::int from private.analytics_internal_hashes), 1, 'a refused replace changes nothing');

-- ---------- Answering about the caller ----------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","email":"Owner@Example.com "}', true);
select ok(public.analytics_internal(), 'an internal account (any letter case) is internal');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","email":"owner+smoke@example.com"}', true);
select ok(public.analytics_internal(), 'its +tag variant too');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated","email":"coach@example.com"}', true);
select ok(not public.analytics_internal(), 'anyone else is not');
select throws_ok($$select count(*) from private.analytics_internal_hashes$$, '42501', null, 'and cannot read the list itself');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}', true);
select ok(not public.analytics_internal(), 'a token without an email is not internal');
reset role;

select * from finish();
rollback;
