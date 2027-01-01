begin;
select plan(95);

-- 20270101030000_assistant_chats.sql: a coach's saved Sova chats. Only the coach who had the chat can read or delete it,
-- from a secure session; written only through assistant_save_chat; gone after 90 days, with the client, with the
-- coach's membership and with the account.

-- ---------- Shape ----------
select is((select count(*)::int from pg_class where relnamespace = 'public'::regnamespace and relrowsecurity
  and relname in ('assistant_threads', 'assistant_messages', 'assistant_thread_clients', 'assistant_chat_notices')), 4,
  'row-level security is on for all four tables');
select table_privs_are('public', 'assistant_threads', 'authenticated', array['SELECT', 'DELETE'], 'threads: read and delete only');
select table_privs_are('public', 'assistant_messages', 'authenticated', array['SELECT'], 'messages: read only');
select table_privs_are('public', 'assistant_thread_clients', 'authenticated', array['SELECT'], 'client links: read only');
select table_privs_are('public', 'assistant_chat_notices', 'authenticated', array[]::text[], 'notices: no direct access');
select table_privs_are('public', 'assistant_threads', 'anon', array[]::text[], 'anon: no access to threads');
select table_privs_are('public', 'assistant_messages', 'anon', array[]::text[], 'anon: no access to messages');
select table_privs_are('public', 'assistant_thread_clients', 'anon', array[]::text[], 'anon: no access to links');
select table_privs_are('public', t, 'service_role', array[]::text[], 'service_role: no access to ' || t)
from unnest(array['assistant_threads', 'assistant_messages', 'assistant_thread_clients', 'assistant_chat_notices']) t;
select is((select count(*)::int from pg_proc p where p.proname in ('assistant_save_chat', 'assistant_take_chat_notices')
  and p.prosecdef and p.proconfig = array['search_path=""'] and not has_function_privilege('anon', p.oid, 'execute')
  and has_function_privilege('authenticated', p.oid, 'execute')), 2, 'both functions: definer, fixed search path, not for anon');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname like 'assistant_chat%'
  and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))), 0,
  'the helpers are not callable');
select is((select schedule from cron.job where jobname = 'assistant-chats-cleanup'), '47 3 * * *', 'one nightly clean-up job');
select is((select assistant_chat_days from public.app_config), 90, 'chats are kept 90 days');
select throws_ok('update public.app_config set assistant_chat_days = 91', '23514', null, 'never longer than 90 days');

-- ---------- People ----------
select tests.create_user('ch-coach@t.local', 'Ann Coach') as coach \gset
select tests.create_user('ch-staff@t.local', 'Sid Staff') as staff \gset
select tests.create_user('ch-coach-b@t.local', 'Bob Coach') as coach_b \gset
select tests.create_user('ch-sam@t.local', 'Zoé Quill') as sam \gset
select tests.create_user('ch-kay@t.local', 'Kay Reed') as kay \gset
select tests.create_user('ch-lou@t.local', 'Lou Finch') as lou \gset
select tests.create_user('ch-bea@t.local', 'Bea Other') as bea \gset
select tests.create_workspace('CH A', :'coach') as ws \gset
select tests.create_workspace('CH B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws', :'sam');
select tests.add_client(:'ws', :'kay');
select tests.add_client(:'ws', :'lou');
select tests.add_client(:'ws_b', :'bea');
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws', :'staff', 'staff');
insert into public.assistant_access (workspace_id, coach_id) values (:'ws', :'coach'), (:'ws', :'staff'), (:'ws_b', :'coach_b');

-- One message as the website sends it, and a save with the usual values.
create function pg_temp.msg(p_role text, p_text text, p_card jsonb default null) returns jsonb language sql volatile as $$
  select jsonb_build_object('id', gen_random_uuid(), 'role', p_role, 'text', p_text, 'card', p_card);
$$;
create function pg_temp.card(p_outcome text, p_title text default 'To Zoé Quill') returns jsonb language sql immutable as $$
  select jsonb_build_object('kind', 'message', 'title', p_title, 'body', 'Nice work.', 'outcome', p_outcome, 'at', '2027-01-01T10:42:00Z');
