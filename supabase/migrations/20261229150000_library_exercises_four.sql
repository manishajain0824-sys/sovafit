-- 4 new built-in exercises for every coach's library: Torso Rotation Machine, Lateral Raise Machine, Dragon Flag, Barbell Single-Leg
-- Romanian Deadlift. No pictures (image_paths stays empty; the apps show their placeholder). Data only: no table, policy, grant or
-- function changes.
--
-- ADD-ONLY: one new shared row per exercise (workspace_id null, source 'builtin') with a fixed external_id. A row is skipped when that
-- external_id, or a built-in exercise with the same name, already exists. A coach's own exercise with the same name is a different row
-- (it has a workspace) and is neither read nor changed. No existing row, workout or log is touched, and running this twice does nothing
-- the second time. Source of the rows: scripts/library-exercises-four.json. No ordering need against other migrations.
--
-- Going back: delete from public.exercises where external_id in (...) and they are not in any workout.
-- Note: deleting an exercise also deletes the favourites and awards tied to it (they cascade), so do not delete these once clients use them.

set local lock_timeout = '5s';

-- >>> library-four rows
insert into public.exercises
  (id, workspace_id, source, external_id, name, tracking_type, tracking_type_v2, primary_muscles, secondary_muscles, equipment, category,
   instructions, image_paths, per_side, default_rows)
select gen_random_uuid(), null, 'builtin', v.external_id, v.name, v.tracking_type::public.tracking_type, v.tracking_type_v2::public.tracking_type,
  v.primary_muscles, v.secondary_muscles, v.equipment, v.category, v.instructions, array[]::text[], v.per_side, v.default_rows::smallint
from (values
  ('caltracker:torso-rotation-machine', 'Torso Rotation Machine', 'weight_reps', null, array['abdominals'], array['lower back'], 'machine', 'strength',
   array[
     'Sit tall on the machine and set the seat so your hips and knees are at about 90 degrees. Pick a light weight to begin with and keep your feet flat on the floor or foot plate.',
     'Set the starting position to one side, and rest your arms or hands on the pads as the machine shows.',
     'Turn your chest slowly toward the other side, moving from your ribs and core. Your hips and legs stay still.',
     'Pause briefly at the end of your range, then return slowly to the start without jerking the weight. Finish all your reps this way.',
     'Reset the machine to start on the other side and do the same number of reps. Keep your breathing steady and your neck relaxed.',
     'Do not twist further than feels comfortable, and choose a weight you can control both ways.'
   ], 'side', null),
  ('caltracker:lateral-raise-machine', 'Lateral Raise Machine', 'weight_reps', null, array['shoulders'], array['traps'], 'machine', 'strength',
   array[
     'Adjust the seat so the pivot of the machine lines up with your shoulder joints. Sit with your back against the pad and your chest up.',
     'Place your forearms or elbows against the pads, as your machine is built, and take a light weight to start.',
     'Raise your arms out to the sides until your upper arms are about level with your shoulders. Lead with your elbows, not your hands.',
     'Pause for a moment at the top, then lower the weight slowly. Do not let the stack drop between reps.',
     'Keep your shoulders down away from your ears and do not lean back to swing the weight up.'
   ], null, null),
  ('caltracker:dragon-flag', 'Dragon Flag', 'reps', null, array['abdominals'], array['lower back', 'lats', 'glutes'], 'body only', 'strength',
   array[
     'Lie on your back on a bench and reach over your head to hold the edge of the bench, or a sturdy upright, behind you. Your hands grip firmly.',
     'Pull your shoulder blades down and lift your legs and hips up until your weight rests on your upper back and shoulders, never on your neck. Your body is one straight line.',
     'Keep your body straight from shoulders to toes and lower it slowly toward the bench. Do not bend at the hips and do not let your lower back arch.',
     'Stop just above the bench, then raise back up with control. Bend your knees or lower only part of the way if the full movement is too hard for now.',
     'This is an advanced move. Build up with tucked or one-leg versions first, and stop if you feel pain in your neck or lower back.'
   ], null, null),
  ('caltracker:barbell-single-leg-romanian-deadlift', 'Barbell Single-Leg Romanian Deadlift', 'weight_reps', null, array['hamstrings'], array['glutes', 'lower back'], 'barbell', 'strength',
   array[
     'Hold a barbell in front of your thighs with an overhand grip and stand on one leg with a soft bend in that knee. Start with a light bar.',
     'Brace your core and hinge at the hip, sending your hips back. Your free leg lifts straight behind you as the bar slides down close to your standing leg.',
     'Keep your back flat and your hips square to the floor. Do not let your hip open up toward the ceiling.',
     'Lower until you feel a strong stretch in the hamstring of your standing leg, or until your back would start to round.',
     'Squeeze your glute to stand back up. Finish your reps on one leg, then switch.'
   ], null, null)
) as v (external_id, name, tracking_type, tracking_type_v2, primary_muscles, secondary_muscles, equipment, category, instructions, per_side, default_rows)
where not exists (
  select 1 from public.exercises x
  where x.external_id = v.external_id
     or (x.source = 'builtin' and x.workspace_id is null and lower(x.name) = lower(v.name)))
on conflict do nothing;
-- <<< library-four rows
