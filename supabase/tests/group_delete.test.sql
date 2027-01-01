begin;
select plan(221);

-- Deleting your own group message (migration 20261229400500). The words, photos, reactions and unreported earlier words
-- go for everyone; members keep an empty "deleted" line; a coach's removal stays hidden from members; a report keeps
-- its words, also the last ones, for the coach only, no longer for the reporter; earlier words nobody reported go after
-- 30 days, reported ones and the reporters' notes 90 days after the last report was closed; the photo files go with the next hourly prune.

-- 'ok', or '<sqlstate>:<hint>' of the error the statement raised (run as the current role).
create function tests.gd_err(p_sql text) returns text language plpgsql as $$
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
create function tests.gd_delete(p_msg uuid) returns text language sql as $$
  select tests.gd_err(format('select public.delete_own_group_message(%L)', p_msg)); $$;
create function tests.gd_edit(p_msg uuid, p_body text) returns text language sql as $$
  select tests.gd_err(format('select public.edit_group_message(%L, %L)', p_msg, p_body)); $$;
create function tests.gd_react(p_msg uuid, p_key text) returns text language sql as $$
  select tests.gd_err(format('select public.set_group_reaction(%L, %L)', p_msg, p_key)); $$;
create function tests.gd_report(p_msg uuid) returns text language sql as $$
  select tests.gd_err(format('select public.report_group_message(%L, %L)', p_msg, 'spam')); $$;
create function tests.gd_words(p_report uuid) returns text language sql as $$
  select tests.gd_err(format('select * from public.chat_report_earlier_words(%L)', p_report)); $$;
-- What the current role sees of a message: null (no row), 'live', or 'line' (deleted, and nothing left in it).
create function tests.gd_sees(p_msg uuid) returns text language sql as $$
  select case when deleted_at is null then 'live'
              when body = '' and image_paths = '{}' then 'line' else 'LEAK' end
  from public.group_messages where id = p_msg $$;
create function tests.gd_reports() returns int language sql as $$ select count(*)::int from public.chat_reports $$;
create function tests.gd_files(p_names text[]) returns int language sql as $$
  select count(*)::int from storage.objects where bucket_id = 'group-chat-images' and name = any (p_names) $$;
grant execute on function tests.gd_err(text), tests.gd_delete(uuid), tests.gd_edit(uuid, text), tests.gd_react(uuid, text),
  tests.gd_report(uuid), tests.gd_words(uuid), tests.gd_sees(uuid), tests.gd_reports(), tests.gd_files(text[])
  to anon, authenticated;
-- As postgres: a message stored p_ago ago. The insert stamps created_at with now(), so it is moved back by hand.
create function tests.gd_msg(p_group uuid, p_sender uuid, p_body text, p_ago interval, p_paths text[] default '{}')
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

-- Fixtures: coach (ws) with clients Sam, Kim, Zed (members), Rex (removed member), Ana (not a member); Coach 2 (ws2), Lee.
select tests.create_user('gd-coach@t.local', 'Gina Coach') as coach \gset
select tests.create_workspace('GD Coaching', :'coach') as ws \gset
select tests.create_user('gd-coach2@t.local', 'Other Coach') as coach2 \gset
select tests.create_workspace('GD Other', :'coach2') as ws2 \gset
select tests.create_user('gd-staff@t.local', 'Staff Coach') as staff \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws', :'staff', 'staff');
select tests.create_user('gd-sam@t.local', 'Sam Lee') as sam \gset
select tests.create_user('gd-kim@t.local', 'Kim Park') as kim \gset
select tests.create_user('gd-zed@t.local', 'Zed Ray') as zed \gset
select tests.create_user('gd-ana@t.local', 'Ana Ruiz') as ana \gset
select tests.create_user('gd-rex@t.local', 'Rex Gone') as rex \gset
select tests.create_user('gd-lee@t.local', 'Lee Other') as lee \gset
select tests.add_client(:'ws', x::uuid) from unnest(array[:'sam', :'kim', :'zed', :'ana', :'rex']) x;
select tests.add_client(:'ws2', :'lee');
select tests.act_as(:'coach');
select public.create_group_chat(:'ws', 'Runners', array[:'sam', :'kim', :'zed', :'rex']::uuid[]) as grp \gset
reset role;
update public.group_chat_members set joined_at = now() - interval '3 days' where group_id = :'grp';
select :'ws' || '/' || :'grp' || '/' || :'sam' || '/' || gen_random_uuid() as sam_stem \gset
select :'sam_stem' || '.webp' as sam_file, :'sam_stem' || '-thumb.webp' as sam_thumb \gset
insert into storage.objects (bucket_id, name) values ('group-chat-images', :'sam_file'), ('group-chat-images', :'sam_thumb');
select tests.gd_msg(:'grp', :'sam', 'Sam secret', interval '47 hours', array[:'sam_file']) as m_sam \gset
select tests.gd_msg(:'grp', :'kim', 'Kim says hi', interval '5 minutes') as m_kim \gset
select tests.gd_msg(:'grp', :'rex', 'Rex says hi', interval '5 minutes') as m_rex \gset
select tests.gd_msg(:'grp', :'coach', 'Coach says hi', interval '5 minutes') as m_coach \gset
update public.group_chat_members set removed_at = now() where group_id = :'grp' and user_id = :'rex';

-- ---------- Privileges and structure ----------
select ok(not has_function_privilege('anon', 'public.delete_own_group_message(uuid)', 'execute')
  and not has_function_privilege('service_role', 'public.delete_own_group_message(uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.delete_own_group_message(uuid)', 'execute'),
  'delete_own_group_message: signed-in users only');
