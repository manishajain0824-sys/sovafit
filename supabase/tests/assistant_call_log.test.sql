-- Coach assistant (Sova) token log: numbers only, written by the assistant-proxy alone.
-- 20261231280000_assistant_call_log.sql
begin;
select plan(20);

select tests.create_user('cl-coach@t.local', 'Coach A') as coach \gset
select tests.create_user('cl-client@t.local', 'Client A') as cl \gset
select tests.create_workspace('CL WS A', :'coach') as ws \gset
select tests.add_client(:'ws', :'cl');
-- A shared local database may already hold calls.
delete from public.assistant_call_log;
\set log 'public.assistant_log_call(uuid, integer, text, integer, integer, integer, integer, bigint)'

-- Nobody but the service role, and only through the function.
select ok((select relrowsecurity from pg_class where oid = 'public.assistant_call_log'::regclass), 'RLS is on');
select is((select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'assistant_call_log'), 0, 'and no policies');
select ok(not has_table_privilege(r, 'public.assistant_call_log', 'select, insert, update, delete'), r || ' has nothing on the table')
  from unnest(array['anon', 'authenticated', 'service_role']) r;
select ok(not has_function_privilege(r, :'log', 'execute'), r || ' cannot log')
  from unnest(array['anon', 'authenticated']) r;

-- No words and no person: the only text is the stop reason, from a fixed list.
select is(
  (select array_agg(attname::text order by attnum) from pg_attribute where attrelid = 'public.assistant_call_log'::regclass and attnum > 0 and not attisdropped
     and atttypid not in ('int2'::regtype, 'int4'::regtype, 'int8'::regtype, 'timestamptz'::regtype)),
  array['question_id', 'stop'], 'nothing but numbers, a random id and the stop reason');
select is((select count(*)::int from pg_constraint where conrelid = 'public.assistant_call_log'::regclass and contype = 'f'), 0, 'no link to a person or a workspace');

set local role service_role;
select lives_ok($$ select public.assistant_log_call('0c000000-0000-4000-8000-00000000000c', 1, 'tool_use', 120, 2000, 100, 8, 49) $$, 'the proxy logs a call');
select lives_ok($$ select public.assistant_log_call(null, 2, 'end_turn', 0, 0, 0, 0, 0) $$, 'an older website sends no question id');
select throws_ok($$ select public.assistant_log_call(null, 1, 'Who needs me today?', 1, 1, 1, 1, 1) $$, '23514', null, 'text cannot get in as a stop reason');
select throws_ok($$ select public.assistant_log_call(null, 1, 'end_turn', -1, 0, 0, 0, 0) $$, '23514', null, 'no negative counts');
reset role;
select results_eq(
  $$ select call_no::int, stop, input_tokens, cache_read_tokens, cache_write_tokens, output_tokens, micro_usd::int from public.assistant_call_log where question_id is not null $$,
  $$ values (1, 'tool_use', 120, 2000, 100, 8, 49) $$, 'each number in its own column');

-- A coach and a client see and write nothing.
select tests.act_as(:'coach');
select throws_ok('select * from public.assistant_call_log', '42501', null, 'a coach cannot read it');
select throws_ok($$ select public.assistant_log_call(null, 1, 'end_turn', 0, 0, 0, 0, 0) $$, '42501', null, 'a coach cannot log');
select tests.act_as(:'cl');
select throws_ok('select * from public.assistant_call_log', '42501', null, 'a client cannot read it');
select throws_ok($$ select public.assistant_log_call(null, 1, 'end_turn', 0, 0, 0, 0, 0) $$, '42501', null, 'a client cannot log');
reset role;

-- 90 days.
update public.assistant_call_log set at = now() - interval '91 days' where question_id is not null;
select public.assistant_log_call(null, 1, 'end_turn', 0, 0, 0, 0, 0);
select is((select count(*)::int from public.assistant_call_log where at < now() - interval '90 days'), 0, 'older calls go');
select is((select count(*)::int from public.assistant_call_log), 2, 'newer ones stay');

select * from finish();
rollback;
