begin;
select plan(34);

-- One sticker per workout (20261128120000): app_config.one_sticker_from and one_sticker_min_build, the cutoff in force
-- (one_sticker_cutoff), award_inputs sends it, and a correction of a workout recorded under the rule (oneSticker) whose
-- bonus sticker took the place of its animal never adds an animal. Fixtures as postgres.
select tests.create_user('os-coach@t.local', 'Coach') as coach \gset
select tests.create_user('os-1@t.local', 'Client 1') as c1 \gset
select tests.create_workspace('OS Workspace', :'coach') as ws \gset
select tests.add_client(:'ws', :'c1');

-- ---------- Structure: ships off ----------
select has_column('public', 'app_config', 'one_sticker_from', 'app_config has one_sticker_from');
select col_type_is('public', 'app_config', 'one_sticker_from', 'timestamp with time zone', 'one_sticker_from is a timestamptz');
select has_column('public', 'app_config', 'one_sticker_min_build', 'app_config has one_sticker_min_build');
select ok((select one_sticker_from is null from public.app_config), 'the rule ships off: the migration leaves the cutoff null');
select is((select one_sticker_min_build from public.app_config), 17, 'the rule waits for build 17 (the reveal fix)');
select throws_ok($$update public.app_config set one_sticker_min_build = 0$$, '23514', null, 'the minimum build is positive');
select ok(has_column_privilege('anon', 'public.app_config', 'one_sticker_from', 'select')
  and has_column_privilege('authenticated', 'public.app_config', 'one_sticker_from', 'select')
  and has_column_privilege('authenticated', 'public.app_config', 'one_sticker_min_build', 'select'),
  'anon and signed-in users may read the new columns, like the rest of app_config');
select ok(not has_column_privilege('authenticated', 'public.app_config', 'one_sticker_from', 'update')
  and not has_column_privilege('anon', 'public.app_config', 'one_sticker_from', 'update'),
  'nobody but the service role changes them');
