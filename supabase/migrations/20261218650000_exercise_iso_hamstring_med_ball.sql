-- Built-in exercise "Isometric Hamstring Hold on Med Ball" (owner request, 17 Dec 2026): lie on your back, heel(s) on a
-- medicine ball, hips lifted, hold. Time-tracked, per side, starts with one row (like other holds). Add-only: a new
-- row keyed by external_id, on conflict do nothing, so production (where the import adds it from
-- scripts/caltracker-extra-exercises.json) and re-runs are unchanged. No picture yet (image_paths is empty): the
-- CalTracker drawing is added later through scripts/caltracker-exercise-images.json.
insert into public.exercises
  (id, workspace_id, source, external_id, name, tracking_type, primary_muscles, secondary_muscles, equipment, category,
   instructions, image_paths, per_side, default_rows)
values
  (gen_random_uuid(), null, 'builtin', 'caltracker:isometric-hamstring-hold-on-med-ball',
   'Isometric Hamstring Hold on Med Ball', 'time', array['hamstrings'], array['glutes'], 'medicine ball', 'strength',
   array[
     'Lie on your back with one heel on a medicine ball and the other leg raised or bent, arms resting at your sides.',
     'Press your heel into the ball and lift your hips so your body forms a straight line from shoulders to knee.',
     'Hold the position, keeping your hips level and the ball still.',
     'Lower your hips with control and switch sides.'
   ], array[]::text[], 'side', 1)
on conflict do nothing;
