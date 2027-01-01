-- Sova use per coach for the admin's Sova use page: assistant_coach_day (uses and cost per coach per UTC day, filled
-- when a call is counted and settled, taken back on a refund, 35 days, gone with the coach), assistant_spend.stopped_at
-- and the admin-only read admin_assistant_usage(). 20261231320000_assistant_coach_day.sql
begin;
select plan(54);

update public.app_config set coach_db_two_step = true;

select tests.create_user('cd-coach@t.local', 'Maya Ortiz') as coach \gset
select tests.create_user('cd-other@t.local', 'Sam Reyes') as other \gset
select tests.create_user('cd-client@t.local', 'Client A') as cl \gset
select tests.create_user('cd-gone@t.local', 'Gone Coach') as gone \gset
select tests.create_user('cd-admin@t.local', 'Ada Admin') as adm \gset
select tests.create_workspace('CD Ortiz Strength', :'coach') as ws \gset
select tests.create_workspace('CD Reyes Performance', :'other') as ws_b \gset
select tests.add_client(:'ws', :'cl');
-- The pilot allows Sova in two workspaces: the coach who will be deleted is staff in Maya's.
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws', :'gone', 'staff');
insert into public.assistant_access (workspace_id, coach_id) values (:'ws', :'coach'), (:'ws_b', :'other'), (:'ws', :'gone');
insert into public.admin_users (user_id, role) values (:'adm', 'readonly');
-- A shared local database may already hold counters.
delete from public.assistant_usage;
delete from public.assistant_spend;
delete from public.assistant_coach_day;

create function pg_temp.day_row(p_coach uuid) returns int[] language sql as
  $$ select array[coalesce(sum(calls), 0)::int, coalesce(sum(micro_usd), 0)::int] from public.assistant_coach_day where coach_id = p_coach $$;

-- Nobody reads or writes the table directly, not even the proxy.
select ok((select relrowsecurity from pg_class where oid = 'public.assistant_coach_day'::regclass), 'assistant_coach_day has RLS on');
select is((select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'assistant_coach_day'), 0, 'and no policies');
select ok(not has_table_privilege(r, 'public.assistant_coach_day', 'select, insert, update, delete'), r || ' has nothing on it')
  from unnest(array['anon', 'authenticated', 'service_role']) r;
select ok(not has_function_privilege(r, 'public.admin_assistant_usage()', 'execute'), r || ' cannot run the admin read')
  from unnest(array['anon', 'service_role']) r;
select is((select array_agg(a.attname::text order by a.attnum) from pg_attribute a
  where a.attrelid = 'public.assistant_coach_day'::regclass and a.attnum > 0 and not a.attisdropped),
  array['coach_id', 'day', 'calls', 'micro_usd'], 'numbers only: no question, answer, client or workspace');

-- Counting fills it; the real cost replaces the worst case; a refund takes both back.
set local role service_role;
select public.assistant_start_call(:'ws', :'coach', 15000) ->> 'call_id' as c1 \gset
reset role;
select is(pg_temp.day_row(:'coach'), array[1, 15000], 'a counted call adds one use and its worst case');
select is((select day from public.assistant_coach_day where coach_id = :'coach'), (now() at time zone 'UTC')::date, 'on the UTC day');
set local role service_role;
select is(public.assistant_settle_call(:'c1', 240), true, 'settled');
reset role;
select is(pg_temp.day_row(:'coach'), array[1, 240], 'the real cost replaces the worst case');
set local role service_role;
select public.assistant_start_call(:'ws', :'coach', 15000) ->> 'call_id' as c2 \gset
select is(public.assistant_refund_call(:'c2'), true, 'refunded');
reset role;
select is(pg_temp.day_row(:'coach'), array[1, 240], 'a refund takes the use and its cost back');
set local role service_role;
select public.assistant_start_call(:'ws_b', :'other', 15000) ->> 'call_id' as o1 \gset
select public.assistant_settle_call(:'o1', 700);
select public.assistant_start_call(:'ws_b', :'other', 15000) ->> 'call_id' as o2 \gset
select public.assistant_settle_call(:'o2', 300);
select public.assistant_start_call(:'ws', :'gone', 15000) ->> 'call_id' as g1 \gset
select public.assistant_settle_call(:'g1', 60);
reset role;
select is(pg_temp.day_row(:'other'), array[2, 1000], 'each coach has their own count');
select is(pg_temp.day_row(:'coach'), array[1, 240], 'and another coach''s calls do not touch it');
select is((select sum(micro_usd)::int from public.assistant_spend), 1300, 'the month total is the sum of the coaches');

