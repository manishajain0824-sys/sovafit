-- Migration 20261228220000: wave 4 of the red-muscle pictures, on top of waves 1 (145000), 2 (146000) and 3 (147000).
-- Works on the real stored wave rows; the exercises it touches are five real external_ids whose rows this test sets up itself.
begin;
select plan(43);

--   A Reverse_Triceps_Bench_Press (wave 4, two pictures)   B Smith_Machine_Bench_Press (wave 4, one thumbnail missing)   C Yoke_Walk (wave 4, one picture)
--   D Cable_Chest_Press (wave 2)                 E Cable_Rope_Overhead_Triceps_Extension (wave 1)
insert into public.exercises (workspace_id, source, external_id, name, tracking_type, image_paths)
select null, 'builtin', v.id, 'ZZ ' || v.id, 'weight_reps', '{}'
from (values ('Reverse_Triceps_Bench_Press'), ('Smith_Machine_Bench_Press'), ('Yoke_Walk'), ('Cable_Chest_Press'), ('Cable_Rope_Overhead_Triceps_Extension')) v (id)
on conflict (external_id) do nothing;
update public.exercises set image_paths = array['free-exercise-db/' || external_id || '/0.webp', 'free-exercise-db/' || external_id || '/1.webp']
where external_id in ('Reverse_Triceps_Bench_Press', 'Smith_Machine_Bench_Press', 'Yoke_Walk', 'Cable_Chest_Press', 'Cable_Rope_Overhead_Triceps_Extension');

select md5(string_agg(id::text || image_paths::text, ',' order by id)) as others_before from public.exercises
  where coalesce(external_id, '') not in ('Reverse_Triceps_Bench_Press', 'Smith_Machine_Bench_Press', 'Yoke_Walk', 'Cable_Chest_Press', 'Cable_Rope_Overhead_Triceps_Extension') \gset
select md5(string_agg(id::text || primary_muscles::text || secondary_muscles::text, ',' order by id)) as muscles_before from public.exercises \gset
select image_paths::text as a_old from public.exercises where external_id = 'Reverse_Triceps_Bench_Press' \gset
select image_paths::text as b_old from public.exercises where external_id = 'Smith_Machine_Bench_Press' \gset
select image_paths::text as c_old from public.exercises where external_id = 'Yoke_Walk' \gset
select image_paths::text as d_old from public.exercises where external_id = 'Cable_Chest_Press' \gset
select image_paths::text as e_old from public.exercises where external_id = 'Cable_Rope_Overhead_Triceps_Extension' \gset

-- 1. What the migration stored -------------------------------------------------------------------------------------------
select is((select count(*)::int from private.exercise_image_waves where wave = 'wave-4'), 153, 'wave 4 stores 153 exercises');
select is((select count(*)::int from private.exercise_image_waves where wave = 'wave-3'), 197, 'wave 3 still stores its 197');
select is((select count(*)::int from private.exercise_image_waves where wave = 'wave-2'), 481, 'wave 2 still stores its 481');
select is((select count(*)::int from private.exercise_image_waves where wave = 'wave-1'), 94, 'wave 1 still stores its 94');
select is((select count(*)::int from private.exercise_image_waves a join private.exercise_image_waves b using (external_id) where a.wave < b.wave), 0, 'no exercise is in two waves');
select is((select count(*)::int from private.exercise_image_waves where wave = 'wave-4' and cardinality(paths) = 1), 73, '73 rows have one picture');
select is((select count(*)::int from private.exercise_image_waves where wave = 'wave-4' and cardinality(paths) = 2), 80, '80 rows have two pictures');
select is((select count(*)::int from private.exercise_image_waves where wave = 'wave-4' and exists (select 1 from unnest(paths) p where p not like 'caltracker/red/%.webp')), 0, 'every path is a caltracker/red/ webp');
select is((select count(*)::int from private.exercise_image_waves where wave = 'wave-4' and external_id in
  ('Close-Grip_Barbell_Bench_Press', 'caltracker:torso-rotation-machine', 'caltracker:lateral-raise-machine', 'caltracker:dragon-flag',
   'caltracker:barbell-single-leg-romanian-deadlift', 'Bench_Sprint', 'Linear_Acceleration_Wall_Drill')), 0, 'the held, the four new and the two failed exercises are not in wave 4');
