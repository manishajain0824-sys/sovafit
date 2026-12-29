begin;
select plan(127);

-- Private chat reactions and editing (migration 20261229200000; plan ~/sovafit-ops/plans/chat-actions.md §3, §4).
-- Only the functions write reactions; a reaction is visible exactly when its message is; edit is the sender's, for 15
-- minutes; a paused or removed client, an outsider and a coach without two-step can do nothing.

-- 'ok', or '<sqlstate>:<hint>' of the error the statement raised (run as the current role).
create function tests.pr_err(p_sql text) returns text language plpgsql as $$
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
create function tests.pr_react(p_msg uuid, p_key text) returns text language sql as $$
  select tests.pr_err(format('select public.set_message_reaction(%L, %L)', p_msg, p_key));
$$;
create function tests.pr_edit(p_msg uuid, p_body text) returns text language sql as $$
  select tests.pr_err(format('select public.edit_message(%L, %L)', p_msg, p_body));
$$;
create function tests.pr_seen() returns int language sql as $$ select count(*)::int from public.message_reactions $$;
create function tests.pr_seen_of(p_msg uuid) returns int language sql as $$
  select count(*)::int from public.message_reactions where message_id = p_msg and reaction is not null $$;
create function tests.pr_pushes() returns int language sql security definer as $$ select count(*)::int from public.push_outbox $$;
grant execute on function tests.pr_err(text), tests.pr_react(uuid, text), tests.pr_edit(uuid, text), tests.pr_seen(),
  tests.pr_seen_of(uuid), tests.pr_pushes() to anon, authenticated;

-- Fixtures (as postgres): coach (ws) with clients Sam and Kim; Coach 2 (ws2) with Lee.
select tests.create_user('pr-coach@t.local', 'Gina Coach') as coach \gset
select tests.create_workspace('PR Coaching', :'coach') as ws \gset
select tests.create_user('pr-coach2@t.local', 'Other Coach') as coach2 \gset
select tests.create_workspace('PR Other', :'coach2') as ws2 \gset
select tests.create_user('pr-sam@t.local', 'Sam Lee') as sam \gset
select tests.create_user('pr-kim@t.local', 'Kim Park') as kim \gset
select tests.create_user('pr-lee@t.local', 'Lee Other') as lee \gset
select tests.add_client(:'ws', :'sam');
select tests.add_client(:'ws', :'kim');
select tests.add_client(:'ws2', :'lee');
insert into public.conversations (workspace_id, client_id) values (:'ws', :'sam'), (:'ws', :'kim'), (:'ws2', :'lee');
select id as c_sam from public.conversations where client_id = :'sam' \gset
select id as c_kim from public.conversations where client_id = :'kim' \gset
select id as c_lee from public.conversations where client_id = :'lee' \gset
insert into public.messages (conversation_id, sender_id, body) values
  (:'c_sam', :'sam', 'Sam says hi'),
  (:'c_sam', :'coach', 'Coach says hi'),
  (:'c_kim', :'kim', 'Kim says hi'),
  (:'c_lee', :'lee', 'Lee says hi');
-- A photo-only message from Sam.
insert into public.messages (conversation_id, sender_id, body, image_paths)
  values (:'c_sam', :'sam', '', array[:'ws' || '/' || :'c_sam' || '/pic.webp']);
update public.messages set created_at = now() - interval '5 minutes';
select id as m_sam from public.messages where body = 'Sam says hi' \gset
select id as m_coach from public.messages where body = 'Coach says hi' \gset
select id as m_kim from public.messages where body = 'Kim says hi' \gset
select id as m_lee from public.messages where body = 'Lee says hi' \gset
select id as m_pic from public.messages where cardinality(image_paths) = 1 \gset

-- ---------- Privileges and structure ----------
select has_column('public', 'messages', 'edited_at', 'messages has edited_at');
select has_column('public', 'messages', 'deleted_at', 'messages has deleted_at');
select ok(not has_column_privilege('authenticated', 'public.messages', 'edited_at', 'insert')
  and not has_column_privilege('authenticated', 'public.messages', 'deleted_at', 'insert')
  and not has_any_column_privilege('authenticated', 'public.messages', 'update'), 'the apps cannot write edited_at or deleted_at');
