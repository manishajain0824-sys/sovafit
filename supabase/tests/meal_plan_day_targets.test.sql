begin;
select plan(52);

-- Coach day targets (20261223600000_meal_plan_day_targets.sql): the coach's CHOICES, not per-day numbers.
-- Workspace A: coach A, client A1 (assigned a plan). Workspace B: coach B, client B1.
select tests.create_user('dt-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('dt-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('dt-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('dt-b1@t.local', 'Client B1') as b1 \gset
select tests.create_user('dt-staff@t.local', 'Staff A') as staff_a \gset
select tests.create_workspace('DT A', :'coach_a') as ws_a \gset
select tests.create_workspace('DT B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_b', :'b1');
select jsonb_agg(jsonb_build_object('week', 1, 'day', d, 'slot', 'Lunch', 'position', 0, 'kind', 'quick',
  'name', 'Soup', 'kcal', 400, 'protein', 20, 'carbs', 40, 'fat', 10)) as items from generate_series(1, 7) d \gset

-- Structure and policies
select ok((select relrowsecurity from pg_class where oid = 'public.meal_plan_version_day_targets'::regclass), 'RLS is on');
select ok(not has_table_privilege('anon', 'public.meal_plan_version_day_targets', 'select'), 'anon has no select grant');
select ok(not (select bool_or(has_table_privilege(r, 'public.meal_plan_version_day_targets', p))
  from unnest(array['authenticated', 'service_role']) r, unnest(array['insert', 'update', 'delete']) p), 'nobody writes the table directly');
select ok(exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'meal_plan_version_day_targets'
  and policyname = 'meal_plan_version_day_targets_select' and cmd = 'SELECT'), 'the select policy exists');
select ok(exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'meal_plan_version_day_targets'
  and policyname = 'coach_two_step' and permissive = 'RESTRICTIVE'), 'the coach two-step policy exists (a locked workspace reads nothing)');
select is((select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'meal_plan_version_day_targets'), 2,
  'exactly those two policies');
select ok((select prosecdef from pg_proc where oid = 'public.save_meal_plan(jsonb)'::regprocedure), 'save_meal_plan is security definer');
select ok((select coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = 'public.save_meal_plan(jsonb)'::regprocedure),
  'save_meal_plan has a pinned empty search_path');

-- A coach saves choices; the coach reads them
select tests.act_as(:'coach_a');
select (r ->> 'plan_id') as p1, (r ->> 'version_id') as v1 from (select public.save_meal_plan(jsonb_build_object(
  'workspace_id', :'ws_a', 'name', 'Targets plan', 'cycle_weeks', 1, 'items', :'items'::jsonb,
  'day_targets', jsonb_build_object('pattern', 'zigzag', 'high_days', jsonb_build_array(6, 7),
    'extra', jsonb_build_object('protein', 20, 'carbs', 60, 'fat', 10), 'daily_kcal', 2000))) r) x \gset
select is((select targets ->> 'pattern' from public.meal_plan_version_day_targets where version_id = :'v1'), 'zigzag',
  'a coach saves the pattern; the coach reads it');
select is((select targets -> 'high_days' from public.meal_plan_version_day_targets where version_id = :'v1'), '[6, 7]'::jsonb,
  'the higher days are stored as choices');
select is((select (targets -> 'extra' ->> 'carbs') || '/' || (targets ->> 'daily_kcal') from public.meal_plan_version_day_targets
  where version_id = :'v1'), '60/2000', 'extra grams and the template daily kcal are stored');
select is((select count(*)::int from public.meal_plan_version_day_targets where version_id = :'v1'), 1, 'one row per version');

-- Absent = keep (answer 4); null = keep; changed = replace; {} = clear (answer 7)
select (public.save_meal_plan(jsonb_build_object('workspace_id', :'ws_a', 'id', :'p1', 'name', 'Targets plan', 'cycle_weeks', 1,
  'items', :'items'::jsonb)) ->> 'version_id') as v2 \gset
select isnt(:'v2'::uuid, :'v1'::uuid, 'a save without day_targets still makes a new version (old callers keep working)');
select is((select targets -> 'extra' ->> 'protein' from public.meal_plan_version_day_targets where version_id = :'v2'), '20',
  'absent keeps the choices (below-minimum on a saved plan)');
select is((select targets ->> 'pattern' from public.meal_plan_version_day_targets where version_id = :'v1') is not null, true,
  'the old version keeps its own choices');
select (public.save_meal_plan(jsonb_build_object('workspace_id', :'ws_a', 'id', :'p1', 'name', 'Targets plan', 'cycle_weeks', 1,
  'items', :'items'::jsonb, 'day_targets', null)) ->> 'version_id') as v3 \gset
