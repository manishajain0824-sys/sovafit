begin;
select plan(30);

-- Message search and Media in the phone's Chat info (no migration). The phone reads group_messages and messages with
-- the reads below (apps/mobile/src/lib/chat-search-api.ts); this proves what each person gets back from them under RLS:
-- deleted messages, messages of people they blocked, expired photos, messages from before they joined or after they
-- were removed, and other people's or other workspaces' chats never come back.

-- The search read: words containing the term, not deleted, newest first.
create function tests.cs_search(p_table text, p_chat uuid, p_term text) returns text[] language plpgsql as $$
declare
  v_out text[];
begin
  execute format('select coalesce(array_agg(body order by created_at desc, id desc), ''{}'') from public.%I
                  where %I = $1 and deleted_at is null and body ilike $2',
                 p_table, case p_table when 'group_messages' then 'group_id' else 'conversation_id' end)
    into v_out using p_chat, '%' || p_term || '%';
  return v_out;
end;
$$;
-- The Media read: messages with photos, not deleted, group photos not expired.
create function tests.cs_media(p_table text, p_chat uuid) returns text[] language plpgsql as $$
declare
  v_out text[];
begin
  execute format('select coalesce(array_agg(body order by created_at desc, id desc), ''{}'') from public.%I
                  where %I = $1 and deleted_at is null and image_paths <> ''{}'' %s',
                 p_table, case p_table when 'group_messages' then 'group_id' else 'conversation_id' end,
                 case p_table when 'group_messages' then 'and images_expired_at is null' else '' end)
    into v_out using p_chat;
  return v_out;
end;
$$;
-- The "open at this message" read: the message itself, when it can be read and is not deleted.
create function tests.cs_open(p_table text, p_id uuid) returns int language plpgsql as $$
declare
  v_n int;
begin
  execute format('select count(*)::int from public.%I where id = $1 and deleted_at is null', p_table) into v_n using p_id;
  return v_n;
end;
$$;
grant execute on function tests.cs_search(text, uuid, text), tests.cs_media(text, uuid), tests.cs_open(text, uuid) to anon, authenticated;
-- As postgres: a group message stored p_ago ago.
create function tests.cs_msg(p_group uuid, p_sender uuid, p_body text, p_ago interval, p_paths text[] default '{}')
returns uuid language plpgsql as $$
declare
  v_id uuid;
begin
  insert into public.group_messages (group_id, sender_id, body, image_paths)
  values (p_group, p_sender, p_body, p_paths) returning id into v_id;
  update public.group_messages set created_at = now() - p_ago where id = v_id;
  return v_id;
end;
$$;

-- Fixtures: coach (ws) with clients Sam, Kim, Zed (members), Rex (removed), Ana (not a member); Coach 2 (ws2) with Lee.
select tests.create_user('cs-coach@t.local', 'Cara Coach') as coach \gset
select tests.create_workspace('CS Coaching', :'coach') as ws \gset
select tests.create_user('cs-coach2@t.local', 'Other Coach') as coach2 \gset
select tests.create_workspace('CS Other', :'coach2') as ws2 \gset
select tests.create_user('cs-sam@t.local', 'Sam Lee') as sam \gset
select tests.create_user('cs-kim@t.local', 'Kim Park') as kim \gset
select tests.create_user('cs-zed@t.local', 'Zed Ray') as zed \gset
select tests.create_user('cs-rex@t.local', 'Rex Gone') as rex \gset
select tests.create_user('cs-ana@t.local', 'Ana Ruiz') as ana \gset
select tests.create_user('cs-lee@t.local', 'Lee Other') as lee \gset
select tests.add_client(:'ws', x::uuid) from unnest(array[:'sam', :'kim', :'zed', :'rex', :'ana']) x;
select tests.add_client(:'ws2', :'lee');
select tests.act_as(:'coach');
select public.create_group_chat(:'ws', 'Squat club', array[:'sam', :'kim', :'zed', :'rex']::uuid[]) as grp \gset
reset role;
update public.group_chat_members set joined_at = now() - interval '3 days' where group_id = :'grp';
-- Zed joined late: only what came after.
update public.group_chat_members set joined_at = now() - interval '1 day' where group_id = :'grp' and user_id = :'zed';

