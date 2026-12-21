begin;
select plan(31);

-- A workout card carries the author's Workout Summary (20261221700000): `summary` (headline counts + total) always, and,
-- as a field of its own, `summaryExercises` only when the request says `exercises: true` (the share preview's switch,
-- off by default). Copied from the author's own stored award, keys whitelisted, nothing from the phone.
select tests.create_user('scs-coach@t.local', 'Coach A') as coach_a \gset
select tests.create_user('scs-a1@t.local', 'Luis Ortega') as a1 \gset
select tests.create_workspace('SCS Workspace', :'coach_a') as ws \gset
select tests.add_client(:'ws', :'a1');
select tests.create_user('scs-a2@t.local', 'Other Client') as a2 \gset
select tests.add_client(:'ws', :'a2');
select tests.create_user('scs-coach2@t.local', 'Coach B') as coach_b \gset
select tests.create_workspace('SCS Two', :'coach_b') as ws2 \gset
select id as comm from public.communities where workspace_id = :'ws' \gset
select tests.create_log(:'ws', :'a1') as l_sum \gset
select tests.create_log(:'ws', :'a1') as l_old \gset
select tests.create_log(:'ws', :'a1') as l_big \gset
select tests.create_log(:'ws', :'a1') as l_stk \gset
select tests.create_log(:'ws', :'a1') as l_re \gset
update public.workout_logs set finished_at = now() - interval '40 minutes' where id = :'l_re';

insert into public.awards (log_id, client_id, workspace_id, result, log_revision) values
  (:'l_sum', :'a1', :'ws', $j${"ladder": null, "prs": [], "volumeKg": 100,
    "summary": {"hasPrevious": true, "metric": "load", "current": 100, "previous": 90, "up": 1, "same": 0, "total": 1, "secret": "x"},
    "summaryExercises": [{"now": {"exerciseId": "e1", "name": "Bench Press", "style": "weight", "perSide": false,
      "best": {"weightKg": 60, "reps": 8, "extra": 1}, "heaviestKg": 60, "bestReps": 8, "bestSeconds": 0, "meters": 0, "leak": "y"},
      "before": null}]}$j$::jsonb, 1),
  (:'l_stk', :'a1', :'ws', $j${"ladder": {"key": "yeti", "isNew": true, "multiple": 2, "shiny": false}, "prs": [], "volumeKg": 100,
    "summary": {"hasPrevious": true, "metric": "load", "current": 100, "previous": 90, "up": 1, "same": 0, "total": 1}}$j$::jsonb, 1),
  (:'l_old', :'a1', :'ws', '{"ladder": null, "prs": [], "volumeKg": 50}', 1),
  -- 40 exercises, each with a last time: far over the 4000-byte card limit if copied whole.
  (:'l_big', :'a1', :'ws', jsonb_build_object('ladder', null, 'prs', '[]'::jsonb, 'volumeKg', 900,
    'summary', '{"hasPrevious": true, "metric": "load", "current": 900, "previous": 800, "up": 20, "same": 10, "total": 40}'::jsonb,
    'summaryExercises', (select jsonb_agg(jsonb_build_object(
      'now', jsonb_build_object('exerciseId', 'ex' || i, 'name', 'Exercise number ' || i || ' with a long name', 'style', 'weight',
        'perSide', false, 'best', '{"weightKg": 62.5, "reps": 8}'::jsonb, 'heaviestKg', 62.5, 'bestReps', 8, 'bestSeconds', 0, 'meters', 0),
      'before', jsonb_build_object('exerciseId', 'ex' || i, 'name', 'Exercise number ' || i || ' with a long name', 'style', 'weight',
        'perSide', false, 'best', '{"weightKg": 60, "reps": 8}'::jsonb, 'heaviestKg', 60, 'bestReps', 8, 'bestSeconds', 0, 'meters', 0)))
      from generate_series(1, 40) i)), 1);

create function pg_temp.card(l uuid, withx boolean default null) returns jsonb language sql as $$
  select public.build_community_card(
    (select workspace_id from public.workout_logs where id = l), (select client_id from public.workout_logs where id = l),
    jsonb_build_object('kind', 'workout', 'logId', l, 'summary', true) || case when withx is null then '{}'::jsonb else jsonb_build_object('exercises', withx) end) $$;

