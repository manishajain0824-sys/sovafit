begin;
select plan(26);

-- A message a coach or group admin removed stays in the thread for its members as an empty row ("Message removed"):
-- sender and time, no words, photos, reactions or quote. A row that somehow still holds words or photos is never shown
-- to members, and everyone who could not read the message before (other workspaces, clients outside the group, people
-- who joined later or were removed, a member who blocked the sender) still gets nothing.

-- As the current role: how many rows of these messages it can read, and in what state.
create function tests.rs_seen(p_ids uuid[]) returns int language sql as $$
  select count(*)::int from public.group_messages where id = any (p_ids) $$;
create function tests.rs_row(p_id uuid) returns text language sql as $$
  select coalesce((select concat_ws('|', body, cardinality(image_paths), deleted_at is not null)
                   from public.group_messages where id = p_id), 'none') $$;
create function tests.rs_reactions(p_id uuid) returns int language sql as $$
  select count(*)::int from public.group_message_reactions where message_id = p_id $$;
create function tests.rs_quote(p_reply uuid) returns text language sql as $$
  select coalesce((select concat_ws('|', q.state, coalesce(q.snippet, '-'), q.has_photo, coalesce(q.thumb_path, '-'))
                   from public.group_message_reply_quotes(array[p_reply]) q), 'none') $$;
create function tests.rs_unread(p_group uuid) returns int language sql as $$
  select coalesce((select u.unread from public.group_unread_counts() u where u.group_id = p_group), -1) $$;
grant execute on function tests.rs_seen(uuid[]), tests.rs_row(uuid), tests.rs_reactions(uuid), tests.rs_quote(uuid),
  tests.rs_unread(uuid) to anon, authenticated;

-- Coach (ws) with group members Sam, Kim (admin), Pat, Lou and Bea; Ray is a client outside the group. Coach 2 (ws2)
-- has client Dana.
select tests.create_user('rs-coach@t.local', 'Gina Coach') as coach \gset
select tests.create_workspace('RS Coaching', :'coach') as ws \gset
select tests.create_user('rs-coach2@t.local', 'Other Coach') as coach2 \gset
select tests.create_workspace('RS Other', :'coach2') as ws2 \gset
select tests.create_user('rs-sam@t.local', 'Sam Lee') as sam \gset
select tests.create_user('rs-kim@t.local', 'Kim Park') as kim \gset
select tests.create_user('rs-pat@t.local', 'Pat Late') as pat \gset
select tests.create_user('rs-lou@t.local', 'Lou Gone') as lou \gset
select tests.create_user('rs-bea@t.local', 'Bea Block') as bea \gset
select tests.create_user('rs-ray@t.local', 'Ray Out') as ray \gset
select tests.create_user('rs-dana@t.local', 'Dana Far') as dana \gset
select tests.add_client(:'ws', x::uuid) from unnest(array[:'sam', :'kim', :'pat', :'lou', :'bea', :'ray']) x;
select tests.add_client(:'ws2', :'dana');
select tests.act_as(:'coach');
select public.create_group_chat(:'ws', 'Runners', array[:'sam', :'kim', :'pat', :'lou', :'bea']::uuid[]) as grp \gset
select public.set_group_admin(:'grp', :'kim', true);
reset role;
select tests.act_as(:'coach2');
select public.create_group_chat(:'ws2', 'Far group', array[:'dana']::uuid[]) as grp2 \gset
-- Rows below are written as postgres with the coach's claims (the insert checks run as that user).
select tests.act_as(:'coach');
reset role;
update public.group_chat_members set joined_at = now() - interval '3 days' where group_id = :'grp';
insert into public.group_messages (group_id, sender_id, body, created_at)
  values (:'grp', :'sam', 'buy my pills', now() - interval '2 days') returning id as m_coach \gset
insert into public.group_messages (group_id, sender_id, body, created_at)
  values (:'grp', :'sam', 'dm me for deals', now() - interval '2 days') returning id as m_admin \gset
insert into public.group_messages (group_id, sender_id, body, created_at, reply_to_id)
  values (:'grp', :'bea', 'what pills?', now() - interval '2 days', :'m_coach') returning id as m_reply \gset
insert into public.group_messages (group_id, sender_id, body, created_at)
  values (:'grp', :'sam', 'my own oops', now() - interval '2 days') returning id as m_own \gset
insert into public.group_messages (group_id, sender_id, body, created_at)
  values (:'grp', :'sam', 'legacy secret', now() - interval '2 days') returning id as m_words \gset
insert into public.group_messages (group_id, sender_id, body, created_at)
  values (:'grp', :'sam', 'see photo', now() - interval '2 days') returning id as m_photo \gset
-- Sent 30 hours ago (the insert stamps its own time).
update public.group_messages set created_at = now() - interval '30 hours' where group_id = :'grp';
-- Pat joined after these messages; Lou was removed from the group; Bea blocked Sam.
update public.group_chat_members set joined_at = now() - interval '1 day' where group_id = :'grp' and user_id = :'pat';
update public.group_chat_members set removed_at = now() where group_id = :'grp' and user_id = :'lou';
insert into public.community_blocks (workspace_id, blocker_id, blocked_id) values (:'ws', :'bea', :'sam');

