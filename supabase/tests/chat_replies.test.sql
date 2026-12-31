begin;
select no_plan();

-- Replies in coach-client chats and group chats (migration 20261230300000_chat_replies.sql): a reply can only quote a
-- message of the same conversation or group that the sender can see, and reading a quote never shows anything the
-- reader may not see (other conversations, groups or workspaces, blocked senders, messages from before they joined,
-- coach-removed or deleted words).

-- 'ok', or '<sqlstate>:<hint>' of the error the statement raised (run as the current role).
create function tests.cr_err(p_sql text) returns text language plpgsql as $$
declare
  v_state text;
  v_hint text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint;
  return v_state || ':' || coalesce(v_hint, '');
end;
$$;
create function tests.cr_send(p_conv uuid, p_body text, p_reply uuid, p_client_msg_id uuid default gen_random_uuid())
returns text language sql as $$
  select tests.cr_err(format('insert into public.messages (conversation_id, body, reply_to_id, client_msg_id) values (%L, %L, %L, %L)',
    p_conv, p_body, p_reply, p_client_msg_id)); $$;
create function tests.cr_gsend(p_group uuid, p_body text, p_reply uuid, p_client_msg_id uuid default gen_random_uuid())
returns text language sql as $$
  select tests.cr_err(format('insert into public.group_messages (group_id, body, reply_to_id, client_msg_id) values (%L, %L, %L, %L)',
    p_group, p_body, p_reply, p_client_msg_id)); $$;
-- One quote as text: state|sender|snippet|has_photo|thumb ('none' when the call returns no row for that reply).
create function tests.cr_quote(p_reply uuid) returns text language sql as $$
  select coalesce((select concat_ws('|', q.state, coalesce(q.sender_id::text, '-'), coalesce(q.snippet, '-'), q.has_photo::text,
                                    coalesce(q.thumb_path, '-'))
                   from public.message_reply_quotes(array[p_reply]) q), 'none') $$;
create function tests.cr_gquote(p_reply uuid) returns text language sql as $$
  select coalesce((select concat_ws('|', q.state, coalesce(q.sender_id::text, '-'), coalesce(q.snippet, '-'), q.has_photo::text,
                                    coalesce(q.thumb_path, '-'))
                   from public.group_message_reply_quotes(array[p_reply]) q), 'none') $$;
grant execute on function tests.cr_err(text), tests.cr_send(uuid, text, uuid, uuid), tests.cr_gsend(uuid, text, uuid, uuid),
  tests.cr_quote(uuid), tests.cr_gquote(uuid) to anon, authenticated;
-- Back to the trusted server (postgres, no signed-in user).
create function tests.cr_server() returns void language sql as $$
  select set_config('request.jwt.claims', '', true); $$;
-- As postgres: a message sent p_ago ago.
create function tests.cr_msg(p_conv uuid, p_sender uuid, p_body text, p_ago interval, p_paths text[] default '{}')
returns uuid language plpgsql as $$
declare
  v_id uuid;
begin
  insert into public.messages (conversation_id, sender_id, body, image_paths) values (p_conv, p_sender, p_body, p_paths)
  returning id into v_id;
  update public.messages set created_at = now() - p_ago where id = v_id;
  return v_id;
end;
$$;
create function tests.cr_gmsg(p_group uuid, p_sender uuid, p_body text, p_ago interval, p_paths text[] default '{}',
  p_reply uuid default null)
returns uuid language plpgsql as $$
declare
  v_id uuid;
begin
  insert into public.group_messages (group_id, sender_id, body, image_paths, reply_to_id)
  values (p_group, p_sender, p_body, p_paths, p_reply) returning id into v_id;
  update public.group_messages set created_at = now() - p_ago where id = v_id;
  return v_id;
end;
$$;