$$;
create function pg_temp.save(p_ws uuid, p_thread uuid, p_new boolean, p_clients uuid[], p_messages jsonb, p_title text default 'Who needs me today?',
  p_tainted boolean default false) returns jsonb language sql volatile as $$
  select public.assistant_save_chat(p_ws, p_thread, p_new, p_title, 'Message to Zoé confirmed', p_tainted, p_clients, p_messages);
$$;
select gen_random_uuid() as t1, gen_random_uuid() as t2, gen_random_uuid() as t3, gen_random_uuid() as t4, gen_random_uuid() as t5,
  gen_random_uuid() as ts, gen_random_uuid() as tb, gen_random_uuid() as card1 \gset

-- ---------- Saving ----------
select tests.act_as(:'coach');
select is(pg_temp.save(:'ws', :'t1', true, array[:'sam', :'sam']::uuid[], jsonb_build_array(pg_temp.msg('coach', 'Who needs me today?'),
  pg_temp.msg('sova', 'Zoé has not trained for 5 days.'),
  jsonb_build_object('id', :'card1', 'role', 'card', 'text', '', 'card', pg_temp.card('open'))), p_tainted => true),
  '{"dropped": 0}'::jsonb, 'a coach saves a chat');
select results_eq(format('select role, text from public.assistant_messages where thread_id = %L order by seq', :'t1'),
  $$values ('coach', 'Who needs me today?'), ('sova', 'Zoé has not trained for 5 days.'), ('card', '')$$, 'messages read back in order');
select is((select count(*)::int from public.assistant_thread_clients where thread_id = :'t1'), 1, 'the client is linked once');
select ok((select tainted from public.assistant_threads where id = :'t1'), 'the chat remembers that it read client messages');
select lives_ok(format('select pg_temp.save(%L, %L, false, %L, %L)', :'ws', :'t1', array[:'kay']::uuid[],
  jsonb_build_array(jsonb_build_object('id', :'card1', 'role', 'card', 'text', '', 'card', pg_temp.card('confirmed')))), 'a card''s outcome is saved later');
select is((select card ->> 'outcome' from public.assistant_messages where id = :'card1'), 'confirmed', 'the outcome changed');
select is((select count(*)::int from public.assistant_messages where thread_id = :'t1'), 3, 'no second copy of the card');
select ok((select tainted from public.assistant_threads where id = :'t1'), 'the warning stays once set');
select is((select count(*)::int from public.assistant_thread_clients where thread_id = :'t1'), 2, 'a client met later is linked too');

select throws_ok(format('select pg_temp.save(%L, %L, false, null, %L)', :'ws', gen_random_uuid(), jsonb_build_array(pg_temp.msg('coach', 'Hi'))),
  'P0002', 'chat_gone', 'a deleted chat is not brought back');
select throws_ok(format('select pg_temp.save(%L, %L, true, %L, %L)', :'ws', gen_random_uuid(), array[:'bea']::uuid[], jsonb_build_array(pg_temp.msg('coach', 'Hi'))),
  '22023', 'client_gone', 'a person who is not a client of this workspace is refused');
select throws_ok(format('select pg_temp.save(%L, %L, true, null, %L)', :'ws', gen_random_uuid(), jsonb_build_array(pg_temp.msg('coach', repeat('é', 2049)))),
  '23514', null, 'over 4 KB of text is refused');
select throws_ok(format('select pg_temp.save(%L, %L, true, null, %L)', :'ws', gen_random_uuid(),
  jsonb_build_array(pg_temp.msg('card', '', pg_temp.card('open') || '{"tool_result": "x"}'))), '23514', null, 'a card with anything else in it is refused');
select throws_ok(format('select pg_temp.save(%L, %L, true, null, %L)', :'ws', gen_random_uuid(), jsonb_build_array(pg_temp.msg('tool', 'raw'))),
  '23514', null, 'an unknown role (a tool result) is refused');
select lives_ok(format('select pg_temp.save(%L, %L, false, null, %L)', :'ws', :'t1',
  jsonb_build_array(pg_temp.msg('tap', 'Thursday'), pg_temp.msg('card', '', pg_temp.card('unknown')))), 'a tap, and a card that got no answer, are kept');
select lives_ok(format('select pg_temp.save(%L, %L, true, null, %L)', :'ws', :'t2',
  (select jsonb_agg(pg_temp.msg('coach', 'm' || n)) from generate_series(1, 200) n)), '200 messages fit');