select ok(not has_function_privilege(r, f, 'execute'), r || ' cannot run ' || f)
from unnest(array['anon', 'authenticated', 'service_role']) r,
  unnest(array['private.group_message_locked(uuid)', 'private.group_message_for_action(uuid)',
    'private.group_photo_prune_hourly()', 'private.group_remove_message(uuid)', 'private.group_words_expire()',
    'private.chat_report_opens_words(uuid, uuid)', 'private.chat_report_holds(timestamptz)',
    'private.group_message_reports_hold(uuid)', 'private.group_message_keeps_words(uuid)']) f;
select ok(not has_table_privilege(r, 'private.group_words_start', 'select,insert,update,delete'), r || ' has no rights on the start day')
from unnest(array['anon', 'authenticated', 'service_role']) r;
select is((select count(*)::int from private.group_words_start where started_at <= now()), 1, 'the 90 days start when the migration runs');
select ok(not has_function_privilege('anon', 'public.chat_report_earlier_words(uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.chat_report_earlier_words(uuid)', 'execute'),
  'chat_report_earlier_words keeps its grants');
select ok(p.prosecdef and p.proconfig = array['search_path=""'], p.proname || ' is security definer with an empty search_path')
from pg_proc p where p.oid in ('public.delete_own_group_message(uuid)'::regprocedure,
  'public.report_group_message(uuid, text, text)'::regprocedure, 'private.group_message_locked(uuid)'::regprocedure,
  'private.group_message_for_action(uuid)'::regprocedure, 'private.group_photo_prune_hourly()'::regprocedure,
  'private.group_remove_message(uuid)'::regprocedure, 'private.group_words_expire()'::regprocedure,
  'public.chat_report_earlier_words(uuid)'::regprocedure, 'private.chat_report_opens_words(uuid, uuid)'::regprocedure,
  'private.chat_report_holds(timestamptz)'::regprocedure, 'private.group_message_reports_hold(uuid)'::regprocedure,
  'private.group_message_keeps_words(uuid)'::regprocedure)
order by p.proname;
select ok(not has_function_privilege('anon', 'public.report_group_message(uuid, text, text)', 'execute')
  and has_function_privilege('authenticated', 'public.report_group_message(uuid, text, text)', 'execute'),
  'report_group_message keeps its grants');
select ok(pg_get_functiondef('public.report_group_message(uuid, text, text)'::regprocedure) ~* 'for key share',
  'a report waits for a delete under way, so it cannot land after the earlier words went');
select policies_are('public', 'group_messages', array['group_messages_select', 'group_messages_insert', 'coach_two_step'],
  'group_messages has the same policies');
select policies_are('public', 'chat_reports', array['chat_reports_select', 'coach_two_step'], 'chat_reports too');

-- ---------- Who cannot delete ----------
select tests.act_as(:'ana');
select is(tests.gd_delete(:'m_sam'), '42501:', 'a client who is not a member cannot delete');
reset role;
select tests.act_as(:'lee');
select is(tests.gd_delete(:'m_sam'), '42501:', 'nor a client of another workspace');
reset role;
select tests.act_as(:'coach2');
select is(tests.gd_delete(:'m_sam'), '42501:', 'nor another workspace''s coach');
select is(tests.gd_delete(gen_random_uuid()), '42501:', 'an unknown message looks the same');
select is(tests.gd_delete(null), '42501:', 'and so does none');
reset role;
select tests.act_as(:'kim');
select is(tests.gd_delete(:'m_sam'), '42501:', 'nor another member');
select is(tests.gd_err(format('update public.group_messages set deleted_at = now() where id = %L', :'m_kim')), '42501:',
  'a sender cannot mark a message deleted directly');
select is(tests.gd_err(format('delete from public.group_messages where id = %L', :'m_kim')), '42501:', 'nor delete the row');
reset role;
select tests.act_as(:'coach');
select is(tests.gd_delete(:'m_sam'), '42501:', 'a coach cannot delete a client''s message this way (Remove does that)');
reset role;
select tests.act_as(:'rex');
select is(tests.gd_delete(:'m_rex'), '42501:', 'a removed member cannot delete his old message');
reset role;
select tests.act_as_session(:'coach', gen_random_uuid());
select is(tests.gd_delete(:'m_coach'), '42501:', 'a coach without two-step cannot delete their own');
reset role;
select tests.act_as_anon();
select is(tests.gd_delete(:'m_sam'), '42501:', 'nor anon');
reset role;
-- Re-added after the message: he cannot see it, so he cannot delete it.
update public.group_chat_members set removed_at = null, joined_at = now() - interval '1 minute' where group_id = :'grp' and user_id = :'rex';
select tests.act_as(:'rex');
select is(tests.gd_delete(:'m_rex'), '42501:', 'back in the group, still not a message from before he returned');
reset role;
-- Paused while the lock is on.
update public.app_config set billing_enforced = true, billing_lock_min_build = 1, ios_min_build = greatest(ios_min_build, 1);
insert into public.paused_clients (workspace_id, user_id) values (:'ws', :'kim');
select tests.act_as(:'kim');
select is(tests.gd_delete(:'m_kim'), '42501:', 'a paused client cannot delete');
reset role;
delete from public.paused_clients where user_id = :'kim';
update public.app_config set billing_enforced = false, billing_lock_min_build = null;
select is((select count(*)::int from public.group_messages where group_id = :'grp' and deleted_at is null), 4,
  'after all that every message stands');

