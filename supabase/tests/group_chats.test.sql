begin;
select plan(176);

-- Group chats (spec ~/sovafit-ops plans group-chat-stage1 §2-6, §8; migrations 20261214800100..800300). A coach's
-- groups of their own clients: only the workspace's coaches (with two-step) and the group's current client members
-- see a group; a removed member loses it at once and a re-added one starts afresh; blocks hide messages and pushes.

-- 'ok', or '<sqlstate>:<hint>' of the error the statement raised (run as the current role).
create function tests.gc_err(p_sql text) returns text language plpgsql as $$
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
-- What the current role sees.
create function tests.gc_groups() returns int language sql as $$ select count(*)::int from public.group_chats $$;
create function tests.gc_msgs(p_group uuid) returns int language sql as $$
  select count(*)::int from public.group_messages where group_id = p_group $$;
create function tests.gc_put(p_name text) returns text language sql as $$
  select tests.gc_err(format($q$insert into storage.objects (bucket_id, name) values ('group-chat-images', %L)$q$, p_name));
$$;
create function tests.gc_files() returns int language sql as $$
  select count(*)::int from storage.objects where bucket_id = 'group-chat-images' $$;
create function tests.gc_post(p_group uuid, p_body text, p_paths text[] default '{}') returns text language sql as $$
  select tests.gc_err(format('insert into public.group_messages (group_id, body, image_paths) values (%L, %L, %L)',
    p_group, p_body, p_paths));
$$;
grant execute on function tests.gc_err(text), tests.gc_groups(), tests.gc_msgs(uuid), tests.gc_put(text),
  tests.gc_files(), tests.gc_post(uuid, text, text[]) to anon, authenticated;

-- Fixtures (as postgres): coach (ws) with clients Sam, Kim, Ana; Coach 2 (ws2) with client Lee.
select tests.create_user('gc-coach@t.local', 'Gina Coach') as coach \gset
select tests.create_workspace('GC Coaching', :'coach') as ws \gset
select tests.create_user('gc-coach2@t.local', 'Other Coach') as coach2 \gset
select tests.create_workspace('GC Other', :'coach2') as ws2 \gset
select tests.create_user('gc-sam@t.local', 'Sam Lee') as sam \gset
select tests.create_user('gc-kim@t.local', 'Kim Park') as kim \gset
select tests.create_user('gc-ana@t.local', 'Ana Ruiz') as ana \gset
select tests.create_user('gc-lee@t.local', 'Lee Other') as lee \gset
select tests.add_client(:'ws', :'sam');
select tests.add_client(:'ws', :'kim');
select tests.add_client(:'ws', :'ana');
select tests.add_client(:'ws2', :'lee');
update public.profiles set avatar_path = :'sam' || '/a.webp', bio = 'Secret bio' where id = :'sam';

-- ---------- Privileges and structure ----------
select ok(not has_table_privilege('anon', t, 'select'), 'anon cannot read ' || t)
from unnest(array['public.group_chats', 'public.group_chat_members', 'public.group_chat_reads', 'public.group_messages',
  'public.chat_reports']) t;
select ok(not has_table_privilege('authenticated', t, 'insert,update,delete'), 'signed-in users only read ' || t)
from unnest(array['public.group_chats', 'public.group_chat_members', 'public.group_chat_reads', 'public.chat_reports']) t;
select ok(not has_table_privilege('authenticated', 'public.group_messages', 'update,delete')
  and not has_any_column_privilege('authenticated', 'public.group_messages', 'update'), 'group messages cannot be edited or deleted');
select ok(not has_column_privilege('authenticated', 'public.group_messages', c, 'insert'), c || ' is not insertable')
from unnest(array['sender_id', 'workspace_id', 'created_at', 'deleted_at', 'deleted_by', 'images_expired_at',
  'mentions', 'id']) c;
select ok((select bool_and(c.relrowsecurity) from pg_class c where c.oid in ('public.group_chats'::regclass,
  'public.group_chat_members'::regclass, 'public.group_chat_reads'::regclass, 'public.group_messages'::regclass,
  'public.chat_reports'::regclass, 'public.broadcasts'::regclass, 'public.broadcast_messages'::regclass)),
  'row level security is on for every new table');
