begin;
select plan(102);

-- Questionnaires (migration 20261121011000_forms.sql): templates, filled-in forms (sent to a client or filled in by
-- the coach, linked or not), answers, the lock on submit, versions, "Add to client", and the pushes.

-- Fixtures (as postgres): workspace A (coach A, staff S) with clients vera and tom; workspace B with client bea.
select tests.create_user('qn-coach-a@t.local', 'Luca Coach') as coach_a \gset
select tests.create_user('qn-staff-a@t.local', 'Sam Staff') as staff_a \gset
select tests.create_user('qn-vera@t.local', 'Vera Kim') as vera \gset
select tests.create_user('qn-tom@t.local', 'Tom Reyes') as tom \gset
select tests.create_user('qn-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('qn-bea@t.local', 'Bea Other') as bea \gset
select tests.create_workspace('QN Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('QN Workspace B', :'coach_b') as ws_b \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws_a', :'staff_a', 'staff');
select tests.add_client(:'ws_a', :'vera');
select tests.add_client(:'ws_a', :'tom');
select tests.add_client(:'ws_b', :'bea');
insert into public.push_devices (token, user_id, app_build) values (repeat('c', 64), :'vera', 11);

create function pg_temp.as_owner() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', '', true);
end;
$$;

-- ---------- Structure ----------
select ok((select bool_and(relrowsecurity) from pg_class
  where oid in ('public.form_templates'::regclass, 'public.client_forms'::regclass, 'public.client_form_answers'::regclass)),
  'RLS is enabled on all three tables');
select ok(not has_table_privilege('anon', 'public.form_templates', 'select')
  and not has_table_privilege('anon', 'public.client_forms', 'select')
  and not has_table_privilege('anon', 'public.client_form_answers', 'select'), 'anon has no table access');
select ok(not has_column_privilege('authenticated', 'public.client_forms', 'snapshot', 'insert')
  and not has_column_privilege('authenticated', 'public.client_forms', 'snapshot', 'update')
  and not has_column_privilege('authenticated', 'public.client_forms', 'version', 'update')
  and not has_column_privilege('authenticated', 'public.client_forms', 'workspace_id', 'update')
  and not has_column_privilege('authenticated', 'public.client_forms', 'submitted_at', 'update'),
  'the copy, version, owner and submit time are the server''s');
select ok(not has_table_privilege('authenticated', 'public.client_form_answers', 'delete')
  and not has_column_privilege('authenticated', 'public.client_form_answers', 'workspace_id', 'insert')
  and not has_column_privilege('authenticated', 'public.client_form_answers', 'answered_by', 'insert'),
  'answers can''t be deleted or their owner spoofed');
select ok(not has_function_privilege('authenticated', 'private.form_ready_made_doc()', 'execute')
  and not has_function_privilege('authenticated', 'private.push_on_client_form_sent()', 'execute'),
  'nobody signed in can call the private helpers');
select ok(not has_function_privilege('anon', 'public.attach_client_form(uuid, uuid)', 'execute'), 'anon can''t attach');

-- ---------- The ready-made interview ----------
select is((select count(*)::int from public.form_templates where workspace_id = :'ws_a' and ready_made), 1,
  'a new workspace gets the ready-made interview');
select is((select jsonb_array_length(jsonb_path_query_array(doc, '$.sections[*].questions[*]'))
  from public.form_templates where workspace_id = :'ws_a' and ready_made), 33, 'with 33 questions');
select is((select count(*)::int from public.workspaces w
  where not exists (select 1 from public.form_templates t where t.workspace_id = w.id and t.ready_made)), 0,
  'every workspace has one (back-fill)');
select id as tpl_a from public.form_templates where workspace_id = :'ws_a' and ready_made \gset
select id as tpl_b from public.form_templates where workspace_id = :'ws_b' and ready_made \gset

-- ---------- Templates: the workspace's coaches only ----------
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.form_templates), 1, 'coach A sees only his templates');
select lives_ok(format($$update public.form_templates set name = 'Intake' where id = %L$$, :'tpl_a'), 'coach A renames it');
select lives_ok(format($$insert into public.form_templates (workspace_id, name, doc)
  values (%L, 'Nutrition habits', '{"v":1,"sections":[{"id":"s1","title":"Food","questions":[{"id":"q1","title":"Meals a day","type":"number","required":true}]}]}')$$, :'ws_a'),
  'coach A creates a template');
