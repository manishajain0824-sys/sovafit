-- Migration 20261224148000: 11 new built-in exercises with pictures through the wave functions (wave name 'library-11').
-- Add-only: other exercises, coaches' own exercises and the muscle and picture data of every existing row stay as they were.
begin;
select plan(50);

select tests.create_user('coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_workspace('Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');

-- 1. What the migration added ------------------------------------------------------------------------------------------------
select is((select count(*)::int from public.exercises where external_id in (
  'caltracker:incline-treadmill-walk', 'caltracker:fan-bike', 'caltracker:plank-pull-through', 'caltracker:copenhagen-plank',
  'caltracker:hanging-oblique-raise', 'caltracker:thread-the-needle', 'caltracker:star-side-plank', 'caltracker:wall-ball',
  'caltracker:rope-flow-figure-eight', 'caltracker:lizard-lunge-with-rotation', 'caltracker:standing-hip-shift-at-wall')
  and source = 'builtin' and workspace_id is null), 11, 'all 11 are shared built-in exercises (no workspace)');
select is((select string_agg(name, ', ' order by name) from public.exercises where external_id like 'caltracker:%' and external_id in (
  'caltracker:incline-treadmill-walk', 'caltracker:fan-bike', 'caltracker:plank-pull-through', 'caltracker:copenhagen-plank',
  'caltracker:hanging-oblique-raise', 'caltracker:thread-the-needle', 'caltracker:star-side-plank', 'caltracker:wall-ball',
  'caltracker:rope-flow-figure-eight', 'caltracker:lizard-lunge-with-rotation', 'caltracker:standing-hip-shift-at-wall')),
  'Copenhagen Plank, Fan Bike, Hanging Oblique Raise, Incline Treadmill Walk, Lizard Lunge with Rotation, Plank Pull Through, Rope Flow Figure Eight, Standing Hip Shift at Wall, Star Side Plank, Thread the Needle, Wall Ball',
  'with our names');
select is((select tracking_type::text || ' ' || coalesce(tracking_type_v2::text, '-') || ' ' || equipment || ' ' || category || ' ' || array_to_string(primary_muscles, ',') || ' ' || coalesce(per_side, '-') || ' ' || coalesce(default_rows::text, '-')
  from public.exercises where external_id = 'caltracker:incline-treadmill-walk'), 'distance cardio_incline machine cardio glutes - 1', 'Incline Treadmill Walk is cardio with an incline setting');
select is((select tracking_type::text || ' ' || coalesce(tracking_type_v2::text, '-') || ' ' || equipment || ' ' || category || ' ' || array_to_string(primary_muscles, ',') || ' ' || coalesce(per_side, '-') || ' ' || coalesce(default_rows::text, '-')
  from public.exercises where external_id = 'caltracker:fan-bike'), 'distance cardio_level machine cardio quadriceps - 1', 'Fan Bike is cardio with a level setting');
select is((select tracking_type::text || ' ' || equipment || ' ' || category || ' ' || array_to_string(primary_muscles, ',') || ' ' || coalesce(per_side, '-') || ' ' || coalesce(default_rows::text, '-')
  from public.exercises where external_id = 'caltracker:copenhagen-plank'), 'time other strength adductors side 1', 'Copenhagen Plank is a timed hold per side');
select is((select tracking_type::text || ' ' || equipment || ' ' || category || ' ' || array_to_string(primary_muscles, ',') || ' ' || coalesce(per_side, '-')
  from public.exercises where external_id = 'caltracker:star-side-plank'), 'time body only strength abdominals side', 'Star Side Plank is a timed hold per side');
select is((select tracking_type::text || ' ' || equipment || ' ' || category || ' ' || coalesce(per_side, '-')
  from public.exercises where external_id = 'caltracker:wall-ball'), 'weight_reps medicine ball plyometrics -', 'Wall Ball tracks weight and reps');
select is((select tracking_type::text || ' ' || equipment || ' ' || coalesce(per_side, '-') from public.exercises where external_id = 'caltracker:plank-pull-through'), 'weight_reps dumbbell -', 'Plank Pull Through logs weight and reps, with one dumbbell');
select is((select count(*)::int from public.exercises where external_id like 'caltracker:%' and per_side = 'side' and name in
  ('Copenhagen Plank', 'Hanging Oblique Raise', 'Lizard Lunge with Rotation', 'Standing Hip Shift at Wall', 'Star Side Plank', 'Thread the Needle')), 6, 'six are per side');
select is((select min(cardinality(instructions)) >= 4 from public.exercises where external_id in ('caltracker:wall-ball', 'caltracker:thread-the-needle', 'caltracker:fan-bike')), true, 'each has its how-to steps');
select is((select count(*)::int from public.exercises where external_id like 'caltracker:%' and name in ('Wall Ball', 'Fan Bike') and cardinality(image_paths) = 0), 2, 'pictures stay empty while the files are not in the bucket');
select is((select count(*)::int from private.exercise_image_waves where wave = 'library-11'), 11, 'the wave stores 11 exercises');
select is((select count(*)::int from private.exercise_image_waves where wave = 'library-11' and cardinality(paths) = 1), 3, 'three have one picture (a hold)');
select is((select count(*)::int from private.exercise_image_waves where wave = 'library-11' and cardinality(paths) = 2), 8, 'eight have two pictures');
select is((select count(*)::int from private.exercise_image_waves w, unnest(w.paths) p where w.wave = 'library-11' and p !~ '^caltracker/red/caltracker-[a-z0-9-]+/[0-9a-f]{10}/[01]\.webp$'), 0, 'every path is a versioned caltracker/red path');
select is((select count(*)::int from private.exercise_image_waves w, unnest(w.paths) p where w.wave = 'library-11' and p like '%coach%'), 0, 'no file name carries another name');
select is((select count(*)::int from private.exercise_image_waves a join private.exercise_image_waves b using (external_id) where a.wave = 'library-11' and b.wave <> 'library-11'), 0, 'no exercise is in an earlier wave too');
select is((select count(*)::int from private.exercise_image_waves w, unnest(w.paths) p where w.wave = 'library-11'
  and exists (select 1 from private.exercise_image_waves o, unnest(o.paths) q where o.wave <> 'library-11' and q = p)), 0, 'all paths are new (nothing shared with waves 1 to 3)');
select is((select count(*)::int from private.exercise_image_skips where wave = 'library-11'), 11, 'with no files yet, all 11 are recorded as skipped, none lost');

-- 2. Add-only and safe to run twice ---------------------------------------------------------------------------------------------
select md5(string_agg(id::text || name || image_paths::text || primary_muscles::text || secondary_muscles::text || instructions::text, ',' order by id)) as others_before
  from public.exercises where external_id is null or external_id not like 'caltracker:%' or external_id not in (
  'caltracker:incline-treadmill-walk', 'caltracker:fan-bike', 'caltracker:plank-pull-through', 'caltracker:copenhagen-plank',
  'caltracker:hanging-oblique-raise', 'caltracker:thread-the-needle', 'caltracker:star-side-plank', 'caltracker:wall-ball',
  'caltracker:rope-flow-figure-eight', 'caltracker:lizard-lunge-with-rotation', 'caltracker:standing-hip-shift-at-wall') \gset
select md5(string_agg(id::text, ',' order by id)) as new_ids_before from public.exercises where external_id in ('caltracker:wall-ball', 'caltracker:fan-bike') \gset

-- >>> library-11 rows (generated by scripts/exercise-pictures-library-11.ts; do not edit by hand)
insert into public.exercises
  (id, workspace_id, source, external_id, name, tracking_type, tracking_type_v2, primary_muscles, secondary_muscles, equipment, category,
   instructions, image_paths, per_side, default_rows)
select gen_random_uuid(), null, 'builtin', v.external_id, v.name, v.tracking_type::public.tracking_type, v.tracking_type_v2::public.tracking_type,
  v.primary_muscles, v.secondary_muscles, v.equipment, v.category, v.instructions, array[]::text[], v.per_side, v.default_rows::smallint
from (values
  ('caltracker:incline-treadmill-walk', 'Incline Treadmill Walk', 'distance', 'cardio_incline', array['glutes'], array['hamstrings', 'calves', 'quadriceps'], 'machine', 'cardio',
   array[
     'Step onto the treadmill and start at a slow walking speed, then raise the incline to a setting you can hold comfortably. Start low, around 1 to 2 percent, and build up over several sessions.',
     'Walk tall with your chest up and your hips under your shoulders. Do not lean forward from the waist.',
     'Let your arms swing naturally and keep your hands off the rails. Use a light touch for balance only if you need it.',
     'Take full steps, pressing through the whole foot so your glutes and hamstrings do the work of climbing.',
     'Change only one thing at a time (incline, speed or time). You should be able to talk but not sing.'
   ], null, 1),
  ('caltracker:fan-bike', 'Fan Bike', 'distance', 'cardio_level', array['quadriceps'], array['glutes', 'hamstrings', 'calves', 'shoulders'], 'machine', 'cardio',
   array[
     'Set the seat so your knee has a slight bend with the pedal at its lowest point, and sit tall with your feet in the pedals.',
     'Take a handle in each hand. The handles move back and forth and drive the fan together with the pedals.',
     'Start pedaling and push and pull the handles in rhythm with your legs. The faster you go, the harder the fan resists.',
     'Keep your back long and your shoulders relaxed. You can work in steady rounds or in short hard efforts with rest between.',
     'Finish with a few minutes of slow pedaling to bring your breathing down.'
   ], null, 1),
  ('caltracker:plank-pull-through', 'Plank Pull Through', 'weight_reps', null, array['abdominals'], array['shoulders', 'lats', 'glutes'], 'dumbbell', 'strength',
   array[
     'Get into a high plank with your hands under your shoulders and your feet a little wider than your hips. Your body is one straight line from head to heels.',
     'Place one dumbbell on the floor just outside one hand.',
     'Reach your other hand under your chest, grab the dumbbell and pull it along the floor to the other side.',
     'Keep your hips level and square to the floor. Do not let them rotate or rise, and keep the supporting arm straight.',
     'Place the dumbbell down, then reach back with the other hand and pull it across the other way. Each pull is one rep.'
   ], null, null),
  ('caltracker:copenhagen-plank', 'Copenhagen Plank', 'time', null, array['adductors'], array['abdominals', 'abductors'], 'other', 'strength',
   array[
     'Set a flat bench beside you. Lie on your side with your forearm on the floor and your elbow directly under your shoulder.',
     'Rest the inner side of your top foot and ankle on the bench with that leg straight. Let your bottom leg hang under the bench.',
     'Press your top leg into the bench and lift your hips until your body is one straight line from head to feet. Your bottom leg stays off the floor.',
     'Hold with your hips high and your top hand on your hip. Do not let your hips sag.',
     'Lower with control, then repeat on the other side.'
   ], 'side', 1),
  ('caltracker:hanging-oblique-raise', 'Hanging Oblique Raise', 'reps', null, array['abdominals'], array['forearms', 'lats'], 'body only', 'strength',
   array[
     'Hang from a bar with an overhand grip and straight arms, legs straight and together.',
     'Bend your knees and pull them up toward one side, lifting that hip toward your armpit.',
     'Pause at the top, then lower your legs with control back to the hang.',
     'Do not swing. Keep your torso still and your knees and feet together.',
     'Repeat to the same side for your reps, then switch sides.'
   ], 'side', null),
  ('caltracker:thread-the-needle', 'Thread the Needle', 'reps', null, array['middle back'], array['shoulders', 'lats'], 'body only', 'stretching',
   array[
     'Start on your hands and knees on a mat, with your hands under your shoulders and your knees under your hips.',
     'Lift one hand and slide it along the floor under your chest toward the other side, palm up.',
     'Let that shoulder and the side of your head rest on the mat as your upper back rotates. Keep your hips high over your knees.',
     'Hold for a breath or two, only as far as is comfortable.',
     'Press your hand into the floor and come back up slowly. Repeat on the other side.'
   ], 'side', null),
  ('caltracker:star-side-plank', 'Star Side Plank', 'time', null, array['abdominals'], array['shoulders', 'abductors'], 'body only', 'strength',
   array[
     'Lie on your side with your legs straight and stacked. Place your forearm on the floor with your elbow directly under your shoulder.',
     'Press through your forearm and the side of your bottom foot to lift your hips until your body is one straight line.',
     'Raise your top arm straight up toward the ceiling and lift your top leg high, so your body makes a star shape.',
     'Squeeze your core and hold, keeping your hips up and your leg in line with your body.',
     'Lower with control and repeat on the other side.'
   ], 'side', 1),
  ('caltracker:wall-ball', 'Wall Ball', 'weight_reps', null, array['quadriceps'], array['glutes', 'shoulders', 'triceps'], 'medicine ball', 'plyometrics',
   array[
     'Stand facing a wall, about an arm''s length plus a step away, with a target marked high on the wall. Hold a medicine ball at your chest with your elbows under it.',
     'Squat down with your chest up and your heels flat until your thighs are at least parallel to the floor.',
     'Drive up through your legs and, as you straighten, throw the ball up at the target with both arms.',
     'Catch the ball as it comes back and sink straight into the next squat, taking it back to your chest.',
     'Pick a ball you can control. Do not squat shallow or push with your arms before your legs have finished.'
   ], null, null),
  ('caltracker:rope-flow-figure-eight', 'Rope Flow Figure Eight', 'time', null, array['shoulders'], array['abdominals', 'forearms'], 'other', 'strength',
   array[
     'Stand with your feet shoulder-width apart and your knees soft. Hold one end of a flow rope in each hand, with your hands close together.',
     'Swing the rope in a big loop past one side of your body, letting your chest turn a little toward that side.',
     'Pass your hands across to the other side so the rope makes a loop there. The two loops together trace a figure eight.',
     'Let the turn come from your hips and ribs, with your arms guiding the rope. Do not force it.',
     'Start slow and keep it smooth. A few taps of the rope on your legs are normal while you learn the timing.'
   ], null, 1),
  ('caltracker:lizard-lunge-with-rotation', 'Lizard Lunge with Rotation', 'reps', null, array['quadriceps'], array['glutes', 'hamstrings', 'middle back'], 'body only', 'stretching',
   array[
     'Start in a deep lunge on a mat with one foot flat in front, your knee over your ankle and your back leg long behind you on its toes with the knee off the floor.',
     'Place both hands on the floor beside your front foot with your back long.',
     'Keep one hand pressed into the floor under your shoulder. Turn your chest open toward your front knee and reach your other arm straight up to the ceiling.',
     'Look at your raised hand. The twist comes from your upper back, not your lower back, and your hips stay down.',
     'Return your hand to the floor and repeat, then switch legs.'
   ], 'side', null),
  ('caltracker:standing-hip-shift-at-wall', 'Standing Hip Shift at Wall', 'reps', null, array['abductors'], array['glutes', 'adductors'], 'body only', 'stretching',
   array[
     'Stand sideways to a wall, one long step away from it, with your feet together. Place your forearm high on the wall and your other hand on your hip.',
     'Keep your legs straight and your feet in place. Push your hips sideways toward the wall so your body makes a gentle curve.',
     'Keep your shoulders and pelvis level and your head and chest above your feet. Do not lean your upper body away from the wall.',
     'Hold for a moment, then return to standing straight.',
     'Repeat for your reps, then turn around and do the other side.'
   ], 'side', null)
) as v (external_id, name, tracking_type, tracking_type_v2, primary_muscles, secondary_muscles, equipment, category, instructions, per_side, default_rows)
where not exists (
  select 1 from public.exercises x
  where x.external_id = v.external_id
     or (x.source = 'builtin' and x.workspace_id is null and lower(x.name) = lower(v.name)))
on conflict do nothing;
-- <<< library-11 rows

select is((select count(*)::int from public.exercises where external_id in ('caltracker:wall-ball', 'caltracker:fan-bike', 'caltracker:copenhagen-plank')), 3, 'running the insert again adds nothing');
select is((select md5(string_agg(id::text, ',' order by id)) from public.exercises where external_id in ('caltracker:wall-ball', 'caltracker:fan-bike')), :'new_ids_before', 'and keeps the same rows (same ids)');
select is((select count(*)::int from public.exercises where lower(name) = 'wall ball' and source = 'builtin'), 1, 'one built-in Wall Ball');
select is((select md5(string_agg(id::text || name || image_paths::text || primary_muscles::text || secondary_muscles::text || instructions::text, ',' order by id)) from public.exercises where external_id is null or external_id not in (
  'caltracker:incline-treadmill-walk', 'caltracker:fan-bike', 'caltracker:plank-pull-through', 'caltracker:copenhagen-plank',
  'caltracker:hanging-oblique-raise', 'caltracker:thread-the-needle', 'caltracker:star-side-plank', 'caltracker:wall-ball',
  'caltracker:rope-flow-figure-eight', 'caltracker:lizard-lunge-with-rotation', 'caltracker:standing-hip-shift-at-wall')), :'others_before', 'no other exercise changed');

-- A row an earlier run (or someone) already changed is not overwritten
update public.exercises set instructions = array['edited'] where external_id = 'caltracker:wall-ball';
-- >>> library-11 rows (generated by scripts/exercise-pictures-library-11.ts; do not edit by hand)
insert into public.exercises
  (id, workspace_id, source, external_id, name, tracking_type, tracking_type_v2, primary_muscles, secondary_muscles, equipment, category,
   instructions, image_paths, per_side, default_rows)
select gen_random_uuid(), null, 'builtin', v.external_id, v.name, v.tracking_type::public.tracking_type, v.tracking_type_v2::public.tracking_type,
  v.primary_muscles, v.secondary_muscles, v.equipment, v.category, v.instructions, array[]::text[], v.per_side, v.default_rows::smallint
from (values
  ('caltracker:incline-treadmill-walk', 'Incline Treadmill Walk', 'distance', 'cardio_incline', array['glutes'], array['hamstrings', 'calves', 'quadriceps'], 'machine', 'cardio',
   array[
     'Step onto the treadmill and start at a slow walking speed, then raise the incline to a setting you can hold comfortably. Start low, around 1 to 2 percent, and build up over several sessions.',
     'Walk tall with your chest up and your hips under your shoulders. Do not lean forward from the waist.',
     'Let your arms swing naturally and keep your hands off the rails. Use a light touch for balance only if you need it.',
     'Take full steps, pressing through the whole foot so your glutes and hamstrings do the work of climbing.',
     'Change only one thing at a time (incline, speed or time). You should be able to talk but not sing.'
   ], null, 1),
  ('caltracker:fan-bike', 'Fan Bike', 'distance', 'cardio_level', array['quadriceps'], array['glutes', 'hamstrings', 'calves', 'shoulders'], 'machine', 'cardio',
   array[
     'Set the seat so your knee has a slight bend with the pedal at its lowest point, and sit tall with your feet in the pedals.',
     'Take a handle in each hand. The handles move back and forth and drive the fan together with the pedals.',
     'Start pedaling and push and pull the handles in rhythm with your legs. The faster you go, the harder the fan resists.',
     'Keep your back long and your shoulders relaxed. You can work in steady rounds or in short hard efforts with rest between.',
     'Finish with a few minutes of slow pedaling to bring your breathing down.'
   ], null, 1),
  ('caltracker:plank-pull-through', 'Plank Pull Through', 'weight_reps', null, array['abdominals'], array['shoulders', 'lats', 'glutes'], 'dumbbell', 'strength',
   array[
     'Get into a high plank with your hands under your shoulders and your feet a little wider than your hips. Your body is one straight line from head to heels.',
     'Place one dumbbell on the floor just outside one hand.',
     'Reach your other hand under your chest, grab the dumbbell and pull it along the floor to the other side.',
     'Keep your hips level and square to the floor. Do not let them rotate or rise, and keep the supporting arm straight.',
     'Place the dumbbell down, then reach back with the other hand and pull it across the other way. Each pull is one rep.'
   ], null, null),
  ('caltracker:copenhagen-plank', 'Copenhagen Plank', 'time', null, array['adductors'], array['abdominals', 'abductors'], 'other', 'strength',
   array[
     'Set a flat bench beside you. Lie on your side with your forearm on the floor and your elbow directly under your shoulder.',
     'Rest the inner side of your top foot and ankle on the bench with that leg straight. Let your bottom leg hang under the bench.',
     'Press your top leg into the bench and lift your hips until your body is one straight line from head to feet. Your bottom leg stays off the floor.',
     'Hold with your hips high and your top hand on your hip. Do not let your hips sag.',
     'Lower with control, then repeat on the other side.'
   ], 'side', 1),
  ('caltracker:hanging-oblique-raise', 'Hanging Oblique Raise', 'reps', null, array['abdominals'], array['forearms', 'lats'], 'body only', 'strength',
   array[
     'Hang from a bar with an overhand grip and straight arms, legs straight and together.',
     'Bend your knees and pull them up toward one side, lifting that hip toward your armpit.',
     'Pause at the top, then lower your legs with control back to the hang.',
     'Do not swing. Keep your torso still and your knees and feet together.',
     'Repeat to the same side for your reps, then switch sides.'
   ], 'side', null),
  ('caltracker:thread-the-needle', 'Thread the Needle', 'reps', null, array['middle back'], array['shoulders', 'lats'], 'body only', 'stretching',
   array[
     'Start on your hands and knees on a mat, with your hands under your shoulders and your knees under your hips.',
     'Lift one hand and slide it along the floor under your chest toward the other side, palm up.',
     'Let that shoulder and the side of your head rest on the mat as your upper back rotates. Keep your hips high over your knees.',
     'Hold for a breath or two, only as far as is comfortable.',
     'Press your hand into the floor and come back up slowly. Repeat on the other side.'
   ], 'side', null),
  ('caltracker:star-side-plank', 'Star Side Plank', 'time', null, array['abdominals'], array['shoulders', 'abductors'], 'body only', 'strength',
   array[
     'Lie on your side with your legs straight and stacked. Place your forearm on the floor with your elbow directly under your shoulder.',
     'Press through your forearm and the side of your bottom foot to lift your hips until your body is one straight line.',
     'Raise your top arm straight up toward the ceiling and lift your top leg high, so your body makes a star shape.',
     'Squeeze your core and hold, keeping your hips up and your leg in line with your body.',
     'Lower with control and repeat on the other side.'
   ], 'side', 1),
  ('caltracker:wall-ball', 'Wall Ball', 'weight_reps', null, array['quadriceps'], array['glutes', 'shoulders', 'triceps'], 'medicine ball', 'plyometrics',
   array[
     'Stand facing a wall, about an arm''s length plus a step away, with a target marked high on the wall. Hold a medicine ball at your chest with your elbows under it.',
     'Squat down with your chest up and your heels flat until your thighs are at least parallel to the floor.',
     'Drive up through your legs and, as you straighten, throw the ball up at the target with both arms.',
     'Catch the ball as it comes back and sink straight into the next squat, taking it back to your chest.',
     'Pick a ball you can control. Do not squat shallow or push with your arms before your legs have finished.'
   ], null, null),
  ('caltracker:rope-flow-figure-eight', 'Rope Flow Figure Eight', 'time', null, array['shoulders'], array['abdominals', 'forearms'], 'other', 'strength',
   array[
     'Stand with your feet shoulder-width apart and your knees soft. Hold one end of a flow rope in each hand, with your hands close together.',
     'Swing the rope in a big loop past one side of your body, letting your chest turn a little toward that side.',
     'Pass your hands across to the other side so the rope makes a loop there. The two loops together trace a figure eight.',
     'Let the turn come from your hips and ribs, with your arms guiding the rope. Do not force it.',
     'Start slow and keep it smooth. A few taps of the rope on your legs are normal while you learn the timing.'
   ], null, 1),
  ('caltracker:lizard-lunge-with-rotation', 'Lizard Lunge with Rotation', 'reps', null, array['quadriceps'], array['glutes', 'hamstrings', 'middle back'], 'body only', 'stretching',
   array[
     'Start in a deep lunge on a mat with one foot flat in front, your knee over your ankle and your back leg long behind you on its toes with the knee off the floor.',
     'Place both hands on the floor beside your front foot with your back long.',
     'Keep one hand pressed into the floor under your shoulder. Turn your chest open toward your front knee and reach your other arm straight up to the ceiling.',
     'Look at your raised hand. The twist comes from your upper back, not your lower back, and your hips stay down.',
     'Return your hand to the floor and repeat, then switch legs.'
   ], 'side', null),
  ('caltracker:standing-hip-shift-at-wall', 'Standing Hip Shift at Wall', 'reps', null, array['abductors'], array['glutes', 'adductors'], 'body only', 'stretching',
   array[
     'Stand sideways to a wall, one long step away from it, with your feet together. Place your forearm high on the wall and your other hand on your hip.',
     'Keep your legs straight and your feet in place. Push your hips sideways toward the wall so your body makes a gentle curve.',
     'Keep your shoulders and pelvis level and your head and chest above your feet. Do not lean your upper body away from the wall.',
     'Hold for a moment, then return to standing straight.',
     'Repeat for your reps, then turn around and do the other side.'
   ], 'side', null)
) as v (external_id, name, tracking_type, tracking_type_v2, primary_muscles, secondary_muscles, equipment, category, instructions, per_side, default_rows)
where not exists (
  select 1 from public.exercises x
  where x.external_id = v.external_id
     or (x.source = 'builtin' and x.workspace_id is null and lower(x.name) = lower(v.name)))
on conflict do nothing;
-- <<< library-11 rows
select is((select instructions::text from public.exercises where external_id = 'caltracker:wall-ball'), '{edited}', 'an existing row is never rewritten');

-- 3. A coach's own exercise with the same name stays untouched; a built-in with the same name is not doubled ---------------------
delete from public.exercises where external_id in ('caltracker:wall-ball', 'caltracker:fan-bike', 'caltracker:thread-the-needle');
insert into public.exercises (id, workspace_id, source, name, tracking_type, primary_muscles, instructions)
values ('00000000-0000-0000-0000-0000000011a1', :'ws_a', 'custom', 'Wall Ball', 'reps', array['chest'], array['my own steps']),
       ('00000000-0000-0000-0000-0000000011b2', :'ws_b', 'custom', 'Fan Bike', 'time', array['calves'], array['mine too']);
insert into public.exercises (id, source, external_id, name, tracking_type)
values ('00000000-0000-0000-0000-0000000011c3', 'builtin', 'Older_Thread', 'thread the needle', 'reps');
select md5(string_agg(id::text || name || tracking_type::text || primary_muscles::text || instructions::text, ',' order by id)) as coach_before
  from public.exercises where workspace_id is not null \gset
-- >>> library-11 rows (generated by scripts/exercise-pictures-library-11.ts; do not edit by hand)
insert into public.exercises
  (id, workspace_id, source, external_id, name, tracking_type, tracking_type_v2, primary_muscles, secondary_muscles, equipment, category,
   instructions, image_paths, per_side, default_rows)
select gen_random_uuid(), null, 'builtin', v.external_id, v.name, v.tracking_type::public.tracking_type, v.tracking_type_v2::public.tracking_type,
  v.primary_muscles, v.secondary_muscles, v.equipment, v.category, v.instructions, array[]::text[], v.per_side, v.default_rows::smallint
from (values
  ('caltracker:incline-treadmill-walk', 'Incline Treadmill Walk', 'distance', 'cardio_incline', array['glutes'], array['hamstrings', 'calves', 'quadriceps'], 'machine', 'cardio',
   array[
     'Step onto the treadmill and start at a slow walking speed, then raise the incline to a setting you can hold comfortably. Start low, around 1 to 2 percent, and build up over several sessions.',
     'Walk tall with your chest up and your hips under your shoulders. Do not lean forward from the waist.',
     'Let your arms swing naturally and keep your hands off the rails. Use a light touch for balance only if you need it.',
     'Take full steps, pressing through the whole foot so your glutes and hamstrings do the work of climbing.',
     'Change only one thing at a time (incline, speed or time). You should be able to talk but not sing.'
   ], null, 1),
  ('caltracker:fan-bike', 'Fan Bike', 'distance', 'cardio_level', array['quadriceps'], array['glutes', 'hamstrings', 'calves', 'shoulders'], 'machine', 'cardio',
   array[
     'Set the seat so your knee has a slight bend with the pedal at its lowest point, and sit tall with your feet in the pedals.',
     'Take a handle in each hand. The handles move back and forth and drive the fan together with the pedals.',
     'Start pedaling and push and pull the handles in rhythm with your legs. The faster you go, the harder the fan resists.',
     'Keep your back long and your shoulders relaxed. You can work in steady rounds or in short hard efforts with rest between.',
     'Finish with a few minutes of slow pedaling to bring your breathing down.'
   ], null, 1),
  ('caltracker:plank-pull-through', 'Plank Pull Through', 'weight_reps', null, array['abdominals'], array['shoulders', 'lats', 'glutes'], 'dumbbell', 'strength',
   array[
     'Get into a high plank with your hands under your shoulders and your feet a little wider than your hips. Your body is one straight line from head to heels.',
     'Place one dumbbell on the floor just outside one hand.',
     'Reach your other hand under your chest, grab the dumbbell and pull it along the floor to the other side.',
     'Keep your hips level and square to the floor. Do not let them rotate or rise, and keep the supporting arm straight.',
     'Place the dumbbell down, then reach back with the other hand and pull it across the other way. Each pull is one rep.'
   ], null, null),
  ('caltracker:copenhagen-plank', 'Copenhagen Plank', 'time', null, array['adductors'], array['abdominals', 'abductors'], 'other', 'strength',
   array[
     'Set a flat bench beside you. Lie on your side with your forearm on the floor and your elbow directly under your shoulder.',
     'Rest the inner side of your top foot and ankle on the bench with that leg straight. Let your bottom leg hang under the bench.',
     'Press your top leg into the bench and lift your hips until your body is one straight line from head to feet. Your bottom leg stays off the floor.',
     'Hold with your hips high and your top hand on your hip. Do not let your hips sag.',
     'Lower with control, then repeat on the other side.'
   ], 'side', 1),
  ('caltracker:hanging-oblique-raise', 'Hanging Oblique Raise', 'reps', null, array['abdominals'], array['forearms', 'lats'], 'body only', 'strength',
   array[
     'Hang from a bar with an overhand grip and straight arms, legs straight and together.',
     'Bend your knees and pull them up toward one side, lifting that hip toward your armpit.',
     'Pause at the top, then lower your legs with control back to the hang.',
     'Do not swing. Keep your torso still and your knees and feet together.',
     'Repeat to the same side for your reps, then switch sides.'
   ], 'side', null),
  ('caltracker:thread-the-needle', 'Thread the Needle', 'reps', null, array['middle back'], array['shoulders', 'lats'], 'body only', 'stretching',
   array[
     'Start on your hands and knees on a mat, with your hands under your shoulders and your knees under your hips.',
     'Lift one hand and slide it along the floor under your chest toward the other side, palm up.',
     'Let that shoulder and the side of your head rest on the mat as your upper back rotates. Keep your hips high over your knees.',
     'Hold for a breath or two, only as far as is comfortable.',
     'Press your hand into the floor and come back up slowly. Repeat on the other side.'
   ], 'side', null),
  ('caltracker:star-side-plank', 'Star Side Plank', 'time', null, array['abdominals'], array['shoulders', 'abductors'], 'body only', 'strength',
   array[
     'Lie on your side with your legs straight and stacked. Place your forearm on the floor with your elbow directly under your shoulder.',
     'Press through your forearm and the side of your bottom foot to lift your hips until your body is one straight line.',
     'Raise your top arm straight up toward the ceiling and lift your top leg high, so your body makes a star shape.',
     'Squeeze your core and hold, keeping your hips up and your leg in line with your body.',
     'Lower with control and repeat on the other side.'
   ], 'side', 1),
  ('caltracker:wall-ball', 'Wall Ball', 'weight_reps', null, array['quadriceps'], array['glutes', 'shoulders', 'triceps'], 'medicine ball', 'plyometrics',
   array[
     'Stand facing a wall, about an arm''s length plus a step away, with a target marked high on the wall. Hold a medicine ball at your chest with your elbows under it.',
     'Squat down with your chest up and your heels flat until your thighs are at least parallel to the floor.',
     'Drive up through your legs and, as you straighten, throw the ball up at the target with both arms.',
     'Catch the ball as it comes back and sink straight into the next squat, taking it back to your chest.',
     'Pick a ball you can control. Do not squat shallow or push with your arms before your legs have finished.'
   ], null, null),
  ('caltracker:rope-flow-figure-eight', 'Rope Flow Figure Eight', 'time', null, array['shoulders'], array['abdominals', 'forearms'], 'other', 'strength',
   array[
     'Stand with your feet shoulder-width apart and your knees soft. Hold one end of a flow rope in each hand, with your hands close together.',
     'Swing the rope in a big loop past one side of your body, letting your chest turn a little toward that side.',
     'Pass your hands across to the other side so the rope makes a loop there. The two loops together trace a figure eight.',
     'Let the turn come from your hips and ribs, with your arms guiding the rope. Do not force it.',
     'Start slow and keep it smooth. A few taps of the rope on your legs are normal while you learn the timing.'
   ], null, 1),
  ('caltracker:lizard-lunge-with-rotation', 'Lizard Lunge with Rotation', 'reps', null, array['quadriceps'], array['glutes', 'hamstrings', 'middle back'], 'body only', 'stretching',
   array[
     'Start in a deep lunge on a mat with one foot flat in front, your knee over your ankle and your back leg long behind you on its toes with the knee off the floor.',
     'Place both hands on the floor beside your front foot with your back long.',
     'Keep one hand pressed into the floor under your shoulder. Turn your chest open toward your front knee and reach your other arm straight up to the ceiling.',
     'Look at your raised hand. The twist comes from your upper back, not your lower back, and your hips stay down.',
     'Return your hand to the floor and repeat, then switch legs.'
   ], 'side', null),
  ('caltracker:standing-hip-shift-at-wall', 'Standing Hip Shift at Wall', 'reps', null, array['abductors'], array['glutes', 'adductors'], 'body only', 'stretching',
   array[
     'Stand sideways to a wall, one long step away from it, with your feet together. Place your forearm high on the wall and your other hand on your hip.',
     'Keep your legs straight and your feet in place. Push your hips sideways toward the wall so your body makes a gentle curve.',
     'Keep your shoulders and pelvis level and your head and chest above your feet. Do not lean your upper body away from the wall.',
     'Hold for a moment, then return to standing straight.',
     'Repeat for your reps, then turn around and do the other side.'
   ], 'side', null)
) as v (external_id, name, tracking_type, tracking_type_v2, primary_muscles, secondary_muscles, equipment, category, instructions, per_side, default_rows)
where not exists (
  select 1 from public.exercises x
  where x.external_id = v.external_id
     or (x.source = 'builtin' and x.workspace_id is null and lower(x.name) = lower(v.name)))
on conflict do nothing;
-- <<< library-11 rows
select is((select count(*)::int from public.exercises where external_id = 'caltracker:wall-ball' and workspace_id is null), 1, 'the built-in Wall Ball is added next to the coach''s own');
select is((select count(*)::int from public.exercises where external_id = 'caltracker:fan-bike' and workspace_id is null), 1, 'the built-in Fan Bike is added next to another coach''s own');
select is((select md5(string_agg(id::text || name || tracking_type::text || primary_muscles::text || instructions::text, ',' order by id)) from public.exercises where workspace_id is not null), :'coach_before', 'both coaches'' own exercises are exactly as they were');
select is((select count(*)::int from public.exercises where lower(name) = 'thread the needle' and source = 'builtin'), 1, 'a built-in with the same name already there is not doubled');
select is((select count(*)::int from public.exercises where external_id = 'caltracker:thread-the-needle'), 0, 'so the new row is not added');
select is((select external_id from public.exercises where id = '00000000-0000-0000-0000-0000000011c3'), 'Older_Thread', 'and the existing one keeps its id and external_id');
delete from public.exercises where id = '00000000-0000-0000-0000-0000000011c3';
-- >>> library-11 rows (generated by scripts/exercise-pictures-library-11.ts; do not edit by hand)
insert into public.exercises
  (id, workspace_id, source, external_id, name, tracking_type, tracking_type_v2, primary_muscles, secondary_muscles, equipment, category,
   instructions, image_paths, per_side, default_rows)
select gen_random_uuid(), null, 'builtin', v.external_id, v.name, v.tracking_type::public.tracking_type, v.tracking_type_v2::public.tracking_type,
  v.primary_muscles, v.secondary_muscles, v.equipment, v.category, v.instructions, array[]::text[], v.per_side, v.default_rows::smallint
from (values
  ('caltracker:incline-treadmill-walk', 'Incline Treadmill Walk', 'distance', 'cardio_incline', array['glutes'], array['hamstrings', 'calves', 'quadriceps'], 'machine', 'cardio',
   array[
     'Step onto the treadmill and start at a slow walking speed, then raise the incline to a setting you can hold comfortably. Start low, around 1 to 2 percent, and build up over several sessions.',
     'Walk tall with your chest up and your hips under your shoulders. Do not lean forward from the waist.',
     'Let your arms swing naturally and keep your hands off the rails. Use a light touch for balance only if you need it.',
     'Take full steps, pressing through the whole foot so your glutes and hamstrings do the work of climbing.',
     'Change only one thing at a time (incline, speed or time). You should be able to talk but not sing.'
   ], null, 1),
  ('caltracker:fan-bike', 'Fan Bike', 'distance', 'cardio_level', array['quadriceps'], array['glutes', 'hamstrings', 'calves', 'shoulders'], 'machine', 'cardio',
   array[
     'Set the seat so your knee has a slight bend with the pedal at its lowest point, and sit tall with your feet in the pedals.',
     'Take a handle in each hand. The handles move back and forth and drive the fan together with the pedals.',
     'Start pedaling and push and pull the handles in rhythm with your legs. The faster you go, the harder the fan resists.',
     'Keep your back long and your shoulders relaxed. You can work in steady rounds or in short hard efforts with rest between.',
     'Finish with a few minutes of slow pedaling to bring your breathing down.'
   ], null, 1),
  ('caltracker:plank-pull-through', 'Plank Pull Through', 'weight_reps', null, array['abdominals'], array['shoulders', 'lats', 'glutes'], 'dumbbell', 'strength',
   array[
     'Get into a high plank with your hands under your shoulders and your feet a little wider than your hips. Your body is one straight line from head to heels.',
     'Place one dumbbell on the floor just outside one hand.',
     'Reach your other hand under your chest, grab the dumbbell and pull it along the floor to the other side.',
     'Keep your hips level and square to the floor. Do not let them rotate or rise, and keep the supporting arm straight.',
     'Place the dumbbell down, then reach back with the other hand and pull it across the other way. Each pull is one rep.'
   ], null, null),
  ('caltracker:copenhagen-plank', 'Copenhagen Plank', 'time', null, array['adductors'], array['abdominals', 'abductors'], 'other', 'strength',
   array[
     'Set a flat bench beside you. Lie on your side with your forearm on the floor and your elbow directly under your shoulder.',
     'Rest the inner side of your top foot and ankle on the bench with that leg straight. Let your bottom leg hang under the bench.',
     'Press your top leg into the bench and lift your hips until your body is one straight line from head to feet. Your bottom leg stays off the floor.',
     'Hold with your hips high and your top hand on your hip. Do not let your hips sag.',
     'Lower with control, then repeat on the other side.'
   ], 'side', 1),
  ('caltracker:hanging-oblique-raise', 'Hanging Oblique Raise', 'reps', null, array['abdominals'], array['forearms', 'lats'], 'body only', 'strength',
   array[
     'Hang from a bar with an overhand grip and straight arms, legs straight and together.',
     'Bend your knees and pull them up toward one side, lifting that hip toward your armpit.',
     'Pause at the top, then lower your legs with control back to the hang.',
     'Do not swing. Keep your torso still and your knees and feet together.',
     'Repeat to the same side for your reps, then switch sides.'
   ], 'side', null),
  ('caltracker:thread-the-needle', 'Thread the Needle', 'reps', null, array['middle back'], array['shoulders', 'lats'], 'body only', 'stretching',
   array[
     'Start on your hands and knees on a mat, with your hands under your shoulders and your knees under your hips.',
     'Lift one hand and slide it along the floor under your chest toward the other side, palm up.',
     'Let that shoulder and the side of your head rest on the mat as your upper back rotates. Keep your hips high over your knees.',
     'Hold for a breath or two, only as far as is comfortable.',
     'Press your hand into the floor and come back up slowly. Repeat on the other side.'
   ], 'side', null),
  ('caltracker:star-side-plank', 'Star Side Plank', 'time', null, array['abdominals'], array['shoulders', 'abductors'], 'body only', 'strength',
   array[
     'Lie on your side with your legs straight and stacked. Place your forearm on the floor with your elbow directly under your shoulder.',
     'Press through your forearm and the side of your bottom foot to lift your hips until your body is one straight line.',
     'Raise your top arm straight up toward the ceiling and lift your top leg high, so your body makes a star shape.',
     'Squeeze your core and hold, keeping your hips up and your leg in line with your body.',
     'Lower with control and repeat on the other side.'
   ], 'side', 1),
  ('caltracker:wall-ball', 'Wall Ball', 'weight_reps', null, array['quadriceps'], array['glutes', 'shoulders', 'triceps'], 'medicine ball', 'plyometrics',
   array[
     'Stand facing a wall, about an arm''s length plus a step away, with a target marked high on the wall. Hold a medicine ball at your chest with your elbows under it.',
     'Squat down with your chest up and your heels flat until your thighs are at least parallel to the floor.',
     'Drive up through your legs and, as you straighten, throw the ball up at the target with both arms.',
     'Catch the ball as it comes back and sink straight into the next squat, taking it back to your chest.',
     'Pick a ball you can control. Do not squat shallow or push with your arms before your legs have finished.'
   ], null, null),
  ('caltracker:rope-flow-figure-eight', 'Rope Flow Figure Eight', 'time', null, array['shoulders'], array['abdominals', 'forearms'], 'other', 'strength',
   array[
     'Stand with your feet shoulder-width apart and your knees soft. Hold one end of a flow rope in each hand, with your hands close together.',
     'Swing the rope in a big loop past one side of your body, letting your chest turn a little toward that side.',
     'Pass your hands across to the other side so the rope makes a loop there. The two loops together trace a figure eight.',
     'Let the turn come from your hips and ribs, with your arms guiding the rope. Do not force it.',
     'Start slow and keep it smooth. A few taps of the rope on your legs are normal while you learn the timing.'
   ], null, 1),
  ('caltracker:lizard-lunge-with-rotation', 'Lizard Lunge with Rotation', 'reps', null, array['quadriceps'], array['glutes', 'hamstrings', 'middle back'], 'body only', 'stretching',
   array[
     'Start in a deep lunge on a mat with one foot flat in front, your knee over your ankle and your back leg long behind you on its toes with the knee off the floor.',
     'Place both hands on the floor beside your front foot with your back long.',
     'Keep one hand pressed into the floor under your shoulder. Turn your chest open toward your front knee and reach your other arm straight up to the ceiling.',
     'Look at your raised hand. The twist comes from your upper back, not your lower back, and your hips stay down.',
     'Return your hand to the floor and repeat, then switch legs.'
   ], 'side', null),
  ('caltracker:standing-hip-shift-at-wall', 'Standing Hip Shift at Wall', 'reps', null, array['abductors'], array['glutes', 'adductors'], 'body only', 'stretching',
   array[
     'Stand sideways to a wall, one long step away from it, with your feet together. Place your forearm high on the wall and your other hand on your hip.',
     'Keep your legs straight and your feet in place. Push your hips sideways toward the wall so your body makes a gentle curve.',
     'Keep your shoulders and pelvis level and your head and chest above your feet. Do not lean your upper body away from the wall.',
     'Hold for a moment, then return to standing straight.',
     'Repeat for your reps, then turn around and do the other side.'
   ], 'side', null)
) as v (external_id, name, tracking_type, tracking_type_v2, primary_muscles, secondary_muscles, equipment, category, instructions, per_side, default_rows)
where not exists (
  select 1 from public.exercises x
  where x.external_id = v.external_id
     or (x.source = 'builtin' and x.workspace_id is null and lower(x.name) = lower(v.name)))
on conflict do nothing;
-- <<< library-11 rows
select is((select count(*)::int from public.exercises where external_id = 'caltracker:thread-the-needle'), 1, 'once the name is free it is added');

-- 4. Who can see and change them (no policy or grant change) -----------------------------------------------------------------------
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.exercises where external_id in ('caltracker:wall-ball', 'caltracker:fan-bike')), 2, 'coach A sees the two built-ins');
select is((select count(*)::int from public.exercises where name = 'Fan Bike' and workspace_id = :'ws_b'), 0, 'coach A cannot see coach B''s own Fan Bike');
select is((select count(*)::int from public.exercises where name = 'Wall Ball'), 2, 'coach A sees the built-in and its own Wall Ball');
update public.exercises set name = 'Hacked', instructions = array['x'] where external_id = 'caltracker:wall-ball';
delete from public.exercises where external_id = 'caltracker:fan-bike';
reset role;
select is((select name from public.exercises where external_id = 'caltracker:wall-ball'), 'Wall Ball', 'a coach cannot rename a built-in');
select is((select count(*)::int from public.exercises where external_id = 'caltracker:fan-bike'), 1, 'a coach cannot delete a built-in');
select tests.act_as(:'a1');
select is((select count(*)::int from public.exercises where external_id = 'caltracker:wall-ball'), 1, 'a client of workspace A sees the built-in');
select is((select count(*)::int from public.exercises where id = '00000000-0000-0000-0000-0000000011b2'), 0, 'and not coach B''s own exercise');
update public.exercises set name = 'Hacked' where external_id = 'caltracker:wall-ball';
reset role;
select is((select name from public.exercises where external_id = 'caltracker:wall-ball'), 'Wall Ball', 'a client cannot rename a built-in');
select tests.act_as_anon();
select throws_ok($$select * from public.exercises where external_id = 'caltracker:wall-ball'$$, '42501', null, 'anon cannot read exercises');
reset role;

