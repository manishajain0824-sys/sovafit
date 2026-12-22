begin;
select plan(5);

-- Rows exist in the seed only after the import; make sure the five exist empty so the migration's effect is testable.
insert into public.exercises (workspace_id, source, external_id, name, tracking_type)
select null, 'builtin', x, replace(x, '_', ' '), 'reps' from unnest(array['Iron_Cross', 'One-Arm_Kettlebell_Swings', 'Push_Press', 'Side_Bridge', 'Side_Jackknife']) x
on conflict (external_id) do update set instructions = '{}', youtube_url = null;

-- The migration's update (same statement as supabase/migrations/20261222400000_exercise_missing_descriptions.sql)
update public.exercises e set instructions = v.instructions, youtube_url = coalesce(e.youtube_url, v.youtube_url)
from (values
  ('Iron_Cross', array[
      'Stand tall with feet shoulder-width apart, a light dumbbell in each hand, arms down at your sides, palms facing in.',
      'Brace your core and keep your chest up and shoulders back.',
      'Raise both arms out to the sides, slowly and with control, until they reach shoulder height and form a cross.',
      'Pause briefly, then lower the dumbbells back to your sides over 2-3 seconds.',
      'Keep the weight light and avoid shrugging or swinging the body.'
    ], 'https://www.youtube.com/watch?v=X3pqrs0PHyI'::public.youtube_url),
  ('One-Arm_Kettlebell_Swings', array[
      'Stand with feet slightly wider than shoulder-width, a kettlebell on the floor in front of you. Hinge at the hips and grip it with one hand.',
      'Hike the bell back between your legs, keeping your back flat and your free arm out for balance.',
      'Drive your hips forward powerfully so the kettlebell swings up to about chest height. Your arm guides it; the hips do the work.',
      'Let the bell fall back between your legs while hinging at the hips again, keeping your core braced so your torso does not twist.',
      'Complete all reps on one side, then switch hands.'
    ], 'https://www.youtube.com/watch?v=r777bo9KuY4'::public.youtube_url),
  ('Push_Press', array[
      'Hold a barbell at your collarbone and front shoulders, hands just outside shoulder-width, elbows slightly forward, feet shoulder-width apart.',
      'Dip by bending your knees a few inches while keeping your torso upright.',
      'Drive up explosively through your legs and press the bar overhead in one movement until your arms lock out.',
      'Finish with the bar over your mid-foot, head through, core braced.',
      'Lower the bar back to your shoulders under control, absorbing the weight with a slight knee bend.'
    ], 'https://www.youtube.com/watch?v=HKx22sWywxc'::public.youtube_url),
  ('Side_Bridge', array[
      'Lie on your side with your legs straight and stacked, and your elbow directly under your shoulder, forearm on the floor.',
      'Brace your core and lift your hips so your body forms a straight line from head to feet.',
      'Keep your hips from sagging or rotating, and breathe steadily.',
      'Hold for the planned time, then lower your hips slowly.',
      'Repeat on the other side.'
    ], 'https://www.youtube.com/watch?v=r7WmLNj-e24'::public.youtube_url),
  ('Side_Jackknife', array[
      'Lie on your side with your legs straight and stacked and your bottom arm extended along the floor. Place your top hand behind your head.',
      'Brace your core, then lift your top leg and upper body toward each other at the same time, as if folding sideways.',
      'Squeeze your side abs at the top and keep the movement controlled.',
      'Lower back to the start without letting your legs or shoulders rest.',
      'Complete all reps, then switch sides.'
    ], 'https://www.youtube.com/watch?v=xgwQZO3FhyE'::public.youtube_url)
) as v(external_id, instructions, youtube_url)
where e.source = 'builtin' and e.workspace_id is null and e.external_id = v.external_id
  and coalesce(cardinality(e.instructions), 0) = 0;

select is((select count(*)::int from public.exercises where external_id in ('Iron_Cross', 'One-Arm_Kettlebell_Swings', 'Push_Press', 'Side_Bridge', 'Side_Jackknife') and cardinality(instructions) >= 4), 5,
  'all five now have at least 4 instruction steps');
