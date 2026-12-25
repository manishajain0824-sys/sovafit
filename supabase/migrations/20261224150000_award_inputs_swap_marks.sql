-- award_inputs also sends which ticked sets were done on ANOTHER exercise, before a free swap, so award-workout leaves them
-- out of personal bests (shared doneBeforeSwapSetIds). They come as log_exercises.swapped_from, cut down to the names the
-- snapshot needs to be read and its marks (`done`); the key is null when there is no mark that holds.
--
-- The snapshot is written by the client's own app, so nothing in it is trusted. A mark is sent only when it names a set of
-- this very row, by its id, with exactly the time that set is ticked at now, and another exercise than the row's. It
-- can only leave that one set out of the client's own bests: no number, exercise or tick is ever read from it. Anything
-- malformed is skipped, never an error (that would stop the client's awards).
--
-- Only that one field is new; everything else, the security definer, empty search_path and grants are as in
-- 20261211100000_award_inputs_weight_per_side.sql. Nothing is deleted and no saved best changes: logs from before marks
-- send null and give the same awards. Deploy this BEFORE award-workout, the web app and the OTA that write and read
-- marks; an older award-workout ignores the field.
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
                'tracking_type', e.tracking_type, 'each_side', e.each_side, 'weight_per_side', e.weight_per_side, 'tempo', e.tempo,
                -- The sets done on another exercise before a swap. See the header.
                'swapped_from', (
                  select jsonb_build_object('exerciseId', e.swapped_from -> 'exerciseId',
                    'exerciseName', e.swapped_from -> 'exerciseName', 'trackingType', e.swapped_from -> 'trackingType',
                    'swappedFromExerciseId', e.swapped_from -> 'swappedFromExerciseId', 'sets', '[]'::jsonb,
                    'done', jsonb_agg(jsonb_build_object('setId', s.id, 'exerciseId', m.on_exercise,
                      'completedAt', s.completed_at) order by s.position))
                  from public.log_sets s
                  cross join lateral (
                    select d ->> 'exerciseId' as on_exercise
                    from jsonb_array_elements(case when jsonb_typeof(e.swapped_from -> 'done') = 'array'
                      then e.swapped_from -> 'done' else '[]'::jsonb end) d
                    where case when d ->> 'setId' = s.id::text and pg_input_is_valid(d ->> 'exerciseId', 'uuid')
                        and pg_input_is_valid(d ->> 'completedAt', 'timestamptz')
                      then (d ->> 'exerciseId')::uuid <> e.exercise_id and (d ->> 'completedAt')::timestamptz = s.completed_at
                      else false end
                    limit 1
                  ) m
                  where s.log_exercise_id = e.id and s.completed_at is not null
                  having count(*) > 0),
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
