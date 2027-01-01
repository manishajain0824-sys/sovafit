-- Coach assistant (Sova) limits: assistant_take_call() counts one model call for the signed-in coach before the proxy
-- calls the model, and refuses over the per-coach minute and day, per-workspace day and global day limits.
-- 20261231220000_assistant_limits.sql
begin;
select plan(28);

update public.app_config set coach_db_two_step = true;

select tests.create_user('al-coach@t.local', 'Coach A') as coach \gset
select tests.create_user('al-staff@t.local', 'Staff A') as staff \gset
select tests.create_user('al-other@t.local', 'Coach B') as other \gset
select tests.create_user('al-client@t.local', 'Client A') as cl \gset
select tests.create_workspace('AL WS A', :'coach') as ws \gset
select tests.create_workspace('AL WS B', :'other') as ws_b \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws', :'staff', 'staff');
select tests.add_client(:'ws', :'cl');
-- Every coach here has Sova (20261231240000_assistant_access.sql; a coach without it gets 'no_access', tested in
-- assistant_access.test.sql).
insert into public.assistant_access (workspace_id, coach_id) values (:'ws', :'coach'), (:'ws', :'staff'), (:'ws_b', :'other');

-- The table: row-level security on, no policies, no grants for website users.
select ok((select relrowsecurity from pg_class where oid = 'public.assistant_usage'::regclass), 'assistant_usage has RLS on');
select is((select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'assistant_usage'), 0,
  'assistant_usage has no policies');
select ok(not has_table_privilege('authenticated', 'public.assistant_usage', 'select')
  and not has_table_privilege('authenticated', 'public.assistant_usage', 'insert')
  and not has_table_privilege('authenticated', 'public.assistant_usage', 'update')
  and not has_table_privilege('authenticated', 'public.assistant_usage', 'delete')
  and not has_table_privilege('anon', 'public.assistant_usage', 'select'),
  'website users have no table access');
select ok(not has_function_privilege('anon', 'public.assistant_take_call(uuid, uuid)', 'execute'), 'anon cannot call it');
select ok(not has_function_privilege('authenticated', 'public.assistant_take_call(uuid, uuid)', 'execute')
  and has_function_privilege('service_role', 'public.assistant_take_call(uuid, uuid)', 'execute'), 'only the service role can call it');

-- Website users are refused, a coach of the workspace too: they could use up the shared daily limit.
select tests.act_as(:'coach');
select throws_ok(format('select public.assistant_take_call(%L, %L)', :'ws', :'coach'), '42501', null,
  'a coach cannot call it directly');
select throws_ok('select count(*) from public.assistant_usage', '42501', null, 'the coach cannot read the counters');
select throws_ok(format('insert into public.assistant_usage (scope, subject, bucket, calls) values (%L, %L, now(), 0)',
  'coach_day', :'coach'), '42501', null, 'the coach cannot write a counter (e.g. to reset their own)');
select throws_ok('delete from public.assistant_usage', '42501', null, 'the coach cannot delete counters');
select tests.act_as(:'cl');
select throws_ok(format('select public.assistant_take_call(%L, %L)', :'ws', :'coach'), '42501', null,
  'a client cannot call it');
reset role;

-- The proxy (service role): one call counts once for each scope.
set local role service_role;
select is(public.assistant_take_call(:'ws', :'coach'), 'ok', 'the proxy counts a call for a coach of the workspace');
reset role;
select results_eq(
  format($q$select scope, calls from public.assistant_usage where subject in (%L, %L, %L) order by scope$q$,
    :'coach', :'ws', '00000000-0000-0000-0000-000000000000'),
  $q$values ('coach_day', 1), ('coach_minute', 1), ('global_day', 1), ('workspace_day', 1)$q$,
  'one call adds one to the coach minute, coach day, workspace day and global day counters');

-- Cross-workspace and cross-role: refused, and nothing is counted.
set local role service_role;
select throws_ok(format('select public.assistant_take_call(%L, %L)', :'ws_b', :'coach'), '42501', null,
  'not for a workspace the coach does not coach');
select throws_ok(format('select public.assistant_take_call(null, %L)', :'coach'), '42501', null, 'no workspace is refused');
select throws_ok(format('select public.assistant_take_call(%L, %L)', :'ws', :'cl'), '42501', null,
  'not for a client of the workspace');
reset role;
select is((select coalesce(sum(calls), 0)::int from public.assistant_usage where subject in (:'ws_b', :'cl')), 0,
  'refused calls count nothing for the other workspace or the client');
select is((select calls from public.assistant_usage where scope = 'coach_day' and subject = :'coach'), 1,
  'refused calls do not add to the coach count');

-- Per coach per minute: 20.
set local role service_role;
select is((select count(*)::int from generate_series(1, 19) where public.assistant_take_call(:'ws', :'coach') = 'ok'), 19,
  'the coach can take 20 calls in a minute');
select is(public.assistant_take_call(:'ws', :'coach'), 'rate_limited', 'the 21st call in the minute is refused');
reset role;
select is((select calls from public.assistant_usage where scope = 'coach_minute' and subject = :'coach'), 20,
  'the minute counter stops at the limit');
select is((select calls from public.assistant_usage where scope = 'coach_day' and subject = :'coach'), 20,
  'a refused call adds nothing to the day counters (all or nothing)');

-- Per coach per day: 120. Another coach of the same workspace is counted on their own.
update public.assistant_usage set calls = 0 where scope = 'coach_minute' and subject = :'coach';
update public.assistant_usage set calls = 120 where scope = 'coach_day' and subject = :'coach';
set local role service_role;
select is(public.assistant_take_call(:'ws', :'coach'), 'coach_daily_limit', 'over the coach day limit is refused');
set local role service_role;
select is(public.assistant_take_call(:'ws', :'staff'), 'ok', 'a second coach of the same workspace has their own count');

-- Per workspace per day: 200.
reset role;
update public.assistant_usage set calls = 200 where scope = 'workspace_day' and subject = :'ws';
set local role service_role;
select is(public.assistant_take_call(:'ws', :'staff'), 'workspace_daily_limit', 'over the workspace day limit is refused');
set local role service_role;
select is(public.assistant_take_call(:'ws_b', :'other'), 'ok', 'another workspace is not affected by the first one''s limit');

-- Global per day: 250.
reset role;
update public.assistant_usage set calls = 250 where scope = 'global_day' and subject = '00000000-0000-0000-0000-000000000000';
set local role service_role;
select is(public.assistant_take_call(:'ws_b', :'other'), 'global_daily_limit', 'over the global day limit is refused');
reset role;
select is((select calls from public.assistant_usage where scope = 'coach_day' and subject = :'other'), 1,
  'a refusal keeps the coach count where it was');

-- The counters are one row per scope, subject and window, updated under a row lock, so two calls at once can't both
-- take the last slot: the upsert's "calls < limit" test runs on the locked, latest row.
select ok((select prosecdef from pg_proc where oid = 'public.assistant_take_call(uuid, uuid)'::regprocedure),
  'the function runs as its owner (security definer)');

select * from finish();
rollback;
