begin;
select plan(13);

-- 20270102050100_assistant_inbox_deleted.sql: "who wrote last" skips deleted messages. Who may read it is unchanged.

select is((select pg_get_function_result('public.assistant_read_inbox(uuid)'::regprocedure)),
  'TABLE(client_id uuid, last_message_at timestamp with time zone, last_from_client boolean, unread integer)', 'the same columns: no message text');
select ok((select not p.prosecdef and p.proconfig = array['search_path=""'] and p.provolatile = 's'
  from pg_proc p where p.oid = 'public.assistant_read_inbox(uuid)'::regprocedure), 'still runs as the caller, read-only, fixed search path');
select function_privs_are('public', 'assistant_read_inbox', array['uuid'], 'authenticated', array['EXECUTE'], 'signed-in users can call it');
select function_privs_are('public', 'assistant_read_inbox', array['uuid'], 'anon', array[]::text[], 'anon cannot');
select function_privs_are('public', 'assistant_read_inbox', array['uuid'], 'service_role', array[]::text[], 'nor service_role, as before');

select tests.create_user('ai-coach@t.local', 'Ann Coach') as coach_a \gset
select tests.create_user('ai-took@t.local', 'Took Back') as c_took \gset
select tests.create_user('ai-coachtook@t.local', 'Coach Took') as c_reply \gset
select tests.create_user('ai-opened@t.local', 'Opened Only') as c_opened \gset
select tests.create_user('ai-gone@t.local', 'All Gone') as c_gone \gset
select tests.create_user('ai-off@t.local', 'Fay Off') as c_off \gset
select tests.create_user('ai-coach-b@t.local', 'Bob Coach') as coach_b \gset
select tests.create_workspace('AI A', :'coach_a') as ws_a \gset
select tests.create_workspace('AI B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', u::uuid) from unnest(array[:'c_took', :'c_reply', :'c_opened', :'c_gone', :'c_off']) as u;

select gen_random_uuid() as k_took \gset
select gen_random_uuid() as k_reply \gset
select gen_random_uuid() as k_opened \gset
select gen_random_uuid() as k_gone \gset
select gen_random_uuid() as k_off \gset
insert into public.conversations (id, workspace_id, client_id) values
  (:'k_took', :'ws_a', :'c_took'), (:'k_reply', :'ws_a', :'c_reply'), (:'k_opened', :'ws_a', :'c_opened'),
  (:'k_gone', :'ws_a', :'c_gone'), (:'k_off', :'ws_a', :'c_off');
insert into public.messages (conversation_id, sender_id, body, created_at) values
  (:'k_took', :'coach_a', 'answered', now() - interval '3 hours'),
  (:'k_took', :'c_took', 'taken back', now() - interval '1 hour'),
  (:'k_reply', :'c_reply', 'a question', now() - interval '3 hours'),
  (:'k_reply', :'coach_a', 'taken back', now() - interval '1 hour'),
  (:'k_opened', :'c_opened', 'a question', now() - interval '3 hours'),
  (:'k_gone', :'c_gone', 'taken back', now() - interval '1 hour'),
  (:'k_off', :'c_off', 'a question', now() - interval '3 hours');
update public.messages set deleted_at = now() where body = 'taken back' and conversation_id in (:'k_took', :'k_reply', :'k_gone');
-- The coach opened every conversation.
insert into public.conversation_reads (conversation_id, user_id, last_read_at)
select k::uuid, :'coach_a', now() from unnest(array[:'k_took', :'k_reply', :'k_opened', :'k_gone', :'k_off']) as k;

select tests.act_as(:'c_off');
select public.set_my_assistant_choice(:'ws_a', false);

select tests.act_as(:'coach_a');
select results_eq(format('select client_id, last_from_client, unread, round(extract(epoch from now() - last_message_at) / 3600)::int from public.assistant_read_inbox(%L) order by client_id', :'ws_a'),
  format('select * from (values (%L::uuid, false, 0, 3), (%L::uuid, true, 0, 3), (%L::uuid, true, 0, 3), (%L::uuid, false, 0, null::int)) v(a, b, c, d) order by a', :'c_took', :'c_reply', :'c_opened', :'c_gone'),
  'the newest message that is not deleted: opened ones included, nobody who is off');
select is((select count(*)::int from public.assistant_read_inbox(:'ws_a') where client_id = :'c_off'), 0, 'assistant off: left out');
select is((select count(*)::int from public.coach_inbox(:'ws_a') where last_deleted), 3, 'the Messages page still knows about deleted ones');

-- Who can't read it.
select tests.act_as_session(:'coach_a', gen_random_uuid());
select is_empty(format('select * from public.assistant_read_inbox(%L)', :'ws_a'), 'without two-step: nothing');
select tests.act_as(:'coach_b');
select is_empty(format('select * from public.assistant_read_inbox(%L)', :'ws_a'), 'another workspace''s coach: nothing');
select is_empty(format('select * from public.assistant_read_inbox(%L)', :'ws_b'), 'nor through their own workspace');
select tests.act_as(:'c_opened');
select is_empty(format('select * from public.assistant_read_inbox(%L)', :'ws_a'), 'a client of the same coach: nothing, not even their own row');
reset role;
select tests.act_as_anon();
select throws_ok(format('select * from public.assistant_read_inbox(%L)', :'ws_a'), '42501', null, 'anon: refused');
reset role;

select * from finish();
rollback;