select ok((select c.relrowsecurity from pg_class c where c.oid = 'public.message_reactions'::regclass),
  'row level security is on for message_reactions');
select ok(not has_table_privilege('anon', 'public.message_reactions', 'select'), 'anon cannot read reactions');
select ok(not has_table_privilege('authenticated', 'public.message_reactions', 'insert,update,delete')
  and not has_any_column_privilege('authenticated', 'public.message_reactions', 'insert,update'),
  'signed-in users cannot write reactions directly');
select ok(not has_function_privilege('anon', f, 'execute') and has_function_privilege('authenticated', f, 'execute'),
  f || ': signed-in users only')
from unnest(array['public.set_message_reaction(uuid, text)', 'public.edit_message(uuid, text)']) f;
select ok(not has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute'),
  f || ' is private')
from unnest(array['private.message_for_action(uuid)', 'private.can_see_message(public.messages)']) f;
select policies_are('public', 'message_reactions', array['message_reactions_select', 'coach_two_step'],
  'reactions have a select policy and the two-step policy only');
select ok(exists (select 1 from pg_policy where polrelid = 'public.message_reactions'::regclass
  and polname = 'coach_two_step' and not polpermissive), 'the two-step policy is restrictive');
select is((select array_agg(t.tgname::text order by t.tgname::text) from pg_trigger t
  where t.tgrelid = 'public.message_reactions'::regclass and not t.tgisinternal),
  array['billing_client_lock', 'billing_client_lock_delete'], 'both billing lock triggers are on the table');
select is((select count(*)::int from pg_publication_tables where pubname = 'supabase_realtime'
  and schemaname = 'public' and tablename = 'message_reactions'), 1, 'reactions are in the realtime publication');
select is((select count(*)::int from pg_index i where i.indrelid = 'public.message_reactions'::regclass
  and i.indkey[0] = (select attnum from pg_attribute where attrelid = i.indrelid and attname = 'user_id')), 1,
  'user_id has an index');
select is((select count(*)::int from pg_index i where i.indrelid = 'public.message_reactions'::regclass
  and i.indkey[0] = (select attnum from pg_attribute where attrelid = i.indrelid and attname = 'conversation_id')), 1,
  'conversation_id has an index');

-- ---------- One reaction per person ----------
select tests.act_as(:'sam');
select is(tests.pr_react(:'m_coach', 'fire'), 'ok', 'the client reacts to the coach''s message');
select is(tests.pr_react(:'m_coach', 'heart'), 'ok', 'and changes it');
select is((select count(*)::int from public.message_reactions where message_id = :'m_coach' and user_id = :'sam'), 1,
  'still one row for Sam');
select is((select reaction from public.message_reactions where message_id = :'m_coach' and user_id = :'sam'), 'heart',
  'the new key replaced the old');
select is(tests.pr_react(:'m_coach', 'thumbsup'), '22023:bad_reaction', 'a seventh key is refused');
select is(tests.pr_react(:'m_sam', 'clap'), 'ok', 'Sam can react to his own message');
select is(tests.pr_react(:'m_coach', null), 'ok', 'null takes it off');
select is((select reaction from public.message_reactions where message_id = :'m_coach' and user_id = :'sam'), null,
  'the row stays, set to null');
select is(tests.pr_seen_of(:'m_coach'), 0, 'and counts for nothing');
select is(tests.pr_react(:'m_sam', null), 'ok', 'a reaction was made there, taking it off works');
select is(tests.pr_react(:'m_pic', null), 'ok', 'taking off a reaction never made is fine');
select is((select count(*)::int from public.message_reactions where message_id = :'m_pic'), 0, 'and writes no row');
select is(tests.pr_react(:'m_coach', 'party'), 'ok', 'reacting again reuses the row');
select is((select count(*)::int from public.message_reactions where message_id = :'m_coach' and user_id = :'sam'), 1,
  'still one row');
