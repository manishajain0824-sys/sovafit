-- Last time wins over an unchanged plan weight: last_results and coach_last_results also return the plan's weight each set
-- had in that session (log_sets.target_weight_kg), so the pre-fill can tell whether the coach's number has changed since.
--
-- A new out column needs drop + create. Bodies, security mode (invoker), empty search_path and grants are as in
-- 20261224190000; the column comes last, so older app and web builds are unaffected. Reads only. Can deploy before the
-- web app and the OTA.

drop function public.last_results(uuid[]);
drop function public.coach_last_results(uuid, uuid[]);

create function public.last_results(p_exercise_ids uuid[])
returns table (exercise_id uuid, finished_at timestamptz, set_type public.set_type, actual_reps smallint,
  actual_weight_kg numeric, actual_duration_s integer, actual_distance_m numeric, "position" smallint,
  actual_incline_pct numeric, actual_level smallint, target_weight_kg numeric)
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
    s.actual_duration_s, s.actual_distance_m, s.position, s.actual_incline_pct, s.actual_level,
    s.target_weight_kg
  from latest
  join public.log_exercises le on le.log_id = latest.log_id and le.exercise_id = latest.exercise_id
  join public.log_blocks b on b.id = le.block_id
  join public.log_sets s on s.log_exercise_id = le.id and s.completed_at is not null
    and not public.log_set_on_other_exercise(le.exercise_id, le.swapped_from, s.id, s.completed_at)
  order by latest.exercise_id, b.position, le.position, s.position;
$$;

revoke execute on function public.last_results(uuid[]) from public, anon;
grant execute on function public.last_results(uuid[]) to authenticated;

create function public.coach_last_results(p_client_id uuid, p_exercise_ids uuid[])
returns table (exercise_id uuid, finished_at timestamptz, set_type public.set_type, actual_reps smallint,
  actual_weight_kg numeric, actual_duration_s integer, actual_distance_m numeric, "position" smallint, target_weight_kg numeric)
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
    s.actual_duration_s, s.actual_distance_m, s.position, s.target_weight_kg
  from latest
  join public.log_exercises le on le.log_id = latest.log_id and le.exercise_id = latest.exercise_id
  join public.log_blocks b on b.id = le.block_id
  join public.log_sets s on s.log_exercise_id = le.id and s.completed_at is not null
    and not public.log_set_on_other_exercise(le.exercise_id, le.swapped_from, s.id, s.completed_at)
  order by latest.exercise_id, b.position, le.position, s.position;
$$;

revoke execute on function public.coach_last_results(uuid, uuid[]) from public, anon;
grant execute on function public.coach_last_results(uuid, uuid[]) to authenticated;