-- Fixtures: coach (ws) with clients Sam, Kim, Zed, Ana; Coach 2 (ws2) with Lee.
select tests.create_user('cr-coach@t.local', 'Gina Coach') as coach \gset
select tests.create_workspace('CR Coaching', :'coach') as ws \gset
select tests.create_user('cr-coach2@t.local', 'Other Coach') as coach2 \gset
select tests.create_workspace('CR Other', :'coach2') as ws2 \gset
select tests.create_user('cr-sam@t.local', 'Sam Lee') as sam \gset
select tests.create_user('cr-kim@t.local', 'Kim Park') as kim \gset
select tests.create_user('cr-zed@t.local', 'Zed Ray') as zed \gset
select tests.create_user('cr-ana@t.local', 'Ana Ruiz') as ana \gset
select tests.create_user('cr-lee@t.local', 'Lee Other') as lee \gset
select tests.add_client(:'ws', x::uuid) from unnest(array[:'sam', :'kim', :'zed', :'ana']) x;
select tests.add_client(:'ws2', :'lee');
insert into public.conversations (workspace_id, client_id) values (:'ws', :'sam'), (:'ws', :'kim'), (:'ws2', :'lee');
select id as c_sam from public.conversations where client_id = :'sam' \gset
select id as c_kim from public.conversations where client_id = :'kim' \gset
select id as c_lee from public.conversations where client_id = :'lee' \gset
select :'ws' || '/' || :'c_sam' || '/' as dir \gset
select tests.cr_msg(:'c_sam', :'coach', E'Coach   words\nover two lines', '3 days') as m_coach \gset
select tests.cr_msg(:'c_sam', :'coach', 'Photo caption', '2 days', array[:'dir' || 'p1.webp', :'dir' || 'p2.jpg']) as m_photo \gset
select tests.cr_msg(:'c_sam', :'coach', 'Deleted words', '1 day') as m_gone \gset
select tests.cr_msg(:'c_sam', :'sam', 'Edited later', '5 minutes') as m_edit \gset
select tests.cr_msg(:'c_kim', :'kim', 'Kim words', '1 day') as m_kim \gset
select tests.cr_msg(:'c_lee', :'lee', 'Lee words', '1 day') as m_lee \gset

select tests.act_as(:'coach');
select public.create_group_chat(:'ws', 'Runners', array[:'sam', :'kim', :'zed']::uuid[]) as grp \gset
select public.create_group_chat(:'ws', 'Walkers', array[:'sam', :'ana']::uuid[]) as grp2 \gset
reset role;
select tests.act_as(:'coach2');
select public.create_group_chat(:'ws2', 'Others', array[:'lee']::uuid[]) as gx \gset
reset role;
select tests.cr_server();
update public.group_chat_members set joined_at = now() - interval '3 days';
-- Zed joined an hour ago: earlier messages are not Zed's to see.
update public.group_chat_members set joined_at = now() - interval '1 hour' where group_id = :'grp' and user_id = :'zed';
select :'ws' || '/' || :'grp' || '/' || :'kim' || '/' || gen_random_uuid() as kim_stem \gset
select tests.cr_gmsg(:'grp', :'kim', 'Kim in the group', '2 days', array[:'kim_stem' || '.webp']) as g_kim \gset
select tests.cr_gmsg(:'grp', :'sam', 'Sam before Zed', '2 days') as g_early \gset
select tests.cr_gmsg(:'grp', :'zed', 'Zed says hi', '30 minutes') as g_zed \gset
select tests.cr_gmsg(:'grp', :'kim', 'Kim will delete', '20 minutes') as g_kdel \gset
select tests.cr_gmsg(:'grp', :'sam', 'Sam gets removed', '20 minutes') as g_removed \gset
select tests.cr_gmsg(:'grp2', :'ana', 'Ana in Walkers', '1 day') as g_walk \gset
select tests.cr_gmsg(:'gx', :'lee', 'Lee elsewhere', '1 day') as g_lee \gset

