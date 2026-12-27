begin;
select plan(17);

-- 20261224253000_coach_inbox.sql: the Messages list in one read, the same as reading the tables one by one.

select ok((select not p.prosecdef and p.provolatile = 's' and p.proconfig = array['search_path=""']
    and has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute')
    and not has_function_privilege('service_role', p.oid, 'execute')
  from pg_proc p where p.oid = 'public.coach_inbox(uuid)'::regprocedure),
  'it only reads, runs as the caller, and is for signed-in users only');
-- A later change lets people delete a private message. Its count must then leave those out.
select ok(not exists (select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'messages' and column_name = 'deleted_at')
  or (select p.prosrc like '%deleted_at%' from pg_proc p where p.oid = 'public.coach_inbox(uuid)'::regprocedure),
  'once messages can be deleted, coach_inbox must not count deleted ones');

select tests.create_user('ci-coach@t.local', 'Ann Coach') as coach_a \gset
select tests.create_user('ci-staff@t.local', 'Al Staff') as staff_a \gset
select tests.create_user('ci-c1@t.local', 'Cat One') as c1 \gset
select tests.create_user('ci-c2@t.local', 'Cy Two') as c2 \gset
select tests.create_user('ci-c3@t.local', 'Di Three') as c3 \gset
select tests.create_user('ci-c4@t.local', 'Ed Four') as c4 \gset
select tests.create_user('ci-past@t.local', 'Past Client') as past \gset
select tests.create_user('ci-coach-b@t.local', 'Bob Coach') as coach_b \gset
select tests.create_user('ci-b1@t.local', 'Bea Client') as b1 \gset
select tests.create_workspace('CI A', :'coach_a') as ws_a \gset
select tests.create_workspace('CI B', :'coach_b') as ws_b \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws_a', :'staff_a', 'staff');
select tests.add_client(:'ws_a', u::uuid) from unnest(array[:'c1', :'c2', :'c3', :'c4', :'past']) as u;
select tests.add_client(:'ws_b', :'b1');

select gen_random_uuid() as k1 \gset
select gen_random_uuid() as k2 \gset
select gen_random_uuid() as k3 \gset
select gen_random_uuid() as kp \gset
select gen_random_uuid() as kb \gset
insert into public.conversations (id, workspace_id, client_id) values
  (:'k1', :'ws_a', :'c1'), (:'k2', :'ws_a', :'c2'), (:'k3', :'ws_a', :'c3'), (:'kp', :'ws_a', :'past'), (:'kb', :'ws_b', :'b1');
-- c1: read up to 10:00, then two from the client, one from the other coach and one of my own (the latest).
insert into public.messages (conversation_id, sender_id, body, created_at) values
  (:'k1', :'c1', 'read before', '2026-03-02 09:00+00'), (:'k1', :'c1', 'at the mark', '2026-03-02 10:00+00'),
  (:'k1', :'c1', 'new one', '2026-03-02 11:00+00'), (:'k1', :'c1', 'new two', '2026-03-02 11:01+00'),
  (:'k1', :'staff_a', 'from Al', '2026-03-02 11:02+00'), (:'k1', :'coach_a', 'from Ann', '2026-03-02 11:03+00');
-- c2: never read, only photos at the end. c3: a conversation without a message. c4: no conversation.
insert into public.messages (conversation_id, sender_id, body, image_paths, created_at) values
  (:'k2', :'c2', 'hello', '{}', '2026-03-03 09:00+00'),
  (:'k2', :'c2', '', array[:'ws_a' || '/' || :'k2' || '/p.webp'], '2026-03-03 09:01+00');
insert into public.messages (conversation_id, sender_id, body, created_at) values
  (:'kp', :'past', 'bye', '2026-03-04 09:00+00'), (:'kb', :'b1', 'for Bob', '2026-03-05 09:00+00');
insert into public.conversation_reads (conversation_id, user_id, last_read_at) values
  (:'k1', :'coach_a', '2026-03-02 10:00+00'), (:'k1', :'c1', '2026-03-02 12:00+00');
