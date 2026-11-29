begin;
select plan(27);

-- Sticker set 2 (20261128130000): the gate (sticker_set2_min_build, sticker_set2_on), the queue's new kinds and
-- shapes, award_inputs' new inputs, and the bonus-sticker helpers counting specials. Fixtures as postgres.
select tests.create_user('s2-coach@t.local', 'Coach') as coach \gset
select tests.create_user('s2-1@t.local', 'Client 1') as c1 \gset
select tests.create_user('s2-2@t.local', 'Client 2') as c2 \gset
select tests.create_user('s2-3@t.local', 'Client 3') as c3 \gset
select tests.create_workspace('S2 Workspace', :'coach') as ws \gset
select tests.create_workspace('S2 Other', :'coach') as ws2 \gset
select tests.add_client(:'ws', :'c1');
select tests.add_client(:'ws', :'c2');
select tests.add_client(:'ws2', :'c3');

-- ---------- The gate: ships off ----------
select has_column('public', 'app_config', 'sticker_set2_min_build', 'app_config has sticker_set2_min_build');
select ok((select sticker_set2_min_build is null from public.app_config), 'set 2 ships off: the minimum build is null');
select ok(not public.sticker_set2_on(), 'so sticker_set2_on() is false');
select throws_ok($$update public.app_config set sticker_set2_min_build = 0$$, '23514', null, 'the minimum build is positive');
update public.app_config set ios_min_build = 30, sticker_set2_min_build = 31;
select ok(not public.sticker_set2_on(), 'off while older builds are still allowed');
update public.app_config set sticker_set2_min_build = 30;
select ok(public.sticker_set2_on(), 'on once the minimum build has the art');
update public.app_config set sticker_set2_min_build = null;
select ok(not public.sticker_set2_on(), 'null switches it off again');
select ok(has_column_privilege('anon', 'public.app_config', 'sticker_set2_min_build', 'select')
  and has_column_privilege('authenticated', 'public.app_config', 'sticker_set2_min_build', 'select')
  and not has_column_privilege('authenticated', 'public.app_config', 'sticker_set2_min_build', 'update'),
  'phones may read the gate, only the service role changes it');
select ok(not has_function_privilege('anon', 'public.sticker_set2_on()', 'execute')
  and not has_function_privilege('authenticated', 'public.sticker_set2_on()', 'execute')
  and has_function_privilege('service_role', 'public.sticker_set2_on()', 'execute'),
  'only the service role runs sticker_set2_on()');

