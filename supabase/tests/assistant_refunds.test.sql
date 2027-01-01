-- Coach assistant (Sova) uses left and monthly money stop: assistant_start_call() counts a call, reserves its worst
-- case and says which limit was hit; assistant_settle_call() puts the real cost in; assistant_refund_call() gives a
-- refused call back. 20261231260000_assistant_refunds.sql
begin;
select plan(70);

update public.app_config set coach_db_two_step = true;

select tests.create_user('ar-coach@t.local', 'Coach A') as coach \gset
select tests.create_user('ar-staff@t.local', 'Staff A') as staff \gset
select tests.create_user('ar-other@t.local', 'Coach B') as other \gset
select tests.create_user('ar-client@t.local', 'Client A') as cl \gset
select tests.create_workspace('AR WS A', :'coach') as ws \gset
select tests.create_workspace('AR WS B', :'other') as ws_b \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws', :'staff', 'staff');
select tests.add_client(:'ws', :'cl');
insert into public.assistant_access (workspace_id, coach_id) values (:'ws', :'coach'), (:'ws_b', :'other');
\set everyone '00000000-0000-0000-0000-000000000000'
-- A shared local database may already hold today's everyone counter.
delete from public.assistant_usage;
delete from public.assistant_spend;

create function pg_temp.used(p_scope text, p_subject uuid) returns integer language sql as
  $$ select coalesce(sum(calls), 0)::int from public.assistant_usage where scope = p_scope and subject = p_subject $$;
create function pg_temp.spent() returns bigint language sql as $$ select coalesce(sum(micro_usd), 0)::bigint from public.assistant_spend $$;

-- Nobody but the service role.
select ok((select relrowsecurity from pg_class where oid = ('public.' || t)::regclass), t || ' has RLS on')
  from unnest(array['assistant_calls', 'assistant_spend']) t;
select is((select count(*)::int from pg_policies where schemaname = 'public' and tablename in ('assistant_calls', 'assistant_spend')), 0, 'and no policies');
select ok(not has_table_privilege(r, 'public.' || t, 'select, insert, update, delete'), format('%s has nothing on %s', r, t))
  from unnest(array['anon', 'authenticated', 'service_role']) r, unnest(array['assistant_calls', 'assistant_spend']) t;
select ok(not has_function_privilege(r, f, 'execute'), format('%s cannot run %s', r, f))
  from unnest(array['anon', 'authenticated']) r,
    unnest(array['public.assistant_start_call(uuid, uuid, bigint)', 'public.assistant_settle_call(uuid, bigint)', 'public.assistant_refund_call(uuid)', 'public.assistant_quota(uuid, uuid)']) f;
select tests.act_as(:'coach');
select throws_ok(format('select public.assistant_refund_call(%L)', gen_random_uuid()), '42501', null, 'a coach cannot refund');
select throws_ok(format('select public.assistant_quota(%L, %L)', :'ws_b', :'other'), '42501', null, 'a coach cannot read another workspace''s count');
select throws_ok(format('select public.assistant_settle_call(%L, 0)', gen_random_uuid()), '42501', null, 'a coach cannot settle');
select tests.act_as(:'cl');
select throws_ok(format('select public.assistant_refund_call(%L)', gen_random_uuid()), '42501', null, 'a client cannot refund');
reset role;

-- Count, then what is left.
set local role service_role;
select is(public.assistant_quota(:'ws', :'coach') - 'resets_at', '{"limit": 120, "left": 120, "reached": null}'::jsonb, 'nothing used yet');
select is((public.assistant_quota(:'ws', :'coach') ->> 'resets_at')::timestamptz,
  (date_trunc('day', now() at time zone 'UTC') + interval '1 day') at time zone 'UTC', 'resets at the next 00:00 UTC');
select public.assistant_start_call(:'ws', :'coach', 15000) as s \gset
select is(:'s'::jsonb ->> 'result', 'ok', 'a call is counted');
select is((:'s'::jsonb -> 'quota' ->> 'left')::int, 119, 'and the answer says how many are left after it');
reset role;
select is(pg_temp.used('coach_day', :'coach'), 1, 'one counted for the coach');

