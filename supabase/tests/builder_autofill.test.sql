begin;
select plan(21);

-- Builder auto-fill and Client picks (20261123002000): workout_sets.auto_filled and workout_exercises.client_picks flow
-- through save_workout and copy_workout_children, stay out of the content hash, and are no more visible or writable
-- across workspaces or by clients than the rows they sit on. Fictional people only.
select tests.create_user('waf-coach@t.local', 'WAF Coach') as coach \gset
select tests.create_user('waf-other@t.local', 'WAF Other Coach') as other \gset
select tests.create_user('waf-client@t.local', 'WAF Client') as client \gset
select tests.create_workspace('WAF Workspace', :'coach') as ws \gset
select tests.create_workspace('WAF Other', :'other') as ws2 \gset
select tests.add_client(:'ws', :'client');
select tests.create_exercise(null, 'WAF Cable Row') as ex \gset

-- ---------- Structure ----------
select col_not_null('public', 'workout_sets', 'auto_filled', 'workout_sets.auto_filled is not null');
select col_default_is('public', 'workout_sets', 'auto_filled', 'false', 'workout_sets.auto_filled defaults to false');
select col_not_null('public', 'workout_exercises', 'client_picks', 'workout_exercises.client_picks is not null');
select col_default_is('public', 'workout_exercises', 'client_picks', 'false', 'workout_exercises.client_picks defaults to false');

-- ---------- save_workout ----------
\set w '5a000000-0000-4000-8000-000000000001'
\set e1 '5a000000-0000-4000-8000-0000000000e1'
-- Three sets: set 1 (the source), set 2 (p_s2_type), set 3; p_reps null leaves every set blank.
create function pg_temp.doc(p_reps int, p_s2_type text, p_opts jsonb, p_set_opts jsonb) returns jsonb language sql as $$
  select jsonb_build_object('id', '5a000000-0000-4000-8000-000000000001', 'name', 'WAF Pull', 'notes', null,
    'blocks', jsonb_build_array(jsonb_build_object('id', '5a000000-0000-4000-8000-0000000000b1', 'kind', 'straight',
      'exercises', jsonb_build_array(jsonb_build_object('id', '5a000000-0000-4000-8000-0000000000e1',
        'exerciseId', (select id from public.exercises where name = 'WAF Cable Row'), 'exerciseName', 'x', 'note', null,
        'eachSide', false, 'sets', (
          select jsonb_agg(jsonb_build_object('id', '5a000000-0000-4000-8000-00000000050' || n,
            'setType', case when n = 2 then p_s2_type else 'normal' end, 'targetRepsMin', p_reps, 'targetRepsMax', p_reps,
            'targetWeightKg', null, 'targetDurationS', null, 'targetDistanceM', null, 'toFailure', false,
            'restSeconds', 90, 'note', null) || p_set_opts order by n)
          from generate_series(1, 3) n)) || p_opts))));
$$;
grant execute on function pg_temp.doc(int, text, jsonb, jsonb) to authenticated;

select tests.act_as(:'coach');
select is(public.save_workout(:'ws', pg_temp.doc(12, 'normal', '{}', '{"autoFilled":true}')), :'w'::uuid,
  'save_workout saves the auto-fill marks');
select is((select array_agg(auto_filled order by position) from public.workout_sets where workout_exercise_id = :'e1'),
  array[false, true, true], 'later working sets keep their mark; set 1 (the source) never has one');
select public.save_workout(:'ws', pg_temp.doc(12, 'warmup', '{}', '{"autoFilled":true}'));
select is((select array_agg(auto_filled order by position) from public.workout_sets where workout_exercise_id = :'e1'),
  array[false, false, true], 'a warm-up never follows set 1');
-- A doc without the key (an old open tab): the sets stop following, nothing else changes.
select public.save_workout(:'ws', pg_temp.doc(12, 'normal', '{}', '{}'));
select is((select count(*)::int from public.workout_sets where workout_exercise_id = :'e1' and auto_filled), 0,
  'a doc without autoFilled saves false');

select public.save_workout(:'ws', pg_temp.doc(null, 'normal', '{"clientPicks":true}', '{}'));
select is((select client_picks from public.workout_exercises where id = :'e1'), true,
  'Client picks is saved on an exercise with no values');
select public.save_workout(:'ws', pg_temp.doc(10, 'normal', '{"clientPicks":true}', '{}'));
select is((select client_picks from public.workout_exercises where id = :'e1'), false,
  'it is not kept once a set has a value');
select public.save_workout(:'ws', pg_temp.doc(null, 'normal', '{"clientPicks":true}', '{"autoFilled":true}'));
reset role;

-- ---------- Copies ----------
select tests.create_workout(:'ws', 'WAF Copy', :'client', current_date) as target \gset
delete from public.workout_blocks where workout_id = :'target';
select public.copy_workout_children(:'w', :'target');
select is((select e.client_picks from public.workout_exercises e where e.workout_id = :'target'), true,
  'copy_workout_children (assignment, Live Sync, invite plans) copies Client picks');
select is((select array_agg(s.auto_filled order by s.position) from public.workout_sets s where s.workout_id = :'target'),
  array[false, true, true], '… and the auto-fill marks');

-- ---------- Content hash ----------
select public.workout_content_hash(:'w') as h0 \gset
update public.workout_sets set auto_filled = not auto_filled where workout_id = :'w';
update public.workout_exercises set client_picks = not client_picks where workout_id = :'w';
select is(public.workout_content_hash(:'w'), :'h0', 'neither changes the content hash (Live Sync is unaffected)');
update public.workout_sets set auto_filled = (position > 0) where workout_id = :'w';
update public.workout_exercises set client_picks = true where workout_id = :'w';

-- ---------- Access ----------
select tests.act_as(:'other');
select is((select count(*)::int from public.workout_sets where workout_id = :'w'), 0,
  'another workspace''s coach cannot read the sets (or their marks)');
select is((select count(*)::int from public.workout_exercises where workout_id = :'w'), 0,
  '… nor the exercise (or its Client picks)');
update public.workout_sets set auto_filled = false where workout_id = :'w';
update public.workout_exercises set client_picks = false where workout_id = :'w';
select throws_ok(format('select public.save_workout(%L, %L::jsonb)', :'ws', pg_temp.doc(null, 'normal', '{}', '{}')),
  '42501', null, '… nor save the workout');
reset role;
select is((select count(*)::int from public.workout_sets where workout_id = :'w' and auto_filled), 2,
  'another workspace''s coach changed no auto-fill mark');
select is((select client_picks from public.workout_exercises where id = :'e1'), true,
  '… nor Client picks');

select tests.act_as(:'client');
update public.workout_sets set auto_filled = false where workout_id = :'target';
update public.workout_exercises set client_picks = false where workout_id = :'target';
reset role;
select is((select count(*)::int from public.workout_sets where workout_id = :'target' and auto_filled), 2,
  'the client cannot change the marks on their own workout');
select is((select client_picks from public.workout_exercises where workout_id = :'target'), true,
  '… nor Client picks');
select tests.act_as(:'client');
select is((select count(*)::int from public.workout_sets where workout_id = :'w'), 0,
  'the client cannot read the coach''s library workout');
reset role;

select * from finish();
rollback;