select ok(not has_function_privilege('anon', f, 'execute'), 'anon cannot call ' || f)
from unnest(array['public.create_group_chat(uuid, text, uuid[])', 'public.add_group_members(uuid, uuid[])',
  'public.remove_group_member(uuid, uuid)', 'public.leave_group_chat(uuid)', 'public.set_group_mute(uuid, timestamptz)',
  'public.mark_group_read(uuid)', 'public.group_unread_counts()', 'public.group_member_profiles(uuid)',
  'public.rename_group_chat(uuid, text)', 'public.archive_group_chat(uuid)', 'public.remove_group_message(uuid)',
  'public.report_group_message(uuid, text, text)', 'public.resolve_chat_report(uuid, text)',
  'public.group_photo_files_to_prune(integer)']) f;
select ok(not has_function_privilege('authenticated', 'public.group_photo_files_to_prune(integer)', 'execute')
  and has_function_privilege('service_role', 'public.group_photo_files_to_prune(integer)', 'execute'),
  'only the service role lists photos to prune');
select is((select public from storage.buckets where id = 'group-chat-images'), false, 'the photo bucket is private');
select is((select file_size_limit from storage.buckets where id = 'group-chat-images'), 1048576::bigint,
  'photos are at most 1 MB (compressed on the phone)');

-- ---------- Creating ----------
select tests.act_as(:'coach');
select public.create_group_chat(:'ws', ' Runners ', array[:'sam', :'kim']::uuid[]) as grp \gset
select is((select name from public.group_chats where id = :'grp'), 'Runners', 'the coach creates a group (name trimmed)');
select is((select count(*)::int from public.group_chat_members where group_id = :'grp'), 2, 'with Sam and Kim');
select is(tests.gc_err(format('select public.create_group_chat(%L, %L, array[%L]::uuid[])', :'ws', 'X', :'lee')),
  '22023:not_a_client', 'another coach''s client cannot be added');
select is(tests.gc_err(format('select public.create_group_chat(%L, %L, array[%L]::uuid[])', :'ws', 'X', :'coach')),
  '22023:not_a_client', 'a coach cannot be added as a member');
select is(tests.gc_err(format('select public.create_group_chat(%L, %L)', :'ws', '   ')), '22023:bad_name', 'a name is needed');
select is(tests.gc_err(format('select public.create_group_chat(%L, %L)', :'ws', repeat('x', 61))), '22023:bad_name',
  'names are at most 60 characters');
select is(tests.gc_err(format('select public.create_group_chat(%L, %L)', :'ws2', 'Mine')), '42501:',
  'a coach cannot create a group in another workspace');
reset role;
select tests.act_as(:'sam');
select is(tests.gc_err(format('select public.create_group_chat(%L, %L)', :'ws', 'Mine')), '42501:', 'a client cannot create a group');
select is(tests.gc_err(format('select public.rename_group_chat(%L, %L)', :'grp', 'Mine')), '42501:', 'a client cannot rename');
select is(tests.gc_err(format('select public.add_group_members(%L, array[%L]::uuid[])', :'grp', :'ana')), '42501:',
  'a client cannot add members');
select is(tests.gc_err(format('select public.remove_group_member(%L, %L)', :'grp', :'kim')), '42501:',
  'a client cannot remove members');
select is(tests.gc_err(format('select public.archive_group_chat(%L)', :'grp')), '42501:', 'a client cannot archive');
reset role;
select tests.act_as(:'coach2');
select is(tests.gc_err(format('select public.add_group_members(%L, array[%L]::uuid[])', :'grp', :'lee')), '42501:',
  'another coach cannot add to the group');
select is(tests.gc_err(format('select public.rename_group_chat(%L, %L)', :'grp', 'Mine')), '42501:', 'or rename it');
select is(tests.gc_err(format('select public.remove_group_message(%L)', gen_random_uuid())), '42501:',
  'or remove messages');
reset role;

