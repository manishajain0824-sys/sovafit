begin;
select plan(24);

-- "Main goal" becomes pick-several (migration 20261224010000_forms_main_goal_pick_several.sql):
-- (a) a ready-made interview whose "Main goal" is still exactly the original becomes pick-several;
-- (b) one a coach edited (or copied) stays unchanged;
-- (c) forms already sent and saved answers are not touched, and still save and submit.
-- Rows "from before" are made by turning "Main goal" back to pick one, then running the migration's step 2 again.

select tests.create_user('mg-coach-a@t.local', 'Mia Coach') as coach_a \gset
select tests.create_user('mg-vera@t.local', 'Vera Lane') as vera \gset
select tests.create_user('mg-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('mg-bea@t.local', 'Bea Other') as bea \gset
select tests.create_workspace('MG Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('MG Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'vera');
select tests.add_client(:'ws_b', :'bea');

create function pg_temp.goal(p_doc jsonb) returns jsonb language sql as $$
  select jsonb_path_query_first(p_doc, '$.sections[*].questions[*] ? (@.id == "main_goal")');
$$;
-- The original pick-one doc, as the first seed (20261121011000_forms.sql) wrote it.
create function pg_temp.old_doc() returns jsonb language sql as $$
  select jsonb_set(private.form_ready_made_doc(), '{sections,0,questions,0,type}', '"single"');
$$;
-- Step 2 of the migration, as written there.
create function pg_temp.run_step_2() returns void language plpgsql as $$
begin
  alter table public.form_templates disable trigger form_templates_touch;
  update public.form_templates
  set doc = private.form_main_goal_pick_several(doc)
  where ready_made
    and doc is distinct from private.form_main_goal_pick_several(doc);
  alter table public.form_templates enable trigger form_templates_touch;
end;
$$;

-- ---------- New workspaces ----------
select id as tpl_a from public.form_templates where workspace_id = :'ws_a' and ready_made \gset
select id as tpl_b from public.form_templates where workspace_id = :'ws_b' and ready_made \gset
select is(pg_temp.goal(private.form_ready_made_doc()) ->> 'type', 'multi', 'the seed asks "Main goal" as pick-several');
select is((select pg_temp.goal(doc) ->> 'type' from public.form_templates where id = :'tpl_a'), 'multi',
  'a new workspace gets "Main goal" as pick-several');
select is(pg_temp.goal(private.form_ready_made_doc()) - 'type', pg_temp.goal(pg_temp.old_doc()) - 'type',
  'same title, options, Other and required as before');
select ok(public.form_doc_ok(private.form_ready_made_doc()), 'the new seed is a valid form');

-- ---------- (c) A form sent before, half filled ----------
alter table public.form_templates disable trigger form_templates_touch;
update public.form_templates set doc = pg_temp.old_doc(), updated_at = '2026-12-01 09:00+00' where id = :'tpl_a';
alter table public.form_templates enable trigger form_templates_touch;
select tests.act_as(:'coach_a');
insert into public.client_forms (workspace_id, client_id, template_id) values (:'ws_a', :'vera', :'tpl_a');
select id as f1 from public.client_forms where client_id = :'vera' \gset
select tests.act_as(:'vera');
insert into public.client_form_answers (form_id, question_id, value) values (:'f1', 'main_goal', '{"choices":["sport"]}');
reset role;
select set_config('request.jwt.claims', '', true);
select snapshot as snap_before from public.client_forms where id = :'f1' \gset
create temp table answers_before as select * from public.client_form_answers;

-- ---------- (a) and (b): ready-made interviews coaches already have ----------
-- B: the coach edited the title. A copy of the original in A (not the ready-made one).
update public.form_templates
set doc = jsonb_set(pg_temp.old_doc(), '{sections,0,questions,0,title}', '"Your main goal"')
where id = :'tpl_b';
insert into public.form_templates (workspace_id, name, doc) values (:'ws_a', 'Copy of interview', pg_temp.old_doc())
returning id as tpl_copy \gset

select lives_ok($$select pg_temp.run_step_2()$$, 'step 2 runs');

select is((select doc from public.form_templates where id = :'tpl_a'), private.form_ready_made_doc(),
  '(a) an untouched ready-made interview becomes the new seed: only "Main goal" changes, to pick-several');
select is((select updated_at from public.form_templates where id = :'tpl_a'), '2026-12-01 09:00+00'::timestamptz,
  '(a) its updated_at is kept, so the coach''s list keeps its order');
select is((select pg_temp.goal(doc) from public.form_templates where id = :'tpl_b'),
  jsonb_set(pg_temp.goal(pg_temp.old_doc()), '{title}', '"Your main goal"'), '(b) a coach''s edited "Main goal" stays as it was');
select is((select doc from public.form_templates where id = :'tpl_copy'), pg_temp.old_doc(),
  '(b) a coach''s own copy stays as it was');

-- (b) Every other kind of edit is left alone; an original moved to another place still upgrades.
select is(private.form_main_goal_pick_several(jsonb_set(pg_temp.old_doc(), '{sections,0,questions,0,required}', 'false')),
  jsonb_set(pg_temp.old_doc(), '{sections,0,questions,0,required}', 'false'), '(b) made optional: unchanged');
select is(private.form_main_goal_pick_several(pg_temp.old_doc() #- '{sections,0,questions,0,options,6}'),
  pg_temp.old_doc() #- '{sections,0,questions,0,options,6}', '(b) an option removed: unchanged');
select is(private.form_main_goal_pick_several(jsonb_set(pg_temp.old_doc(), '{sections,0,questions,0,options,0,label}', '"Lose weight"')),
  jsonb_set(pg_temp.old_doc(), '{sections,0,questions,0,options,0,label}', '"Lose weight"'), '(b) an option renamed: unchanged');
select is(private.form_main_goal_pick_several(jsonb_set(pg_temp.old_doc(), '{sections,0,questions,0,short}', '"Goal"')),
  jsonb_set(pg_temp.old_doc(), '{sections,0,questions,0,short}', '"Goal"'), '(b) a short label added: unchanged');
select is(private.form_main_goal_pick_several(pg_temp.old_doc() #- '{sections,0,questions,0,other}'),
  pg_temp.old_doc() #- '{sections,0,questions,0,other}', '(b) Other turned off: unchanged');
select is(private.form_main_goal_pick_several(jsonb_set(pg_temp.old_doc(), '{sections,1,questions}',
    (pg_temp.old_doc() #> '{sections,1,questions}') || jsonb_build_array(pg_temp.goal(pg_temp.old_doc()))) ),
  jsonb_set(pg_temp.old_doc(), '{sections,1,questions}',
    (pg_temp.old_doc() #> '{sections,1,questions}') || jsonb_build_array(pg_temp.goal(pg_temp.old_doc()))),
  '(b) two "Main goal" questions (can''t tell which): unchanged');
select is(pg_temp.goal(private.form_main_goal_pick_several(jsonb_set(pg_temp.old_doc(), '{sections}',
    jsonb_build_array(pg_temp.old_doc() #> '{sections,1}', pg_temp.old_doc() #> '{sections,0}')))) ->> 'type',
  'multi', '(a) an original "Main goal" in a moved section still becomes pick-several');
select is(private.form_main_goal_pick_several(private.form_ready_made_doc()), private.form_ready_made_doc(),
  'running it again changes nothing');

-- (c) Forms already sent and saved answers are not touched.
select is((select snapshot from public.client_forms where id = :'f1'), :'snap_before'::jsonb,
  '(c) a form already sent keeps its own pick-one copy');
select is((select pg_temp.goal(snapshot) ->> 'type' from public.client_forms where id = :'f1'), 'single',
  '(c) ...so it opens as it was sent');
select set_eq($$select form_id, question_id, value from public.client_form_answers$$,
  $$select form_id, question_id, value from answers_before$$, '(c) saved answers are unchanged');

-- (c) The half-filled form still saves and submits; a new form from the upgraded interview takes several goals.
select tests.act_as(:'vera');
select lives_ok(format($$insert into public.client_form_answers (form_id, question_id, value)
  values (%L, 'in_months', '{"text":"Run 5 km"}')$$, :'f1'), '(c) Vera keeps filling the old form');
select lives_ok(format($$update public.client_forms set status = 'submitted' where id = %L$$, :'f1'),
  '(c) ...and submits it');
select tests.act_as(:'coach_a');
insert into public.client_forms (workspace_id, client_id, template_id) values (:'ws_a', :'vera', :'tpl_a')
returning id as f2 \gset
select tests.act_as(:'vera');
select lives_ok(format($$insert into public.client_form_answers (form_id, question_id, value)
  values (%L, 'main_goal', '{"choices":["sport","feel_better"]}')$$, :'f2'), 'a new form saves two main goals');

-- Nobody but the database can run the new function.
reset role;
select ok(not has_function_privilege('authenticated', 'private.form_main_goal_pick_several(jsonb)', 'execute')
  and not has_function_privilege('anon', 'private.form_main_goal_pick_several(jsonb)', 'execute'),
  'clients and coaches can''t call the upgrade function');

select * from finish();
rollback;
