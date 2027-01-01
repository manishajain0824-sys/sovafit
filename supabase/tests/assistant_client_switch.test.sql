begin;
select plan(53);

-- 20261231230000_assistant_client_switch.sql: a client can stop their coach's assistant (Sova) from reading their data
-- (design spec, section 2 item 20). One choice per client and workspace, on until the client turns it off; only the
-- client changes it; the coach can see it; every assistant_read_* function leaves switched-off clients out.

-- Shape.
select ok((select relrowsecurity from pg_class where oid = 'public.client_assistant_choices'::regclass), 'row-level security is on');
select table_privs_are('public', 'client_assistant_choices', 'authenticated', array[]::text[], 'signed-in users have no direct access: functions only');
select table_privs_are('public', 'client_assistant_choices', 'anon', array[]::text[], 'anon has no direct access');
select ok((select count(*) = 10 and bool_and(p.proconfig = array['search_path=""']
    and has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute'))
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('my_assistant_choices', 'set_my_assistant_choice',
    'assistant_client_allowed', 'assistant_clients_off', 'assistant_ids_off', 'assistant_read_clients', 'assistant_read_finished',
    'assistant_read_inbox', 'assistant_read_week', 'assistant_read_messages')),
  'all ten functions: fixed search path, signed-in users only');
select ok((select bool_and(not p.prosecdef) from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('assistant_read_finished', 'assistant_read_inbox', 'assistant_read_week', 'assistant_read_messages')),
  'reads of training data and messages run as the caller (every table''s own rules apply)');
select ok(not has_function_privilege('authenticated', 'private.assistant_allows(uuid,uuid)', 'execute'), 'the inner rule is not callable');

select tests.create_user('sw-coach@t.local', 'Ann Coach') as coach_a \gset
select tests.create_user('sw-on@t.local', 'Olly On') as c_on \gset
select tests.create_user('sw-off@t.local', 'Fay Off') as c_off \gset
select tests.create_user('sw-past@t.local', 'Pat Past') as c_past \gset
select tests.create_user('sw-coach-b@t.local', 'Bob Coach') as coach_b \gset
select tests.create_user('sw-bea@t.local', 'Bea Other') as c_b \gset
select tests.create_workspace('SW A', :'coach_a') as ws_a \gset
select tests.create_workspace('SW B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', u::uuid) from unnest(array[:'c_on', :'c_off', :'c_past']) as u;
select tests.add_client(:'ws_b', :'c_b');

select tests.create_workout(:'ws_a', 'On day', :'c_on', current_date - 1) as w_on \gset
select tests.create_workout(:'ws_a', 'Off day', :'c_off', current_date - 1) as w_off \gset
select tests.create_log(:'ws_a', :'c_on', :'w_on') as l_on \gset
select tests.create_log(:'ws_a', :'c_off', :'w_off') as l_off \gset
update public.workout_logs set status = 'completed', finished_at = now() - interval '1 day' where id in (:'l_on', :'l_off');
select gen_random_uuid() as k_on \gset
select gen_random_uuid() as k_off \gset
insert into public.conversations (id, workspace_id, client_id) values (:'k_on', :'ws_a', :'c_on'), (:'k_off', :'ws_a', :'c_off');
insert into public.messages (conversation_id, sender_id, body, created_at) values
  (:'k_on', :'c_on', 'hello from on', now() - interval '2 minutes'),
  (:'k_off', :'c_off', 'hello from off', now() - interval '1 minute');

-- Before any choice: on, as today.
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.assistant_read_clients(:'ws_a')), 3, 'on by default: every current client is readable');
select is((select count(*)::int from public.assistant_clients_off(:'ws_a')), 0, 'nobody is off');
select is((select count(*)::int from public.assistant_read_messages(:'ws_a', :'c_off', 20)), 1, 'messages are readable while on');

-- One client can never read another client's week or messages, even while both are on (the coach reads the same rows below).
select tests.act_as(:'c_off');
select throws_ok(format('select * from public.assistant_read_week(%L, %L, current_date - 6, current_date)', :'ws_a', :'c_on'), '42501', 'client_not_allowed',
  'another client of the same coach cannot read a client''s week');