-- ---------- Posting and reading ----------
select tests.act_as(:'sam');
select is(tests.gc_post(:'grp', 'Hello group'), 'ok', 'a member posts');
select is(tests.gc_err(format('insert into public.group_messages (group_id, body, sender_id) values (%L, %L, %L)',
  :'grp', 'As Kim', :'kim')), '42501:', 'a member cannot post as someone else');
select is(tests.gc_post(:'grp', 'Photo', array[:'ws' || '/' || :'grp' || '/' || :'kim' || '/' || gen_random_uuid() || '.webp']),
  '23514:', 'photos must be in the sender''s own folder of the group');
select is(tests.gc_post(:'grp', 'Photo', array[:'ws' || '/' || :'grp' || '/' || :'sam' || '/' || gen_random_uuid() || '-thumb.webp']),
  '23514:', 'a message lists full photos, not thumbnails');
select is(tests.gc_post(:'grp', 'Photos', array[
  :'ws' || '/' || :'grp' || '/' || :'sam' || '/' || gen_random_uuid() || '.webp',
  :'ws' || '/' || :'grp' || '/' || :'sam' || '/' || gen_random_uuid() || '.webp',
  :'ws' || '/' || :'grp' || '/' || :'sam' || '/' || gen_random_uuid() || '.webp']), '23514:', 'at most 2 photos a message');
select is(tests.gc_post(:'grp', '   '), '23514:', 'an empty message is refused');
select is(tests.gc_msgs(:'grp'), 1, 'Sam sees the message');
select is((select count(*)::int from public.group_chat_members), 1, 'a client sees only their own membership row');
reset role;
select tests.act_as(:'kim');
select is(tests.gc_msgs(:'grp'), 1, 'Kim (a member) sees it');
select is(tests.gc_groups(), 1, 'Kim sees the group');
reset role;
select tests.act_as(:'ana');
select is(tests.gc_groups(), 0, 'Ana (same coach, not a member) sees no group');
select is(tests.gc_msgs(:'grp'), 0, 'nor its messages');
select is(tests.gc_post(:'grp', 'Let me in'), '42501:', 'Ana cannot post');
select is((select count(*)::int from public.group_member_profiles(:'grp')), 0, 'Ana cannot list the members');
select is(tests.gc_err(format('select public.mark_group_read(%L)', :'grp')), '42501:', 'nor mark it read');
select is((select count(*)::int from public.group_unread_counts()), 0, 'Ana has no unread counts');
select is(tests.gc_err(format('select public.leave_group_chat(%L)', :'grp')), '42501:', 'Ana cannot leave a group she is not in');
reset role;
select tests.act_as(:'lee');
select is(tests.gc_groups() + tests.gc_msgs(:'grp'), 0, 'Lee (another workspace) sees nothing');
select is(tests.gc_post(:'grp', 'Hi'), '42501:', 'Lee cannot post');
select is(tests.gc_err(format('select public.set_group_mute(%L, %L)', :'grp', 'infinity')), '42501:', 'nor mute it');
reset role;
select tests.act_as(:'coach2');
select is(tests.gc_groups() + tests.gc_msgs(:'grp'), 0, 'another coach sees nothing');
select is((select count(*)::int from public.group_chat_members where group_id = :'grp'), 0, 'nor the members');
select is(tests.gc_post(:'grp', 'Hi'), '42501:', 'and cannot post');
reset role;
select tests.act_as(:'coach');
select is(tests.gc_post(:'grp', 'Coach here'), 'ok', 'the coach posts without being a member row');
select is(tests.gc_msgs(:'grp'), 2, 'the coach sees every message');
reset role;
-- A coach without two-step for this session sees nothing (coach_two_step).
select tests.act_as_session(:'coach', gen_random_uuid());
select is(tests.gc_groups() + tests.gc_msgs(:'grp'), 0, 'a coach session without two-step sees no group or message');
reset role;

-- Members and their profiles: first name and photo only.
select tests.act_as(:'kim');
select results_eq(format('select display_name, role from public.group_member_profiles(%L)', :'grp'),
  $$values ('Gina'::text, 'coach'::text), ('Kim', 'client'), ('Sam', 'client')$$,
  'members see the coach and current members, first names only');
