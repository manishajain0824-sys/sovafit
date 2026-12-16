begin;
select plan(31);

-- Group chat icon (migration 20261216100000): only a coach of the group's workspace uploads or sets it; the group's
-- members and coaches read it; nobody else (other workspace, non-member client, anon) reads or writes it.

create function tests.gi_err(p_sql text) returns text language plpgsql as $$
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
create function tests.gi_put(p_name text) returns text language sql as $$
  select tests.gi_err(format($q$insert into storage.objects (bucket_id, name) values ('group-chat-icons', %L)$q$, p_name));
$$;
create function tests.gi_files() returns int language sql as $$
  select count(*)::int from storage.objects where bucket_id = 'group-chat-icons' $$;
create function tests.gi_icon(p_group uuid) returns text language sql as $$
  select icon_path from public.group_chats where id = p_group $$;
grant execute on function tests.gi_err(text), tests.gi_put(text), tests.gi_files(), tests.gi_icon(uuid) to anon, authenticated;

select tests.create_user('gi-coach@t.local', 'Gina Coach') as coach \gset
select tests.create_workspace('GI Coaching', :'coach') as ws \gset
select tests.create_user('gi-coach2@t.local', 'Other Coach') as coach2 \gset
select tests.create_workspace('GI Other', :'coach2') as ws2 \gset
select tests.create_user('gi-sam@t.local', 'Sam Lee') as sam \gset
select tests.create_user('gi-ana@t.local', 'Ana Ruiz') as ana \gset
select tests.create_user('gi-lee@t.local', 'Lee Other') as lee \gset
select tests.add_client(:'ws', :'sam');
select tests.add_client(:'ws', :'ana');
select tests.add_client(:'ws2', :'lee');

select tests.act_as(:'coach');
select public.create_group_chat(:'ws', 'Runners', array[:'sam']::uuid[]) as grp \gset
reset role;
select tests.act_as(:'coach2');
select public.create_group_chat(:'ws2', 'Other group', array[:'lee']::uuid[]) as grp2 \gset
reset role;

select gen_random_uuid() as f1 \gset
select :'ws' || '/' || :'grp' || '/' || :'f1' || '.webp' as icon \gset
select :'ws' || '/' || :'grp' || '/' || :'f1' || '-thumb.webp' as thumb \gset

-- Structure
select is((select public from storage.buckets where id = 'group-chat-icons'), false, 'the icon bucket is private');
select is((select file_size_limit from storage.buckets where id = 'group-chat-icons'), 1048576::bigint, 'icons are at most 1 MB');
select is((select allowed_mime_types from storage.buckets where id = 'group-chat-icons'),
  array['image/webp', 'image/jpeg'], 'only WebP or JPEG (no video, GIF or audio)');
select ok(not has_column_privilege('authenticated', 'public.group_chats', 'icon_path', 'update'),
  'signed-in users cannot write icon_path directly');
select ok(not has_function_privilege('anon', 'public.set_group_chat_icon(uuid, text)', 'execute'), 'anon cannot set an icon');
select ok(not has_function_privilege('authenticated', 'public.group_icon_files_to_prune(integer)', 'execute')
  and has_function_privilege('service_role', 'public.group_icon_files_to_prune(integer)', 'execute'),
  'only the service role lists icons to prune');

