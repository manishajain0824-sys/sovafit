begin;
select no_plan();

-- Deleting your own private message (migration 20261229400700). The words, photos and reactions go for both sides; an
-- emptied row stays, so a phone's retry can't bring it back; nobody can destroy or take over somebody else's photo; the
-- waiting notification and the badge forget it. Also two cases owed for reactions and editing (20261229400300): a removed
-- coach, and a second staff member with a colleague's message.

-- 'ok', or '<sqlstate>:<hint>' of the error the statement raised (run as the current role).
create function tests.pd_err(p_sql text) returns text language plpgsql as $$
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
create function tests.pd_delete(p_msg uuid) returns text language sql as $$
  select tests.pd_err(format('select public.delete_own_message(%L)', p_msg)); $$;
create function tests.pd_edit(p_msg uuid, p_body text) returns text language sql as $$
  select tests.pd_err(format('select public.edit_message(%L, %L)', p_msg, p_body)); $$;
create function tests.pd_react(p_msg uuid, p_key text) returns text language sql as $$
  select tests.pd_err(format('select public.set_message_reaction(%L, %L)', p_msg, p_key)); $$;
create function tests.pd_send(p_conv uuid, p_body text, p_paths text[], p_client_msg_id uuid default gen_random_uuid())
returns text language sql as $$
  select tests.pd_err(format('insert into public.messages (conversation_id, body, image_paths, client_msg_id) values (%L, %L, %L, %L)',
    p_conv, p_body, p_paths, p_client_msg_id)); $$;
-- What the current role sees of a message: null (no row), 'live', or 'line' (deleted, and nothing left in it).
create function tests.pd_sees(p_msg uuid) returns text language sql as $$
  select case when deleted_at is null then 'live'
              when body = 'This message was deleted' and image_paths = '{}' then 'line' else 'LEAK' end
  from public.messages where id = p_msg $$;
create function tests.pd_files(p_names text[]) returns int language sql as $$
  select count(*)::int from storage.objects where bucket_id = 'message-images' and name = any (p_names) $$;
grant execute on function tests.pd_err(text), tests.pd_delete(uuid), tests.pd_edit(uuid, text), tests.pd_react(uuid, text),
  tests.pd_send(uuid, text, text[], uuid), tests.pd_sees(uuid), tests.pd_files(text[]) to anon, authenticated;
-- As postgres: a message sent p_ago ago, with the notification it queued moved back to the same time.
create function tests.pd_msg(p_conv uuid, p_sender uuid, p_body text, p_ago interval, p_paths text[] default '{}')
returns uuid language plpgsql as $$
declare
  v_id uuid;
begin
  insert into public.messages (conversation_id, sender_id, body, image_paths)
  values (p_conv, p_sender, p_body, p_paths) returning id into v_id;
  update public.messages set created_at = now() - p_ago where id = v_id;
  update public.push_outbox set created_at = now() - p_ago where created_at = now();
  return v_id;
end;
$$;
create function tests.pd_waiting(p_user uuid) returns int language sql as $$
  select count(*)::int from public.push_outbox where user_id = p_user and type = 'message' and sent_at is null $$;

-- Fixtures: the owner and a staff coach (ws) with clients Sam and Kim; Coach 2 (ws2) with Lee.
select tests.create_user('pd-coach@t.local', 'Gina Coach') as coach \gset
select tests.create_workspace('PD Coaching', :'coach') as ws \gset
select tests.create_user('pd-staff@t.local', 'Staff Coach') as staff \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws', :'staff', 'staff');
select tests.create_user('pd-coach2@t.local', 'Other Coach') as coach2 \gset
select tests.create_workspace('PD Other', :'coach2') as ws2 \gset
select tests.create_user('pd-sam@t.local', 'Sam Lee') as sam \gset
select tests.create_user('pd-kim@t.local', 'Kim Park') as kim \gset
select tests.create_user('pd-lee@t.local', 'Lee Other') as lee \gset
select tests.add_client(:'ws', :'sam');
select tests.add_client(:'ws', :'kim');
select tests.add_client(:'ws2', :'lee');
insert into public.conversations (workspace_id, client_id) values (:'ws', :'sam'), (:'ws', :'kim'), (:'ws2', :'lee');
select id as c_sam from public.conversations where client_id = :'sam' \gset
select id as c_kim from public.conversations where client_id = :'kim' \gset
select id as c_lee from public.conversations where client_id = :'lee' \gset
select :'ws' || '/' || :'c_sam' || '/' as dir \gset
insert into storage.objects (bucket_id, name, owner_id) values
  ('message-images', :'dir' || 'sam.webp', :'sam'), ('message-images', :'dir' || 'sam-thumb.webp', :'sam'),
  ('message-images', :'dir' || 'coach.webp', :'coach'), ('message-images', :'dir' || 'coach-thumb.webp', :'coach'),
  ('message-images', :'dir' || 'unsent.webp', :'coach'),
  ('message-images', :'dir' || 'mine.webp', :'sam'),
  ('message-images', :'dir' || 'twice.jpg', :'sam');