select is((select avatar_path from public.group_member_profiles(:'grp') where user_id = :'sam'), :'sam' || '/a.webp',
  'with their photo path');
reset role;
select is((select proargnames from pg_proc where oid = 'public.group_member_profiles(uuid)'::regprocedure),
  array['p_group_id', 'user_id', 'display_name', 'avatar_path', 'role'], 'member profiles return no email, phone or bio');

-- ---------- Pushes ----------
select is((select count(*)::int from public.push_outbox where type = 'group_message' and user_id = :'kim'), 1,
  'Kim gets one (grouped) push for the new messages');
select is((select count(*)::int from public.push_outbox where type = 'group_message' and user_id = :'sam'), 1,
  'Sam gets one for the coach''s message, none for his own');
select is((select count(*)::int from public.push_outbox where type = 'group_message' and user_id in (:'ana', :'lee', :'coach')), 0,
  'non-members and the coach get none');
select is((select array_agg(k order by k) from public.push_outbox o, jsonb_object_keys(o.data) k
           where o.type = 'group_message' and o.user_id = :'kim'), array['groupId', 'groupName'],
  'the push carries the group id and name only (no message text, no sender)');
select is((select group_key from public.push_outbox where type = 'group_message' and user_id = :'kim'),
  'group_message:' || :'grp', 'grouped per group');

-- Mute: Kim mutes; her unsent push goes and new messages don't push her.
select tests.act_as(:'kim');
select is(tests.gc_err(format('select public.set_group_mute(%L, %L)', :'grp', now() - interval '1 minute')), '22023:',
  'a mute must end in the future');
select is(tests.gc_err(format('select public.set_group_mute(%L, %L)', :'grp', 'infinity')), 'ok', 'Kim mutes the group');
reset role;
select is((select count(*)::int from public.push_outbox where type = 'group_message' and user_id = :'kim'), 0,
  'muting drops Kim''s unsent group push');
select tests.act_as(:'sam');
select is(tests.gc_post(:'grp', 'While muted'), 'ok', 'Sam posts again');
reset role;
select is((select count(*)::int from public.push_outbox where type = 'group_message' and user_id = :'kim'), 0,
  'a muted member gets no push');
select tests.act_as(:'kim');
select is(tests.gc_err(format('select public.set_group_mute(%L, null)', :'grp')), 'ok', 'Kim unmutes');
reset role;

-- ---------- Blocks ----------
insert into public.community_blocks (workspace_id, blocker_id, blocked_id) values (:'ws', :'kim', :'sam');
select tests.act_as(:'sam');
select is(tests.gc_post(:'grp', 'Blocked one'), 'ok', 'Sam posts after Kim blocked him');
reset role;
select is((select count(*)::int from public.push_outbox where type = 'group_message' and user_id = :'kim'), 0,
  'no push to someone who blocked the sender');
select tests.act_as(:'kim');
select is((select count(*)::int from public.group_messages where group_id = :'grp' and sender_id = :'sam'), 0,
  'Kim no longer sees Sam''s messages');
select is((select unread from public.group_unread_counts() where group_id = :'grp'), 1,
  'and they do not count as unread (only the coach''s)');
reset role;
delete from public.community_blocks where blocker_id = :'kim';

-- ---------- Unread and read marks ----------
select tests.act_as(:'kim');
select is((select unread from public.group_unread_counts() where group_id = :'grp'), 4, 'four unread for Kim');
select is(tests.gc_err(format('select public.mark_group_read(%L)', :'grp')), 'ok', 'Kim marks the group read');
reset role;
update public.group_messages set created_at = created_at - interval '1 hour' where group_id = :'grp';
update public.group_chat_reads set last_read_at = now() - interval '30 minutes' where user_id = :'kim';
select tests.act_as(:'kim');
select is((select unread from public.group_unread_counts() where group_id = :'grp'), 0, 'nothing older than the mark counts');
select is((select count(*)::int from public.group_chat_reads), 1, 'Kim sees only her own read mark');
reset role;
select tests.act_as(:'sam');
select is((select count(*)::int from public.group_chat_reads), 0, 'Sam does not see Kim''s read mark');
reset role;

