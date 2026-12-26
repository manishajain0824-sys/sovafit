-- After a swap, "Last time" and the suggested weights leave out the sets done on the OTHER exercise. A log row carries one
-- exercise, so squats at 100 kg ticked before a swap to leg press read as leg press at 100 the next time.
--
-- The rule is the one award_inputs (20261224150000) and the shared doneBeforeSwapSetIds use for personal bests: the app
-- marks each ticked set with the exercise it was done on (log_exercises.swapped_from.done). A set is left out only while
-- its mark names this very set, with exactly the time it is ticked at now, and another exercise than the row's. No mark
-- (every log from before marks, or swapped on an older build) counts as it always did. The client's own app writes the
-- marks, so nothing in them is trusted: a mark can only leave out a set of its own row, and a malformed one is skipped.
--
-- - last_results, coach_last_results: such a set is not returned, and a workout with only such sets is passed over for
--   the one before it.
-- - progression_history: a workout with only such sets is no session. In one with some, the set keeps its place (rep
--   ranges go by place) but as not done and without numbers: it never sets or lowers a weight, and since a step up needs every
--   working set done, a workout swapped half way holds the weight.
--
-- Bodies otherwise as in 20261202120300 (last_results), 20261106012000 (coach_last_results) and 20261214300000
-- (progression_history): same arguments, columns, security mode, empty search_path and grants. Reads only: no saved
-- row changes. Any app version can call them, so this can deploy before the web app and the OTA.

create function public.log_set_on_other_exercise(p_exercise_id uuid, p_swapped_from jsonb, p_set_id uuid, p_completed_at timestamptz)
returns boolean
language sql stable security invoker set search_path = '' as $$
  select p_completed_at is not null and exists (
    select 1
    from jsonb_array_elements(case when jsonb_typeof(p_swapped_from -> 'done') = 'array'
      then p_swapped_from -> 'done' else '[]'::jsonb end) d
    where case when d ->> 'setId' = p_set_id::text and pg_input_is_valid(d ->> 'exerciseId', 'uuid')
        and pg_input_is_valid(d ->> 'completedAt', 'timestamptz')
      then (d ->> 'exerciseId')::uuid <> p_exercise_id and (d ->> 'completedAt')::timestamptz = p_completed_at
      else false end);
$$;

comment on function public.log_set_on_other_exercise(uuid, jsonb, uuid, timestamptz) is
  'Whether a ticked set was done on another exercise before a swap to this one, by its mark in swapped_from.done. Reads no table.';

-- last_results and coach_last_results run as the caller, so signed-in users need it.
revoke execute on function public.log_set_on_other_exercise(uuid, jsonb, uuid, timestamptz) from public, anon;
grant execute on function public.log_set_on_other_exercise(uuid, jsonb, uuid, timestamptz) to authenticated;

create or replace function public.last_results(p_exercise_ids uuid[])
returns table (exercise_id uuid, finished_at timestamptz, set_type public.set_type, actual_reps smallint,
  actual_weight_kg numeric, actual_duration_s integer, actual_distance_m numeric, "position" smallint,
  actual_incline_pct numeric, actual_level smallint)
language sql stable security invoker set search_path = '' as $$
  with latest as (
    select distinct on (le.exercise_id) le.exercise_id, l.id as log_id, l.finished_at
    from public.log_exercises le
    join public.workout_logs l on l.id = le.log_id
    where le.exercise_id = any (p_exercise_ids)
      and le.client_id = (select auth.uid())
      and l.client_id = (select auth.uid())
      and l.status = 'completed'
      and exists (select 1 from public.log_sets s where s.log_exercise_id = le.id and s.completed_at is not null
        and not public.log_set_on_other_exercise(le.exercise_id, le.swapped_from, s.id, s.completed_at))
    order by le.exercise_id, l.finished_at desc, l.id
  )
  select latest.exercise_id, latest.finished_at, s.set_type, s.actual_reps, s.actual_weight_kg,
    s.actual_duration_s, s.actual_distance_m, s.position, s.actual_incline_pct, s.actual_level
  from latest
  join public.log_exercises le on le.log_id = latest.log_id and le.exercise_id = latest.exercise_id
  join public.log_blocks b on b.id = le.block_id
  join public.log_sets s on s.log_exercise_id = le.id and s.completed_at is not null
    and not public.log_set_on_other_exercise(le.exercise_id, le.swapped_from, s.id, s.completed_at)
  order by latest.exercise_id, b.position, le.position, s.position;
$$;

