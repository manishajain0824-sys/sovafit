-- Planner whole-day swap (painter P14a; sovafit-ops/plans/painter/build-plan.md §4, frames 8-9): trade the contents of
-- two days of one program week in one call, so a failure never leaves a half swap and Live Sync never sees one.
--
-- swap_program_days(program, week, day_a, day_b) moves every program_workouts row of day A to day B and back (one
-- UPDATE; each row keeps its id, position and workout) and trades the two days' alternates the same way. A rest day
-- (no rows) on either side works: the other day's rows just move there. Returns how many program_workouts rows moved.
--
-- Security invoker: RLS and the existing column grants decide, as for a hand edit in the Planner.
--   * programs / program_workouts / program_workout_alternates are coach-only (my_coach_workspaces) and carry the
--     restrictive coach_two_step policy, so another workspace's coach, a client, or a coach before two-step finds no
--     program (42501) and moves nothing.
--   * program_workouts: authenticated may update (week, day, position), so the day trade is a plain UPDATE.
--   * program_workout_alternates: authenticated may only update (position), so the alternates are deleted and
--     re-inserted with the other day (same id, position and workout) instead of widening that grant. Their deferred
--     drop-swaps trigger runs at commit, after the re-insert, so a client's planned alternate swap survives when its
--     alternate is still one of its day, and goes (as for any coach edit) when it is not.
-- Live Sync: program_workouts_live_sync queues the program once per transaction (program_live_sync_queue is keyed by
-- (xact, program)), so clients get one sync of the finished swap at commit.
-- Execute: authenticated only (not anon, not service_role, which bypasses RLS).
--
-- Additive: one new function; no table, column, policy or grant change. Older web builds never call it.

set local lock_timeout = '5s';

create function public.swap_program_days(p_program_id uuid, p_week smallint, p_day_a smallint, p_day_b smallint)
returns integer
language plpgsql security invoker set search_path = '' as $$
declare
  v_weeks smallint;
  v_moved integer;
  v_alts jsonb;
begin
  if p_program_id is null then
    raise exception 'Program not found.' using errcode = '42501';
  end if;
  -- RLS: only a coach (past two-step) of the program's workspace sees it.
  select p.weeks into v_weeks from public.programs p where p.id = p_program_id;
  if not found then
    raise exception 'Program not found.' using errcode = '42501';
  end if;
  if p_week is null or p_week not between 1 and v_weeks
     or p_day_a is null or p_day_a not between 1 and 7 or p_day_b is null or p_day_b not between 1 and 7 then
    raise exception 'Pick two days of this program.' using errcode = '22023';
  end if;
  if p_day_a = p_day_b then
    raise exception 'Pick two different days.' using errcode = '22023';
  end if;

  -- Two swaps of the same program run one after the other.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('swap_program_days:' || p_program_id::text));

  update public.program_workouts pw
  set day = case when pw.day = p_day_a then p_day_b else p_day_a end
  where pw.program_id = p_program_id and pw.week = p_week and pw.day in (p_day_a, p_day_b);
  get diagnostics v_moved = row_count;

  with gone as (
    delete from public.program_workout_alternates a
    where a.program_id = p_program_id and a.week = p_week and a.day in (p_day_a, p_day_b)
    returning a.id, a.day, a.position, a.workout_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'day', g.day, 'position', g.position,
    'workout_id', g.workout_id)), '[]'::jsonb)
  into v_alts from gone g;

  insert into public.program_workout_alternates (id, program_id, week, day, position, workout_id)
  select (x ->> 'id')::uuid, p_program_id, p_week,
    case when (x ->> 'day')::smallint = p_day_a then p_day_b else p_day_a end,
    (x ->> 'position')::smallint, (x ->> 'workout_id')::uuid
  from jsonb_array_elements(v_alts) x;

  return v_moved;
end;
$$;
revoke execute on function public.swap_program_days(uuid, smallint, smallint, smallint) from public, anon, service_role;
grant execute on function public.swap_program_days(uuid, smallint, smallint, smallint) to authenticated;

comment on function public.swap_program_days(uuid, smallint, smallint, smallint) is
  'Trades the workouts and alternates of two days of one program week, atomically. Coach of the program only (RLS).';
