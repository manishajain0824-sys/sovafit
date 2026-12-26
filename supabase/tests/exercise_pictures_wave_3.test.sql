-- Migration 20261224147000: wave 3 of the red-muscle pictures, on top of waves 1 (145000) and 2 (146000).
-- Works on the real stored wave rows; the exercises it touches are five real external_ids whose rows this test sets up itself.
begin;
select plan(44);

--   A Hip_Circles_prone (wave 3, two pictures)   B Barbell_Deadlift (wave 3, one thumbnail missing)   C Rope_Jumping (wave 3, one picture)
--   D Cable_Chest_Press (wave 2)                 E Cable_Rope_Overhead_Triceps_Extension (wave 1)
insert into public.exercises (workspace_id, source, external_id, name, tracking_type, image_paths)
select null, 'builtin', v.id, 'ZZ ' || v.id, 'weight_reps', '{}'
from (values ('Hip_Circles_prone'), ('Barbell_Deadlift'), ('Rope_Jumping'), ('Cable_Chest_Press'), ('Cable_Rope_Overhead_Triceps_Extension')) v (id)
on conflict (external_id) do nothing;
update public.exercises set image_paths = array['free-exercise-db/' || external_id || '/0.webp', 'free-exercise-db/' || external_id || '/1.webp']
where external_id in ('Hip_Circles_prone', 'Barbell_Deadlift', 'Rope_Jumping', 'Cable_Chest_Press', 'Cable_Rope_Overhead_Triceps_Extension');

select md5(string_agg(id::text || image_paths::text, ',' order by id)) as others_before from public.exercises
  where coalesce(external_id, '') not in ('Hip_Circles_prone', 'Barbell_Deadlift', 'Rope_Jumping', 'Cable_Chest_Press', 'Cable_Rope_Overhead_Triceps_Extension') \gset
select md5(string_agg(id::text || primary_muscles::text || secondary_muscles::text, ',' order by id)) as muscles_before from public.exercises \gset
select image_paths::text as a_old from public.exercises where external_id = 'Hip_Circles_prone' \gset
select image_paths::text as b_old from public.exercises where external_id = 'Barbell_Deadlift' \gset
select image_paths::text as c_old from public.exercises where external_id = 'Rope_Jumping' \gset
select image_paths::text as d_old from public.exercises where external_id = 'Cable_Chest_Press' \gset
select image_paths::text as e_old from public.exercises where external_id = 'Cable_Rope_Overhead_Triceps_Extension' \gset

-- 1. What the migration stored -------------------------------------------------------------------------------------------
select is((select count(*)::int from private.exercise_image_waves where wave = 'wave-3'), 197, 'wave 3 stores 197 exercises');
select is((select count(*)::int from private.exercise_image_waves where wave = 'wave-2'), 481, 'wave 2 still stores its 481');
select is((select count(*)::int from private.exercise_image_waves where wave = 'wave-1'), 94, 'wave 1 still stores its 94');
select is((select count(*)::int from private.exercise_image_waves a join private.exercise_image_waves b using (external_id) where a.wave < b.wave), 0, 'no exercise is in two waves');
select is((select count(*)::int from private.exercise_image_waves where wave = 'wave-3' and cardinality(paths) = 1), 41, '41 rows have one picture');
select is((select count(*)::int from private.exercise_image_waves where wave = 'wave-3' and cardinality(paths) = 2), 156, '156 rows have two pictures');
select is((select count(*)::int from private.exercise_image_waves where wave = 'wave-3' and exists (select 1 from unnest(paths) p where p not like 'caltracker/red/%.webp')), 0, 'every path is a caltracker/red/ webp');
select is((select count(*)::int from private.exercise_image_waves where wave = 'wave-3' and external_id in
  ('Close-Grip_Barbell_Bench_Press')), 0, 'the one exercise still on hold is not in wave 3');
select is((select count(*)::int from private.exercise_image_waves where wave = 'wave-3' and external_id in
  ('Barbell_Deadlift', 'Sumo_Deadlift', 'One-Arm_Kettlebell_Swings', 'Mountain_Climbers', 'caltracker:jumping-jack', 'Rope_Jumping')), 6, 'the six released from the hold are in wave 3');