select tests.pd_msg(:'c_sam', :'sam', 'Sam secret words', '47 hours', array[:'dir' || 'sam.webp']) as m_sam \gset
select tests.pd_msg(:'c_sam', :'coach', 'Coach photo words', '2 days', array[:'dir' || 'coach.webp']) as m_photo \gset
select tests.pd_msg(:'c_sam', :'coach', 'First of a burst', '9 minutes') as m_b1 \gset
select tests.pd_msg(:'c_sam', :'coach', 'Second of a burst', '8 minutes') as m_b2 \gset
select tests.pd_msg(:'c_sam', :'staff', 'Staff words', '7 minutes') as m_staff \gset
select tests.pd_msg(:'c_kim', :'kim', 'Kim words', '6 minutes') as m_kim \gset
select tests.pd_msg(:'c_kim', :'coach', 'To Kim', '5 minutes') as m_ck \gset
select tests.pd_msg(:'c_lee', :'lee', 'Lee words', '5 minutes') as m_lee \gset
insert into public.message_reactions (message_id, conversation_id, workspace_id, user_id, reaction) values
  (:'m_sam', :'c_sam', :'ws', :'coach', 'fire'), (:'m_sam', :'c_sam', :'ws', :'sam', 'heart'), (:'m_b1', :'c_sam', :'ws', :'sam', 'clap');

-- ---------- Privileges and structure ----------
select ok(has_function_privilege('authenticated', 'public.delete_own_message(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.delete_own_message(uuid)', 'execute'), 'delete: signed-in users only');
select ok(has_function_privilege('service_role', 'public.message_photo_files_to_prune(integer)', 'execute')
  and not has_function_privilege('authenticated', 'public.message_photo_files_to_prune(integer)', 'execute')
  and not has_function_privilege('anon', 'public.message_photo_files_to_prune(integer)', 'execute'), 'the prune list: service role only');
select ok(not has_function_privilege(r, f, 'execute'), f || ' is closed to ' || r)
from unnest(array['private.message_photo_prune_hourly()', 'private.message_photo_main(text)']) f, unnest(array['anon', 'authenticated', 'service_role']) r;
select ok(not has_table_privilege(r, 'private.message_photo_trash', 'select,insert,update,delete'), 'the trash is closed to ' || r)
from unnest(array['anon', 'authenticated', 'service_role']) r;
select ok(not has_any_column_privilege('authenticated', 'public.messages', 'update')
  and not has_table_privilege('authenticated', 'public.messages', 'delete'), 'messages still can''t be changed directly');
select is((select count(*)::int from pg_proc p where p.oid in ('public.delete_own_message(uuid)'::regprocedure,
    'public.can_access_message_image(text, boolean)'::regprocedure, 'public.messages_before_insert()'::regprocedure,
    'public.push_badge_count(uuid)'::regprocedure, 'public.message_photo_files_to_prune(integer)'::regprocedure,
    'private.message_photo_prune_hourly()'::regprocedure)
  and p.prosecdef and p.proconfig @> array['search_path=""']), 6, 'every definer function has an empty search path');
select ok(not has_function_privilege('authenticated', 'public.push_badge_count(uuid)', 'execute')
  and has_function_privilege('service_role', 'public.push_badge_count(uuid)', 'execute'), 'the badge count keeps its privileges');