select :'ws' || '/' || :'grp' || '/' || :'sam' || '/' || gen_random_uuid() as stem1 \gset
select :'ws' || '/' || :'grp' || '/' || :'sam' || '/' || gen_random_uuid() as stem2 \gset
select :'ws' || '/' || :'grp' || '/' || :'kim' || '/' || gen_random_uuid() as stem3 \gset
insert into storage.objects (bucket_id, name) values
  ('group-chat-images', :'stem1' || '.webp'), ('group-chat-images', :'stem1' || '-thumb.webp'),
  ('group-chat-images', :'stem2' || '.webp'), ('group-chat-images', :'stem2' || '-thumb.webp'),
  ('group-chat-images', :'stem3' || '.webp'), ('group-chat-images', :'stem3' || '-thumb.webp');
select tests.cs_msg(:'grp', :'sam', 'Rack day, old', interval '2 days') as m_old \gset
select tests.cs_msg(:'grp', :'sam', 'Rack photo, old', interval '2 days' - interval '1 minute', array[:'stem1' || '.webp']) as m_old_photo \gset
select tests.cs_msg(:'grp', :'sam', 'Rack photo, expired', interval '12 hours', array[:'stem2' || '.webp']) as m_expired \gset
select tests.cs_msg(:'grp', :'kim', 'Rack from Kim', interval '6 hours', array[:'stem3' || '.webp']) as m_kim \gset
select tests.cs_msg(:'grp', :'sam', 'Rack I deleted', interval '5 hours') as m_deleted \gset
select tests.cs_msg(:'grp', :'rex', 'Rack the coach removed', interval '4 hours') as m_removed \gset
select tests.cs_msg(:'grp', :'coach', 'Rack is free now', interval '1 hour') as m_coach \gset
select tests.cs_msg(:'grp', :'rex', 'Rack after Rex left', interval '10 minutes') as m_rex_after \gset
-- As the photo sweep leaves an expired photo: its paths gone, images_expired_at set.
update public.group_messages set image_paths = '{}', images_expired_at = now() where id = :'m_expired';
select tests.act_as(:'sam');
select public.delete_own_group_message(:'m_deleted');
reset role;
-- The coach removes Rex's message (deleted by someone else), then Rex.
update public.group_messages set deleted_at = now(), deleted_by = :'coach', body = '' where id = :'m_removed';
update public.group_chat_members set removed_at = now() - interval '30 minutes' where group_id = :'grp' and user_id = :'rex';
-- Zed blocks Kim.
insert into public.community_blocks (workspace_id, blocker_id, blocked_id) values (:'ws', :'zed', :'kim');

-- ---------- Group search ----------
select tests.act_as(:'sam');
select is(tests.cs_search('group_messages', :'grp', 'rack'),
  array['Rack after Rex left', 'Rack is free now', 'Rack from Kim', 'Rack photo, expired', 'Rack photo, old', 'Rack day, old'],
  'a member finds every live message with the word, newest first; not the one they deleted or the one the coach removed');
select is(tests.cs_search('group_messages', :'grp', 'deleted'), '{}'::text[], 'a deleted message is not found by its words');
select is(tests.cs_open('group_messages', :'m_deleted'), 0, 'a deleted message cannot be opened from a result');
select is(tests.cs_open('group_messages', :'m_removed'), 0, 'a message the coach removed cannot be opened');
select is(tests.cs_search('group_messages', :'grp', 'RACK D'), array['Rack day, old'], 'the search ignores capitals');

select tests.act_as(:'zed');
select is(tests.cs_search('group_messages', :'grp', 'rack'), array['Rack after Rex left', 'Rack is free now', 'Rack photo, expired'],
  'a member who joined later finds nothing from before they joined, nor from someone they blocked');
select is(tests.cs_open('group_messages', :'m_old'), 0, 'a member cannot open a message from before they joined');
select is(tests.cs_open('group_messages', :'m_kim'), 0, 'a member cannot open a message from someone they blocked');