-- ---------- Deleting ----------
select tests.act_as(:'kim');
select is(tests.gd_react(:'m_sam', 'fire'), 'ok', 'Kim reacts to Sam''s message');
select is(tests.gd_react(:'m_kim', 'clap'), 'ok', 'and to her own');
select is(tests.gd_files(array[:'sam_file', :'sam_thumb']), 2, 'and sees its photo and thumbnail');
select is((select unread from public.group_unread_counts() where group_id = :'grp'), 3, 'three unread messages');
reset role;
-- Two days old with an earlier version: put there by hand, as the edit time is over.
insert into private.group_message_edits (message_id, workspace_id, body) values (:'m_sam', :'ws', 'Sam first words');
select client_msg_id as cm_sam from public.group_messages where id = :'m_sam' \gset
select tests.act_as(:'sam');
select is(tests.gd_delete(:'m_sam'), 'ok', 'the sender deletes a message of nearly two days ago');
reset role;
select results_eq(format('select body, cardinality(image_paths), deleted_by, deleted_at is not null from public.group_messages where id = %L', :'m_sam'),
  format('values (%L::text, 0, %L::uuid, true)', '', :'sam'), 'the row stays, without words or photos');
select is((select count(*)::int from public.group_message_reactions where message_id = :'m_sam'), 0, 'its reactions are gone');
select is((select count(*)::int from public.group_message_reactions where message_id = :'m_kim'), 1, 'other messages keep theirs');
select is((select count(*)::int from private.group_message_edits where message_id = :'m_sam'), 0,
  'and its earlier words, as nobody reported it');
select deleted_at as sam_del from public.group_messages where id = :'m_sam' \gset
select tests.act_as(:'sam');
select is(tests.gd_delete(:'m_sam'), 'ok', 'deleting it again succeeds');
select is(tests.gd_sees(:'m_sam'), 'line', 'he sees the deleted line');
select is(tests.gd_files(array[:'sam_file', :'sam_thumb']), 0, 'and can no longer read the photo');
select is(tests.gd_edit(:'m_sam', 'Back again'), '22023:message_gone', 'he cannot edit it');
select is(tests.gd_react(:'m_sam', 'fire'), '22023:message_gone', 'nor react to it');
select is(tests.gd_err(format('insert into public.group_messages (group_id, body, client_msg_id) values (%L, %L, %L)',
  :'grp', 'Sam secret', :'cm_sam')), '23505:', 'sending it again with the same client_msg_id is refused');
select is(tests.gd_err(format('insert into public.group_messages (group_id, body, image_paths, client_msg_id) values (%L, %L, array[%L], %L)',
  :'grp', 'Sam secret', :'sam_file', :'cm_sam')), '23514:', 'also with its photo');
select is(tests.gd_err(format('insert into public.group_messages (group_id, image_paths) values (%L, array[%L])',
  :'grp', :'sam_file')), '23514:', 'and the photo cannot be posted in a new message');
reset role;
select is((select deleted_at from public.group_messages where id = :'m_sam'), :'sam_del'::timestamptz, 'the repeat did not move the time');
select is((select count(*)::int from public.group_messages where group_id = :'grp'), 4, 'and there is no new row');

-- ---------- Who sees the line ----------
select tests.act_as(:'kim');
select is(tests.gd_sees(:'m_sam'), 'line', 'another member sees the deleted line, with nothing in it');
select is((select sender_id from public.group_messages where id = :'m_sam'), :'sam'::uuid, 'and whose it was');
select is(tests.gd_files(array[:'sam_file', :'sam_thumb']), 0, 'the photo files are unreadable at once');
select is((select unread from public.group_unread_counts() where group_id = :'grp'), 2, 'a deleted message is not unread');
select is(tests.gd_delete(:'m_sam'), '42501:', 'she cannot delete it again');
select is(tests.gd_report(:'m_sam'), '42501:', 'nor report it');
reset role;
select tests.act_as(:'coach');
select is(tests.gd_sees(:'m_sam'), 'line', 'the coach sees the line, not the words');
reset role;
select tests.act_as(:'staff');
select is(tests.gd_sees(:'m_sam'), 'line', 'so does staff');
reset role;
select tests.act_as(:'ana');
select is(tests.gd_sees(:'m_sam'), null, 'a client who is not a member sees no row');
reset role;
select tests.act_as(:'lee');
select is(tests.gd_sees(:'m_sam'), null, 'nor a client of another workspace');
reset role;
select tests.act_as(:'coach2');
select is(tests.gd_sees(:'m_sam'), null, 'nor another workspace''s coach');
reset role;
select tests.act_as(:'rex');
select is(tests.gd_sees(:'m_sam'), null, 'nor someone who joined after it was sent');
reset role;
select tests.act_as_session(:'coach', gen_random_uuid());
select is(tests.gd_sees(:'m_sam'), null, 'nor a coach without two-step');
reset role;
insert into public.community_blocks (workspace_id, blocker_id, blocked_id) values (:'ws', :'kim', :'sam');
select tests.act_as(:'kim');
select is(tests.gd_sees(:'m_sam'), null, 'someone who blocked Sam does not see his deleted line');
reset role;
select tests.act_as(:'sam');
select is(tests.gd_sees(:'m_sam'), 'line', 'he still does');
reset role;
update public.group_chat_members set removed_at = now() where group_id = :'grp' and user_id = :'zed';
select tests.act_as(:'zed');
select is(tests.gd_sees(:'m_sam'), null, 'a removed member sees no line');
reset role;
update public.group_chat_members set removed_at = null where group_id = :'grp' and user_id = :'zed';
update public.app_config set billing_enforced = true, billing_lock_min_build = 1;
insert into public.paused_clients (workspace_id, user_id) values (:'ws', :'zed');
select tests.act_as(:'zed');
select is(tests.gd_sees(:'m_sam'), null, 'nor does a paused client');
reset role;
delete from public.paused_clients where user_id = :'zed';
update public.app_config set billing_enforced = false, billing_lock_min_build = null;
-- Blocked by Kim, Sam can still delete his own.
select tests.gd_msg(:'grp', :'sam', 'Sam again', interval '1 minute') as m_sam2 \gset
select tests.act_as(:'sam');
select is(tests.gd_delete(:'m_sam2'), 'ok', 'a member somebody blocked can still delete his own message');
reset role;
delete from public.community_blocks where blocker_id = :'kim';

