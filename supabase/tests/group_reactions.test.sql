begin;
select plan(155);

-- Group chat reactions and editing (migration 20261229400400; plan ~/sovafit-ops/plans/chat-actions.md §2, §4).
-- Only the functions write reactions; a reaction is visible exactly when its message is; edit is the sender's, for 15
-- minutes; an archived group freezes reactions both ways; a paused client, removed member and outsider can do nothing.

-- 'ok', or '<sqlstate>:<hint>' of the error the statement raised (run as the current role).
create function tests.gr_err(p_sql text) returns text language plpgsql as $$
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
create function tests.gr_react(p_msg uuid, p_key text) returns text language sql as $$
  select tests.gr_err(format('select public.set_group_reaction(%L, %L)', p_msg, p_key));
$$;
create function tests.gr_edit(p_msg uuid, p_body text) returns text language sql as $$
  select tests.gr_err(format('select public.edit_group_message(%L, %L)', p_msg, p_body));
$$;
create function tests.gr_seen() returns int language sql as $$ select count(*)::int from public.group_message_reactions $$;
create function tests.gr_seen_of(p_msg uuid) returns int language sql as $$
  select count(*)::int from public.group_message_reactions where message_id = p_msg and reaction is not null $$;
-- The earlier-words table and function both refused (a mismatch shows which one answered).
create function tests.gr_edits_closed(p_report uuid) returns text language sql as $$
  select tests.gr_err(format('select * from public.chat_report_earlier_words(%L)', p_report)) || '|'
    || tests.gr_err('select * from private.group_message_edits');
$$;
grant execute on function tests.gr_edits_closed(uuid) to anon, authenticated;
grant execute on function tests.gr_err(text), tests.gr_react(uuid, text), tests.gr_edit(uuid, text), tests.gr_seen(),
  tests.gr_seen_of(uuid) to anon, authenticated;

-- Fixtures (as postgres): coach (ws) with clients Sam, Kim, Zed (members), Ana (not a member); Coach 2 (ws2), Lee.
select tests.create_user('gr-coach@t.local', 'Gina Coach') as coach \gset
select tests.create_workspace('GR Coaching', :'coach') as ws \gset
select tests.create_user('gr-coach2@t.local', 'Other Coach') as coach2 \gset
select tests.create_workspace('GR Other', :'coach2') as ws2 \gset
select tests.create_user('gr-sam@t.local', 'Sam Lee') as sam \gset
select tests.create_user('gr-kim@t.local', 'Kim Park') as kim \gset
select tests.create_user('gr-zed@t.local', 'Zed Ray') as zed \gset
select tests.create_user('gr-ana@t.local', 'Ana Ruiz') as ana \gset
select tests.create_user('gr-rex@t.local', 'Rex Gone') as rex \gset
select tests.create_user('gr-lee@t.local', 'Lee Other') as lee \gset
select tests.add_client(:'ws', :'sam');
select tests.add_client(:'ws', :'kim');
select tests.add_client(:'ws', :'zed');
select tests.add_client(:'ws', :'ana');
select tests.add_client(:'ws', :'rex');
select tests.add_client(:'ws2', :'lee');
select tests.act_as(:'coach');
select public.create_group_chat(:'ws', 'Runners', array[:'sam', :'kim', :'zed']::uuid[]) as grp \gset
reset role;
insert into public.group_chat_members (group_id, workspace_id, user_id, joined_at, removed_at)
  values (:'grp', :'ws', :'rex', now() - interval '2 hours', now() - interval '1 hour');
-- Members joined two hours ago; the messages sit after that (created_at is set by hand: the test runs in one transaction).
update public.group_chat_members set joined_at = now() - interval '2 hours' where group_id = :'grp' and removed_at is null;
insert into public.group_messages (group_id, workspace_id, sender_id, body, created_at) values
  (:'grp', :'ws', :'sam', 'Sam says hi', now() - interval '1 hour'),
  (:'grp', :'ws', :'kim', 'Kim says hi', now() - interval '1 hour'),
  (:'grp', :'ws', :'coach', 'Coach says hi', now() - interval '1 hour');