select throws_ok(format('select pg_temp.save(%L, %L, false, null, %L)', :'ws', :'t2', jsonb_build_array(pg_temp.msg('coach', 'one more'))),
  '54000', 'chat_full', 'message 201 is refused');
select is((select count(*)::int from public.assistant_messages where thread_id = :'t2'), 200, 'the full chat is unchanged');
select throws_ok(format('insert into public.assistant_threads (id, workspace_id, user_id, title) values (gen_random_uuid(), %L, %L, %L)', :'ws', :'coach', 'x'),
  '42501', null, 'no writing around the function: threads');
select throws_ok(format('insert into public.assistant_messages (thread_id, id, role, text) values (%L, gen_random_uuid(), %L, %L)', :'t1', 'coach', 'x'),
  '42501', null, 'no writing around the function: messages');
select throws_ok(format('update public.assistant_threads set title = %L where id = %L', 'x', :'t1'), '42501', null, 'no editing a thread');

-- ---------- Nobody else ----------
select tests.act_as(:'staff');
select is((select count(*)::int from public.assistant_threads), 0, 'a staff coach of the same workspace sees none of the owner''s chats');
select is((select count(*)::int from public.assistant_messages), 0, 'nor the messages');
select is((select count(*)::int from public.assistant_thread_clients), 0, 'nor the client links');
delete from public.assistant_threads where id = :'t1';
select throws_ok(format('select pg_temp.save(%L, %L, false, null, %L)', :'ws', :'t1', jsonb_build_array(pg_temp.msg('coach', 'Hi'))),
  'P0002', 'chat_gone', 'a staff coach cannot write into the owner''s chat');
select throws_ok(format('select pg_temp.save(%L, %L, true, null, %L)', :'ws', :'t1', jsonb_build_array(pg_temp.msg('coach', 'Hi'))),
  'P0002', 'chat_gone', 'nor take its id for a new one');
select lives_ok(format('select pg_temp.save(%L, %L, true, %L, %L)', :'ws', :'ts', array[:'lou']::uuid[], jsonb_build_array(pg_temp.msg('coach', 'Staff question'))),
  'the staff coach has their own chat');
select tests.act_as(:'coach');
select is((select count(*)::int from public.assistant_threads), 2, 'the owner sees their own two chats, not the staff coach''s (and nothing was deleted)');
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.assistant_threads), 0, 'a coach of another workspace sees none');
select is((select count(*)::int from public.assistant_messages), 0, 'nor any message');
select throws_ok(format('select pg_temp.save(%L, %L, true, null, %L)', :'ws', gen_random_uuid(), jsonb_build_array(pg_temp.msg('coach', 'Hi'))),
  '42501', 'no_access', 'and cannot save into this workspace');
select throws_ok(format('select public.assistant_take_chat_notices(%L)', :'ws'), '42501', 'no_access', 'nor read its notices');
select lives_ok(format('select pg_temp.save(%L, %L, true, %L, %L)', :'ws_b', :'tb', array[:'bea']::uuid[], jsonb_build_array(pg_temp.msg('coach', 'How is Zoé Quill?'))),
  'their own workspace works');
select tests.act_as(:'sam');
select is((select count(*)::int from public.assistant_threads) + (select count(*)::int from public.assistant_messages)
  + (select count(*)::int from public.assistant_thread_clients), 0, 'the client the chat is about sees nothing');
select throws_ok(format('select pg_temp.save(%L, %L, true, null, %L)', :'ws', gen_random_uuid(), jsonb_build_array(pg_temp.msg('coach', 'Hi'))),
  '42501', 'no_access', 'a client cannot save');
select tests.act_as_session(:'coach', gen_random_uuid(), 'aal1');
select is((select count(*)::int from public.assistant_threads) + (select count(*)::int from public.assistant_messages), 0,
  'the same coach with a password only (two-step not done) sees nothing');
select throws_ok(format('select pg_temp.save(%L, %L, true, null, %L)', :'ws', gen_random_uuid(), jsonb_build_array(pg_temp.msg('coach', 'Hi'))),
  '42501', 'no_access', 'nor saves');
select tests.act_as_anon();
select throws_ok('select * from public.assistant_threads', '42501', null, 'anon is refused');
reset role;