select throws_ok(format($$insert into public.form_templates (workspace_id, name, doc)
  values (%L, 'Bad', '{"v":1,"sections":[{"id":"s1","title":"S","questions":[{"id":"q1","title":"Q","type":"essay"}]}]}')$$, :'ws_a'),
  '23514', null, 'an unknown question type is refused');
select throws_ok(format($$insert into public.form_templates (workspace_id, name, doc) values (%L, 'X', '{"v":1,"sections":[]}')$$, :'ws_b'),
  '42501', null, 'coach A can''t add to workspace B');
update public.form_templates set name = 'Hacked' where id = :'tpl_b';
select tests.act_as(:'coach_b');
select is((select name from public.form_templates where id = :'tpl_b'), 'Initial client interview', 'coach A can''t edit B''s template');
select is((select count(*)::int from public.form_templates where workspace_id = :'ws_a'), 0, 'coach B can''t read A''s templates');
select tests.act_as(:'vera');
select is((select count(*)::int from public.form_templates), 0, 'a client can''t read templates');
select tests.act_as(:'staff_a');
select is((select count(*)::int from public.form_templates), 2, 'staff of A read A''s templates');

-- ---------- Sending ----------
select tests.act_as(:'coach_a');
select lives_ok(format($$insert into public.client_forms (workspace_id, client_id, template_id, note)
  values (%L, %L, %L, 'Hi Vera, a few questions so I can plan your training.')$$, :'ws_a', :'vera', :'tpl_a'),
  'coach A sends the interview to Vera');
select id as f1 from public.client_forms where client_id = :'vera' \gset
select results_eq(format($$select status, version, filled_by, name, flag_count, created_by from public.client_forms where id = %L$$, :'f1'),
  format($$values ('sent'::text, 1, 'client'::text, 'Intake'::text, 0, %L::uuid)$$, :'coach_a'), 'it starts not started, version 1, by coach A');
select is((select jsonb_array_length(jsonb_path_query_array(snapshot, '$.sections[*].questions[*]')) from public.client_forms where id = :'f1'),
  33, 'it carries its own copy of the questions');
select throws_ok(format($$insert into public.client_forms (workspace_id, client_id, template_id) values (%L, %L, %L)$$, :'ws_a', :'bea', :'tpl_a'),
  '42501', null, 'coach A can''t send to a client of B');
select throws_ok(format($$insert into public.client_forms (workspace_id, client_id, template_id) values (%L, %L, %L)$$, :'ws_a', :'vera', :'tpl_b'),
  '22023', null, 'coach A can''t send B''s template');
select throws_ok(format($$insert into public.client_forms (workspace_id, template_id) values (%L, %L)$$, :'ws_a', :'tpl_a'),
  '22023', null, 'a form to fill in needs a client');

select pg_temp.as_owner();
select is((select count(*)::int from public.push_outbox where user_id = :'vera' and type = 'form_request'
  and group_key = 'form_request:' || :'f1' and not_before > now() + interval '10 seconds'
  and data ->> 'actorName' = 'Luca' and (data ->> 'minutes')::int = 10 and data ->> 'reminder' = 'false'), 1,
  'Vera gets a push 15 s later (time for Undo), with the size but no answers');
select is((select data ->> 'name' from public.push_outbox where group_key = 'form_request:' || :'f1'), 'Intake',
  'the ready-made interview is named on the lock screen');