-- The insert stamps created_at with now(); move them back by hand.
update public.group_messages set created_at = now() - interval '5 minutes' where group_id = :'grp';
select id as m_sam from public.group_messages where sender_id = :'sam' \gset
select id as m_kim from public.group_messages where sender_id = :'kim' \gset
select id as m_coach from public.group_messages where sender_id = :'coach' \gset

-- ---------- Privileges and structure ----------
select has_column('public', 'group_messages', 'edited_at', 'group_messages has edited_at');
select ok(not has_column_privilege('authenticated', 'public.group_messages', 'edited_at', 'insert')
  and not has_any_column_privilege('authenticated', 'public.group_messages', 'update'), 'edited_at is not writable by the apps');
select ok((select c.relrowsecurity from pg_class c where c.oid = 'public.group_message_reactions'::regclass),
  'row level security is on for group_message_reactions');
select ok(not has_table_privilege('anon', 'public.group_message_reactions', 'select'), 'anon cannot read reactions');
select ok(not has_table_privilege('authenticated', 'public.group_message_reactions', 'insert,update,delete')
  and not has_any_column_privilege('authenticated', 'public.group_message_reactions', 'insert,update'),
  'signed-in users cannot write reactions directly');
select ok(not has_function_privilege('anon', f, 'execute') and has_function_privilege('authenticated', f, 'execute'),
  f || ': signed-in users only')
from unnest(array['public.set_group_reaction(uuid, text)', 'public.edit_group_message(uuid, text)']) f;
select ok(not has_table_privilege(r, 'private.group_message_edits', 'select,insert,update,delete'), r || ' has no rights on the earlier words')
from unnest(array['anon', 'authenticated', 'service_role']) r;
select ok((select c.relrowsecurity from pg_class c where c.oid = 'private.group_message_edits'::regclass), 'row level security is on for the earlier words');
select is((select count(*)::int from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'group_message_edits'), 0,
  'the earlier words are not in Realtime');
select ok(not has_function_privilege('anon', 'public.chat_report_earlier_words(uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.chat_report_earlier_words(uuid)', 'execute'),
  'chat_report_earlier_words: signed-in users only');
select ok(not has_function_privilege('authenticated', 'private.group_message_for_action(uuid)', 'execute'),
  'the shared loader is private');
select policies_are('public', 'group_message_reactions', array['group_message_reactions_select', 'coach_two_step'],
  'reactions have a select policy and the two-step policy only');
select ok(exists (select 1 from pg_policy where polrelid = 'public.group_message_reactions'::regclass
  and polname = 'coach_two_step' and not polpermissive), 'the two-step policy is restrictive');
select is((select array_agg(t.tgname::text order by t.tgname::text) from pg_trigger t
  where t.tgrelid = 'public.group_message_reactions'::regclass and not t.tgisinternal),
  array['billing_client_lock', 'billing_client_lock_delete'], 'both billing lock triggers are on the table');
select is((select count(*)::int from pg_publication_tables where pubname = 'supabase_realtime'
  and schemaname = 'public' and tablename = 'group_message_reactions'), 1, 'reactions are in the realtime publication');
select is((select count(*)::int from pg_index i where i.indrelid = 'public.group_message_reactions'::regclass
  and i.indkey[0] = (select attnum from pg_attribute where attrelid = i.indrelid and attname = 'user_id')), 1,
  'user_id has an index');

-- ---------- One reaction per person ----------
select tests.act_as(:'sam');
select is(tests.gr_react(:'m_kim', 'fire'), 'ok', 'a member reacts to a message');
select is(tests.gr_react(:'m_kim', 'heart'), 'ok', 'and changes it');
select is((select count(*)::int from public.group_message_reactions where message_id = :'m_kim' and user_id = :'sam'), 1,
  'still one row for Sam');
