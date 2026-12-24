begin;
select plan(9);

-- "Main goal" is pick-several in the ready-made interview new workspaces get
-- (migration 20261224010000_forms_main_goal_pick_several.sql). Only the seed changed.

select tests.create_user('mg-coach-a@t.local', 'Mia Coach') as coach_a \gset
select tests.create_user('mg-vera@t.local', 'Vera Lane') as vera \gset
select tests.create_user('mg-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_workspace('MG Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('MG Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'vera');

create function pg_temp.goal(p_doc jsonb) returns jsonb language sql as $$
  select jsonb_path_query_first(p_doc, '$.sections[*].questions[*] ? (@.id == "main_goal")');
$$;

select is(pg_temp.goal(private.form_ready_made_doc()) ->> 'type', 'multi', 'the seed asks "Main goal" as pick-several');
select is(pg_temp.goal(private.form_ready_made_doc()) - 'type',
  '{"id":"main_goal","title":"Main goal","required":true,"other":true,"options":[{"id":"lose_fat","label":"Lose fat"},{"id":"build_muscle","label":"Build muscle"},{"id":"get_stronger","label":"Get stronger"},{"id":"get_fitter","label":"Get fitter"},{"id":"move_without_pain","label":"Move without pain"},{"id":"sport","label":"Sport"},{"id":"feel_better","label":"Feel better"}]}'::jsonb,
  'same title, options, Other and required as before');
select ok(public.form_doc_ok(private.form_ready_made_doc()), 'the seed is a valid form');
select is((select pg_temp.goal(doc) ->> 'type' from public.form_templates where workspace_id = :'ws_a' and ready_made), 'multi',
  'a new workspace gets "Main goal" as pick-several');
select is((select count(*)::int from public.form_templates where workspace_id = :'ws_a' and ready_made), 1,
  'and still exactly one ready-made interview');
select ok(not has_function_privilege('authenticated', 'private.form_ready_made_doc()', 'execute')
  and not has_function_privilege('anon', 'private.form_ready_made_doc()', 'execute'), 'clients and coaches can''t call the seed');

-- A form sent from it takes several goals, and a one-choice answer still saves.
select id as tpl_a from public.form_templates where workspace_id = :'ws_a' and ready_made \gset
select tests.act_as(:'coach_a');
insert into public.client_forms (workspace_id, client_id, template_id) values (:'ws_a', :'vera', :'tpl_a') returning id as f1 \gset
select tests.act_as(:'vera');
select lives_ok(format($$insert into public.client_form_answers (form_id, question_id, value)
  values (%L, 'main_goal', '{"choices":["sport","feel_better"]}')$$, :'f1'), 'Vera picks two main goals');
select lives_ok(format($$update public.client_form_answers set value = '{"choices":["sport"]}'
  where form_id = %L and question_id = 'main_goal'$$, :'f1'), 'a one-choice answer still saves');

-- Another workspace still can't see it.
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.client_form_answers where form_id = :'f1'), 0, 'coach B can''t see A''s answers');

select * from finish();
rollback;
