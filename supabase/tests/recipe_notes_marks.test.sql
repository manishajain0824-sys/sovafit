begin;
select plan(34);

-- 20261224130000_recipe_notes_marks.sql: recipe notes, and bold and italic beside the plain instructions.
select tests.create_user('rn-coach@t.local', 'Coach') as coach \gset
select tests.create_user('rn-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('rn-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('rn-a2@t.local', 'Client A2') as a2 \gset
select tests.create_user('rn-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('RN', :'coach') as ws \gset
select tests.create_workspace('RN B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws', :'a1');
select tests.add_client(:'ws', :'a2');
select tests.add_client(:'ws_b', :'b1');
select gen_random_uuid() as r1 \gset
select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
set local role service_role;
select public.cache_external_food('{"kind":"usda","source_id":"990101","name":"RN oats","kcal":400,"protein":10,"carbs":60,"fat":10}'::jsonb) as oats \gset
reset role;
select set_config('app.ings', format('[{"food_version_id":"%s","serving_label":"100 g","quantity":1}]', :'oats'), true);

select ok((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p where p.oid = 'public.save_recipe(jsonb, jsonb)'::regprocedure)
  and has_function_privilege('authenticated', 'public.save_recipe(jsonb, jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.save_recipe(jsonb, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'private.recipes_owner_gone()', 'execute'), 'the changed functions keep their security and grants');
select ok(not has_column_privilege('authenticated', 'public.recipes', 'notes', 'insert,update')
  and not has_column_privilege('authenticated', 'public.recipes', 'how_to_marks', 'insert,update'), 'only save_recipe writes the new columns');
select tests.act_as(:'a1');
select public.save_recipe(json_build_object('workspace_id', :'ws', 'id', :'r1', 'name', 'RN', 'yield_servings', 2, 'how_to', 'Mix it')::jsonb, current_setting('app.ings')::jsonb);
select is((select row(how_to, how_to_marks, notes)::text from public.recipes where id = :'r1'), (select row('Mix it'::text, '[]'::jsonb, null::text)::text), 'an older app: no styles, no notes');
select public.save_recipe(json_build_object('workspace_id', :'ws', 'id', :'r1', 'name', 'RN', 'yield_servings', 2, 'how_to', 'Mix it', 'how_to_marks', '[{"from":0,"to":3,"style":"b"}]'::jsonb, 'notes', E'  Rest it.\n ')::jsonb, current_setting('app.ings')::jsonb);
select is((select row(how_to, how_to_marks, notes)::text from public.recipes where id = :'r1'), (select row('Mix it'::text, '[{"from":0,"to":3,"style":"b"}]'::jsonb, 'Rest it.'::text)::text), 'styles and trimmed notes are saved');
select public.save_recipe(json_build_object('workspace_id', :'ws', 'id', :'r1', 'name', 'RN', 'yield_servings', 2, 'how_to', 'Mix it')::jsonb, current_setting('app.ings')::jsonb);
select is((select row(how_to, how_to_marks, notes)::text from public.recipes where id = :'r1'), (select row('Mix it'::text, '[{"from":0,"to":3,"style":"b"}]'::jsonb, 'Rest it.'::text)::text), 'an older app saving the same text keeps both');
select public.save_recipe(json_build_object('workspace_id', :'ws', 'id', :'r1', 'name', 'RN', 'yield_servings', 2, 'how_to', 'Fix it')::jsonb, current_setting('app.ings')::jsonb);
select is((select row(how_to, how_to_marks, notes)::text from public.recipes where id = :'r1'), (select row('Fix it'::text, '[]'::jsonb, 'Rest it.'::text)::text), 'an older app changing the text clears the styles and keeps the notes');
select public.save_recipe(json_build_object('workspace_id', :'ws', 'id', :'r1', 'name', 'RN', 'yield_servings', 2, 'how_to', '🍳 Fry', 'how_to_marks', '[{"from":2,"to":5,"style":"i","x":1}]'::jsonb, 'notes', ' ')::jsonb, current_setting('app.ings')::jsonb);
select is((select row(how_to, how_to_marks, notes)::text from public.recipes where id = :'r1'), (select row('🍳 Fry'::text, '[{"from":2,"to":5,"style":"i"}]'::jsonb, null::text)::text), 'an emoji counts as one character, extra keys are dropped, blank notes clear');
select public.save_recipe(json_build_object('workspace_id', :'ws', 'id', :'r1', 'name', 'RN', 'yield_servings', 2, 'how_to', '🍳 Fry', 'how_to_marks', null, 'notes', null)::jsonb, current_setting('app.ings')::jsonb);
select is((select row(how_to, how_to_marks, notes)::text from public.recipes where id = :'r1'), (select row('🍳 Fry'::text, '[]'::jsonb, null::text)::text), 'null clears both');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'id', %L, 'name', 'RN', 'yield_servings', 2, 'how_to', '🍳 Fry', 'how_to_marks', '[{"from":0,"to":6,"style":"b"}]'::jsonb)::jsonb, current_setting('app.ings')::jsonb)$$, :'ws', :'r1'),
  '22023', 'The bold and italic text is not valid.', 'styles: past the end is refused');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'id', %L, 'name', 'RN', 'yield_servings', 2, 'how_to', '🍳 Fry', 'how_to_marks', '[{"from":2,"to":2,"style":"b"}]'::jsonb)::jsonb, current_setting('app.ings')::jsonb)$$, :'ws', :'r1'),
  '22023', 'The bold and italic text is not valid.', 'styles: empty is refused');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'id', %L, 'name', 'RN', 'yield_servings', 2, 'how_to', '🍳 Fry', 'how_to_marks', '[{"from":-1,"to":2,"style":"b"}]'::jsonb)::jsonb, current_setting('app.ings')::jsonb)$$, :'ws', :'r1'),
  '22023', 'The bold and italic text is not valid.', 'styles: before the start is refused');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'id', %L, 'name', 'RN', 'yield_servings', 2, 'how_to', '🍳 Fry', 'how_to_marks', '[{"from":0.5,"to":2,"style":"b"}]'::jsonb)::jsonb, current_setting('app.ings')::jsonb)$$, :'ws', :'r1'),
  '22023', 'The bold and italic text is not valid.', 'styles: half a character is refused');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'id', %L, 'name', 'RN', 'yield_servings', 2, 'how_to', '🍳 Fry', 'how_to_marks', '[{"from":0,"to":2,"style":"u"}]'::jsonb)::jsonb, current_setting('app.ings')::jsonb)$$, :'ws', :'r1'),
  '22023', 'The bold and italic text is not valid.', 'styles: an unknown style is refused');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'id', %L, 'name', 'RN', 'yield_servings', 2, 'how_to', '🍳 Fry', 'how_to_marks', '[{"from":0,"to":2}]'::jsonb)::jsonb, current_setting('app.ings')::jsonb)$$, :'ws', :'r1'),
  '22023', 'The bold and italic text is not valid.', 'styles: no style is refused');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'id', %L, 'name', 'RN', 'yield_servings', 2, 'how_to', '🍳 Fry', 'how_to_marks', '[{"from":"0","to":2,"style":"b"}]'::jsonb)::jsonb, current_setting('app.ings')::jsonb)$$, :'ws', :'r1'),
  '22023', 'The bold and italic text is not valid.', 'styles: a text position is refused');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'id', %L, 'name', 'RN', 'yield_servings', 2, 'how_to', '🍳 Fry', 'how_to_marks', '[{"from":0,"to":1e30,"style":"b"}]'::jsonb)::jsonb, current_setting('app.ings')::jsonb)$$, :'ws', :'r1'),
  '22023', 'The bold and italic text is not valid.', 'styles: a very large position is refused');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'id', %L, 'name', 'RN', 'yield_servings', 2, 'how_to', '🍳 Fry', 'how_to_marks', '["b"]'::jsonb)::jsonb, current_setting('app.ings')::jsonb)$$, :'ws', :'r1'),
  '22023', 'The bold and italic text is not valid.', 'styles: not an object is refused');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'id', %L, 'name', 'RN', 'yield_servings', 2, 'how_to', '🍳 Fry', 'how_to_marks', '{"from":0}'::jsonb)::jsonb, current_setting('app.ings')::jsonb)$$, :'ws', :'r1'),
  '22023', 'The bold and italic text is not valid.', 'styles: not a list is refused');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'id', %L, 'name', 'RN', 'yield_servings', 2, 'how_to', 'Mix', 'how_to_marks', (select jsonb_agg('{"from":0,"to":1,"style":"b"}'::jsonb) from generate_series(1, 501)))::jsonb, current_setting('app.ings')::jsonb)$$, :'ws', :'r1'),
  '22023', 'The bold and italic text is not valid.', 'at most 500 styled pieces');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'id', %L, 'name', 'RN', 'yield_servings', 2, 'notes', repeat('x', 1001))::jsonb, current_setting('app.ings')::jsonb)$$, :'ws', :'r1'), '22023', 'The notes must be 1000 characters or fewer.', 'notes: 1001 is too long');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'id', %L, 'name', 'RN', 'yield_servings', 2, 'notes', 5)::jsonb, current_setting('app.ings')::jsonb)$$, :'ws', :'r1'), '22023', 'The notes are not valid.', 'notes: text only');