-- ---------- The coach's Remove works as before ----------
select tests.gd_msg(:'grp', :'zed', 'Zed is rude', interval '1 minute') as m_zed \gset
insert into private.group_message_edits (message_id, workspace_id, body) values (:'m_zed', :'ws', 'Zed was ruder');
select tests.act_as(:'coach');
select is(tests.gd_err(format('select public.remove_group_message(%L)', :'m_zed')), 'ok', 'the coach removes Zed''s message');
select is(tests.gd_sees(:'m_zed'), 'line', 'the coach still sees that row');
reset role;
select is((select count(*)::int from private.group_message_edits where message_id = :'m_zed'), 0,
  'nobody reported it, so nothing of its words is left');
select tests.act_as(:'kim');
select is(tests.gd_sees(:'m_zed'), 'line', 'members keep the empty row of a message the coach removed (20261231100300)');
reset role;
select tests.act_as(:'zed');
select is(tests.gd_sees(:'m_zed'), 'line', 'so does its sender');
select is(tests.gd_delete(:'m_zed'), '22023:message_gone', 'who cannot delete it');
select is(tests.gd_edit(:'m_zed', 'Again'), '22023:message_gone', 'nor edit it');
reset role;
select is((select deleted_by from public.group_messages where id = :'m_zed'), :'coach'::uuid, 'it stays the coach''s removal');
select tests.act_as(:'coach');
select is(tests.gd_err(format('select public.remove_group_message(%L)', :'m_sam')), 'ok', 'Remove on a message its sender deleted is harmless');
reset role;
select is((select deleted_by from public.group_messages where id = :'m_sam'), :'sam'::uuid, 'and it stays the sender''s');
-- A coach's own message.
select tests.act_as(:'coach');
select is(tests.gd_delete(:'m_coach'), 'ok', 'a coach deletes their own message');
reset role;
select tests.act_as(:'kim');
select is(tests.gd_sees(:'m_coach'), 'line', 'and members see the line');
reset role;
select tests.gd_msg(:'grp', :'staff', 'Staff says hi', interval '1 minute') as m_staff \gset
select tests.act_as(:'coach');
select public.remove_group_message(:'m_staff');
reset role;
select tests.act_as(:'staff');
select is(tests.gd_delete(:'m_staff'), '22023:message_gone', 'a coach cannot take over another coach''s removal');
reset role;

-- ---------- Reported, then deleted ----------
select tests.gd_msg(:'grp', :'sam', 'Reported v0', interval '1 minute') as m_rep \gset
select tests.act_as(:'sam');
select is(tests.gd_edit(:'m_rep', 'Reported v1'), 'ok', 'Sam edits a message');
reset role;
select tests.act_as(:'kim');
select is(tests.gd_report(:'m_rep'), 'ok', 'Kim reports it');
select is(tests.gd_reports(), 0, 'the reporter cannot read the report');
reset role;
select id as rep from public.chat_reports where group_message_id = :'m_rep' \gset
select tests.act_as(:'sam');
select is(tests.gd_edit(:'m_rep', 'Reported v2'), 'ok', 'Sam edits it again');
select is(tests.gd_delete(:'m_rep'), 'ok', 'and deletes it');
select is(tests.gd_reports(), 0, 'the sender reads no report');
select is(tests.gd_words(:'rep'), '42501:', 'nor the earlier words');
reset role;
select is((select count(*)::int from private.group_message_edits where message_id = :'m_rep'), 3,
  'the earlier words of a reported message stay, with its last ones');
select private.group_photo_expire();
select is((select count(*)::int from private.group_message_edits where message_id = :'m_rep'), 3, 'also after the photo clean-up');
select tests.act_as(:'coach');
select is((select target_body from public.chat_reports where id = :'rep'), 'Reported v1', 'the coach reads the words as reported');
select is((select array_agg(body order by replaced_at) from public.chat_report_earlier_words(:'rep')),
  array['Reported v0', 'Reported v1', 'Reported v2'], 'and every version, also the last one, written after the report');
select is((select m.deleted_by = m.sender_id from public.chat_reports r join public.group_messages m on m.id = r.group_message_id
  where r.id = :'rep'), true, 'and can tell its sender deleted it');
