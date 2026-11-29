-- Coach billing, step 1, part 4: the pause guard on coach writes (spec 6).
-- Inactive while app_config.billing_enforced = false: the trigger returns before any lookup.
--
-- While billing is enforced, a coach of the workspace can't create or edit a paused client's workouts (and their
-- blocks, exercises and sets), program assignments, tasks, forms, assessments, nutrition targets or workout logs.
-- Raises SQLSTATE PT429 with message 'client_paused'. Never stopped:
--   - library templates (workouts.client_id null) and their child rows;
--   - the client's own writes (auth.uid() is the row's client);
--   - the service role and callers with no JWT (auth.uid() null): invite acceptance, migrations, cron;
--   - messages, notes (client_notes), goals, and removing a client (none of those tables is guarded).
-- Deletes are not guarded. Live Program Sync is not exempted here; making it skip paused clients is Step 4.

create schema if not exists private;

-- True unless billing is enforced and the client is paused in the workspace.
create function private.coach_can_write_for(p_ws uuid, p_client uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select not (private.billing_enforced() and private.is_paused(p_ws, p_client));
$$;

-- One function for all guarded tables; TG_TABLE_NAME decides how to find the row's client.
--   workouts, program_assignments, client_tasks, client_forms, assessments, nutrition_targets, workout_logs:
--     the row's own (workspace_id, client_id); client_id null (library workout, unattached form) -> not checked.
--   workout_blocks -> workouts (workout_id); workout_exercises -> workout_blocks (block_id) -> workouts;
--   workout_sets -> workout_exercises (workout_exercise_id) -> workouts. Resolved through the parent, not the row's
--     copied workspace_id / client_id: those are filled on insert by *_inherit_owner, which fires after this trigger
--     (triggers fire in name order).
create function private.billing_pause_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid;
  v_ws uuid;
  v_client uuid;
begin
  if not private.billing_enforced() then
    return new;
  end if;

  v_uid := auth.uid();
  if v_uid is null or coalesce(auth.jwt() ->> 'role', '') = 'service_role' then
    return new;
  end if;

  if tg_table_name = 'workout_blocks' then
    select w.workspace_id, w.client_id into v_ws, v_client
    from public.workouts w where w.id = new.workout_id;
  elsif tg_table_name = 'workout_exercises' then
    select w.workspace_id, w.client_id into v_ws, v_client
    from public.workout_blocks b join public.workouts w on w.id = b.workout_id
    where b.id = new.block_id;
  elsif tg_table_name = 'workout_sets' then
    select w.workspace_id, w.client_id into v_ws, v_client
    from public.workout_exercises we join public.workouts w on w.id = we.workout_id
    where we.id = new.workout_exercise_id;
  elsif tg_table_name in ('workouts', 'program_assignments', 'client_tasks', 'client_forms', 'assessments',
                          'nutrition_targets', 'workout_logs') then
    v_ws := new.workspace_id;
    v_client := new.client_id;
  else
    raise exception 'billing_pause_guard() is not for table %', tg_table_name;
  end if;

  -- Library rows, a missing parent (the insert fails on its own), the client's own writes.
  if v_client is null or v_ws is null or v_client = v_uid then
    return new;
  end if;

  if private.is_paused(v_ws, v_client) and public.is_coach_of(v_ws) then
    raise exception 'client_paused' using errcode = 'PT429',
      detail = 'This client is paused. Unpause them (or upgrade) to edit their training.';
  end if;

  return new;
end;
$$;

revoke execute on function private.coach_can_write_for(uuid, uuid), private.billing_pause_guard()
  from public, anon, authenticated;

create trigger billing_pause_guard before insert or update on public.workouts
  for each row execute function private.billing_pause_guard();
create trigger billing_pause_guard before insert or update on public.workout_blocks
  for each row execute function private.billing_pause_guard();
create trigger billing_pause_guard before insert or update on public.workout_exercises
  for each row execute function private.billing_pause_guard();
create trigger billing_pause_guard before insert or update on public.workout_sets
  for each row execute function private.billing_pause_guard();
create trigger billing_pause_guard before insert or update on public.program_assignments
  for each row execute function private.billing_pause_guard();
create trigger billing_pause_guard before insert or update on public.client_tasks
  for each row execute function private.billing_pause_guard();
create trigger billing_pause_guard before insert or update on public.client_forms
  for each row execute function private.billing_pause_guard();
create trigger billing_pause_guard before insert or update on public.assessments
  for each row execute function private.billing_pause_guard();
create trigger billing_pause_guard before insert or update on public.nutrition_targets
  for each row execute function private.billing_pause_guard();
create trigger billing_pause_guard before insert or update on public.workout_logs
  for each row execute function private.billing_pause_guard();