select lives_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'id', %L, 'name', 'RN', 'yield_servings', 2, 'how_to', 'Mix it', 'how_to_marks', '[{"from":0,"to":3,"style":"b"}]'::jsonb, 'notes', repeat('x', 1000))::jsonb, current_setting('app.ings')::jsonb)$$, :'ws', :'r1'), 'notes: 1000 is fine');
select tests.act_as(:'a2');
select is((select count(*)::int from public.recipes where id = :'r1' and (notes is not null or how_to_marks <> '[]')), 0, 'another client cannot read them');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'id', %L, 'name', 'RN', 'yield_servings', 2, 'notes', 'hack')::jsonb, current_setting('app.ings')::jsonb)$$, :'ws', :'r1'), '42501', null, 'another client cannot change them');
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.recipes where id = :'r1' and (notes is not null or how_to_marks <> '[]')), 0, 'another workspace''s coach cannot read them');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'id', %L, 'name', 'RN', 'yield_servings', 2, 'notes', 'hack')::jsonb, current_setting('app.ings')::jsonb)$$, :'ws', :'r1'), '42501', null, 'another workspace''s coach cannot change them');
select tests.act_as(:'b1');
select is((select count(*)::int from public.recipes where id = :'r1' and (notes is not null or how_to_marks <> '[]')), 0, 'another workspace''s client cannot read them');
select throws_ok(format($$select public.save_recipe(json_build_object('workspace_id', %L, 'id', %L, 'name', 'RN', 'yield_servings', 2, 'notes', 'hack')::jsonb, current_setting('app.ings')::jsonb)$$, :'ws', :'r1'), '42501', null, 'another workspace''s client cannot change them');

