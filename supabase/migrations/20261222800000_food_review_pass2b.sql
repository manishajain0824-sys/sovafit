-- Food review pass 2b (database part). Deploy before any web change that relies on it; nothing here needs an app change.
--
--   1  A goal change (any writer: client edit, coach send, restore "Restore Parv's" / "Keep mine", direct update) now
--      revalidates the client's saved weekly plans (the one in force today and the future ones). A plan that no longer
--      fits the new goal (a day under the coach floor, a negative macro, per-day overrides whose week is no longer 7 x the
--      goal) is kept in nutrition_week_plan_history (reason 'goal changed') and replaced by a plain linear plan (a new row
--      from today when it started in the past); restore_week_plan_from_history brings it back. Plans that still fit are left alone. The save functions keep refusing
--      the same cases (below_floor / week_total_changed / ...), so a stale plan can neither stay nor be saved.
--   6  save_nutrition_week_plan: manual high dates run to this week's Monday + 62 days (the same bound as the shared
--      MANUAL_HIGH_DAYS_LAST_OFFSET the editor uses), not today + 56.
--   8  save_nutrition_week_plan_days: a day's grams must be worth 50% to 200% of its kcal (hint macros_off_kcal).
--   9  assign_meal_plan: cuts only a plan that overlaps the new one (an ended plan whose last day is ahead too), not one
--      that starts after the new plan's last day; a start before today on the client's own clock is refused.
--  10  log_planned_item: two taps with the same meal id at once serialise; the second returns the first's meal (no 23505).
--  12  mark_food_notes_seen: takes the updated_at the coach saw; a newer edit stays unseen.
-- Security-definer functions keep search_path = '' and their grants (create or replace keeps both).

