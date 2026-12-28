-- Migration 20261228100000: 4 new built-in exercises, no pictures. Add-only: every other exercise, and coaches' own exercises, stay as they were.
begin;
select plan(12);


select is((select count(*)::int from public.exercises where external_id in ('caltracker:torso-rotation-machine', 'caltracker:lateral-raise-machine', 'caltracker:dragon-flag', 'caltracker:barbell-single-leg-romanian-deadlift') and source = 'builtin' and workspace_id is null), 4, 'all 4 are shared built-in exercises (no workspace)');
select is((select string_agg(name, ', ' order by name) from public.exercises where external_id in ('caltracker:torso-rotation-machine', 'caltracker:lateral-raise-machine', 'caltracker:dragon-flag', 'caltracker:barbell-single-leg-romanian-deadlift')),
  'Barbell Single-Leg Romanian Deadlift, Dragon Flag, Lateral Raise Machine, Torso Rotation Machine', 'with our names');
select is((select tracking_type::text || ' ' || equipment || ' ' || category || ' ' || array_to_string(primary_muscles, ',') from public.exercises where external_id = 'caltracker:torso-rotation-machine'),
  'weight_reps machine strength abdominals', 'Torso Rotation Machine tracks weight and reps');
select is((select tracking_type::text || ' ' || equipment || ' ' || array_to_string(primary_muscles, ',') from public.exercises where external_id = 'caltracker:lateral-raise-machine'),
  'weight_reps machine shoulders', 'Lateral Raise Machine tracks weight and reps');
select is((select tracking_type::text || ' ' || equipment || ' ' || array_to_string(primary_muscles, ',') from public.exercises where external_id = 'caltracker:dragon-flag'),
  'reps body only abdominals', 'Dragon Flag is bodyweight reps');
select is((select tracking_type::text || ' ' || equipment || ' ' || array_to_string(primary_muscles, ',') || ' ' || coalesce(per_side, '-') from public.exercises where external_id = 'caltracker:barbell-single-leg-romanian-deadlift'),
  'weight_reps barbell hamstrings leg', 'the barbell single-leg RDL is per leg');
select is((select min(cardinality(instructions)) >= 4 from public.exercises where external_id in ('caltracker:torso-rotation-machine', 'caltracker:lateral-raise-machine', 'caltracker:dragon-flag', 'caltracker:barbell-single-leg-romanian-deadlift')), true, 'each has its how-to steps');
select is((select count(*)::int from public.exercises where external_id in ('caltracker:torso-rotation-machine', 'caltracker:lateral-raise-machine', 'caltracker:dragon-flag', 'caltracker:barbell-single-leg-romanian-deadlift') and cardinality(image_paths) = 0), 4, 'no pictures');

select md5(string_agg(id::text || name || image_paths::text || primary_muscles::text || secondary_muscles::text || instructions::text, ',' order by id)) as others_before
  from public.exercises where external_id is null or external_id not in ('caltracker:torso-rotation-machine', 'caltracker:lateral-raise-machine', 'caltracker:dragon-flag', 'caltracker:barbell-single-leg-romanian-deadlift') \gset
select md5(string_agg(id::text, ',' order by id)) as new_ids_before from public.exercises where external_id in ('caltracker:torso-rotation-machine', 'caltracker:lateral-raise-machine', 'caltracker:dragon-flag', 'caltracker:barbell-single-leg-romanian-deadlift') \gset

-- >>> library-four rows
insert into public.exercises
  (id, workspace_id, source, external_id, name, tracking_type, tracking_type_v2, primary_muscles, secondary_muscles, equipment, category,
   instructions, image_paths, per_side, default_rows)
select gen_random_uuid(), null, 'builtin', v.external_id, v.name, v.tracking_type::public.tracking_type, v.tracking_type_v2::public.tracking_type,
  v.primary_muscles, v.secondary_muscles, v.equipment, v.category, v.instructions, array[]::text[], v.per_side, v.default_rows::smallint