select is(pg_temp.card(:'l_sum') #>> '{summary,current}', '100', 'the card carries the summary total');
select is(pg_temp.card(:'l_sum') #>> '{summary,up}', '1', '... and the headline count');
select ok(not (pg_temp.card(:'l_sum') -> 'summary' ? 'secret'), 'only the whitelisted summary keys are copied');
select ok(not (pg_temp.card(:'l_sum') ? 'summaryExercises') and not (pg_temp.card(:'l_sum', false) ? 'summaryExercises'),
  'the exercises are left off unless the switch is on');
select is(pg_temp.card(:'l_sum', true) #>> '{summaryExercises,0,now,name}', 'Bench Press', 'with the switch on, the exercises are a field of their own');
select is(pg_temp.card(:'l_sum', true) #>> '{summaryExercises,0,now,best,weightKg}', '60', '... with the best set');
select ok(not (pg_temp.card(:'l_sum', true) #> '{summaryExercises,0,now}' ? 'leak')
  and not (pg_temp.card(:'l_sum', true) #> '{summaryExercises,0,now,best}' ? 'extra'), '... and only whitelisted keys');
select ok(not (pg_temp.card(:'l_old', true) ? 'summary') and not (pg_temp.card(:'l_old', true) ? 'summaryExercises'),
  'an award stored before has neither, and the card is as before');
select throws_ok(format($$select public.build_community_card(%L, %L, %L::jsonb)$$, :'ws', :'a1',
  jsonb_build_object('kind', 'workout', 'logId', :'l_sum', 'summary', '{}'::jsonb)), '22023', null, 'a forged summary is refused');
select throws_ok(format($$select public.build_community_card(%L, %L, %L::jsonb)$$, :'ws', :'a1',
  jsonb_build_object('kind', 'workout', 'logId', :'l_sum', 'exercises', 'yes')), '22023', null, 'the switch must be a boolean');

-- A 40-exercise workout still posts: the card is trimmed under the 4000-byte limit, the headline stays.
select ok(octet_length(pg_temp.card(:'l_big', true)::text) <= 3800
  and jsonb_array_length(pg_temp.card(:'l_big', true) -> 'summaryExercises') between 1 and 39
  and pg_temp.card(:'l_big', true) #>> '{summary,total}' = '40', 'a 40-exercise card is trimmed to fit, keeping the headline');
select tests.act_as(:'a1');
select lives_ok(format($$select public.create_community_post(gen_random_uuid(), %L, 'Big one',
  jsonb_build_object('kind', 'workout', 'logId', %L, 'summary', true, 'exercises', true))$$, :'comm', :'l_big'),
  'the 40-exercise card posts through create_community_post');
reset role;

-- apply_award: a recompute (a re-finished workout) replaces the summary and its exercises.
create function pg_temp.payload(p_log uuid, p_mode text, p_current numeric) returns jsonb language sql as $$
  select jsonb_build_object('mode', p_mode,
    'owned_total', (select coalesce(sum(s.count), 0) from public.sticker_awards s
      where s.client_id = l.client_id and s.workspace_id = l.workspace_id),
    'history_version', public.award_history_version(l.client_id, l.workspace_id),
    'award', jsonb_build_object('ladder', null, 'drop', null, 'rare', '[]'::jsonb, 'landmarks', '[]'::jsonb, 'milestone', null,
      'prs', '[]'::jsonb, 'volumeKg', p_current,
      'summary', jsonb_build_object('hasPrevious', false, 'metric', 'load', 'current', p_current, 'previous', null, 'up', 0, 'same', 0, 'total', 1),
      'summaryExercises', jsonb_build_array(jsonb_build_object('now', jsonb_build_object('exerciseId', 'e9', 'name', 'Row', 'style', 'weight',
        'perSide', false, 'best', jsonb_build_object('weightKg', p_current, 'reps', 5), 'heaviestKg', p_current, 'bestReps', 5,
        'bestSeconds', 0, 'meters', 0), 'before', null))),
    'stickers', '[]'::jsonb, 'records', '[]'::jsonb,
    'bonus', jsonb_build_object('queue_version', public.award_bonus_queue_version(l.client_id, l.workspace_id),
      'from_queue', null, 'discard', '[]'::jsonb, 'enqueue', '[]'::jsonb),
    'stats', jsonb_build_object('workouts', 1, 'streak', 1, 'best_streak', 1, 'journey_week', 1, 'pr_count', 0, 'lifetime_volume_kg', p_current))
  from public.workout_logs l where l.id = p_log;
$$;
select is(public.apply_award(:'l_re', pg_temp.payload(:'l_re', 'award', 100)) ->> 'status', 'awarded', 'the first award stores the summary');
update public.workout_logs set revision = revision + 1 where id = :'l_re';
select is(public.apply_award(:'l_re', pg_temp.payload(:'l_re', 'recompute', 150)) ->> 'status', 'recomputed', 'a re-finish recomputes');
select is((select result #>> '{summary,current}' from public.awards where log_id = :'l_re') || '/'
  || (select result #>> '{summaryExercises,0,now,best,weightKg}' from public.awards where log_id = :'l_re'), '150/150',
  'and the stored summary and its exercises follow the correction');

-- The Share sheet's tick list: `sticker` / `summary` false leave that part off; both are on when missing.
create function pg_temp.pick(l uuid, o jsonb) returns jsonb language sql as $$
  select public.build_community_card((select workspace_id from public.workout_logs where id = l),
    (select client_id from public.workout_logs where id = l), jsonb_build_object('kind', 'workout', 'logId', l) || o) $$;
select ok(pg_temp.pick(:'l_stk', '{}') ? 'stickerKey' and not (pg_temp.pick(:'l_stk', '{}') ? 'summary'),
  'a bare request (an older app): the sticker, and the summary is not shared unasked');
select ok(pg_temp.pick(:'l_stk', '{"summary": true}') ? 'stickerKey' and pg_temp.pick(:'l_stk', '{"summary": true}') ? 'summary',
  'summary true: the sticker and the summary');
select ok(pg_temp.pick(:'l_stk', '{"sticker": true, "summary": false}') ? 'stickerKey'
  and not (pg_temp.pick(:'l_stk', '{"sticker": true, "summary": false}') ? 'summary'), 'summary off: the sticker alone');
select ok(pg_temp.pick(:'l_stk', '{"sticker": false, "summary": true}') -> 'stickerKey' = 'null'::jsonb
  and pg_temp.pick(:'l_stk', '{"sticker": false, "summary": true}') -> 'multiple' = 'null'::jsonb
  and pg_temp.pick(:'l_stk', '{"sticker": false, "summary": true}') -> 'shiny' = 'false'::jsonb
  and not (pg_temp.pick(:'l_stk', '{"sticker": false, "summary": true}') ? 'firstEarn')
  and pg_temp.pick(:'l_stk', '{"sticker": false, "summary": true}') ? 'summary', 'sticker off: the summary alone, animal fields null (the card shape stays valid)');
select ok(not (pg_temp.pick(:'l_stk', '{"summary": false, "exercises": true}') ? 'summaryExercises'), 'the exercises follow the summary: off with it');
select throws_ok(format($$select pg_temp.pick(%L, '{"sticker": false, "summary": true}')$$, :'l_old'), '22023', null, 'sticker off with no summary stored: nothing to share');
select throws_ok(format($$select pg_temp.pick(%L, '{"sticker": true, "summary": false}')$$, :'l_sum'), '22023', null, 'summary off with no sticker earned: nothing to share');
select throws_ok(format($$select pg_temp.pick(%L, '{"sticker": "no"}')$$, :'l_stk'), '22023', null, 'the ticks must be booleans');
select ok(pg_temp.pick(:'l_sum', '{"sticker": true, "summary": true}') ? 'summary', 'a no-sticker workout posts its summary with sticker ticked or not');
select ok(not (pg_temp.pick(:'l_sum', '{}') ? 'summary'), 'a bare request on a no-sticker workout is a plain card, not an error (older apps)');
select throws_ok(format($$select pg_temp.pick(%L, '{"sticker": false, "summary": false}')$$, :'l_stk'), '22023', null, 'nothing ticked is refused');
select throws_ok(format($$select public.build_community_card(%L, %L, %L::jsonb)$$, :'ws', :'a2',
  jsonb_build_object('kind', 'workout', 'logId', :'l_sum', 'summary', true)), '42501', null, 'another client''s workout cannot be shared (same workspace)');
select throws_ok(format($$select public.build_community_card(%L, %L, %L::jsonb)$$, :'ws2', :'a1',
  jsonb_build_object('kind', 'workout', 'logId', :'l_sum', 'summary', true)), '42501', null, 'a workout cannot be shared into another workspace');
select throws_ok(format($$select public.build_community_card(%L, %L, %L::jsonb)$$, :'ws', :'a1',
  jsonb_build_object('kind', 'pr', 'logId', :'l_sum', 'summary', true)), '22023', null, 'a pr card refuses summary');
select throws_ok(format($$select public.build_community_card(%L, %L, %L::jsonb)$$, :'ws', :'a1',
  jsonb_build_object('kind', 'pr', 'logId', :'l_sum', 'sticker', false)), '22023', null, 'a pr card refuses sticker');
select throws_ok(format($$select public.build_community_card(%L, %L, %L::jsonb)$$, :'ws', :'a1',
  jsonb_build_object('kind', 'pr', 'logId', :'l_sum', 'exercises', true)), '22023', null, 'a pr card refuses exercises');

select * from finish();
rollback;