select is((select count(*)::int from private.exercise_image_waves w4, unnest(w4.paths) p where w4.wave = 'wave-4' and w4.external_id in ('Reverse_Triceps_Bench_Press', 'Smith_Machine_Bench_Press', 'Yoke_Walk')
  and exists (select 1 from private.exercise_image_waves o, unnest(o.paths) q where o.wave <> 'wave-4' and q = p)), 0, 'the new pictures use new file paths (none shared with earlier waves)');

-- 2. Files: D's and E's files are there, A's and C's files are there, B misses one file --------------------------------------
insert into storage.objects (bucket_id, name)
select 'exercise-images', f.name from (
  select p as name from private.exercise_image_waves w, unnest(w.paths) p where w.external_id in ('Reverse_Triceps_Bench_Press', 'Yoke_Walk', 'Cable_Chest_Press', 'Cable_Rope_Overhead_Triceps_Extension', 'Smith_Machine_Bench_Press')
  union select regexp_replace(p, '\.webp$', '-thumb.webp') from private.exercise_image_waves w, unnest(w.paths) p where w.external_id in ('Reverse_Triceps_Bench_Press', 'Yoke_Walk', 'Cable_Chest_Press', 'Cable_Rope_Overhead_Triceps_Extension')
  union select regexp_replace(p, '\.webp$', '-thumb.webp') from private.exercise_image_waves w, unnest(w.paths) p where w.external_id = 'Smith_Machine_Bench_Press' and p not like '%/1.webp'
) f;

create temp table w1run on commit drop as select * from private.apply_exercise_image_wave('wave-1');
create temp table w2run on commit drop as select * from private.apply_exercise_image_wave('wave-2');
select image_paths::text as e_w1 from public.exercises where external_id = 'Cable_Rope_Overhead_Triceps_Extension' \gset
select image_paths::text as d_w2 from public.exercises where external_id = 'Cable_Chest_Press' \gset
select is((select outcome from w1run where external_id = 'Cable_Rope_Overhead_Triceps_Extension'), 'set', 'wave 1 sets E');
select is((select outcome from w2run where external_id = 'Cable_Chest_Press'), 'set', 'wave 2 sets D');

create temp table w4run on commit drop as select * from private.apply_exercise_image_wave('wave-4');
select is((select outcome from w4run where external_id = 'Reverse_Triceps_Bench_Press'), 'set', 'wave 4 sets A (two pictures)');
select is((select outcome from w4run where external_id = 'Yoke_Walk'), 'set', 'wave 4 sets C (one picture)');
select is((select cardinality(image_paths) from public.exercises where external_id = 'Yoke_Walk'), 1, 'C shows its one picture');
select is((select outcome from w4run where external_id = 'Smith_Machine_Bench_Press'), 'skipped', 'B, with a missing file, is skipped');
select ok((select reason like 'file missing in the bucket: %1-thumb.webp' from w4run where external_id = 'Smith_Machine_Bench_Press'), 'and the reason names the missing file');
select is((select image_paths::text from public.exercises where external_id = 'Smith_Machine_Bench_Press'), :'b_old', 'B keeps its old pictures');
select is((select count(*)::int from private.exercise_image_skips where wave = 'wave-4' and external_id = 'Smith_Machine_Bench_Press'), 1, 'the skip of B is recorded');
select is((select count(*)::int from w4run where outcome = 'set'), 2, 'exactly two exercises were set by wave 4 (the others have no files in this test)');
select is((select count(*)::int from w4run where outcome = 'skipped'), 151, 'the other 151 are skipped and recorded, none lost');
select is((select md5(string_agg(id::text || image_paths::text, ',' order by id)) from public.exercises
  where coalesce(external_id, '') not in ('Reverse_Triceps_Bench_Press', 'Smith_Machine_Bench_Press', 'Yoke_Walk', 'Cable_Chest_Press', 'Cable_Rope_Overhead_Triceps_Extension')), :'others_before', 'no other exercise changed');
