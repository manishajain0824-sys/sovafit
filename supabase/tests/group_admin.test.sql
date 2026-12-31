begin;
select plan(64);

-- Group admins (migration 20261231000500): a coach makes a client member an admin of one group. An admin renames that
-- group, sets or removes its picture and removes members' messages (never a coach's). Nobody else gains anything:
-- not other members, not the admin in another group, not another workspace, not a removed member.
-- Profile pictures: a client reads the pictures of people who share a current group with them, and no one else's.

create function tests.ga_err(p_sql text) returns text language plpgsql as $$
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
create function tests.ga_put(p_bucket text, p_name text) returns text language sql as $$
  select tests.ga_err(format($q$insert into storage.objects (bucket_id, name) values (%L, %L)$q$, p_bucket, p_name));
$$;
create function tests.ga_put_owned(p_name text) returns text language sql as $$
  select tests.ga_err(format($q$insert into storage.objects (bucket_id, name, owner_id) values ('group-chat-icons', %L, %L)$q$,
    p_name, (select auth.uid())::text));
$$;
create function tests.ga_sees_file(p_bucket text, p_name text) returns boolean language sql as $$
  select exists (select 1 from storage.objects where bucket_id = p_bucket and name = p_name) $$;
create function tests.ga_role(p_group uuid, p_user uuid) returns text language sql security definer as $$
  select role from public.group_chat_members where group_id = p_group and user_id = p_user $$;
create function tests.ga_name(p_group uuid) returns text language sql security definer as $$
  select name from public.group_chats where id = p_group $$;
create function tests.ga_deleted_by(p_msg uuid) returns uuid language sql security definer as $$
  select deleted_by from public.group_messages where id = p_msg $$;
grant execute on function tests.ga_err(text), tests.ga_put(text, text), tests.ga_put_owned(text), tests.ga_sees_file(text, text),
  tests.ga_role(uuid, uuid), tests.ga_name(uuid), tests.ga_deleted_by(uuid) to anon, authenticated;

select tests.create_user('ga-coach@t.local', 'Gail Coach') as coach \gset
select tests.create_workspace('GA Coaching', :'coach') as ws \gset
select tests.create_user('ga-coach2@t.local', 'Other Coach') as coach2 \gset
select tests.create_workspace('GA Other', :'coach2') as ws2 \gset
select tests.create_user('ga-priya@t.local', 'Priya Admin') as priya \gset
select tests.create_user('ga-marco@t.local', 'Marco Member') as marco \gset
select tests.create_user('ga-nina@t.local', 'Nina Member') as nina \gset
select tests.create_user('ga-zed@t.local', 'Zed Elsewhere') as zed \gset
select tests.create_user('ga-lee@t.local', 'Lee Other') as lee \gset
select tests.add_client(:'ws', :'priya');
select tests.add_client(:'ws', :'marco');
select tests.add_client(:'ws', :'nina');
select tests.add_client(:'ws', :'zed');
select tests.add_client(:'ws2', :'lee');

select tests.act_as(:'coach');
select public.create_group_chat(:'ws', 'Morning crew', array[:'priya', :'marco', :'nina']::uuid[]) as grp \gset
select public.create_group_chat(:'ws', 'Evening crew', array[:'priya', :'zed']::uuid[]) as grp_b \gset
select public.create_group_chat(:'ws', 'Old crew', array[:'priya', :'marco']::uuid[]) as grp_c \gset
select public.set_group_admin(:'grp_c', :'priya', true);
reset role;
select tests.act_as(:'coach2');
select public.create_group_chat(:'ws2', 'Far group', array[:'lee']::uuid[]) as grp2 \gset
reset role;

-- Fixtures as the database owner, with no signed-in user.
select set_config('request.jwt.claims', '', true);
insert into public.group_messages (group_id, sender_id, body) values (:'grp', :'marco', 'Buy cheap supplements')
  returning id as m_marco \gset
insert into public.group_messages (group_id, sender_id, body) values (:'grp', :'coach', 'Good work, everyone')
  returning id as m_coach \gset
insert into public.group_messages (group_id, sender_id, body) values (:'grp_b', :'zed', 'Evening hello')
  returning id as m_other_group \gset
insert into public.group_messages (group_id, sender_id, body) values (:'grp2', :'lee', 'Far hello')
  returning id as m_other_ws \gset
insert into public.group_messages (group_id, sender_id, body) values (:'grp_c', :'marco', 'Old hello')
  returning id as m_archived \gset

