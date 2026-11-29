-- Sticker set 2 (docs/superpowers/specs/2026-11-28-sticker-set-2-design.md; packages/shared set2.ts, planAward).
-- Light animals (by completed sets), workout-count and PR-count stickers, logger firsts and the Sova owl, seasonal
-- stickers (once a year) and landmarks after week 52. Every rule is in packages/shared; the database only hands over
-- the inputs and stores what award-workout sends. Still at most one sticker per workout (20261128120000).
--
-- The set SHIPS OFF: nothing is granted until app_config.sticker_set2_min_build is set (see 1).
--
-- 1. app_config.sticker_set2_min_build (new, null): the first iOS build with set 2's art. Builds without it crash on
--    an unknown sticker key, so the set is only granted while ios_min_build >= this; null keeps it off. To switch it
--    on, once that build is approved and is the minimum:
--      update public.app_config set sticker_set2_min_build = <that build>;
--    Back to null switches it off again (waiting set-2 bonuses stay queued, nothing is lost).
-- 2. sticker_set2_on() (new): that rule, for award_inputs (same as the shared stickerSet2On).
-- 3. award_bonus_queue: new kinds 'seasonal', 'pr', 'first'. A milestone may now carry its sticker key (with set 2,
--    "Workout #5" brings the red fox); a seasonal one carries its season year in value.
-- 4. award_inputs (from 20261128120000) also sends sticker_set2, log.coach_logged and season_awards (key and year of
--    each seasonal sticker already given). Completed sets, drop sets, supersets and the start time already come
--    with the log tree. Otherwise unchanged. An award-workout deployed before this ignores them (set 2 off).
-- 5. award_has_bonus_sticker and award_bonus_sticker_key (from 20261128120000) also count result.specials (the set-2
--    bonus sticker), so the one-sticker correction rule and the shared workout card see it. apply_award is unchanged:
--    the stickers it adds come in p_result.stickers, specials included.
--
-- Stored awards keep their shape: specials, seasonYear and ladder.sets are new optional keys.

alter table public.app_config add column sticker_set2_min_build int check (sticker_set2_min_build > 0);
comment on column public.app_config.sticker_set2_min_build is
  'First iOS build with sticker set 2''s art. Set 2 is granted once ios_min_build >= this; null = off.';

create function public.sticker_set2_on() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select c.sticker_set2_min_build is not null and c.ios_min_build >= c.sticker_set2_min_build
    from public.app_config c limit 1), false);
$$;

revoke execute on function public.sticker_set2_on() from public, anon, authenticated;
grant execute on function public.sticker_set2_on() to service_role;

-- The queue's table checks from 20261110008000 (unnamed there) tied a milestone to "no sticker".
do $$
declare r record;
begin
  for r in select c.conname from pg_constraint c
    where c.conrelid = 'public.award_bonus_queue'::regclass and c.contype = 'c'
      and c.conname <> 'award_bonus_queue_kind_check'
      and pg_get_constraintdef(c.oid) like '%milestone%'
  loop
    execute format('alter table public.award_bonus_queue drop constraint %I', r.conname);
  end loop;
end;
$$;

alter table public.award_bonus_queue drop constraint award_bonus_queue_kind_check;
alter table public.award_bonus_queue add constraint award_bonus_queue_kind_check
  check (kind in ('milestone', 'seasonal', 'pr', 'legend', 'first', 'landmark', 'rare', 'drop'));
-- A milestone and a seasonal sticker carry a number (the count, the season year); the others never.
alter table public.award_bonus_queue add constraint award_bonus_queue_number_check
  check ((kind in ('milestone', 'seasonal')) = (value is not null));
-- Everything but a milestone names its sticker; a milestone may (set 2) or may not.
alter table public.award_bonus_queue add constraint award_bonus_queue_named_check
  check (kind = 'milestone' or sticker_key is not null);

