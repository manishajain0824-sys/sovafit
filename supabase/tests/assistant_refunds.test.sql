-- Coach assistant (Sova) questions left: assistant_start_call() counts a call and says how many are left and which
-- limit was hit; assistant_refund_call() gives a failed call back, once. 20261231260000_assistant_refunds.sql
begin;
select plan(40);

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

create function pg_temp.used(p_scope text, p_subject uuid) returns integer language sql as
  $$ select coalesce(sum(calls), 0)::int from public.assistant_usage where scope = p_scope and subject = p_subject $$;

-- Nobody but the service role.
select ok((select relrowsecurity from pg_class where oid = 'public.assistant_calls'::regclass), 'assistant_calls has RLS on');
select is((select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'assistant_calls'), 0, 'and no policies');
select ok(not has_table_privilege(r, 'public.assistant_calls', p), format('%s has no %s on assistant_calls', r, p))
  from unnest(array['anon', 'authenticated']) r, unnest(array['select', 'insert', 'delete']) p;
select ok(not has_function_privilege(r, f, 'execute'), format('%s cannot run %s', r, f))
  from unnest(array['anon', 'authenticated']) r,
    unnest(array['public.assistant_start_call(uuid, uuid)', 'public.assistant_refund_call(uuid, boolean)', 'public.assistant_quota(uuid, uuid)']) f;
select tests.act_as(:'coach');
select throws_ok(format('select public.assistant_refund_call(%L, false)', gen_random_uuid()), '42501', null, 'a coach cannot refund');
select throws_ok(format('select public.assistant_quota(%L, %L)', :'ws_b', :'other'), '42501', null, 'a coach cannot read another workspace''s count');
select tests.act_as(:'cl');
select throws_ok(format('select public.assistant_refund_call(%L, false)', gen_random_uuid()), '42501', null, 'a client cannot refund');
reset role;

-- Count, then what is left.
set local role service_role;
select is(public.assistant_quota(:'ws', :'coach') - 'resets_at', '{"limit": 120, "left": 120, "reached": null}'::jsonb, 'nothing used yet');
select is((public.assistant_quota(:'ws', :'coach') ->> 'resets_at')::timestamptz,
  (date_trunc('day', now() at time zone 'UTC') + interval '1 day') at time zone 'UTC', 'resets at the next 00:00 UTC');
select public.assistant_start_call(:'ws', :'coach') as s \gset
select is(:'s'::jsonb ->> 'result', 'ok', 'a call is counted');
select is((:'s'::jsonb -> 'quota' ->> 'left')::int, 119, 'and the answer says how many are left after it');
reset role;
select is(pg_temp.used('coach_day', :'coach'), 1, 'one counted for the coach');

-- A provider failure: given back once, the minute counter stays (it protects against hammering a provider that is down).
select (:'s'::jsonb ->> 'call_id') as call_id \gset
set local role service_role;
select is(public.assistant_refund_call(:'call_id', false), true, 'the call is given back');
select is(public.assistant_refund_call(:'call_id', false), false, 'never twice');
select is(public.assistant_refund_call(gen_random_uuid(), false), false, 'an unknown call gives nothing back');
select is(public.assistant_refund_call(null, false), false, 'nor does no call');
reset role;
select is(array[pg_temp.used('coach_day', :'coach'), pg_temp.used('workspace_day', :'ws'), pg_temp.used('global_day', :'everyone'), pg_temp.used('coach_minute', :'coach')],
  array[0, 0, 0, 1], 'the three day counters go back, the minute counter does not');

-- The provider may have charged (a timeout, an unusable answer): the coach gets it back, the spend ceiling keeps it.
set local role service_role;
select public.assistant_start_call(:'ws', :'coach') ->> 'call_id' as charged \gset
select is(public.assistant_refund_call(:'charged', true), true, 'a charged call is given back to the coach');
reset role;
select is(array[pg_temp.used('coach_day', :'coach'), pg_temp.used('workspace_day', :'ws'), pg_temp.used('global_day', :'everyone')],
  array[0, 0, 1], 'but still counts towards the everyone ceiling');

-- Never below zero, never another coach's count, never an old call.
set local role service_role;
select public.assistant_start_call(:'ws', :'coach') ->> 'call_id' as low \gset
select public.assistant_start_call(:'ws_b', :'other') as o \gset
reset role;
update public.assistant_usage set calls = 0 where subject in (:'coach', :'ws');
set local role service_role;
select lives_ok(format('select public.assistant_refund_call(%L, false)', :'low'), 'a refund at zero does not fail');
select public.assistant_start_call(:'ws', :'coach') ->> 'call_id' as old \gset
reset role;
select is(array[pg_temp.used('coach_day', :'coach'), pg_temp.used('coach_day', :'other')], array[1, 1], 'and the count does not go below zero, nor touch another coach');
update public.assistant_calls set started_at = now() - interval '2 hours' where id = :'old';
set local role service_role;
select is(public.assistant_refund_call(:'old', false), false, 'a call from hours ago is not given back');

-- Which limit. A refused call is not counted and has nothing to give back.
reset role;
update public.assistant_usage set calls = 120 where scope = 'coach_day' and subject = :'coach';
set local role service_role;
select is(public.assistant_start_call(:'ws', :'coach') - 'quota', '{"result": "coach_daily_limit", "call_id": null}'::jsonb, 'the coach''s own limit, by name');
select is(public.assistant_quota(:'ws', :'coach') - 'resets_at', '{"limit": 120, "left": 0, "reached": "coach_day"}'::jsonb, 'none left');
reset role;
select is(pg_temp.used('coach_day', :'coach'), 120, 'a refused call is not counted');
update public.assistant_usage set calls = 3 where scope = 'coach_day' and subject = :'coach';
insert into public.assistant_usage (scope, subject, bucket, calls)
  values ('workspace_day', :'ws', date_trunc('day', now() at time zone 'UTC') at time zone 'UTC', 200)
  on conflict (scope, subject, bucket) do update set calls = 200;
set local role service_role;
select is(public.assistant_start_call(:'ws', :'coach') #>> '{quota,reached}', 'workspace_day', 'the team limit, by name');
select is(public.assistant_quota(:'ws_b', :'other') ->> 'reached', null, 'which is only that workspace''s');
reset role;
update public.assistant_usage set calls = 1 where scope = 'workspace_day';
update public.assistant_usage set calls = 250 where scope = 'global_day';
set local role service_role;
select is(public.assistant_start_call(:'ws', :'coach') #>> '{quota,reached}', 'global_day', 'the everyone limit, by name');
-- No access: nothing said about the counts.
select is(public.assistant_start_call(:'ws', :'staff'), '{"result": "no_access", "call_id": null, "quota": null}'::jsonb, 'a coach without Sova gets no count');
select throws_ok(format('select public.assistant_start_call(%L, %L)', :'ws_b', :'coach'), '42501', null, 'not for another workspace');
reset role;

select * from finish();
rollback;