select tests.act_as(:'coach_a');
insert into public.client_forms (workspace_id, client_id, template_id)
values (:'ws_a', :'tom', (select id from public.form_templates where name = 'Nutrition habits')) returning id as f_custom \gset
select pg_temp.as_owner();
select is((select data ->> 'name' from public.push_outbox where group_key = 'form_request:' || :'f_custom'), '',
  'a coach''s own form name never goes on the lock screen');
delete from public.client_forms where id = :'f_custom';
-- One of each version per client.
set local session_replication_role = replica;
select throws_ok(format($$insert into public.client_forms (workspace_id, client_id, template_id, lineage_id, version, name, snapshot, status)
  select workspace_id, client_id, template_id, lineage_id, version, name, snapshot, status from public.client_forms where id = %L$$, :'f1'),
  '23505', null, 'two forms can''t share a version');
set local session_replication_role = origin;

-- Later template edits never touch a sent form.
select tests.act_as(:'coach_a');
update public.form_templates set doc = '{"v":1,"sections":[]}' where id = :'tpl_a';
select is((select jsonb_array_length(snapshot -> 'sections') from public.client_forms where id = :'f1'), 4,
  'editing the template leaves the sent copy alone');
select pg_temp.as_owner();
update public.form_templates set doc = private.form_ready_made_doc() where id = :'tpl_a';

-- ---------- Who sees what ----------
select tests.act_as(:'vera');
select is((select count(*)::int from public.client_forms), 1, 'Vera sees her form');
select tests.act_as(:'tom');
select is((select count(*)::int from public.client_forms), 0, 'Tom can''t see Vera''s form');
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.client_forms), 0, 'coach B can''t see A''s forms');
select tests.act_as(:'bea');
select is((select count(*)::int from public.client_forms), 0, 'a client of B can''t see A''s forms');

-- ---------- Answering ----------
select tests.act_as(:'vera');
select lives_ok(format($$insert into public.client_form_answers (form_id, question_id, value)
  values (%L, 'main_goal', '{"choices":["get_stronger"]}')$$, :'f1'), 'Vera answers a question');
select is((select status from public.client_forms where id = :'f1'), 'in_progress', 'the first answer starts the form');
select lives_ok(format($$insert into public.client_form_answers (form_id, question_id, value)
  values (%L, 'main_goal', '{"choices":["sport"]}') on conflict (form_id, question_id) do update set value = excluded.value$$, :'f1'),
  'Vera changes her answer (autosave upsert)');
select is((select value ->> 'choices' from public.client_form_answers where form_id = :'f1' and question_id = 'main_goal'),
  '["sport"]', 'the answer is the latest tap');
select lives_ok(format($$insert into public.client_form_answers (form_id, question_id, value)
  values (%L, 'main_goal', '{"choices":["sport"]}') on conflict (form_id, question_id) do update
  set form_id = excluded.form_id, question_id = excluded.question_id, value = excluded.value$$, :'f1'),
  'the upsert as supabase-js sends it (every column in the update) works');
select throws_ok(format($$update public.client_form_answers set question_id = 'why' where form_id = %L and question_id = 'main_goal'$$, :'f1'),
  '42501', null, 'an answer can''t be moved to another question');
select throws_ok(format($$update public.client_form_answers set form_id = gen_random_uuid() where form_id = %L and question_id = 'main_goal'$$, :'f1'),
  '42501', null, 'or to another form');
select throws_ok(format($$insert into public.client_form_answers (form_id, question_id, value) values (%L, 'nope', '{}')$$, :'f1'),
  '22023', null, 'a question not in the form is refused');
select lives_ok(format($$update public.client_forms set progress = 2 where id = %L$$, :'f1'), 'Vera records her progress');
select throws_ok(format($$update public.client_forms set reminded_at = now() where id = %L$$, :'f1'),
  '42501', null, 'Vera can''t set the reminder');

