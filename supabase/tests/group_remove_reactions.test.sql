begin;
select plan(20);

-- A coach's Remove clears the message's reactions (migration 20261229223000), from the chat and from a report.

-- 'ok', or '<sqlstate>:<hint>' of the error the statement raised (run as the current role).
create function tests.rr_err(p_sql text) returns text language plpgsql as $$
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
create function tests.rr_react(p_msg uuid, p_key text) returns text language sql as $$
  select tests.rr_err(format('select public.set_group_reaction(%L, %L)', p_msg, p_key)); $$;
create function tests.rr_remove(p_msg uuid) returns text language sql as $$
  select tests.rr_err(format('select public.remove_group_message(%L)', p_msg)); $$;
grant execute on function tests.rr_err(text), tests.rr_react(uuid, text), tests.rr_remove(uuid) to anon, authenticated;
-- As postgres (no access rules): how many reaction rows a message has.
create function tests.rr_count(p_msg uuid) returns int language sql as $$
  select count(*)::int from public.group_message_reactions where message_id = p_msg $$;

-- Coach (ws) with clients Sam and Kim in one group; Coach 2 has another workspace.
select tests.create_user('rr-coach@t.local', 'Gina Coach') as coach \gset
select tests.create_workspace('RR Coaching', :'coach') as ws \gset
select tests.create_user('rr-coach2@t.local', 'Other Coach') as coach2 \gset
select tests.create_workspace('RR Other', :'coach2') as ws2 \gset
select tests.create_user('rr-sam@t.local', 'Sam Lee') as sam \gset
select tests.create_user('rr-kim@t.local', 'Kim Park') as kim \gset
select tests.add_client(:'ws', x::uuid) from unnest(array[:'sam', :'kim']) x;
select tests.act_as(:'coach');
select public.create_group_chat(:'ws', 'Runners', array[:'sam', :'kim']::uuid[]) as grp \gset
reset role;
update public.group_chat_members set joined_at = now() - interval '3 days' where group_id = :'grp';
insert into public.group_messages (group_id, sender_id, body) values (:'grp', :'sam', 'first') returning id as m_one \gset
insert into public.group_messages (group_id, sender_id, body) values (:'grp', :'sam', 'second') returning id as m_two \gset
insert into public.group_messages (group_id, sender_id, body) values (:'grp', :'sam', 'third') returning id as m_keep \gset

select tests.act_as(:'kim');
select is(tests.rr_react(:'m_one', 'fire'), 'ok', 'Kim reacts to the first message');
select is(tests.rr_react(:'m_two', 'fire'), 'ok', 'Kim reacts to the second message');
select is(tests.rr_react(:'m_keep', 'fire'), 'ok', 'Kim reacts to the third message');
select tests.act_as(:'coach');
select is(tests.rr_react(:'m_one', 'heart'), 'ok', 'the coach reacts to the first message');

-- Who may remove has not changed, and a refused remove clears nothing.
select tests.act_as(:'coach2');
select is(tests.rr_remove(:'m_one'), '42501:', 'another workspace''s coach cannot remove');
select tests.act_as(:'kim');
select is(tests.rr_remove(:'m_one'), '42501:', 'a member cannot remove');
reset role;
select is(tests.rr_count(:'m_one'), 2, 'a refused remove keeps the reactions');

-- From the chat.
select tests.act_as(:'coach');
select is(tests.rr_remove(:'m_one'), 'ok', 'the coach removes the first message');
reset role;
select is(tests.rr_count(:'m_one'), 0, 'its reactions are gone, the coach''s own too');
select is(tests.rr_count(:'m_two'), 1, 'other messages keep theirs');
select tests.act_as(:'kim');
select is(tests.rr_react(:'m_one', 'fire'), '22023:message_gone', 'a member cannot react to a removed message');
select tests.act_as(:'coach');
select is(tests.rr_react(:'m_one', 'fire'), '22023:message_gone', 'the coach cannot react to it either');
select is(tests.rr_remove(:'m_one'), 'ok', 'removing it again is fine');
reset role;
select is(tests.rr_count(:'m_one'), 0, 'and there is still no reaction on it');

-- From a report: keep leaves the reactions, remove clears them.
select tests.act_as(:'kim');
select public.report_group_message(:'m_two', 'spam') as rep \gset
select public.report_group_message(:'m_keep', 'spam') as rep_keep \gset
select tests.act_as(:'coach');
select is(tests.rr_err(format('select public.resolve_chat_report(%L, %L)', :'rep', 'removed')), 'ok', 'a report closed as removed');
select is(tests.rr_err(format('select public.resolve_chat_report(%L, %L)', :'rep_keep', 'kept')), 'ok', 'a report closed as kept');
reset role;
select is(tests.rr_count(:'m_two'), 0, 'removed through the report: its reactions are gone');
select is(tests.rr_count(:'m_keep'), 1, 'kept through the report: its reactions stay');

-- Still nobody's to call directly.
select is(has_function_privilege('authenticated', 'private.group_remove_message(uuid)', 'execute'), false, 'signed-in users cannot call the inner function');
select is(has_function_privilege('anon', 'private.group_remove_message(uuid)', 'execute'), false, 'nor can signed-out visitors');

select * from finish();
rollback;