-- ---------- At most 30 chats ----------
select tests.act_as(:'coach');
select is((select sum((pg_temp.save(:'ws', gen_random_uuid(), true, null, jsonb_build_array(pg_temp.msg('coach', 'q' || n))) ->> 'dropped')::int)::int
  from generate_series(1, 28) n), 0, '30 chats fit');
reset role;
update public.assistant_threads set last_at = now() - interval '2 days' where id = :'t2';
select tests.act_as(:'coach');
select is(pg_temp.save(:'ws', :'t3', true, null, jsonb_build_array(pg_temp.msg('coach', 'ZOE   quill’s plan?'))), '{"dropped": 1}'::jsonb,
  'the 31st drops one and says so');
select ok(not exists (select 1 from public.assistant_threads where id = :'t2') and (select count(*) from public.assistant_threads) = 30, 'the oldest one went');
select is(public.assistant_take_chat_notices(:'ws'), '{"dropped": 1, "client_removed": 0}'::jsonb, 'the list tells the coach');
select is(public.assistant_take_chat_notices(:'ws'), '{"dropped": 0, "client_removed": 0}'::jsonb, 'once');

-- ---------- A client leaves ----------
delete from public.assistant_threads where id = (select id from public.assistant_threads where id not in (:'t1', :'t3') limit 1);
select lives_ok(format('select pg_temp.save(%L, %L, true, %L, %L, %L)', :'ws', :'t4', array[:'kay']::uuid[],
  jsonb_build_array(pg_temp.msg('coach', 'Zoe and Quillon')), 'About Kay'), 'a chat that is not about Zoé Quill');
select lives_ok(format('select public.remove_client(%L, %L)', :'ws', :'sam'), 'the coach removes Zoé Quill');
select ok(not exists (select 1 from public.assistant_threads where id = :'t1'), 'the chat linked to them is gone');
select ok(not exists (select 1 from public.assistant_threads where id = :'t3'), 'so is the one that only has their full name in it');
select ok(exists (select 1 from public.assistant_threads where id = :'t4'), 'a chat about someone else stays');
select is((public.assistant_take_chat_notices(:'ws') ->> 'client_removed')::int, 2, 'the coach is told how many');
reset role;
select ok(exists (select 1 from public.assistant_threads where id = :'tb'), 'another workspace''s chat with the same words stays');
select is((select count(*)::int from public.assistant_messages m where not exists (select 1 from public.assistant_threads t where t.id = m.thread_id)), 0,
  'no message is left behind');

-- ---------- A client deletes their account ----------
insert into public.assistant_threads (id, workspace_id, user_id, title, note) values (:'t5', :'ws', :'coach', 'x', 'Message to Kay Reed confirmed');
select lives_ok(format('delete from auth.users where id = %L', :'kay'), 'a client deletes their account');
select is((select count(*)::int from public.assistant_threads where id in (:'t4', :'t5')), 0, 'the linked chat and the one with their full name are gone');

-- ---------- Staff leaves; coach deletes; retention ----------
select lives_ok(format('delete from public.workspace_members where workspace_id = %L and user_id = %L', :'ws', :'staff'), 'a staff coach leaves');
select is((select count(*)::int from public.assistant_threads where user_id = :'staff'), 0, 'their chats of that workspace go');

update public.assistant_threads set last_at = now() - interval '91 days' where id = (select id from public.assistant_threads where user_id = :'coach' limit 1);
select tests.act_as(:'coach');
select is((select count(*)::int from public.assistant_threads), 26, 'a chat past 90 days is hidden before the nightly run');
reset role;
select private.assistant_chats_delete_old();
select is((select count(*)::int from public.assistant_threads where user_id = :'coach'), 26, 'and deleted by it');
update public.app_config set assistant_chat_days = 30;
update public.assistant_threads set last_at = now() - interval '31 days' where id = (select id from public.assistant_threads where user_id = :'coach' limit 1);
select private.assistant_chats_delete_old();
select is((select count(*)::int from public.assistant_threads where user_id = :'coach'), 25, 'retention is a setting, no migration needed');
select tests.act_as(:'coach');
delete from public.assistant_threads where id = (select id from public.assistant_threads limit 1);
select is((select count(*)::int from public.assistant_threads), 24, 'a coach deletes one chat');
delete from public.assistant_threads where workspace_id = :'ws';
reset role;
select is((select count(*)::int from public.assistant_threads where user_id = :'coach'), 0, 'and all of them');
select lives_ok(format('delete from auth.users where id = %L', :'coach_b'), 'a coach''s account is deleted');
select is((select count(*)::int from public.assistant_threads) + (select count(*)::int from public.assistant_messages), 0, 'with every chat');

