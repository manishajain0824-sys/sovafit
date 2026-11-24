-- The 21 dinosaurs on the weight ladder and the 23 Legends (product owner, 2026-11-24; docs/design/collection.md).
-- The rules live in packages/shared (planAward); award-workout grants them. Nothing already awarded changes.
--
-- Build 13 and older phones crash drawing a sticker they have no art for (their stickerImage throws on an unknown
-- key: on the reveal card, the summary's sticker row and community posts). So the server grants none of the new
-- stickers until every phone in use knows them:
--
-- 1. app_config.new_stickers_min_build (new): the first build that knows the new stickers (14). The new stickers are
--    on once app_config.ios_min_build is at least this, i.e. once every older phone sees the "update the app"
--    screen. Null turns them off whatever the minimum build (a kill switch). Readable like the rest of app_config.
-- 2. new_stickers_on() (new): that rule, for award_inputs.
-- 3. award_bonus_queue.kind also allows 'legend': a Legend is a bonus like a rare find (at most one bonus per
--    workout; the others wait). While the new stickers are off, a waiting Legend is neither given nor dropped.
-- 4. award_inputs (from 20261110008000) also sends new_stickers. Otherwise unchanged. An award-workout deployed
--    before this change ignores it; one deployed after it treats a missing value as off.

alter table public.app_config
  add column new_stickers_min_build int check (new_stickers_min_build > 0);

comment on column public.app_config.new_stickers_min_build is
  'First iOS build that knows the dinosaurs and Legends. They are granted once ios_min_build >= this; null = off.';

update public.app_config set new_stickers_min_build = 14;

create function public.new_stickers_on() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select c.new_stickers_min_build is not null and c.ios_min_build >= c.new_stickers_min_build
    from public.app_config c limit 1), false);
$$;

revoke execute on function public.new_stickers_on() from public, anon, authenticated;
grant execute on function public.new_stickers_on() to service_role;

alter table public.award_bonus_queue drop constraint award_bonus_queue_kind_check;
alter table public.award_bonus_queue add constraint award_bonus_queue_kind_check
  check (kind in ('milestone', 'legend', 'landmark', 'rare', 'drop'));

create or replace function public.award_inputs(p_log_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'log', jsonb_build_object('id', t.id, 'client_id', t.client_id, 'workspace_id', t.workspace_id,
      'status', t.status, 'revision', t.revision,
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
