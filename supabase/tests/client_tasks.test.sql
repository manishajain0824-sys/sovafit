begin;
select plan(77);

-- Coach-assigned tasks (migration 20261121008000_client_tasks.sql): RLS on client_tasks and client_task_completions,
-- the completion rules (one per one-off, one per occurrence of a repeating task), removed clients, and the 9 am
-- due-day reminder.

-- Fixtures (as postgres): workspace A (coach A, staff S) with clients a1, a2, a3; workspace B with client b1.
select tests.create_user('tk-coach-a@t.local', 'Luca Coach') as coach_a \gset
select tests.create_user('tk-staff-a@t.local', 'Sam Staff') as staff_a \gset
select tests.create_user('tk-a1@t.local', 'Client One') as a1 \gset
select tests.create_user('tk-a2@t.local', 'Client Two') as a2 \gset
select tests.create_user('tk-a3@t.local', 'Client Three') as a3 \gset
select tests.create_user('tk-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('tk-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('TK Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('TK Workspace B', :'coach_b') as ws_b \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws_a', :'staff_a', 'staff');
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_a', :'a3');
select tests.add_client(:'ws_b', :'b1');

-- ---------- Structure ----------
select ok((select relrowsecurity from pg_class where oid = 'public.client_tasks'::regclass), 'RLS is enabled on client_tasks');
select ok((select relrowsecurity from pg_class where oid = 'public.client_task_completions'::regclass), 'RLS is enabled on completions');
select ok(not has_table_privilege('anon', 'public.client_tasks', 'select')
  and not has_table_privilege('anon', 'public.client_task_completions', 'select'), 'anon has no table access');
select ok(not has_column_privilege('authenticated', 'public.client_tasks', 'workspace_id', 'update')
  and not has_column_privilege('authenticated', 'public.client_tasks', 'client_id', 'update')
  and not has_column_privilege('authenticated', 'public.client_tasks', 'created_by', 'insert')
  and not has_column_privilege('authenticated', 'public.client_tasks', 'created_by', 'update'),
  'a task''s owner and author can''t be changed or spoofed');
select ok(not has_table_privilege('authenticated', 'public.client_task_completions', 'update')
  and not has_column_privilege('authenticated', 'public.client_task_completions', 'workspace_id', 'insert')
  and not has_column_privilege('authenticated', 'public.client_task_completions', 'client_id', 'insert')
  and not has_column_privilege('authenticated', 'public.client_task_completions', 'completed_by', 'insert')
  and not has_column_privilege('authenticated', 'public.client_task_completions', 'completed_at', 'insert')
  and has_column_privilege('authenticated', 'public.client_task_completions', 'task_id', 'insert')
  and has_column_privilege('authenticated', 'public.client_task_completions', 'occurred_on', 'insert'),
  'a completion is only task + occurrence; who and when are the server''s');
select ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where p.proname in ('client_task_completion_fill', 'enqueue_task_reminders') and p.prosecdef),
  'the fill trigger and the reminder job are not security definer');
select ok(not has_function_privilege('authenticated', 'private.client_task_completion_undone()', 'execute'),
  'nobody signed in can call the undo trigger''s function');
select ok(not has_function_privilege('authenticated', 'private.enqueue_task_reminders(timestamptz)', 'execute')
  and not has_function_privilege('anon', 'private.enqueue_task_reminders(timestamptz)', 'execute'),
  'nobody signed in can queue reminders');
select is((select count(*)::int from cron.job where jobname = 'push-task-reminders' and schedule = '9,24,39,54 * * * *'), 1,
  'the reminder job runs every 15 minutes');

-- ---------- The coach creates tasks for current clients ----------
select tests.act_as(:'coach_a');
select lives_ok(format($$insert into public.client_tasks (workspace_id, client_id, title, due_on)
  values (%L, %L, 'Send me a photo of your fridge', current_date - 2)$$, :'ws_a', :'a1'), 'coach creates a one-off task');