select is((select reaction from public.group_message_reactions where message_id = :'m_kim' and user_id = :'sam'), 'heart',
  'the new key replaced the old');
select is(tests.gr_react(:'m_kim', 'thumbsup'), '22023:bad_reaction', 'a seventh key is refused');
select is(tests.gr_react(:'m_sam', 'clap'), 'ok', 'Sam can react to his own message');
select is(tests.gr_react(:'m_kim', null), 'ok', 'null takes it off');
select is((select reaction from public.group_message_reactions where message_id = :'m_kim' and user_id = :'sam'), null,
  'the row stays, set to null');
select is(tests.gr_seen_of(:'m_kim'), 0, 'and counts for nothing');
select is(tests.gr_react(:'m_coach', null), 'ok', 'taking off a reaction never made is fine');
select is((select count(*)::int from public.group_message_reactions where message_id = :'m_coach'), 0, 'and writes no row');
select is(tests.gr_react(:'m_kim', 'party'), 'ok', 'reacting again reuses the row');
select is((select count(*)::int from public.group_message_reactions where message_id = :'m_kim' and user_id = :'sam'), 1,
  'still one row');
select is(tests.gr_react(:'m_kim', 'party'), 'ok', 'the same key twice is harmless');
reset role;

-- Kim and the coach also react.
select tests.act_as(:'kim');
select is(tests.gr_react(:'m_kim', 'fire'), 'ok', 'Kim reacts to her own message');
select is(tests.gr_react(:'m_sam', 'muscle'), 'ok', 'and to Sam''s');
select is(tests.gr_seen_of(:'m_kim'), 2, 'Kim sees both reactions on her message');
select is(tests.gr_seen_of(:'m_sam'), 2, 'and both on Sam''s');
reset role;
select tests.act_as(:'coach');
select is(tests.gr_react(:'m_sam', 'heart'), 'ok', 'the coach reacts, with no member row');
select is(tests.gr_seen_of(:'m_sam'), 3, 'and sees every reaction');
reset role;

-- ---------- Nobody writes directly ----------
select tests.act_as(:'sam');
select is(tests.gr_err(format('insert into public.group_message_reactions (message_id, group_id, workspace_id, user_id, reaction) values (%L, %L, %L, %L, %L)',
  :'m_kim', :'grp', :'ws', :'sam', 'fire')), '42501:', 'a member cannot insert a reaction directly');
select is(tests.gr_err(format('update public.group_message_reactions set reaction = %L where message_id = %L', 'fire', :'m_kim')),
  '42501:', 'nor update one');
select is(tests.gr_err('delete from public.group_message_reactions'), '42501:', 'nor delete one');
select is(tests.gr_err(format('update public.group_messages set body = %L where id = %L', 'Hacked', :'m_sam')), '42501:',
  'nor update a message directly');
select is(tests.gr_err(format('update public.group_messages set edited_at = now() where id = %L', :'m_sam')), '42501:',
  'nor set edited_at');
reset role;
select tests.act_as(:'coach');
select is(tests.gr_err(format('insert into public.group_message_reactions (message_id, group_id, workspace_id, user_id, reaction) values (%L, %L, %L, %L, %L)',
  :'m_kim', :'grp', :'ws', :'coach', 'fire')), '42501:', 'a coach cannot insert directly either');
select is(tests.gr_err('delete from public.group_message_reactions'), '42501:', 'nor delete');
reset role;
select tests.act_as_anon();
select is(tests.gr_err(format('select public.set_group_reaction(%L, %L)', :'m_kim', 'fire')), '42501:', 'anon cannot react');
select is(tests.gr_err(format('select public.edit_group_message(%L, %L)', :'m_sam', 'Hacked')), '42501:', 'nor edit');
select is(tests.gr_err('select count(*) from public.group_message_reactions'), '42501:', 'nor read');
reset role;
select is((select count(*)::int from public.group_message_reactions where reaction is not null), 5, 'five reactions stand after all that');