-- ---------- The clock runs from the last message ----------
update public.app_config set assistant_chat_days = 90;
-- Only two workspaces can have Sova at once.
delete from public.assistant_access;
select tests.create_user('ch-pat@t.local', 'Pat Owner') as pat \gset
select tests.create_user('ch-quin@t.local', 'Quin Owner') as quin \gset
select tests.create_user('ch-uma@t.local', 'Uma Vale') as uma \gset
select tests.create_user('ch-nia@t.local', 'Nia Wood') as nia \gset
select tests.create_user('ch-ola@t.local', 'Ola Park') as ola \gset
select tests.create_user('ch-sol@t.local', 'Sol Staff') as sol \gset
select tests.create_workspace('CH P', :'pat') as wp \gset
select tests.create_workspace('CH Q', :'quin') as wq \gset
select tests.add_client(:'wp', :'uma');
select tests.add_client(:'wp', :'nia');
select tests.add_client(:'wp', :'ola');
insert into public.workspace_members (workspace_id, user_id, role) values (:'wp', :'sol', 'staff'), (:'wq', :'pat', 'staff');
insert into public.assistant_access (workspace_id, coach_id) values (:'wp', :'pat'), (:'wp', :'sol');
-- Things that are not chats: no clean-up may touch them.
insert into public.conversations (workspace_id, client_id) values (:'wp', :'ola') returning id as conv \gset
select tests.act_as(:'ola');
insert into public.messages (conversation_id, body) values (:'conv', 'Hi');
reset role;
create function pg_temp.others() returns text language sql volatile as $$
  select concat_ws('/', (select count(*) from auth.users), (select count(*) from public.profiles), (select count(*) from public.workspaces),
    (select count(*) from public.workspace_members), (select count(*) from public.conversations), (select count(*) from public.messages));
$$;

select gen_random_uuid() as r_kept, gen_random_uuid() as r_due, gen_random_uuid() as r_card, gen_random_uuid() as r_more,
  gen_random_uuid() as card2 \gset
select tests.act_as(:'pat');
select pg_temp.save(:'wp', x.id, true, null, jsonb_build_array(pg_temp.msg('coach', 'q')))
from unnest(array[:'r_kept', :'r_due', :'r_more']::uuid[]) x(id) \g /dev/null
select pg_temp.save(:'wp', :'r_card', true, null,
  jsonb_build_array(jsonb_build_object('id', :'card2', 'role', 'card', 'text', '', 'card', pg_temp.card('open')))) \g /dev/null
reset role;
update public.assistant_threads set created_at = now() - interval '200 days', last_at = now() - interval '89 days 23 hours'
where id in (:'r_kept', :'r_card', :'r_more');
update public.assistant_threads set last_at = now() - interval '90 days' where id = :'r_due';
select tests.act_as(:'pat');
select pg_temp.save(:'wp', :'r_card', false, null,
  jsonb_build_array(jsonb_build_object('id', :'card2', 'role', 'card', 'text', '', 'card', pg_temp.card('confirmed')))) \g /dev/null
select pg_temp.save(:'wp', :'r_more', false, null, jsonb_build_array(pg_temp.msg('coach', 'again'))) \g /dev/null
select ok(not exists (select 1 from public.assistant_threads where id = :'r_due'), '90 days after the last message a chat is hidden');
reset role;
select is((select last_at from public.assistant_threads where id = :'r_card'), now() - interval '89 days 23 hours',
  'a card''s outcome alone does not restart the 90 days');
select is((select last_at from public.assistant_threads where id = :'r_more'), now(), 'a new message does');
select pg_temp.others() as before_purge \gset
select private.assistant_chats_delete_old();
select set_eq(format('select id from public.assistant_threads where user_id = %L', :'pat'),
  format('select unnest(array[%L, %L, %L]::uuid[])', :'r_kept', :'r_card', :'r_more'),
  'the clean-up deletes at 90 days after the last message, however old the chat');