-- A coach's recipe: its notes and styles go with it to a client it is shared with, and to nobody else.
select tests.act_as(:'coach');
select (public.save_recipe(json_build_object('workspace_id', :'ws', 'name', 'RN coach', 'yield_servings', 2, 'how_to', 'Mix it', 'how_to_marks', '[{"from":0,"to":3,"style":"b"}]'::jsonb, 'notes', 'Keeps 3 days.')::jsonb, current_setting('app.ings')::jsonb)) ->> 'recipe_id' as rc \gset
select public.share_recipe(:'rc', array[:'a1']::uuid[]);
select tests.act_as(:'a1');
select is((select row(how_to_marks, notes)::text from public.recipes where id = :'rc'), (select row('[{"from":0,"to":3,"style":"b"}]'::jsonb, 'Keeps 3 days.'::text)::text), 'a client the recipe is shared with reads its notes and styles');
select tests.act_as(:'a2');
select is((select count(*)::int from public.recipes where id = :'rc'), 0, 'a client it is not shared with reads nothing');
select tests.act_as(:'b1');
select is((select count(*)::int from public.recipes where id = :'rc'), 0, 'nor does a client of another workspace');
select tests.act_as(:'coach');
select public.unshare_recipe(:'rc', array[:'a1']::uuid[]);
select tests.act_as(:'a1');
select is((select count(*)::int from public.recipes where id = :'rc'), 0, 'after unsharing the client reads them no more');
reset role;
select throws_ok(format('update public.recipes set how_to_marks = %L where id = %L', '{}', :'r1'), '23514', null, 'the column holds only a list');
delete from auth.users where id = :'a1';
select is((select row(how_to, how_to_marks, notes)::text from public.recipes where id = :'r1'), (select row(''::text, '[]'::jsonb, null::text)::text), 'the account goes: steps, styles and notes are cleared');

select * from finish();
rollback;