-- ---------- Removing and re-adding ----------
select tests.act_as(:'coach');
select is(tests.gc_err(format('select public.remove_group_member(%L, %L)', :'grp', :'kim')), 'ok', 'the coach removes Kim');
reset role;
select tests.act_as(:'kim');
select is(tests.gc_groups() + tests.gc_msgs(:'grp'), 0, 'a removed member sees nothing at once');
select is(tests.gc_post(:'grp', 'Still here?'), '42501:', 'and cannot post');
select is((select count(*)::int from public.group_member_profiles(:'grp')), 0, 'nor list the members');
reset role;
select tests.act_as(:'coach');
select is(public.add_group_members(:'grp', array[:'kim', :'sam']::uuid[]), 1, 're-adding Kim adds one (Sam is already in)');
reset role;
select tests.act_as(:'kim');
select is(tests.gc_groups(), 1, 'Kim sees the group again');
select is(tests.gc_msgs(:'grp'), 0, 'but not the history from before she was re-added');
reset role;
select tests.act_as(:'sam');
select is(tests.gc_post(:'grp', 'Welcome back'), 'ok', 'Sam posts');
reset role;
select tests.act_as(:'kim');
select is(tests.gc_msgs(:'grp'), 1, 'Kim sees new messages');
reset role;

-- Leave.
select tests.act_as(:'sam');
select is(tests.gc_err(format('select public.leave_group_chat(%L)', :'grp')), 'ok', 'Sam leaves');
select is(tests.gc_groups(), 0, 'and no longer sees the group');
reset role;
select is((select removed_by from public.group_chat_members where group_id = :'grp' and user_id = :'sam'), :'sam'::uuid,
  'his membership is closed (kept for history)');

-- ---------- Photos (storage) ----------
select gen_random_uuid() as f1 \gset
select :'ws' || '/' || :'grp' || '/' || :'kim' || '/' || :'f1' || '.webp' as kim_file \gset
select :'ws' || '/' || :'grp' || '/' || :'kim' || '/' || :'f1' || '-thumb.webp' as kim_thumb \gset
select tests.act_as(:'kim');
select is(tests.gc_put(:'kim_file'), 'ok', 'a member uploads into her own folder of the group');
select is(tests.gc_put(:'kim_thumb'), 'ok', 'and its thumbnail');
select is(tests.gc_put(:'ws' || '/' || :'grp' || '/' || :'coach' || '/' || gen_random_uuid() || '.webp'), '42501:',
  'not into someone else''s folder');
select is(tests.gc_put(:'ws2' || '/' || :'grp' || '/' || :'kim' || '/' || gen_random_uuid() || '.webp'), '42501:',
  'not under another workspace');
select is(tests.gc_put(:'ws' || '/' || :'grp' || '/' || :'kim' || '/photo.png'), '42501:', 'only uuid webp/jpg names');
select is(tests.gc_files(), 2, 'she sees her own unsent files');
reset role;
select tests.act_as(:'coach');
select is(tests.gc_files(), 0, 'nobody else sees a file before it is sent');
reset role;
select tests.act_as(:'kim');
select is(tests.gc_post(:'grp', '', array[:'kim_file']), 'ok', 'she sends it');
select is(tests.gc_post(:'grp', 'Again', array[:'kim_file']), '23514:', 'a photo already sent cannot be sent again');
select gen_random_uuid() as f2 \gset
select :'ws' || '/' || :'grp' || '/' || :'kim' || '/' || :'f2' || '.webp' as kim_file2 \gset
select is(tests.gc_put(:'kim_file2'), 'ok', 'she uploads another photo');
select is(tests.gc_post(:'grp', '', array[:'kim_file2', :'kim_file2']), '23514:', 'nor the same photo twice in one message');
select client_msg_id as kim_cmid from public.group_messages where image_paths = array[:'kim_file'] \gset
select is(tests.gc_err(format(
  'insert into public.group_messages (group_id, body, image_paths, client_msg_id) values (%L, %L, %L, %L) on conflict do nothing',
  :'grp', '', array[:'kim_file'], :'kim_cmid')), 'ok', 'a retry of the same send is still a quiet no-op');