select is((select image_paths::text from public.exercises where external_id = 'Cable_Chest_Press'), :'d_w2', 'wave 4 leaves wave 2''s D as wave 2 set it');
select is((select image_paths::text from public.exercises where external_id = 'Cable_Rope_Overhead_Triceps_Extension'), :'e_w1', 'wave 4 leaves wave 1''s E as wave 1 set it');
select is((select md5(string_agg(id::text || primary_muscles::text || secondary_muscles::text, ',' order by id)) from public.exercises), :'muscles_before', 'no main or secondary muscle changed');

-- 3. A rerun is safe -----------------------------------------------------------------------------------------------------
select is((select count(*)::int from private.apply_exercise_image_wave('wave-4') where outcome = 'unchanged'), 2, 'a rerun reports A and C as unchanged');
select is((select count(*)::int from private.exercise_image_history where wave = 'wave-4'), 2, 'the history still holds two rows');
select is((select old_image_paths::text from private.exercise_image_history where wave = 'wave-4' and external_id = 'Reverse_Triceps_Bench_Press'), :'a_old', 'with the first old value');
insert into storage.objects (bucket_id, name)
select 'exercise-images', regexp_replace(p, '\.webp$', '-thumb.webp') from private.exercise_image_waves w, unnest(w.paths) p
where w.wave = 'wave-4' and w.external_id = 'Smith_Machine_Bench_Press' and p like '%/1.webp';
select is((select outcome from private.apply_exercise_image_wave('wave-4') where external_id = 'Smith_Machine_Bench_Press'), 'set', 'a rerun sets B once its file has arrived');
select is((select count(*)::int from private.exercise_image_skips where wave = 'wave-4' and external_id = 'Smith_Machine_Bench_Press'), 0, 'and drops it from the skips');

-- 4. Undoing any one wave leaves the others as they were (each wave undone, then applied again; pgTAP results do not survive a savepoint rollback) -------------------------------------------
select is((select count(*)::int from private.undo_exercise_image_wave('wave-4') where outcome = 'restored'), 3, 'undo of wave 4 restores A, B and C');
select is((select image_paths::text from public.exercises where external_id = 'Reverse_Triceps_Bench_Press') || (select image_paths::text from public.exercises where external_id = 'Smith_Machine_Bench_Press')
  || (select image_paths::text from public.exercises where external_id = 'Yoke_Walk'), :'a_old' || :'b_old' || :'c_old', 'A, B and C have their old values');
select is((select image_paths::text from public.exercises where external_id = 'Cable_Chest_Press') || (select image_paths::text from public.exercises where external_id = 'Cable_Rope_Overhead_Triceps_Extension'),
  :'d_w2' || :'e_w1', 'waves 1 and 2 are untouched by that undo');
select is((select count(*)::int from private.apply_exercise_image_wave('wave-4') where outcome = 'set'), 3, 'wave 4 is applied again (A, B and C)');
select is((select count(*)::int from private.undo_exercise_image_wave('wave-2') where external_id = 'Cable_Chest_Press' and outcome = 'restored'), 1, 'undo of wave 2 restores D');
select is((select image_paths::text from public.exercises where external_id = 'Cable_Chest_Press'), :'d_old', 'D has its old value');
select is((select count(*)::int from public.exercises where external_id in ('Reverse_Triceps_Bench_Press', 'Smith_Machine_Bench_Press', 'Yoke_Walk') and image_paths::text like '%caltracker/red/%'), 3, 'wave 4''s A, B and C keep their new pictures');
select is((select image_paths::text from public.exercises where external_id = 'Cable_Rope_Overhead_Triceps_Extension'), :'e_w1', 'and wave 1''s E is untouched');
select is((select count(*)::int from private.apply_exercise_image_wave('wave-2') where outcome = 'set'), 1, 'wave 2 is applied again (D)');
select is((select count(*)::int from private.undo_exercise_image_wave('wave-1') where external_id = 'Cable_Rope_Overhead_Triceps_Extension' and outcome = 'restored'), 1, 'undo of wave 1 restores E');
select is((select image_paths::text from public.exercises where external_id = 'Cable_Rope_Overhead_Triceps_Extension'), :'e_old', 'E has its old value');
select is((select image_paths::text from public.exercises where external_id = 'Cable_Chest_Press'), :'d_w2', 'wave 2''s D is untouched');
select is((select count(*)::int from private.exercise_image_history where wave = 'wave-4'), 3, 'and wave 4''s history is untouched');
select * from finish();
rollback;