-- ---------- Privileges and structure ----------
select ok(has_column_privilege('authenticated', 'public.messages', 'reply_to_id', 'insert')
  and has_column_privilege('authenticated', 'public.group_messages', 'reply_to_id', 'insert'), 'reply_to_id can be set on insert');
select ok(not has_column_privilege('authenticated', 'public.messages', 'reply_to_id', 'update')
  and not has_column_privilege('authenticated', 'public.group_messages', 'reply_to_id', 'update'), 'but never changed afterwards');
select ok(not has_column_privilege('authenticated', 'public.group_messages', c, 'insert'), c || ' is still not insertable')
from unnest(array['sender_id', 'workspace_id', 'created_at', 'deleted_at', 'deleted_by', 'images_expired_at', 'mentions']) c;
select ok(not has_function_privilege('anon', f, 'execute') and has_function_privilege('authenticated', f, 'execute'),
  f || ': signed-in users only')
from unnest(array['public.message_reply_quotes(uuid[])', 'public.group_message_reply_quotes(uuid[])']) f;
select is((select count(*)::int from pg_proc p where p.oid in ('public.message_reply_quotes(uuid[])'::regprocedure,
    'public.group_message_reply_quotes(uuid[])'::regprocedure) and not p.prosecdef and p.proconfig @> array['search_path=""']),
  2, 'the read functions run as the caller (row level security decides), with an empty search path');
select is((select count(*)::int from pg_proc p where p.oid in ('public.messages_before_insert()'::regprocedure,
    'public.group_messages_before_insert()'::regprocedure) and p.prosecdef and p.proconfig @> array['search_path=""']),
  2, 'the insert triggers keep their empty search path');
select is((select confdeltype::text from pg_constraint where conrelid = 'public.messages'::regclass and contype = 'f'
    and conkey = array[(select attnum from pg_attribute where attrelid = 'public.messages'::regclass and attname = 'reply_to_id')]),
  'n', 'a hard-deleted original clears the link');

-- ---------- Coach-client chat: who may reply to what ----------
select tests.act_as(:'sam');
select is(tests.cr_send(:'c_sam', 'Got it', :'m_coach', '00000000-0000-4000-8000-000000000001'), 'ok', 'the client replies to the coach');
select is((select reply_to_id from public.messages where client_msg_id = '00000000-0000-4000-8000-000000000001'), :'m_coach'::uuid,
  'and the link is stored');
select is(tests.cr_send(:'c_sam', 'Again', :'m_coach', '00000000-0000-4000-8000-000000000001'), '23505:',
  'a retry of the same send is still the duplicate the apps read as sent');
select is(tests.cr_send(:'c_sam', 'Sneaky', :'m_kim'), '23514:bad_reply', 'not to another client''s chat with the same coach');
select is(tests.cr_send(:'c_sam', 'Sneaky', :'m_lee'), '23514:bad_reply', 'not to another workspace''s chat');
select is(tests.cr_send(:'c_sam', 'Sneaky', gen_random_uuid()), '23514:bad_reply', 'an unknown id is the same refusal');
select is(tests.cr_send(:'c_sam', 'Sneaky', :'g_kim'), '23514:bad_reply', 'not to a group message');
select is(tests.cr_send(:'c_kim', 'Sneaky', :'m_coach'), '42501:', 'nor post in someone else''s chat at all');
select is(tests.cr_send(:'c_sam', 'No quote', null), 'ok', 'a message without a reply is as before');
reset role;
select tests.act_as(:'coach');
select is(tests.cr_send(:'c_kim', 'Mixing chats', :'m_coach'), '23514:bad_reply',
  'the coach can''t quote one client''s chat in another''s');