select is(tests.pr_react(:'m_coach', 'party'), 'ok', 'the same key twice is harmless');
select is(tests.pr_react(:'m_pic', 'laugh'), 'ok', 'a photo-only message takes a reaction too');
select is(tests.pr_react(:'m_sam', 'clap'), 'ok', 'Sam reacts to his own message again');
reset role;
select tests.act_as(:'coach');
select is(tests.pr_react(:'m_sam', 'heart'), 'ok', 'the coach reacts to the client''s message');
select is(tests.pr_seen_of(:'m_sam'), 2, 'and sees both on it');
select is(tests.pr_seen_of(:'m_coach'), 1, 'and the client''s reaction to the coach''s message');
reset role;
select tests.act_as(:'sam');
select is(tests.pr_seen_of(:'m_sam'), 2, 'the client sees the coach''s reaction on their own message');
reset role;

-- ---------- Nobody writes directly ----------
select tests.act_as(:'sam');
select is(tests.pr_err(format('insert into public.message_reactions (message_id, conversation_id, workspace_id, user_id, reaction) values (%L, %L, %L, %L, %L)',
  :'m_coach', :'c_sam', :'ws', :'sam', 'fire')), '42501:', 'a client cannot insert a reaction directly');
select is(tests.pr_err(format('update public.message_reactions set reaction = %L where message_id = %L', 'fire', :'m_coach')),
  '42501:', 'nor update one');
select is(tests.pr_err('delete from public.message_reactions'), '42501:', 'nor delete one');
select is(tests.pr_err(format('update public.messages set body = %L where id = %L', 'Hacked', :'m_sam')), '42501:',
  'nor update a message directly');
select is(tests.pr_err(format('update public.messages set edited_at = now() where id = %L', :'m_sam')), '42501:',
  'nor set edited_at');
select is(tests.pr_err(format('update public.messages set deleted_at = now() where id = %L', :'m_sam')), '42501:',
  'nor deleted_at');
reset role;
select tests.act_as(:'coach');
select is(tests.pr_err(format('insert into public.message_reactions (message_id, conversation_id, workspace_id, user_id, reaction) values (%L, %L, %L, %L, %L)',
  :'m_sam', :'c_sam', :'ws', :'coach', 'fire')), '42501:', 'a coach cannot insert directly either');
select is(tests.pr_err('delete from public.message_reactions'), '42501:', 'nor delete');
select is(tests.pr_err(format('update public.messages set body = %L where id = %L', 'Hacked', :'m_coach')), '42501:',
  'nor update a message directly');
reset role;
select tests.act_as_anon();
select is(tests.pr_react(:'m_sam', 'fire'), '42501:', 'anon cannot react');
select is(tests.pr_edit(:'m_sam', 'Hacked'), '42501:', 'nor edit');
select is(tests.pr_err('select count(*) from public.message_reactions'), '42501:', 'nor read');
reset role;
select is((select count(*)::int from public.message_reactions where reaction is not null), 4, 'four reactions stand after all that');

-- ---------- Outsiders ----------
select tests.act_as(:'kim');
select is(tests.pr_seen(), 0, 'another client of the same coach sees no reactions in Sam''s chat');
select is(tests.pr_react(:'m_sam', 'fire'), '42501:', 'cannot react');
select is(tests.pr_edit(:'m_sam', 'x'), '42501:', 'cannot edit');
reset role;
select tests.act_as(:'lee');
select is(tests.pr_seen(), 0, 'a client of another workspace sees none');
select is(tests.pr_react(:'m_sam', 'fire'), '42501:', 'cannot react');
select is(tests.pr_edit(:'m_sam', 'x'), '42501:', 'cannot edit');
reset role;
select tests.act_as(:'coach2');
select is(tests.pr_seen(), 0, 'another workspace''s coach sees none');
select is(tests.pr_react(:'m_sam', 'fire'), '42501:', 'cannot react');
select is(tests.pr_edit(:'m_sam', 'x'), '42501:', 'cannot edit');
select is(tests.pr_react(gen_random_uuid(), 'fire'), '42501:', 'an unknown message looks the same');
reset role;
-- A coach whose session has not done two-step sees and can do nothing.
select tests.act_as_session(:'coach', gen_random_uuid());
select is(tests.pr_seen(), 0, 'a coach without two-step sees no reactions');
select is(tests.pr_react(:'m_sam', 'fire'), '42501:', 'and cannot react');
select is(tests.pr_edit(:'m_coach', 'x'), '42501:', 'nor edit');
select is(tests.pr_err(format('insert into public.message_reactions (message_id, conversation_id, workspace_id, user_id, reaction) values (%L, %L, %L, %L, %L)',
  :'m_sam', :'c_sam', :'ws', :'coach', 'fire')), '42501:', 'nor insert directly');