-- Profile pictures in the avatars bucket ({user}/...), put there as the database owner.
insert into storage.objects (bucket_id, name) values
  ('avatars', :'marco' || '/avatar.webp'), ('avatars', :'marco' || '/avatar-thumb.webp'), ('avatars', :'marco' || '/other.webp'),
  ('avatars', :'zed' || '/avatar.webp'), ('avatars', :'lee' || '/avatar.webp');
update public.profiles set avatar_path = id::text || '/avatar.webp' where id in (:'marco', :'zed', :'lee');

-- Priya has been in the morning group for 10 days and wrote there 3 days ago. A staff coach wrote there, then left.
update public.group_chat_members set joined_at = now() - interval '10 days' where group_id = :'grp' and user_id = :'priya';
insert into public.group_messages (group_id, sender_id, body, created_at)
  values (:'grp', :'priya', 'See you Friday', now() - interval '3 days') returning id as m_priya_old \gset
select tests.create_user('ga-staff@t.local', 'Stan Staff') as staff \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws', :'staff', 'staff');
insert into public.group_messages (group_id, sender_id, body) values (:'grp', :'staff', 'Class moved to 7')
  returning id as m_staff \gset
delete from public.workspace_members where workspace_id = :'ws' and user_id = :'staff';

-- ---------- Structure ----------
select ok(not has_column_privilege('authenticated', 'public.group_chat_members', 'role', 'update'),
  'signed-in users cannot write a member''s role directly');
select ok(not has_function_privilege('anon', 'public.set_group_admin(uuid, uuid, boolean)', 'execute'),
  'anon cannot make admins');
select ok(not has_function_privilege('anon', 'public.my_group_people()', 'execute'), 'anon cannot list group people');
select ok((select provolatile = 'v' and prosrc like '%pg_advisory_xact_lock%' from pg_proc
  where oid = 'public.can_upload_group_icon(text)'::regprocedure), 'group picture uploads are checked one at a time');

-- ---------- Making and removing admins: coach only ----------
select tests.act_as(:'priya');
select is(tests.ga_err(format('select public.set_group_admin(%L, %L, true)', :'grp', :'priya')), '42501:',
  'a member cannot make herself an admin');
reset role;
select tests.act_as(:'coach2');
select is(tests.ga_err(format('select public.set_group_admin(%L, %L, true)', :'grp', :'priya')), '42501:',
  'another workspace''s coach cannot make an admin');
reset role;
select tests.act_as(:'coach');
select is(tests.ga_err(format('select public.set_group_admin(%L, %L, true)', :'grp', :'zed')), '22023:not_a_member',
  'only a current member of the group can be an admin');
select is(tests.ga_err(format('select public.set_group_admin(%L, %L, true)', :'grp', :'coach')), '22023:not_a_member',
  'a coach is not made an admin');
select is(tests.ga_err(format('select public.set_group_admin(%L, %L, true)', :'grp', :'priya')), 'ok',
  'the coach makes Priya an admin');
reset role;
select is(tests.ga_role(:'grp', :'priya'), 'admin', 'Priya is an admin of the morning group');
select is(tests.ga_role(:'grp_b', :'priya'), 'client', 'but not of the evening group');

select tests.act_as(:'priya');
select is(tests.ga_err(format('select public.set_group_admin(%L, %L, true)', :'grp', :'marco')), '42501:',
  'an admin cannot make other admins');
select is(tests.ga_err(format($q$update public.group_chat_members set role = 'admin' where group_id = %L and user_id = %L$q$,
  :'grp_b', :'priya')), '42501:', 'writing the members table directly is refused');
reset role;
select is(tests.ga_role(:'grp_b', :'priya'), 'client', 'nor make herself an admin by writing the table');

select tests.act_as(:'nina');
select is((select role from public.group_member_profiles(:'grp') where user_id = :'priya'), 'admin',
  'every member sees who is an admin');
select is((select role from public.group_member_profiles(:'grp') where user_id = :'nina'), 'client',
  'and that ordinary members are not');
reset role;

-- ---------- Name ----------
select tests.act_as(:'priya');
select is(tests.ga_err(format('select public.rename_group_chat(%L, %L)', :'grp', 'Sunrise crew')), 'ok',
  'the admin renames her group');
select is(tests.ga_err(format('select public.rename_group_chat(%L, %L)', :'grp', '  ')), '22023:bad_name',
  'with the same name rules as the coach');