-- A provider failure: given back once, the minute counter stays (it protects against hammering a provider that is down).
select (:'s'::jsonb ->> 'call_id') as call_id \gset
set local role service_role;
select is(public.assistant_refund_call(:'call_id'), true, 'the call is given back');
select is(public.assistant_refund_call(:'call_id'), false, 'never twice');
select is(public.assistant_refund_call(gen_random_uuid()), false, 'an unknown call gives nothing back');
select is(public.assistant_refund_call(null), false, 'nor does no call');
reset role;
select is(array[pg_temp.used('coach_day', :'coach'), pg_temp.used('workspace_day', :'ws'), pg_temp.used('global_day', :'everyone'), pg_temp.used('coach_minute', :'coach')],
  array[0, 0, 0, 1], 'the three day counters go back, the minute counter does not');

-- Money: the worst case is held before the call, the real cost replaces it after, once.
select is(pg_temp.spent(), 0::bigint, 'a refused call costs nothing');
set local role service_role;
select public.assistant_start_call(:'ws', :'coach', 15000) ->> 'call_id' as paid \gset
reset role;
select is(pg_temp.spent(), 15000::bigint, 'the worst case is held while the call runs');
set local role service_role;
select is(public.assistant_settle_call(:'paid', 240), true, 'the real cost comes in');
select is(public.assistant_settle_call(:'paid', 0), false, 'never twice');
select is(public.assistant_refund_call(:'paid'), false, 'a call the provider charged is never given back');
select is(public.assistant_settle_call(gen_random_uuid(), 0), false, 'an unknown call changes nothing');
select public.assistant_start_call(:'ws', :'coach', 15000) ->> 'call_id' as lost \gset
select public.assistant_start_call(:'ws', :'coach', 15000) ->> 'call_id' as over \gset
select is(public.assistant_settle_call(:'over', 16000), true, 'a cost above the worst case');
reset role;
select is(pg_temp.spent(), (240 + 15000 + 16000)::bigint, 'counts in full, and a call with no known outcome keeps its worst case');
select is(pg_temp.used('coach_day', :'coach'), 3, 'all three stay counted');
set local role service_role;
select throws_ok(format('select public.assistant_settle_call(%L, %s)', :'lost', c), '22023', 'bad_cost', format('a cost of %s is refused', c))
  from unnest(array['-1', 'null']) c;
select throws_ok(format('select public.assistant_start_call(%L, %L, %s)', :'ws', :'coach', r), '22023', 'bad_reserve', format('a worst case of %s is refused', r))
  from unnest(array['0', '-5', '20001', 'null']) r;
reset role;
-- An old lost call is cleaned up; its money is not.
update public.assistant_calls set started_at = now() - interval '2 days' where id = :'lost';
update public.assistant_spend set micro_usd = 99985000;