reset role;

-- ---------- Editing ----------
select tests.act_as(:'sam');
select is(tests.pr_edit(:'m_sam', 'Sam edited'), 'ok', 'the sender edits');
reset role;
select is((select body from public.messages where id = :'m_sam'), 'Sam edited', 'the words changed');
select isnt((select edited_at from public.messages where id = :'m_sam'), null, 'and edited_at is set');
select is((select deleted_at from public.messages where id = :'m_sam'), null, 'deleted_at stays empty');
select tests.act_as(:'coach');
select is(tests.pr_edit(:'m_sam', 'Coach edits Sam'), '42501:', 'a coach cannot edit a client''s words');
reset role;
select tests.act_as(:'sam');
select is(tests.pr_edit(:'m_coach', 'Sam edits coach'), '42501:', 'nor a client the coach''s');
select is(tests.pr_edit(:'m_sam', repeat('x', 4001)), '22023:bad_body', 'text over 4000 characters is refused');
select is(tests.pr_edit(:'m_sam', '   '), '22023:bad_body', 'blank text is refused');
select is(tests.pr_edit(:'m_sam', null), '22023:bad_body', 'null text is refused');
select is(tests.pr_edit(:'m_sam', repeat('x', 4000)), 'ok', '4000 characters is fine');
select is(tests.pr_edit(:'m_pic', 'Now with words'), '22023:bad_body', 'a photo-only message stays photo-only');
reset role;
select is((select body || '|' || (edited_at is null)::text from public.messages where id = :'m_pic'), '|true',
  'and was not touched');
select is((select edited_at is null from public.messages where id = :'m_coach'), true, 'an untouched message has no edited_at');
select tests.act_as(:'coach');
select is(tests.pr_edit(:'m_coach', 'Coach says hi'), 'ok', 'saving the same words is accepted');
reset role;
select is((select edited_at is null from public.messages where id = :'m_coach'), true, 'and changes nothing');
select tests.act_as(:'coach');
select is(tests.pr_edit(:'m_coach', 'Coach changed'), 'ok', 'a coach edits their own message');
reset role;
select is((select edited_at is not null from public.messages where id = :'m_coach'), true, 'and it is marked edited');

-- Fifteen minutes, by the server's created_at.
update public.messages set created_at = clock_timestamp() - interval '14 minutes 59 seconds' where id = :'m_sam';
select tests.act_as(:'sam');
select is(tests.pr_edit(:'m_sam', 'Just in time'), 'ok', 'at 14:59 the edit passes');
reset role;
update public.messages set created_at = clock_timestamp() - interval '15 minutes 1 second' where id = :'m_sam';
select tests.act_as(:'sam');
select is(tests.pr_edit(:'m_sam', 'Too late'), '22023:edit_too_late', 'at 15:01 it is refused');
select is(tests.pr_react(:'m_sam', 'fire'), 'ok', 'but reacting has no time limit');
reset role;
select is((select body from public.messages where id = :'m_sam'), 'Just in time', 'the late edit changed nothing');
update public.messages set created_at = now() - interval '5 minutes' where id = :'m_sam';