-- ---------- Who may delete ----------
select tests.act_as(:'coach2');
select is(tests.pd_delete(:'m_sam'), '42501:', 'another workspace''s coach can''t delete');
reset role;
select tests.act_as(:'lee');
select is(tests.pd_delete(:'m_sam'), '42501:', 'nor another workspace''s client');
reset role;
select tests.act_as(:'kim');
select is(tests.pd_delete(:'m_sam'), '42501:', 'nor another client of the same coach');
select is(tests.pd_delete(gen_random_uuid()), '42501:', 'an unknown id gets the same answer');
reset role;
select tests.act_as_anon();
select is(tests.pd_delete(:'m_sam'), '42501:', 'nor someone signed out');
reset role;
select tests.act_as(:'coach');
select is(tests.pd_delete(:'m_sam'), '42501:', 'a coach can''t delete a client''s message');
select is(tests.pd_delete(:'m_staff'), '42501:', 'nor a colleague''s');
reset role;
select tests.act_as(:'sam');
select is(tests.pd_delete(:'m_b1'), '42501:', 'a client can''t delete a coach''s message');
select is(tests.pd_err(format('update public.messages set body = %L where id = %L', 'x', :'m_sam')), '42501:', 'a direct update is refused');
select is(tests.pd_err(format('delete from public.messages where id = %L', :'m_sam')), '42501:', 'and a direct delete');
reset role;
select is((select count(*)::int from public.messages where deleted_at is not null), 0, 'none of that deleted anything');

-- ---------- What goes, what stays ----------
select tests.act_as(:'coach');
select is(tests.pd_files(array[:'dir' || 'sam.webp', :'dir' || 'sam-thumb.webp']), 2, 'the coach can open the photo before');
reset role;
select client_msg_id as sam_cmid, created_at as sam_at from public.messages where id = :'m_sam' \gset
select tests.act_as(:'sam');
select is(tests.pd_delete(:'m_sam'), 'ok', 'Sam deletes their own message, nearly two days later');
select is(tests.pd_sees(:'m_sam'), 'line', 'and sees the deleted line');
select is(tests.pd_files(array[:'dir' || 'sam.webp', :'dir' || 'sam-thumb.webp']), 0, 'the photo and its thumbnail are unreadable at once');
select is(tests.pd_files(array[:'dir' || 'coach.webp', :'dir' || 'coach-thumb.webp']), 2, 'other photos in the chat still open');
reset role;
select tests.act_as(:'coach');
select is(tests.pd_sees(:'m_sam'), 'line', 'the coach sees the deleted line');
select is(tests.pd_files(array[:'dir' || 'sam.webp', :'dir' || 'sam-thumb.webp']), 0, 'and can''t open the photo either');
reset role;
select ok((select m.created_at = :'sam_at' and m.sender_id = :'sam' and m.client_msg_id = :'sam_cmid' from public.messages m where m.id = :'m_sam'),
  'sender, time and send id stay');
select is((select count(*)::int from public.message_reactions where message_id = :'m_sam'), 0, 'its reactions are gone');
select is((select count(*)::int from public.message_reactions where message_id = :'m_b1'), 1, 'another message''s are not');
select is((select array_agg(name) from private.message_photo_trash), array[:'dir' || 'sam.webp'], 'only that photo is in the trash');
select deleted_at as sam_deleted from public.messages where id = :'m_sam' \gset
select tests.act_as(:'sam');
select is(tests.pd_delete(:'m_sam'), 'ok', 'deleting it again succeeds');
select is(tests.pd_edit(:'m_sam', 'Back again'), '22023:message_gone', 'it can''t be edited');
select is(tests.pd_react(:'m_sam', 'fire'), '22023:message_gone', 'or reacted to');
-- A phone that never heard its send had worked: the photo first, then the message.
select is(tests.pd_err(format('insert into storage.objects (bucket_id, name) values (%L, %L)', 'message-images', :'dir' || 'late.webp')), 'ok',
  'uploading still works');
select is(tests.pd_send(:'c_sam', 'Sam secret words', array[:'dir' || 'sam.webp'], :'sam_cmid'), '23505:',
  'a retry of the same send is the usual duplicate');
select is(tests.pd_send(:'c_sam', 'New', array[:'dir' || 'sam.webp']), '23514:', 'the deleted photo can''t be sent again');
reset role;
select ok((select deleted_at = :'sam_deleted' from public.messages where id = :'m_sam'), 'the time of the delete is the first one');
select is((select count(*)::int from public.messages where sender_id = :'sam'), 1, 'and no new row came of it');
-- The file came back with the phone's retry, after the prune had removed it.
select ok(not public.can_access_message_image(:'dir' || 'sam.webp', false), 'a trashed name is unreadable whoever uploads it again');
select tests.act_as(:'sam');
select ok(public.can_access_message_image(:'dir' || 'sam.webp', true), 'but the phone may upload it, so its retry can finish');
reset role;