select throws_ok(format('select * from public.assistant_read_messages(%L, %L, 20)', :'ws_a', :'c_on'), '42501', 'client_not_allowed',
  'another client of the same coach cannot read a client''s messages');
select tests.act_as(:'c_b');
select throws_ok(format('select * from public.assistant_read_week(%L, %L, current_date - 6, current_date)', :'ws_a', :'c_on'), '42501', 'client_not_allowed',
  'a client of another workspace cannot read a client''s week');
select throws_ok(format('select * from public.assistant_read_messages(%L, %L, 20)', :'ws_a', :'c_on'), '42501', 'client_not_allowed',
  'a client of another workspace cannot read a client''s messages');

-- The client's own choice, per workspace.
select tests.act_as(:'c_off');
select results_eq('select allowed, decided from public.my_assistant_choices()', 'values (true, false)',
  'the client sees on, not answered yet');
select public.set_my_assistant_choice(:'ws_a', false);
select public.set_my_assistant_choice(:'ws_a', false);
select results_eq(format('select allowed, decided from public.my_assistant_choices() where workspace_id = %L', :'ws_a'),
  'values (false, true)', 'the client turns it off (twice is fine)');
select throws_ok(format('select public.set_my_assistant_choice(%L, null)', :'ws_a'), '22004', null, 'an empty choice is refused');
select throws_ok('select * from public.client_assistant_choices', '42501', null, 'the client cannot read the table directly');
select is((select count(*)::int from public.assistant_read_clients(:'ws_a')), 0, 'a client gets nothing from the coach reads');
select throws_ok(format('select * from public.assistant_clients_off(%L)', :'ws_a'), '42501', null, 'a client cannot list who is off');
select throws_ok(format('select * from public.assistant_ids_off(%L, array[%L]::uuid[])', :'ws_a', :'c_off'), '42501', null,
  'a client cannot ask which ids are off');

-- Keeping it on is an answer too.
select tests.act_as(:'c_on');
select public.set_my_assistant_choice(:'ws_a', true);
select results_eq('select allowed, decided from public.my_assistant_choices()', 'values (true, true)', '"Keep it on" is remembered as an answer');
select throws_ok(format('select public.set_my_assistant_choice(%L, false)', :'ws_b'), '42501', null,
  'a client cannot choose in a workspace they are not in');
select is((select count(*)::int from public.my_assistant_choices()), 1, 'a client sees only their own choice');

select tests.act_as(:'c_past');
select public.set_my_assistant_choice(:'ws_a', false);

-- The coach cannot change anyone's choice.
select tests.act_as(:'coach_a');
select throws_ok(format('select public.set_my_assistant_choice(%L, true)', :'ws_a'), '42501', null, 'a coach has no choice to set');
select throws_ok(format('update public.client_assistant_choices set allowed = true where client_id = %L', :'c_off'), '42501', null,
  'the coach cannot turn a client back on');
select throws_ok(format('delete from public.client_assistant_choices where client_id = %L', :'c_off'), '42501', null,
  'the coach cannot delete a client''s choice');
select throws_ok(format('insert into public.client_assistant_choices (workspace_id, client_id, allowed) values (%L, %L, false)', :'ws_a', :'c_on'),
  '42501', null, 'the coach cannot turn a client off');
select is((select count(*)::int from public.my_assistant_choices()), 0, 'a coach has no choices of their own');

-- Leaving: a past client is out of every read, and no longer listed.
reset role;
delete from public.workspace_members where workspace_id = :'ws_a' and user_id = :'c_past';
-- Pat moves to coach B.
select tests.add_client(:'ws_b', :'c_past');

-- What the coach sees.
select tests.act_as(:'coach_a');
select results_eq(format('select client_id, first_name, last_name from public.assistant_clients_off(%L)', :'ws_a'),
  format('values (%L::uuid, %L, %L)', :'c_off', 'Fay', 'Off'), 'the coach sees which current clients are off');
