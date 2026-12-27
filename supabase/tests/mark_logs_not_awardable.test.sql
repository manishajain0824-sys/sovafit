-- A history import saves finished logs through the client's own save_workout_log and marks them so award_catchup skips
-- them. It writes no award, and award_inputs still counts the imported log as prior history (future PRs are real).
begin;
select plan(11);

select tests.create_user('hi-coach@t.local', 'Coach') as coach \gset
select tests.create_user('hi-client@t.local', 'Client') as client \gset
select tests.create_user('hi-other@t.local', 'Other') as other \gset
select tests.create_workspace('HI Workspace', :'coach') as ws \gset
select tests.create_workspace('HI Other Workspace', :'other') as ws2 \gset
select tests.add_client(:'ws', :'client');
select tests.create_exercise(null, 'HI Press') as ex \gset

create function tests.hi_doc(p_log uuid, p_started text, p_exercise uuid) returns jsonb language sql as $$
  select jsonb_build_object('id', p_log, 'workoutId', null, 'name', 'Push', 'status', 'completed', 'startedAt', p_started,
    'finishedAt', p_started, 'lastActivityAt', p_started, 'autoFinished', false, 'revision', 1, 'notes', null, 'sections', '[]'::jsonb,
    'blocks', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'sectionId', null, 'pickedExerciseId', null, 'kind', 'straight',
      'exercises', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'exerciseId', p_exercise, 'exerciseName', 'HI Press',
        'trackingType', 'weight_reps', 'plannedWorkoutExerciseId', null, 'swappedFromExerciseId', null, 'note', null,
        'substituteId', null, 'substituteOptions', '[]'::jsonb,
        'sets', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'setType', 'normal',
          'target', jsonb_build_object('repsMin', null, 'repsMax', null, 'weightKg', null, 'durationS', null, 'distanceM', null,
            'inclinePct', null, 'level', null, 'toFailure', false, 'restSeconds', null),
          'actualReps', 10, 'actualWeightKg', 40, 'actualDurationS', null, 'actualDistanceM', null, 'actualInclinePct', null,
          'actualLevel', null, 'completedAt', p_started)))))))
$$;

select gen_random_uuid() as old_log \gset
select gen_random_uuid() as new_log \gset

-- The import: an old log saved as the client.
select tests.act_as(:'client');
select is(public.save_workout_log(tests.hi_doc(:'old_log', '2026-10-01T10:00:00Z', :'ex'))->>'applied', 'true', 'the old log is saved');
select throws_ok($$select public.mark_logs_not_awardable(array[gen_random_uuid()])$$, '42501', null, 'a client cannot call the marker');
reset role;

select is(public.mark_logs_not_awardable(array[:'old_log'::uuid, gen_random_uuid()]), 1, 'only existing logs are marked');
select is((select attempts from public.award_catchup_attempts where log_id = :'old_log'), 8, 'the log is at the catch-up limit');
select is(public.mark_logs_not_awardable(array[:'old_log'::uuid]), 1, 'running it again is fine');
select is((select attempts from public.award_catchup_attempts where log_id = :'old_log'), 8, 'and changes nothing');

-- No award rows of any kind.
select is((select count(*) from public.awards where log_id = :'old_log'), 0::bigint, 'no award for the imported log');
select is((select count(*) from public.sticker_awards where client_id = :'client'), 0::bigint, 'no sticker');
select is((select count(*) from public.award_bonus_queue where client_id = :'client'), 0::bigint, 'no queued bonus');

-- Prior history: the next real workout sees the imported log, so its personal bests are real.
select tests.act_as(:'client');
select public.save_workout_log(tests.hi_doc(:'new_log', '2026-12-27T10:00:00Z', :'ex'));
reset role;
select ok(public.award_inputs(:'new_log') #> '{logs}' @> jsonb_build_array(jsonb_build_object('id', :'old_log'::uuid)),
  'award_inputs counts the imported log as prior history');

-- The catch-up would still pick the new (real) log, not the imported one.
select ok(not exists (select 1 from public.workout_logs l left join public.award_catchup_attempts t on t.log_id = l.id
  where l.id = :'old_log' and coalesce(t.attempts, 0) < 8), 'the catch-up skips the imported log');

select * from finish();
rollback;