-- ---------- award_inputs ----------
select tests.create_log(:'ws', :'c1') as l1 \gset
-- The coach takes the log over while it is in progress and finishes it.
select tests.create_log(:'ws', :'c1', null, 'in_progress') as l_coach \gset
update public.workout_logs set logged_by = :'coach' where id = :'l_coach';
update public.workout_logs set status = 'completed', finished_at = now() - interval '5 minutes' where id = :'l_coach';
select is(public.award_inputs(:'l1') -> 'sticker_set2', 'false'::jsonb, 'award_inputs sends the gate (off)');
update public.app_config set sticker_set2_min_build = 30;
select is(public.award_inputs(:'l1') -> 'sticker_set2', 'true'::jsonb, 'and on');
update public.app_config set sticker_set2_min_build = null;
select is(public.award_inputs(:'l1') #> '{log,coach_logged}', 'false'::jsonb, 'a log the client finished is not coach-logged');
select is(public.award_inputs(:'l_coach') #> '{log,coach_logged}', 'true'::jsonb, 'a log the coach holds is');
select ok(public.award_inputs(:'l1') #> '{logs,0,log_blocks,0,log_exercises,0,log_sets,0}' ? 'set_type'
  and public.award_inputs(:'l1') #> '{logs,0,log_blocks,0}' ? 'kind'
  and public.award_inputs(:'l1') #> '{logs,0}' ? 'started_at',
  'the log tree already carries set types (drop sets), block kinds (supersets) and the start time');
select is(public.award_inputs(:'l1') -> 'season_awards', '[]'::jsonb, 'no seasonal awards yet');

insert into public.awards (log_id, client_id, workspace_id, result, log_revision)
values (:'l_coach', :'c1', :'ws', '{"ladder": null, "drop": null, "rare": [], "landmarks": [], "milestone": null, "prs": [],
  "specials": ["halloween-bat"], "seasonYear": 2026}', 0);
select tests.create_log(:'ws', :'c2') as l_c2 \gset
select tests.create_log(:'ws2', :'c3') as l_ws2 \gset
select is(public.award_inputs(:'l1') -> 'season_awards', '[{"key": "halloween-bat", "year": 2026}]'::jsonb,
  'award_inputs sends the seasonal stickers given, with their year');
select is(public.award_inputs(:'l_c2') -> 'season_awards', '[]'::jsonb, 'never another client''s');
select is(public.award_inputs(:'l_ws2') -> 'season_awards', '[]'::jsonb, 'nor another workspace''s');

-- ---------- The queue ----------
select lives_ok($$insert into public.award_bonus_queue (client_id, workspace_id, earned_log_id, kind, sticker_key, value, earned_at)
  values ('$$ || :'c1' || $$', '$$ || :'ws' || $$', '$$ || :'l1' || $$', 'milestone', 'red-fox', 5, now()),
         ('$$ || :'c1' || $$', '$$ || :'ws' || $$', '$$ || :'l1' || $$', 'milestone', null, 10, now()),
         ('$$ || :'c1' || $$', '$$ || :'ws' || $$', '$$ || :'l1' || $$', 'seasonal', 'diwali-diya', 2026, now()),
         ('$$ || :'c1' || $$', '$$ || :'ws' || $$', '$$ || :'l1' || $$', 'pr', 'bull', null, now()),
         ('$$ || :'c1' || $$', '$$ || :'ws' || $$', '$$ || :'l1' || $$', 'first', 'sova', null, now())$$,
  'the queue holds a milestone with or without its sticker, a seasonal one with its year, a PR and a first');
select throws_ok($$insert into public.award_bonus_queue (client_id, workspace_id, earned_log_id, kind, sticker_key, value, earned_at)
  values ('$$ || :'c1' || $$', '$$ || :'ws' || $$', '$$ || :'l1' || $$', 'seasonal', 'diwali-diya', null, now())$$,
  '23514', null, 'a seasonal one needs its year');
select throws_ok($$insert into public.award_bonus_queue (client_id, workspace_id, earned_log_id, kind, sticker_key, value, earned_at)
  values ('$$ || :'c1' || $$', '$$ || :'ws' || $$', '$$ || :'l1' || $$', 'first', null, null, now())$$,
  '23514', null, 'a first needs its sticker');
select throws_ok($$insert into public.award_bonus_queue (client_id, workspace_id, earned_log_id, kind, sticker_key, value, earned_at)
  values ('$$ || :'c1' || $$', '$$ || :'ws' || $$', '$$ || :'l1' || $$', 'pr', 'bull', 3, now())$$,
  '23514', null, 'a PR sticker carries no number');
select throws_ok($$insert into public.award_bonus_queue (client_id, workspace_id, earned_log_id, kind, sticker_key, value, earned_at)
  values ('$$ || :'c1' || $$', '$$ || :'ws' || $$', '$$ || :'l1' || $$', 'milestone', 'red-fox', null, now())$$,
  '23514', null, 'a milestone needs its count');
select throws_ok($$insert into public.award_bonus_queue (client_id, workspace_id, earned_log_id, kind, sticker_key, value, earned_at)
  values ('$$ || :'c1' || $$', '$$ || :'ws' || $$', '$$ || :'l1' || $$', 'birthday', 'cake', null, now())$$,
  '23514', null, 'an unknown kind is refused');

-- The queue's rows stay private (RLS from 20261110008000).
select tests.act_as(:'c2');
select is((select count(*)::int from public.award_bonus_queue), 0, 'another client sees none of them');
reset role;

-- ---------- The bonus-sticker helpers ----------
select ok(public.award_has_bonus_sticker('{"ladder": null, "rare": [], "landmarks": [], "specials": ["red-fox"], "milestone": 5}'),
  'a set-2 special is a bonus sticker (so a correction adds no animal)');
select is(public.award_bonus_sticker_key('{"rare": [], "landmarks": [], "specials": ["sova"]}'), 'sova',
  'and the shared workout card shows it');

select * from finish();
rollback;