-- ---------- Outsiders ----------
select tests.act_as(:'ana');
select is(tests.gr_seen(), 0, 'a client who is not a member sees no reactions');
select is(tests.gr_react(:'m_sam', 'fire'), '42501:', 'cannot react');
select is(tests.gr_edit(:'m_sam', 'x'), '42501:', 'cannot edit');
reset role;
select tests.act_as(:'lee');
select is(tests.gr_seen(), 0, 'a client of another workspace sees none');
select is(tests.gr_react(:'m_sam', 'fire'), '42501:', 'cannot react');
select is(tests.gr_edit(:'m_sam', 'x'), '42501:', 'cannot edit');
reset role;
select tests.act_as(:'coach2');
select is(tests.gr_seen(), 0, 'another workspace''s coach sees none');
select is(tests.gr_react(:'m_sam', 'fire'), '42501:', 'cannot react');
select is(tests.gr_edit(:'m_sam', 'x'), '42501:', 'cannot edit');
select is(tests.gr_react(gen_random_uuid(), 'fire'), '42501:', 'an unknown message looks the same');
reset role;
-- A coach whose session has not done two-step sees and can do nothing.
select tests.act_as_session(:'coach', gen_random_uuid());
select is(tests.gr_seen(), 0, 'a coach without two-step sees no reactions');
select is(tests.gr_react(:'m_sam', 'fire'), '42501:', 'and cannot react');
reset role;

-- ---------- Editing ----------
select tests.act_as(:'sam');
select is(tests.gr_edit(:'m_sam', 'Sam edited'), 'ok', 'the sender edits');
reset role;
select is((select body from public.group_messages where id = :'m_sam'), 'Sam edited', 'the words changed');
select isnt((select edited_at from public.group_messages where id = :'m_sam'), null, 'and edited_at is set');
select tests.act_as(:'coach');
select is(tests.gr_edit(:'m_sam', 'Coach edits Sam'), '42501:', 'a coach cannot edit a client''s words');
reset role;
select tests.act_as(:'kim');
select is(tests.gr_edit(:'m_sam', 'Kim edits Sam'), '42501:', 'nor can another member');
select is(tests.gr_edit(:'m_kim', repeat('x', 4001)), '22023:bad_body', 'text over 4000 characters is refused');
select is(tests.gr_edit(:'m_kim', '   '), '22023:bad_body', 'blank text is refused');
select is(tests.gr_edit(:'m_kim', null), '22023:bad_body', 'null text is refused');
select is(tests.gr_edit(:'m_kim', repeat('x', 4000)), 'ok', '4000 characters is fine');
reset role;
select is((select edited_at is null from public.group_messages where id = :'m_coach'), true, 'an untouched message has no edited_at');
select tests.act_as(:'coach');
select is(tests.gr_edit(:'m_coach', 'Coach says hi'), 'ok', 'saving the same words is accepted');
reset role;
select is((select edited_at is null from public.group_messages where id = :'m_coach'), true, 'and changes nothing');
select tests.act_as(:'coach');
select is(tests.gr_edit(:'m_coach', 'Coach changed'), 'ok', 'a coach edits their own message');
reset role;
select is((select edited_at is not null from public.group_messages where id = :'m_coach'), true, 'and it is marked edited');

-- Fifteen minutes, by the server's created_at.
update public.group_messages set created_at = clock_timestamp() - interval '14 minutes 59 seconds' where id = :'m_sam';
select tests.act_as(:'sam');
select is(tests.gr_edit(:'m_sam', 'Just in time'), 'ok', 'at 14:59 the edit passes');
reset role;
update public.group_messages set created_at = clock_timestamp() - interval '15 minutes 1 second' where id = :'m_sam';
select tests.act_as(:'sam');
select is(tests.gr_edit(:'m_sam', 'Too late'), '22023:edit_too_late', 'at 15:01 it is refused');
select is(tests.gr_react(:'m_sam', 'fire'), 'ok', 'but reacting has no time limit');
reset role;
select is((select body from public.group_messages where id = :'m_sam'), 'Just in time', 'the late edit changed nothing');

