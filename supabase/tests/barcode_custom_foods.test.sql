begin;
select plan(39);

-- Barcode-miss fallback (20261216700000_barcode_custom_foods.sql): custom foods keyed by barcode, per workspace.
-- Workspace A: coach A, clients A1 and A2. Workspace B: coach B, client B1.
select tests.create_user('bc-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('bc-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('bc-a2@t.local', 'Client A2') as a2 \gset
select tests.create_user('bc-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('bc-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('BC A', :'coach_a') as ws_a \gset
select tests.create_workspace('BC B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_b', :'b1');

-- Structure
select has_column('public', 'foods', 'barcode', 'foods has a barcode column');
select ok((select relrowsecurity from pg_class where oid = 'public.foods'::regclass), 'RLS is on for foods');
select ok(not has_table_privilege('authenticated', 'public.foods', 'insert,update,delete')
  and not has_table_privilege('anon', 'public.foods', 'select'), 'nobody writes foods directly; anon reads nothing');
select ok(exists (select 1 from pg_indexes where indexname = 'foods_custom_barcode_idx' and indexdef like 'CREATE UNIQUE INDEX%'),
  'one live entry per workspace, owner and barcode');
select ok((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p where p.oid = 'public.save_custom_food(jsonb)'::regprocedure)
  and not has_function_privilege('anon', 'public.save_custom_food(jsonb)', 'execute')
  and has_function_privilege('authenticated', 'public.save_custom_food(jsonb)', 'execute'),
  'save_custom_food stays security definer, empty search_path, signed-in only');
select throws_ok($$insert into public.foods (kind, source_id, name, barcode) values ('usda', '77', 'x', '12345678')$$,
  '23514', null, 'the database refuses a barcode on a non-custom food');

-- Saving with a barcode (A1, client; coach A, pantry).
select tests.act_as(:'a1');
select lives_ok(format($$select public.save_custom_food(json_build_object('workspace_id', %L, 'name', 'Parle bar', 'kcal', 450,
  'protein', 7, 'carbs', 70, 'fat', 15, 'barcode', '8901234567890')::jsonb)$$, :'ws_a'), 'a client saves a food with a barcode');
select set_config('app.a1food', (select id::text from public.foods where barcode = '8901234567890'), true);
select is((select owner_id from public.foods where id = current_setting('app.a1food')::uuid), :'a1'::uuid, 'owner is the caller (auth.uid())');
select is((select v.created_by from public.food_versions v join public.foods f on f.current_version_id = v.id
  where f.id = current_setting('app.a1food')::uuid), :'a1'::uuid, 'version created_by is the caller');
select is((select kcal from public.food_versions v join public.foods f on f.current_version_id = v.id
  where f.id = current_setting('app.a1food')::uuid), 450.0, 'numbers are stored per 100 g as typed');
select throws_ok(format($$select public.save_custom_food(json_build_object('workspace_id', %L, 'name', 'Again', 'kcal', 1,
  'protein', 1, 'carbs', 1, 'fat', 1, 'barcode', '8901234567890')::jsonb)$$, :'ws_a'), '23505', null, 'a second live entry for my barcode is refused');
select throws_ok(format($$select public.save_custom_food(json_build_object('workspace_id', %L, 'name', 'x', 'kcal', 1,
  'protein', 1, 'carbs', 1, 'fat', 1, 'barcode', '1234567')::jsonb)$$, :'ws_a'), '22023', null, '7 digits refused');
select throws_ok(format($$select public.save_custom_food(json_build_object('workspace_id', %L, 'name', 'x', 'kcal', 1,
  'protein', 1, 'carbs', 1, 'fat', 1, 'barcode', '123456789012345')::jsonb)$$, :'ws_a'), '22023', null, '15 digits refused');
select throws_ok(format($$select public.save_custom_food(json_build_object('workspace_id', %L, 'name', 'x', 'kcal', 1,
  'protein', 1, 'carbs', 1, 'fat', 1, 'barcode', '1234567a')::jsonb)$$, :'ws_a'), '22023', null, 'letters refused');
select throws_ok(format($$select public.save_custom_food(json_build_object('workspace_id', %L, 'name', 'x', 'kcal', 1,
  'protein', 1, 'carbs', 1, 'fat', 1, 'barcode', 12345678)::jsonb)$$, :'ws_a'), '22023', null, 'a number instead of a string refused');
select throws_ok(format($$select public.save_custom_food(json_build_object('workspace_id', %L, 'name', 'x', 'kcal', 1,
  'protein', 1, 'carbs', 1, 'fat', 1, 'barcode', '12345678 ')::jsonb)$$, :'ws_a'), '22023', null, 'trailing space refused');

select tests.act_as(:'coach_a');
select lives_ok(format($$select public.save_custom_food(json_build_object('workspace_id', %L, 'name', 'Pantry bar', 'kcal', 400,
  'protein', 10, 'carbs', 60, 'fat', 12, 'barcode', '8901234567890')::jsonb)$$, :'ws_a'),
  'the coach can save the same barcode to the pantry (unique per owner)');

-- SELECT: who finds which barcode entry.
select is((select count(*)::int from public.foods where barcode = '8901234567890'), 2, 'coach A sees both workspace entries');
select tests.act_as(:'a1');
select is((select count(*)::int from public.foods where barcode = '8901234567890'), 2, 'A1 finds their own and the coach pantry entry');
select tests.act_as(:'a2');
select is((select array_agg(owner_role) from public.foods where barcode = '8901234567890'), array['coach'],
  'A2 (same workspace) finds only the coach pantry entry, not A1''s');
select lives_ok(format($$select public.save_custom_food(json_build_object('workspace_id', %L, 'name', 'A2 bar', 'kcal', 1,
  'protein', 1, 'carbs', 1, 'fat', 1, 'barcode', '8901234567890')::jsonb)$$, :'ws_a'),
  'A2 can save their own entry for the same barcode (no hidden-duplicate block)');
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.foods where barcode is not null), 0, 'another workspace''s coach finds no barcode entries');
select tests.act_as(:'b1');
select is((select count(*)::int from public.foods where barcode is not null), 0, 'another workspace''s client finds no barcode entries');
select is((select count(*)::int from public.food_versions v join public.foods f on f.id = v.food_id where f.barcode is not null), 0,
  'nor their versions');

