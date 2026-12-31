begin;
select no_plan();

-- Deleting your own chat message only within 2 days of sending it (migration 20261230920000), in a group and in a
-- private chat: both sides of the boundary, the hint old apps don't know, the retry of a delete that already worked, a
-- coach's Remove (unchanged), the 15 minutes to edit (unchanged), no way round it by writing deleted_at, and other
-- workspaces and other clients still get a plain 42501 (they never learn a message's age).

-- 'ok', or '<sqlstate>:<hint>' of the error the statement raised (run as the current role).
create function tests.dw_err(p_sql text) returns text language plpgsql as $$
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
create function tests.dw_gdel(p_msg uuid) returns text language sql as $$
  select tests.dw_err(format('select public.delete_own_group_message(%L)', p_msg)); $$;
create function tests.dw_pdel(p_msg uuid) returns text language sql as $$
  select tests.dw_err(format('select public.delete_own_message(%L)', p_msg)); $$;
create function tests.dw_gedit(p_msg uuid, p_body text) returns text language sql as $$
  select tests.dw_err(format('select public.edit_group_message(%L, %L)', p_msg, p_body)); $$;
create function tests.dw_pedit(p_msg uuid, p_body text) returns text language sql as $$
  select tests.dw_err(format('select public.edit_message(%L, %L)', p_msg, p_body)); $$;
grant execute on function tests.dw_err(text), tests.dw_gdel(uuid), tests.dw_pdel(uuid), tests.dw_gedit(uuid, text),
  tests.dw_pedit(uuid, text) to anon, authenticated;
-- As postgres: a message stored p_ago ago. The insert stamps created_at with now(), so it is moved back by hand.
create function tests.dw_gmsg(p_group uuid, p_sender uuid, p_body text, p_ago interval) returns uuid language plpgsql as $$
declare
  v_id uuid;
begin
  insert into public.group_messages (group_id, sender_id, body) values (p_group, p_sender, p_body) returning id into v_id;
  update public.group_messages set created_at = now() - p_ago where id = v_id;
  return v_id;
end;
$$;
create function tests.dw_pmsg(p_conv uuid, p_sender uuid, p_body text, p_ago interval) returns uuid language plpgsql as $$
declare
  v_id uuid;
begin
  insert into public.messages (conversation_id, sender_id, body) values (p_conv, p_sender, p_body) returning id into v_id;
  update public.messages set created_at = now() - p_ago where id = v_id;
  return v_id;
end;
$$;

-- Fixtures: coach (ws) with clients Sam and Kim, in a group and each in a private chat; Coach 2 (ws2) with Lee.
select tests.create_user('dw-coach@t.local', 'Gina Coach') as coach \gset
select tests.create_workspace('DW Coaching', :'coach') as ws \gset
select tests.create_user('dw-coach2@t.local', 'Other Coach') as coach2 \gset
select tests.create_workspace('DW Other', :'coach2') as ws2 \gset
select tests.create_user('dw-sam@t.local', 'Sam Lee') as sam \gset
select tests.create_user('dw-kim@t.local', 'Kim Park') as kim \gset
select tests.create_user('dw-lee@t.local', 'Lee Other') as lee \gset
select tests.add_client(:'ws', :'sam');
select tests.add_client(:'ws', :'kim');
select tests.add_client(:'ws2', :'lee');
select tests.act_as(:'coach');
select public.create_group_chat(:'ws', 'Runners', array[:'sam', :'kim']::uuid[]) as grp \gset
reset role;
update public.group_chat_members set joined_at = now() - interval '10 days' where group_id = :'grp';
insert into public.conversations (workspace_id, client_id) values (:'ws', :'sam'), (:'ws', :'kim');
select id as c_sam from public.conversations where client_id = :'sam' \gset

select tests.dw_gmsg(:'grp', :'sam', 'Group inside', interval '47 hours 59 minutes') as g_in \gset
select tests.dw_gmsg(:'grp', :'sam', 'Group at the line', interval '2 days') as g_at \gset
select tests.dw_gmsg(:'grp', :'sam', 'Group outside', interval '2 days 1 minute') as g_out \gset
select tests.dw_gmsg(:'grp', :'sam', 'Group old', interval '9 days') as g_old \gset
select tests.dw_gmsg(:'grp', :'sam', 'Group deleted in time', interval '1 day') as g_done \gset
select tests.dw_gmsg(:'grp', :'coach', 'Coach old', interval '3 days') as g_coach_old \gset
select tests.dw_gmsg(:'grp', :'coach', 'Coach new', interval '1 hour') as g_coach_new \gset
select tests.dw_gmsg(:'grp', :'kim', 'Kim old', interval '3 days') as g_kim_old \gset
select tests.dw_gmsg(:'grp', :'sam', 'Group edit late', interval '16 minutes') as g_edit_late \gset
select tests.dw_gmsg(:'grp', :'sam', 'Group edit ok', interval '14 minutes') as g_edit_ok \gset

select tests.dw_pmsg(:'c_sam', :'sam', 'Private inside', interval '47 hours 59 minutes') as p_in \gset
select tests.dw_pmsg(:'c_sam', :'sam', 'Private at the line', interval '2 days') as p_at \gset
select tests.dw_pmsg(:'c_sam', :'sam', 'Private outside', interval '2 days 1 minute') as p_out \gset
select tests.dw_pmsg(:'c_sam', :'sam', 'Private deleted in time', interval '1 day') as p_done \gset
select tests.dw_pmsg(:'c_sam', :'coach', 'Coach private old', interval '3 days') as p_coach_old \gset
select tests.dw_pmsg(:'c_sam', :'coach', 'Coach private new', interval '1 hour') as p_coach_new \gset
select tests.dw_pmsg(:'c_sam', :'sam', 'Private edit late', interval '16 minutes') as p_edit_late \gset
select tests.dw_pmsg(:'c_sam', :'sam', 'Private edit ok', interval '14 minutes') as p_edit_ok \gset

-- ---------- Group: both sides of the line ----------
select tests.act_as(:'sam');
select is(tests.dw_gdel(:'g_in'), 'ok', 'group: the sender deletes a message 1 minute before the 2 days are over');
select is(tests.dw_gdel(:'g_done'), 'ok', 'group: and one of yesterday');
select is(tests.dw_gdel(:'g_at'), '22023:delete_too_late', 'group: exactly 2 days old is too late');
select is(tests.dw_gdel(:'g_out'), '22023:delete_too_late', 'group: 1 minute past the 2 days is too late');
select is(tests.dw_gdel(:'g_old'), '22023:delete_too_late', 'group: so is a message of last week');
reset role;
select is((select count(*)::int from public.group_messages where id in (:'g_at', :'g_out', :'g_old')
           and deleted_at is null and body like 'Group %'), 3, 'group: a refused delete leaves the message as it was');
select is((select count(*)::int from public.group_messages where id in (:'g_in', :'g_done') and deleted_at is not null and body = ''),
  2, 'group: the deletes inside the 2 days emptied their messages');
-- A phone retrying a delete that worked, after the 2 days: still fine.
update public.group_messages set created_at = now() - interval '5 days' where id = :'g_done';
select tests.act_as(:'sam');
select is(tests.dw_gdel(:'g_done'), 'ok', 'group: deleting it again after the 2 days still succeeds');
reset role;
select tests.act_as(:'coach');
select is(tests.dw_gdel(:'g_coach_old'), '22023:delete_too_late', 'group: a coach''s own old message is too late as well');
select is(tests.dw_gdel(:'g_coach_new'), 'ok', 'group: a coach deletes their own message inside the 2 days');
reset role;

-- ---------- Group: who may not, whatever the age ----------
select tests.act_as(:'kim');
select is(tests.dw_gdel(:'g_old'), '42501:', 'group: another member gets a plain no, not the age');
reset role;
select tests.act_as(:'lee');
select is(tests.dw_gdel(:'g_old'), '42501:', 'group: a client of another workspace too');
reset role;
select tests.act_as(:'coach2');
select is(tests.dw_gdel(:'g_old'), '42501:', 'group: another workspace''s coach too');
reset role;
select tests.act_as(:'coach');
select is(tests.dw_gdel(:'g_kim_old'), '42501:', 'group: a coach cannot delete a client''s message this way');
reset role;

-- ---------- Group: a coach's Remove and the 15 minutes to edit are unchanged ----------
select tests.act_as(:'coach');
select is(tests.dw_err(format('select public.remove_group_message(%L)', :'g_kim_old')), 'ok',
  'group: a coach still removes a client''s message older than 2 days');
reset role;
select is((select deleted_at is not null from public.group_messages where id = :'g_kim_old'), true, 'group: and it is removed');
select tests.act_as(:'sam');
select is(tests.dw_gedit(:'g_edit_ok', 'Changed'), 'ok', 'group: editing still works inside 15 minutes');
select is(tests.dw_gedit(:'g_edit_late', 'Changed'), '22023:edit_too_late', 'group: and stops after 15 minutes');
reset role;

-- ---------- Private: both sides of the line ----------
select tests.act_as(:'sam');
select is(tests.dw_pdel(:'p_in'), 'ok', 'private: the sender deletes a message 1 minute before the 2 days are over');
select is(tests.dw_pdel(:'p_done'), 'ok', 'private: and one of yesterday');
select is(tests.dw_pdel(:'p_at'), '22023:delete_too_late', 'private: exactly 2 days old is too late');
select is(tests.dw_pdel(:'p_out'), '22023:delete_too_late', 'private: 1 minute past the 2 days is too late');
reset role;
select is((select count(*)::int from public.messages where id in (:'p_at', :'p_out') and deleted_at is null and body like 'Private %'),
  2, 'private: a refused delete leaves the message as it was');
select is((select count(*)::int from public.messages where id in (:'p_in', :'p_done') and deleted_at is not null
           and body = 'This message was deleted'), 2, 'private: the deletes inside the 2 days emptied their messages');
update public.messages set created_at = now() - interval '5 days' where id = :'p_done';
select tests.act_as(:'sam');
select is(tests.dw_pdel(:'p_done'), 'ok', 'private: deleting it again after the 2 days still succeeds');
reset role;
select tests.act_as(:'coach');
select is(tests.dw_pdel(:'p_coach_old'), '22023:delete_too_late', 'private: a coach''s own old message is too late as well');
select is(tests.dw_pdel(:'p_coach_new'), 'ok', 'private: a coach deletes their own message inside the 2 days');
select is(tests.dw_pdel(:'p_out'), '42501:', 'private: a coach cannot delete a client''s message');
reset role;

-- ---------- Private: who may not, whatever the age ----------
select tests.act_as(:'kim');
select is(tests.dw_pdel(:'p_out'), '42501:', 'private: another client of the same coach gets a plain no, not the age');
reset role;
select tests.act_as(:'lee');
select is(tests.dw_pdel(:'p_out'), '42501:', 'private: a client of another workspace too');
reset role;
select tests.act_as(:'coach2');
select is(tests.dw_pdel(:'p_out'), '42501:', 'private: another workspace''s coach too');
reset role;
select tests.act_as_anon();
select is(tests.dw_pdel(:'p_out'), '42501:', 'private: and someone signed out');
select is(tests.dw_gdel(:'g_out'), '42501:', 'group: and someone signed out');
reset role;

-- ---------- Private: the 15 minutes to edit are unchanged ----------
select tests.act_as(:'sam');
select is(tests.dw_pedit(:'p_edit_ok', 'Changed'), 'ok', 'private: editing still works inside 15 minutes');
select is(tests.dw_pedit(:'p_edit_late', 'Changed'), '22023:edit_too_late', 'private: and stops after 15 minutes');
reset role;

-- ---------- No way round it: nobody can write deleted_at, body or created_at directly ----------
select ok(not has_column_privilege(r, t, c, 'update'), r || ' cannot update ' || t || '.' || c)
from unnest(array['anon', 'authenticated']) r, unnest(array['public.messages', 'public.group_messages']) t,
  unnest(array['deleted_at', 'body', 'created_at']) c;
select tests.act_as(:'sam');
select is(tests.dw_err(format('update public.group_messages set deleted_at = now(), deleted_by = %L where id = %L', :'sam', :'g_out')),
  '42501:', 'group: the sender cannot mark an old message deleted by writing the row');
select is(tests.dw_err(format('update public.messages set deleted_at = now() where id = %L', :'p_out')),
  '42501:', 'private: nor in a private chat');
select is(tests.dw_err(format('update public.messages set created_at = now() where id = %L', :'p_out')),
  '42501:', 'private: nor move a message''s time to reopen the 2 days');
select is(tests.dw_err(format('delete from public.messages where id = %L', :'p_out')), '42501:', 'private: nor delete the row');
select is(tests.dw_err(format('delete from public.group_messages where id = %L', :'g_out')), '42501:', 'group: nor delete the row');
reset role;
select is((select count(*)::int from public.messages where id = :'p_out' and deleted_at is null), 1, 'private: the old message is still there');
select is((select count(*)::int from public.group_messages where id = :'g_out' and deleted_at is null), 1, 'group: and so is the group one');

select * from finish();
rollback;
