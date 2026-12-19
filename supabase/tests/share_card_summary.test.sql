begin;
select plan(9);

-- A workout card carries the author's Workout Summary (20261220100000): `summary` (headline counts + total) and, as a
-- field of its own, `summaryExercises`. Copied from the author's own stored award, keys whitelisted, nothing from the phone.
select tests.create_user('scs-coach@t.local', 'Coach A') as coach_a \gset
select tests.create_user('scs-a1@t.local', 'Luis Ortega') as a1 \gset
select tests.create_workspace('SCS Workspace', :'coach_a') as ws \gset
select tests.add_client(:'ws', :'a1');
select tests.create_log(:'ws', :'a1') as l_sum \gset
select tests.create_log(:'ws', :'a1') as l_old \gset

insert into public.awards (log_id, client_id, workspace_id, result, log_revision) values
  (:'l_sum', :'a1', :'ws', $j${"ladder": null, "prs": [], "volumeKg": 100,
    "summary": {"hasPrevious": true, "metric": "load", "current": 100, "previous": 90, "up": 1, "same": 0, "total": 1, "secret": "x"},
    "summaryExercises": [{"now": {"exerciseId": "e1", "name": "Bench Press", "style": "weight", "perSide": false,
      "best": {"weightKg": 60, "reps": 8, "extra": 1}, "heaviestKg": 60, "bestReps": 8, "bestSeconds": 0, "meters": 0, "leak": "y"},
      "before": null}]}$j$::jsonb, 1),
  (:'l_old', :'a1', :'ws', '{"ladder": null, "prs": [], "volumeKg": 50}', 1);

create function pg_temp.card(l uuid) returns jsonb language sql as $$
  select public.build_community_card(
    (select workspace_id from public.workout_logs where id = l), (select client_id from public.workout_logs where id = l),
    jsonb_build_object('kind', 'workout', 'logId', l)) $$;

select is(pg_temp.card(:'l_sum') #>> '{summary,current}', '100', 'the card carries the summary total');
select is(pg_temp.card(:'l_sum') #>> '{summary,up}', '1', '... and the headline count');
select ok(not (pg_temp.card(:'l_sum') -> 'summary' ? 'secret'), 'only the whitelisted summary keys are copied');
select is(pg_temp.card(:'l_sum') #>> '{summaryExercises,0,now,name}', 'Bench Press', 'the exercises are a field of their own');
select is(pg_temp.card(:'l_sum') #>> '{summaryExercises,0,now,best,weightKg}', '60', '... with the best set');
select ok(not (pg_temp.card(:'l_sum') #> '{summaryExercises,0,now}' ? 'leak')
  and not (pg_temp.card(:'l_sum') #> '{summaryExercises,0,now,best}' ? 'extra'), '... and only whitelisted keys');
select ok(not (pg_temp.card(:'l_old') ? 'summary') and not (pg_temp.card(:'l_old') ? 'summaryExercises'),
  'an award stored before has neither, and the card is as before');
select is(pg_temp.card(:'l_sum') ->> 'volumeKg', '100', 'the rest of the card is unchanged');
select throws_ok(format($$select public.build_community_card(%L, %L, %L::jsonb)$$, :'ws', :'a1',
  jsonb_build_object('kind', 'workout', 'logId', :'l_sum', 'summary', '{}'::jsonb)), '22023', null, 'a forged summary is refused');

select * from finish();
rollback;