-- 5. Pictures: upload check, skips and undo work as for the waves --------------------------------------------------------------------
-- Wall Ball (two pictures) gets all four files; Copenhagen Plank (one picture) misses its thumbnail.
insert into storage.objects (bucket_id, name)
select 'exercise-images', p from private.exercise_image_waves w, unnest(w.paths) p where w.wave = 'library-11' and w.external_id = 'caltracker:wall-ball'
union select 'exercise-images', regexp_replace(p, '\.webp$', '-thumb.webp') from private.exercise_image_waves w, unnest(w.paths) p where w.wave = 'library-11' and w.external_id = 'caltracker:wall-ball'
union select 'exercise-images', p from private.exercise_image_waves w, unnest(w.paths) p where w.wave = 'library-11' and w.external_id = 'caltracker:copenhagen-plank';
create temp table run1 on commit drop as select * from private.apply_exercise_image_wave('library-11');
select is((select outcome from run1 where external_id = 'caltracker:wall-ball'), 'set', 'the wave sets Wall Ball once its files are there');
select is((select cardinality(image_paths) from public.exercises where external_id = 'caltracker:wall-ball'), 2, 'with its two pictures');
select is((select outcome from run1 where external_id = 'caltracker:copenhagen-plank'), 'skipped', 'Copenhagen Plank, with a thumbnail missing, is skipped');
select ok((select reason like 'file missing in the bucket: %-thumb.webp' from run1 where external_id = 'caltracker:copenhagen-plank'), 'and the reason names the missing file');
select is((select count(*)::int from private.exercise_image_skips where wave = 'library-11'), 10, 'the other 10 stay recorded as skipped');
select is((select count(*)::int from private.apply_exercise_image_wave('library-11') where outcome = 'unchanged'), 1, 'a rerun reports Wall Ball as unchanged');
select is((select count(*)::int from private.exercise_image_history where wave = 'library-11'), 1, 'one history row');
select is((select count(*)::int from public.exercises where workspace_id is not null and image_paths <> '{}'), 0, 'no coach exercise got a picture');
select is((select count(*)::int from private.undo_exercise_image_wave('library-11') where outcome = 'restored'), 1, 'undo restores Wall Ball');
select is((select cardinality(image_paths) from public.exercises where external_id = 'caltracker:wall-ball'), 0, 'to no pictures');
select * from finish();
rollback;