-- 35 days (today and the 34 before it), then deleted on the next counted call (and by the daily job below).
insert into public.assistant_coach_day (coach_id, day, calls, micro_usd) values
  (:'coach', (now() at time zone 'UTC')::date - 35, 5, 50), (:'coach', (now() at time zone 'UTC')::date - 34, 7, 70);
set local role service_role;
select public.assistant_start_call(:'ws_b', :'other', 15000) ->> 'call_id' as o3 \gset
select public.assistant_refund_call(:'o3');
reset role;
select is((select array_agg(calls order by day) from public.assistant_coach_day where coach_id = :'coach'), array[7, 1],
  'the 36th day is deleted, the 35th is kept');
-- A daily job deletes old days too, also when nobody uses Sova: exactly 35 days, like the call.
select is((select count(*)::int from cron.job where jobname = 'assistant-coach-day-cleanup'), 1, 'one daily clean-up job');
select results_eq($$select schedule, command from cron.job where jobname = 'assistant-coach-day-cleanup'$$,
  $$values ('41 3 * * *', 'select private.assistant_coach_day_delete_old()')$$, 'it runs the clean-up every day');
select ok(not has_function_privilege(r, 'private.assistant_coach_day_delete_old()', 'execute'), r || ' cannot run the clean-up')
  from unnest(array['anon', 'authenticated', 'service_role']) r;
insert into public.assistant_coach_day (coach_id, day, calls, micro_usd) values
  (:'other', (now() at time zone 'UTC')::date - 35, 5, 50), (:'other', (now() at time zone 'UTC')::date - 34, 9, 90);
select is(private.assistant_coach_day_delete_old(), 1, 'the job deletes the 36th day');
select is((select array_agg(calls order by day) from public.assistant_coach_day where coach_id = :'other' and day < (now() at time zone 'UTC')::date),
  array[9], 'and keeps the 35th');
delete from public.assistant_coach_day where day < (now() at time zone 'UTC')::date;

-- Coaches, clients, anon and admins without a checked two-step session get nothing.
select tests.act_as(:'coach');
select throws_ok('select public.admin_assistant_usage()', '42501', null, 'a coach cannot read it');
select throws_ok('select * from public.assistant_coach_day', '42501', null, 'nor the table');
select tests.act_as(:'other');
select throws_ok('select public.admin_assistant_usage()', '42501', null, 'a coach in another workspace cannot read it');
select tests.act_as(:'cl');
select throws_ok('select public.admin_assistant_usage()', '42501', null, 'a client cannot read it');
select throws_ok('select * from public.assistant_coach_day', '42501', null, 'nor the table');
reset role;
select tests.act_as_anon();
select throws_ok('select public.admin_assistant_usage()', '42501', null, 'anon cannot read it');
reset role;
select tests.act_as_aal(:'adm', 'aal1');
select throws_ok('select public.admin_assistant_usage()', '42501', 'admin: not authorised', 'an admin without two-step cannot read it');
reset role;

-- An admin (any role, as the Coaches page) sees counts and cost per coach, never a question.
select tests.act_as_aal(:'adm', 'aal2');
select public.admin_assistant_usage() as u \gset
reset role;
create temp table coach_rows as select * from jsonb_to_recordset(:'u'::jsonb -> 'coaches') as r(coach_id uuid, name text,
  workspace_name text, is_test boolean, sova_on boolean, off_since timestamptz, today int, month_uses int, month_micro_usd bigint);