-- INSERT: no direct write, no saving into another workspace.
select throws_ok($$insert into public.foods (kind, workspace_id, owner_role, name, barcode) values ('custom', gen_random_uuid(), 'client', 'x', '12345678')$$,
  '42501', null, 'B1 cannot insert into foods directly');
select throws_ok(format($$select public.save_custom_food(json_build_object('workspace_id', %L, 'name', 'x', 'kcal', 1,
  'protein', 1, 'carbs', 1, 'fat', 1, 'barcode', '12345678')::jsonb)$$, :'ws_a'), '42501', null, 'B1 cannot save a barcode food into workspace A');
select tests.act_as(:'coach_b');
select throws_ok(format($$select public.save_custom_food(json_build_object('workspace_id', %L, 'name', 'x', 'kcal', 1,
  'protein', 1, 'carbs', 1, 'fat', 1, 'barcode', '12345678')::jsonb)$$, :'ws_a'), '42501', null, 'coach B cannot save into workspace A');

-- UPDATE: only the owner edits (cross-workspace, cross-client and coach-on-client all fail).
select tests.act_as(:'b1');
select throws_ok(format($$update public.foods set barcode = '11111111' where id = %L$$, current_setting('app.a1food')), '42501', null,
  'B1 cannot update foods directly');
select throws_ok(format($$select public.save_custom_food(json_build_object('workspace_id', %L, 'id', %L, 'name', 'hack', 'kcal', 1,
  'protein', 1, 'carbs', 1, 'fat', 1, 'barcode', '11111111')::jsonb)$$, :'ws_b', current_setting('app.a1food')), '42501', null,
  'B1 cannot edit A1''s barcode food via their own workspace');
select tests.act_as(:'a2');
select throws_ok(format($$select public.save_custom_food(json_build_object('workspace_id', %L, 'id', %L, 'name', 'hack', 'kcal', 1,
  'protein', 1, 'carbs', 1, 'fat', 1, 'barcode', '11111111')::jsonb)$$, :'ws_a', current_setting('app.a1food')), '42501', null,
  'A2 cannot edit A1''s barcode food');
select tests.act_as(:'coach_a');
select throws_ok(format($$select public.save_custom_food(json_build_object('workspace_id', %L, 'id', %L, 'name', 'hack', 'kcal', 1,
  'protein', 1, 'carbs', 1, 'fat', 1, 'barcode', '11111111')::jsonb)$$, :'ws_a', current_setting('app.a1food')), '42501', null,
  'the coach cannot edit a client''s barcode food');
select tests.act_as(:'a1');
select lives_ok(format($$select public.save_custom_food(json_build_object('workspace_id', %L, 'id', %L, 'name', 'Parle bar', 'kcal', 460,
  'protein', 7, 'carbs', 70, 'fat', 15)::jsonb)$$, :'ws_a', current_setting('app.a1food')), 'A1 edits their own food');
select is((select barcode from public.foods where id = current_setting('app.a1food')::uuid), '8901234567890',
  'an edit without a barcode keeps the saved barcode');

-- DELETE: only the owner; a delete frees the barcode so the next scan misses.
select tests.act_as(:'a2');
select throws_ok(format($$select public.save_custom_food(json_build_object('workspace_id', %L, 'id', %L, 'delete', true)::jsonb)$$,
  :'ws_a', current_setting('app.a1food')), '42501', null, 'A2 cannot delete A1''s barcode food');
select tests.act_as(:'b1');
select throws_ok(format($$delete from public.foods where id = %L$$, current_setting('app.a1food')), '42501', null,
  'B1 cannot delete foods directly');
select throws_ok(format($$select public.save_custom_food(json_build_object('workspace_id', %L, 'id', %L, 'delete', true)::jsonb)$$,
  :'ws_b', current_setting('app.a1food')), '42501', null, 'B1 cannot delete A1''s barcode food');
select tests.act_as(:'a1');
select lives_ok(format($$select public.save_custom_food(json_build_object('workspace_id', %L, 'id', %L, 'delete', true)::jsonb)$$,
  :'ws_a', current_setting('app.a1food')), 'A1 deletes their own food');
select is((select barcode from public.foods where id = current_setting('app.a1food')::uuid), null, 'a delete clears the barcode');
select lives_ok(format($$select public.save_custom_food(json_build_object('workspace_id', %L, 'name', 'Parle bar v2', 'kcal', 450,
  'protein', 7, 'carbs', 70, 'fat', 15, 'barcode', '8901234567890')::jsonb)$$, :'ws_a'), 'after a delete the barcode can be saved again');

reset role;
select * from finish();
rollback;