-- ---------- An edit changes nothing around the message: no push, no unread, no inbox move ----------
select is((select count(*)::int from public.push_outbox) > 0, true,
  'sending a coach message queued a push (so the next check means something)');
select last_message_at as lm_before from public.conversations where id = :'c_sam' \gset
select count(*)::int as pushes_before from public.push_outbox \gset
select count(*)::int as unread_before from public.messages m where m.conversation_id = :'c_sam' and m.sender_id <> :'sam'
  and m.created_at > coalesce((select r.last_read_at from public.conversation_reads r where r.conversation_id = :'c_sam' and r.user_id = :'sam'), '-infinity') \gset
select tests.act_as(:'coach');
select is(tests.pr_edit(:'m_coach', 'Coach changed again'), 'ok', 'the coach edits their message to the client');
select is(tests.pr_react(:'m_sam', 'clap'), 'ok', 'and reacts');
reset role;
select is((select count(*)::int from public.push_outbox), :'pushes_before'::int, 'an edit or a reaction sends no push');
select is((select last_message_at from public.conversations where id = :'c_sam'), :'lm_before'::timestamptz,
  'the inbox order does not move');
select is((select count(*)::int from public.messages m where m.conversation_id = :'c_sam' and m.sender_id <> :'sam'
  and m.created_at > coalesce((select r.last_read_at from public.conversation_reads r where r.conversation_id = :'c_sam' and r.user_id = :'sam'), '-infinity')),
  :'unread_before'::int, 'the unread count does not change');
select is((select created_at from public.messages where id = :'m_coach'), (now() - interval '5 minutes'),
  'created_at is not touched by an edit');

-- ---------- Broadcast and weekly-draft messages ----------
select tests.act_as(:'coach');
select public.send_broadcast(:'ws', array[:'kim']::uuid[], 'Gym closed Monday', gen_random_uuid(), true) as bc \gset
reset role;
select id as m_bc from public.messages where body = 'Gym closed Monday' and conversation_id = :'c_kim' \gset
select tests.act_as(:'coach');
select is(tests.pr_edit(:'m_bc', 'Gym closed Tuesday'), 'ok', 'the coach edits a broadcast message in one client''s chat');
reset role;
select is((select body from public.broadcasts where id = ((:'bc'::jsonb) ->> 'broadcastId')::uuid), 'Gym closed Monday',
  'the broadcast record keeps what was sent to many');
select is((select broadcast_label from public.messages where id = :'m_bc'), true, 'the label stays');
select tests.act_as(:'kim');
select is(tests.pr_edit(:'m_bc', 'Kim rewrites it'), '42501:', 'the client cannot edit a broadcast');
select is(tests.pr_react(:'m_bc', 'heart'), 'ok', 'but reacts to it');
select is((select body from public.messages where id = :'m_bc'), 'Gym closed Tuesday', 'she reads the edited words');
reset role;

insert into public.client_weekly_drafts (workspace_id, client_id, week_start, message)
  values (:'ws', :'sam', date '2026-12-21', 'Great week, Sam');
select id as draft from public.client_weekly_drafts where client_id = :'sam' \gset
select tests.act_as(:'coach');
select public.act_on_weekly_draft(:'draft', 'send') as m_draft \gset
reset role;
select ok(:'m_draft' is not null, 'a weekly draft was sent to Sam as a message');
select tests.act_as(:'coach');
select is(tests.pr_edit(:'m_draft'::uuid, 'Great week!'), 'ok', 'the coach edits the sent weekly message');
reset role;
select is((select message from public.client_weekly_drafts where id = :'draft'), 'Great week, Sam',
  'the draft keeps its own copy');
select tests.act_as(:'sam');
select is(tests.pr_react(:'m_draft'::uuid, 'muscle'), 'ok', 'the client reacts to it');
reset role;