-- 6 --------------------------------------------------------------------------------------------------------------------
create or replace function public.save_nutrition_week_plan(
  p_workspace_id uuid, p_client_id uuid, p_effective_from date, p_plan jsonb,
  p_hints_on boolean default false, p_positive_on boolean default true, p_note text default '',
  p_high_days_from text default 'weekdays', p_manual_high_dates date[] default '{}'
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_base public.nutrition_targets%rowtype;
  v_floor numeric;
  v_pattern text;
  v_days smallint[];
  v_n integer;
  v_nn integer;
  v_ep numeric; v_ec numeric; v_ef numeric;
  v_tp numeric; v_tc numeric; v_tf numeric;
  v_rp numeric; v_rc numeric; v_rf numeric;
  v_to numeric[];
  v_ro numeric[];
  v_kind text;
  v_goal numeric[];
  v_extra_kcal numeric;
  v_lowest numeric;
  v_elem jsonb;
  v_from text := coalesce(p_high_days_from, 'weekdays');
  v_dates date[];
  v_today date;
  v_monday date;
  v_id uuid;
begin
  -- Who: a coach of the workspace who passed two-step, for a current client of it, not paused.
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

  -- Plain inputs.
  if p_effective_from is null or p_effective_from < current_date - 1 or p_effective_from > current_date + 366 then
    raise exception 'Pick a start date from today to a year ahead.' using errcode = '22023', hint = 'bad_date';
  end if;
  if char_length(coalesce(p_note, '')) > 280 then
    raise exception 'Keep the note to 280 characters.' using errcode = '22023', hint = 'bad_note';
  end if;
  if p_plan is null or jsonb_typeof(p_plan) <> 'object' or pg_column_size(p_plan) > 4096 then
    raise exception 'The plan is not valid.' using errcode = '22023', hint = 'bad_pattern';
  end if;
  v_pattern := p_plan ->> 'pattern';
  if jsonb_typeof(p_plan -> 'pattern') is distinct from 'string'
     or v_pattern not in ('linear', 'zigzag', 'training_rest') then
    raise exception 'Pick Linear, Zigzag or Training / rest.' using errcode = '22023', hint = 'bad_pattern';
  end if;

  -- Where the higher days come from (zigzag only), and the coach's own dates ('manual' only).
  if v_from not in ('weekdays', 'scheduled', 'manual') or (v_from <> 'weekdays' and v_pattern <> 'zigzag') then
    raise exception 'Choose fixed weekdays, scheduled workouts or picked dates (zigzag only).'
      using errcode = '22023', hint = 'bad_high_days_from';
  end if;
  if v_from <> 'manual' and cardinality(coalesce(p_manual_high_dates, '{}')) > 0 then
    raise exception 'Picked dates need the "picked dates" option.' using errcode = '22023', hint = 'bad_manual_dates';
  end if;
  v_dates := '{}';
  if v_from = 'manual' then
    if array_position(coalesce(p_manual_high_dates, '{}'), null) is not null then
      raise exception 'The picked dates are not valid.' using errcode = '22023', hint = 'bad_manual_dates';
    end if;
    -- Distinct and sorted; the client's own calendar day decides which week is "this week" (Monday first).
    select coalesce(array_agg(d order by d), '{}') into v_dates
    from (select distinct d from unnest(coalesce(p_manual_high_dates, '{}')) d) u;
    v_today := public.client_today(p_client_id, p_workspace_id);
    v_monday := v_today - (extract(isodow from v_today)::integer - 1);
    if cardinality(v_dates) > 24 or exists (select 1 from unnest(v_dates) d where d < v_monday or d > v_monday + 62)
       or exists (select 1 from unnest(v_dates) d group by d - (extract(isodow from d)::integer - 1) having count(*) > 3) then
      raise exception 'Pick up to 3 dates a week, from this week to 8 weeks ahead.'
        using errcode = '22023', hint = 'bad_manual_dates';
    end if;
  end if;

  -- The same lock as every goal change (N1), so the base goal and floor cannot change under this check.
  perform pg_advisory_xact_lock(hashtextextended('nutrition_goal:' || p_client_id::text, 0));
  select * into v_base from public.nutrition_targets t
  where t.workspace_id = p_workspace_id and t.client_id = p_client_id;
  if not found or (v_pattern <> 'linear' and (v_base.calories is null or v_base.protein_g is null
     or v_base.carbs_g is null or v_base.fat_g is null)) then
    raise exception 'Set the client''s daily goal first.' using errcode = '55000', hint = 'no_base_goal';
  end if;
  -- week-plan.ts DAY_FLOOR_KCAL, or the coach's own higher floor (N1 min_calories).
  v_floor := greatest(1200, coalesce(v_base.min_calories, 0));

  if v_pattern <> 'linear' and v_base.calories < v_floor then
    raise exception 'The daily goal (% kcal) is under the % kcal floor. Raise it first.', v_base.calories, v_floor
      using errcode = '23514', hint = 'below_floor';
  end if;

  if v_pattern = 'zigzag' then
    -- 1-3 distinct whole weekdays 1..7 (for scheduled / manual: the stored fallback list).
    if jsonb_typeof(p_plan -> 'highDays') is distinct from 'array'
       or jsonb_array_length(p_plan -> 'highDays') not between 1 and 3 then
      raise exception 'Pick 1 to 3 higher days.' using errcode = '22023', hint = 'bad_high_days';
    end if;
    v_days := '{}';
    for v_elem in select e from jsonb_array_elements(p_plan -> 'highDays') e loop
      if jsonb_typeof(v_elem) <> 'number' or v_elem::numeric not in (1, 2, 3, 4, 5, 6, 7)
         or v_elem::numeric::smallint = any (v_days) then
        raise exception 'Pick 1 to 3 different higher days.' using errcode = '22023', hint = 'bad_high_days';
      end if;
      v_days := v_days || v_elem::numeric::smallint;
    end loop;
    select array_agg(d order by d) into v_days from unnest(v_days) d;
    v_n := cardinality(v_days);

    if jsonb_typeof(p_plan -> 'extra') is distinct from 'object' then
      raise exception 'Enter the grams for the higher days.' using errcode = '22023', hint = 'bad_grams';
    end if;
    v_ep := private.week_plan_num(p_plan -> 'extra' -> 'protein', 0, 300, 1, 'higher-day protein');
    v_ec := private.week_plan_num(p_plan -> 'extra' -> 'carbs', 0, 300, 1, 'higher-day carbs');
    v_ef := private.week_plan_num(p_plan -> 'extra' -> 'fat', 0, 300, 1, 'higher-day fat');
    if v_ep + v_ec + v_ef = 0 then
      raise exception 'Add some grams on the higher days.' using errcode = '22023', hint = 'bad_grams';
    end if;

    -- zigzagSplit: the lower days give back n x extra between them; the lowest lower day drops by the rounded-up share.
    -- Weekdays: n is the stored list; scheduled / manual: every n from 1 to 3 (a week can have any of them).
    v_extra_kcal := private.week_plan_kcal(v_ep, v_ec, v_ef);
    for v_nn in select g from generate_series(case when v_from = 'weekdays' then v_n else 1 end,
                                              case when v_from = 'weekdays' then v_n else 3 end) g loop
      if v_base.protein_g * 10 - ceil(v_ep * 10 * v_nn / (7 - v_nn)) < 0
         or v_base.carbs_g * 10 - ceil(v_ec * 10 * v_nn / (7 - v_nn)) < 0
         or v_base.fat_g * 10 - ceil(v_ef * 10 * v_nn / (7 - v_nn)) < 0 then
        raise exception 'A lower day would go under 0 g of a macro.' using errcode = '23514', hint = 'macro_below_zero';
      end if;
      v_lowest := v_base.calories - ceil(v_extra_kcal * v_nn / (7 - v_nn));
      if v_lowest < v_floor then
        raise exception 'Lower days would be % kcal, under the % kcal floor.', v_lowest, v_floor
          using errcode = '23514', hint = 'below_floor';
      end if;
    end loop;

  elsif v_pattern = 'training_rest' then
    if jsonb_typeof(p_plan -> 'train') is distinct from 'object' or jsonb_typeof(p_plan -> 'rest') is distinct from 'object' then
      raise exception 'Enter the grams for training and rest days.' using errcode = '22023', hint = 'bad_grams';
    end if;
    v_tp := private.week_plan_num(p_plan -> 'train' -> 'protein', -300, 300, 1, 'training-day protein');
    v_tc := private.week_plan_num(p_plan -> 'train' -> 'carbs', -300, 300, 1, 'training-day carbs');
    v_tf := private.week_plan_num(p_plan -> 'train' -> 'fat', -300, 300, 1, 'training-day fat');
    v_rp := private.week_plan_num(p_plan -> 'rest' -> 'protein', -300, 300, 1, 'rest-day protein');
    v_rc := private.week_plan_num(p_plan -> 'rest' -> 'carbs', -300, 300, 1, 'rest-day carbs');
    v_rf := private.week_plan_num(p_plan -> 'rest' -> 'fat', -300, 300, 1, 'rest-day fat');

    if p_plan ? 'overrides' and p_plan -> 'overrides' <> 'null'::jsonb then
      if jsonb_typeof(p_plan -> 'overrides') <> 'object' then
        raise exception 'The day targets are not valid.' using errcode = '22023', hint = 'bad_number';
      end if;
      foreach v_kind in array array['training', 'rest'] loop
        v_elem := p_plan -> 'overrides' -> v_kind;
        if v_elem is null or v_elem = 'null'::jsonb then
          continue;
        end if;
        if jsonb_typeof(v_elem) <> 'object' then
          raise exception 'The % day target is not valid.', v_kind using errcode = '22023', hint = 'bad_number';
        end if;
        v_goal := array[
          private.week_plan_num(v_elem -> 'calories', 0, 10000, 0, v_kind || '-day calories'),
          private.week_plan_num(v_elem -> 'protein', 0, 1000, 1, v_kind || '-day protein'),
          private.week_plan_num(v_elem -> 'carbs', 0, 1000, 1, v_kind || '-day carbs'),
          private.week_plan_num(v_elem -> 'fat', 0, 1000, 1, v_kind || '-day fat')];
        if v_kind = 'training' then v_to := v_goal; else v_ro := v_goal; end if;
      end loop;
    end if;

    -- validateTrainingRest: each day kind's target (override, else base + grams) has no macro under 0 and kcal >= floor.
    foreach v_kind in array array['training', 'rest'] loop
      v_goal := case
        when v_kind = 'training' and v_to is not null then v_to
        when v_kind = 'rest' and v_ro is not null then v_ro
        when v_kind = 'training' then array[v_base.calories + private.week_plan_kcal(v_tp, v_tc, v_tf),
          v_base.protein_g + v_tp, v_base.carbs_g + v_tc, v_base.fat_g + v_tf]
        else array[v_base.calories + private.week_plan_kcal(v_rp, v_rc, v_rf),
          v_base.protein_g + v_rp, v_base.carbs_g + v_rc, v_base.fat_g + v_rf]
      end;
      if v_goal[2] < 0 or v_goal[3] < 0 or v_goal[4] < 0 then
        raise exception 'A % day would go under 0 g of a macro.', v_kind
          using errcode = '23514', hint = 'macro_below_zero';
      end if;
      if v_goal[1] < v_floor then
        raise exception 'A % day would be % kcal, under the % kcal floor.', v_kind, v_goal[1], v_floor
          using errcode = '23514', hint = 'below_floor';
      end if;
    end loop;
  end if;

  insert into public.nutrition_week_plans as p (workspace_id, client_id, effective_from, pattern, high_days,
    extra_protein_g, extra_carbs_g, extra_fat_g,
    train_protein_g, train_carbs_g, train_fat_g, rest_protein_g, rest_carbs_g, rest_fat_g,
    training_calories, training_protein_g, training_carbs_g, training_fat_g,
    rest_calories, rest_override_protein_g, rest_override_carbs_g, rest_override_fat_g,
    hints_on, positive_on, note, created_by, updated_by, high_days_from, manual_high_dates)
  values (p_workspace_id, p_client_id, p_effective_from, v_pattern, v_days,
    v_ep, v_ec, v_ef, v_tp, v_tc, v_tf, v_rp, v_rc, v_rf,
    v_to[1], v_to[2], v_to[3], v_to[4], v_ro[1], v_ro[2], v_ro[3], v_ro[4],
    coalesce(p_hints_on, false), coalesce(p_positive_on, true), coalesce(p_note, ''), v_uid, v_uid, v_from, v_dates)
  on conflict (workspace_id, client_id, effective_from) do update set
    pattern = excluded.pattern, high_days = excluded.high_days,
    extra_protein_g = excluded.extra_protein_g, extra_carbs_g = excluded.extra_carbs_g, extra_fat_g = excluded.extra_fat_g,
    train_protein_g = excluded.train_protein_g, train_carbs_g = excluded.train_carbs_g, train_fat_g = excluded.train_fat_g,
    rest_protein_g = excluded.rest_protein_g, rest_carbs_g = excluded.rest_carbs_g, rest_fat_g = excluded.rest_fat_g,
    training_calories = excluded.training_calories, training_protein_g = excluded.training_protein_g,
    training_carbs_g = excluded.training_carbs_g, training_fat_g = excluded.training_fat_g,
    rest_calories = excluded.rest_calories, rest_override_protein_g = excluded.rest_override_protein_g,
    rest_override_carbs_g = excluded.rest_override_carbs_g, rest_override_fat_g = excluded.rest_override_fat_g,
    hints_on = excluded.hints_on, positive_on = excluded.positive_on, note = excluded.note,
    high_days_from = excluded.high_days_from, manual_high_dates = excluded.manual_high_dates,
    updated_at = now(), updated_by = excluded.updated_by
  returning p.id into v_id;

  -- The client hears about it like a new daily goal (one pending push, a minute after the first change).
  perform private.push_enqueue(p_client_id, p_workspace_id, 'food_targets', 'food_targets',
    jsonb_build_object('actorName', private.push_first_name(v_uid)), interval '1 minute', true);
  return v_id;
end;
$$;

-- 8 ----------------------------------------------------------------------------------------------------------------------
create or replace function public.save_nutrition_week_plan_days(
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
    -- The grams must be worth roughly the kcal (50% to 200%; shared WEEK_MACRO_KCAL_*_SHARE): not 1,800 kcal with 0 g.
    if (v_p * 4 + v_c * 4 + v_f * 9) < v_kcal * 0.5 or (v_p * 4 + v_c * 4 + v_f * 9) > v_kcal * 2 then
      raise exception 'Day % has grams that do not match its % kcal.', v_d, v_kcal using errcode = '23514', hint = 'macros_off_kcal';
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

-- 1 ----------------------------------------------------------------------------------------------------------------------

-- True when a saved plan still fits the goal (mirrors validateWeekPlan / checkWeekDays in packages/shared): every day at or
-- over the floor, no macro under 0, per-day overrides still adding up to 7 x the goal (7 kcal of rounding).
create function private.week_plan_fits_goal(p public.nutrition_week_plans, p_kcal numeric, p_protein numeric, p_carbs numeric,
  p_fat numeric, p_floor numeric) returns boolean
language plpgsql stable set search_path = '' as $$
declare
  v_n integer;
  v_lo integer;
  v_hi integer;
  v_extra numeric;
  v_k numeric;
begin
  if p.pattern = 'linear' then
    if p.day_overrides is null then return true; end if;
    return not exists (select 1 from jsonb_each(p.day_overrides) e where (e.value ->> 'calories')::numeric < p_floor)
      and abs((select coalesce(sum((e.value ->> 'calories')::numeric), 0) from jsonb_each(p.day_overrides) e) - p_kcal * 7) <= 7;
  end if;
  if p_kcal is null or p_kcal < p_floor then return false; end if;
  if p.pattern = 'zigzag' then
    -- 'scheduled' / 'manual' weeks can have 1 to 3 higher days: the most is the worst case.
    v_lo := case when p.high_days_from = 'weekdays' then cardinality(p.high_days) else 1 end;
    v_hi := case when p.high_days_from = 'weekdays' then cardinality(p.high_days) else 3 end;
    for v_n in v_lo..v_hi loop
      v_extra := private.week_plan_kcal(coalesce(p.extra_protein_g, 0), coalesce(p.extra_carbs_g, 0), coalesce(p.extra_fat_g, 0));
      if p_kcal - ceil(v_extra * v_n / (7 - v_n)) < p_floor then return false; end if;
      if coalesce(p_protein, 0) - ceil(coalesce(p.extra_protein_g, 0) * 10 * v_n / (7 - v_n)) / 10 < 0
         or coalesce(p_carbs, 0) - ceil(coalesce(p.extra_carbs_g, 0) * 10 * v_n / (7 - v_n)) / 10 < 0
         or coalesce(p_fat, 0) - ceil(coalesce(p.extra_fat_g, 0) * 10 * v_n / (7 - v_n)) / 10 < 0 then
        return false;
      end if;
    end loop;
    return true;
  end if;
  -- training_rest: a day kind with its own whole target only needs the floor; the other is base + grams.
  if p.training_calories is not null then
    if p.training_calories < p_floor then return false; end if;
  else
    v_k := p_kcal + private.week_plan_kcal(coalesce(p.train_protein_g, 0), coalesce(p.train_carbs_g, 0), coalesce(p.train_fat_g, 0));
    if v_k < p_floor or coalesce(p_protein, 0) + coalesce(p.train_protein_g, 0) < 0 or coalesce(p_carbs, 0) + coalesce(p.train_carbs_g, 0) < 0
       or coalesce(p_fat, 0) + coalesce(p.train_fat_g, 0) < 0 then
      return false;
    end if;
  end if;
  if p.rest_calories is not null then
    if p.rest_calories < p_floor then return false; end if;
  else
    v_k := p_kcal + private.week_plan_kcal(coalesce(p.rest_protein_g, 0), coalesce(p.rest_carbs_g, 0), coalesce(p.rest_fat_g, 0));
    if v_k < p_floor or coalesce(p_protein, 0) + coalesce(p.rest_protein_g, 0) < 0 or coalesce(p_carbs, 0) + coalesce(p.rest_carbs_g, 0) < 0
       or coalesce(p_fat, 0) + coalesce(p.rest_fat_g, 0) < 0 then
      return false;
    end if;
  end if;
  return true;
end;
$$;
revoke execute on function private.week_plan_fits_goal(public.nutrition_week_plans, numeric, numeric, numeric, numeric, numeric)
  from public, anon, authenticated, service_role;

-- After any change of the goal numbers or the floor: the plan in force today and the future plans that no longer fit are
-- reset to a plain linear plan (the client's daily goal). Past plans are history and stay as they were.
create table public.nutrition_week_plan_history (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces on delete cascade,
  client_id uuid not null references auth.users on delete cascade,
  effective_from date not null,
  -- The plan row exactly as it was (to_jsonb of nutrition_week_plans), day_overrides included.
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object' and pg_column_size(snapshot) <= 8192),
  reason text not null default 'goal changed' check (reason in ('goal changed')),
  goal_calories numeric,
  created_at timestamptz not null default now(),
  restored_at timestamptz,
  restored_by uuid references auth.users on delete set null
);
create index nutrition_week_plan_history_client_idx on public.nutrition_week_plan_history (client_id, workspace_id, created_at desc);
create index nutrition_week_plan_history_restored_by_idx on public.nutrition_week_plan_history (restored_by);
alter table public.nutrition_week_plan_history enable row level security;
revoke all on table public.nutrition_week_plan_history from public, anon, authenticated;
grant select on public.nutrition_week_plan_history to authenticated;
grant select, insert, update, delete on public.nutrition_week_plan_history to service_role;
create policy nutrition_week_plan_history_select on public.nutrition_week_plan_history for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or (client_id = (select auth.uid()) and workspace_id = any ((select public.my_client_workspaces())::uuid[])));
create policy coach_two_step on public.nutrition_week_plan_history as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));