select is((select count(*)::int from public.group_messages where image_paths && array[:'kim_file']), 1, 'and adds nothing');
reset role;
select tests.act_as(:'coach');
select is(tests.gc_files(), 2, 'the coach sees the photo and its thumbnail once sent');
reset role;
select tests.act_as(:'ana');
select is(tests.gc_put(:'ws' || '/' || :'grp' || '/' || :'ana' || '/' || gen_random_uuid() || '.webp'), '42501:',
  'a non-member cannot upload');
select is(tests.gc_files(), 0, 'nor see the group''s photos');
reset role;
select tests.act_as(:'sam');
select is(tests.gc_files(), 0, 'a member who left cannot see them');
reset role;
select tests.act_as(:'lee');
select is(tests.gc_files(), 0, 'nor anyone in another workspace');
reset role;

-- ---------- A paused client while the billing lock is on ----------
update public.app_config set billing_enforced = true, billing_lock_min_build = 1, ios_min_build = greatest(ios_min_build, 1);
insert into public.paused_clients (workspace_id, user_id) values (:'ws', :'kim');
select tests.act_as(:'kim');
select is(tests.gc_groups(), 0, 'a paused client sees no group');
select is(tests.gc_msgs(:'grp'), 0, 'nor its messages');
select is(tests.gc_files(), 0, 'nor its photos (not even her own)');
select isnt(tests.gc_post(:'grp', 'Paused'), 'ok', 'she cannot post');
select is(tests.gc_put(:'ws' || '/' || :'grp' || '/' || :'kim' || '/' || gen_random_uuid() || '.webp'), '42501:',
  'nor upload a photo');
select isnt(tests.gc_err(format('select public.mark_group_read(%L)', :'grp')), 'ok', 'nor mark the group read');
select is((select count(*)::int from public.group_unread_counts()), 0, 'and gets no unread counts');
reset role;
delete from public.paused_clients where user_id = :'kim';
update public.app_config set billing_enforced = false, billing_lock_min_build = null;
select tests.act_as(:'kim');
select is(tests.gc_files(), 3, 'unpaused, she sees the photos again (and her unsent one)');
reset role;

-- ---------- Reports and moderation ----------
select id as kim_photo_msg from public.group_messages where image_paths = array[:'kim_file'] \gset
-- Sam rejoins so he can report Kim's photo.
select tests.act_as(:'coach');
select public.add_group_members(:'grp', array[:'sam']::uuid[]);
reset role;
update public.group_messages set created_at = now() + interval '1 second' where id = :'kim_photo_msg';
select tests.act_as(:'sam');
select public.report_group_message(:'kim_photo_msg', 'spam', 'Not nice') as rep \gset
select is(public.report_group_message(:'kim_photo_msg', 'spam'), :'rep'::uuid, 'reporting twice returns the open report');
select is(tests.gc_err(format('select public.report_group_message(%L, %L)', :'kim_photo_msg', 'bad')), '22023:',
  'a reason from the list is needed');
select is((select count(*)::int from public.chat_reports), 0, 'the reporter cannot read his report back');
select is(tests.gc_err(format('select public.resolve_chat_report(%L, %L)', :'rep', 'removed')), '42501:',
  'a client cannot resolve reports');
reset role;
select tests.act_as(:'kim');
select is(tests.gc_err(format('select public.report_group_message(%L, %L)', :'kim_photo_msg', 'spam')), '22023:',
  'nobody reports their own message');
select is((select count(*)::int from public.chat_reports), 0, 'the reported member does not see the report');
reset role;
select tests.act_as(:'ana');
select is(tests.gc_err(format('select public.report_group_message(%L, %L)', :'kim_photo_msg', 'spam')), '42501:',
  'a non-member cannot report (nothing leaks)');
