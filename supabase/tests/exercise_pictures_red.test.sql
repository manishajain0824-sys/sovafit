-- Migration 20261224145000: private.apply_exercise_image_wave / undo_exercise_image_wave and their history tables.
begin;
select plan(39);

select tests.create_user('coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_workspace('Workspace A', :'coach_a') as ws_a \gset

-- Three built-in rows with the scraped photos, a coach's exercise with the SAME NAME as the first, and a coach's
-- exercise whose external_id is one the wave lists.
insert into public.exercises (workspace_id, source, external_id, name, tracking_type, image_paths) values
  (null, 'builtin', 'zz_red_a', 'ZZ Red Alpha', 'weight_reps', array['free-exercise-db/zz_red_a/0.webp', 'free-exercise-db/zz_red_a/1.webp']),
  (null, 'builtin', 'zz_red_b', 'ZZ Red Beta', 'weight_reps', array['caltracker/old-b/0.webp', 'caltracker/old-b/1.webp']),
  (null, 'builtin', 'zz_red_c', 'ZZ Red Gamma', 'weight_reps', '{}'),
  (null, 'builtin', 'zz_red_d', 'ZZ Red Hold', 'time', array['free-exercise-db/zz_red_d/0.webp']),
  (null, 'builtin', 'zz_red_e', 'ZZ Red Hold Twin', 'time', '{}');
insert into public.exercises (workspace_id, source, external_id, name, tracking_type, image_paths) values
  (:'ws_a', 'custom', null, 'ZZ Red Alpha', 'weight_reps', array['custom/mine/0.webp']),
  (:'ws_a', 'custom', 'zz_red_coach', 'ZZ Red Coach', 'weight_reps', array['custom/mine/1.webp']);

select md5(string_agg(id::text || image_paths::text, ',' order by id)) as others_before
  from public.exercises where coalesce(external_id, '') not in ('zz_red_a', 'zz_red_b', 'zz_red_c', 'zz_red_d', 'zz_red_e') \gset

-- 1. No access for the app roles ---------------------------------------------------------------------------------------
select is(
  (select count(*)::int from (values ('anon'), ('authenticated'), ('service_role')) r (role)
    where has_function_privilege(r.role, 'private.apply_exercise_image_wave(text, jsonb)', 'execute')
       or has_function_privilege(r.role, 'private.undo_exercise_image_wave(text)', 'execute')), 0,
  'anon, authenticated and service_role cannot execute either function');
select is(
  (select count(*)::int from (values ('anon'), ('authenticated'), ('service_role')) r (role)
    cross join (values ('private.exercise_image_waves'), ('private.exercise_image_history'), ('private.exercise_image_skips')) t (tbl)
    where has_table_privilege(r.role, t.tbl, 'select') or has_table_privilege(r.role, t.tbl, 'insert')
       or has_table_privilege(r.role, t.tbl, 'update') or has_table_privilege(r.role, t.tbl, 'delete')), 0,
  'the three private tables have no grants for app roles');
select is((select count(*)::int from pg_class where oid in ('private.exercise_image_waves'::regclass, 'private.exercise_image_history'::regclass,
  'private.exercise_image_skips'::regclass) and relrowsecurity), 3, 'row level security is on for all three tables');
select tests.act_as(:'coach_a');
select throws_ok($$select * from private.apply_exercise_image_wave('x', '[]')$$, '42501', null, 'a signed-in coach cannot call apply');
select throws_ok($$select * from private.undo_exercise_image_wave('x')$$, '42501', null, 'a signed-in coach cannot call undo');
select throws_ok($$select * from private.exercise_image_history$$, '42501', null, 'a signed-in coach cannot read the history');
reset role;
set local role anon;
select throws_ok($$select * from private.apply_exercise_image_wave('x', '[]')$$, '42501', null, 'anon cannot call apply');
reset role;

-- 2. First run --------------------------------------------------------------------------------------------------------
insert into storage.objects (bucket_id, name) values
  ('exercise-images', 'caltracker/red/zz-red-a/0.webp'), ('exercise-images', 'caltracker/red/zz-red-a/0-thumb.webp'),
  ('exercise-images', 'caltracker/red/zz-red-a/1.webp'), ('exercise-images', 'caltracker/red/zz-red-a/1-thumb.webp'),
  ('exercise-images', 'caltracker/red/zz-red-b/0.webp'), ('exercise-images', 'caltracker/red/zz-red-b/0-thumb.webp'),
  ('exercise-images', 'caltracker/red/zz-red-b/1.webp'),   -- the end preview is missing
  ('exercise-images', 'caltracker/red/zz-red-coach/0.webp'), ('exercise-images', 'caltracker/red/zz-red-coach/0-thumb.webp'),
  ('exercise-images', 'caltracker/red/zz-red-coach/1.webp'), ('exercise-images', 'caltracker/red/zz-red-coach/1-thumb.webp');

create temp table run1 on commit drop as
select * from private.apply_exercise_image_wave('t1', $j$[
  {"external_id": "zz_red_a", "paths": ["caltracker/red/zz-red-a/0.webp", "caltracker/red/zz-red-a/1.webp"]},
  {"external_id": "zz_red_b", "paths": ["caltracker/red/zz-red-b/0.webp", "caltracker/red/zz-red-b/1.webp"]},
  {"external_id": "zz_red_c", "paths": ["caltracker/red/zz-red-c/0.webp", "caltracker/red/zz-red-c/1.webp"]},
  {"external_id": "zz_red_coach", "paths": ["caltracker/red/zz-red-coach/0.webp", "caltracker/red/zz-red-coach/1.webp"]},
  {"external_id": "zz_red_none", "paths": ["caltracker/red/zz-red-none/0.webp"]}
]$j$::jsonb);

select is((select image_paths from public.exercises where external_id = 'zz_red_a'),
  array['caltracker/red/zz-red-a/0.webp', 'caltracker/red/zz-red-a/1.webp'], 'all files there: the built-in row gets the new paths');
select is((select outcome from run1 where external_id = 'zz_red_a'), 'set', 'reported as set');
select is((select image_paths from public.exercises where external_id = 'zz_red_b'),
  array['caltracker/old-b/0.webp', 'caltracker/old-b/1.webp'], 'a missing preview: the row keeps its old pictures');
select ok((select reason like 'file missing in the bucket: %zz-red-b/1-thumb.webp' from run1 where external_id = 'zz_red_b'), 'and the reason names the missing file');
select is((select image_paths from public.exercises where external_id = 'zz_red_c'), '{}'::text[], 'no files at all: unchanged');
select is((select outcome from run1 where external_id = 'zz_red_c'), 'skipped', 'and reported as skipped');
select is((select image_paths from public.exercises where external_id = 'zz_red_coach'), array['custom/mine/1.webp'],
  'a coach exercise with a listed external_id is never changed, even with all files present');
select is((select reason from run1 where external_id = 'zz_red_coach'), 'no built-in exercise with this external_id', 'and is reported as not built-in');
select is((select image_paths from public.exercises where name = 'ZZ Red Alpha' and workspace_id = :'ws_a'), array['custom/mine/0.webp'],
  'a coach exercise with the same name as a built-in one is untouched');
select is((select count(*)::int from private.exercise_image_skips where wave = 't1'), 4, 'the four skipped rows are listed in the skips table');
select is((select old_image_paths from private.exercise_image_history where external_id = 'zz_red_a'),
  array['free-exercise-db/zz_red_a/0.webp', 'free-exercise-db/zz_red_a/1.webp'], 'the old value is saved in the history');

-- 3. Rerun: nothing changes, history keeps the first old value; the skipped row follows once its file arrives -----------
select is((select outcome from private.apply_exercise_image_wave('t1') where external_id = 'zz_red_a'), 'unchanged', 'a rerun reports a finished row as unchanged');
select is((select count(*)::int from private.exercise_image_history where wave = 't1'), 1, 'the history still holds one row, with the first old value');
insert into storage.objects (bucket_id, name) values ('exercise-images', 'caltracker/red/zz-red-b/1-thumb.webp');
select is((select outcome from private.apply_exercise_image_wave('t1') where external_id = 'zz_red_b'), 'set', 'a rerun with no list picks the stored rows up and sets the row whose file arrived');
select is((select count(*)::int from private.exercise_image_skips where wave = 't1' and external_id = 'zz_red_b'), 0, 'and removes it from the skips');
select is((select outcome from private.apply_exercise_image_wave('t2', '[{"external_id":"zz_red_c","paths":["free-exercise-db/x/0.webp"]}]') where external_id = 'zz_red_c'), 'skipped', 'a path outside caltracker/red/ is refused');

-- 4. Undo ------------------------------------------------------------------------------------------------------------
select is((select count(*)::int from private.undo_exercise_image_wave('t1')), 2, 'undo restores the two rows the wave changed');
select is((select array_agg(image_paths::text order by external_id) from public.exercises where external_id in ('zz_red_a', 'zz_red_b')),
  array['{free-exercise-db/zz_red_a/0.webp,free-exercise-db/zz_red_a/1.webp}', '{caltracker/old-b/0.webp,caltracker/old-b/1.webp}'], 'both have their old pictures again');
select is((select count(*)::int from private.exercise_image_history), 0, 'the history is cleared');
select is((select count(*)::int from private.apply_exercise_image_wave('t1') where outcome = 'set'), 2, 'applying again after an undo works and saves the old value again');
-- 5. One picture (a hold) and one picture shared by two exercises ----------------------------------------------------------
insert into storage.objects (bucket_id, name) values
  ('exercise-images', 'caltracker/red/zz-red-d/0.webp'), ('exercise-images', 'caltracker/red/zz-red-d/0-thumb.webp');
select is((select count(*)::int from private.apply_exercise_image_wave('t3',
  '[{"external_id":"zz_red_d","paths":["caltracker/red/zz-red-d/0.webp"]},{"external_id":"zz_red_e","paths":["caltracker/red/zz-red-d/0.webp"]}]')
  where outcome = 'set'), 2, 'a single picture and a picture shared by two exercises are both set');
select is((select array_agg(image_paths::text order by external_id) from public.exercises where external_id in ('zz_red_d', 'zz_red_e')),
  array['{caltracker/red/zz-red-d/0.webp}', '{caltracker/red/zz-red-d/0.webp}'], 'each holds the one path');
select is((select count(*)::int from private.undo_exercise_image_wave('t3')), 2, 'undo of that wave restores both');
select is((select array_agg(image_paths::text order by external_id) from public.exercises where external_id in ('zz_red_d', 'zz_red_e')),
  array['{free-exercise-db/zz_red_d/0.webp}', '{}'], 'with their old values');

-- 6. Waves are named in the history; undo never overwrites a later change ----------------------------------------------
-- zz_red_a is in wave t1 (apply above). A second wave moves it again.
insert into storage.objects (bucket_id, name) values
  ('exercise-images', 'caltracker/red/zz-red-a/v2/0.webp'), ('exercise-images', 'caltracker/red/zz-red-a/v2/0-thumb.webp');
select is((select outcome from private.apply_exercise_image_wave('t4',
  '[{"external_id":"zz_red_a","paths":["caltracker/red/zz-red-a/v2/0.webp"]}]') where external_id = 'zz_red_a'), 'set', 'a second wave sets the row again');
select is((select array_agg(wave order by wave) from private.exercise_image_history where external_id = 'zz_red_a'), array['t1', 't4'],
  'the history names each wave: one row per wave for the same exercise');
select is((select old_image_paths from private.exercise_image_history where external_id = 'zz_red_a' and wave = 't4'),
  array['caltracker/red/zz-red-a/0.webp', 'caltracker/red/zz-red-a/1.webp'], 'wave t4 saved the value wave t1 had set, not the original');
select is((select outcome from private.undo_exercise_image_wave('t4') where external_id = 'zz_red_a'), 'restored', 'undoing wave t4 works on a row wave t1 also changed');
select is((select image_paths from public.exercises where external_id = 'zz_red_a'),
  array['caltracker/red/zz-red-a/0.webp', 'caltracker/red/zz-red-a/1.webp'], 'and brings back wave t1''s paths, not the free-exercise-db ones');
-- A later change after wave t1: undo of t1 must leave it alone and say so.
update public.exercises set image_paths = array['custom/later/0.webp'] where external_id = 'zz_red_b';
select is((select outcome from private.undo_exercise_image_wave('t1') where external_id = 'zz_red_b'), 'changed since',
  'undo of a row changed since is reported as "changed since"');
select is((select image_paths from public.exercises where external_id = 'zz_red_b'), array['custom/later/0.webp'], 'and the later change is not overwritten');

select is((select md5(string_agg(id::text || image_paths::text, ',' order by id)) from public.exercises
  where coalesce(external_id, '') not in ('zz_red_a', 'zz_red_b', 'zz_red_c', 'zz_red_d', 'zz_red_e')), :'others_before', 'no other exercise changed');

select * from finish();
rollback;
