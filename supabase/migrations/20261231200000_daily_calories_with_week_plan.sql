-- Weekly plan page: "Daily calories" can move with the plan, and Save plan writes both in one transaction: the goal and the
-- week plan, or neither. Nothing is deleted or rewritten, and no existing function changes its arguments or its answer, so
-- web and phone builds already out keep working. Deploy BEFORE the web app that calls it.
--   save_nutrition_goal_and_week_plan  new. Runs as the caller: set_nutrition_targets (RLS) and save_nutrition_week_plan
--                                      keep deciding who may write what.
--   week_plan_revalidate_after_goal    leaves alone the plan this same save is replacing (else a goal that does not fit the OLD
--                                      plan would first reset it to Linear and add a false "goal changed" history row).
set lock_timeout = '5s';

create or replace function private.week_plan_revalidate_after_goal() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_today date;
  v_floor numeric := greatest(1200, coalesce(new.min_calories, 0));
  v_p public.nutrition_week_plans;
  v_old_floor numeric;
  v_need numeric;
  -- Set only by save_nutrition_goal_and_week_plan, for its own transaction: 'client id/start date' of the plan being saved.
  v_ctx text := coalesce(current_setting('app.week_plan_being_saved', true), '');
  v_replaced_from date;
begin
  v_today := coalesce(public.client_today(new.client_id, new.workspace_id), current_date);
  if split_part(v_ctx, '/', 1) = new.client_id::text then
    v_replaced_from := nullif(split_part(v_ctx, '/', 2), '')::date;
  end if;
  for v_p in
    select * from public.nutrition_week_plans p
    where p.workspace_id = new.workspace_id and p.client_id = new.client_id
      and (p.effective_from > v_today or p.effective_from = (select max(q.effective_from) from public.nutrition_week_plans q
        where q.workspace_id = new.workspace_id and q.client_id = new.client_id and q.effective_from <= v_today))
      and (p.pattern <> 'linear' or p.day_overrides is not null)
      -- The new plan starts by today and takes over from this one. A plan dated later is still checked.
      and (v_replaced_from is null or v_replaced_from > v_today or p.effective_from > v_replaced_from)
    for update
  loop
    -- A plan the coach saved under the floor (it did not meet the old floor, but broke no hard rule) is only held to the
    -- hard rules: an unrelated goal change must not undo what she chose. Per-day overrides still need the floor.
    v_need := v_floor;
    if tg_op = 'UPDATE' and v_p.pattern <> 'linear' and old.calories is not null then
      v_old_floor := greatest(1200, coalesce(old.min_calories, 0));
      if not private.week_plan_fits_goal(v_p, old.calories, old.protein_g, old.carbs_g, old.fat_g, v_old_floor)
         and private.week_plan_fits_goal(v_p, old.calories, old.protein_g, old.carbs_g, old.fat_g, 0) then
        v_need := 0;
      end if;
    end if;
    if new.calories is null or not private.week_plan_fits_goal(v_p, new.calories, new.protein_g, new.carbs_g, new.fat_g, v_need) then
      -- Never overwrite silently: the old plan is kept so the coach can see why and restore it.
      insert into public.nutrition_week_plan_history (workspace_id, client_id, effective_from, snapshot, reason, goal_calories)
      values (v_p.workspace_id, v_p.client_id, v_p.effective_from, to_jsonb(v_p), 'goal changed', new.calories);
      if v_p.effective_from < v_today then
        -- The plan in force started in the past: it stays as it was (history keeps the days already lived under it) and a
        -- new plain linear plan takes over from today.
        insert into public.nutrition_week_plans (workspace_id, client_id, effective_from, pattern, hints_on, positive_on, note)
        values (v_p.workspace_id, v_p.client_id, v_today, 'linear', v_p.hints_on, v_p.positive_on, v_p.note);
      else
        update public.nutrition_week_plans set pattern = 'linear', high_days = null, extra_protein_g = null, extra_carbs_g = null,
          extra_fat_g = null, train_protein_g = null, train_carbs_g = null, train_fat_g = null, rest_protein_g = null,
          rest_carbs_g = null, rest_fat_g = null, training_calories = null, training_protein_g = null, training_carbs_g = null,
          training_fat_g = null, rest_calories = null, rest_override_protein_g = null, rest_override_carbs_g = null,
          rest_override_fat_g = null, high_days_from = 'weekdays', manual_high_dates = '{}', day_overrides = null,
          updated_at = now()
        where id = v_p.id;
      end if;
    end if;
  end loop;
  return null;
