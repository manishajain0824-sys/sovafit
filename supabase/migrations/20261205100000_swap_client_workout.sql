-- "Swap…" on a client's calendar workout (head coach, 5 Dec): one step that replaces a planned workout with a library
-- workout, on the same day, for the same client. Needs a security review (new security definer function).
--
-- The workout is replaced in place: the same row (id, day, created_at, so its place within the day stays put) gets the
-- library workout's name, notes, blocks, exercises, sets and substitutes. One function, one transaction: the client
-- never sees both workouts or neither. Its program links stay as they were:
--   - a program copy (assignment_id set) keeps assignment_id, planned_on and source_workout_id (the program day's
--     library workout, which Live Sync pairs copies by) and is marked customised, so Live Sync treats it as the coach's
--     hand edit for that day: it never refreshes it back, removes it, or adds the program's workout again beside it.
--     The client's plan, streak and adherence keep counting it as that program day.
--   - a single workout (no assignment) becomes an untouched copy of the new library workout (source_workout_id and
--     source_hash of it, not customised), exactly as if it had been added from the Library: "In Library" shows.
-- A client's planned swap of it ("Swap today's workout", not done yet) is dropped, as the coach's Move drops it: the
-- coach has just replaced what it was a swap of.
--
-- Refused (raises; nothing changes):
--   42501 unless the caller coaches the workout's workspace (is_coach_of: a secure coach session too), the workout's
--         client is a current client of it (is_client_in), and p_library_id is a library workout of the same workspace (read FOR SHARE, so it can't change or go while copied);
--   55000 'workout_started' when the workout has an in-progress or completed log, or the client finished another
--         workout instead of it or is training one instead now (a completed or in-progress log with replaces_workout_id). The row is locked first, so a log the client
--         starts meanwhile either waits for the swap (and starts on the new workout) or makes the swap refuse;
--   PT429 'client_paused' from the billing pause guard (a trigger on every row written here), as for any coach write.
-- Returns p_workout_id.
create function public.swap_client_workout(p_workout_id uuid, p_library_id uuid)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_workout public.workouts%rowtype;
  v_library public.workouts%rowtype;
  v_prev text := coalesce(current_setting('caltracker.system_write', true), '');
begin
  select * into v_workout from public.workouts w
  where w.id = p_workout_id and w.client_id is not null
  for update;
  if not found or not public.is_coach_of(v_workout.workspace_id)
     or not public.is_client_in(v_workout.workspace_id, v_workout.client_id) then
    raise exception 'Only a coach of this workspace can swap its clients'' workouts' using errcode = '42501';
  end if;

  select * into v_library from public.workouts w
  where w.id = p_library_id and w.client_id is null and w.workspace_id = v_workout.workspace_id
  for share;
  if not found then
    raise exception 'Pick a workout from this workspace''s library' using errcode = '42501';
  end if;

  if exists (select 1 from public.workout_logs l
             where l.workout_id = p_workout_id and l.status in ('in_progress', 'completed'))
     or exists (select 1 from public.workout_logs l
                where l.replaces_workout_id = p_workout_id and l.status in ('in_progress', 'completed')) then
    raise exception 'workout_started' using errcode = '55000',
      detail = 'This workout was started or done, so it can''t be swapped.';
  end if;

  -- A system write: the copy's rows don't count as hand edits one by one; the tracking columns are set below.
  perform set_config('caltracker.system_write', 'on', true);

  delete from public.planned_swaps s where s.workout_id = p_workout_id;
  delete from public.workout_blocks b where b.workout_id = p_workout_id;

  if v_workout.assignment_id is not null then
    update public.workouts w
    set name = v_library.name, notes = v_library.notes, customised_at = now()
    where w.id = p_workout_id;
  else
    update public.workouts w
    set name = v_library.name, notes = v_library.notes, source_workout_id = v_library.id,
      source_hash = public.workout_content_hash(v_library.id), customised_at = null
    where w.id = p_workout_id;
  end if;

  perform public.copy_workout_children(v_library.id, p_workout_id);
  perform set_config('caltracker.system_write', v_prev, true);
  return p_workout_id;
end;
$$;
revoke execute on function public.swap_client_workout(uuid, uuid) from public, anon;
grant execute on function public.swap_client_workout(uuid, uuid) to authenticated;