-- ---------- Blocks ----------
insert into public.community_blocks (workspace_id, blocker_id, blocked_id) values (:'ws', :'kim', :'sam');
select tests.act_as(:'kim');
select is(tests.gr_react(:'m_sam', 'fire'), '42501:', 'Kim cannot react to a message of Sam, whom she blocked');
select is((select count(*)::int from public.group_message_reactions where user_id = :'sam'), 0,
  'and sees none of Sam''s reactions, even on her own message');
select is(tests.gr_seen_of(:'m_kim'), 1, 'only her own is left there');
reset role;
select tests.act_as(:'zed');
select is(tests.gr_seen_of(:'m_kim'), 2, 'someone who did not block Sam still sees them');
reset role;
select tests.act_as(:'coach');
select is((select count(*)::int from public.group_message_reactions where user_id = :'sam'), 2, 'the coach sees all of Sam''s reactions');
reset role;
delete from public.community_blocks where blocker_id = :'kim';

-- ---------- Removed, left and re-added ----------
update public.group_chat_members set removed_at = now() where group_id = :'grp' and user_id = :'zed';
select tests.act_as(:'zed');
select is(tests.gr_seen(), 0, 'a removed member sees no reactions');
select is(tests.gr_react(:'m_sam', 'fire'), '42501:', 'cannot react');
select is(tests.gr_edit(:'m_sam', 'x'), '42501:', 'cannot edit');
reset role;
-- Back in the group two minutes ago: everything earlier stays hidden, newer messages are open.
update public.group_chat_members set removed_at = null, joined_at = now() - interval '2 minutes'
  where group_id = :'grp' and user_id = :'zed';
insert into public.group_messages (group_id, workspace_id, sender_id, body, created_at)
  values (:'grp', :'ws', :'kim', 'After zed returned', now() - interval '10 minutes');
update public.group_messages set created_at = now() - interval '1 minute' where body = 'After zed returned';
select id as m_new from public.group_messages where body = 'After zed returned' \gset
select tests.act_as(:'kim');
select is(tests.gr_react(:'m_new', 'clap'), 'ok', 'Kim reacts to the new message');
reset role;
select tests.act_as(:'zed');
select is(tests.gr_seen(), 1, 'a re-added member sees only reactions on messages since their new joined_at');
select is(tests.gr_react(:'m_kim', 'fire'), '42501:', 'cannot react to an earlier message');
select is(tests.gr_react(:'m_new', 'fire'), 'ok', 'can react to a later one');
reset role;

-- ---------- A paused client while the billing lock is on ----------
update public.app_config set billing_enforced = true, billing_lock_min_build = 1, ios_min_build = greatest(ios_min_build, 1);
insert into public.paused_clients (workspace_id, user_id) values (:'ws', :'kim');
select tests.act_as(:'kim');
select is(tests.gr_seen(), 0, 'a paused client sees no reactions');
select is(tests.gr_react(:'m_sam', 'fire'), '42501:', 'cannot react');
select is(tests.gr_edit(:'m_kim', 'Paused edit'), '42501:', 'cannot edit');
reset role;
delete from public.paused_clients where user_id = :'kim';
update public.app_config set billing_enforced = false, billing_lock_min_build = null;
select tests.act_as(:'kim');
select is(tests.gr_edit(:'m_kim', 'Unpaused edit'), 'ok', 'unpaused, she can edit again');
reset role;