create or replace function public.award_inputs(p_log_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'log', jsonb_build_object('id', t.id, 'client_id', t.client_id, 'workspace_id', t.workspace_id,
      'status', t.status, 'revision', t.revision,
      -- The coach logged it in an in-person session (whoever holds the log at the finish is not the client).
      'coach_logged', t.logged_by is not null and t.logged_by <> t.client_id,
      'is_client', exists (select 1 from public.workspace_members m
        where m.workspace_id = t.workspace_id and m.user_id = t.client_id and m.role = 'client')),
    'time_zone', (select p.time_zone from public.profiles p where p.id = t.client_id),
    'award', (select a.result from public.awards a where a.log_id = t.id),
    'award_revision', (select a.log_revision from public.awards a where a.log_id = t.id),
    'history_version', public.award_history_version(t.client_id, t.workspace_id),
    -- The bonuses waiting to be given, and their fingerprint (apply_award checks it before changing the queue).
    'bonus_queue', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'earned_log_id', q.earned_log_id,
        'kind', q.kind, 'key', q.sticker_key, 'value', q.value, 'earned_at', q.earned_at, 'seq', q.seq)
        order by q.seq)
      from public.award_bonus_queue q where q.client_id = t.client_id and q.workspace_id = t.workspace_id), '[]'::jsonb),
    'bonus_queue_version', public.award_bonus_queue_version(t.client_id, t.workspace_id),
    -- Whether the dinosaurs and Legends may be granted (see new_stickers_on above).
    'new_stickers', public.new_stickers_on(),
    -- When the one-sticker rule starts (null: off, the old rule). See the header.
    'one_sticker_from', public.one_sticker_cutoff(),
    -- Whether sticker set 2 may be granted (see sticker_set2_on above).
    'sticker_set2', public.sticker_set2_on(),
    -- The seasonal stickers already given, with their season year (once per year).
    'season_awards', coalesce((select jsonb_agg(jsonb_build_object('key', a.result #>> '{specials,0}',
        'year', (a.result ->> 'seasonYear')::integer))
      from public.awards a
      where a.client_id = t.client_id and a.workspace_id = t.workspace_id
        and jsonb_typeof(a.result -> 'seasonYear') = 'number' and a.result #>> '{specials,0}' is not null), '[]'::jsonb),
    'owned', coalesce((select jsonb_agg(jsonb_build_object('key', s.sticker_key, 'count', s.count, 'shiny', s.shiny))
      from public.sticker_awards s where s.client_id = t.client_id and s.workspace_id = t.workspace_id), '[]'::jsonb),
    'owned_total', (select coalesce(sum(s.count), 0) from public.sticker_awards s
      where s.client_id = t.client_id and s.workspace_id = t.workspace_id),
    'ladder_awards', coalesce((select jsonb_agg(jsonb_build_object('log_id', l.id, 'finished_at', l.finished_at,
        'key', a.result #>> '{ladder,key}') order by l.finished_at, l.id)
      from public.awards a join public.workout_logs l on l.id = a.log_id
      where a.client_id = t.client_id and a.workspace_id = t.workspace_id
        and l.finished_at is not null and a.result #>> '{ladder,key}' is not null), '[]'::jsonb),
    'logs', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', l.id, 'workout_id', l.workout_id, 'name', l.name, 'status', l.status, 'started_at', l.started_at,
        'finished_at', l.finished_at, 'last_activity_at', l.last_activity_at, 'auto_finished', l.auto_finished,
        'revision', l.revision, 'notes', l.notes,
        'log_blocks', coalesce((
          select jsonb_agg(jsonb_build_object('id', b.id, 'position', b.position, 'kind', b.kind,
            'section_id', b.section_id, 'section_name', b.section_name, 'picked_exercise_id', b.picked_exercise_id,
            'log_exercises', coalesce((
              select jsonb_agg(jsonb_build_object('id', e.id, 'position', e.position, 'exercise_id', e.exercise_id,
                'planned_workout_exercise_id', e.planned_workout_exercise_id,
                'swapped_from_exercise_id', e.swapped_from_exercise_id, 'note', e.note,
                -- What this log measured when it differs from the library kind (null: the library kind).
                'tracking_type', e.tracking_type, 'each_side', e.each_side, 'tempo', e.tempo,
                'exercises', (select jsonb_build_object('name', x.name, 'tracking_type', x.tracking_type)
                  from public.exercises x where x.id = e.exercise_id),
                'log_sets', coalesce((
                  select jsonb_agg(jsonb_build_object('id', s.id, 'position', s.position, 'set_type', s.set_type,
                    'target_reps_min', s.target_reps_min, 'target_reps_max', s.target_reps_max,
                    'target_weight_kg', s.target_weight_kg, 'target_duration_s', s.target_duration_s,
                    'target_distance_m', s.target_distance_m, 'to_failure', s.to_failure,
                    'rest_seconds', s.rest_seconds, 'actual_reps', s.actual_reps,
                    'actual_weight_kg', s.actual_weight_kg, 'actual_duration_s', s.actual_duration_s,
                    'actual_distance_m', s.actual_distance_m, 'completed_at', s.completed_at) order by s.position)
                  from public.log_sets s where s.log_exercise_id = e.id and s.completed_at is not null
                ), '[]'::jsonb)) order by e.position)
              from public.log_exercises e where e.block_id = b.id
            ), '[]'::jsonb)) order by b.position)
          from public.log_blocks b where b.log_id = l.id
        ), '[]'::jsonb)) order by l.finished_at, l.id)
      from public.workout_logs l
      where l.client_id = t.client_id and l.workspace_id = t.workspace_id and l.status = 'completed'
    ), '[]'::jsonb))
  from public.workout_logs t where t.id = p_log_id;
$$;

revoke execute on function public.award_inputs(uuid) from public, anon, authenticated;
grant execute on function public.award_inputs(uuid) to service_role;

-- Whether a stored award gave a bonus sticker (the shared awardBonusStickers): a drop, a rare find, a landmark, a
-- Legend, or (set 2) a special.
create or replace function public.award_has_bonus_sticker(p_result jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_result ->> 'drop', '') <> ''
    or jsonb_array_length(case jsonb_typeof(p_result -> 'rare') when 'array' then p_result -> 'rare' else '[]' end) > 0
    or jsonb_array_length(case jsonb_typeof(p_result -> 'landmarks') when 'array' then p_result -> 'landmarks' else '[]' end) > 0
    or jsonb_array_length(case jsonb_typeof(p_result -> 'legends') when 'array' then p_result -> 'legends' else '[]' end) > 0
    or jsonb_array_length(case jsonb_typeof(p_result -> 'specials') when 'array' then p_result -> 'specials' else '[]' end) > 0;
$$;

revoke execute on function public.award_has_bonus_sticker(jsonb) from public, anon, authenticated;
grant execute on function public.award_has_bonus_sticker(jsonb) to service_role;

-- The bonus sticker a stored award gave, in the order the apps show them (a Legend, a special, a drop, a rare find,
-- a landmark).
create or replace function public.award_bonus_sticker_key(p_result jsonb) returns text
language sql immutable set search_path = '' as $$
  select coalesce(
    case when jsonb_typeof(p_result -> 'legends') = 'array' then p_result #>> '{legends,0}' end,
    case when jsonb_typeof(p_result -> 'specials') = 'array' then p_result #>> '{specials,0}' end,
    nullif(p_result ->> 'drop', ''),
    case when jsonb_typeof(p_result -> 'rare') = 'array' then p_result #>> '{rare,0}' end,
    case when jsonb_typeof(p_result -> 'landmarks') = 'array' then p_result #>> '{landmarks,0}' end);
$$;

revoke execute on function public.award_bonus_sticker_key(jsonb) from public, anon, authenticated;
grant execute on function public.award_bonus_sticker_key(jsonb) to service_role;