reset role;
select tests.act_as(:'coach2');
select is((select count(*)::int from public.chat_reports), 0, 'another coach sees no report');
select is(tests.gc_err(format('select public.resolve_chat_report(%L, %L)', :'rep', 'kept')), '42501:',
  'nor resolves it');
reset role;
select tests.act_as(:'coach');
select is((select target_body || '/' || target_image_count from public.chat_reports where id = :'rep'), '/1',
  'the coach sees the report with what was reported');
select is(tests.gc_err(format('select public.resolve_chat_report(%L, %L)', :'rep', 'removed')), 'ok',
  'the coach removes the message');
select is((select resolution from public.chat_reports where id = :'rep'), 'removed', 'the report is closed');
select results_eq(format('select body, cardinality(image_paths), deleted_by from public.group_messages where id = %L',
  :'kim_photo_msg'), format('values (%L::text, 0, %L::uuid)', '', :'coach'), 'its text and photos are cleared');
reset role;
select tests.act_as(:'sam');
select is((select coalesce(string_agg(body || '/' || cardinality(image_paths), ','), 'none') from public.group_messages
  where id = :'kim_photo_msg'), '/0', 'members keep only its empty row (20261231100000)');
select is(tests.gc_files(), 0, 'nor its photos');
reset role;
select tests.act_as(:'kim');
select is((select count(*)::int from storage.objects where name in (:'kim_file', :'kim_thumb')), 0,
  'its sender can no longer read the removed photo');
select is(tests.gc_post(:'grp', '', array[:'kim_file']), '23514:', 'nor post it again');
reset role;
set local role service_role;
select ok((select array[:'kim_file', :'kim_thumb'] <@ array_agg(x) from public.group_photo_files_to_prune(1000) x),
  'a removed message''s photo and thumbnail are listed for the next prune');
reset role;

-- ---------- Archive ----------
select tests.act_as(:'sam');
select is(tests.gc_post(:'grp', 'Before archive'), 'ok', 'Sam posts');
reset role;
select tests.act_as(:'coach');
select is(tests.gc_err(format('select public.archive_group_chat(%L)', :'grp')), 'ok', 'the coach archives the group');
select is(tests.gc_post(:'grp', 'After'), '42501:', 'nobody can post in an archived group, not even the coach');
select is(tests.gc_err(format('select public.add_group_members(%L, array[%L]::uuid[])', :'grp', :'ana')), '22023:archived',
  'nor be added to it');
reset role;
select is((select count(*)::int from public.push_outbox where group_key = 'group_message:' || :'grp' and sent_at is null), 0,
  'archiving drops unsent group pushes');
select tests.act_as(:'sam');
select ok(tests.gc_msgs(:'grp') > 0, 'members still read an archived group');
reset role;

-- ---------- Limits ----------
-- group_full: 20 current clients at most.
select tests.act_as(:'coach');
select public.create_group_chat(:'ws', 'Big') as big \gset
reset role;
create temp table extra as
select tests.create_user('gc-x' || i || '@t.local', 'X ' || i) as id from generate_series(1, 21) i;
select tests.add_client(:'ws', id) from extra;
grant select on extra to authenticated;
select tests.act_as(:'coach');
select is(public.add_group_members(:'big', (select array_agg(id) from (select id from extra limit 20) x)), 20, '20 clients fit');
select is(tests.gc_err(format('select public.add_group_members(%L, array[%L]::uuid[])', :'big',
  (select id from extra offset 20 limit 1))), '54000:group_full', 'the 21st is refused');
reset role;

-- group_limit: 50 live groups a workspace; archived ones don't count.
insert into public.group_chats (workspace_id, name) select :'ws', 'G' || i from generate_series(1, 49) i;
select tests.act_as(:'coach');
select is(tests.gc_err(format('select public.create_group_chat(%L, %L)', :'ws', 'One more')), '54000:group_limit',
  'the 51st live group is refused');
select is(tests.gc_err(format('select public.archive_group_chat(%L)', :'big')), 'ok', 'archiving one');
select is(tests.gc_err(format('select public.create_group_chat(%L, %L)', :'ws', 'One more')), 'ok', 'frees a place');
reset role;