select is(tests.cr_send(:'c_sam', 'About the photo', :'m_photo', '00000000-0000-4000-8000-000000000002'), 'ok', 'the coach replies to a photo');
reset role;
select tests.act_as(:'coach2');
select is(tests.cr_send(:'c_lee', 'Sneaky', :'m_coach'), '23514:bad_reply', 'another coach can''t quote into their own chat');
reset role;
select tests.cr_server();
-- The service role is trusted with access, not with mixing conversations.
select is(tests.cr_err(format('insert into public.messages (conversation_id, sender_id, body, reply_to_id) values (%L, %L, %L, %L)',
  :'c_kim', :'coach', 'Server', :'m_coach')), '23514:bad_reply', 'not even a server insert mixes conversations');

-- Replies to the deleted and the edited message, then the deleting and editing.
select tests.act_as(:'sam');
select is(tests.cr_send(:'c_sam', 'Reply to gone', :'m_gone', '00000000-0000-4000-8000-000000000003'), 'ok', 'reply set up');
select is(tests.cr_send(:'c_sam', 'Reply to edit', :'m_edit', '00000000-0000-4000-8000-000000000004'), 'ok', 'reply set up');
select public.edit_message(:'m_edit', 'Now   edited');
reset role;
select tests.act_as(:'coach');
select public.delete_own_message(:'m_gone');
select is(tests.cr_send(:'c_sam', 'Late reply', :'m_gone'), 'ok', 'a reply to a message deleted meanwhile still goes');
reset role;
select id as r_coach from public.messages where client_msg_id = '00000000-0000-4000-8000-000000000001' \gset
select id as r_photo from public.messages where client_msg_id = '00000000-0000-4000-8000-000000000002' \gset
select id as r_gone from public.messages where client_msg_id = '00000000-0000-4000-8000-000000000003' \gset
select id as r_edit from public.messages where client_msg_id = '00000000-0000-4000-8000-000000000004' \gset

-- ---------- Coach-client chat: reading quotes ----------
select tests.act_as(:'sam');
select is(tests.cr_quote(:'r_coach'), 'shown|' || :'coach' || '|Coach words over two lines|false|-', 'the client reads the quote, on one line');
select is(tests.cr_quote(:'r_photo'), 'shown|' || :'coach' || '|Photo caption|true|' || :'dir' || 'p1-thumb.webp',
  'a photo quote: flag and the first thumbnail');
select is(tests.cr_quote(:'r_gone'), 'deleted|' || :'coach' || '|-|false|-', 'a deleted original: no words, no photo');
select is(tests.cr_quote(:'r_edit'), 'shown|' || :'sam' || '|Now edited|false|-', 'an edited original shows its current words');
select is(tests.cr_quote(:'m_coach'), 'none', 'a message that is not a reply has no quote');
select is((select count(*)::int from public.message_reply_quotes(array[:'r_coach', :'r_photo', :'r_gone']::uuid[])), 3,
  'several replies at once');