-- ---------- Deleted messages (coach-removed today; own delete comes with the next migration) ----------
update public.group_messages set deleted_at = now(), deleted_by = :'coach', body = '' where id = :'m_new';
select tests.act_as(:'kim');
select is(tests.gr_edit(:'m_new', 'Back from the dead'), '22023:message_gone', 'the sender cannot edit a removed message');
select is(tests.gr_react(:'m_new', 'fire'), '22023:message_gone', 'nor react to it');
reset role;
select tests.act_as(:'sam');
select is(tests.gr_react(:'m_new', 'fire'), '22023:message_gone', 'another member is told it is gone too');
select is(tests.gr_seen_of(:'m_new'), 0, 'and sees no reactions on it');
reset role;
select tests.act_as(:'coach');
select is(tests.gr_react(:'m_new', 'fire'), '22023:message_gone', 'the coach is told it is gone');
reset role;

-- ---------- Rate limit ----------
insert into public.group_messages (group_id, workspace_id, sender_id, body, created_at)
  values (:'grp', :'ws', :'coach', 'Rate test', now() - interval '5 minutes');
update public.group_messages set created_at = now() - interval '30 seconds' where body = 'Rate test';
select id as m_rate from public.group_messages where body = 'Rate test' \gset
select tests.act_as(:'zed');
select is((select count(*)::int from generate_series(1, 29) g where tests.gr_react(:'m_rate', case when g % 2 = 0 then 'fire' else 'heart' end) = 'ok'), 29,
  '29 changes are fine (one was made above, so 30 in all)');
select is(tests.gr_react(:'m_rate', 'clap'), 'PT429:Wait a minute and try again.', 'the 31st in a minute is refused');
reset role;

-- ---------- Reported, then edited; edit rate limit ----------
insert into public.group_messages (group_id, workspace_id, sender_id, body)
  values (:'grp', :'ws', :'zed', 'Original words');
update public.group_messages set created_at = now() - interval '30 seconds' where body = 'Original words';
select id as m_z from public.group_messages where body = 'Original words' \gset
select tests.act_as(:'kim');
select is(tests.gr_err(format('select public.report_group_message(%L, %L)', :'m_z', 'spam')), 'ok', 'Kim reports Zed''s message');
reset role;
select tests.act_as(:'zed');
select is(tests.gr_edit(:'m_z', 'Changed words'), 'ok', 'Zed then edits it');
reset role;
select tests.act_as(:'coach');
select is((select target_body from public.chat_reports where group_message_id = :'m_z'), 'Original words',
  'the coach still reads the original words in the report');
reset role;
select tests.act_as(:'zed');
select is((select count(*)::int from public.chat_reports), 0, 'the sender cannot read the report');
reset role;
select tests.act_as(:'sam');
select is((select count(*)::int from public.chat_reports), 0, 'nor can another member');
reset role;
select tests.act_as(:'zed');
select is((select count(*)::int from generate_series(1, 9) g where tests.gr_edit(:'m_z', 'Words ' || g) = 'ok'), 9,
  'ten edits in a minute pass (one made above)');
select is(tests.gr_edit(:'m_z', 'One too many'), 'PT429:Wait a minute and try again.', 'the 11th is refused');
reset role;
select is((select body from public.group_messages where id = :'m_z'), 'Words 9', 'the refused edit changed nothing');

-- ---------- Earlier words ----------
insert into public.group_messages (group_id, workspace_id, sender_id, body)
  values (:'grp', :'ws', :'sam', 'Version 0');
