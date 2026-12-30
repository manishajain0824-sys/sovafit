-- Admin "View as": the count of coach Meals follows the client's own rule since 20261230450000_one_recipe_list.sql (a
-- Meal for all clients, or shared with them). The function is otherwise as in 20261224080000_nutrition_temp_goals.sql;
-- `create or replace` keeps its owner and grants.
create or replace function public.admin_view_as_snapshot(p_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_ws uuid;
  v_today date;
  v_monday date;
begin
  perform private.admin_require('support');
  if not exists (select 1 from auth.users u where u.id = p_user_id) then
    raise exception 'admin: no such user' using errcode = 'P0002';
  end if;
  select m.workspace_id into v_ws from public.workspace_members m
  where m.user_id = p_user_id and m.role = 'client'
  order by m.created_at desc limit 1;
  v_today := public.client_today(p_user_id, v_ws);
  v_monday := date_trunc('week', v_today)::date;

  perform private.admin_audit('view_as_snapshot', p_user_id, jsonb_build_object('workspace_id', v_ws));

  return jsonb_build_object(
    'profile', (select jsonb_build_object('name', coalesce(btrim(p.full_name), ''), 'units', p.units)
                from public.profiles p where p.id = p_user_id),
    'coach', (select jsonb_build_object('name', private.admin_name(o.user_id))
              from public.workspace_members o where o.workspace_id = v_ws and o.role = 'owner' limit 1),
    'today', jsonb_build_object('date', v_today, 'workouts', coalesce((
      select jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'status',
          case
            when exists (select 1 from public.workout_logs l where l.workout_id = w.id and l.status = 'completed') then 'done'
            when exists (select 1 from public.workout_logs l where l.workout_id = w.id and l.status = 'in_progress')
              then 'in_progress'
            else 'planned' end) order by w.created_at, w.id)
      from public.workouts w
      where w.workspace_id = v_ws and w.client_id = p_user_id and w.scheduled_on = v_today), '[]'::jsonb)),
    'week', (select jsonb_build_object(
        'done', count(*) filter (where exists (
          select 1 from public.workout_logs l where l.workout_id = w.id and l.status = 'completed')),
        'planned', count(*))
      from public.workouts w
      where w.workspace_id = v_ws and w.client_id = p_user_id and w.scheduled_on between v_monday and v_monday + 6),
    'recent_logs', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'title', x.name, 'finished_at', x.finished_at,
          'duration_s', x.duration_s, 'volume', x.volume) order by x.finished_at desc, x.id)
      from (
        select l.id, l.name, l.finished_at,
          extract(epoch from (l.finished_at - l.started_at))::integer as duration_s,
          (select (a.result ->> 'volumeKg')::numeric from public.awards a where a.log_id = l.id) as volume
        from public.workout_logs l
        where l.workspace_id = v_ws and l.client_id = p_user_id and l.status = 'completed'
        order by l.finished_at desc, l.id
        limit 10) x), '[]'::jsonb),
    'meals_today', coalesce((
      select jsonb_agg(jsonb_build_object('name', ml.name, 'kcal', ml.calories, 'protein_g', ml.protein_g)
        order by ml.eaten_at, ml.id)
      from public.meals ml
      where ml.workspace_id = v_ws and ml.client_id = p_user_id and ml.eaten_on = v_today), '[]'::jsonb),
    -- On a day of a temporary week: that day's own numbers, as the client sees them.
    'targets', coalesce(
      (select jsonb_build_object('kcal', d.calories, 'protein_g', d.protein_g) from private.temp_goal_day(v_ws, p_user_id, v_today) d),
      (select jsonb_build_object('kcal', t.calories, 'protein_g', t.protein_g)
                from public.nutrition_targets t where t.workspace_id = v_ws and t.client_id = p_user_id)),
    'goal', (select jsonb_build_object('text', g.goal, 'target_date', g.target_date)
             from public.client_goals g where g.workspace_id = v_ws and g.client_id = p_user_id),
    -- The Meals this client sees: for all clients, or shared with them.
    'coach_meals', (select count(*) from public.coach_meals cm where cm.workspace_id = v_ws and cm.deleted_at is null
      and (cm.audience = 'all' or exists (select 1 from public.coach_meal_shares s
        where s.coach_meal_id = cm.id and s.client_id = p_user_id))),
    'bests', coalesce((
      select jsonb_agg(jsonb_build_object('exercise', x.exercise, 'weight', x.weight, 'reps', x.reps, 'at', x.at)
        order by x.at desc)
      from (
        select e.name as exercise, pr.value_kg as weight, pr.reps, pr.achieved_at as at
        from public.personal_records pr join public.exercises e on e.id = pr.exercise_id
        where pr.workspace_id = v_ws and pr.client_id = p_user_id and pr.kind = 'heaviest'
        order by pr.achieved_at desc, pr.id
        limit 5) x), '[]'::jsonb)
  );
end;
$function$;