create function private.week_plan_revalidate_after_goal() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_today date;
  v_floor numeric := greatest(1200, coalesce(new.min_calories, 0));
  v_p public.nutrition_week_plans;
begin
  v_today := coalesce(public.client_today(new.client_id, new.workspace_id), current_date);
  for v_p in
    select * from public.nutrition_week_plans p
    where p.workspace_id = new.workspace_id and p.client_id = new.client_id
      and (p.effective_from > v_today or p.effective_from = (select max(q.effective_from) from public.nutrition_week_plans q
        where q.workspace_id = new.workspace_id and q.client_id = new.client_id and q.effective_from <= v_today))
      and (p.pattern <> 'linear' or p.day_overrides is not null)
    for update
  loop
    if new.calories is null or not private.week_plan_fits_goal(v_p, new.calories, new.protein_g, new.carbs_g, new.fat_g, v_floor) then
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
revoke execute on function private.week_plan_revalidate_after_goal() from public, anon, authenticated, service_role;
create trigger nutrition_targets_revalidate_week_plans after insert or update of calories, protein_g, carbs_g, fat_g, min_calories
  on public.nutrition_targets for each row execute function private.week_plan_revalidate_after_goal();

-- Restore a plan the goal change reset: only if it fits the goal as it is now (else 23514 hint does_not_fit_goal).
-- Same access, pause and two-step checks as the plan saves. 42501 not allowed or no such row; 55000 already restored.
create function public.restore_week_plan_from_history(p_history_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_h public.nutrition_week_plan_history;
  v_old public.nutrition_week_plans;
  v_t public.nutrition_targets;
  v_id uuid;
  v_from date;
begin
  select * into v_h from public.nutrition_week_plan_history where id = p_history_id;
  if v_uid is null or not found or not public.is_coach_of(v_h.workspace_id)
     or v_h.workspace_id = any ((select public.coach_locked_workspaces())::uuid[])
     or not public.is_client_in(v_h.workspace_id, v_h.client_id) then
    raise exception 'You cannot restore this plan.' using errcode = '42501';
  end if;
  if private.is_paused(v_h.workspace_id, v_h.client_id) then
    raise exception 'client_paused' using errcode = 'PT429', hint = 'client_paused',
      detail = 'This client is paused. Unpause them (or upgrade) to edit their plan.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('nutrition_goal:' || v_h.client_id::text, 0));
  -- Read again under the lock (and lock the row): a second restore that waited here sees the first one's restored_at.
  select * into v_h from public.nutrition_week_plan_history where id = p_history_id for update;
  if not found then
    raise exception 'You cannot restore this plan.' using errcode = '42501';
  end if;
  if v_h.restored_at is not null then
    raise exception 'This plan was already restored.' using errcode = '55000', hint = 'already_restored';
  end if;
  select * into v_t from public.nutrition_targets where workspace_id = v_h.workspace_id and client_id = v_h.client_id for share;
  v_old := jsonb_populate_record(null::public.nutrition_week_plans, v_h.snapshot);
  if not found or v_t.calories is null
     or not private.week_plan_fits_goal(v_old, v_t.calories, v_t.protein_g, v_t.carbs_g, v_t.fat_g, greatest(1200, coalesce(v_t.min_calories, 0))) then
    raise exception 'That plan does not fit the current goal.' using errcode = '23514', hint = 'does_not_fit_goal';
  end if;
  -- The whole old plan comes back from today (or its own later date): a plan dated in the past is not rewritten.
  v_from := greatest(v_h.effective_from, coalesce(public.client_today(v_h.client_id, v_h.workspace_id), current_date));
  perform set_config('app.keep_day_overrides', '1', true);
  delete from public.nutrition_week_plans where workspace_id = v_h.workspace_id and client_id = v_h.client_id
    and effective_from = v_from;
  insert into public.nutrition_week_plans select (jsonb_populate_record(null::public.nutrition_week_plans,
    v_h.snapshot || jsonb_build_object('id', gen_random_uuid(), 'workspace_id', v_h.workspace_id, 'client_id', v_h.client_id, 'effective_from', v_from, 'updated_at', now(),
      'updated_by', v_uid))).* returning id into v_id;
  perform set_config('app.keep_day_overrides', '', true);
  update public.nutrition_week_plan_history set restored_at = now(), restored_by = v_uid where id = v_h.id;
  return v_id;
end;
$$;
revoke execute on function public.restore_week_plan_from_history(uuid) from public, anon;
grant execute on function public.restore_week_plan_from_history(uuid) to authenticated;

-- 10 ---------------------------------------------------------------------------------------------------------------------
create or replace function public.log_planned_item(p_meal_id uuid, p_assignment_id uuid, p_day date, p_plan_item_id uuid,
  p_eaten_at timestamptz default null, p_slot text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_a public.client_meal_plans;
  v_c public.client_meal_plan_choices;
  v_item jsonb;
begin
  v_a := private.meal_plan_my_assignment(p_assignment_id, p_day, true);
  if p_slot is not null and p_slot not in ('Breakfast', 'Lunch', 'Dinner', 'Snack') then
    raise exception 'Pick a meal.' using errcode = '22023';
  end if;
  -- A double tap (two calls with the same meal id at once) waits here, then finds the first call's meal and returns it
  -- instead of failing with 23505.
  if p_meal_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('log_planned_item:' || p_meal_id::text, 0));
  end if;
  if private.meal_plan_existing(p_meal_id, p_plan_item_id) then
    return p_meal_id;
  end if;
  if not private.rate_take('meal_plan_log:' || v_uid::text, interval '1 minute', 60) then
    raise exception 'rate_limited' using errcode = 'PT429', hint = 'Too many food changes. Try again in a minute.';
  end if;
  select * into v_c from public.client_meal_plan_choices c
  where c.assignment_id = v_a.id and c.day = p_day and c.plan_item_id = p_plan_item_id and (p_slot is null or c.slot = p_slot)
  order by case c.slot when 'Breakfast' then 1 when 'Lunch' then 2 when 'Dinner' then 3 else 4 end
  limit 1;
  if found and v_c.kind = 'swap' then
    return private.meal_plan_log(p_meal_id, v_a, p_day, v_c.item, v_c.slot, p_eaten_at);
  elsif found then
    if not exists (select 1 from private.meal_plan_day_items(v_a, p_day) x
        where x ->> 'id' = p_plan_item_id::text and x ->> 'slot' = v_c.slot and x ->> 'kind' = 'pick') then
      raise exception 'This meal is not in your plan for that day.' using errcode = '42501';
    end if;
    return private.meal_plan_log_picks(p_meal_id, v_a, p_day, v_c.slot, p_plan_item_id, v_c.picks, p_eaten_at);
  end if;
  select x into v_item from private.meal_plan_day_items(v_a, p_day) x
  where x ->> 'id' = p_plan_item_id::text and (p_slot is null or x ->> 'slot' = p_slot)
  limit 1;
  if v_item is null then
    raise exception 'This meal is not in your plan for that day.' using errcode = '42501';
  end if;
  return private.meal_plan_log(p_meal_id, v_a, p_day, v_item, v_item ->> 'slot', p_eaten_at);
end;
$$;

-- 9 ----------------------------------------------------------------------------------------------------------------------
create or replace function public.assign_meal_plan(p_plan_id uuid, p_client_ids uuid[], p_starts_on date, p_weeks integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_plan public.meal_plans;
  v_ver public.meal_plan_versions;
  v_c uuid;
  v_aid uuid;
  v_out jsonb := '[]';
  v_t public.nutrition_targets;
  v_shared integer;
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  select * into v_plan from public.meal_plans where id = p_plan_id;
  if not found or not public.is_coach_of(v_plan.workspace_id) then
    raise exception 'You cannot assign this meal plan.' using errcode = '42501';
  end if;
  if v_plan.archived_at is not null or v_plan.current_version_id is null then
    raise exception 'This meal plan cannot be assigned.' using errcode = '22023';
  end if;
  if p_client_ids is null or cardinality(p_client_ids) not between 1 and 50 or array_position(p_client_ids, null) is not null
     or (select count(distinct x) from unnest(p_client_ids) x) <> cardinality(p_client_ids) then
    raise exception 'Pick 1 to 50 clients.' using errcode = '22023';
  end if;
  if p_weeks is null or p_weeks not between 1 and 26 then
    raise exception 'A plan runs 1 to 26 weeks.' using errcode = '22023';
  end if;
  if p_starts_on is null or p_starts_on not between current_date - 1 and current_date + 365 then
    raise exception 'Pick a start date from today.' using errcode = '22023';
  end if;
  foreach v_c in array p_client_ids loop
    if not public.is_client_in(v_plan.workspace_id, v_c) then
      raise exception 'Every person must be a client of this workspace.' using errcode = '42501';
    end if;
    if private.is_paused(v_plan.workspace_id, v_c) then
      raise exception 'client_paused' using errcode = 'PT429', hint = 'client_paused',
        detail = 'This client is paused. Unpause them (or upgrade) to give them a meal plan.';
    end if;
    -- Not before today on the client's own clock (the database's yesterday can still be a client's today). A client
    -- whose clock is unknown keeps the database-date bound above.
    if public.client_zone(v_c, v_plan.workspace_id) is not null and p_starts_on < public.client_today(v_c, v_plan.workspace_id) then
      raise exception 'Pick a start date from today.' using errcode = '22023';
    end if;
  end loop;
  if not private.rate_take('meal_plan_assign:' || v_uid::text, interval '1 minute', 30) then
    raise exception 'rate_limited' using errcode = 'PT429', hint = 'Too many changes. Try again in a minute.';
  end if;
  select * into v_ver from public.meal_plan_versions where id = v_plan.current_version_id;

  foreach v_c in array p_client_ids loop
    perform pg_advisory_xact_lock(hashtextextended('meal_plan:' || v_plan.workspace_id::text || ':' || v_c::text, 0));
    -- Only a plan that really overlaps the new one is cut (an ended plan whose last day is still ahead too), not one that
    -- only starts after the new plan's last day.
    update public.client_meal_plans set status = 'ended', ended_at = coalesce(ended_at, now()),
      ends_on = greatest(starts_on, p_starts_on) - 1
    where workspace_id = v_plan.workspace_id and client_id = v_c
      and ends_on >= p_starts_on and ends_on >= starts_on and starts_on <= p_starts_on + p_weeks * 7 - 1;
    insert into public.client_meal_plans (workspace_id, client_id, plan_id, version_id, starts_on, ends_on, assigned_by)
    values (v_plan.workspace_id, v_c, v_plan.id, v_ver.id, p_starts_on, p_starts_on + p_weeks * 7 - 1, v_uid)
    returning id into v_aid;
    select * into v_t from public.nutrition_targets where workspace_id = v_plan.workspace_id and client_id = v_c;
    v_out := v_out || jsonb_build_array(jsonb_build_object('client_id', v_c, 'assignment_id', v_aid,
      'below_minimum', coalesce((select jsonb_agg(e.key order by e.key) from jsonb_each(v_ver.totals) e
        where v_t.min_calories is not null and (e.value ->> 'kcal')::numeric < v_t.min_calories), '[]'),
      'off_target', coalesce((select jsonb_agg(jsonb_build_object('day', e.key) || private.meal_plan_fit((e.value ->> 'kcal')::numeric,
          v_t.calories) order by e.key) from jsonb_each(v_ver.totals) e
        where private.meal_plan_fit((e.value ->> 'kcal')::numeric, v_t.calories) ->> 'kind' in ('under', 'over')), '[]')));
  end loop;
  v_shared := private.meal_plan_share_recipes(
    (select coalesce(array_agg(recipe_version_id), '{}') from public.meal_plan_items where version_id = v_ver.id and recipe_version_id is not null),
    p_client_ids, v_uid);
  return jsonb_build_object('assignments', v_out, 'shared', v_shared);
end;
$$;

-- 12 ---------------------------------------------------------------------------------------------------------------------

-- The coach's "seen" now carries the updated_at of the notes they looked at: a newer edit by the client (saved while the
-- coach had the page open) stays unseen. Without p_updated_at it behaves as before. The old two-argument function goes.
drop function public.mark_food_notes_seen(uuid, uuid);
create function public.mark_food_notes_seen(p_workspace_id uuid, p_client_id uuid, p_updated_at timestamptz default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or p_workspace_id is null or p_client_id is null
     or not public.is_coach_of(p_workspace_id)
     or p_workspace_id = any ((select public.coach_locked_workspaces())::uuid[])
     or not public.is_client_in(p_workspace_id, p_client_id) then
    raise exception 'You cannot open this client''s food notes.' using errcode = '42501';
  end if;
  update public.client_food_notes set coach_seen_at = now()
  where workspace_id = p_workspace_id and client_id = p_client_id
    and (p_updated_at is null or updated_at <= p_updated_at);
end;
$$;
revoke execute on function public.mark_food_notes_seen(uuid, uuid, timestamptz) from public, anon;
grant execute on function public.mark_food_notes_seen(uuid, uuid, timestamptz) to authenticated;