-- The coach removes one, the admin another, Sam deletes his own.
select tests.act_as(:'coach');
select public.remove_group_message(:'m_coach');
select tests.act_as(:'kim');
select public.remove_group_message(:'m_admin');
select tests.act_as(:'sam');
select public.delete_own_group_message(:'m_own');
select tests.act_as(:'coach');
reset role;
-- Left over from before reactions were cleared on Remove: a reaction on a removed message.
insert into public.group_message_reactions (message_id, group_id, workspace_id, user_id, reaction)
  values (:'m_coach', :'grp', :'ws', :'kim', 'fire');
-- Rows marked removed that still hold words or a photo (none should exist; they must stay hidden from members).
update public.group_messages set deleted_at = now(), deleted_by = :'coach' where id = :'m_words';
update public.group_messages set deleted_at = now(), deleted_by = :'coach', body = '',
  image_paths = array[:'ws' || '/' || :'grp' || '/x.jpg'] where id = :'m_photo';

-- Members keep the empty row, after any reload.
select tests.act_as(:'kim');
select is(tests.rs_row(:'m_coach'), '|0|t', 'a member keeps the row the coach removed, with no words or photos');
select is(tests.rs_row(:'m_admin'), '|0|t', 'and the row an admin removed');
select is(tests.rs_row(:'m_own'), '|0|t', 'a message its sender deleted still shows as before');
select is(tests.rs_reactions(:'m_coach'), 0, 'no reaction of a removed message is readable');
select is(tests.rs_quote(:'m_reply'), 'deleted|-|f|-', 'a reply to it quotes nothing of it');
select is(tests.rs_unread(:'grp'), 1, 'removed and deleted messages are not unread (only the reply is)');
select is(tests.rs_seen(array[:'m_words', :'m_photo']::uuid[]), 0, 'a removed row that still holds words or a photo stays hidden');
select is((select count(*)::int from public.group_messages where body ilike '%buy my pills%' or body ilike '%deals%'), 0,
  'the removed words are found nowhere');
select tests.act_as(:'sam');
select is(tests.rs_row(:'m_coach'), '|0|t', 'the sender sees the empty row too');
select is(tests.rs_seen(array[:'m_words', :'m_photo']::uuid[]), 0, 'but not a removed row that still holds content');

-- The coach still sees every row of the workspace.
select tests.act_as(:'coach');
select is(tests.rs_seen(array[:'m_coach', :'m_admin', :'m_own', :'m_words', :'m_photo']::uuid[]), 5, 'the coach sees all of them');
select is(tests.rs_reactions(:'m_coach'), 1, 'and the coach still reads the leftover reaction (as before)');

-- Nobody new.
select tests.act_as(:'pat');
select is(tests.rs_seen(array[:'m_coach', :'m_admin', :'m_own']::uuid[]), 0, 'a member who joined later sees none of them');
select tests.act_as(:'lou');
select is(tests.rs_seen(array[:'m_coach', :'m_admin', :'m_own']::uuid[]), 0, 'a removed member sees none of them');
select tests.act_as(:'bea');
select is(tests.rs_seen(array[:'m_coach', :'m_admin', :'m_own']::uuid[]), 0, 'a member who blocked the sender sees none of them');
select is(tests.rs_quote(:'m_reply'), 'hidden|-|f|-', 'and her reply''s quote stays hidden');
select tests.act_as(:'ray');
select is(tests.rs_seen(array[:'m_coach', :'m_admin', :'m_own', :'m_reply']::uuid[]), 0, 'a client outside the group sees nothing');
select is(tests.rs_reactions(:'m_coach'), 0, 'nor any reaction');
select tests.act_as(:'dana');
select is(tests.rs_seen(array[:'m_coach', :'m_admin', :'m_own', :'m_reply']::uuid[]), 0, 'another workspace''s client sees nothing');
select is(tests.rs_quote(:'m_reply'), 'none', 'nor any quote');
select tests.act_as(:'coach2');
select is(tests.rs_seen(array[:'m_coach', :'m_admin', :'m_own', :'m_reply']::uuid[]), 0, 'another workspace''s coach sees nothing');
select is(tests.rs_reactions(:'m_coach'), 0, 'nor any reaction');
select tests.act_as(:'coach');
reset role;

-- A reaction on a live message is still readable by members (unchanged).
insert into public.group_message_reactions (message_id, group_id, workspace_id, user_id, reaction)
  values (:'m_reply', :'grp', :'ws', :'kim', 'heart');
select tests.act_as(:'sam');
select is(tests.rs_reactions(:'m_reply'), 1, 'a member reads reactions of a live message');
select tests.act_as(:'pat');
select is(tests.rs_reactions(:'m_reply'), 0, 'but not of one sent before they joined');
reset role;

-- The stored rows themselves hold nothing (the Remove empties them).
select is((select body from public.group_messages where id = :'m_coach'), '', 'the stored row has no words');
select is((select cardinality(image_paths) from public.group_messages where id = :'m_admin'), 0, 'nor photos');

select * from finish();
rollback;