reset role;
select tests.act_as(:'kim');
select is(tests.gd_reports(), 0, 'the reporter still reads no report');
select is(tests.gd_words(:'rep'), '42501:', 'nor the earlier words');
select is(tests.gd_sees(:'m_rep'), 'line', 'only the deleted line');
reset role;
select tests.act_as(:'zed');
select is(tests.gd_reports() || tests.gd_words(:'rep'), '042501:', 'another member reads neither');
reset role;
select tests.act_as(:'coach2');
select is(tests.gd_reports() || tests.gd_words(:'rep'), '042501:', 'nor another workspace''s coach');
reset role;
select tests.act_as(:'lee');
select is(tests.gd_reports() || tests.gd_words(:'rep'), '042501:', 'nor a client of another workspace');
reset role;
select tests.act_as_session(:'coach', gen_random_uuid());
select is(tests.gd_reports() || tests.gd_words(:'rep'), '042501:', 'nor a coach without two-step');
reset role;
select tests.act_as(:'coach');
select is(tests.gd_err(format('select public.resolve_chat_report(%L, %L)', :'rep', 'removed')), 'ok', 'the coach can still close the report');
select is((select count(*)::int from public.chat_report_earlier_words(:'rep')), 3, 'and read the words afterwards');
reset role;
select tests.act_as(:'kim');
select is(tests.gd_sees(:'m_rep'), 'line', 'closing it leaves the sender''s line');
reset role;
-- A closed report protects the words too.
select tests.gd_msg(:'grp', :'sam', 'Kept v0', interval '1 minute') as m_kept \gset
select tests.act_as(:'sam');
select is(tests.gd_edit(:'m_kept', 'Kept v1'), 'ok', 'Sam edits another message');
reset role;
select tests.act_as(:'kim');
select public.report_group_message(:'m_kept', 'spam') as rep_kept \gset
reset role;
select tests.act_as(:'coach');
select public.resolve_chat_report(:'rep_kept', 'kept');
reset role;
select tests.act_as(:'sam');
select is(tests.gd_delete(:'m_kept'), 'ok', 'Sam deletes a message whose report was closed');
reset role;
select tests.act_as(:'coach');
select is((select array_agg(body order by replaced_at) from public.chat_report_earlier_words(:'rep_kept')), array['Kept v0', 'Kept v1'],
  'its words stay as well');
reset role;

-- ---------- Reported, then removed by the coach ----------
select tests.gd_msg(:'grp', :'zed', 'Rude v0', interval '1 minute') as m_rude \gset
select tests.gd_msg(:'grp', :'zed', 'Rude too', interval '1 minute') as m_rude2 \gset
select :'ws' || '/' || :'grp' || '/' || :'zed' || '/' || gen_random_uuid() || '.webp' as zed_file \gset
select tests.gd_msg(:'grp', :'zed', '', interval '1 minute', array[:'zed_file']) as m_pic \gset
select tests.act_as(:'kim');
select public.report_group_message(:'m_rude', 'spam') as rep_rude \gset
select public.report_group_message(:'m_rude2', 'spam') as rep_rude2 \gset
select public.report_group_message(:'m_pic', 'spam') as rep_pic \gset
reset role;
select tests.act_as(:'zed');
select is(tests.gd_edit(:'m_rude', 'Rude v1'), 'ok', 'Zed edits a reported message');
select is(tests.gd_delete(:'m_pic'), 'ok', 'and deletes a reported photo without words');
reset role;
select is((select count(*)::int from private.group_message_edits where message_id = :'m_pic'), 0, 'which has no last words to keep');
select tests.act_as(:'coach');
select is(tests.gd_err(format('select public.remove_group_message(%L)', :'m_rude')), 'ok', 'the coach removes the edited one');
select is(tests.gd_err(format('select public.remove_group_message(%L)', :'m_rude')), 'ok', 'twice');
select is(tests.gd_sees(:'m_rude'), 'line', 'the message itself is empty');
select is((select array_agg(body order by replaced_at) from public.chat_report_earlier_words(:'rep_rude')), array['Rude v0', 'Rude v1'],
  'its report still shows every version, the last one once');
select is(tests.gd_err(format('select public.resolve_chat_report(%L, %L)', :'rep_rude2', 'removed')), 'ok', 'removing through the report');
select is((select array_agg(body) from public.chat_report_earlier_words(:'rep_rude2')), array['Rude too'], 'keeps the last words too');
reset role;
select tests.act_as(:'zed');
select is(tests.gd_words(:'rep_rude'), '42501:', 'the sender cannot read them');
reset role;
select tests.act_as(:'kim');
select is(tests.gd_words(:'rep_rude'), '42501:', 'nor the reporter');
select is(tests.gd_err('select * from private.group_message_edits'), '42501:', 'nor the table');
reset role;
select tests.act_as(:'coach2');
select is(tests.gd_words(:'rep_rude'), '42501:', 'nor another workspace''s coach');
reset role;

