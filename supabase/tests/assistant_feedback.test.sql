begin;
select plan(50);

-- 20261231290000_assistant_feedback.sql: thumbs on Sova answers. Written only through assistant_send_feedback by a coach
-- of the workspace with a secure session; read only by admin staff; kept 30 days; gone with the account.

-- Shape.
select ok((select relrowsecurity from pg_class where oid = 'public.assistant_feedback'::regclass), 'row-level security is on');
select is((select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'assistant_feedback'), 0, 'no policies');
select table_privs_are('public', 'assistant_feedback', 'authenticated', array[]::text[], 'signed-in users have no direct access');
select table_privs_are('public', 'assistant_feedback', 'anon', array[]::text[], 'anon has no direct access');
select ok((select bool_and(p.prosecdef and p.proconfig = array['search_path=""'] and not has_function_privilege('anon', p.oid, 'execute'))
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('assistant_send_feedback', 'admin_assistant_feedback')),
  'both functions: definer, fixed search path, not for anon');
select ok(not has_function_privilege('authenticated', 'private.assistant_feedback_delete_old()', 'execute'), 'the clean-up is not callable');
select is((select count(*)::int from cron.job where jobname = 'assistant-feedback-cleanup'), 1, 'one daily clean-up job');

select tests.create_user('fb-coach@t.local', 'Ann Coach') as coach_a \gset
select tests.create_user('fb-staff@t.local', 'Sid Staff') as staff_a \gset
select tests.create_user('fb-coach-b@t.local', 'Bob Coach') as coach_b \gset
select tests.create_user('fb-client@t.local', 'Cat Client') as client_a \gset
select tests.create_user('fb-admin@t.local', 'Ada Admin') as admin_sup \gset
select tests.create_user('fb-ro@t.local', 'Rob Readonly') as admin_ro \gset
select tests.create_workspace('FB A', :'coach_a') as ws_a \gset
select tests.create_workspace('FB B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'client_a');
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws_a', :'staff_a', 'staff');
insert into public.admin_users (user_id, role) values (:'admin_sup', 'support'), (:'admin_ro', 'readonly');

-- A coach with a secure session.
select tests.act_as(:'coach_a');
select lives_ok(format('select public.assistant_send_feedback(%L, %L, %L)', :'ws_a', 'where', 'up'), 'a thumb up');
select lives_ok(format('select public.assistant_send_feedback(%L, %L, %L, %L, %L)', :'ws_a', 'client_week', 'down', 'wrong_client', '  How is Sam doing?  '),
  'a thumb down with a reason and a shared question');
select lives_ok(format('select public.assistant_send_feedback(%L, %L, %L, %L)', :'ws_a', 'ai', 'down', 'not_what_i_asked'),
  'a thumb down on an AI answer, question not shared');
select throws_ok('select * from public.assistant_feedback', '42501', null, 'the coach cannot read the table, even their own rows');
select throws_ok(format('select * from public.admin_assistant_feedback()'), '42501', null, 'a coach is not admin staff');
select throws_ok(format('select public.assistant_send_feedback(%L, %L, %L)', :'ws_a', 'made_up', 'up'), '22023', 'bad_feedback', 'unknown kind refused');
select throws_ok(format('select public.assistant_send_feedback(%L, %L, %L)', :'ws_a', 'where', 'sideways'), '22023', 'bad_feedback', 'unknown thumb refused');
select throws_ok(format('select public.assistant_send_feedback(%L, %L, %L, %L)', :'ws_a', 'where', 'down', 'other'), '22023', 'bad_feedback', 'unknown reason refused');
select throws_ok(format('select public.assistant_send_feedback(%L, %L, %L, null, %L)', :'ws_a', 'where', 'up', 'hi'), '22023', 'bad_feedback',
  'a question is only kept with a thumb down');
select throws_ok(format('select public.assistant_send_feedback(%L, %L, %L, null, %L)', :'ws_a', 'where', 'down', repeat('x', 2001)), '22001',
  'question_too_long', 'a question over 2000 characters is refused');

-- Other people.
select tests.act_as(:'staff_a');
select lives_ok(format('select public.assistant_send_feedback(%L, %L, %L)', :'ws_a', 'can', 'up'), 'a staff coach of the workspace can send');
select tests.act_as(:'coach_b');
select throws_ok(format('select public.assistant_send_feedback(%L, %L, %L)', :'ws_a', 'where', 'up'), '42501', 'not_coach',
  'a coach of another workspace is refused');
select throws_ok('select * from public.assistant_feedback', '42501', null, 'another workspace''s coach cannot read the table');
select tests.act_as(:'client_a');
select throws_ok(format('select public.assistant_send_feedback(%L, %L, %L)', :'ws_a', 'where', 'up'), '42501', 'not_coach',
  'a client of the workspace is refused');
select throws_ok(format('select * from public.admin_assistant_feedback()'), '42501', null, 'a client cannot use the admin read');
select tests.act_as_session(:'coach_a', gen_random_uuid(), 'aal1');
select throws_ok(format('select public.assistant_send_feedback(%L, %L, %L)', :'ws_a', 'where', 'up'), '42501', 'not_coach',
  'the same coach without a secure session is refused');
select tests.act_as_anon();
select throws_ok(format('select public.assistant_send_feedback(%L, %L, %L)', :'ws_a', 'where', 'up'), '42501', null, 'anon is refused');

-- Admin staff read.
select tests.act_as_aal(:'admin_ro', 'aal2');
select throws_ok('select * from public.admin_assistant_feedback()', '42501', null, 'read-only admin staff cannot read questions');
select tests.act_as_aal(:'admin_sup', 'aal1');
select throws_ok('select * from public.admin_assistant_feedback()', '42501', null, 'admin staff without two-step cannot read');
select tests.act_as_aal(:'admin_sup', 'aal2');
select results_eq('select answer_kind, thumb, reason, question from public.admin_assistant_feedback() order by answer_kind',
  $$values ('ai', 'down', 'not_what_i_asked', null::text), ('can', 'up', null, null), ('client_week', 'down', 'wrong_client', 'How is Sam doing?'), ('where', 'up', null, null)$$,
  'support staff read every row; the shared question is trimmed, the others are empty');
select is((select count(*)::int from public.admin_assistant_feedback() where coach_id = :'coach_a' and workspace_id = :'ws_a'), 3,
  'rows are linked to the coach and workspace');
reset role;

-- Rate cap: 20 a minute per coach (the 4 rows above are older than a minute once moved back).
update public.assistant_feedback set created_at = now() - interval '2 minutes';
select tests.act_as(:'coach_a');
select lives_ok(format('select public.assistant_send_feedback(%L, %L, %L) from generate_series(1, 20)', :'ws_a', 'where', 'up'), '20 in a minute');
select throws_ok(format('select public.assistant_send_feedback(%L, %L, %L)', :'ws_a', 'where', 'up'), 'SV429', 'rate_limited', 'the 21st is refused');
select tests.act_as(:'staff_a');
select lives_ok(format('select public.assistant_send_feedback(%L, %L, %L)', :'ws_a', 'where', 'up'), 'the cap is per coach');
reset role;
-- 200 a day.
update public.assistant_feedback set created_at = now() - interval '2 minutes';
insert into public.assistant_feedback (workspace_id, coach_id, answer_kind, thumb, created_at)
  select :'ws_a', :'coach_a', 'where', 'up', now() - interval '1 hour' from generate_series(1, 180);
select tests.act_as(:'coach_a');
select throws_ok(format('select public.assistant_send_feedback(%L, %L, %L)', :'ws_a', 'where', 'up'), 'SV429', 'rate_limited', 'over 200 in a day is refused');
reset role;

-- A question that names a client who switched the assistant off is never kept (20270101020000).
select tests.create_user('fb-maya@t.local', 'Maya Torres') as maya \gset
select tests.create_user('fb-jose@t.local', 'José Núñez') as jose \gset
select tests.create_user('fb-sam-b@t.local', 'Zoe Park') as zoe_b \gset
select tests.add_client(:'ws_a', :'maya');
select tests.add_client(:'ws_a', :'jose');
select tests.add_client(:'ws_b', :'zoe_b');
insert into public.client_assistant_choices (workspace_id, client_id, allowed)
  values (:'ws_a', :'maya', false), (:'ws_a', :'jose', false), (:'ws_a', :'client_a', true), (:'ws_b', :'zoe_b', false);
select ok(not has_function_privilege(r, 'private.assistant_names_off_client(uuid, text)', 'execute'), r || ' cannot call the name check')
  from unnest(array['anon', 'authenticated', 'service_role']) r;
select is(private.assistant_names_off_client(:'ws_a', q), true, 'names a switched-off client: ' || q)
  from unnest(array['How is Maya doing?', 'MAYA’s week', 'mayas workouts', 'What about Torres', 'did jose train', 'NÚÑEZ']) q;
select is(private.assistant_names_off_client(:'ws_a', q), false, 'names none: ' || q)
  from unnest(array['Who needs me today?', 'How is Cat doing?', 'How is Zoe Park doing?']) q;
update public.assistant_feedback set created_at = now() - interval '2 days';
select tests.act_as(:'coach_a');
select lives_ok(format('select public.assistant_send_feedback(%L, %L, %L, %L, %L)', :'ws_a', 'who_needs_me', 'down', 'wrong_client', 'How is Maya doing?'),
  'the coach gets no error');
select lives_ok(format('select public.assistant_send_feedback(%L, %L, %L, %L, %L)', :'ws_a', 'how_to', 'down', 'wrong_client', 'How is Cat doing?'), 'another client');
reset role;
select results_eq($$select answer_kind, thumb, reason, question from public.assistant_feedback where answer_kind in ('who_needs_me', 'how_to') order by answer_kind$$,
  $$values ('how_to', 'down', 'wrong_client', 'How is Cat doing?'), ('who_needs_me', 'down', 'wrong_client', null::text)$$,
  'the thumb and reason are kept without the question; a question about a client who allows it is kept');

-- 30 days, then gone.
update public.assistant_feedback set created_at = now() - interval '31 days' where answer_kind = 'client_week';
select is(private.assistant_feedback_delete_old(), 1, 'the clean-up deletes rows older than 30 days');
select is((select count(*)::int from public.assistant_feedback where question is not null and answer_kind = 'client_week'), 0, 'the shared question is gone');

-- With the account.
delete from auth.users where id = :'staff_a';
select is((select count(*)::int from public.assistant_feedback where coach_id = :'staff_a'), 0, 'a deleted account takes its rows');

select * from finish();
rollback;