select is((select created_by from public.client_tasks where title = 'Send me a photo of your fridge'), :'coach_a'::uuid,
  'the task records its author');
select lives_ok(format($$insert into public.client_tasks (workspace_id, client_id, title, repeat, due_on) values
  (%L, %L, 'Walk 8,000 steps daily', 'daily', current_date - 3),
  (%L, %L, 'Weekly check-in photo', 'weekly', current_date - 7),
  (%L, %L, 'Book a physio appointment', 'none', null)$$, :'ws_a', :'a1', :'ws_a', :'a1', :'ws_a', :'a1'),
  'coach creates repeating and undated tasks');
select lives_ok(format($$insert into public.client_tasks (workspace_id, client_id, title) values
  (%L, %L, 'Fill in the intake form'), (%L, %L, 'Fill in the intake form')$$, :'ws_a', :'a2', :'ws_a', :'a3'),
  'one task can go to several clients at once (a row each)');
select throws_ok(format($$insert into public.client_tasks (workspace_id, client_id, title, repeat)
  values (%L, %L, 'No start', 'daily')$$, :'ws_a', :'a1'), '23514', null, 'a repeating task needs a start date');
select throws_ok(format($$insert into public.client_tasks (workspace_id, client_id, title, repeat, due_on)
  values (%L, %L, 'Bad', 'monthly', current_date)$$, :'ws_a', :'a1'), '23514', null, 'only none, daily or weekly');
select throws_ok(format($$insert into public.client_tasks (workspace_id, client_id, title)
  values (%L, %L, '')$$, :'ws_a', :'a1'), '23514', null, 'a task needs a title');
select throws_ok(format($$insert into public.client_tasks (workspace_id, client_id, title)
  values (%L, %L, repeat('x', 201))$$, :'ws_a', :'a1'), '23514', null, 'a title over 200 characters is refused');
select throws_ok(format($$insert into public.client_tasks (workspace_id, client_id, title, note)
  values (%L, %L, 'Long note', repeat('x', 1001))$$, :'ws_a', :'a1'), '23514', null, 'a note over 1000 characters is refused');
select throws_ok(format($$insert into public.client_tasks (workspace_id, client_id, title)
  values (%L, %L, 'Other workspace')$$, :'ws_b', :'b1'), '42501', null, 'coach cannot create a task in another workspace');
select throws_ok(format($$insert into public.client_tasks (workspace_id, client_id, title)
  values (%L, %L, 'Not my client')$$, :'ws_a', :'b1'), '42501', null, 'coach cannot create a task for someone who is not their client');
select throws_ok(format($$insert into public.client_tasks (workspace_id, client_id, title, created_by)
  values (%L, %L, 'Spoof', %L)$$, :'ws_a', :'a1', :'coach_b'), '42501', null, 'the author cannot be set by the caller');
update public.client_tasks set note = 'Any clinic near work is fine.', due_on = current_date + 6 where title = 'Book a physio appointment';
select is((select note from public.client_tasks where title = 'Book a physio appointment'), 'Any clinic near work is fine.', 'coach edits a task');
select throws_ok(format($$update public.client_tasks set client_id = %L where title = 'Book a physio appointment'$$, :'a2'),
  '42501', null, 'a task cannot move to another client');
reset role;

select id as fridge from public.client_tasks where title = 'Send me a photo of your fridge' \gset
select id as walk from public.client_tasks where title = 'Walk 8,000 steps daily' \gset
select id as weekly from public.client_tasks where title = 'Weekly check-in photo' \gset
select id as physio from public.client_tasks where title = 'Book a physio appointment' \gset
select id as intake2 from public.client_tasks where client_id = :'a2' \gset

