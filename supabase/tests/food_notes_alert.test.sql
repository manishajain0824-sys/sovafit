begin;
select plan(17);

-- The coach's bell line when a client sends food notes (MJ, 1 Jan 2027). One unread line per coach and client, no diet or
-- allergy detail on the row, and nothing for anyone outside the workspace.

select tests.create_user('fna-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('fna-staff-a@t.local', 'Staff A') as staff_a \gset
select tests.create_user('fna-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('fna-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('fna-a2@t.local', 'Client A2') as a2 \gset
select tests.create_workspace('FNA Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('FNA Workspace B', :'coach_b') as ws_b \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws_a', :'staff_a', 'staff');
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');

-- The client's save, as their phone makes it; only the foods they cannot eat differ between calls.
create function tests.fna_save(p_ws uuid, p_cannot text[]) returns void language sql as $$
  select public.save_my_food_notes(p_ws, '{vegetarian}', '{}', p_cannot, '{}', '{}', '{}', '{}', '{}', null);
$$;
grant execute on function tests.fna_save(uuid, text[]) to authenticated;
-- The client's lines as the table owner sees them: "recipient:kind:read", sorted.
create function pg_temp.lines(p_client uuid) returns text language sql as $$
  select coalesce(string_agg(p.display || ':' || n.kind || case when n.read_at is null then '' else ':read' end, ', '
    order by p.display, n.kind, n.read_at nulls first), '')
  from public.coach_notifications n
  join (values (current_setting('fna.coach_a')::uuid, 'owner'), (current_setting('fna.staff_a')::uuid, 'staff'),
    (current_setting('fna.coach_b')::uuid, 'other')) p(id, display) on p.id = n.recipient_id
  where n.client_id = p_client;
$$;
select set_config('fna.coach_a', :'coach_a', true), set_config('fna.staff_a', :'staff_a', true), set_config('fna.coach_b', :'coach_b', true);

-- First save: the owner and the staff coach of this workspace, nobody else.
select tests.act_as(:'a1');
select tests.fna_save(:'ws_a', '{peanuts}');
reset role;
select is(pg_temp.lines(:'a1'), 'owner:food_notes_sent, staff:food_notes_sent', 'a first save adds one line per coach of the workspace');
select is((select count(*)::int from public.coach_notifications n where n.client_id = :'a1'
  and num_nonnulls(n.metric_key, n.value, n.log_id, n.swap_name, n.workout_id, n.goal_change_id) <> 0), 0,
  'the line carries no detail of the notes');

-- Saved again without a change, then changed while still unread: never a second line, and it stays "sent".
update public.coach_notifications set created_at = now() - interval '1 day' where client_id = :'a1';
select tests.act_as(:'a1');
select tests.fna_save(:'ws_a', '{peanuts}');
reset role;
select is((select count(*)::int from public.coach_notifications where client_id = :'a1' and created_at > now() - interval '1 hour'), 0,
  'saving the same answers again does not bring the line back to the top');
select tests.act_as(:'a1');
select tests.fna_save(:'ws_a', '{peanuts,shellfish}');
reset role;
select is(pg_temp.lines(:'a1'), 'owner:food_notes_sent, staff:food_notes_sent', 'a change while unread keeps one line per coach');
select is((select count(*)::int from public.coach_notifications where client_id = :'a1' and created_at > now() - interval '1 hour'), 2,
  'and brings it to the top');

-- The coach opens the notes (no new line), reads the line, and the client changes them.
select tests.act_as(:'coach_a');
select public.mark_food_notes_seen(:'ws_a', :'a1');
reset role;
select is((select count(*)::int from public.coach_notifications where client_id = :'a1'), 2, 'opening the notes adds nothing');
update public.coach_notifications set read_at = now() where client_id = :'a1';
select tests.act_as(:'a1');
select tests.fna_save(:'ws_a', '{shellfish}');
reset role;
select is(pg_temp.lines(:'a1'),
  'owner:food_notes_changed, owner:food_notes_sent:read, staff:food_notes_changed, staff:food_notes_sent:read',
  'a change after the line was read says "changed"');

-- Who can read it (RLS).
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.coach_notifications where client_id = :'a1'), 2, 'the coach reads only their own lines');
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.coach_notifications where client_id = :'a1'), 0, 'another workspace''s coach reads none');
select tests.act_as(:'a1');
select is((select count(*)::int from public.coach_notifications where client_id = :'a1'), 0, 'the client reads none');
select tests.act_as(:'a2');
select is((select count(*)::int from public.coach_notifications where client_id = :'a1'), 0, 'another client reads none');
reset role;

-- Cleared notes: nothing to open, so the unread line goes; read lines stay.
select tests.act_as(:'a1');
select public.clear_my_food_notes(:'ws_a');
reset role;
select is(pg_temp.lines(:'a1'), 'owner:food_notes_sent:read, staff:food_notes_sent:read', 'clearing removes the unread line');
select is(pg_temp.lines(:'a2'), '', 'and another client got no line from any of this');

-- A client who leaves takes the notes, and the unread line, with them.
select tests.act_as(:'a2');
select tests.fna_save(:'ws_a', '{soy}');
reset role;
delete from public.workspace_members where workspace_id = :'ws_a' and user_id = :'a2';
select is(pg_temp.lines(:'a2'), '', 'leaving removes the unread line');

-- The kinds carry nothing else, and the trigger function is closed.
select throws_ok(format($$insert into public.coach_notifications (workspace_id, recipient_id, client_id, kind, swap_name)
  values (%L, %L, %L, 'food_notes_sent', 'x')$$, :'ws_a', :'coach_a', :'a1'), '23514', null, 'a food line cannot carry other data');
select ok((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p
  where p.oid = 'private.notify_coaches_of_food_notes()'::regprocedure), 'security definer with search_path ''''');
select ok(not has_function_privilege('authenticated', 'private.notify_coaches_of_food_notes()', 'execute')
  and not has_function_privilege('anon', 'private.notify_coaches_of_food_notes()', 'execute'), 'signed-in users cannot call it');

select * from finish();
rollback;
