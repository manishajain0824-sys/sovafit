begin;
select plan(4);

-- The two built-ins added straight to production on 30 Nov 2026 are in every database (20261130700000).
select is(
  (select id::text from public.exercises where source = 'builtin' and external_id = 'Decline_Cable_Fly'),
  '3ce7d993-c8f0-4dab-b122-917ecfe95e7e', 'Decline Cable Fly is built in, with its production id');
select is(
  (select tracking_type::text || ' ' || equipment || ' ' || array_to_string(primary_muscles, ',')
   from public.exercises where source = 'builtin' and external_id = 'Dumbbell_Skull_Crusher'),
  'weight_reps dumbbell triceps', 'Dumbbell Skull Crusher is built in: weight and reps, dumbbell, triceps');
select is(
  (select count(*)::int from public.exercises where external_id in ('Decline_Cable_Fly', 'Dumbbell_Skull_Crusher')
     and workspace_id is null and array_length(instructions, 1) = 4),
  2, 'both are shared (no workspace) and have their four steps');

-- Every coach sees them in the shared library.
select tests.create_user('coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_workspace('Workspace A', :'coach_a') as ws_a \gset
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.exercises where name in ('Decline Cable Fly', 'Dumbbell Skull Crusher')), 2,
  'a coach sees both');
reset role;

select * from finish();
rollback;