select is((select count(*)::int from public.meal_plan_version_day_targets where version_id = :'v3'), 1, 'null keeps them too');
select (public.save_meal_plan(jsonb_build_object('workspace_id', :'ws_a', 'id', :'p1', 'name', 'Targets plan', 'cycle_weeks', 2,
  'items', :'items'::jsonb, 'day_targets', jsonb_build_object('pattern', 'zigzag', 'high_days', jsonb_build_array(3),
    'extra', jsonb_build_object('protein', 0, 'carbs', 0, 'fat', 30)))) ->> 'version_id') as v4 \gset
select is((select targets -> 'high_days' from public.meal_plan_version_day_targets where version_id = :'v4'), '[3]'::jsonb,
  'sent choices replace the old ones (also on a longer cycle: no per-week keys)');
select (public.save_meal_plan(jsonb_build_object('workspace_id', :'ws_a', 'id', :'p1', 'name', 'Targets plan', 'cycle_weeks', 1,
  'items', :'items'::jsonb, 'day_targets', jsonb_build_object('pattern', 'linear'))) ->> 'version_id') as v4b \gset
select is((select targets ->> 'pattern' from public.meal_plan_version_day_targets where version_id = :'v4b'), 'linear', 'Linear is stored as a choice');
select (public.save_meal_plan(jsonb_build_object('workspace_id', :'ws_a', 'id', :'p1', 'name', 'Targets plan', 'cycle_weeks', 1,
  'items', :'items'::jsonb, 'day_targets', '{}'::jsonb)) ->> 'version_id') as v5 \gset
select is((select count(*)::int from public.meal_plan_version_day_targets where version_id = :'v5'), 0, '{} clears (two or more clients)');
select (public.save_meal_plan(jsonb_build_object('workspace_id', :'ws_a', 'id', :'p1', 'name', 'Targets plan', 'cycle_weeks', 1,
  'items', :'items'::jsonb)) ->> 'version_id') as v6 \gset
select is((select count(*)::int from public.meal_plan_version_day_targets where version_id = :'v6'), 0, 'nothing to keep after a clear');

-- Server re-check: bad input refused with 22023, nothing saved (16 cases)
create temp table dt_bad (label text, dt jsonb);
insert into dt_bad values
  ('bad pattern', '{"pattern":"training_rest"}'),
  ('no pattern', '{"high_days":[1]}'),
  ('zero higher days', '{"pattern":"zigzag","high_days":[],"extra":{"protein":10,"carbs":0,"fat":0}}'),
  ('four higher days', '{"pattern":"zigzag","high_days":[1,2,3,4],"extra":{"protein":10,"carbs":0,"fat":0}}'),
  ('day 8', '{"pattern":"zigzag","high_days":[8],"extra":{"protein":10,"carbs":0,"fat":0}}'),
  ('repeated day', '{"pattern":"zigzag","high_days":[2,2],"extra":{"protein":10,"carbs":0,"fat":0}}'),
  ('extra all zero', '{"pattern":"zigzag","high_days":[1],"extra":{"protein":0,"carbs":0,"fat":0}}'),
  ('extra over 300', '{"pattern":"zigzag","high_days":[1],"extra":{"protein":301,"carbs":0,"fat":0}}'),
  ('extra negative', '{"pattern":"zigzag","high_days":[1],"extra":{"protein":-1,"carbs":5,"fat":0}}'),
  ('extra text', '{"pattern":"zigzag","high_days":[1],"extra":{"protein":"x","carbs":5,"fat":0}}'),
  ('extra key missing', '{"pattern":"zigzag","high_days":[1],"extra":{"protein":5}}'),
  ('unknown key', '{"pattern":"zigzag","high_days":[1],"extra":{"protein":5,"carbs":0,"fat":0},"kcal":1}'),
  ('linear with extra', '{"pattern":"linear","extra":{"protein":5,"carbs":0,"fat":0}}'),
  ('template lower day under 1200', '{"pattern":"zigzag","high_days":[1,2,3],"extra":{"protein":100,"carbs":100,"fat":50},"daily_kcal":1500}'),
  ('daily_kcal text', '{"pattern":"linear","daily_kcal":"x"}'),
  ('not an object', '[1]');
select throws_ok(format($$select public.save_meal_plan(jsonb_build_object('workspace_id', %L, 'id', %L, 'name', 'Targets plan',
  'cycle_weeks', 1, 'items', %L::jsonb, 'day_targets', %L::jsonb))$$, :'ws_a', :'p1', :'items', dt),
  '22023', 'The day targets are not valid.', label) from dt_bad;