select is((select count(*)::int from public.exercises where external_id in ('Iron_Cross', 'One-Arm_Kettlebell_Swings', 'Push_Press', 'Side_Bridge', 'Side_Jackknife') and youtube_url like 'https://www.youtube.com/watch?v=%'), 5,
  'all five have a YouTube link');

-- Never overwrites: a row that already has instructions and a link keeps them
update public.exercises set instructions = array['custom step'], youtube_url = 'https://youtu.be/abc' where external_id = 'Push_Press';
update public.exercises e set instructions = v.instructions, youtube_url = coalesce(e.youtube_url, v.youtube_url)
from (values
  ('Iron_Cross', array[
      'Stand tall with feet shoulder-width apart, a light dumbbell in each hand, arms down at your sides, palms facing in.',
      'Brace your core and keep your chest up and shoulders back.',
      'Raise both arms out to the sides, slowly and with control, until they reach shoulder height and form a cross.',
      'Pause briefly, then lower the dumbbells back to your sides over 2-3 seconds.',
      'Keep the weight light and avoid shrugging or swinging the body.'
    ], 'https://www.youtube.com/watch?v=X3pqrs0PHyI'::public.youtube_url),
  ('One-Arm_Kettlebell_Swings', array[
      'Stand with feet slightly wider than shoulder-width, a kettlebell on the floor in front of you. Hinge at the hips and grip it with one hand.',
      'Hike the bell back between your legs, keeping your back flat and your free arm out for balance.',
      'Drive your hips forward powerfully so the kettlebell swings up to about chest height. Your arm guides it; the hips do the work.',
      'Let the bell fall back between your legs while hinging at the hips again, keeping your core braced so your torso does not twist.',
      'Complete all reps on one side, then switch hands.'
    ], 'https://www.youtube.com/watch?v=r777bo9KuY4'::public.youtube_url),
  ('Push_Press', array[
      'Hold a barbell at your collarbone and front shoulders, hands just outside shoulder-width, elbows slightly forward, feet shoulder-width apart.',
      'Dip by bending your knees a few inches while keeping your torso upright.',
      'Drive up explosively through your legs and press the bar overhead in one movement until your arms lock out.',
      'Finish with the bar over your mid-foot, head through, core braced.',
      'Lower the bar back to your shoulders under control, absorbing the weight with a slight knee bend.'
    ], 'https://www.youtube.com/watch?v=HKx22sWywxc'::public.youtube_url),
  ('Side_Bridge', array[
      'Lie on your side with your legs straight and stacked, and your elbow directly under your shoulder, forearm on the floor.',
      'Brace your core and lift your hips so your body forms a straight line from head to feet.',
      'Keep your hips from sagging or rotating, and breathe steadily.',
      'Hold for the planned time, then lower your hips slowly.',
      'Repeat on the other side.'
    ], 'https://www.youtube.com/watch?v=r7WmLNj-e24'::public.youtube_url),
  ('Side_Jackknife', array[
      'Lie on your side with your legs straight and stacked and your bottom arm extended along the floor. Place your top hand behind your head.',
      'Brace your core, then lift your top leg and upper body toward each other at the same time, as if folding sideways.',
      'Squeeze your side abs at the top and keep the movement controlled.',
      'Lower back to the start without letting your legs or shoulders rest.',
      'Complete all reps, then switch sides.'
    ], 'https://www.youtube.com/watch?v=xgwQZO3FhyE'::public.youtube_url)
) as v(external_id, instructions, youtube_url)
where e.source = 'builtin' and e.workspace_id is null and e.external_id = v.external_id
  and coalesce(cardinality(e.instructions), 0) = 0;
select is((select instructions from public.exercises where external_id = 'Push_Press'), array['custom step'], 'existing instructions are kept');
select is((select youtube_url::text from public.exercises where external_id = 'Push_Press'), 'https://youtu.be/abc', 'existing link is kept');
select is((select count(*)::int from public.exercises where external_id in ('Iron_Cross', 'One-Arm_Kettlebell_Swings', 'Push_Press', 'Side_Bridge', 'Side_Jackknife') and workspace_id is null and source = 'builtin'), 5, 'still shared built-ins');

select * from finish();
rollback;