select ok(not has_function_privilege('anon', 'public.one_sticker_applies(timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'public.one_sticker_applies(timestamptz)', 'execute')
  and not has_function_privilege('anon', 'public.one_sticker_cutoff()', 'execute')
  and not has_function_privilege('authenticated', 'public.one_sticker_cutoff()', 'execute')
  and not has_function_privilege('anon', 'public.award_has_bonus_sticker(jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.award_has_bonus_sticker(jsonb)', 'execute'),
  'anon and signed-in users cannot run the helpers');
select ok(has_function_privilege('service_role', 'public.one_sticker_cutoff()', 'execute'), 'the service role can');

-- ---------- The cutoff in force ----------
select tests.create_log(:'ws', :'c1') as l_off \gset
select is(public.one_sticker_cutoff(), null, 'as shipped: no cutoff in force');
select ok(not public.one_sticker_applies(now()), 'with no cutoff no workout is under the rule');
select is(public.award_inputs(:'l_off') -> 'one_sticker_from', 'null'::jsonb,
  'award_inputs sends a null cutoff (award-workout then keeps the old rule)');

update public.app_config set one_sticker_from = now() - interval '1 hour', ios_min_build = 16;
select is(public.one_sticker_cutoff(), null, 'a cutoff set while build 16 is still allowed is not in force');
update public.app_config set ios_min_build = 17;
select is(public.one_sticker_cutoff(), now() - interval '1 hour', 'in force once build 17 is the minimum');
update public.app_config set one_sticker_min_build = null;
select is(public.one_sticker_cutoff(), null, 'a null minimum build keeps it off');
update public.app_config set one_sticker_min_build = 17;

-- Two workouts: l_old finished a day before the cutoff, l_new after it.
select tests.create_log(:'ws', :'c1') as l_old \gset
select tests.create_log(:'ws', :'c1') as l_new \gset
select tests.create_log(:'ws', :'c1') as l_light \gset
update public.workout_logs set finished_at = now() - interval '1 day' where id = :'l_old';

select is((public.award_inputs(:'l_new') ->> 'one_sticker_from')::timestamptz, now() - interval '1 hour',
  'award_inputs sends the cutoff in force');
select ok(public.one_sticker_applies(now() - interval '10 minutes'), 'a workout finished after the cutoff is under the rule');
select ok(public.one_sticker_applies(now() - interval '1 hour'), 'and one finished at the cutoff');
select ok(not public.one_sticker_applies(now() - interval '1 day'), 'one finished before it is not');

-- ---------- award_has_bonus_sticker ----------
select ok(public.award_has_bonus_sticker('{"drop": "kakapo", "rare": [], "landmarks": []}'), 'a drop is a bonus sticker');
select ok(public.award_has_bonus_sticker('{"drop": null, "rare": [], "landmarks": ["petra"]}'), 'so is a landmark');
select ok(public.award_has_bonus_sticker('{"drop": null, "rare": [], "landmarks": [], "legends": ["dragon"]}'), 'and a Legend');
select ok(public.award_has_bonus_sticker('{"rare": ["quokka"]}'), 'and a rare find, with the other keys missing');
select ok(not public.award_has_bonus_sticker('{"ladder": {"key": "goat"}, "drop": null, "rare": [], "landmarks": [], "milestone": 10}'),
  'an animal and a milestone are not');
select ok(not public.award_has_bonus_sticker('{}') and not public.award_has_bonus_sticker('{"drop": null, "rare": null, "landmarks": "x"}'),
  'missing or malformed keys are none');

-- ---------- Corrections ----------
-- Payloads as award-workout sends them.
create function pg_temp.payload(p_mode text, p_log uuid, p_award jsonb, p_stickers jsonb) returns jsonb
language sql as $$
  select jsonb_build_object('mode', p_mode,
    'owned_total', (select coalesce(sum(s.count), 0) from public.sticker_awards s
      where s.client_id = l.client_id and s.workspace_id = l.workspace_id),
    'history_version', public.award_history_version(l.client_id, l.workspace_id),
    'award', p_award, 'stickers', p_stickers, 'records', '[]'::jsonb,
    'stats', jsonb_build_object('workouts', 3, 'streak', 1, 'best_streak', 1, 'journey_week', 1, 'pr_count', 0,
      'lifetime_volume_kg', 100))
  from public.workout_logs l where l.id = p_log;
$$;
create function pg_temp.award(p_ladder jsonb, p_rare jsonb, p_one boolean) returns jsonb language sql as $$
  select jsonb_build_object('ladder', p_ladder, 'drop', null, 'rare', p_rare, 'landmarks', '[]'::jsonb,
    'milestone', null, 'prs', '[]'::jsonb, 'volumeKg', 100)
    || case when p_one then '{"oneSticker": true}'::jsonb else '{}'::jsonb end;
$$;
create function pg_temp.sticker_count(p_client uuid) returns bigint language sql as $$
  select coalesce(sum(s.count), 0) from public.sticker_awards s where s.client_id = p_client;
$$;

-- l_new: first awarded under the rule, its rare find in place of the animal.
select is(public.apply_award(:'l_new', pg_temp.payload('award', :'l_new', pg_temp.award('null', '["quokka"]', true),
  '[{"key": "quokka", "shiny": false}]')) ->> 'status', 'awarded', 'the rule workout is awarded its rare find alone');
select is(public.apply_award(:'l_new', pg_temp.payload('recompute', :'l_new',
  pg_temp.award('{"key": "goat", "multiple": 1.2}', '[]', true), '[]')) #> '{result,ladder}', 'null'::jsonb,
  'a correction never adds an animal to a workout whose bonus sticker took its place');
-- Clearing the cutoff afterwards changes nothing: the award's own record decides.
update public.app_config set one_sticker_from = null;
select is(public.apply_award(:'l_new', pg_temp.payload('recompute', :'l_new',
  pg_temp.award('{"key": "goat", "multiple": 1.2}', '[]', false), '[]')) #> '{result,ladder}', 'null'::jsonb,
  'nor once the cutoff is cleared (the award records the rule it was given under)');
select is(pg_temp.sticker_count(:'c1'), 1::bigint, 'still one sticker');
update public.app_config set one_sticker_from = now() - interval '1 hour';

-- l_light: under the rule, too light for an animal and no bonus: a correction up gives it its animal.
select is(public.apply_award(:'l_light', pg_temp.payload('award', :'l_light', pg_temp.award('null', '[]', true), '[]'))
  ->> 'status', 'awarded', 'a too-light rule workout with no bonus is awarded nothing');
select is(public.apply_award(:'l_light', pg_temp.payload('recompute', :'l_light',
  pg_temp.award('{"key": "goat", "multiple": 1.2}', '[]', true), '[]')) #>> '{result,ladder,key}', 'goat',
  'corrected up, it gets its animal (still one sticker)');

-- l_old (first awarded under the old rule): animal plus a bonus, and a correction may still add an animal it never had,
-- even though a cutoff in force now covers nothing it changes.
select is(public.apply_award(:'l_old', pg_temp.payload('award', :'l_old', pg_temp.award('null', '["axolotl"]', false),
  '[{"key": "axolotl", "shiny": false}]')) ->> 'status', 'awarded', 'the old workout is awarded');
select is(public.apply_award(:'l_old', pg_temp.payload('recompute', :'l_old',
  pg_temp.award('{"key": "goat", "multiple": 1.2}', '[]', false), '[]')) #>> '{result,ladder,key}', 'goat',
  'a workout awarded under the old rule keeps it on a correction');

select * from finish();
rollback;
