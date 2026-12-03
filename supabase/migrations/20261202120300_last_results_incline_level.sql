-- Last time for cardio (review of PR #160): last_results also returns each set's done incline and machine level, so
-- the phone's "Last time" line, its pre-fill and "Use these numbers" fill them like time and distance.
--
-- The body is the 20261105000800_log_functions.sql version unchanged, with actual_incline_pct and actual_level added
-- as the LAST two columns: a build that doesn't know them (build 19, older OTA bundles) reads its columns by name and
-- never sees them. A function's result columns can't be changed in place, so it is dropped and re-created in one
-- transaction (no moment without it), with the same arguments, security invoker, search_path and grants.
drop function public.last_results(uuid[]);

create function public.last_results(p_exercise_ids uuid[])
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
      and exists (select 1 from public.log_sets s where s.log_exercise_id = le.id and s.completed_at is not null)
    order by le.exercise_id, l.finished_at desc, l.id
  )
  select latest.exercise_id, latest.finished_at, s.set_type, s.actual_reps, s.actual_weight_kg,
    s.actual_duration_s, s.actual_distance_m, s.position, s.actual_incline_pct, s.actual_level
  from latest
  join public.log_exercises le on le.log_id = latest.log_id and le.exercise_id = latest.exercise_id
  join public.log_blocks b on b.id = le.block_id
  join public.log_sets s on s.log_exercise_id = le.id and s.completed_at is not null
  order by latest.exercise_id, b.position, le.position, s.position;
$$;

revoke execute on function public.last_results(uuid[]) from public, anon;
grant execute on function public.last_results(uuid[]) to authenticated;