-- ---------- Earlier words nobody reported go after 30 days ----------
-- The insert trigger still reads the last caller's claims: make that the coach again.
select tests.act_as(:'coach');
reset role;
select tests.create_user('gd-nia@t.local', 'Nia Moss') as nia \gset
select tests.add_client(:'ws', :'nia');
insert into public.group_chat_members (group_id, workspace_id, user_id, joined_at) values (:'grp', :'ws', :'nia', now() - interval '3 days');
select tests.gd_msg(:'grp', :'sam', 'Plain', interval '2 days') as m_plain \gset
select tests.gd_msg(:'grp', :'sam', 'Open report', interval '2 days') as m_open \gset
select tests.gd_msg(:'grp', :'sam', 'Orphan', interval '47 hours') as m_orph \gset
select tests.gd_msg(:'grp', :'sam', 'Alive', interval '2 days') as m_alive \gset
insert into private.group_message_edits (message_id, workspace_id, body, replaced_at)
select m::uuid, :'ws', d || ' days', now() - make_interval(days => d)
from unnest(array[:'m_plain', :'m_open', :'m_kept']) m, unnest(array[29, 31]) d;
insert into private.group_message_edits (message_id, workspace_id, body)
select m::uuid, :'ws', 'fresh' from unnest(array[:'m_orph', :'m_alive']) m;
select tests.act_as(:'kim');
select is(tests.gd_report(:'m_open'), 'ok', 'Kim reports one of them');
reset role;
select tests.act_as(:'nia');
select is(tests.gd_report(:'m_orph') || tests.gd_report(:'m_alive'), 'okok', 'Nia reports two others');
reset role;
select tests.act_as(:'sam');
select is(tests.gd_delete(:'m_orph'), 'ok', 'Sam deletes one of those');
reset role;
delete from auth.users where id = :'nia';
select is((select count(*)::int from private.group_message_edits where message_id = :'m_orph'), 2,
  'the only reporter''s account is gone; the deleted message''s words are still there');
select is(private.group_words_expire(), 3, 'the nightly job deletes three versions');
select is((select array_agg(body) from private.group_message_edits where message_id = :'m_plain'), array['29 days'],
  'unreported: the one of 31 days ago went, the one of 29 days ago stays');
select is((select count(*)::int from private.group_message_edits where message_id = :'m_open'), 2, 'an open report keeps them all');
select is((select count(*)::int from private.group_message_edits where message_id = :'m_kept'), 4, 'so does a closed one');
select is((select count(*)::int from private.group_message_edits where message_id = :'m_orph'), 0,
  'a deleted message without a report left keeps nothing, however new');
select is((select count(*)::int from private.group_message_edits where message_id = :'m_alive'), 1,
  'a live message that lost its report has the usual 30 days');
select is((select count(*)::int from private.group_message_edits where message_id in (:'m_rep', :'m_rude', :'m_rude2')), 6,
  'words of reported, deleted messages stay');
select is(private.group_words_expire(), 0, 'running it again deletes nothing');
select is((select body from public.group_messages where id = :'m_plain'), 'Plain', 'the message itself is untouched');
select results_eq($$select schedule::text, command::text from cron.job where jobname = 'group-words-expire'$$,
  $$values ('44 3 * * *', 'select private.group_words_expire()')$$, 'the job is scheduled once, nightly');

-- ---------- Reported words go 90 days after the last report was closed ----------
-- As the system (no signed-in caller), so the fixtures are not rate limited.
select set_config('request.jwt.claims', '', true);
-- A report on a message, closed p_days ago (null = open).
create function tests.gd_rep(p_msg uuid, p_reporter uuid, p_days int) returns uuid language sql as $$
  insert into public.chat_reports (workspace_id, group_id, group_message_id, reporter_id, target_author_id, target_body, reason, note,
    created_at, resolved_at, resolved_by, resolution)
  select gm.workspace_id, gm.group_id, gm.id, p_reporter, gm.sender_id, gm.body, 'spam', 'A note', now() - interval '300 days',
    now() - make_interval(days => p_days), case when p_days is not null then gm.sender_id end, case when p_days is not null then 'kept' end
  from public.group_messages gm where gm.id = p_msg returning id $$;
-- A live message with one earlier version (of 120 days ago) and a report by p_reporter per entry of p_days.
create function tests.gd_case(p_group uuid, p_sender uuid, p_body text, p_reporter uuid, p_days int[]) returns uuid
language plpgsql as $$
declare
  v_id uuid := tests.gd_msg(p_group, p_sender, p_body, interval '1 day');
begin
  insert into private.group_message_edits (message_id, workspace_id, body, replaced_at)
  select v_id, gm.workspace_id, 'old ' || p_body, now() - interval '120 days' from public.group_messages gm where gm.id = v_id;
  perform tests.gd_rep(v_id, p_reporter, d) from unnest(p_days) d;
  return v_id;
end;
$$;
-- '<versions kept>/<reports with words>/<reports>' of a message.
create function tests.gd_kept(p_msg uuid) returns text language sql as $$
  select (select count(*) from private.group_message_edits where message_id = p_msg) || '/'
    || (select count(*) from public.chat_reports where group_message_id = p_msg and target_body <> '') || '/'
    || (select count(*) from public.chat_reports where group_message_id = p_msg) $$;
-- How many reports on a message still have the reporter's note.
create function tests.gd_notes(p_msg uuid) returns int language sql as $$
  select count(*)::int from public.chat_reports where group_message_id = p_msg and note <> '' $$;
