-- swap_alternate_workout also returns each exercise's library equipment, as WORKOUT_TREE_SELECT now does (#654), so a
-- log started from a swapped-in alternate works out "weight per side" from the equipment (one-bell rule, B5) the same
-- way as a planned workout, not from a stale saved flag. Same checks, same shape otherwise; grants restated.
create or replace function public.swap_alternate_workout(p_workout_id uuid, p_alternate_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_tree jsonb;
begin
  if v_uid is null or not exists (
    select 1 from public.workouts w
    where w.id = p_workout_id and w.client_id = v_uid and public.is_client_in(w.workspace_id, v_uid)
      and w.scheduled_on between public.client_today(v_uid, w.workspace_id) - 1 and public.client_today(v_uid, w.workspace_id) + 1
  ) or not exists (select 1 from private.workout_alternate_ids(p_workout_id) a where a.workout_id = p_alternate_id) then
    return null;
  end if;
  select jsonb_build_object('id', w.id, 'name', w.name, 'notes', w.notes, 'client_id', null, 'scheduled_on', null,
    'workout_blocks', coalesce((
      select jsonb_agg(to_jsonb(b) - 'workspace_id' - 'client_id' || jsonb_build_object('workout_exercises', coalesce((
        select jsonb_agg(to_jsonb(e) - 'workspace_id' - 'client_id' || jsonb_build_object(
          'exercises', (select jsonb_build_object('name', x.name, 'tracking_type', x.tracking_type,
              'tracking_type_v2', x.tracking_type_v2, 'per_side', x.per_side,
              'equipment', x.equipment)
            from public.exercises x where x.id = e.exercise_id),
          'workout_substitutes', coalesce((
            select jsonb_agg(to_jsonb(s) - 'workspace_id' - 'client_id' || jsonb_build_object(
              'exercises', (select jsonb_build_object('name', x.name, 'tracking_type', x.tracking_type,
                  'tracking_type_v2', x.tracking_type_v2)
                from public.exercises x where x.id = s.exercise_id)) order by s.position)
            from public.workout_substitutes s where s.workout_exercise_id = e.id), '[]'::jsonb),
          'workout_sets', coalesce((
            select jsonb_agg(to_jsonb(t) - 'workspace_id' - 'client_id' order by t.position)
            from public.workout_sets t where t.workout_exercise_id = e.id), '[]'::jsonb)) order by e.position)
        from public.workout_exercises e where e.block_id = b.id), '[]'::jsonb)) order by b.position)
      from public.workout_blocks b where b.workout_id = w.id), '[]'::jsonb))
  into v_tree
  from public.workouts w where w.id = p_alternate_id and w.client_id is null;
  return v_tree;
end;
$$;
revoke execute on function public.swap_alternate_workout(uuid, uuid) from public, anon, service_role;
grant execute on function public.swap_alternate_workout(uuid, uuid) to authenticated;
