-- A client's kept copy (today, or yesterday in another time zone) can hold a different workout from the program day its
-- date now points at, after a coach moved or replaced that day (Live Sync keeps started/done/today copies). Its
-- alternates must be those of the workout it holds (source_workout_id): the date's program day when that day still holds
-- the source, else the nearest day of the same program week that does, else none. Normal copies are unchanged.
-- Deploy: migration first; no app change. Same signature, security definer, search_path '', guards unchanged.
create or replace function private.workout_alternate_ids(p_workout_id uuid)
returns table (workout_id uuid, pos smallint)
language sql stable security definer set search_path = '' as $$
  with base as (
    select w.workspace_id, w.source_workout_id, a.program_id,
      ((coalesce(w.planned_on, w.scheduled_on) - a.start_date) / 7 + 1) as wk,
      ((coalesce(w.planned_on, w.scheduled_on) - a.start_date) % 7 + 1) as dy
    from public.workouts w
    join public.program_assignments a on a.id = w.assignment_id and a.workspace_id = w.workspace_id
    where w.id = p_workout_id and w.client_id is not null
      and coalesce(w.planned_on, w.scheduled_on) >= a.start_date
  ), slot as (
    select b.*, case
      when b.source_workout_id is null
        or exists (select 1 from public.program_workouts pw
                   where pw.program_id = b.program_id and pw.week = b.wk and pw.day = b.dy
                     and pw.workout_id = b.source_workout_id) then b.dy
      else (select pw.day from public.program_workouts pw
            where pw.program_id = b.program_id and pw.week = b.wk and pw.workout_id = b.source_workout_id
            order by abs(pw.day - b.dy), pw.day limit 1)
    end as use_day
    from base b
  )
  select pa.workout_id, pa.position
  from slot s
  join public.program_workout_alternates pa on pa.program_id = s.program_id and pa.week = s.wk and pa.day = s.use_day
  join public.workouts lib on lib.id = pa.workout_id and lib.client_id is null and lib.workspace_id = s.workspace_id
  where pa.workout_id is distinct from s.source_workout_id
  order by pa.position, pa.workout_id;
$$;
revoke execute on function private.workout_alternate_ids(uuid) from public, anon, authenticated, service_role;
