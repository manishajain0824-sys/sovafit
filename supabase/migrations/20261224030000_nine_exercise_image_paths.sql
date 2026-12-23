-- Our own pictures for nine built-in exercises (plan ~/sovafit-ops/plans/exercise-pictures-nine-2026-12-23.md).
-- Per exercise, sets image_paths only when all four files (2 pictures + 2 thumbnails) are in the exercise-images
-- bucket and the row holds nothing but its scraped free-exercise-db photos (or nothing), which the apps never show.
-- A row with any other picture is left alone. No-op where the files are missing (local, CI) and on re-runs.
-- Data change only, no schema or policy; no row is added or removed.
--
-- Old value, from scripts/import-exercises.ts (two photos each in exercise-images-manifest.json):
--   {free-exercise-db/<external_id>/0.webp,free-exercise-db/<external_id>/1.webp}
-- Read the nine rows before deploying, to confirm it. Rollback, for these nine external_ids:
--   update public.exercises set image_paths = array['free-exercise-db/' || external_id || '/0.webp',
--     'free-exercise-db/' || external_id || '/1.webp'] where source = 'builtin' and external_id in (...);
update public.exercises e
set image_paths = array['caltracker/' || v.folder || '/0.webp', 'caltracker/' || v.folder || '/1.webp']
from (values
  ('Pullups', 'pullups'),
  ('Chin-Up', 'chin-up'),
  ('Romanian_Deadlift', 'romanian-deadlift'),
  ('Machine_Bench_Press', 'machine-bench-press'),
  ('Dips_-_Chest_Version', 'dips-chest-version'),
  ('Dips_-_Triceps_Version', 'dips-triceps-version'),
  ('Dumbbell_Lunges', 'dumbbell-lunges'),
  ('Dumbbell_Squat', 'dumbbell-squat'),
  ('Pushups', 'pushups')
) as v (external_id, folder)
where e.external_id = v.external_id
  and e.source = 'builtin' and e.workspace_id is null
  and not exists (select 1 from unnest(e.image_paths) as p (path)
                  where not starts_with(p.path, 'free-exercise-db/' || v.external_id || '/'))
  and (select count(*) from storage.objects o
       where o.bucket_id = 'exercise-images'
         and o.name in ('caltracker/' || v.folder || '/0.webp', 'caltracker/' || v.folder || '/0-thumb.webp',
                        'caltracker/' || v.folder || '/1.webp', 'caltracker/' || v.folder || '/1-thumb.webp')) = 4;