select is((select array[today, month_uses, month_micro_usd::int] from coach_rows where coach_id = :'coach'), array[1, 1, 240], 'Maya: today, month, cost');
select is((select array[today, month_uses, month_micro_usd::int] from coach_rows where coach_id = :'other'), array[2, 2, 1000], 'Sam: today, month, cost');
select is((select name || ' · ' || workspace_name from coach_rows where coach_id = :'coach'), 'Maya Ortiz · CD Ortiz Strength', 'with name and workspace');
select is((select sova_on from coach_rows where coach_id = :'coach'), true, 'and whether Sova is on');
select is((:'u'::jsonb ->> 'spent_micro_usd')::int, 1300, 'the month total');
select is((:'u'::jsonb ->> 'today_uses')::int, 4, 'uses today for everyone');
select is(:'u'::jsonb -> 'limits', '{"coach_day": 120, "global_day": 250, "budget_micro_usd": 100000000, "call_micro_usd": 20000}'::jsonb, 'the limits');
select is(:'u'::jsonb ->> 'stopped', 'false', 'not stopped');
select is((:'u'::jsonb ->> 'resets_at')::timestamptz, (date_trunc('month', now() at time zone 'UTC') + interval '1 month') at time zone 'UTC', 'resets at the next month, 00:00 UTC');
select ok(not (:'u'::jsonb::text ~* 'cd-coach@|question|answer'), 'no email, question or answer');

-- A coach who used Sova this month and has since left every workspace: listed, Sova off (never null).
select tests.create_user('cd-left@t.local', 'Lee Left') as left_coach \gset
insert into public.assistant_coach_day (coach_id, day, calls, micro_usd) values (:'left_coach', (now() at time zone 'UTC')::date, 1, 10);
select tests.act_as_aal(:'adm', 'aal2');
select is((select r -> 'sova_on' from jsonb_array_elements(public.admin_assistant_usage() -> 'coaches') r where r ->> 'coach_id' = :'left_coach'),
  'false'::jsonb, 'a coach with no workspace has Sova off, not null');
reset role;
delete from public.assistant_coach_day where coach_id = :'left_coach';

-- Turned off: still listed this month, with when.
delete from public.assistant_access where coach_id = :'other';
insert into public.admin_audit_log (admin_id, action, target_user_id, details)
  values (:'adm', 'assistant_access_remove', :'other', jsonb_build_object('workspace_id', :'ws_b'));
select tests.act_as_aal(:'adm', 'aal2');
select public.admin_assistant_usage() as u2 \gset
reset role;
select is((select (r ->> 'sova_on')::boolean from jsonb_array_elements(:'u2'::jsonb -> 'coaches') r where r ->> 'coach_id' = :'other'), false, 'Sova off');
select ok((select (r ->> 'off_since') is not null from jsonb_array_elements(:'u2'::jsonb -> 'coaches') r where r ->> 'coach_id' = :'other'), 'since when');

-- Deleting the coach's account deletes their rows; the month total keeps their money.
delete from auth.users where id = :'gone';
select is(pg_temp.day_row(:'gone'), array[0, 0], 'gone with the coach account');
select is((select sum(micro_usd)::int from public.assistant_spend), 1300, 'the month total keeps their cost');

-- The money stop: stopped_at is set when no full call fits, and cleared when settling makes room again.
update public.assistant_spend set micro_usd = 100000000 - 25000;
set local role service_role;
select public.assistant_start_call(:'ws', :'coach', 20000) ->> 'call_id' as big \gset
reset role;
select ok((select stopped_at is not null from public.assistant_spend), 'stopped_at is set once a full call no longer fits');
select tests.act_as_aal(:'adm', 'aal2');
select ok((public.admin_assistant_usage() ->> 'stopped')::boolean, 'the admin read says stopped');
select ok((public.admin_assistant_usage() ->> 'stopped_at') is not null, 'and when');
reset role;
set local role service_role;
select public.assistant_settle_call(:'big', 100);
reset role;
select ok((select stopped_at is null from public.assistant_spend), 'cleared when the real cost makes room again');
set local role service_role;
select is(public.assistant_start_call(:'ws', :'coach', 20000) ->> 'result', 'ok', 'a call fits');
select is(public.assistant_start_call(:'ws', :'coach', 20000) ->> 'result', 'monthly_limit', 'the next is refused');
reset role;
select ok((select stopped_at is not null from public.assistant_spend), 'stopped_at stays set after a refusal');

select * from finish();
rollback;