select is((select count(*)::int from public.meal_plan_versions where plan_id = :'p1'), 7, 'refused saves made no version');
-- Template exactly at the minimum: 2 higher days, extra 20/60/10 g = 410 kcal, lower days drop 164 -> 1,200
select lives_ok(format($$select public.save_meal_plan(jsonb_build_object('workspace_id', %L, 'id', %L, 'name', 'Targets plan',
  'cycle_weeks', 1, 'items', %L::jsonb, 'day_targets', '{"pattern":"zigzag","high_days":[1,2],"extra":{"protein":20,"carbs":60,"fat":10},"daily_kcal":1364}'::jsonb))$$,
  :'ws_a', :'p1', :'items'), 'a template exactly at the minimum is accepted');
select throws_ok(format($$select public.save_meal_plan(jsonb_build_object('workspace_id', %L, 'id', %L, 'name', 'Targets plan',
  'cycle_weeks', 1, 'items', %L::jsonb, 'day_targets', '{"pattern":"zigzag","high_days":[1,2],"extra":{"protein":20,"carbs":60,"fat":10},"daily_kcal":1363}'::jsonb))$$,
  :'ws_a', :'p1', :'items'), '22023', 'The day targets are not valid.', 'one kcal under the minimum is refused');

-- Cross-workspace: coach B reads and writes nothing of workspace A
reset role;
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.meal_plan_version_day_targets), 0, 'a coach of another workspace reads nothing');
select throws_ok(format($$select public.save_meal_plan(jsonb_build_object('workspace_id', %L, 'id', %L, 'name', 'x', 'cycle_weeks', 1,
  'items', %L::jsonb, 'day_targets', '{}'::jsonb))$$, :'ws_a', :'p1', :'items'), '42501', null, 'it cannot write them either');
select throws_ok(format($$select public.save_meal_plan(jsonb_build_object('workspace_id', %L, 'id', %L, 'name', 'x', 'cycle_weeks', 1,
  'items', %L::jsonb, 'day_targets', '{"pattern":"linear"}'::jsonb))$$, :'ws_b', :'p1', :'items'), '42501', null,
  'naming its own workspace with another workspace''s plan id does not work either');
reset role;

-- Locked and removed coaches read nothing (two-step policy and membership), with a positive control each
select tests.act_as(:'coach_a');
select ok((select count(*) from public.meal_plan_version_day_targets) > 0, 'control: the signed-in, verified coach reads the choices');
reset role;
select gen_random_uuid() as s_locked \gset
select tests.act_as_session(:'coach_a', :'s_locked', 'aal1');
select is((select count(*)::int from public.meal_plan_version_day_targets), 0, 'two-step locked coach reads 0 rows');
reset role;
select set_config('request.jwt.claims', '', true);
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws_a', :'staff_a', 'staff');
select tests.act_as(:'staff_a');
select ok((select count(*) from public.meal_plan_version_day_targets) > 0, 'control: a staff coach of the workspace reads the choices');
reset role;
select set_config('request.jwt.claims', '', true);
delete from public.workspace_members where workspace_id = :'ws_a' and user_id = :'staff_a';
select tests.act_as(:'staff_a');
select is((select count(*)::int from public.meal_plan_version_day_targets), 0, 'a removed coach reads 0 rows');
reset role;

-- Cross-client: an assigned client of A, a client of B, and anon read nothing
select tests.act_as(:'coach_a');
select public.assign_meal_plan(:'p1'::uuid, array[:'a1'::uuid], current_date, 1);
reset role;
select set_config('request.jwt.claims', '', true);
select ok(exists (select 1 from public.meal_plans p join public.meal_plan_version_day_targets t on t.version_id = p.current_version_id
  where p.id = :'p1' and p.current_version_id in (select version_id from public.client_meal_plans where client_id = :'a1'::uuid) ),
  'control: the version assigned to A1 really has a targets row');
select tests.act_as(:'a1');
select is((select count(*)::int from public.meal_plan_version_day_targets), 0, 'an assigned client reads nothing');
select throws_ok(format($$select public.save_meal_plan(jsonb_build_object('workspace_id', %L, 'id', %L, 'name', 'x', 'cycle_weeks', 1,
  'items', %L::jsonb, 'day_targets', '{}'::jsonb))$$, :'ws_a', :'p1', :'items'), '42501', null, 'a client cannot write them');
reset role;
select tests.act_as(:'b1');
select is((select count(*)::int from public.meal_plan_version_day_targets), 0, 'a client of another workspace reads nothing');
reset role;
select tests.act_as_anon();
select throws_ok('select count(*) from public.meal_plan_version_day_targets', '42501', null, 'anon cannot read');

-- Cascade
reset role;
delete from public.meal_plans where id = :'p1';
select is((select count(*)::int from public.meal_plan_version_day_targets where workspace_id = :'ws_a'), 0, 'deleting the plan removes its choices');

select * from finish();
rollback;