select is((select count(*)::int from private.exercise_image_waves w3, unnest(w3.paths) p where w3.wave = 'wave-3' and w3.external_id in ('Hip_Circles_prone', 'Barbell_Deadlift', 'Rope_Jumping')
  and exists (select 1 from private.exercise_image_waves o, unnest(o.paths) q where o.wave <> 'wave-3' and q = p)), 0, 'the new pictures use new file paths (none shared with waves 1 and 2)');
select is((select count(*)::int from private.exercise_image_waves w3 where w3.wave = 'wave-3' and w3.external_id in
  ('One-Arm_Kettlebell_Clean', 'Olympic_Squat', 'Floor_Glute-Ham_Raise', 'Clean_Shrug', 'Parallel_Bar_Dip')
  and exists (select 1 from private.exercise_image_waves o where o.wave <> 'wave-3' and o.paths = w3.paths)), 5, 'five reuse rows point at an earlier wave''s existing files');

-- 2. Files: D's and E's files are there, A's and C's files are there, B misses one file --------------------------------------
insert into storage.objects (bucket_id, name)
select 'exercise-images', f.name from (
  select p as name from private.exercise_image_waves w, unnest(w.paths) p where w.external_id in ('Hip_Circles_prone', 'Rope_Jumping', 'Cable_Chest_Press', 'Cable_Rope_Overhead_Triceps_Extension', 'Barbell_Deadlift')
  union select regexp_replace(p, '\.webp$', '-thumb.webp') from private.exercise_image_waves w, unnest(w.paths) p where w.external_id in ('Hip_Circles_prone', 'Rope_Jumping', 'Cable_Chest_Press', 'Cable_Rope_Overhead_Triceps_Extension')
  union select regexp_replace(p, '\.webp$', '-thumb.webp') from private.exercise_image_waves w, unnest(w.paths) p where w.external_id = 'Barbell_Deadlift' and p not like '%/1.webp'
) f;

create temp table w1run on commit drop as select * from private.apply_exercise_image_wave('wave-1');
create temp table w2run on commit drop as select * from private.apply_exercise_image_wave('wave-2');
select image_paths::text as e_w1 from public.exercises where external_id = 'Cable_Rope_Overhead_Triceps_Extension' \gset
select image_paths::text as d_w2 from public.exercises where external_id = 'Cable_Chest_Press' \gset
select is((select outcome from w1run where external_id = 'Cable_Rope_Overhead_Triceps_Extension'), 'set', 'wave 1 sets E');
select is((select outcome from w2run where external_id = 'Cable_Chest_Press'), 'set', 'wave 2 sets D');

create temp table w3run on commit drop as select * from private.apply_exercise_image_wave('wave-3');
select is((select outcome from w3run where external_id = 'Hip_Circles_prone'), 'set', 'wave 3 sets A (two pictures)');
select is((select outcome from w3run where external_id = 'Rope_Jumping'), 'set', 'wave 3 sets C (one picture)');
select is((select cardinality(image_paths) from public.exercises where external_id = 'Rope_Jumping'), 1, 'C shows its one picture');
select is((select outcome from w3run where external_id = 'Barbell_Deadlift'), 'skipped', 'B, with a missing file, is skipped');
select ok((select reason like 'file missing in the bucket: %1-thumb.webp' from w3run where external_id = 'Barbell_Deadlift'), 'and the reason names the missing file');
select is((select image_paths::text from public.exercises where external_id = 'Barbell_Deadlift'), :'b_old', 'B keeps its old pictures');
select is((select count(*)::int from private.exercise_image_skips where wave = 'wave-3' and external_id = 'Barbell_Deadlift'), 1, 'the skip of B is recorded');
select is((select count(*)::int from w3run where outcome = 'set'), 2, 'exactly two exercises were set by wave 3 (the others have no files in this test)');
select is((select count(*)::int from w3run where outcome = 'skipped'), 195, 'the other 195 are skipped and recorded, none lost');
select is((select md5(string_agg(id::text || image_paths::text, ',' order by id)) from public.exercises
  where coalesce(external_id, '') not in ('Hip_Circles_prone', 'Barbell_Deadlift', 'Rope_Jumping', 'Cable_Chest_Press', 'Cable_Rope_Overhead_Triceps_Extension')), :'others_before', 'no other exercise changed');