-- ---------- Somebody else's photo ----------
select tests.act_as(:'sam');
select is(tests.pd_send(:'c_sam', '', array[:'dir' || 'coach.webp']), '23514:', 'a photo another message uses is refused');
select is(tests.pd_send(:'c_sam', '', array[:'dir' || 'unsent.webp']), '23514:', 'so is one the coach uploaded but hasn''t sent');
select is(tests.pd_send(:'c_sam', '', array[:'dir' || 'coach-thumb.webp']), '23514:', 'and a thumbnail');
select is(tests.pd_send(:'c_sam', '', array[:'dir' || 'mine.webp', :'dir' || 'mine.webp']), '23514:', 'and the same photo twice');
select is(tests.pd_send(:'c_sam', 'Mine', array[:'dir' || 'mine.webp']), 'ok', 'your own unused photo is fine');
reset role;
select is((select count(*)::int from private.message_photo_trash), 1, 'none of the refused photos went to the trash');
-- Rows from before this migration can share or borrow a photo. Written past the trigger, as they would be stored.
alter table public.messages disable trigger messages_before_insert;
insert into public.messages (conversation_id, workspace_id, sender_id, body, image_paths) values
  (:'c_sam', :'ws', :'sam', 'Borrowed', array[:'dir' || 'coach.webp']),
  (:'c_sam', :'ws', :'sam', 'Twice A', array[:'dir' || 'twice.jpg']), (:'c_sam', :'ws', :'sam', 'Twice B', array[:'dir' || 'twice.jpg']);
alter table public.messages enable trigger messages_before_insert;
select id as m_borrowed from public.messages where body = 'Borrowed' \gset
select id as m_ta from public.messages where body = 'Twice A' \gset
select id as m_tb from public.messages where body = 'Twice B' \gset
select tests.act_as(:'sam');
select is(tests.pd_delete(:'m_borrowed'), 'ok', 'an old message naming the coach''s photo can be deleted');
select is(tests.pd_files(array[:'dir' || 'coach.webp', :'dir' || 'coach-thumb.webp']), 2, 'and the coach''s photo survives');
select is(tests.pd_delete(:'m_ta'), 'ok', 'a photo two old messages share');
select is(tests.pd_files(array[:'dir' || 'twice.jpg']), 1, 'stays while the other one uses it');
select is(tests.pd_delete(:'m_tb'), 'ok', 'and goes');
select is(tests.pd_files(array[:'dir' || 'twice.jpg']), 0, 'with the last one');
reset role;
select is((select count(*)::int from private.message_photo_trash where name like '%coach%'), 0, 'the coach''s photo was never trashed');

-- ---------- Notification and badge ----------
select is(tests.pd_waiting(:'sam'), 4, 'four notifications wait for Sam');
select is(public.push_badge_count(:'sam'), 4, 'and the badge counts four');
select tests.act_as(:'coach');
select is(tests.pd_delete(:'m_b1'), 'ok', 'the coach deletes one of a burst');
reset role;
select is(tests.pd_waiting(:'sam'), 3, 'its own notification is dropped');
select is((select count(*)::int from public.push_outbox where user_id = :'sam' and created_at = now() - interval '9 minutes'), 0, 'exactly that one');
select is(public.push_badge_count(:'sam'), 3, 'and the badge follows');
update public.push_outbox set sent_at = now(), outcome = 'sent' where user_id = :'sam' and created_at = now() - interval '8 minutes';
select tests.act_as(:'coach');
select is(tests.pd_delete(:'m_b2'), 'ok', 'a message whose notification already went out');
reset role;
select is((select count(*)::int from public.push_outbox where user_id = :'sam' and outcome = 'sent'), 1, 'leaves the record of it');
select is(tests.pd_waiting(:'kim'), 1, 'another client''s notifications are untouched');

-- ---------- Copies of the words ----------
insert into public.client_weekly_drafts (workspace_id, client_id, week_start, summary, message, status, message_id, sent_at, sent_by)
values (:'ws', :'sam', date '2026-12-14', '{}', 'Coach photo words', 'sent', :'m_photo', now(), :'coach'),
  (:'ws', :'kim', date '2026-12-14', '{}', 'Kim draft', 'draft', null, null, null);
