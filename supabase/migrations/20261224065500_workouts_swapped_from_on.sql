-- workouts.swapped_from_on: the day the CLIENT first swapped this workout from (null: not swapped, or back on that day).
-- The phone will show a small icon on such a workout. planned_on can't tell: a coach's move leaves it unchanged too, and
-- workouts without a program have none.
--
--   * swap_workout_days sets it to the old day on the first swap, keeps it on later ones, and clears it when the workout
--     lands back on that day (Undo is a swap back).
--   * Any other change of scheduled_on (the coach's calendar, a function, a system write) clears it.
--   * A new row (every copy is one) starts without it, and a direct write is reset, whoever makes it.
-- Additive: existing rows stay null, no policy or grant changes. Must be live before the phone update that reads it.

set local lock_timeout = '5s';

alter table public.workouts add column swapped_from_on date;
comment on column public.workouts.swapped_from_on is
  'The day the client first swapped this workout from; null when not swapped or back on that day. Written only by the workouts_swapped_from trigger.';

-- The only writer of the column. A trigger of its own, not part of mark_workout_changed: that one lets system writes set
-- the tracking columns themselves and doesn't run on inserts. caltracker.client_day_swap is a setting of the current
-- transaction, on only while swap_workout_days moves the rows; the API can't set it (as caltracker.system_write).
create function private.track_workout_swapped_from() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.swapped_from_on := null;
  elsif new.scheduled_on is not distinct from old.scheduled_on then
    new.swapped_from_on := old.swapped_from_on;
  elsif coalesce(current_setting('caltracker.client_day_swap', true), '') = 'on' then
    new.swapped_from_on := nullif(coalesce(old.swapped_from_on, old.scheduled_on), new.scheduled_on);
  else
    new.swapped_from_on := null;
  end if;
  return new;
end;
$$;
revoke execute on function private.track_workout_swapped_from() from public, anon, authenticated, service_role;

create trigger workouts_swapped_from before insert or update on public.workouts
  for each row execute function private.track_workout_swapped_from();

-- swap_workout_days as in 20261210100000, plus the setting around its update. Same signature; grants are kept.
create or replace function public.swap_workout_days(p_day_a date, p_day_b date)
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

  perform set_config('caltracker.client_day_swap', 'on', true);
  return query
  update public.workouts w
  set scheduled_on = case when w.scheduled_on = p_day_a then p_day_b else p_day_a end
  where w.id = any (v_ids)
  returning w.id, w.scheduled_on;
  perform set_config('caltracker.client_day_swap', '', true);
end;
$$;
