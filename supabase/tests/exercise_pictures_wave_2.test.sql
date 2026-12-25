-- Migration 20261224146000: wave 2 of the red-muscle pictures, on top of 20261224145000 (wave 1).
-- Works on the real stored wave rows; the exercises it touches are four real external_ids whose rows this test sets up itself.
begin;
select plan(32);

-- Four real ids: A, C (wave 2, set below), B (wave 2, one file missing), D (a wave-1 exercise, the source of C).
--   A Cable_Chest_Press (two pictures)   B Leverage_Incline_Chest_Press   C Triceps_Overhead_Extension_with_Rope (reuses D, swapped)
--   D Cable_Rope_Overhead_Triceps_Extension (wave 1)
insert into public.exercises (workspace_id, source, external_id, name, tracking_type, image_paths)
select null, 'builtin', v.id, 'ZZ ' || v.id, 'weight_reps', '{}'
from (values ('Cable_Chest_Press'), ('Leverage_Incline_Chest_Press'), ('Triceps_Overhead_Extension_with_Rope'), ('Cable_Rope_Overhead_Triceps_Extension')) v (id)
on conflict (external_id) do nothing;
update public.exercises set image_paths = array['free-exercise-db/' || external_id || '/0.webp', 'free-exercise-db/' || external_id || '/1.webp']
where external_id in ('Cable_Chest_Press', 'Leverage_Incline_Chest_Press', 'Triceps_Overhead_Extension_with_Rope', 'Cable_Rope_Overhead_Triceps_Extension');

select md5(string_agg(id::text || image_paths::text, ',' order by id)) as others_before from public.exercises
  where coalesce(external_id, '') not in ('Cable_Chest_Press', 'Leverage_Incline_Chest_Press', 'Triceps_Overhead_Extension_with_Rope', 'Cable_Rope_Overhead_Triceps_Extension') \gset
select image_paths::text as a_old from public.exercises where external_id = 'Cable_Chest_Press' \gset
select image_paths::text as b_old from public.exercises where external_id = 'Leverage_Incline_Chest_Press' \gset
select image_paths::text as c_old from public.exercises where external_id = 'Triceps_Overhead_Extension_with_Rope' \gset
select image_paths::text as d_old from public.exercises where external_id = 'Cable_Rope_Overhead_Triceps_Extension' \gset

-- 1. What the migration stored -------------------------------------------------------------------------------------------
select is((select count(*)::int from private.exercise_image_waves where wave = 'wave-2'), 481, 'wave 2 stores 481 exercises');
select is((select count(*)::int from private.exercise_image_waves where wave = 'wave-1'), 94, 'wave 1 still stores its 94');
select is((select count(*)::int from private.exercise_image_waves w2 join private.exercise_image_waves w1 using (external_id) where w2.wave = 'wave-2' and w1.wave = 'wave-1'), 0, 'no exercise is in both waves');
select is((select count(*)::int from private.exercise_image_waves where wave = 'wave-2' and cardinality(paths) = 1), 24, '24 rows have one picture (22 holds and 2 that reuse a hold)');
select is((select count(*)::int from private.exercise_image_waves where wave = 'wave-2' and cardinality(paths) = 2), 457, '457 rows have two pictures');
select is((select count(*)::int from private.exercise_image_waves where wave = 'wave-2' and exists (select 1 from unnest(paths) p where p not like 'caltracker/red/%.webp')), 0, 'every path is a caltracker/red/ webp');
select is((select count(*)::int from private.exercise_image_waves where wave = 'wave-2' and external_id in
  ('Close-Grip_Barbell_Bench_Press', 'Barbell_Deadlift', 'Sumo_Deadlift', 'One-Arm_Kettlebell_Swings', 'Mountain_Climbers', 'caltracker:jumping-jack')), 0, 'none of the six held-back exercises is in wave 2');
select is((select paths from private.exercise_image_waves where wave = 'wave-2' and external_id = 'Triceps_Overhead_Extension_with_Rope'),
  (select array[paths[2], paths[1]] from private.exercise_image_waves where wave = 'wave-1' and external_id = 'Cable_Rope_Overhead_Triceps_Extension'),
  'the rope triceps extension uses wave 1''s pictures with start and end swapped');
select is((select paths from private.exercise_image_waves where wave = 'wave-2' and external_id = 'Speed_Squats'),
  (select paths from private.exercise_image_waves where wave = 'wave-1' and external_id = 'Barbell_Squat'), 'a reuse row (Speed Squats) holds its wave-1 source''s paths in the same order');

-- 2. Files: wave 1's D files are there, A's files are there, B misses one file -----------------------------------------------
insert into storage.objects (bucket_id, name)
select 'exercise-images', f.name from (
  select p as name from private.exercise_image_waves w, unnest(w.paths) p where w.wave = 'wave-1' and w.external_id = 'Cable_Rope_Overhead_Triceps_Extension'
  union select regexp_replace(p, '\.webp$', '-thumb.webp') from private.exercise_image_waves w, unnest(w.paths) p where w.wave = 'wave-1' and w.external_id = 'Cable_Rope_Overhead_Triceps_Extension'
  union select p from private.exercise_image_waves w, unnest(w.paths) p where w.wave = 'wave-2' and w.external_id = 'Cable_Chest_Press'
  union select regexp_replace(p, '\.webp$', '-thumb.webp') from private.exercise_image_waves w, unnest(w.paths) p where w.wave = 'wave-2' and w.external_id = 'Cable_Chest_Press'
  union select p from private.exercise_image_waves w, unnest(w.paths) p where w.wave = 'wave-2' and w.external_id = 'Leverage_Incline_Chest_Press'
  union select regexp_replace(p, '\.webp$', '-thumb.webp') from private.exercise_image_waves w, unnest(w.paths) p where w.wave = 'wave-2' and w.external_id = 'Leverage_Incline_Chest_Press' and p not like '%/1.webp'
) f;

