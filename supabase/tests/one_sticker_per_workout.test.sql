begin;
select plan(14);

-- One sticker per workout (20261128120000): app_config.one_sticker_from, award_inputs sends it, and a correction of a
-- workout under the rule whose bonus sticker took the place of its animal never adds an animal. Fixtures as postgres.
select tests.create_user('os-coach@t.local', 'Coach') as coach \gset
select tests.create_user('os-1@t.local', 'Client 1') as c1 \gset
select tests.create_workspace('OS Workspace', :'coach') as ws \gset
select tests.add_client(:'ws', :'c1');

-- Structure: the column, set by the migration, readable like the rest of app_config.
select has_column('public', 'app_config', 'one_sticker_from', 'app_config has one_sticker_from');
select col_type_is('public', 'app_config', 'one_sticker_from', 'timestamp with time zone', 'one_sticker_from is a timestamptz');
select ok((select one_sticker_from is not null from public.app_config), 'the migration turned the rule on');
select ok(not has_function_privilege('authenticated', 'public.one_sticker_applies(timestamptz)', 'execute')
  and not has_function_privilege('anon', 'public.one_sticker_applies(timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'public.award_has_bonus_sticker(jsonb)', 'execute'),
  'nobody outside the award functions runs the helpers');
select tests.act_as(:'c1');
select ok((select one_sticker_from is not null from public.app_config), 'a signed-in user reads it');
reset role;

-- Two workouts: l_old finished a day before the cutoff, l_new after it.
update public.app_config set one_sticker_from = now() - interval '1 hour';
select tests.create_log(:'ws', :'c1') as l_old \gset
select tests.create_log(:'ws', :'c1') as l_new \gset
update public.workout_logs set finished_at = now() - interval '1 day' where id = :'l_old';

select is((public.award_inputs(:'l_new') ->> 'one_sticker_from')::timestamptz, now() - interval '1 hour',
  'award_inputs sends the cutoff');
select ok(public.one_sticker_applies(now() - interval '10 minutes'), 'a workout finished after the cutoff is under the rule');
select ok(public.one_sticker_applies(now() - interval '1 hour'), 'and one finished at the cutoff');
select ok(not public.one_sticker_applies(now() - interval '1 day'), 'one finished before it is not');

-- Payloads as award-workout sends them: a first award with a bonus sticker and no animal, then a correction.
create function pg_temp.payload(p_mode text, p_log uuid, p_award jsonb, p_stickers jsonb) returns jsonb
language sql as $$
  select jsonb_build_object('mode', p_mode,
    'owned_total', (select coalesce(sum(s.count), 0) from public.sticker_awards s
      where s.client_id = l.client_id and s.workspace_id = l.workspace_id),
    'history_version', public.award_history_version(l.client_id, l.workspace_id),
    'award', p_award, 'stickers', p_stickers, 'records', '[]'::jsonb,
    'stats', jsonb_build_object('workouts', 2, 'streak', 1, 'best_streak', 1, 'journey_week', 1, 'pr_count', 0,
      'lifetime_volume_kg', 100))
  from public.workout_logs l where l.id = p_log;
$$;
create function pg_temp.award(p_ladder jsonb, p_rare jsonb) returns jsonb language sql as $$
  select jsonb_build_object('ladder', p_ladder, 'drop', null, 'rare', p_rare, 'landmarks', '[]'::jsonb,
    'milestone', null, 'prs', '[]'::jsonb, 'volumeKg', 100);
$$;
create function pg_temp.sticker_count(p_client uuid) returns bigint language sql as $$
  select coalesce(sum(s.count), 0) from public.sticker_awards s where s.client_id = p_client;
$$;

select is(public.apply_award(:'l_new', pg_temp.payload('award', :'l_new', pg_temp.award('null', '["quokka"]'),
  '[{"key": "quokka", "shiny": false}]')) ->> 'status', 'awarded', 'the new workout is awarded its rare find alone');

-- A correction that now sends an animal: the workout keeps its one sticker.
select is(public.apply_award(:'l_new', pg_temp.payload('recompute', :'l_new',
  pg_temp.award('{"key": "goat", "multiple": 1.2}', '[]'), '[]')) #> '{result,ladder}', 'null'::jsonb,
  'a correction never adds an animal to a workout whose bonus sticker took its place');
select is(pg_temp.sticker_count(:'c1'), 1::bigint, 'still one sticker');

-- The old workout (before the cutoff): animal plus a bonus, and a correction may still add an animal it never had.
select is(public.apply_award(:'l_old', pg_temp.payload('award', :'l_old', pg_temp.award('null', '["axolotl"]'),
  '[{"key": "axolotl", "shiny": false}]')) ->> 'status', 'awarded', 'the old workout is awarded');
select is(public.apply_award(:'l_old', pg_temp.payload('recompute', :'l_old',
  pg_temp.award('{"key": "goat", "multiple": 1.2}', '[]'), '[]')) #>> '{result,ladder,key}', 'goat',
  'a workout finished before the cutoff keeps the old rule on a correction');

select * from finish();
rollback;
