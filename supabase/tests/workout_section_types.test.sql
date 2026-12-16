begin;
select plan(33);

-- Section types (migration 20261208650000_workout_section_types.sql): what each workspace's "+ Section" menu offers
-- (workout_section_types, save_workout_section_types). Coaches of the workspace only.

-- Fixtures (as postgres): workspace A (owner Lena, staff Sid, client Cleo); workspace B (owner Bo, client Ivo).
select tests.create_user('st-lena@t.local', 'Coach Lena') as lena \gset
select tests.create_user('st-sid@t.local', 'Sid Staff') as sid \gset
select tests.create_user('st-cleo@t.local', 'Cleo Client') as cleo \gset
select tests.create_user('st-bo@t.local', 'Coach Bo') as bo \gset
select tests.create_user('st-ivo@t.local', 'Ivo Client') as ivo \gset
select tests.create_workspace('ST Workspace A', :'lena') as ws_a \gset
select tests.create_workspace('ST Workspace B', :'bo') as ws_b \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws_a', :'sid', 'staff');
select tests.add_client(:'ws_a', :'cleo');
select tests.add_client(:'ws_b', :'ivo');

create function pg_temp.as_owner() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', '', true);
end;
$$;

-- ---------- Shape and rights ----------
select ok((select relrowsecurity from pg_class where oid = 'public.workout_section_types'::regclass), 'workout_section_types has RLS on');
select table_privs_are('public', 'workout_section_types', 'anon', array[]::text[], 'anon has no rights on workout_section_types');
select table_privs_are('public', 'workout_section_types', 'service_role', array['SELECT', 'INSERT', 'UPDATE', 'DELETE'],
  'service_role has exactly select/insert/update/delete');
select ok(not has_column_privilege('authenticated', 'public.workout_section_types', 'workspace_id', 'update'),
  'nobody moves a row to another workspace');
select is((select count(*)::int from pg_policies where tablename = 'workout_section_types' and policyname = 'coach_two_step' and permissive = 'RESTRICTIVE'),
  1, 'the coach two-step restrictive policy is on');
select ok(not has_function_privilege('anon', 'public.save_workout_section_types(uuid, text[], text[])', 'execute'),
  'anon can''t call save_workout_section_types');

-- ---------- The owner saves the list ----------
select tests.act_as(:'lena');
select is((select count(*)::int from public.workout_section_types), 0, 'no row yet: the website shows the built-in five');
select lives_ok(format($$select public.save_workout_section_types(%L, array['Warm-Up','Mobility','Main','Cool-down'], array['Cool-down'])$$, :'ws_a'),
  'the owner saves a list (a new type, one hidden)');
select results_eq('select names, hidden from public.workout_section_types',
  $$values (array['Warm-Up','Mobility','Main','Cool-down']::text[], array['Cool-down']::text[])$$,
  'and reads it back');
select lives_ok(format($$select public.save_workout_section_types(%L, array['Mobility','Warm-Up'], '{}')$$, :'ws_a'),
  'saving again replaces it (renamed, reordered, removed)');
select results_eq('select count(*)::int, max(cardinality(names)) from public.workout_section_types', $$values (1, 2)$$, 'still one row');

-- ---------- Bad lists ----------
select throws_ok(format($$select public.save_workout_section_types(%L, array['Main','main'], '{}')$$, :'ws_a'), '23514', null,
  'a name twice (any case) is refused');
select throws_ok(format($$select public.save_workout_section_types(%L, array[''], '{}')$$, :'ws_a'), '23514', null, 'an empty name is refused');
select throws_ok(format($$select public.save_workout_section_types(%L, array[' Main'], '{}')$$, :'ws_a'), '23514', null,
  'a name with spaces at the end is refused');
select throws_ok(format($$select public.save_workout_section_types(%L, array[repeat('x', 41)], '{}')$$, :'ws_a'), '23514', null,
  'a name over 40 characters is refused');
select throws_ok(format($$select public.save_workout_section_types(%L, array(select 'T' || g from generate_series(1, 21) g), '{}')$$, :'ws_a'), '23514', null,
  'more than 20 types are refused');
select throws_ok(format($$select public.save_workout_section_types(%L, array['Main'], array['Core'])$$, :'ws_a'), '23514', null,
  'hiding a type that isn''t in the list is refused');

-- ---------- Another coach of the same workspace (a workspace setting: shared) ----------
select tests.act_as(:'sid');
select results_eq('select names from public.workout_section_types', $$values (array['Mobility','Warm-Up']::text[])$$,
  'the staff coach sees the workspace''s list');
select lives_ok(format($$select public.save_workout_section_types(%L, array['Mobility','Warm-Up','Finisher'], '{}')$$, :'ws_a'),
  'and can change it');

-- ---------- Another workspace's coach ----------
select tests.act_as(:'bo');
select is((select count(*)::int from public.workout_section_types), 0, 'another workspace''s coach sees nothing of A');
select throws_ok(format($$select public.save_workout_section_types(%L, array['Hijack'], '{}')$$, :'ws_a'), '42501', null,
  'and can''t save A''s list');
select lives_ok(format($$update public.workout_section_types set names = array['Hijack'] where workspace_id = %L$$, :'ws_a'), 'his update in A runs');
select lives_ok(format($$delete from public.workout_section_types where workspace_id = %L$$, :'ws_a'), 'and his delete in A runs');
select lives_ok(format($$select public.save_workout_section_types(%L, array['Prehab'], '{}')$$, :'ws_b'), 'he saves his own workspace''s list');

-- ---------- Clients and anon ----------
select tests.act_as(:'cleo');
select is((select count(*)::int from public.workout_section_types), 0, 'a client sees no lists');
select throws_ok(format($$select public.save_workout_section_types(%L, array['Mine'], '{}')$$, :'ws_a'), '42501', null,
  'and can''t save one');
select tests.act_as(:'ivo');
select is((select count(*)::int from public.workout_section_types), 0, 'a client of B doesn''t see B''s list either');
select tests.act_as_anon();
select throws_ok('select count(*) from public.workout_section_types', '42501', null, 'anon can''t read workout_section_types');

-- ---------- A coach without a vouched session (two-step not done) ----------
select tests.act_as_session(:'lena', gen_random_uuid(), 'aal1');
select is((select count(*)::int from public.workout_section_types), 0, 'an unvouched session doesn''t see the list');
select throws_ok(format($$select public.save_workout_section_types(%L, array['Main'], '{}')$$, :'ws_a'), '42501', null,
  'and can''t save it');

-- ---------- Nothing above changed A's list but its own coaches ----------
select pg_temp.as_owner();
select results_eq(format('select names from public.workout_section_types where workspace_id = %L', :'ws_a'),
  $$values (array['Mobility','Warm-Up','Finisher']::text[])$$, 'A''s list is what its coaches saved');
select results_eq(format('select names from public.workout_section_types where workspace_id = %L', :'ws_b'),
  $$values (array['Prehab']::text[])$$, 'B''s is its own');

-- ---------- The workspace goes, so does its list ----------
delete from public.workspaces where id = :'ws_b';
select is((select count(*)::int from public.workout_section_types where workspace_id = :'ws_b'), 0, 'deleting a workspace deletes its list');

select * from finish();
rollback;