-- Staff coaches of the workspace have the same access.
select tests.act_as(:'staff_a');
select is((select count(*)::int from public.client_tasks), 6, 'staff read the workspace''s tasks');
select lives_ok(format($$insert into public.client_tasks (workspace_id, client_id, title) values (%L, %L, 'Staff task')$$, :'ws_a', :'a1'),
  'staff create tasks');
delete from public.client_tasks where title = 'Staff task';
select is((select count(*)::int from public.client_tasks where title = 'Staff task'), 0, 'staff delete tasks');
reset role;

-- ---------- Nobody else reads or writes tasks ----------
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.client_tasks), 0, 'another workspace''s coach reads no tasks');
select is((select count(*)::int from public.client_task_completions), 0, 'nor completions');
update public.client_tasks set title = 'Hacked' where id = :'fridge';
delete from public.client_tasks where id = :'fridge';
reset role;
select is((select title from public.client_tasks where id = :'fridge'), 'Send me a photo of your fridge', 'another coach cannot edit or delete');

select tests.act_as(:'a2');
select is((select count(*)::int from public.client_tasks), 1, 'a client reads only their own tasks');
select throws_ok(format($$insert into public.client_task_completions (task_id) values (%L)$$, :'fridge'),
  '42501', null, 'a client cannot tick another client''s task');
reset role;

select tests.act_as(:'b1');
select is((select count(*)::int from public.client_tasks), 0, 'a client of another workspace reads nothing');
reset role;

select tests.act_as_anon();
select throws_ok('select * from public.client_tasks', '42501', null, 'anon cannot read tasks');
select throws_ok('select * from public.client_task_completions', '42501', null, 'anon cannot read completions');
reset role;

-- ---------- The client reads their own tasks and ticks them ----------
select tests.act_as(:'a1');
select is((select count(*)::int from public.client_tasks), 4, 'the client reads their own tasks');
select throws_ok(format($$insert into public.client_tasks (workspace_id, client_id, title) values (%L, %L, 'Mine')$$, :'ws_a', :'a1'),
  '42501', null, 'a client cannot create tasks');
update public.client_tasks set title = 'Changed' where id = :'fridge';
delete from public.client_tasks where id = :'fridge';
select is((select title from public.client_tasks where id = :'fridge'), 'Send me a photo of your fridge', 'a client cannot edit or delete a task');

select lives_ok(format($$insert into public.client_task_completions (task_id) values (%L)$$, :'fridge'), 'the client ticks a one-off task');
select results_eq(format($$select workspace_id, client_id, completed_by, occurred_on from public.client_task_completions where task_id = %L$$, :'fridge'),
  format($$values (%L::uuid, %L::uuid, %L::uuid, null::date)$$, :'ws_a', :'a1', :'a1'),
  'the completion takes its owner from the task and its author from the caller');
select throws_ok(format($$insert into public.client_task_completions (task_id) values (%L)$$, :'fridge'),
  '23505', null, 'a one-off task is done once');
select throws_ok(format($$insert into public.client_task_completions (task_id, occurred_on) values (%L, current_date)$$, :'physio'),
  '22023', null, 'a one-off completion has no occurrence date');

select lives_ok(format($$insert into public.client_task_completions (task_id, occurred_on) values (%L, current_date)$$, :'walk'),
  'the client ticks today''s walk');
select throws_ok(format($$insert into public.client_task_completions (task_id, occurred_on) values (%L, current_date)$$, :'walk'),
  '23505', null, 'each occurrence is done once');
select lives_ok(format($$insert into public.client_task_completions (task_id, occurred_on) values (%L, current_date - 1)$$, :'walk'),
  'yesterday''s walk is its own occurrence');
select throws_ok(format($$insert into public.client_task_completions (task_id) values (%L)$$, :'walk'),
  '22023', null, 'a repeating task''s completion needs its occurrence');
select throws_ok(format($$insert into public.client_task_completions (task_id, occurred_on) values (%L, current_date - 4)$$, :'walk'),
  '22023', null, 'no occurrence before the start');
