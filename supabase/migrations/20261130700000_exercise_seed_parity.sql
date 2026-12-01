-- Seed parity with production: two built-in exercises the owner added straight to the production library on
-- 30 Nov 2026 (Decline Cable Fly at 13:12 UTC, Dumbbell Skull Crusher at 13:25 UTC). This puts the same rows in
-- staging, local and CI. Production already has them, so there it changes nothing (on conflict do nothing).
-- Decline Cable Fly keeps its production id. Dumbbell Skull Crusher's production id wasn't recorded, so it gets a
-- new id elsewhere (built-in ids already differ between projects; external_id is the shared key).
-- They are not in scripts/caltracker-extra-exercises.json: extras need a "caltracker:" id, and these two have
-- free-exercise-db style ids in production. A re-import leaves them alone (it upserts only its own ids).
insert into public.exercises
  (id, workspace_id, source, external_id, name, tracking_type, primary_muscles, secondary_muscles, equipment, category,
   instructions, image_paths)
values
  ('3ce7d993-c8f0-4dab-b122-917ecfe95e7e', null, 'builtin', 'Decline_Cable_Fly', 'Decline Cable Fly', 'weight_reps',
   array['chest'], array['shoulders'], 'cable', 'strength',
   array[
     'Set both pulleys high and place a decline bench between them, or stand with a slight forward lean.',
     'Hold a handle in each hand with a soft bend in your elbows, arms open wide at chest height.',
     'Bring your hands together in a downward arc in front of your lower chest, squeezing your chest.',
     'Return slowly along the same arc until you feel a stretch, keeping the elbow bend the same.'
   ], array[]::text[]),
  (gen_random_uuid(), null, 'builtin', 'Dumbbell_Skull_Crusher', 'Dumbbell Skull Crusher', 'weight_reps',
   array['triceps'], array[]::text[], 'dumbbell', 'strength',
   array[
     'Lie on a flat bench holding a dumbbell in each hand, arms straight up over your chest, palms facing each other.',
     'Keeping your upper arms still, bend your elbows to lower the dumbbells beside your head.',
     'Stop when you feel a stretch in your triceps, then straighten your arms to lift the dumbbells back up.',
     'Keep your elbows pointing up and close in; do not let them flare out.'
   ], array[]::text[])
on conflict do nothing;