select tests.act_as(:'tom');
select throws_ok(format($$insert into public.client_form_answers (form_id, question_id, value) values (%L, 'why', '{"text":"x"}')$$, :'f1'),
  '42501', null, 'Tom can''t answer Vera''s form');
select tests.act_as(:'coach_a');
select throws_ok(format($$insert into public.client_form_answers (form_id, question_id, value) values (%L, 'why', '{"text":"x"}')$$, :'f1'),
  '42501', null, 'the coach can''t answer a form sent to the client');
select is((select count(*)::int from public.client_form_answers where form_id = :'f1'), 1, 'the coach reads Vera''s answers');
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.client_form_answers), 0, 'coach B reads no answers of A');

-- ---------- Remind ----------
select tests.act_as(:'coach_a');
select lives_ok(format($$update public.client_forms set reminded_at = now() where id = %L$$, :'f1'), 'coach A reminds Vera');
select throws_ok(format($$update public.client_forms set reminded_at = now() + interval '1 minute' where id = %L$$, :'f1'),
  '22023', null, 'not again within 10 minutes');
select pg_temp.as_owner();
select is((select count(*)::int from public.push_outbox where user_id = :'vera' and type = 'form_request' and data ->> 'reminder' = 'true'),
  1, 'the reminder queues one more push');

-- ---------- Submit and the lock ----------
select tests.act_as(:'vera');
insert into public.client_form_answers (form_id, question_id, value) values
  (:'f1', 'medication', '{"yes":true}'), (:'f1', 'medication_which', '{"text":"Ibuprofen some days"}'),
  (:'f1', 'pain', '{"yes":true}'), (:'f1', 'medical', '{"yes":false}');
select lives_ok(format($$update public.client_forms set status = 'submitted' where id = %L$$, :'f1'), 'Vera sends it to Luca');
select results_eq(format($$select status, flag_count, submitted_at is not null, reviewed_at is null from public.client_forms where id = %L$$, :'f1'),
  $$values ('submitted'::text, 2, true, true)$$, 'it is submitted with 2 flags, waiting for review');
update public.client_form_answers set value = '{"choices":["lose_fat"]}' where form_id = :'f1' and question_id = 'main_goal';
select is((select value ->> 'choices' from public.client_form_answers where form_id = :'f1' and question_id = 'main_goal'),
  '["sport"]', 'Vera can''t change an answer after sending');
select throws_ok(format($$insert into public.client_form_answers (form_id, question_id, value) values (%L, 'why', '{"text":"late"}')$$, :'f1'),
  '42501', null, 'nor add one');
select throws_ok(format($$update public.client_forms set progress = 0 where id = %L$$, :'f1'), '42501', null, 'nor change the form');
select tests.act_as(:'coach_a');
select throws_ok(format($$update public.client_forms set reminded_at = now() + interval '1 hour' where id = %L$$, :'f1'), '42501', null,
  'the coach can''t remind about a sent form');
select is((select count(*)::int from public.client_forms where id = :'f1'), 1, 'still there');
delete from public.client_forms where id = :'f1';
select is((select count(*)::int from public.client_forms where id = :'f1'), 1, 'a submitted form can''t be deleted');
select lives_ok(format($$update public.client_forms set reviewed_at = now() where id = %L$$, :'f1'), 'the coach marks it reviewed');
select throws_ok(format($$update public.client_forms set reviewed_at = now() + interval '1 hour' where id = %L$$, :'f1'), '42501', null,
  'only once');

-- ---------- Send again, Undo ----------
select lives_ok(format($$insert into public.client_forms (workspace_id, client_id, template_id) values (%L, %L, %L)$$, :'ws_a', :'vera', :'tpl_a'),
  'Send again');