select throws_ok(format($$insert into public.client_task_completions (task_id, occurred_on) values (%L, current_date + 5)$$, :'walk'),
  '22023', null, 'no ticking days ahead');
select throws_ok(format($$insert into public.client_task_completions (task_id, occurred_on) values (%L, current_date - 6)$$, :'weekly'),
  '22023', null, 'a weekly task only on its weekly days');
select lives_ok(format($$insert into public.client_task_completions (task_id, occurred_on) values (%L, current_date)$$, :'weekly'),
  'the weekly task on its day');

reset role;
update public.client_tasks set updated_at = '2026-01-01' where id = :'walk';
select tests.act_as(:'a1');
-- Undo: the client deletes their own completion.
delete from public.client_task_completions where task_id = :'walk' and occurred_on = current_date;
select is((select count(*)::int from public.client_task_completions where task_id = :'walk'), 1, 'the client undoes today''s tick');
reset role;
select is((select updated_at from public.client_tasks where id = :'walk'), now(),
  'an undo moves the task''s updated_at, so the coach''s open page hears of it (a filtered UPDATE)');
select is((select title from public.client_tasks where id = :'walk'), 'Walk 8,000 steps daily', 'and changes nothing else');

-- Another client cannot undo it.
select tests.act_as(:'a2');
delete from public.client_task_completions where task_id = :'fridge';
reset role;
select is((select count(*)::int from public.client_task_completions where task_id = :'fridge'), 1, 'another client cannot undo a tick');

-- ---------- The coach sees completions, marks done and undoes ----------
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.client_task_completions where client_id = :'a1'), 3, 'the coach sees the client''s completions');
select lives_ok(format($$insert into public.client_task_completions (task_id) values (%L)$$, :'physio'), 'the coach marks a task done for the client');
select is((select completed_by from public.client_task_completions where task_id = :'physio'), :'coach_a'::uuid, 'the coach is recorded as who did it');
delete from public.client_task_completions where task_id = :'physio';
select is((select count(*)::int from public.client_task_completions where task_id = :'physio'), 0, 'the coach undoes it');
reset role;

select tests.act_as(:'coach_b');
select throws_ok(format($$insert into public.client_task_completions (task_id) values (%L)$$, :'physio'),
  '42501', null, 'another coach cannot mark it done');
reset role;

-- ---------- Removed clients: the coach reads, nothing new is written ----------
delete from public.workspace_members where workspace_id = :'ws_a' and user_id = :'a1';
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.client_tasks where client_id = :'a1'), 4, 'the coach still reads a removed client''s tasks');
select is((select count(*)::int from public.client_task_completions where client_id = :'a1'), 3, 'and their completions');
select throws_ok(format($$insert into public.client_tasks (workspace_id, client_id, title) values (%L, %L, 'Too late')$$, :'ws_a', :'a1'),
  '42501', null, 'no new task for a removed client');
update public.client_tasks set title = 'Edited later' where id = :'physio';
delete from public.client_tasks where id = :'physio';
select throws_ok(format($$insert into public.client_task_completions (task_id) values (%L)$$, :'physio'),
  '42501', null, 'no marking done for a removed client');
reset role;
select is((select title from public.client_tasks where id = :'physio'), 'Book a physio appointment', 'a removed client''s task is not edited or deleted');
select tests.act_as(:'a1');
select is((select count(*)::int from public.client_tasks), 0, 'a removed client no longer reads their tasks');
select throws_ok(format($$insert into public.client_task_completions (task_id) values (%L)$$, :'physio'),
  '42501', null, 'nor ticks them');
delete from public.client_task_completions where task_id = :'fridge';
reset role;
select is((select count(*)::int from public.client_task_completions where task_id = :'fridge'), 1, 'nor undoes a tick');
select tests.add_client(:'ws_a', :'a1');

