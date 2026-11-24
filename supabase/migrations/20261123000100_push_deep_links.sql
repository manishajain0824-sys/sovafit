-- Push deep links: a tapped "workout assigned" push opens that workout (its preview), not the Workouts tab.
-- The push's data gains workoutId (optional in PushData['workout_assigned'], so rows queued before this, and older
-- app builds, keep working: no id still opens /workouts; the route sent is /workout/<id>, which every build accepts).
--
-- * A single workout: its own id.
-- * A program: its first workout from the client's today on (else its first one). The assignment row is inserted
--   before its copies (assign_program), so the copies fill the id in on the still-unsent push as they are inserted.

create or replace function private.push_on_single_workout() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
begin
  if new.client_id is null or new.assignment_id is not null or v_actor is null or v_actor = new.client_id
     or not private.push_is_coach(new.workspace_id, v_actor) then
    return null;
  end if;
  perform private.push_enqueue(new.client_id, new.workspace_id, 'workout_assigned', 'workout_assigned:' || new.id,
    jsonb_build_object('actorName', private.push_first_name(v_actor), 'name', new.name, 'workoutId', new.id));
  return null;
end;
$$;
revoke execute on function private.push_on_single_workout() from public, anon, authenticated, service_role;

-- A program's copy inserted: point its unsent "assigned" push at the program's first workout from today on.
create function private.push_assignment_first_workout() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_today date;
  v_first uuid;
begin
  if not exists (
    select 1 from public.push_outbox o
    where o.user_id = new.client_id and o.type = 'workout_assigned'
      and o.group_key = 'workout_assigned:' || new.assignment_id and o.sent_at is null
  ) then
    return null;
  end if;
  v_today := private.push_client_today(new.client_id, new.workspace_id);
  select w.id into v_first from public.workouts w
  where w.assignment_id = new.assignment_id and w.client_id = new.client_id
  order by (w.scheduled_on < v_today), w.scheduled_on, w.created_at, w.id
  limit 1;
  update public.push_outbox o set data = o.data || jsonb_build_object('workoutId', v_first)
  where o.user_id = new.client_id and o.type = 'workout_assigned'
    and o.group_key = 'workout_assigned:' || new.assignment_id and o.sent_at is null
    and o.data ->> 'workoutId' is distinct from v_first::text;
  return null;
end;
$$;
revoke execute on function private.push_assignment_first_workout() from public, anon, authenticated, service_role;
create trigger workouts_push_assignment_first after insert on public.workouts
  for each row when (new.assignment_id is not null and new.client_id is not null)
  execute function private.push_assignment_first_workout();