select tests.act_as(:'rex');
select is(tests.cs_search('group_messages', :'grp', 'rack'), '{}'::text[], 'a removed member finds nothing');
select is(tests.cs_open('group_messages', :'m_rex_after'), 0, 'a removed member cannot open a message');
select tests.act_as(:'ana');
select is(tests.cs_search('group_messages', :'grp', 'rack'), '{}'::text[], 'a client of the workspace outside the group finds nothing');
select tests.act_as(:'lee');
select is(tests.cs_search('group_messages', :'grp', 'rack'), '{}'::text[], 'a client of another workspace finds nothing');
select tests.act_as(:'coach2');
select is(tests.cs_search('group_messages', :'grp', 'rack'), '{}'::text[], 'a coach of another workspace finds nothing');
select is(tests.cs_media('group_messages', :'grp'), '{}'::text[], 'a coach of another workspace sees no photos');
select tests.act_as(:'coach');
select is(tests.cs_search('group_messages', :'grp', 'rack'),
  array['Rack after Rex left', 'Rack is free now', 'Rack from Kim', 'Rack photo, expired', 'Rack photo, old', 'Rack day, old'],
  'the group''s coach finds every live message, and no deleted one');

-- ---------- Group media ----------
select tests.act_as(:'sam');
select is(tests.cs_media('group_messages', :'grp'), array['Rack from Kim', 'Rack photo, old'], 'a member sees the photos still kept, not an expired one');
select tests.act_as(:'zed');
select is(tests.cs_media('group_messages', :'grp'), '{}'::text[], 'no photo from before joining or from a blocked member');
select tests.act_as(:'rex');
select is(tests.cs_media('group_messages', :'grp'), '{}'::text[], 'a removed member sees no photos');
select tests.act_as(:'ana');
select is(tests.cs_media('group_messages', :'grp'), '{}'::text[], 'a non-member sees no photos');

-- ---------- The chat with the coach ----------
reset role;
insert into public.conversations (workspace_id, client_id) values (:'ws', :'sam'), (:'ws', :'kim'), (:'ws2', :'lee');
select id as c_sam from public.conversations where client_id = :'sam' \gset
select id as c_lee from public.conversations where client_id = :'lee' \gset
-- Written past the insert trigger (it checks photo files): the photos here are only paths.
alter table public.messages disable trigger messages_before_insert;
insert into public.messages (conversation_id, workspace_id, sender_id, body, image_paths, created_at) values
  (:'c_sam', :'ws', :'sam', 'Deadlift form check', array[:'ws' || '/' || :'sam' || '/a.webp'], now() - interval '3 hours'),
  (:'c_sam', :'ws', :'coach', 'Deadlift looks good', '{}', now() - interval '2 hours'),
  (:'c_sam', :'ws', :'sam', 'Deadlift oops', array[:'ws' || '/' || :'sam' || '/b.webp'], now() - interval '1 hour'),
  (:'c_lee', :'ws2', :'lee', 'Deadlift elsewhere', array[:'ws2' || '/' || :'lee' || '/c.webp'], now() - interval '1 hour');
alter table public.messages enable trigger messages_before_insert;
select id as p_oops from public.messages where body = 'Deadlift oops' \gset
select id as p_lee from public.messages where body = 'Deadlift elsewhere' \gset
select tests.act_as(:'sam');
select public.delete_own_message(:'p_oops');

select is(tests.cs_search('messages', :'c_sam', 'deadlift'), array['Deadlift looks good', 'Deadlift form check'],
  'the client finds their chat''s live messages, not the one they deleted');
select is(tests.cs_search('messages', :'c_sam', 'oops'), '{}'::text[], 'a deleted private message is not found by its words');
select is(tests.cs_search('messages', :'c_sam', 'deleted'), '{}'::text[], 'nor by the "deleted" line it leaves');
select is(tests.cs_media('messages', :'c_sam'), array['Deadlift form check'], 'Media lists the photos still in the chat');
select is(tests.cs_open('messages', :'p_oops'), 0, 'a deleted private message cannot be opened');
select is(tests.cs_search('messages', :'c_lee', 'deadlift'), '{}'::text[], 'a client cannot search another workspace''s chat');
select is(tests.cs_open('messages', :'p_lee'), 0, 'nor open a message in it');
select tests.act_as(:'kim');
select is(tests.cs_search('messages', :'c_sam', 'deadlift'), '{}'::text[], 'another client of the coach cannot search the chat');
select is(tests.cs_media('messages', :'c_sam'), '{}'::text[], 'nor see its photos');
select tests.act_as(:'coach2');
select is(tests.cs_search('messages', :'c_sam', 'deadlift'), '{}'::text[], 'a coach of another workspace cannot search it');
select tests.act_as(:'coach');
select is(tests.cs_search('messages', :'c_sam', 'deadlift'), array['Deadlift looks good', 'Deadlift form check'], 'the client''s coach finds the live messages');

select * from finish();
rollback;