from (values
  ('caltracker:torso-rotation-machine', 'Torso Rotation Machine', 'weight_reps', null, array['abdominals'], array['lower back'], 'machine', 'strength',
   array[
     'Sit tall on the machine and set the seat so your hips and knees are at about 90 degrees. Set the starting angle so you can turn to both sides, and pick a light weight to begin with.',
     'Rest your arms or hands on the pads as the machine shows, and keep your feet flat on the floor or foot plate.',
     'Turn your chest slowly to one side, moving from your ribs and core. Your hips and legs stay still.',
     'Pause briefly at the end of your range, then return to the middle and turn to the other side. One turn each way counts as one rep, or count each side on its own.',
     'Do not jerk the weight or twist further than feels comfortable. Keep your breathing steady and your neck relaxed.'
   ], null, null),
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
     'Pull your shoulder blades down and lift your legs and hips up until your weight rests on your upper back and shoulders. Your body is one straight line.',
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
   ], 'leg', null)
) as v (external_id, name, tracking_type, tracking_type_v2, primary_muscles, secondary_muscles, equipment, category, instructions, per_side, default_rows)
where not exists (
  select 1 from public.exercises x
  where x.external_id = v.external_id
     or (x.source = 'builtin' and x.workspace_id is null and lower(x.name) = lower(v.name)))
on conflict do nothing;
-- <<< library-four rows

select is((select count(*)::int from public.exercises where external_id in ('caltracker:torso-rotation-machine', 'caltracker:lateral-raise-machine', 'caltracker:dragon-flag', 'caltracker:barbell-single-leg-romanian-deadlift')), 4, 'running the insert again adds nothing');
select is((select md5(string_agg(id::text, ',' order by id)) from public.exercises where external_id in ('caltracker:torso-rotation-machine', 'caltracker:lateral-raise-machine', 'caltracker:dragon-flag', 'caltracker:barbell-single-leg-romanian-deadlift')), :'new_ids_before', 'and keeps the same rows (same ids)');
select is((select md5(string_agg(id::text || name || image_paths::text || primary_muscles::text || secondary_muscles::text || instructions::text, ',' order by id)) from public.exercises where external_id is null or external_id not in ('caltracker:torso-rotation-machine', 'caltracker:lateral-raise-machine', 'caltracker:dragon-flag', 'caltracker:barbell-single-leg-romanian-deadlift')), :'others_before', 'no other exercise changed');

-- A row someone already changed is not overwritten
update public.exercises set instructions = array['edited'] where external_id = 'caltracker:dragon-flag';
-- >>> library-four rows
insert into public.exercises
  (id, workspace_id, source, external_id, name, tracking_type, tracking_type_v2, primary_muscles, secondary_muscles, equipment, category,
   instructions, image_paths, per_side, default_rows)
select gen_random_uuid(), null, 'builtin', v.external_id, v.name, v.tracking_type::public.tracking_type, v.tracking_type_v2::public.tracking_type,
  v.primary_muscles, v.secondary_muscles, v.equipment, v.category, v.instructions, array[]::text[], v.per_side, v.default_rows::smallint
from (values
  ('caltracker:torso-rotation-machine', 'Torso Rotation Machine', 'weight_reps', null, array['abdominals'], array['lower back'], 'machine', 'strength',
   array[
     'Sit tall on the machine and set the seat so your hips and knees are at about 90 degrees. Set the starting angle so you can turn to both sides, and pick a light weight to begin with.',
     'Rest your arms or hands on the pads as the machine shows, and keep your feet flat on the floor or foot plate.',
     'Turn your chest slowly to one side, moving from your ribs and core. Your hips and legs stay still.',
     'Pause briefly at the end of your range, then return to the middle and turn to the other side. One turn each way counts as one rep, or count each side on its own.',
     'Do not jerk the weight or twist further than feels comfortable. Keep your breathing steady and your neck relaxed.'
   ], null, null),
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
     'Pull your shoulder blades down and lift your legs and hips up until your weight rests on your upper back and shoulders. Your body is one straight line.',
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
   ], 'leg', null)
) as v (external_id, name, tracking_type, tracking_type_v2, primary_muscles, secondary_muscles, equipment, category, instructions, per_side, default_rows)
where not exists (
  select 1 from public.exercises x
  where x.external_id = v.external_id
     or (x.source = 'builtin' and x.workspace_id is null and lower(x.name) = lower(v.name)))
on conflict do nothing;
-- <<< library-four rows
select is((select instructions from public.exercises where external_id = 'caltracker:dragon-flag'), array['edited'], 'an edited row is left as it is');

select * from finish();
rollback;