select is(tests.ga_err(format('select public.rename_group_chat(%L, %L)', :'grp_b', 'Mine now')), '42501:',
  'but not a group where she is only a member');
select is(tests.ga_err(format('select public.rename_group_chat(%L, %L)', :'grp2', 'Mine now')), '42501:',
  'nor another workspace''s group');
reset role;
select is(tests.ga_name(:'grp'), 'Sunrise crew', 'the new name is stored');
select tests.act_as(:'marco');
select is(tests.ga_err(format('select public.rename_group_chat(%L, %L)', :'grp', 'Marco crew')), '42501:',
  'an ordinary member cannot rename');
reset role;
select tests.act_as(:'lee');
select is(tests.ga_err(format('select public.rename_group_chat(%L, %L)', :'grp', 'Lee crew')), '42501:',
  'nor a client of another workspace');
reset role;

-- ---------- Picture ----------
select gen_random_uuid() as f1 \gset
select :'ws' || '/' || :'grp' || '/' || :'f1' || '.webp' as icon \gset
select :'ws' || '/' || :'grp_b' || '/' || gen_random_uuid() || '.webp' as icon_b \gset
select tests.act_as(:'priya');
select is(tests.ga_put('group-chat-icons', :'icon'), 'ok', 'the admin uploads a picture into her group''s folder');
select is(tests.ga_put('group-chat-icons', :'ws' || '/' || :'grp' || '/' || :'f1' || '-thumb.webp'), 'ok',
  'and its thumbnail');
select is(tests.ga_put('group-chat-icons', :'icon_b'), '42501:', 'but not into a group where she is only a member');
select is(tests.ga_put('group-chat-icons', :'ws2' || '/' || :'grp2' || '/' || gen_random_uuid() || '.webp'), '42501:',
  'nor another workspace''s group');
select is(tests.ga_err(format('select public.set_group_chat_icon(%L, %L)', :'grp', :'icon')), 'ok',
  'the admin sets the group picture');
select is(tests.ga_err(format('select public.set_group_chat_icon(%L, null)', :'grp')), 'ok', 'and removes it');
select is(tests.ga_err(format('select public.set_group_chat_icon(%L, null)', :'grp_b')), '42501:',
  'but not in a group where she is only a member');
reset role;
select tests.act_as(:'marco');
select is(tests.ga_put('group-chat-icons', :'ws' || '/' || :'grp' || '/' || gen_random_uuid() || '.webp'), '42501:',
  'an ordinary member cannot upload a group picture');
select is(tests.ga_err(format('select public.set_group_chat_icon(%L, %L)', :'grp', :'icon')), '42501:',
  'nor set one');
reset role;
select tests.act_as(:'priya');
select is((select array_agg(distinct tests.ga_put_owned(:'ws' || '/' || :'grp' || '/' || gen_random_uuid() || '.webp'))
           from generate_series(1, 6)), array['ok'], 'an admin uploads up to 6 picture files a day');
select is(tests.ga_put_owned(:'ws' || '/' || :'grp' || '/' || gen_random_uuid() || '.webp'), '54000:too_many_files',
  'then her own daily limit stops her');
reset role;
select tests.act_as(:'coach');
select is(tests.ga_put('group-chat-icons', :'ws' || '/' || :'grp' || '/' || gen_random_uuid() || '.webp'), 'ok',
  'so the coach can still change the picture that day');
reset role;

-- ---------- Removing messages ----------
select tests.act_as(:'marco');
select is(tests.ga_err(format('select public.remove_group_message(%L)', :'m_coach')), '42501:',
  'an ordinary member cannot remove messages');
reset role;
select tests.act_as(:'priya');
select is(tests.ga_err(format('select public.remove_group_message(%L)', :'m_coach')), '42501:',
  'an admin cannot remove the coach''s message');
select is(tests.ga_err(format('select public.remove_group_message(%L)', :'m_other_group')), '42501:',
  'nor a message in a group where she is only a member');
select is(tests.ga_err(format('select public.remove_group_message(%L)', :'m_other_ws')), '42501:',
  'nor another workspace''s message');
select is(tests.ga_err(format('select public.remove_group_message(%L)', :'m_priya_old')), '42501:',
  'an admin''s own messages follow the normal delete rules');
select is(tests.ga_err(format('select public.remove_group_message(%L)', :'m_staff')), '42501:',
  'nor a message from someone who coached the workspace');
