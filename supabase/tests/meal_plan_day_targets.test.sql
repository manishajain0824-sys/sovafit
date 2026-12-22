begin;
select plan(19);

-- Coach day targets (20261222910000_meal_plan_day_targets.sql). Workspace A: coach A, client A1 (assigned a plan).
-- Workspace B: coach B.
select tests.create_user('dt-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('dt-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('dt-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_workspace('DT A', :'coach_a') as ws_a \gset
select tests.create_workspace('DT B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select jsonb_agg(jsonb_build_object('week', 1, 'day', d, 'slot', 'Lunch', 'position', 0, 'kind', 'quick',
  'name', 'Soup', 'kcal', 400, 'protein', 20, 'carbs', 40, 'fat', 10)) as items from generate_series(1, 7) d \gset

select ok((select relrowsecurity from pg_class where oid = 'public.meal_plan_version_day_targets'::regclass), 'RLS is on');
select ok(not has_table_privilege('anon', 'public.meal_plan_version_day_targets', 'select'), 'anon has no select grant');
select ok(not (select bool_or(has_table_privilege(r, 'public.meal_plan_version_day_targets', p))
  from unnest(array['authenticated', 'service_role']) r, unnest(array['insert', 'update', 'delete']) p), 'nobody writes the table directly');

-- Save with targets
select tests.act_as(:'coach_a');
select (r ->> 'plan_id') as p1, (r ->> 'version_id') as v1 from (select public.save_meal_plan(jsonb_build_object(
  'workspace_id', :'ws_a', 'name', 'Targets plan', 'cycle_weeks', 1, 'items', :'items'::jsonb,
  'day_targets', jsonb_build_object('1-2', jsonb_build_object('kcal', 1800, 'protein', 140, 'carbs', 150, 'fat', 60)))) r) x \gset
select is((select targets -> '1-2' ->> 'kcal' from public.meal_plan_version_day_targets where version_id = :'v1'), '1800',
  'a coach saves a plan with a day target; the coach reads it');
select is((select count(*)::int from public.meal_plan_version_day_targets where version_id = :'v1'), 1, 'one row per version, only the set days');

-- Save without targets carries them forward
select (public.save_meal_plan(jsonb_build_object('workspace_id', :'ws_a', 'id', :'p1', 'name', 'Targets plan', 'cycle_weeks', 1,
  'items', :'items'::jsonb)) ->> 'version_id') as v2 \gset
select isnt(:'v2'::uuid, :'v1'::uuid, 'a save without targets still makes a new version (old callers keep working)');
select is((select targets -> '1-2' ->> 'protein' from public.meal_plan_version_day_targets where version_id = :'v2'), '140',
  'targets are carried forward when a save sends none');
select is((select targets ->> '1-2' from public.meal_plan_version_day_targets where version_id = :'v1') is not null, true,
  'the old version keeps its own targets');

-- Null also carries; changing them replaces; {} clears
select (public.save_meal_plan(jsonb_build_object('workspace_id', :'ws_a', 'id', :'p1', 'name', 'Targets plan', 'cycle_weeks', 1,
  'items', :'items'::jsonb, 'day_targets', null)) ->> 'version_id') as v3 \gset
select is((select count(*)::int from public.meal_plan_version_day_targets where version_id = :'v3'), 1, 'null carries them forward');
select (public.save_meal_plan(jsonb_build_object('workspace_id', :'ws_a', 'id', :'p1', 'name', 'Targets plan', 'cycle_weeks', 1,
  'items', :'items'::jsonb, 'day_targets', jsonb_build_object('1-3', jsonb_build_object('kcal', 2000, 'protein', 150, 'carbs', 200, 'fat', 70))))
  ->> 'version_id') as v4 \gset
select is((select string_agg(k, ',') from public.meal_plan_version_day_targets, jsonb_object_keys(targets) k where version_id = :'v4'),
  '1-3', 'sent targets replace the old ones');
select (public.save_meal_plan(jsonb_build_object('workspace_id', :'ws_a', 'id', :'p1', 'name', 'Targets plan', 'cycle_weeks', 1,
  'items', :'items'::jsonb, 'day_targets', '{}'::jsonb)) ->> 'version_id') as v5 \gset
select is((select count(*)::int from public.meal_plan_version_day_targets where version_id = :'v5'), 0,
  '{} stores nothing (client plan picked and unchanged)');
select (public.save_meal_plan(jsonb_build_object('workspace_id', :'ws_a', 'id', :'p1', 'name', 'Targets plan', 'cycle_weeks', 1,
  'items', :'items'::jsonb)) ->> 'version_id') as v6 \gset
select is((select count(*)::int from public.meal_plan_version_day_targets where version_id = :'v6'), 0, 'nothing to carry after a clear');

-- Bad input refused, nothing saved
select throws_ok(format($$select public.save_meal_plan(jsonb_build_object('workspace_id', %L, 'id', %L, 'name', 'Targets plan', 'cycle_weeks', 1,
  'items', %L::jsonb, 'day_targets', jsonb_build_object('2-1', jsonb_build_object('kcal', 1, 'protein', 1, 'carbs', 1, 'fat', 1))))$$,
  :'ws_a', :'p1', :'items'), '22023', 'The day targets are not valid.', 'a day after the cycle is refused');
select throws_ok(format($$select public.save_meal_plan(jsonb_build_object('workspace_id', %L, 'id', %L, 'name', 'Targets plan', 'cycle_weeks', 1,
  'items', %L::jsonb, 'day_targets', jsonb_build_object('1-1', jsonb_build_object('kcal', -5, 'protein', 1, 'carbs', 1, 'fat', 1))))$$,
  :'ws_a', :'p1', :'items'), '22023', 'The day targets are not valid.', 'a negative number is refused');

-- Access: re-save with targets, then others cannot read
select (public.save_meal_plan(jsonb_build_object('workspace_id', :'ws_a', 'id', :'p1', 'name', 'Targets plan', 'cycle_weeks', 1,
  'items', :'items'::jsonb, 'day_targets', jsonb_build_object('1-4', jsonb_build_object('kcal', 1700, 'protein', 130, 'carbs', 140, 'fat', 55))))
  ->> 'version_id') as v7 \gset
reset role;
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.meal_plan_version_day_targets), 0, 'a coach of another workspace reads nothing');
select throws_ok(format($$select public.save_meal_plan(jsonb_build_object('workspace_id', %L, 'id', %L, 'name', 'x', 'cycle_weeks', 1,
  'items', %L::jsonb, 'day_targets', '{}'::jsonb))$$, :'ws_a', :'p1', :'items'), '42501', null, 'it cannot write them either');
reset role;
-- The assigned client
select tests.act_as(:'coach_a');
select public.assign_meal_plan(:'p1'::uuid, array[:'a1'::uuid], current_date, 1);
reset role;
select tests.act_as(:'a1');
select is((select count(*)::int from public.meal_plan_version_day_targets), 0, 'an assigned client reads nothing');
select tests.act_as_anon();
select throws_ok('select count(*) from public.meal_plan_version_day_targets', '42501', null, 'anon cannot read');

-- Cascade
reset role;
delete from public.meal_plans where id = :'p1';
select is((select count(*)::int from public.meal_plan_version_day_targets where workspace_id = :'ws_a'), 0, 'deleting the plan removes its targets');

select * from finish();
rollback;