update public.group_messages set created_at = now() - interval '30 seconds' where body = 'Version 0';
select id as m_e from public.group_messages where body = 'Version 0' \gset
select tests.act_as(:'sam');
select is(tests.gr_edit(:'m_e', 'Version 1'), 'ok', 'Sam edits (1)');
select is(tests.gr_edit(:'m_e', 'Version 2'), 'ok', 'and again (2)');
reset role;
update private.group_message_edits set replaced_at = now() - interval '3 minutes' where message_id = :'m_e' and body = 'Version 0';
update private.group_message_edits set replaced_at = now() - interval '2 minutes' where message_id = :'m_e' and body = 'Version 1';
select tests.act_as(:'kim');
select is(tests.gr_err(format('select public.report_group_message(%L, %L)', :'m_e', 'spam')), 'ok', 'Kim reports it');
reset role;
select id as rep_e from public.chat_reports where group_message_id = :'m_e' \gset
update public.chat_reports set created_at = now() - interval '1 minute' where id = :'rep_e';
select tests.act_as(:'sam');
select is(tests.gr_edit(:'m_e', 'Version 3'), 'ok', 'Sam edits again after the report (3)');
select is(tests.gr_edit(:'m_e', 'Version 3'), 'ok', 'saving the same words again');
reset role;
update private.group_message_edits set replaced_at = now() where message_id = :'m_e' and body = 'Version 2';
select is((select array_agg(body order by replaced_at) from private.group_message_edits where message_id = :'m_e'),
  array['Version 0', 'Version 1', 'Version 2'], 'each real change stored the words it replaced, the unchanged save nothing');

-- Nobody but the coach reads them: not from the table, not through the function.
select tests.act_as(:'sam');
select is(tests.gr_edits_closed(:'rep_e'), '42501:|42501:', 'the sender cannot read them');
reset role;
select tests.act_as(:'kim');
select is(tests.gr_edits_closed(:'rep_e'), '42501:|42501:', 'nor the reporter');
reset role;
select tests.act_as(:'zed');
select is(tests.gr_edits_closed(:'rep_e'), '42501:|42501:', 'nor another member');
reset role;
insert into public.community_blocks (workspace_id, blocker_id, blocked_id) values (:'ws', :'zed', :'sam');
select tests.act_as(:'zed');
select is(tests.gr_edits_closed(:'rep_e'), '42501:|42501:', 'nor a member who blocked the sender');
reset role;
delete from public.community_blocks where blocker_id = :'zed';
select tests.act_as(:'rex');
select is(tests.gr_edits_closed(:'rep_e'), '42501:|42501:', 'nor a removed member');
reset role;
select tests.act_as(:'lee');
select is(tests.gr_edits_closed(:'rep_e'), '42501:|42501:', 'nor a client of another workspace');
reset role;
select tests.act_as(:'coach2');
select is(tests.gr_edits_closed(:'rep_e'), '42501:|42501:', 'nor another workspace''s coach');
reset role;
select tests.act_as_anon();
select is(tests.gr_edits_closed(:'rep_e'), '42501:|42501:', 'nor anon');
reset role;
select tests.act_as_session(:'coach', gen_random_uuid());
select is(tests.gr_edits_closed(:'rep_e'), '42501:|42501:', 'nor a coach who has not done two-step');
reset role;
select tests.act_as(:'coach');
select is(tests.gr_err('select * from private.group_message_edits'), '42501:', 'the coach cannot read the table either');
select is(tests.gr_err(format('select * from public.chat_report_earlier_words(%L)', gen_random_uuid())), '42501:',
  'no report, no way to read');
select is((select array_agg(body order by replaced_at) from public.chat_report_earlier_words(:'rep_e')),
  array['Version 0', 'Version 1', 'Version 2'], 'the coach reads every earlier version in order, also one replaced after the report');
select is((select array_agg(body order by replaced_at) from public.chat_report_earlier_words(:'rep_e') where replaced_at > (
    select created_at from public.chat_reports where id = :'rep_e')), array['Version 2'], 'and its time shows it came after the report');
select is((select count(*)::int from public.chat_report_earlier_words((select id from public.chat_reports where group_message_id = :'m_z'))), 10,
  'words changed after a report cannot be hidden by changing them back');