select is((select max(version) from public.client_forms where client_id = :'vera'), 2, 'makes version 2');
select id as f2 from public.client_forms where client_id = :'vera' and version = 2 \gset
delete from public.client_forms where id = :'f2';
select is((select count(*)::int from public.client_forms where id = :'f2'), 0, 'Undo deletes the unsent form');
select pg_temp.as_owner();
select is((select count(*)::int from public.push_outbox where group_key = 'form_request:' || :'f2'), 0, 'and its waiting push');
select tests.act_as(:'coach_a');
select lives_ok(format($$insert into public.client_forms (workspace_id, client_id, source_form_id) values (%L, %L, %L)$$, :'ws_a', :'vera', :'f1'),
  'Send again from the earlier copy works too');
select is((select version from public.client_forms where source_form_id = :'f1'), 2, 'version 2 again');

-- ---------- Coach-filled forms ----------
select lives_ok(format($$insert into public.client_forms (workspace_id, filled_by, person_name, template_id) values (%L, 'coach', 'Nina Park', %L)$$, :'ws_a', :'tpl_a'),
  'the coach starts an unlinked interview for someone not yet a client');
select id as f3 from public.client_forms where person_name = 'Nina Park' \gset
select results_eq(format($$select status, version from public.client_forms where id = %L$$, :'f3'), $$values ('in_progress'::text, 1)$$,
  'it starts in progress');
select lives_ok(format($$insert into public.client_form_answers (form_id, question_id, value) values (%L, 'pain', '{"yes":true}')$$, :'f3'),
  'the coach answers it himself');
select tests.act_as(:'staff_a');
select is((select count(*)::int from public.client_forms where id = :'f3'), 1, 'staff of A see the unlinked form');
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.client_forms where client_id is null), 0, 'coach B can''t');
select tests.act_as(:'vera');
select is((select count(*)::int from public.client_forms where client_id is null), 0, 'clients can''t');
select tests.act_as(:'coach_a');
select lives_ok(format($$update public.client_forms set status = 'submitted' where id = %L$$, :'f3'), 'the coach marks it complete');
select ok((select reviewed_at is not null and flag_count = 1 from public.client_forms where id = :'f3'),
  'a coach-filled form needs no review; its flag is counted');
select pg_temp.as_owner();
select is((select count(*)::int from public.push_outbox where user_id = :'tom' and type = 'form_request'), 0, 'nobody gets a push');
select tests.act_as(:'coach_b');
select is(public.attach_client_form(:'f3', :'bea'), false, 'coach B can''t attach A''s form');
select tests.act_as(:'coach_a');
select throws_ok(format($$select public.attach_client_form(%L, %L)$$, :'f3', :'bea'), '42501', null,
  'coach A can''t attach it to a client of B');
select is(public.attach_client_form(:'f3', :'tom'), true, 'Add to client: Tom joined');
select results_eq(format($$select client_id, status, attached_at is not null from public.client_forms where id = %L$$, :'f3'),
  format($$values (%L::uuid, 'submitted'::text, true)$$, :'tom'), 'it is on Tom''s page, still complete');
select is(public.attach_client_form(:'f3', :'vera'), false, 'and can''t move again');
select tests.act_as(:'tom');
select is((select count(*)::int from public.client_forms where id = :'f3'), 0, 'Tom can''t see the coach''s in-person form');
select is((select count(*)::int from public.client_form_answers where form_id = :'f3'), 0, 'nor its answers');
update public.client_forms set progress = 1 where id = :'f3';
select pg_temp.as_owner();
select is((select progress from public.client_forms where id = :'f3'), 0, 'nor change it');

-- Detach / Undo of Add to client: back to Not linked under its name, for coaches of the workspace, at any time.
select tests.act_as(:'coach_b');
select is(public.detach_client_form(:'f3'), false, 'coach B can''t undo it');
select tests.act_as(:'tom');
select is(public.detach_client_form(:'f3'), false, 'Tom can''t either');
select tests.act_as(:'coach_a');
select is(public.detach_client_form(:'f3'), true, 'coach A undoes it');
select results_eq(format($$select client_id, person_name, attached_at from public.client_forms where id = %L$$, :'f3'),
  $$values (null::uuid, 'Nina Park'::text, null::timestamptz)$$, 'back under Nina Park, Not linked');