select tests.gd_case(:'grp', :'sam', 'c89', :'kim', array[89]) as c89 \gset
select tests.gd_case(:'grp', :'sam', 'c91', :'kim', array[91]) as c91 \gset
select tests.gd_case(:'grp', :'sam', 'open too', :'kim', array[200, null]) as c_open \gset
select tests.gd_case(:'grp', :'sam', 'closed twice, 89', :'kim', array[200, 89]) as c_two89 \gset
select tests.gd_case(:'grp', :'sam', 'closed twice, 95', :'kim', array[200, 95]) as c_two95 \gset
select tests.gd_case(:'grp', :'sam', 'reopened', :'kim', array[200]) as c_reop \gset
select tests.gd_case(:'grp', :'sam', 'deleted', :'kim', array[10]) as c_del \gset
select tests.gd_case(:'grp', :'sam', 'deleted late', :'kim', array[91]) as c_late \gset
select tests.gd_case(:'grp', :'sam', 'coach also open', :'kim', array[200]) as c_mix \gset
select tests.gd_rep(:'c_mix', :'staff', null);
select tests.gd_case(:'grp', :'sam', 'coach only', :'staff', array[10]) as c_coach \gset
select tests.gd_case(:'grp', :'sam', 'coach only, deleted', :'coach', array[null]::int[]) as c_coachdel \gset
select tests.gd_case(:'grp', :'sam', 'coach only, removed', :'staff', array[null]::int[]) as c_coachrem \gset
select tests.gd_case(:'grp', :'sam', 'photo only', :'kim', array[91]) as c_photo \gset
update public.chat_reports set target_body = '', target_image_count = 1 where group_message_id = :'c_photo';
select tests.gd_rep(:'c91', :'kim', 91) as rep_lost \gset
update public.chat_reports set group_message_id = null where id = :'rep_lost';
-- No app function reopens a report; were one ever added, it would count as open.
update public.chat_reports set resolved_at = null, resolved_by = null, resolution = null where group_message_id = :'c_reop';
select tests.act_as(:'sam');
select is(tests.gd_delete(:'c_del'), 'ok', 'Sam deletes a message whose report closed 10 days ago');
select is(tests.gd_delete(:'c_coachdel'), 'ok', 'and one that only a coach reported');
reset role;
select is(tests.gd_kept(:'c_del'), '2/1/1', 'the first keeps its earlier and last words');
select is(tests.gd_kept(:'c_coachdel'), '0/1/1', 'the second only the words in the coach''s report: nobody could open the others');
select tests.act_as(:'coach');
select is(tests.gd_err(format('select public.remove_group_message(%L)', :'c_coachrem')), 'ok', 'the coach removes another only staff reported');
reset role;
select is(tests.gd_kept(:'c_coachrem'), '0/1/1', 'with the same result');
update public.chat_reports set resolved_at = now() - interval '91 days' where group_message_id = :'c_del';