select is(public.assistant_client_allowed(:'ws_a', :'c_on'), true, 'allowed: a client who is on');
select is(public.assistant_client_allowed(:'ws_a', :'c_off'), false, 'not allowed: a client who is off');
select is(public.assistant_client_allowed(:'ws_a', :'c_past'), false, 'not allowed: a past client');
select is(public.assistant_client_allowed(:'ws_b', :'c_b'), false, 'not allowed: another coach''s workspace');
select throws_ok(format('select * from public.assistant_clients_off(%L)', :'ws_b'), '42501', null, 'another coach''s list is refused');
select is(public.assistant_ids_off(:'ws_a', array[:'c_on', :'c_off', :'c_off', :'coach_a']::uuid[]), array[:'c_off']::uuid[],
  'ids_off: names only the client who is off');
select is(public.assistant_ids_off(:'ws_a', '{}'), '{}'::uuid[], 'ids_off: nothing asked, nothing off');
select is(public.assistant_ids_off(:'ws_a', array[:'c_past']::uuid[]), array[:'c_past']::uuid[],
  'ids_off: someone who switched off and then left stays off in old chats');
select throws_ok(format('select public.assistant_ids_off(%L, array[%L]::uuid[])', :'ws_b', :'c_b'), '42501', null,
  'ids_off: refused for another coach''s workspace');

-- Every read leaves the client who is off out.
select results_eq(format('select client_id, first_name from public.assistant_read_clients(%L)', :'ws_a'), format('values (%L::uuid, %L)', :'c_on', 'Olly'),
  'read_clients: only the client who is on');
select results_eq(format('select client_id from public.assistant_read_finished(%L, now() - interval ''30 days'')', :'ws_a'), format('values (%L::uuid)', :'c_on'),
  'read_finished: only the client who is on');
select results_eq(format('select client_id, last_from_client, unread from public.assistant_read_inbox(%L)', :'ws_a'), format('values (%L::uuid, true, 1)', :'c_on'),
  'read_inbox: only the client who is on');
select results_eq(format('select name, done from public.assistant_read_week(%L, %L, current_date - 6, current_date)', :'ws_a', :'c_on'),
  $$values ('On day'::text, true)$$, 'read_week: the client who is on');
select throws_ok(format('select * from public.assistant_read_week(%L, %L, current_date - 6, current_date)', :'ws_a', :'c_off'), '42501', 'client_not_allowed',
  'read_week: refused for the client who is off (never "no workouts")');
select results_eq(format('select from_client, body from public.assistant_read_messages(%L, %L, 20)', :'ws_a', :'c_on'), $$values (true, 'hello from on'::text)$$,
  'read_messages: the client who is on');
select throws_ok(format('select * from public.assistant_read_messages(%L, %L, 20)', :'ws_a', :'c_off'), '42501', 'client_not_allowed',
  'read_messages: refused for the client who is off');

-- Another coach, and a coach whose session has not passed two-step.
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.assistant_read_clients(:'ws_a')), 0, 'another coach reads no clients here');
select throws_ok(format('select * from public.assistant_read_messages(%L, %L, 20)', :'ws_a', :'c_on'), '42501', null, 'another coach reads no messages here');
select is(public.assistant_client_allowed(:'ws_b', :'c_past'), true, 'the choice is per workspace: off with coach A, on with coach B');
select tests.act_as_session(:'coach_a', gen_random_uuid());
select is((select count(*)::int from public.assistant_read_clients(:'ws_a')), 0, 'without two-step: no clients');
select throws_ok(format('select * from public.assistant_ids_off(%L, array[%L]::uuid[])', :'ws_a', :'c_off'), '42501', null, 'without two-step: ids_off is refused');

-- Turning it back on is the client's alone, and works at once; the choice outlives leaving and rejoining.
select tests.act_as(:'c_off');
select public.set_my_assistant_choice(:'ws_a', true);
select tests.act_as(:'coach_a');
select is(public.assistant_client_allowed(:'ws_a', :'c_off'), true, 'the client turns it back on');
reset role;
delete from public.workspace_members where workspace_id = :'ws_b' and user_id = :'c_past';
select tests.add_client(:'ws_a', :'c_past');
select tests.act_as(:'coach_a');
select is(public.assistant_client_allowed(:'ws_a', :'c_past'), false, 'off, left and rejoined: still off');
reset role;

select tests.act_as_anon();
select throws_ok('select * from public.my_assistant_choices()', '42501', null, 'anon cannot call');
reset role;

select * from finish();
rollback;
