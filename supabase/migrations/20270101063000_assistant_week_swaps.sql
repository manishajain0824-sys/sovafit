-- Sova (the coach's assistant) said "missed" for a planned workout the client had swapped and done; Home says done.
-- A swap's log has no workout_id, only replaces_workout_id (20261129100000), which assistant_read_week didn't look at.
--
-- assistant_read_week, as in 20261231230000_assistant_client_switch.sql, except:
--   done         also true when a swap was finished in its place.
--   left_undone  new: not done, and no swap chosen for it (planned_swaps). Missed, once its day has passed and if the
--                client had joined: the website applies those two with the coach's own dates, as Home does.
-- As on Home (workoutSwap in packages/shared/src/coach-home/home.ts), a swap counts only while the planned workout has
-- no log of its own in progress. That there was a swap, and its name, are not returned.
--
-- Same arguments, access checks and grants; still runs as the caller, so every table's own rules apply. No data
-- changes. Release order: this migration, then the website. Today's website ignores the new column.
set lock_timeout = '5s';

-- A new result column needs a new function; both statements are in one transaction, so there is no moment without it.
drop function public.assistant_read_week(uuid, uuid, date, date);
create function public.assistant_read_week(p_workspace uuid, p_client uuid, p_from date, p_to date)
returns table (scheduled_on date, name text, done boolean, left_undone boolean)
language plpgsql stable security invoker set search_path = '' as $$
begin
  if public.assistant_client_allowed(p_workspace, p_client) is not true then
    raise exception 'client_not_allowed' using errcode = '42501';
  end if;
  return query
    select w.scheduled_on, w.name,
      own.finished or (not own.running and swap.finished),
      not own.finished and (own.running or not (swap.finished or swap.chosen))
    from public.workouts w
    cross join lateral (
      select coalesce(bool_or(l.status = 'completed'), false) as finished,
        coalesce(bool_or(l.status = 'in_progress'), false) as running
      from public.workout_logs l where l.workout_id = w.id) own
    cross join lateral (
      select exists (select 1 from public.workout_logs l
          where l.replaces_workout_id = w.id and l.client_id = w.client_id and l.workspace_id = w.workspace_id
            and l.status = 'completed') as finished,
        exists (select 1 from public.planned_swaps s where s.workout_id = w.id) as chosen) swap
    where w.workspace_id = p_workspace and w.client_id = p_client and w.scheduled_on between p_from and p_to
    order by w.scheduled_on, w.id;
end;
$$;
revoke execute on function public.assistant_read_week(uuid, uuid, date, date) from public, anon, service_role;
grant execute on function public.assistant_read_week(uuid, uuid, date, date) to authenticated;