-- ---------- Removed client ----------
delete from public.workspace_members where workspace_id = :'ws' and user_id = :'kim';
select tests.act_as(:'kim');
select is(tests.pr_seen(), 0, 'a removed client sees no reactions');
select is(tests.pr_react(:'m_kim', 'fire'), '42501:', 'cannot react');
select is(tests.pr_edit(:'m_kim', 'x'), '42501:', 'cannot edit');
reset role;
select tests.act_as(:'coach');
select is(tests.pr_seen_of(:'m_bc'), 1, 'the coach still reads the old chat''s reactions');
select is(tests.pr_react(:'m_kim', 'fire'), '42501:', 'but cannot react in a past client''s chat');
select is(tests.pr_edit(:'m_bc', 'Edit for a past client'), '42501:', 'nor edit in it');
reset role;
select tests.add_client(:'ws', :'kim');

-- ---------- A paused client while the billing lock is on ----------
update public.app_config set billing_enforced = true, billing_lock_min_build = 1, ios_min_build = greatest(ios_min_build, 1);
insert into public.paused_clients (workspace_id, user_id) values (:'ws', :'kim');
select tests.act_as(:'kim');
select is(tests.pr_seen(), 0, 'a paused client sees no reactions');
select is(tests.pr_react(:'m_kim', 'fire'), '42501:', 'cannot react');
select is(tests.pr_edit(:'m_kim', 'Paused edit'), '42501:', 'cannot edit');
reset role;
select tests.act_as(:'coach');
select is(tests.pr_react(:'m_kim', 'fire'), 'PT429:client_paused', 'the coach cannot react in a paused client''s chat');
select is(tests.pr_edit(:'m_bc', 'Edit while paused'), 'PT429:client_paused', 'nor edit');
select is(tests.pr_react(:'m_sam', 'fire'), 'ok', 'Sam, not paused, is unaffected');
reset role;
delete from public.paused_clients where user_id = :'kim';
update public.app_config set billing_enforced = false, billing_lock_min_build = null;
select tests.act_as(:'kim');
select is(tests.pr_react(:'m_kim', 'fire'), 'ok', 'unpaused, she can react again');
select is(tests.pr_edit(:'m_kim', 'Unpaused edit'), 'ok', 'and edit');
reset role;

-- ---------- Deleted messages (set by hand: delete itself comes with the next migration) ----------
update public.messages set deleted_at = now() where id = :'m_coach';
select tests.act_as(:'sam');
select is(tests.pr_react(:'m_coach', 'fire'), '22023:message_gone', 'a deleted message takes no reaction');
reset role;
select tests.act_as(:'coach');
select is(tests.pr_edit(:'m_coach', 'Back from the dead'), '22023:message_gone', 'the sender cannot edit it');
select is(tests.pr_react(:'m_coach', null), '22023:message_gone', 'nor take a reaction off it');
reset role;
select tests.act_as(:'kim');
select is(tests.pr_react(:'m_coach', 'fire'), '42501:', 'someone outside the chat is not even told it is gone');
reset role;

-- ---------- Rate limits ----------
select tests.act_as(:'lee');
select is((select count(*)::int from generate_series(1, 30) g
  where tests.pr_react(:'m_lee', case when g % 2 = 0 then 'fire' else 'heart' end) = 'ok'), 30, '30 reaction changes in a minute are fine');
select is(tests.pr_react(:'m_lee', 'clap'), 'PT429:Wait a minute and try again.', 'the 31st is refused');
select is((select count(*)::int from generate_series(1, 10) g where tests.pr_edit(:'m_lee', 'Lee edit ' || g) = 'ok'), 10,
  '10 edits in a minute are fine');
select is(tests.pr_edit(:'m_lee', 'Lee edit 11'), 'PT429:Wait a minute and try again.', 'the 11th is refused');
reset role;

-- ---------- Cleanup rules ----------
select is((select count(*)::int from public.message_reactions where message_id = :'m_coach') > 0, true, 'a message has reactions');
delete from public.messages where id = :'m_coach';
select is((select count(*)::int from public.message_reactions where message_id = :'m_coach'), 0,
  'reactions go with their message');
delete from auth.users where id = :'sam';
select is((select count(*)::int from public.message_reactions where user_id = :'sam'), 0,
  'a deleted account takes its reactions with it');

select * from finish();
rollback;