-- ---------- Deleting a task removes its completions ----------
select tests.act_as(:'coach_a');
delete from public.client_tasks where id = :'fridge';
reset role;
select is((select count(*)::int from public.client_task_completions where task_id = :'fridge'), 0, 'deleting a task deletes its completions');

-- ---------- The 9 am due-day reminder ----------
-- a2 and a3 in London (UTC in November), b1 with no zone. Due on Fri 27 Nov 2026.
update public.profiles set time_zone = 'Europe/London' where id in (:'a2', :'a3');
update public.profiles set time_zone = 'UTC' where id = :'b1';
update public.profiles set first_name = 'Luca' where id = :'coach_a';
-- a2 and a3 have the app on build 10 (tasks ship in it); b1 too, but has no zone. a1 (London too) is still on build 9.
insert into public.push_devices (token, user_id, app_build) values
  (repeat('a', 64), :'a2', 10), (repeat('b', 64), :'a3', 11), (repeat('c', 64), :'b1', 10), (repeat('d', 64), :'a1', 9);
update public.profiles set time_zone = 'Europe/London' where id = :'a1';
insert into public.client_tasks (workspace_id, client_id, title, due_on, created_by) values
  (:'ws_a', :'a2', 'Photo of lunch', '2026-11-27', :'coach_a'),
  (:'ws_a', :'a2', 'Book a massage', '2026-11-27', :'coach_a'),
  (:'ws_a', :'a2', 'Not today', '2026-11-28', :'coach_a'),
  (:'ws_a', :'a1', 'Old app', '2026-11-27', :'coach_a'),
  (:'ws_b', :'b1', 'No zone', '2026-11-27', :'coach_b');
insert into public.client_tasks (workspace_id, client_id, title, repeat, due_on, created_by) values
  (:'ws_a', :'a3', 'Stretch', 'weekly', '2026-11-13', :'coach_a');

select is(private.enqueue_task_reminders('2026-11-27 08:45:00+00'), 0, 'nothing before 9 am local');
select is(private.enqueue_task_reminders('2026-11-27 09:05:00+00'), 2, 'at 9 am each client with a task due today gets one');
select results_eq(
  format($$select type, group_key, data from public.push_outbox where user_id = %L$$, :'a2'),
  format($$values ('task_due'::text, 'task_due:%s:2026-11-27'::text, '{"actorName": "Luca", "count": 2}'::jsonb)$$, :'ws_a'),
  'one push per client, workspace and day, with the coach''s first name and a count, never the task text');
select is((select count(*)::int from public.push_outbox where user_id = :'a3' and type = 'task_due' and workspace_id = :'ws_a'), 1,
  'a weekly task reminds on each occurrence');
-- The sender sends a task push only to devices on build 10 or later: the context gives each token's build.
insert into public.push_devices (token, user_id, app_build) values (repeat('e', 64), :'a2', 9);
select results_eq(
  format($$select (select array_agg(b order by t) from unnest(tokens, builds) as x(t, b)) from public.push_user_context(array[%L]::uuid[])$$, :'a2'),
  $$values (array[10, 9])$$, 'the sender gets each device''s build next to its token');
select is(private.enqueue_task_reminders('2026-11-27 09:20:00+00'), 0, 'the next run that hour adds nothing');
select is((select count(*)::int from public.push_outbox where user_id = :'b1'), 0, 'a client with no known zone is skipped');
select is((select count(*)::int from public.push_outbox where user_id = :'a1' and type = 'task_due'), 0,
  'a client whose app is older than build 10 (no tasks screen) is skipped');
insert into public.client_task_completions (task_id, workspace_id, client_id, occurred_on)
  select id, workspace_id, client_id, null from public.client_tasks where title = 'Photo of lunch';
select is(private.enqueue_task_reminders('2026-11-28 09:05:00+00'), 1, 'the next day: only the task due that day');
select is(private.enqueue_task_reminders('2026-11-27 10:05:00+00'), 0, 'nothing after 10 am');

select * from finish();
rollback;
