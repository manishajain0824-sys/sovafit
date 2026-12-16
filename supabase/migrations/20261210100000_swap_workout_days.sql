-- Trade two days' workouts (Luis #50, owner approved 10 Dec 2026): in the client's Workouts week list, dragging one
-- day's workout onto another swaps the two days. Until now a swap only replaced today's workout (set_planned_swap).
--
-- swap_workout_days(p_day_a, p_day_b) moves every workout the CALLER has on day A to day B and every one on day B to
-- day A, in one statement (atomic). A rest day (no workout) on one side just moves the other day's workouts there.
-- Refused (nothing changes):
--   * not signed in, or the same day twice, or neither day has a workout of the caller's;
--   * a day before the client's today (past and missed days stay as they were, #71), in the client's time zone;
--   * a day with a workout that has any log (started, done or swapped: not discarded), by workout_id or replaces_workout_id;
--   * the coach's switch (client_settings.allow_workout_swap) off for any workspace involved.
-- Only the caller's own client copies are touched (client_id = auth.uid(); never library workouts or other clients').
-- The workouts' own triggers do the rest: planned swaps of moved workouts go (a swap is for one day), the copy is
-- marked customised (Live Sync leaves it alone; planned_on, the program day, is unchanged) and live-sync stamps change.

create function public.swap_workout_days(p_day_a date, p_day_b date)
returns table (workout_id uuid, scheduled_on date)
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_ids uuid[];
  v_ws uuid;
begin
  if v_uid is null then
    raise exception 'Sign in to swap days' using errcode = '42501';
  end if;
  -- One trade per client at a time: overlapping (A,B) and (B,C) trades would each judge the days before the other
  -- moved anything and could leave B with two days' workouts. Released at the end of the transaction.
  perform pg_advisory_xact_lock(hashtext('swap_workout_days:' || v_uid::text));
  if p_day_a is null or p_day_b is null or p_day_a = p_day_b then
    raise exception 'Choose two different days' using errcode = '22023';
  end if;

  -- Lock the caller's workouts of both days (in id order, so two taps can't deadlock) before judging them.
  select coalesce(array_agg(x.id order by x.id), '{}') into v_ids from (
    select w.id from public.workouts w
    where w.client_id = v_uid and w.scheduled_on in (p_day_a, p_day_b)
      and public.is_client_in(w.workspace_id, v_uid)
    order by w.id for update
  ) x;
  if cardinality(v_ids) = 0 then
    raise exception 'There is no workout on either day' using errcode = '22023';
  end if;

  -- The coach's switch, per workspace involved (alternates need none, but a day trade is a swap of coach workouts).
  for v_ws in select distinct w.workspace_id from public.workouts w where w.id = any (v_ids) loop
    if not coalesce((select s.allow_workout_swap from public.client_settings s
        where s.workspace_id = v_ws and s.user_id = v_uid for share), false) then
      raise exception 'Your coach hasn''t turned on swapping' using errcode = '42501';
    end if;
    if least(p_day_a, p_day_b) < public.client_today(v_uid, v_ws) then
      raise exception 'Past days can''t be changed' using errcode = '22023';
    end if;
  end loop;

  if exists (
    select 1 from public.workout_logs l
    where (l.workout_id = any (v_ids) or l.replaces_workout_id = any (v_ids)) and l.status <> 'discarded'
  ) then
    raise exception 'A workout on one of those days was already started or done' using errcode = '22023';
  end if;

  return query
  update public.workouts w
  set scheduled_on = case when w.scheduled_on = p_day_a then p_day_b else p_day_a end
  where w.id = any (v_ids)
  returning w.id, w.scheduled_on;
end;
$$;
revoke execute on function public.swap_workout_days(date, date) from public, anon, authenticated, service_role;
grant execute on function public.swap_workout_days(date, date) to authenticated;
