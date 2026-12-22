-- Weekly Plan redesign (coach web): a plan can set each weekday's own target.
--
--   nutrition_week_plans.day_overrides   null, or { "1": {calories, protein, carbs, fat, higher}, ... "7": ... } (ISO weekday,
--                                        Monday = 1, all seven days; higher = the coach marked it a higher day). Only on a 'linear' row; the other patterns keep working as before.
--   save_nutrition_week_plan_days        new function (the old save_nutrition_week_plan is NOT changed and stays the only
--                                        writer of linear / zigzag / training_rest).
--
-- Deploy order: this migration BEFORE the web change that calls the new function. Readers that do not know day_overrides
-- (mobile, insights) see a plain 'linear' plan, i.e. the client's daily goal: a safe fallback.
-- Access: unchanged. The existing select policy and the coach two-step restrictive policy cover the new column; there is no
-- write policy, so signed-in users still write only through the SECURITY DEFINER functions.

alter table public.nutrition_week_plans
  add column day_overrides jsonb check (day_overrides is null or (jsonb_typeof(day_overrides) = 'object' and pg_column_size(day_overrides) <= 2048)),
  add constraint nutrition_week_plans_day_overrides_linear check (day_overrides is null or pattern = 'linear');

-- Any write that does not come from save_nutrition_week_plan_days (it sets the flag below for its own transaction) drops the
-- overrides, so the old function saving a zigzag, training/rest or plain linear plan over a row cannot leave stale days behind.
-- Only a write that sets pattern or updated_at counts (both old and new functions always do): a side update such as a coach
-- account deletion (created_by / updated_by on delete set null) must NOT erase a client's per-day overrides.
create function private.week_plan_clear_day_overrides() returns trigger
language plpgsql set search_path = '' as $$
begin
  if coalesce(current_setting('app.keep_day_overrides', true), '') <> '1' then
    new.day_overrides := null;
  end if;
  return new;
end;
$$;
revoke execute on function private.week_plan_clear_day_overrides() from public, anon, authenticated, service_role;
create trigger nutrition_week_plans_clear_day_overrides before insert or update of pattern, updated_at on public.nutrition_week_plans
  for each row execute function private.week_plan_clear_day_overrides();