delete from public.workspace_members where workspace_id = :'ws_a' and user_id = :'past';

-- The way the website read it before: plain reads of the tables, as the caller.
create function pg_temp.by_tables(p_ws uuid)
returns table (client_id uuid, client_name text, conversation_id uuid, last_message_at timestamptz,
  last_body text, last_image_paths text[], last_sender_id uuid, unread integer)
language sql as $$
  with msgs as (select m.*, row_number() over (partition by m.conversation_id order by m.created_at desc) as pos
    from public.messages m where m.workspace_id = p_ws)
  select w.user_id, (select p.full_name from public.profiles p where p.id = w.user_id), c.id, c.last_message_at,
    l.body, l.image_paths, l.sender_id,
    (select count(*) from msgs m where m.conversation_id = c.id and m.sender_id <> auth.uid() and not exists (
      select 1 from public.conversation_reads r
      where r.conversation_id = c.id and r.user_id = auth.uid() and r.last_read_at >= m.created_at))::int
  from public.workspace_members w
  left join public.conversations c on c.client_id = w.user_id and c.workspace_id = p_ws
  left join msgs l on l.conversation_id = c.id and l.pos = 1
  where w.workspace_id = p_ws and w.role = 'client'
$$;

-- ---------- The coach ----------
select tests.act_as(:'coach_a');
select results_eq(format('select client_name from public.coach_inbox(%L) limit 2', :'ws_a'),
  $$values ('Cy Two'::text), ('Cat One')$$, 'the newest conversation first');
select is((select count(*)::int from public.coach_inbox(:'ws_a')), 4, 'one row per current client: no past client, no coaches');
select is((select unread from public.coach_inbox(:'ws_a') where client_id = :'c1'), 3,
  'after my read mark, from anyone but me; a message at the mark itself is read');
select ok((select last_sender_id = :'coach_a' and last_body = 'from Ann' from public.coach_inbox(:'ws_a') where client_id = :'c1'), 'the latest message can be mine');
select ok((select unread = 2 and last_body = '' and cardinality(last_image_paths) = 1 from public.coach_inbox(:'ws_a') where client_id = :'c2'),
  'never read: all count; a message of only photos comes with its paths');
select ok((select conversation_id = :'k3' and last_message_at is null and last_body is null and unread = 0
  from public.coach_inbox(:'ws_a') where client_id = :'c3'), 'a conversation without messages');
select ok((select conversation_id is null and client_name = 'Ed Four' and unread = 0
  from public.coach_inbox(:'ws_a') where client_id = :'c4'), 'a client without a conversation');
select set_eq(format('select * from public.coach_inbox(%L)', :'ws_a'), format('select * from pg_temp.by_tables(%L)', :'ws_a'),
  'exactly what reading the tables gives');
select is_empty(format('select * from public.coach_inbox(%L)', :'ws_b'), 'nothing of another workspace');

-- ---------- Others ----------
select tests.act_as(:'staff_a');
select is((select unread from public.coach_inbox(:'ws_a') where client_id = :'c1'), 5, 'another coach has their own read mark (none yet)');
select set_eq(format('select * from public.coach_inbox(%L)', :'ws_a'), format('select * from pg_temp.by_tables(%L)', :'ws_a'),
  'and also gets what the tables give');
select tests.act_as(:'c1');
select is_empty(format('select * from public.coach_inbox(%L)', :'ws_a'), 'a client gets nothing, not even their own row');
select tests.act_as(:'coach_b');
select is_empty(format('select * from public.coach_inbox(%L)', :'ws_a'), 'nor does another workspace''s coach');
select tests.act_as_session(:'coach_a', gen_random_uuid(), 'aal1');
select is_empty(format('select * from public.coach_inbox(%L)', :'ws_a'), 'nor a coach without the second step');
reset role;
delete from public.workspace_members where workspace_id = :'ws_a' and user_id = :'staff_a';
select tests.act_as(:'staff_a');
select is_empty(format('select * from public.coach_inbox(%L)', :'ws_a'), 'nor a coach who was removed');
reset role;

select * from finish();
rollback;