end;
$$;

-- p_goal: { calories, protein, carbs, fat }, all four numbers. The rest is passed to save_nutrition_week_plan as it is, and its
-- answer comes back with goal_changed. The same goal as saved is not written again (no empty line in the goal history).
create function public.save_nutrition_goal_and_week_plan(
  p_workspace_id uuid, p_client_id uuid, p_effective_from date, p_goal jsonb, p_plan jsonb,
  p_hints_on boolean default false, p_positive_on boolean default true, p_note text default '',
  p_high_days_from text default 'weekdays', p_manual_high_dates date[] default '{}'
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  v_key text;
  v_max numeric;
  v_kcal numeric; v_p numeric; v_c numeric; v_f numeric;
  v_changed boolean;
  v_answer jsonb;
begin
  -- Who, before any lock. The two saves below check it again, with the two-step lock and the paused client.
  if (select auth.uid()) is null or p_workspace_id is null or p_client_id is null
     or not public.is_coach_of(p_workspace_id) or not public.is_client_in(p_workspace_id, p_client_id) then
    raise exception 'You cannot set goals for this client.' using errcode = '42501';
  end if;
  if p_goal is null or jsonb_typeof(p_goal) <> 'object' or pg_column_size(p_goal) > 1024 then
    raise exception 'The daily calories are not valid.' using errcode = '22023', hint = 'bad_goal';
  end if;
  foreach v_key in array array['calories', 'protein', 'carbs', 'fat'] loop
    -- The type first, on its own: a word must be answered here, not fail in the cast.
    if jsonb_typeof(p_goal -> v_key) is distinct from 'number' then
      raise exception 'The daily % number is missing.', v_key using errcode = '22023', hint = 'bad_goal';
    end if;
    v_max := case when v_key = 'calories' then 10000 else 1000 end;
    if (p_goal ->> v_key)::numeric not between 0 and v_max then
      raise exception 'The daily % number is out of range.', v_key using errcode = '22023', hint = 'bad_goal';
    end if;
  end loop;
  -- As the table keeps them.
  v_kcal := round((p_goal ->> 'calories')::numeric, 0);
  v_p := round((p_goal ->> 'protein')::numeric, 1);
  v_c := round((p_goal ->> 'carbs')::numeric, 1);
  v_f := round((p_goal ->> 'fat')::numeric, 1);

  -- The lock of every goal and plan change, taken before the goal is read.
  perform pg_advisory_xact_lock(hashtextextended('nutrition_goal:' || p_client_id::text, 0));
  v_changed := not exists (
    select 1 from public.nutrition_targets t
    where t.workspace_id = p_workspace_id and t.client_id = p_client_id
      and t.calories = v_kcal and t.protein_g = v_p and t.carbs_g = v_c and t.fat_g = v_f);
  if v_changed then
    perform set_config('app.week_plan_being_saved', p_client_id::text || '/' || coalesce(p_effective_from::text, ''), true);
    perform public.set_nutrition_targets(p_workspace_id, p_client_id, v_kcal, v_p, v_c, v_f);
    perform set_config('app.week_plan_being_saved', '', true);
  end if;

  -- Any error here undoes the goal too: one transaction.
  v_answer := public.save_nutrition_week_plan(p_workspace_id, p_client_id, p_effective_from, p_plan, p_hints_on, p_positive_on,
    p_note, p_high_days_from, p_manual_high_dates);
  return v_answer || jsonb_build_object('goal_changed', v_changed);
end;
$$;
revoke execute on function public.save_nutrition_goal_and_week_plan(uuid, uuid, date, jsonb, jsonb, boolean, boolean, text, text, date[])
  from public, anon;
grant execute on function public.save_nutrition_goal_and_week_plan(uuid, uuid, date, jsonb, jsonb, boolean, boolean, text, text, date[])
  to authenticated;

reset lock_timeout;