insert into public.broadcasts (workspace_id, sender_id, body, show_label, audience, recipient_count, skipped_count, client_req_id)
values (:'ws', :'coach', 'Coach photo words', false, '{"all": true}', 1, 0, gen_random_uuid()) returning id as bc \gset
insert into public.broadcast_messages (message_id, broadcast_id, workspace_id, client_id) values (:'m_photo', :'bc', :'ws', :'sam');
-- Deleting is allowed for 2 days only (20261230920000): this check-in was sent an hour ago.
update public.messages set created_at = now() - interval '1 hour' where id = :'m_photo';
select tests.act_as(:'coach');
select is(tests.pd_delete(:'m_photo'), 'ok', 'the coach deletes a sent check-in');
reset role;
select results_eq($$select message from public.client_weekly_drafts where workspace_id = (select workspace_id from public.client_weekly_drafts limit 1) order by message$$,
  $$values ('Kim draft'), ('This message was deleted')$$, 'its copy of the words is overwritten, other drafts are not');
select is((select body from public.broadcasts where id = :'bc'), 'Coach photo words', 'the coach''s record of a text sent to many stays');
select is((select count(*)::int from public.messages where body ~ '(Coach photo|secret) words'), 0, 'the words are nowhere in the messages');

-- ---------- A coach without two-step, a second staff member, a removed coach ----------
select tests.act_as_session(:'coach', gen_random_uuid(), 'aal1');
select is(tests.pd_delete(:'m_ck'), '42501:', 'a coach whose session hasn''t passed two-step can''t delete');
reset role;
select tests.act_as(:'staff');
select is(tests.pd_edit(:'m_ck', 'Colleague edit'), '42501:', 'a second staff member can''t edit a colleague''s message');
select is(tests.pd_delete(:'m_ck'), '42501:', 'or delete it');
select is(tests.pd_react(:'m_ck', 'clap'), 'ok', 'but can react to it');
reset role;
delete from public.workspace_members where user_id = :'staff' and workspace_id = :'ws';
select tests.act_as(:'staff');
select is(tests.pd_sees(:'m_staff'), null, 'a removed coach sees nothing');
select is(tests.pd_edit(:'m_staff', 'From outside'), '42501:', 'can''t edit their own old message');
select is(tests.pd_react(:'m_staff', 'fire'), '42501:', 'can''t react');
select is(tests.pd_delete(:'m_staff'), '42501:', 'and can''t delete');
reset role;

-- ---------- Paused client ----------
update public.app_config set billing_enforced = true, billing_lock_min_build = 1, ios_min_build = greatest(ios_min_build, 1);
insert into public.paused_clients (workspace_id, user_id) values (:'ws', :'kim');
select tests.act_as(:'kim');
select is(tests.pd_delete(:'m_kim'), '42501:', 'a paused client can''t delete');
reset role;
select tests.act_as(:'coach');
select is(tests.pd_edit(:'m_ck', 'While paused'), 'PT429:client_paused', 'the coach of a paused client can''t edit');
select is(tests.pd_delete(:'m_ck'), 'ok', 'but can delete their own words, reactions included');
reset role;
select is((select count(*)::int from public.message_reactions where message_id = :'m_ck'), 0, 'which are gone');
select is(tests.pd_waiting(:'kim'), 0, 'and so is the waiting notification');
delete from public.paused_clients where user_id = :'kim';
update public.app_config set billing_enforced = false, billing_lock_min_build = null;

-- ---------- Past client ----------
select tests.pd_msg(:'c_kim', :'coach', 'Before the goodbye', '4 minutes') as m_past \gset
delete from public.workspace_members where user_id = :'kim' and workspace_id = :'ws';
select tests.act_as(:'kim');
select is(tests.pd_delete(:'m_kim'), '42501:', 'a removed client can''t delete');
reset role;
select tests.act_as(:'coach');
select is(tests.pd_delete(:'m_past'), 'ok', 'the coach can still delete their own words in a past client''s chat');
reset role;
select is((select body from public.messages where id = :'m_kim'), 'Kim words', 'and the client''s stay');

-- ---------- Deleting the files ----------
insert into storage.objects (bucket_id, name, owner_id) values ('group-chat-images', :'dir' || 'sam.webp', :'sam');
select results_eq('select public.message_photo_files_to_prune()',
  format('values (%L), (%L), (%L), (%L), (%L)', :'dir' || 'coach-thumb.webp', :'dir' || 'coach.webp', :'dir' || 'sam-thumb.webp',
    :'dir' || 'sam.webp', :'dir' || 'twice.jpg'),
  'the trashed photos and thumbnails of this bucket are listed, nothing else');
select is((select count(*)::int from public.message_photo_files_to_prune(2)), 2, 'a page at a time');
insert into private.message_photo_trash (name) values (:'dir' || 'mine.webp');
select ok(not exists (select 1 from public.message_photo_files_to_prune() f where f like '%mine.webp'), 'never a photo a message uses, even when in the trash');
delete from private.message_photo_trash where name = :'dir' || 'mine.webp';

