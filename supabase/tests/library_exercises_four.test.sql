-- Migration 20261228250000: 4 new built-in exercises, no pictures. Add-only: every other exercise, and coaches' own exercises, stay as they were.
begin;
select plan(26);

select tests.create_user('coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_workspace('Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');

-- 1. What the migration added
select is((select count(*)::int from public.exercises where external_id in ('caltracker:torso-rotation-machine', 'caltracker:lateral-raise-machine', 'caltracker:dragon-flag', 'caltracker:barbell-single-leg-romanian-deadlift') and source = 'builtin' and workspace_id is null), 4, 'all 4 are shared built-in exercises (no workspace)');
select is((select string_agg(name, ', ' order by name) from public.exercises where external_id in ('caltracker:torso-rotation-machine', 'caltracker:lateral-raise-machine', 'caltracker:dragon-flag', 'caltracker:barbell-single-leg-romanian-deadlift')),
  'Barbell Single-Leg Romanian Deadlift, Dragon Flag, Lateral Raise Machine, Torso Rotation Machine', 'with our names');
select is((select tracking_type::text || ' ' || equipment || ' ' || category || ' ' || array_to_string(primary_muscles, ',') || ' ' || coalesce(per_side, '-') from public.exercises where external_id = 'caltracker:torso-rotation-machine'),
  'weight_reps machine strength abdominals side', 'Torso Rotation Machine tracks weight and reps, per side');
select is((select tracking_type::text || ' ' || equipment || ' ' || array_to_string(primary_muscles, ',') || ' ' || coalesce(per_side, '-') from public.exercises where external_id = 'caltracker:lateral-raise-machine'),
  'weight_reps machine shoulders -', 'Lateral Raise Machine tracks weight and reps');
select is((select tracking_type::text || ' ' || equipment || ' ' || array_to_string(primary_muscles, ',') || ' ' || coalesce(per_side, '-') from public.exercises where external_id = 'caltracker:dragon-flag'),
  'reps body only abdominals -', 'Dragon Flag is bodyweight reps');
select is((select tracking_type::text || ' ' || equipment || ' ' || array_to_string(primary_muscles, ',') || ' ' || coalesce(per_side, '-') from public.exercises where external_id = 'caltracker:barbell-single-leg-romanian-deadlift'),
  'weight_reps barbell hamstrings -', 'the barbell single-leg RDL reads like our dumbbell one (not per side)');
select is((select count(*)::int from public.exercises where external_id in ('caltracker:torso-rotation-machine', 'caltracker:lateral-raise-machine', 'caltracker:dragon-flag', 'caltracker:barbell-single-leg-romanian-deadlift') and per_side is not null), 1, 'only the torso rotation machine is per side');
select is((select min(cardinality(instructions)) >= 5 from public.exercises where external_id in ('caltracker:torso-rotation-machine', 'caltracker:lateral-raise-machine', 'caltracker:dragon-flag', 'caltracker:barbell-single-leg-romanian-deadlift')), true, 'each has its how-to steps');
select is((select instructions[2] like '%never on your neck%' from public.exercises where external_id = 'caltracker:dragon-flag'), true, 'the dragon flag keeps the weight off the neck');
select is((select count(*)::int from public.exercises where external_id in ('caltracker:torso-rotation-machine', 'caltracker:lateral-raise-machine', 'caltracker:dragon-flag', 'caltracker:barbell-single-leg-romanian-deadlift') and cardinality(image_paths) = 0), 4, 'no pictures');

-- 2. Add-only and safe to run twice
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
select is((select instructions from public.exercises where external_id = 'caltracker:dragon-flag'), array['edited'], 'an edited row is left as it is');

-- 3. A coach's own exercise with the same name stays untouched; a built-in with the same name is not doubled
delete from public.exercises where external_id in ('caltracker:dragon-flag', 'caltracker:lateral-raise-machine', 'caltracker:torso-rotation-machine');
insert into public.exercises (id, workspace_id, source, name, tracking_type, primary_muscles, instructions)
values ('00000000-0000-0000-0000-0000000041a1', :'ws_a', 'custom', 'Dragon Flag', 'reps', array['chest'], array['my own steps']),
       ('00000000-0000-0000-0000-0000000041b2', :'ws_b', 'custom', 'Lateral Raise Machine', 'time', array['calves'], array['mine too']);
insert into public.exercises (id, source, external_id, name, tracking_type)
values ('00000000-0000-0000-0000-0000000041c3', 'builtin', 'Older_Torso', 'torso rotation machine', 'reps');
select md5(string_agg(id::text || name || tracking_type::text || primary_muscles::text || instructions::text, ',' order by id)) as coach_before
  from public.exercises where workspace_id is not null \gset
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
select is((select md5(string_agg(id::text || name || tracking_type::text || primary_muscles::text || instructions::text, ',' order by id)) from public.exercises where workspace_id is not null), :'coach_before', 'coaches'' own exercises are untouched');
select is((select count(*)::int from public.exercises where lower(name) = 'dragon flag' and workspace_id is null), 1, 'a built-in Dragon Flag is added next to the coach''s own');
select is((select count(*)::int from public.exercises where external_id = 'caltracker:torso-rotation-machine'), 0, 'a built-in with the same name (other id) blocks a second one');
select is((select count(*)::int from public.exercises where lower(name) = 'torso rotation machine' and source = 'builtin'), 1, 'one built-in Torso Rotation Machine');

-- 4. Who can see and change them (no policy or grant change)
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.exercises where external_id in ('caltracker:dragon-flag', 'caltracker:lateral-raise-machine')), 2, 'coach A sees the two built-ins');
select is((select count(*)::int from public.exercises where name = 'Lateral Raise Machine' and workspace_id = :'ws_b'), 0, 'coach A cannot see coach B''s own Lateral Raise Machine');
select is((select count(*)::int from public.exercises where name = 'Dragon Flag'), 2, 'coach A sees the built-in and its own Dragon Flag');
update public.exercises set name = 'Hacked', instructions = array['x'] where external_id = 'caltracker:dragon-flag';
delete from public.exercises where external_id = 'caltracker:dragon-flag';
reset role;
select is((select name from public.exercises where external_id = 'caltracker:dragon-flag'), 'Dragon Flag', 'a coach cannot rename or delete a built-in');
select tests.act_as(:'a1');
select is((select count(*)::int from public.exercises where external_id = 'caltracker:dragon-flag'), 1, 'a client of workspace A sees the built-in');
select is((select count(*)::int from public.exercises where id = '00000000-0000-0000-0000-0000000041b2'), 0, 'and not coach B''s own exercise');
update public.exercises set name = 'Hacked' where external_id = 'caltracker:dragon-flag';
reset role;
select is((select name from public.exercises where external_id = 'caltracker:dragon-flag'), 'Dragon Flag', 'a client cannot rename a built-in');
select tests.act_as_anon();
select throws_ok($$select * from public.exercises where external_id = 'caltracker:dragon-flag'$$, '42501', null, 'anon cannot read exercises');
reset role;

select * from finish();
rollback;