-- The cap: a call that exactly fits is the last one; the next is refused and uses nothing.
set local role service_role;
select public.assistant_start_call(:'ws', :'coach', 15000) as last \gset
select is(:'last'::jsonb ->> 'result', 'ok', 'a call that exactly fits under $100 goes through');
select public.assistant_start_call(:'ws', :'coach', 1) as stop \gset
select is(:'stop'::jsonb ->> 'result', 'monthly_limit', 'the next one is refused, even for a micro-dollar');
select is(:'stop'::jsonb ->> 'call_id', null, 'with no call to give back');
select is(:'stop'::jsonb #>> '{quota,reached}', 'global_month', 'by name');
select is((:'stop'::jsonb #>> '{quota,resets_at}')::timestamptz,
  (date_trunc('month', now() at time zone 'UTC') + interval '1 month') at time zone 'UTC', 'back on the 1st, 00:00 UTC');
select is(public.assistant_start_call(:'ws_b', :'other', 15000) ->> 'result', 'monthly_limit', 'for every coach');
select is(public.assistant_take_call(:'ws', :'coach'), 'monthly_limit', 'and for the old proxy''s function');
reset role;
select is(pg_temp.spent(), 100000000::bigint, 'the total stays at $100');
select is(array[pg_temp.used('coach_day', :'coach'), pg_temp.used('coach_minute', :'other')], array[4, 0], 'refused calls are not counted');
select is((select count(*)::int from public.assistant_calls where id = :'lost'), 0, 'the lost call''s row is gone');
-- A call from last month settles in last month.
select (:'last'::jsonb ->> 'call_id') as last_id \gset
update public.assistant_calls set started_at = date_trunc('month', now() at time zone 'UTC') at time zone 'UTC' - interval '1 minute' where id = :'last_id';
insert into public.assistant_spend (month, micro_usd) values ((date_trunc('month', now() at time zone 'UTC') - interval '1 month')::date, 15000);
set local role service_role;
select public.assistant_settle_call(:'last_id', 100);
reset role;
select results_eq('select micro_usd from public.assistant_spend order by month', array[100, 100000000]::bigint[], 'a call settles in the month it started');
-- The old proxy's calls are held at the most one call may cost.
delete from public.assistant_spend;
set local role service_role;
select is(public.assistant_take_call(:'ws', :'coach'), 'ok', 'the old proxy''s function still counts');
reset role;
select is(pg_temp.spent(), 20000::bigint, 'at the full per-call price');
delete from public.assistant_usage;
delete from public.assistant_spend;

-- Never below zero, never another coach's count, never an old call.
set local role service_role;
select public.assistant_start_call(:'ws', :'coach', 15000) ->> 'call_id' as low \gset
select public.assistant_start_call(:'ws_b', :'other', 15000) as o \gset
reset role;
update public.assistant_usage set calls = 0 where subject in (:'coach', :'ws');
set local role service_role;
select lives_ok(format('select public.assistant_refund_call(%L)', :'low'), 'a refund at zero does not fail');
select public.assistant_start_call(:'ws', :'coach', 15000) ->> 'call_id' as old \gset
reset role;
select is(array[pg_temp.used('coach_day', :'coach'), pg_temp.used('coach_day', :'other')], array[1, 1], 'and the count does not go below zero, nor touch another coach');
update public.assistant_calls set started_at = now() - interval '2 hours' where id = :'old';
set local role service_role;
select is(public.assistant_refund_call(:'old'), false, 'a call from hours ago is not given back');

-- Which limit. A refused call is not counted and has nothing to give back.
reset role;
update public.assistant_usage set calls = 120 where scope = 'coach_day' and subject = :'coach';
set local role service_role;
select is(public.assistant_start_call(:'ws', :'coach', 15000) - 'quota', '{"result": "coach_daily_limit", "call_id": null}'::jsonb, 'the coach''s own limit, by name');
select is(public.assistant_quota(:'ws', :'coach') - 'resets_at', '{"limit": 120, "left": 0, "reached": "coach_day"}'::jsonb, 'none left');
reset role;
select is(pg_temp.used('coach_day', :'coach'), 120, 'a refused call is not counted');
update public.assistant_usage set calls = 3 where scope = 'coach_day' and subject = :'coach';
insert into public.assistant_usage (scope, subject, bucket, calls)
  values ('workspace_day', :'ws', date_trunc('day', now() at time zone 'UTC') at time zone 'UTC', 200)
  on conflict (scope, subject, bucket) do update set calls = 200;
set local role service_role;
select is(public.assistant_start_call(:'ws', :'coach', 15000) #>> '{quota,reached}', 'workspace_day', 'the team limit, by name');
select is(public.assistant_quota(:'ws_b', :'other') ->> 'reached', null, 'which is only that workspace''s');
reset role;
update public.assistant_usage set calls = 1 where scope = 'workspace_day';
update public.assistant_usage set calls = 250 where scope = 'global_day';
set local role service_role;
select is(public.assistant_start_call(:'ws', :'coach', 15000) #>> '{quota,reached}', 'global_day', 'the everyone limit, by name');
-- No access: nothing said about the counts.
select is(public.assistant_start_call(:'ws', :'staff', 15000), '{"result": "no_access", "call_id": null, "quota": null}'::jsonb, 'a coach without Sova gets no count');
select throws_ok(format('select public.assistant_start_call(%L, %L, 15000)', :'ws_b', :'coach'), '42501', null, 'not for another workspace');
reset role;

select * from finish();
rollback;