-- p_days: { "1": { "calories": 2300, "protein": 150, "carbs": 260, "fat": 70, "higher": true }, ... "7": { ... } }
-- (all seven weekdays; higher is a required boolean).
-- Rules (the same as week-plan-days.ts in packages/shared): every day is at or over the floor (max(1,200, the coach's
-- minimum)); no macro under 0; the seven days add up to seven times the daily goal, give or take 7 kcal of rounding (the
-- weekly total is fixed); at most 3 days carry higher = true (the flag,
-- not kcal against the goal). Same access, pause and date checks as save_nutrition_week_plan.
-- Refuses: 42501 not this coach's current client / two-step; PT429 client paused; 55000 no base goal (hint no_base_goal);
-- 22023 bad input (hint bad_days / bad_number / bad_date / bad_note); 23514 hint below_floor (the day is named in the
-- message), hint too_many_higher_days or hint week_total_changed.
create function public.save_nutrition_week_plan_days(
  p_workspace_id uuid, p_client_id uuid, p_effective_from date, p_days jsonb,
  p_hints_on boolean default false, p_positive_on boolean default true, p_note text default ''
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_base public.nutrition_targets%rowtype;
  v_floor numeric;
  v_d integer;
  v_e jsonb;
  v_kcal numeric;
  v_p numeric; v_c numeric; v_f numeric;
  v_total numeric := 0;
  v_higher integer := 0;
  v_flag jsonb;
  v_clean jsonb := '{}'::jsonb;
  v_id uuid;
begin
  if v_uid is null or p_workspace_id is null or p_client_id is null
     or not public.is_coach_of(p_workspace_id)
     or p_workspace_id = any ((select public.coach_locked_workspaces())::uuid[])
     or not public.is_client_in(p_workspace_id, p_client_id) then
    raise exception 'You cannot set a weekly plan for this client.' using errcode = '42501';
  end if;
  if private.is_paused(p_workspace_id, p_client_id) then
    raise exception 'client_paused' using errcode = 'PT429', hint = 'client_paused',
      detail = 'This client is paused. Unpause them (or upgrade) to edit their plan.';
  end if;
  if p_effective_from is null or p_effective_from < current_date - 1 or p_effective_from > current_date + 366 then
    raise exception 'Pick a start date from today to a year ahead.' using errcode = '22023', hint = 'bad_date';
  end if;
  if char_length(coalesce(p_note, '')) > 280 then
    raise exception 'Keep the note to 280 characters.' using errcode = '22023', hint = 'bad_note';
  end if;
  if p_days is null or jsonb_typeof(p_days) <> 'object' or pg_column_size(p_days) > 2048
     or (select count(*) from jsonb_object_keys(p_days)) <> 7 then
    raise exception 'Set all seven days.' using errcode = '22023', hint = 'bad_days';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('nutrition_goal:' || p_client_id::text, 0));
  select * into v_base from public.nutrition_targets t
  where t.workspace_id = p_workspace_id and t.client_id = p_client_id;
  if not found or v_base.calories is null then
    raise exception 'Set the client''s daily goal first.' using errcode = '55000', hint = 'no_base_goal';
  end if;
  v_floor := greatest(1200, coalesce(v_base.min_calories, 0));

  for v_d in 1..7 loop
    v_e := p_days -> v_d::text;
    if v_e is null or jsonb_typeof(v_e) <> 'object' then
      raise exception 'Set all seven days.' using errcode = '22023', hint = 'bad_days';
    end if;
    v_kcal := private.week_plan_num(v_e -> 'calories', 0, 10000, 0, 'day ' || v_d || ' calories');
    v_p := private.week_plan_num(v_e -> 'protein', 0, 1000, 1, 'day ' || v_d || ' protein');
    v_c := private.week_plan_num(v_e -> 'carbs', 0, 1000, 1, 'day ' || v_d || ' carbs');
    v_f := private.week_plan_num(v_e -> 'fat', 0, 1000, 1, 'day ' || v_d || ' fat');
    v_flag := v_e -> 'higher';
    if v_flag is null or jsonb_typeof(v_flag) <> 'boolean' then
      raise exception 'Set all seven days.' using errcode = '22023', hint = 'bad_days';
    end if;
    if v_kcal < v_floor then
      raise exception 'Day % would be % kcal, under the % kcal floor.', v_d, v_kcal, v_floor
        using errcode = '23514', hint = 'below_floor';
    end if;
    v_total := v_total + v_kcal;
    if (v_flag)::text = 'true' then v_higher := v_higher + 1; end if;
    v_clean := v_clean || jsonb_build_object(v_d::text,
      jsonb_build_object('calories', v_kcal, 'protein', v_p, 'carbs', v_c, 'fat', v_f, 'higher', v_flag));
  end loop;
  if v_higher > 3 then
    raise exception 'At most 3 days can be marked higher.' using errcode = '23514', hint = 'too_many_higher_days';
  end if;
  if abs(v_total - v_base.calories * 7) > 7 then
    raise exception 'The week adds up to % kcal; it must stay at % kcal.', v_total, v_base.calories * 7
      using errcode = '23514', hint = 'week_total_changed';
  end if;

  perform set_config('app.keep_day_overrides', '1', true);
  insert into public.nutrition_week_plans as p (workspace_id, client_id, effective_from, pattern, day_overrides,
    hints_on, positive_on, note, created_by, updated_by)
  values (p_workspace_id, p_client_id, p_effective_from, 'linear', v_clean,
    coalesce(p_hints_on, false), coalesce(p_positive_on, true), coalesce(p_note, ''), v_uid, v_uid)
  on conflict (workspace_id, client_id, effective_from) do update set
    pattern = 'linear', high_days = null, extra_protein_g = null, extra_carbs_g = null, extra_fat_g = null,
    train_protein_g = null, train_carbs_g = null, train_fat_g = null,
    rest_protein_g = null, rest_carbs_g = null, rest_fat_g = null,
    training_calories = null, training_protein_g = null, training_carbs_g = null, training_fat_g = null,
    rest_calories = null, rest_override_protein_g = null, rest_override_carbs_g = null, rest_override_fat_g = null,
    high_days_from = 'weekdays', manual_high_dates = '{}',
    day_overrides = excluded.day_overrides,
    hints_on = excluded.hints_on, positive_on = excluded.positive_on, note = excluded.note,
    updated_at = now(), updated_by = excluded.updated_by
  returning p.id into v_id;
  perform set_config('app.keep_day_overrides', '', true);

  perform private.push_enqueue(p_client_id, p_workspace_id, 'food_targets', 'food_targets',
    jsonb_build_object('actorName', private.push_first_name(v_uid)), interval '1 minute', true);
  return v_id;
end;
$$;
revoke execute on function public.save_nutrition_week_plan_days(uuid, uuid, date, jsonb, boolean, boolean, text)
  from public, anon;
grant execute on function public.save_nutrition_week_plan_days(uuid, uuid, date, jsonb, boolean, boolean, text)
  to authenticated;