do $$
declare
  v record;
  v_id uuid;
begin
  for v in select * from (values ('send_push_url', 'http://pd.test/functions/v1/send-push'), ('send_push_secret', 'pd-push-secret')) x(name, val) loop
    select id into v_id from vault.secrets where name = v.name;
    if v_id is null then
      perform vault.create_secret(v.val, v.name);
    else
      perform vault.update_secret(v_id, v.val);
    end if;
  end loop;
end;
$$;
create function tests.pd_calls() returns int language sql as $$
  select count(*)::int from net.http_request_queue where url = 'http://pd.test/functions/v1/send-push'
    and convert_from(body, 'utf8')::jsonb ->> 'job' = 'group-photo-prune' $$;
select private.message_photo_prune_hourly();
select is(tests.pd_calls(), 1, 'the hourly job calls the prune while a trashed file is waiting');
set local storage.allow_delete_query = 'true';
delete from storage.objects where bucket_id = 'message-images' and name in (select public.message_photo_files_to_prune());
select private.message_photo_prune_hourly();
select is(tests.pd_calls(), 1, 'and makes no call once the files are gone');
select is((select count(*)::int from private.message_photo_trash), 3, 'the names stay, for a phone that retries late');
update private.message_photo_trash set trashed_at = now() - interval '89 days';
select private.message_photo_prune_hourly();
select is((select count(*)::int from private.message_photo_trash), 3, 'on day 89 too');
update private.message_photo_trash set trashed_at = now() - interval '91 days';
select tests.act_as(:'sam');
select is(tests.pd_err(format('insert into storage.objects (bucket_id, name, owner_id) values (%L, %L, %L)', 'message-images', :'dir' || 'sam.webp', :'sam')),
  'ok', 'a late retry can upload the deleted photo again');
select is(tests.pd_files(array[:'dir' || 'sam.webp']), 0, 'which nobody can open');
reset role;
select private.message_photo_prune_hourly();
select is((select array_agg(name) from private.message_photo_trash), array[:'dir' || 'sam.webp'],
  'on day 91 they are forgotten, except one whose file came back');
select is(tests.pd_calls(), 2, 'which is pruned again');
select results_eq($$select schedule::text, command::text from cron.job where jobname = 'message-photo-prune-hourly'$$,
  $$values ('56 * * * *', 'select private.message_photo_prune_hourly()')$$, 'the hourly job is scheduled once');
select is((select count(*)::int from cron.job where schedule like '56 %'), 1, 'alone at that minute');

-- ---------- Two copies of one send at the same moment ----------
-- The other copy lands between the trigger's two looks at public.messages: the thumbnail check in between is swapped for
-- one that stores it (once, for the photo named here).
create or replace function private.message_photo_main(p_name text) returns text language plpgsql volatile set search_path = '' as $$
declare
  v_twin text[] := string_to_array(current_setting('tests.pd_race', true), '|');
begin
  if p_name = v_twin[1] then
    perform set_config('tests.pd_race', '', true);
    insert into public.messages (conversation_id, sender_id, body, image_paths, client_msg_id)
    values (split_part(p_name, '/', 2)::uuid, (select auth.uid()), 'Same moment', array[p_name], v_twin[2]::uuid);
  end if;
  return regexp_replace(p_name, '-thumb\.(webp|jpg)$', '.\1');
end;
$$;
select set_config('tests.pd_race', :'dir' || 'race.webp|00000000-0000-4000-8000-0000000000aa', true);
select tests.act_as(:'sam');
select is(tests.pd_send(:'c_sam', 'Same moment', array[:'dir' || 'race.webp'], '00000000-0000-4000-8000-0000000000aa'), '23505:',
  'a retry that overtakes its own first copy is the usual duplicate, not a refused photo');
reset role;
select set_config('tests.pd_race', :'dir' || 'race.webp|00000000-0000-4000-8000-0000000000aa', true);
select tests.act_as(:'sam');
select is(tests.pd_send(:'c_sam', 'Same photo', array[:'dir' || 'race.webp'], '00000000-0000-4000-8000-0000000000bb'), '23514:',
  'another message that took the photo at the same moment still wins it');
reset role;

-- ---------- Account deletion ----------
delete from auth.users where id = :'sam';
select is((select count(*)::int from public.messages where sender_id = :'sam'), 0, 'a deleted account takes its deleted messages');

select * from finish();
rollback;