revoke execute on function public.last_results(uuid[]) from public, anon;
grant execute on function public.last_results(uuid[]) to authenticated;

create or replace function public.coach_last_results(p_client_id uuid, p_exercise_ids uuid[])
returns table (exercise_id uuid, finished_at timestamptz, set_type public.set_type, actual_reps smallint,
  actual_weight_kg numeric, actual_duration_s integer, actual_distance_m numeric, "position" smallint)
language sql stable security invoker set search_path = '' as $$
  with latest as (
    select distinct on (le.exercise_id) le.exercise_id, l.id as log_id, l.finished_at
    from public.log_exercises le
    join public.workout_logs l on l.id = le.log_id
    where le.exercise_id = any (p_exercise_ids)
      and le.client_id = p_client_id
      and l.client_id = p_client_id
      and l.status = 'completed'
      and exists (select 1 from public.log_sets s where s.log_exercise_id = le.id and s.completed_at is not null
        and not public.log_set_on_other_exercise(le.exercise_id, le.swapped_from, s.id, s.completed_at))
    order by le.exercise_id, l.finished_at desc, l.id
  )
  select latest.exercise_id, latest.finished_at, s.set_type, s.actual_reps, s.actual_weight_kg,
    s.actual_duration_s, s.actual_distance_m, s.position
  from latest
  join public.log_exercises le on le.log_id = latest.log_id and le.exercise_id = latest.exercise_id
  join public.log_blocks b on b.id = le.block_id
  join public.log_sets s on s.log_exercise_id = le.id and s.completed_at is not null
    and not public.log_set_on_other_exercise(le.exercise_id, le.swapped_from, s.id, s.completed_at)
  order by latest.exercise_id, b.position, le.position, s.position;
$$;

revoke execute on function public.coach_last_results(uuid, uuid[]) from public, anon;
grant execute on function public.coach_last_results(uuid, uuid[]) to authenticated;

create or replace function public.progression_history(p_workout_id uuid, p_exercise_ids uuid[])
returns table (exercise_id uuid, session integer, set_type public.set_type, completed boolean,
  actual_reps smallint, actual_weight_kg numeric, primary_muscles text[])
language sql stable security definer set search_path = '' as $$
  with wk as (
    select w.id, w.workspace_id, w.client_id
    from public.workouts w
    join public.program_assignments a on a.id = w.assignment_id
    join public.programs p on p.id = a.program_id
    where w.id = p_workout_id
      and w.client_id is not null
      and p.auto_progression
      and (public.is_coach_of(w.workspace_id)
        or (w.client_id = (select auth.uid()) and public.is_client_in(w.workspace_id, w.client_id)))
  ),
  done as (
    -- Exercises of a log with at least one set done on them: the sessions that count.
    select le.id as log_exercise_id, le.exercise_id, l.id as log_id, l.finished_at
    from wk
    join public.workout_logs l on l.client_id = wk.client_id and l.workspace_id = wk.workspace_id
    join public.log_exercises le on le.log_id = l.id
    where l.status = 'completed'
      and l.workout_id is distinct from wk.id
      and l.finished_at >= now() - interval '8 weeks'
      and le.exercise_id = any (p_exercise_ids)
      and exists (select 1 from public.log_sets s where s.log_exercise_id = le.id and s.completed_at is not null
        and not public.log_set_on_other_exercise(le.exercise_id, le.swapped_from, s.id, s.completed_at))
  ),
  ranked as (
    select x.exercise_id, x.log_id,
      row_number() over (partition by x.exercise_id order by x.finished_at desc, x.log_id) as session
    from (select distinct d.exercise_id, d.log_id, d.finished_at from done d) x
  )
  select r.exercise_id, r.session::integer, s.set_type, s.completed_at is not null and not o.other,
    case when not o.other then s.actual_reps end, case when not o.other then s.actual_weight_kg end, e.primary_muscles
  from ranked r
  join done d on d.log_id = r.log_id and d.exercise_id = r.exercise_id
  join public.log_exercises le on le.id = d.log_exercise_id
  join public.log_blocks b on b.id = le.block_id
  join public.log_sets s on s.log_exercise_id = le.id
  cross join lateral (select public.log_set_on_other_exercise(le.exercise_id, le.swapped_from, s.id, s.completed_at) as other) o
  join public.exercises e on e.id = r.exercise_id
  where r.session <= 2
  order by r.exercise_id, r.session, b.position, le.position, s.position;
$$;

revoke execute on function public.progression_history(uuid, uuid[]) from public, anon;
grant execute on function public.progression_history(uuid, uuid[]) to authenticated;