create temp table w1run on commit drop as select * from private.apply_exercise_image_wave('wave-1');
select is((select outcome from w1run where external_id = 'Cable_Rope_Overhead_Triceps_Extension'), 'set', 'wave 1 sets its exercise D');
select image_paths::text as d_w1 from public.exercises where external_id = 'Cable_Rope_Overhead_Triceps_Extension' \gset

create temp table w2run on commit drop as select * from private.apply_exercise_image_wave('wave-2');
select is((select outcome from w2run where external_id = 'Cable_Chest_Press'), 'set', 'wave 2 sets A (two pictures)');
select is((select outcome from w2run where external_id = 'Triceps_Overhead_Extension_with_Rope'), 'set', 'wave 2 sets C (reuses wave 1''s files)');
select is((select image_paths from public.exercises where external_id = 'Triceps_Overhead_Extension_with_Rope'),
  (select array[image_paths[2], image_paths[1]] from public.exercises where external_id = 'Cable_Rope_Overhead_Triceps_Extension'), 'C shows D''s two pictures in the other order');
select is((select image_paths::text from public.exercises where external_id = 'Cable_Rope_Overhead_Triceps_Extension'), :'d_w1', 'wave 2 leaves wave 1''s exercise D as wave 1 set it');
select is((select outcome from w2run where external_id = 'Leverage_Incline_Chest_Press'), 'skipped', 'B, with a missing file, is skipped');
select ok((select reason like 'file missing in the bucket: %1-thumb.webp' from w2run where external_id = 'Leverage_Incline_Chest_Press'), 'and the reason names the missing file');
select is((select image_paths::text from public.exercises where external_id = 'Leverage_Incline_Chest_Press'), :'b_old', 'B keeps its old pictures');
select is((select count(*)::int from private.exercise_image_skips where wave = 'wave-2' and external_id = 'Leverage_Incline_Chest_Press'), 1, 'the skip of B is recorded');
select is((select count(*)::int from w2run where outcome = 'set'), 2, 'exactly two exercises were set by wave 2');
select is((select md5(string_agg(id::text || image_paths::text, ',' order by id)) from public.exercises
  where coalesce(external_id, '') not in ('Cable_Chest_Press', 'Leverage_Incline_Chest_Press', 'Triceps_Overhead_Extension_with_Rope', 'Cable_Rope_Overhead_Triceps_Extension')), :'others_before', 'no other exercise changed');

-- 3. A rerun is safe -----------------------------------------------------------------------------------------------------
select is((select count(*)::int from private.apply_exercise_image_wave('wave-2') where outcome = 'unchanged'), 2, 'a rerun reports A and C as unchanged');
select is((select count(*)::int from private.exercise_image_history where wave = 'wave-2'), 2, 'the history still holds two rows');
select is((select old_image_paths::text from private.exercise_image_history where wave = 'wave-2' and external_id = 'Cable_Chest_Press'), :'a_old', 'with the first old value');
insert into storage.objects (bucket_id, name)
select 'exercise-images', regexp_replace(p, '\.webp$', '-thumb.webp') from private.exercise_image_waves w, unnest(w.paths) p
where w.wave = 'wave-2' and w.external_id = 'Leverage_Incline_Chest_Press' and p like '%/1.webp';
select is((select outcome from private.apply_exercise_image_wave('wave-2') where external_id = 'Leverage_Incline_Chest_Press'), 'set', 'a rerun sets B once its file has arrived');
select is((select count(*)::int from private.exercise_image_skips where wave = 'wave-2' and external_id = 'Leverage_Incline_Chest_Press'), 0, 'and drops it from the skips');

-- 4. Undo of wave 2 leaves wave 1 alone ------------------------------------------------------------------------------------
select is((select count(*)::int from private.undo_exercise_image_wave('wave-2') where outcome = 'restored'), 3, 'undo of wave 2 restores A, B and C');
select is((select image_paths::text from public.exercises where external_id = 'Cable_Chest_Press'), :'a_old', 'A has its old value');
select is((select image_paths::text from public.exercises where external_id = 'Leverage_Incline_Chest_Press'), :'b_old', 'B has its old value');
select is((select image_paths::text from public.exercises where external_id = 'Triceps_Overhead_Extension_with_Rope'), :'c_old', 'C has its old value');
select is((select image_paths::text from public.exercises where external_id = 'Cable_Rope_Overhead_Triceps_Extension'), :'d_w1', 'wave 1''s exercise D is untouched by that undo');
select is((select count(*)::int from private.exercise_image_history where wave = 'wave-1' and external_id = 'Cable_Rope_Overhead_Triceps_Extension'), 1, 'and wave 1''s history row is still there');
select is((select count(*)::int from private.undo_exercise_image_wave('wave-1') where external_id = 'Cable_Rope_Overhead_Triceps_Extension' and outcome = 'restored'), 1, 'wave 1 can still be undone on its own');

select * from finish();
rollback;