select is(public.attach_client_form(:'f3', :'tom'), true, 'and can add it again');
select pg_temp.as_owner();
-- Setup only: the lock holds for everyone, so step around the triggers to age the attach.
set local session_replication_role = replica;
update public.client_forms set attached_at = now() - interval '11 minutes' where id = :'f3';
set local session_replication_role = origin;
select tests.act_as(:'coach_a');
select is(public.detach_client_form(:'f3'), true, 'Detach works later too (it was added to the wrong person)');
select is(public.attach_client_form(:'f3', :'tom'), true, 'and it can go to the right one');
select is(public.detach_client_form(:'f1'), false, 'or a form the client filled in');

-- A coach-filled form for a client is invisible to them, in progress or complete.
select tests.act_as(:'coach_a');
insert into public.client_forms (workspace_id, client_id, filled_by, template_id) values (:'ws_a', :'vera', 'coach', :'tpl_a')
returning id as f4 \gset
update public.client_forms set status = 'submitted' where id = :'f4';
-- Started on her page (no person name): Detach names it after her.
select is(public.detach_client_form(:'f4'), true, 'a form started on a client''s page can be detached too');
select is((select person_name from public.client_forms where id = :'f4'), 'Vera Kim', 'under her name');
select is(public.attach_client_form(:'f4', :'vera'), true, 'and added back');
select tests.act_as(:'vera');
select is((select count(*)::int from public.client_forms where filled_by = 'coach'), 0, 'Vera doesn''t see the coach''s forms');

-- QN11: an unlinked form waits for an invite and lands on the person's page when they join.
select pg_temp.as_owner();
select tests.create_user('qn-june@t.local', 'June Park') as june \gset
select tests.create_invite(:'ws_a', 'qn-june@t.local', 'June Park', :'coach_a', 'qn-june-token') as inv_june \gset
select tests.create_invite(:'ws_b', 'qn-other@t.local', 'Other Person', :'coach_b', 'qn-other-token') as inv_b \gset
select tests.act_as(:'coach_a');
insert into public.client_forms (workspace_id, filled_by, person_name, template_id) values (:'ws_a', 'coach', 'June Park', :'tpl_a')
returning id as f5 \gset
select throws_ok(format($$update public.client_forms set pending_invite_id = %L where id = %L$$, :'inv_b', :'f5'), '22023', null,
  'an invite of another workspace is refused');
select lives_ok(format($$update public.client_forms set pending_invite_id = %L where id = %L$$, :'inv_june', :'f5'),
  'the coach keeps it for June''s invite');
select throws_ok(format($$update public.client_forms set pending_invite_id = %L where id = %L$$, :'inv_june', :'f1'), '22023', null,
  'only an unlinked form he filled in');
select tests.act_as(:'coach_b');
update public.client_forms set pending_invite_id = :'inv_b' where id = :'f5';
select pg_temp.as_owner();
select is((select pending_invite_id from public.client_forms where id = :'f5'), :'inv_june'::uuid, 'coach B can''t touch it');
-- June joins the way claim_invites does it: a definer function (the owner) running with June signed in.
select tests.add_client(:'ws_a', :'june');
select set_config('request.jwt.claims', json_build_object('sub', :'june', 'role', 'authenticated')::text, true);
select lives_ok(format($$update public.client_invites set accepted_at = now(), accepted_by = %L where id = %L$$, :'june', :'inv_june'),
  'June accepts the invite');
select pg_temp.as_owner();
select results_eq(format($$select client_id, pending_invite_id, attached_at is not null from public.client_forms where id = %L$$, :'f5'),
  format($$values (%L::uuid, null::uuid, true)$$, :'june'), 'the waiting form is on June''s page');
select tests.act_as(:'june');
select is((select count(*)::int from public.client_forms where id = :'f5'), 0, 'and June still can''t see it');

select * from finish();
rollback;