select is(pg_temp.others(), :'before_purge', 'the clean-up touches nothing but chats');

-- ---------- 30 chats a coach, across workspaces ----------
delete from public.assistant_threads where user_id = :'pat';
-- A coach uses Sova in one workspace at a time: 15 chats in one, then 15 after it moved to the other.
select tests.act_as(:'pat');
select pg_temp.save(:'wp', gen_random_uuid(), true, null, jsonb_build_array(pg_temp.msg('coach', 'q' || n)))
from generate_series(1, 15) n \g /dev/null
reset role;
delete from public.assistant_access where workspace_id = :'wp' and coach_id = :'pat';
insert into public.assistant_access (workspace_id, coach_id) values (:'wq', :'pat');
select tests.act_as(:'pat');
select pg_temp.save(:'wq', gen_random_uuid(), true, null, jsonb_build_array(pg_temp.msg('coach', 'q' || n)))
from generate_series(1, 15) n \g /dev/null
reset role;
update public.assistant_threads set last_at = now() - interval '2 days'
where id = (select id from public.assistant_threads where user_id = :'pat' and workspace_id = :'wp' limit 1);
select pg_temp.others() as before_cap \gset
select tests.act_as(:'pat');
select is(pg_temp.save(:'wq', gen_random_uuid(), true, null, jsonb_build_array(pg_temp.msg('coach', 'one more'))), '{"dropped": 1}'::jsonb,
  'the limit is per coach, not per workspace');
reset role;
select results_eq(format('select count(*) filter (where workspace_id = %L)::int, count(*) filter (where workspace_id = %L)::int
  from public.assistant_threads where user_id = %L', :'wp', :'wq', :'pat'), 'values (14, 16)', 'the oldest went, from the other workspace');
select is((select dropped from public.assistant_chat_notices where workspace_id = :'wp' and user_id = :'pat'), 1,
  'and is counted where it was');
select is(pg_temp.others(), :'before_cap', 'the limit touches nothing but chats');

-- ---------- A change of role ----------
delete from public.assistant_threads where user_id = :'pat';
delete from public.assistant_access where workspace_id = :'wq';
insert into public.assistant_access (workspace_id, coach_id) values (:'wp', :'pat');
select gen_random_uuid() as r_uma, gen_random_uuid() as r_nia, gen_random_uuid() as r_sol \gset
select tests.act_as(:'pat');
select pg_temp.save(:'wp', :'r_uma', true, array[:'uma']::uuid[], jsonb_build_array(pg_temp.msg('coach', 'q'))) \g /dev/null
select pg_temp.save(:'wp', :'r_nia', true, array[:'nia']::uuid[], jsonb_build_array(pg_temp.msg('coach', 'q'))) \g /dev/null
select tests.act_as(:'sol');
select pg_temp.save(:'wp', :'r_sol', true, null, jsonb_build_array(pg_temp.msg('coach', 'q'))) \g /dev/null
reset role;
update public.workspace_members set role = 'staff' where workspace_id = :'wp' and user_id = :'uma';
select ok(not exists (select 1 from public.assistant_threads where id = :'r_uma'), 'a client made staff: the chats about them go');
select ok((select count(*) from public.assistant_threads where id in (:'r_nia', :'r_sol')) = 2, 'and no others');
update public.workspace_members set role = 'client' where workspace_id = :'wp' and user_id = :'sol';
select ok(not exists (select 1 from public.assistant_threads where id = :'r_sol'), 'staff made a client: their own chats there go');
select ok(exists (select 1 from public.assistant_threads where id = :'r_nia'), 'the owner''s stay');
select pg_temp.others() as before_remove \gset
select tests.act_as(:'pat');
select public.remove_client(:'wp', :'nia') \g /dev/null
reset role;
select ok(not exists (select 1 from public.assistant_threads where id = :'r_nia'), 'a removed client''s chat goes');
select is((select count(*)::int from public.messages where conversation_id = :'conv'), 1, 'another client''s messages stay');
select is((select count(*)::int from public.workspace_members), split_part(:'before_remove', '/', 4)::int - 1,
  'only the removed client leaves the members');

select * from finish();
rollback;