select is((select image_paths::text from public.exercises where external_id = 'Cable_Chest_Press'), :'d_w2', 'wave 3 leaves wave 2''s D as wave 2 set it');
select is((select image_paths::text from public.exercises where external_id = 'Cable_Rope_Overhead_Triceps_Extension'), :'e_w1', 'wave 3 leaves wave 1''s E as wave 1 set it');
select is((select md5(string_agg(id::text || primary_muscles::text || secondary_muscles::text, ',' order by id)) from public.exercises), :'muscles_before', 'no main or secondary muscle changed');

-- 3. A rerun is safe -----------------------------------------------------------------------------------------------------
select is((select count(*)::int from private.apply_exercise_image_wave('wave-3') where outcome = 'unchanged'), 2, 'a rerun reports A and C as unchanged');
select is((select count(*)::int from private.exercise_image_history where wave = 'wave-3'), 2, 'the history still holds two rows');
select is((select old_image_paths::text from private.exercise_image_history where wave = 'wave-3' and external_id = 'Hip_Circles_prone'), :'a_old', 'with the first old value');
insert into storage.objects (bucket_id, name)
select 'exercise-images', regexp_replace(p, '\.webp$', '-thumb.webp') from private.exercise_image_waves w, unnest(w.paths) p
where w.wave = 'wave-3' and w.external_id = 'Barbell_Deadlift' and p like '%/1.webp';
select is((select outcome from private.apply_exercise_image_wave('wave-3') where external_id = 'Barbell_Deadlift'), 'set', 'a rerun sets B once its file has arrived');
select is((select count(*)::int from private.exercise_image_skips where wave = 'wave-3' and external_id = 'Barbell_Deadlift'), 0, 'and drops it from the skips');

-- 4. Undoing any one wave leaves the other two as they were (each wave undone, then applied again; pgTAP results do not survive a savepoint rollback) -------------------------------------------
select is((select count(*)::int from private.undo_exercise_image_wave('wave-3') where outcome = 'restored'), 3, 'undo of wave 3 restores A, B and C');
select is((select image_paths::text from public.exercises where external_id = 'Hip_Circles_prone') || (select image_paths::text from public.exercises where external_id = 'Barbell_Deadlift')
  || (select image_paths::text from public.exercises where external_id = 'Rope_Jumping'), :'a_old' || :'b_old' || :'c_old', 'A, B and C have their old values');
select is((select image_paths::text from public.exercises where external_id = 'Cable_Chest_Press') || (select image_paths::text from public.exercises where external_id = 'Cable_Rope_Overhead_Triceps_Extension'),
  :'d_w2' || :'e_w1', 'waves 1 and 2 are untouched by that undo');
select is((select count(*)::int from private.apply_exercise_image_wave('wave-3') where outcome = 'set'), 3, 'wave 3 is applied again (A, B and C)');
select is((select count(*)::int from private.undo_exercise_image_wave('wave-2') where external_id = 'Cable_Chest_Press' and outcome = 'restored'), 1, 'undo of wave 2 restores D');
select is((select image_paths::text from public.exercises where external_id = 'Cable_Chest_Press'), :'d_old', 'D has its old value');
select is((select count(*)::int from public.exercises where external_id in ('Hip_Circles_prone', 'Barbell_Deadlift', 'Rope_Jumping') and image_paths::text like '%caltracker/red/%'), 3, 'wave 3''s A, B and C keep their new pictures');
select is((select image_paths::text from public.exercises where external_id = 'Cable_Rope_Overhead_Triceps_Extension'), :'e_w1', 'and wave 1''s E is untouched');
select is((select count(*)::int from private.apply_exercise_image_wave('wave-2') where outcome = 'set'), 1, 'wave 2 is applied again (D)');
select is((select count(*)::int from private.undo_exercise_image_wave('wave-1') where external_id = 'Cable_Rope_Overhead_Triceps_Extension' and outcome = 'restored'), 1, 'undo of wave 1 restores E');
select is((select image_paths::text from public.exercises where external_id = 'Cable_Rope_Overhead_Triceps_Extension'), :'e_old', 'E has its old value');
select is((select image_paths::text from public.exercises where external_id = 'Cable_Chest_Press'), :'d_w2', 'wave 2''s D is untouched');
select is((select count(*)::int from private.exercise_image_history where wave = 'wave-3'), 3, 'and wave 3''s history is untouched');
select * from finish();
rollback;