-- A coach's own report works, but never opens the earlier words.
select is(tests.gr_err(format('select public.report_group_message(%L, %L)', :'m_e', 'spam')), 'ok', 'the coach can report it too');
reset role;
select id as rep_c from public.chat_reports where group_message_id = :'m_e' and reporter_id = :'coach' \gset
select tests.create_user('gr-staff@t.local', 'Staff Member') as staff \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws', :'staff', 'staff');
insert into public.chat_reports (workspace_id, group_id, group_message_id, reporter_id, target_author_id, reason)
  values (:'ws', :'grp', :'m_e', :'staff', :'sam', 'spam') returning id as rep_s \gset
select tests.act_as(:'coach');
select is(tests.gr_err(format('select * from public.chat_report_earlier_words(%L)', :'rep_c')), '42501:', 'an owner''s own report opens nothing');
select is(tests.gr_err(format('select * from public.chat_report_earlier_words(%L)', :'rep_s')), '42501:', 'nor does a staff member''s');
select is((select count(*)::int from public.chat_report_earlier_words(:'rep_e')), 3, 'the member''s report still does');
select ok((select count(*) = 2 from public.chat_reports where id in (:'rep_c', :'rep_s')), 'and the coaches'' reports are in the queue');
select is(tests.gr_err(format('select public.remove_group_message(%L)', :'m_e')), 'ok', 'the coach removes the reported message');
select is((select array_agg(body order by replaced_at) from public.chat_report_earlier_words(:'rep_e')),
  array['Version 0', 'Version 1', 'Version 2', 'Version 3'], 'its earlier words are still there for the report, with the last ones');
reset role;

-- Refused edits stored nothing.
select is((select count(*)::int from private.group_message_edits where message_id = :'m_sam'), 2,
  'late and not-the-sender attempts stored nothing');
select is((select count(*)::int from private.group_message_edits where message_id = :'m_kim'), 2,
  'refused texts stored nothing');
select is((select count(*)::int from private.group_message_edits where message_id = :'m_z'), 10,
  'the edit over the limit stored nothing');

-- ---------- Archived: reactions frozen both ways, reading stays ----------
select tests.act_as(:'sam');
select is(tests.gr_react(:'m_kim', 'fire'), 'ok', 'Sam has a reaction before the archive');
reset role;
select tests.act_as(:'coach');
select is(tests.gr_err(format('select public.archive_group_chat(%L)', :'grp')), 'ok', 'the coach archives the group');
select is(tests.gr_react(:'m_kim', 'fire'), '22023:group_archived', 'the coach cannot react in it');
select is(tests.gr_edit(:'m_coach', 'Edit after archive'), '22023:group_archived', 'nor edit');
reset role;
select tests.act_as(:'sam');
select is(tests.gr_react(:'m_kim', 'heart'), '22023:group_archived', 'a member cannot add or change a reaction');
select is(tests.gr_react(:'m_kim', null), '22023:group_archived', 'nor take one off');
select is(tests.gr_edit(:'m_sam', 'Edit after archive'), '22023:group_archived', 'nor edit (even inside the time)');
select is((select reaction from public.group_message_reactions where message_id = :'m_kim' and user_id = :'sam'), 'fire',
  'his reaction is untouched');
select ok(tests.gr_seen() > 0, 'members still read reactions in an archived group');
reset role;

-- ---------- Cleanup rules ----------
select is((select count(*)::int from public.group_message_reactions where message_id = :'m_kim') > 0, true, 'Kim''s message has reactions');
delete from public.group_messages where id = :'m_kim';
select is((select count(*)::int from public.group_message_reactions where message_id = :'m_kim'), 0,
  'reactions go with their message');
select is((select count(*)::int from private.group_message_edits where message_id in (:'m_sam', :'m_e')), 6,
  'Sam''s messages have earlier words');
delete from auth.users where id = :'sam';
select is((select count(*)::int from private.group_message_edits where message_id in (:'m_sam', :'m_e')), 0,
  'deleting his account removes them with his messages');
select is((select count(*)::int from public.group_message_reactions where user_id = :'sam'), 0,
  'a deleted account takes its reactions with it');

select * from finish();
rollback;