select public.delete_own_message(:'r_edit');
select is(tests.cr_quote(:'r_edit'), 'none', 'a deleted reply has no quote');
reset role;
select tests.act_as(:'coach');
select is(tests.cr_quote(:'r_coach'), 'shown|' || :'coach' || '|Coach words over two lines|false|-', 'the coach reads it too');
reset role;
select tests.act_as(:'kim');
select is(tests.cr_quote(:'r_coach'), 'none', 'another client of the same coach reads nothing');
reset role;
select tests.act_as(:'coach2');
select is(tests.cr_quote(:'r_coach'), 'none', 'another workspace''s coach reads nothing');
reset role;
select tests.act_as(:'lee');
select is(tests.cr_quote(:'r_coach'), 'none', 'another workspace''s client reads nothing');
reset role;
select tests.act_as(:'sam');
select is(tests.cr_err('select public.group_message_reply_quotes(array[''' || :'r_coach' || ''']::uuid[])'), 'ok', 'wrong kind of id: no error');
select is(tests.cr_gquote(:'r_coach'), 'none', 'and nothing comes back');
reset role;
set local role anon;
select is(tests.cr_err('select public.message_reply_quotes(''{}'')'), '42501:', 'anon can''t call it');
reset role;

-- ---------- Group chat: who may reply to what ----------
select tests.act_as(:'sam');
select is(tests.cr_gsend(:'grp', 'Nice one Kim', :'g_kim', '00000000-0000-4000-8000-000000000011'), 'ok', 'a member replies in the group');
select is((select reply_to_id from public.group_messages where client_msg_id = '00000000-0000-4000-8000-000000000011'), :'g_kim'::uuid,
  'and the link is kept now');
select is(tests.cr_gsend(:'grp', 'Again', :'g_kim', '00000000-0000-4000-8000-000000000011'), '23505:', 'a retry is still the duplicate');
select is(tests.cr_gsend(:'grp', 'Sneaky', :'g_walk'), '23514:bad_reply', 'not to another group of the same coach, even one they''re in');
select is(tests.cr_gsend(:'grp', 'Sneaky', :'g_lee'), '23514:bad_reply', 'not to another workspace''s group');
select is(tests.cr_gsend(:'grp', 'Sneaky', :'m_coach'), '23514:bad_reply', 'not to a private message');
select is(tests.cr_gsend(:'grp', 'Sneaky', gen_random_uuid()), '23514:bad_reply', 'an unknown id is the same refusal');
select is(tests.cr_gsend(:'gx', 'Sneaky', :'g_lee'), '42501:', 'nor post in a group they''re not in');
reset role;
select tests.act_as(:'zed');
select is(tests.cr_gsend(:'grp', 'Sneaky', :'g_early'), '23514:bad_reply', 'not to a message from before they joined');
select is(tests.cr_gsend(:'grp', 'Hi Kim', :'g_kdel', '00000000-0000-4000-8000-000000000012'), 'ok', 'but to one since');
reset role;
insert into public.community_blocks (workspace_id, blocker_id, blocked_id) values (:'ws', :'kim', :'zed');
select tests.act_as(:'kim');
select is(tests.cr_gsend(:'grp', 'Sneaky', :'g_zed'), '23514:bad_reply', 'not to someone they blocked');
select public.delete_own_group_message(:'g_kdel');
select is(tests.cr_gsend(:'grp', 'Oops', :'g_kdel'), 'ok', 'their own message deleted meanwhile: the reply still goes');
select is(tests.cr_err(format('insert into public.group_messages (group_id, body, mentions) values (%L, %L, %L)',
  :'grp', 'Mention', array[:'sam']::uuid[])), '42501:', 'mentions still can''t be set');
reset role;
select tests.act_as(:'sam');
select is(tests.cr_gsend(:'grp', 'Zed!', :'g_zed', '00000000-0000-4000-8000-000000000013'), 'ok', 'Sam replies to Zed');
select is(tests.cr_gsend(:'grp', 'Early', :'g_early', '00000000-0000-4000-8000-000000000014'), 'ok', 'Sam replies to an old one');
select is(tests.cr_gsend(:'grp', 'About my own', :'g_removed', '00000000-0000-4000-8000-000000000015'), 'ok', 'Sam replies to himself');
select is(tests.cr_gsend(:'grp', 'About Kim''s', :'g_kdel', '00000000-0000-4000-8000-000000000016'), 'ok',
  'and to a message its sender deleted');
reset role;
select tests.act_as(:'coach');
select is(tests.cr_gsend(:'grp', 'Coach answers', :'g_kim', '00000000-0000-4000-8000-000000000017'), 'ok', 'the coach replies');
select public.remove_group_message(:'g_removed');
select is(tests.cr_gsend(:'grp', 'About the removed one', :'g_removed'), 'ok', 'the coach may quote a message they removed');
reset role;
select tests.cr_server();
select is(tests.cr_err(format('insert into public.group_messages (group_id, sender_id, body, reply_to_id) values (%L, %L, %L, %L)',
  :'grp2', :'sam', 'Server', :'g_kim')), '23514:bad_reply', 'not even a server insert mixes groups');
select id as gr_kim from public.group_messages where client_msg_id = '00000000-0000-4000-8000-000000000011' \gset
select id as gr_zed from public.group_messages where client_msg_id = '00000000-0000-4000-8000-000000000013' \gset
select id as gr_early from public.group_messages where client_msg_id = '00000000-0000-4000-8000-000000000014' \gset
select id as gr_removed from public.group_messages where client_msg_id = '00000000-0000-4000-8000-000000000015' \gset
select id as gr_kdel from public.group_messages where client_msg_id = '00000000-0000-4000-8000-000000000016' \gset

-- ---------- Group chat: reading quotes ----------
select tests.act_as(:'sam');
select is(tests.cr_gquote(:'gr_kim'), 'shown|' || :'kim' || '|Kim in the group|true|' || :'kim_stem' || '-thumb.webp',
  'a member reads the quote with its photo');
select is(tests.cr_gquote(:'gr_kdel'), 'deleted|' || :'kim' || '|-|false|-', 'deleted by its sender: no words, no photo');
select is(tests.cr_gquote(:'gr_removed'), 'deleted|' || :'sam' || '|-|false|-',
  'removed by the coach: quoted as removed, no words, no photo (20261231100300)');
reset role;
select tests.act_as(:'kim');
select is(tests.cr_gquote(:'gr_zed'), 'hidden|-|-|false|-', 'someone the reader blocked: nothing, not even who');
select is(tests.cr_gquote(:'gr_kim'), 'shown|' || :'kim' || '|Kim in the group|true|' || :'kim_stem' || '-thumb.webp',
  'other quotes as usual');
reset role;
select tests.act_as(:'zed');
select is(tests.cr_gquote(:'gr_early'), 'hidden|-|-|false|-', 'from before the reader joined: nothing');
reset role;
select tests.act_as(:'coach');
select is(tests.cr_gquote(:'gr_removed'), 'deleted|' || :'sam' || '|-|false|-', 'the coach sees it was deleted, without words');
select is(tests.cr_gquote(:'gr_zed'), 'shown|' || :'zed' || '|Zed says hi|false|-', 'and every other quote');
reset role;
select tests.act_as(:'ana');
select is(tests.cr_gquote(:'gr_kim'), 'none', 'a member of another group of the coach reads nothing');
reset role;
select tests.act_as(:'lee');
select is(tests.cr_gquote(:'gr_kim'), 'none', 'another workspace''s client reads nothing');
reset role;
select tests.act_as(:'coach2');
select is(tests.cr_gquote(:'gr_kim'), 'none', 'another workspace''s coach reads nothing');
reset role;
select tests.act_as(:'sam');
select is(tests.cr_quote(:'gr_kim'), 'none', 'a group id to the private read: nothing');
reset role;
-- A member who left reads nothing any more.
update public.group_chat_members set removed_at = now() where group_id = :'grp' and user_id = :'zed';
select tests.act_as(:'zed');
select is(tests.cr_gquote(:'gr_zed'), 'none', 'a removed member reads nothing');
reset role;
-- Photos past their 90 days: still a photo, no thumbnail.
update public.group_messages set images_expired_at = now(), image_paths = '{}' where id = :'g_kim';
select tests.act_as(:'sam');
select is(tests.cr_gquote(:'gr_kim'), 'shown|' || :'kim' || '|Kim in the group|true|-', 'an expired photo: flag, no thumbnail');
reset role;
-- ---------- Hard deletes ----------
select tests.cr_server();
delete from public.messages where id = :'m_coach';
select is((select reply_to_id from public.messages where id = :'r_coach'), null::uuid, 'a hard-deleted original clears the private link');
delete from auth.users where id = :'zed';
select is((select count(*)::int from public.group_messages where id = :'gr_zed' and reply_to_id is null), 1,
  'a deleted account clears the links to its group messages; the replies stay');
select is((select count(*)::int from public.group_messages where id = :'gr_early' and reply_to_id = :'g_early'), 1,
  'other links stay');

select * from finish();
rollback;