-- Upload (storage insert)
select tests.act_as(:'coach');
select is(tests.gi_put(:'icon'), 'ok', 'the coach uploads an icon into the group folder');
select is(tests.gi_put(:'thumb'), 'ok', 'and its thumbnail');
select is(tests.gi_put(:'ws2' || '/' || :'grp' || '/' || gen_random_uuid() || '.webp'), '42501:', 'not under another workspace');
select is(tests.gi_put(:'ws' || '/' || :'grp2' || '/' || gen_random_uuid() || '.webp'), '42501:', 'not into another workspace''s group');
select is(tests.gi_put(:'ws' || '/' || :'grp' || '/icon.png'), '42501:', 'only uuid webp/jpg names');
reset role;
select tests.act_as(:'sam');
select is(tests.gi_put(:'ws' || '/' || :'grp' || '/' || gen_random_uuid() || '.webp'), '42501:', 'a member client cannot upload an icon');
reset role;
select tests.act_as(:'ana');
select is(tests.gi_put(:'ws' || '/' || :'grp' || '/' || gen_random_uuid() || '.webp'), '42501:', 'nor a client outside the group');
reset role;
select tests.act_as(:'coach2');
select is(tests.gi_put(:'ws' || '/' || :'grp' || '/' || gen_random_uuid() || '.webp'), '42501:', 'nor another workspace''s coach');
reset role;
set local role anon;
select is(tests.gi_put(:'ws' || '/' || :'grp' || '/' || gen_random_uuid() || '.webp'), '42501:', 'nor anon');
reset role;

-- Set / remove (RPC)
select tests.act_as(:'sam');
select is(tests.gi_err(format('select public.set_group_chat_icon(%L, %L)', :'grp', :'icon')), '42501:', 'a client cannot set the icon');
reset role;
select tests.act_as(:'coach2');
select is(tests.gi_err(format('select public.set_group_chat_icon(%L, %L)', :'grp', :'icon')), '42501:',
  'another workspace''s coach cannot set it');
reset role;
select tests.act_as(:'coach');
select is(tests.gi_err(format('select public.set_group_chat_icon(%L, %L)', :'grp', :'thumb')), '22023:bad_icon',
  'a thumbnail cannot be the icon');
select is(tests.gi_err(format('select public.set_group_chat_icon(%L, %L)', :'grp', :'ws' || '/' || :'grp' || '/' || gen_random_uuid() || '.webp')),
  '22023:bad_icon', 'the file must exist');
select is(tests.gi_err(format('select public.set_group_chat_icon(%L, %L)', :'grp', :'icon')), 'ok', 'the coach sets the icon');
select is(tests.gi_icon(:'grp'), :'icon', 'it is stored');
reset role;

-- Read
select tests.act_as(:'sam');
select is(tests.gi_icon(:'grp'), :'icon', 'a member sees the icon path');
select is(tests.gi_files(), 2, 'and reads the icon and thumbnail files');
reset role;
select tests.act_as(:'ana');
select is(tests.gi_files(), 0, 'a client outside the group reads no icon files');
reset role;
select tests.act_as(:'lee');
select is(tests.gi_files(), 0, 'nor a client of another workspace');
reset role;

select tests.act_as(:'coach2');
select is(tests.gi_files(), 0, 'another workspace''s coach cannot read the icon files');
reset role;

-- A removed member loses the icon files at once
select tests.act_as(:'coach');
select public.remove_group_member(:'grp', :'sam');
reset role;
select tests.act_as(:'sam');
select is(tests.gi_files(), 0, 'a removed member cannot read the icon files');
reset role;

-- Remove and prune
select tests.act_as(:'coach');
select public.set_group_chat_icon(:'grp', null);
select is(tests.gi_icon(:'grp'), null, 'the coach removes the icon');
reset role;
update storage.objects set created_at = now() - interval '2 days' where bucket_id = 'group-chat-icons';
set local role service_role;
select is((select count(*)::int from public.group_icon_files_to_prune(1000) x where x like :'ws' || '/%'), 2,
  'a removed icon and its thumbnail are listed for the prune');
reset role;
select tests.act_as(:'coach');
select public.set_group_chat_icon(:'grp', :'icon');
reset role;
set local role service_role;
select is((select count(*)::int from public.group_icon_files_to_prune(1000) x where x like :'ws' || '/%'), 0,
  'the current icon and its thumbnail are never listed');
select is((select count(*)::int from public.admin_coach_delete_files(:'ws') where bucket_id = 'group-chat-icons'), 2,
  'a deleted workspace''s icon files are listed for removal');
reset role;

select * from finish();
rollback;