-- Everything above was closed before the go-live day (the start row says now).
select is(private.group_words_expire(), 1, 'the first night touches no report, however long ago it was closed');
select is(tests.gd_kept(:'c_coach'), '0/1/1', 'only a 30-day-old version that just a coach reported goes; the coach''s report keeps its copy');
select is(tests.gd_kept(:'c91') || ' ' || tests.gd_kept(:'c_two95') || ' ' || tests.gd_kept(:'c_del'), '1/1/1 1/2/2 2/1/1', 'reports closed before go-live keep all');
select is(tests.gd_notes(:'c91') || ' ' || tests.gd_notes(:'c_two95') || ' ' || tests.gd_notes(:'c_photo'), '1 2 1', 'and their notes');
update private.group_words_start set started_at = now() - interval '89 days';
select is(private.group_words_expire(), 0, 'still nothing 89 days after go-live');
update private.group_words_start set started_at = now() - interval '1 year';
select tests.act_as(:'sam');
select is(tests.gd_delete(:'c_late'), 'ok', 'Sam deletes a message whose report closed 91 days ago');
reset role;
select is(tests.gd_kept(:'c_late'), '0/1/1', 'its earlier words go at once and its last ones are not kept');
select is(private.group_words_expire(), 12, 'the job then clears what is over 90 days');
select is(tests.gd_kept(:'c89'), '1/1/1', 'day 89: all kept');
select is(tests.gd_kept(:'c91'), '0/0/1', 'day 91: earlier words gone, report emptied');
select is(tests.gd_kept(:'c_open'), '1/2/2', 'one open report holds everything');
select is(tests.gd_kept(:'c_two89'), '1/2/2', 'closed twice: the later one counts');
select is(tests.gd_kept(:'c_two95'), '0/0/2', 'both over 90 days: gone from both');
select is(tests.gd_kept(:'c_reop'), '1/1/1', 'a reopened report holds as an open one');
select is(tests.gd_kept(:'c_mix'), '1/2/2', 'a coach''s open report holds what a member''s report opened');
select is(tests.gd_kept(:'c_del'), '0/0/1', 'a deleted message loses its last words too');
select is(tests.gd_kept(:'c_late'), '0/0/1', 'and the copy of the one deleted late goes');
select is(tests.gd_notes(:'c91') || ' ' || tests.gd_notes(:'c_two95') || ' ' || tests.gd_notes(:'c_del'), '0 0 0', 'the reporters'' notes go with the words');
select is(tests.gd_notes(:'c_photo'), 0, 'also when the message was only a photo');
select is(tests.gd_notes(:'c89') || ' ' || tests.gd_notes(:'c_two89'), '1 2', 'notes stay until 90 days after the last report was closed');
select is(tests.gd_notes(:'c_open') || ' ' || tests.gd_notes(:'c_reop') || ' ' || tests.gd_notes(:'c_mix'), '2 1 2', 'and while any report on the message is open');
select is(tests.gd_notes(:'c_coach'), 1, 'another message''s report keeps its note');
select is((select target_body || note from public.chat_reports where id = :'rep_lost'), '', 'a report whose message row is gone is emptied by its own date');
select results_eq(format('select reporter_id, target_author_id, reason, note, created_at = now() - interval ''300 days'', resolved_at = now() - interval ''91 days'', resolved_by, resolution from public.chat_reports where group_message_id = %L', :'c91'),
  format('values (%L::uuid, %L::uuid, ''spam''::text, ''''::text, true, true, %L::uuid, ''kept''::text)', :'kim', :'sam', :'sam'),
  'the report row still says who, when and how it ended');
select is((select body from public.group_messages where id = :'c91' and deleted_at is null and edited_at is null), 'c91', 'a live message keeps its text');
select is(private.group_words_expire(), 0, 'a second run finds nothing');
select id as rep91 from public.chat_reports where group_message_id = :'c91' \gset
select tests.act_as(:'coach');
select is(tests.gd_words(:'rep91'), 'ok', 'the coach can still open an emptied report');
select is((select count(*)::int from public.chat_report_earlier_words(:'rep91')), 0, 'and finds no words');
reset role;
select tests.act_as(:'zed');
select is(tests.gd_report(:'c91'), 'ok', 'a new report on the live message');
reset role;
select is((select array_agg(target_body order by created_at) from public.chat_reports where group_message_id = :'c91'), array['', 'c91'],
  'copies its words again; the emptied one stays empty');
update public.chat_reports set note = 'A new note' where group_message_id = :'c91' and resolved_at is null;
select is(private.group_words_expire(), 0, 'the job leaves the new report alone');
select is((select array_agg(note order by created_at) from public.chat_reports where group_message_id = :'c91'), array['', 'A new note'],
  'also its note');
delete from private.group_words_start;
select ok(private.chat_report_holds(now() - interval '10 years'), 'without a start day nothing is ever over');
insert into private.group_words_start default values;

-- ---------- Archived group ----------
select tests.gd_msg(:'grp', :'zed', 'Before the archive', interval '1 minute') as m_arch \gset
select tests.act_as(:'kim');
select is(tests.gd_react(:'m_arch', 'heart'), 'ok', 'Kim reacts before the archive');
reset role;
select tests.act_as(:'coach');
select public.archive_group_chat(:'grp');
reset role;
select tests.act_as(:'kim');
select is(tests.gd_react(:'m_arch', null), '22023:group_archived', 'reactions are frozen in an archived group');
select is(tests.gd_edit(:'m_kim', 'Edited'), '22023:group_archived', 'so is editing');
reset role;
select tests.act_as(:'zed');
select is(tests.gd_delete(:'m_arch'), 'ok', 'deleting your own message still works');
select is(tests.gd_delete(:'m_arch'), 'ok', 'also twice');
select is(tests.gd_delete(:'m_kim'), '42501:', 'but nobody else''s');
reset role;
select is((select count(*)::int from public.group_message_reactions where message_id = :'m_arch'), 0, 'and its reactions go with it');
select tests.act_as(:'kim');
select is(tests.gd_sees(:'m_arch'), 'line', 'the others see the line');
reset role;

-- ---------- Photo prune ----------
set local role service_role;
select ok((select array[:'sam_file', :'sam_thumb'] <@ array_agg(x) from public.group_photo_files_to_prune(1000) x),
  'the deleted message''s photo and thumbnail are listed for the prune');
reset role;
do $$
declare
  v_id uuid;
begin
  select id into v_id from vault.secrets where name = 'send_push_url';
  if v_id is null then
    perform vault.create_secret('http://gd.test/functions/v1/send-push', 'send_push_url');
  else
    perform vault.update_secret(v_id, 'http://gd.test/functions/v1/send-push');
  end if;
  select id into v_id from vault.secrets where name = 'send_push_secret';
  if v_id is null then
    perform vault.create_secret('gd-push-secret', 'send_push_secret');
  else
    perform vault.update_secret(v_id, 'gd-push-secret');
  end if;
end;
$$;
create function tests.gd_calls() returns int language sql as $$
  select count(*)::int from net.http_request_queue where url = 'http://gd.test/functions/v1/send-push'
    and convert_from(body, 'utf8')::jsonb ->> 'job' = 'group-photo-prune' $$;
select private.group_photo_prune_hourly();
select is(tests.gd_calls(), 1, 'the hourly job calls the prune while a trashed file is waiting');
-- As if the prune had removed the photo, then the thumbnail.
set local storage.allow_delete_query = 'true';
delete from storage.objects where name = :'sam_file';
select private.group_photo_prune_hourly();
select is(tests.gd_calls(), 2, 'also when only a thumbnail is left');
delete from storage.objects where name = :'sam_thumb';
select private.group_photo_prune_hourly();
select is(tests.gd_calls(), 2, 'and makes no call once the files are gone');
delete from private.group_photo_trash;
select private.group_photo_prune_hourly();
select is(tests.gd_calls(), 2, 'nor when the trash is empty');
select results_eq($$select jobname::text, schedule::text, command::text from cron.job where jobname like 'group-photo-%' order by 1$$,
  $$values ('group-photo-expire', '35 3 * * *', 'select private.group_photo_expire()'),
    ('group-photo-prune', '40 3 * * *', 'select public.push_dispatch(''group-photo-prune'')'),
    ('group-photo-prune-hourly', '52 * * * *', 'select private.group_photo_prune_hourly()')$$,
  'the nightly jobs are unchanged and the hourly one is scheduled once');

-- ---------- Account deletion ----------
delete from auth.users where id = :'sam';
select is((select count(*)::int from public.group_messages where sender_id = :'sam'), 0, 'a deleted account takes its deleted messages');
select is((select count(*)::int from private.group_message_edits where message_id in (:'m_rep', :'m_kept')), 0, 'and their earlier words');

select * from finish();
rollback;