select is(tests.ga_err(format('select public.remove_group_message(%L)', :'m_marco')), 'ok',
  'the admin removes a member''s message');
reset role;
select is(tests.ga_deleted_by(:'m_marco'), :'priya'::uuid, 'it is removed, by her');
select is(tests.ga_deleted_by(:'m_coach'), null, 'the coach''s message stays');

-- ---------- Profile pictures ----------
select tests.act_as(:'nina');
select ok(tests.ga_sees_file('avatars', :'marco' || '/avatar.webp'), 'a member reads the picture of someone in her group');
select ok(tests.ga_sees_file('avatars', :'marco' || '/avatar-thumb.webp'), 'and its thumbnail');
select ok(not tests.ga_sees_file('avatars', :'marco' || '/other.webp'), 'only the current picture and its thumbnail');
select ok(not tests.ga_sees_file('avatars', :'zed' || '/avatar.webp'), 'not of a client who shares no group with her');
select ok(not tests.ga_sees_file('avatars', :'lee' || '/avatar.webp'), 'nor of another workspace''s client');
select ok(:'marco'::uuid = any (public.my_group_people()) and not (:'zed'::uuid = any (public.my_group_people())),
  'my_group_people lists only people in her current groups');
reset role;
select tests.act_as(:'lee');
select ok(not tests.ga_sees_file('avatars', :'marco' || '/avatar.webp'), 'a client of another workspace reads none');
reset role;
select tests.act_as(:'coach2');
select ok(not tests.ga_sees_file('avatars', :'marco' || '/avatar.webp'), 'nor does another workspace''s coach');
reset role;

-- ---------- An archived group has no admins ----------
select tests.act_as(:'coach');
select public.archive_group_chat(:'grp_c');
reset role;
select tests.act_as(:'priya');
select is(tests.ga_err(format('select public.rename_group_chat(%L, %L)', :'grp_c', 'Revived')), '42501:',
  'an admin cannot rename an archived group');
select is(tests.ga_err(format('select public.set_group_chat_icon(%L, null)', :'grp_c')), '42501:',
  'nor change its picture');
select is(tests.ga_put('group-chat-icons', :'ws' || '/' || :'grp_c' || '/' || gen_random_uuid() || '.webp'), '42501:',
  'nor upload one');
select is(tests.ga_err(format('select public.remove_group_message(%L)', :'m_archived')), '42501:',
  'nor remove its messages');
reset role;

-- ---------- An ex-admin, and an admin who leaves ----------
select tests.act_as(:'coach');
select public.set_group_admin(:'grp', :'marco', true);
select public.set_group_admin(:'grp', :'marco', false);
select public.set_group_admin(:'grp_b', :'zed', true);
reset role;
select is(tests.ga_role(:'grp', :'marco'), 'client', 'the coach takes the admin role back');
select tests.act_as(:'marco');
select is(tests.ga_err(format('select public.rename_group_chat(%L, %L)', :'grp', 'Marco crew')), '42501:',
  'an ex-admin cannot rename');
reset role;
select tests.act_as(:'zed');
select public.leave_group_chat(:'grp_b');
select is(tests.ga_err(format('select public.rename_group_chat(%L, %L)', :'grp_b', 'Zed crew')), '42501:',
  'an admin who left cannot rename');
reset role;
select is(tests.ga_role(:'grp_b', :'zed'), 'client', 'leaving ends the admin role');

-- ---------- A removed member loses everything ----------
select tests.act_as(:'coach');
select public.remove_group_member(:'grp', :'priya');
select public.remove_group_member(:'grp', :'nina');
reset role;
select is(tests.ga_role(:'grp', :'priya'), 'client', 'removing an admin from the group ends her admin role');
select tests.act_as(:'priya');
select is(tests.ga_err(format('select public.rename_group_chat(%L, %L)', :'grp', 'Still mine')), '42501:',
  'a removed admin cannot rename');
reset role;
select tests.act_as(:'nina');
select ok(not tests.ga_sees_file('avatars', :'marco' || '/avatar.webp'),
  'a removed member no longer reads the group''s pictures');
reset role;
select tests.act_as(:'coach');
select public.add_group_members(:'grp', array[:'priya']::uuid[]);
reset role;
select is(tests.ga_role(:'grp', :'priya'), 'client', 'added back, she is an ordinary member');

select * from finish();
rollback;