-- Rate limits: 10 new groups a day per coach; 20 messages a minute per person.
select tests.act_as(:'coach2');
select public.create_group_chat(:'ws2', 'R' || i, array[:'lee']::uuid[]) from generate_series(1, 10) i;
select is(tests.gc_err(format('select public.create_group_chat(%L, %L)', :'ws2', 'R11')), 'PT429:Try again tomorrow.',
  'the 11th group in a day is refused');
reset role;
select id as lee_grp from public.group_chats where workspace_id = :'ws2' and name = 'R1' \gset
select tests.act_as(:'lee');
select is((select count(*)::int from generate_series(1, 20) i where tests.gc_post(:'lee_grp', 'm' || i) = 'ok'), 20,
  '20 messages in a minute are fine');
select is(tests.gc_post(:'lee_grp', 'one too many'), 'PT429:Wait a minute and try again.',
  'the 21st message in a minute is refused');
reset role;

-- ---------- Photo expiry (90 days) ----------
select set_config('request.jwt.claims', '', true);
select :'ws2' || '/' || :'lee_grp' || '/' || :'lee' || '/' as lee_dir \gset
select :'lee_dir' || gen_random_uuid() || '.webp' as exp_file, :'lee_dir' || gen_random_uuid() || '.webp' as kept_file,
  :'lee_dir' || gen_random_uuid() || '.webp' as orphan_file, :'lee_dir' || gen_random_uuid() || '.webp' as fresh_file \gset
insert into public.group_messages (group_id, sender_id, body, image_paths, created_at)
values (:'lee_grp', :'lee', 'Old photo', array[:'exp_file'], now() - interval '91 days') returning id as old_msg \gset
-- Uploaded 120 days ago but sent 10 days ago: the message's date decides.
insert into public.group_messages (group_id, sender_id, body, image_paths, created_at)
values (:'lee_grp', :'lee', 'Late send', array[:'kept_file'], now() - interval '10 days');
select private.group_photo_expire();
select results_eq(format('select cardinality(image_paths), images_expired_at is not null, body from public.group_messages where id = %L',
  :'old_msg'), $$values (0, true, 'Old photo'::text)$$, 'photos older than 90 days are dropped; the text stays');
select is((select count(*)::int from public.group_messages where group_id = :'lee_grp' and images_expired_at is not null), 1,
  'newer messages keep theirs');

insert into storage.objects (bucket_id, name, created_at)
values ('group-chat-images', :'exp_file', now() - interval '92 days'),
       ('group-chat-images', replace(:'exp_file', '.webp', '-thumb.webp'), now() - interval '92 days'),
       ('group-chat-images', :'kept_file', now() - interval '120 days'),
       ('group-chat-images', :'orphan_file', now() - interval '8 days'),
       ('group-chat-images', :'fresh_file', now() - interval '1 day');
-- Re-run now that the files exist (the run above found no file for the trash cleanup to keep or drop).
select private.group_photo_expire();
set local role service_role;
select is((select array_agg(x order by x) from public.group_photo_files_to_prune(1000) x where x like :'lee_dir' || '%'),
  (select array_agg(x order by x) from unnest(array[:'exp_file', replace(:'exp_file', '.webp', '-thumb.webp'), :'orphan_file']) x),
  'the prune lists an expired message''s photo and thumbnail and a week-old unsent upload');
select ok(not (:'kept_file' = any (array(select public.group_photo_files_to_prune(1000)))),
  'never a photo of a message under 90 days old, however old the upload');
reset role;
select tests.act_as(:'lee');
select is(tests.gc_post(:'lee_grp', '', array[:'exp_file']), '23514:', 'an expired photo cannot be posted again');
reset role;
select is((select array_agg(jobname::text order by jobname) from cron.job where jobname like 'group-photo-%'),
  array['group-photo-expire', 'group-photo-prune', 'group-photo-prune-hourly'], 'the photo jobs are scheduled (pg_cron)');

select * from finish();
rollback;
