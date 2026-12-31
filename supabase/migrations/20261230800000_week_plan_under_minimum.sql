-- Weekly plan: a day under the recommended lowest (greatest(1200, the coach's min_calories)) is allowed and answered
-- with under_minimum, as for temporary calorie weeks (20261224080000). 300 g and no macro under 0 stay hard errors.
-- Nothing is deleted or rewritten. Deploy before the web app. Old web builds keep working (any non-null answer is success).
--   save_nutrition_week_plan       returns jsonb {id, lowest_kcal, floor_kcal, under_minimum} instead of uuid
--   week_plan_revalidate_after_goal keeps a plan the coach saved under the floor when the goal changes
--   restore_week_plan_from_history  restores such a plan
set lock_timeout = '5s';

drop function public.save_nutrition_week_plan(uuid, uuid, date, jsonb, boolean, boolean, text, text, date[]);
create function public.save_nutrition_week_plan(
  p_workspace_id uuid, p_client_id uuid, p_effective_from date, p_plan jsonb,
  p_hints_on boolean default false, p_positive_on boolean default true, p_note text default '',
  p_high_days_from text default 'weekdays', p_manual_high_dates date[] default '{}'
) returns jsonb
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
  v_week_lowest numeric;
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

  -- The lowest day this plan gives (Linear: the goal). Under the floor is answered, not refused.
  v_week_lowest := v_base.calories;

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
      if v_lowest < 0 then
        raise exception 'A lower day would go under 0 kcal.' using errcode = '23514', hint = 'macro_below_zero';
      end if;
      v_week_lowest := least(v_week_lowest, v_lowest);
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
      if v_goal[1] < 0 then
        raise exception 'A % day would go under 0 kcal.', v_kind using errcode = '23514', hint = 'macro_below_zero';
      end if;
      -- The first kind replaces the goal: only the two day kinds are eaten.
      v_week_lowest := case when v_kind = 'training' then v_goal[1] else least(v_week_lowest, v_goal[1]) end;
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
  return jsonb_build_object('id', v_id, 'lowest_kcal', v_week_lowest, 'floor_kcal', v_floor,
    'under_minimum', coalesce(v_week_lowest < v_floor, false));
end;
$$;
revoke execute on function public.save_nutrition_week_plan(uuid, uuid, date, jsonb, boolean, boolean, text, text, date[])
  from public, anon;
grant execute on function public.save_nutrition_week_plan(uuid, uuid, date, jsonb, boolean, boolean, text, text, date[])
  to authenticated;

create or replace function private.week_plan_revalidate_after_goal() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_today date;
  v_floor numeric := greatest(1200, coalesce(new.min_calories, 0));
  v_p public.nutrition_week_plans;
  v_old_floor numeric;
  v_need numeric;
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

create or replace function public.restore_week_plan_from_history(p_history_id uuid) returns uuid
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
     or not private.week_plan_fits_goal(v_old, v_t.calories, v_t.protein_g, v_t.carbs_g, v_t.fat_g, -- A zigzag or training / rest plan may hold days under the floor (the coach is warned when saving).
       case when v_old.pattern = 'linear' then greatest(1200, coalesce(v_t.min_calories, 0)) else 0 end) then
    raise exception 'That plan does not fit the current goal.' using errcode = '23514', hint = 'does_not_fit_goal';
  end if;
  -- The whole old plan comes back from today (or its own later date): a plan dated in the past is not rewritten.
  v_from := greatest(v_h.effective_from, coalesce(public.client_today(v_h.client_id, v_h.workspace_id), current_date));
  perform set_config('app.keep_day_overrides', '1', true);
  -- Keep the plan being replaced (same date) as its own history entry, then replace it.
  insert into public.nutrition_week_plan_history (workspace_id, client_id, effective_from, snapshot, reason, goal_calories)
    select p.workspace_id, p.client_id, p.effective_from, to_jsonb(p), 'replaced by restore', v_t.calories
    from public.nutrition_week_plans p
    where p.workspace_id = v_h.workspace_id and p.client_id = v_h.client_id and p.effective_from = v_from;
  delete from public.nutrition_week_plans where workspace_id = v_h.workspace_id and client_id = v_h.client_id
    and effective_from = v_from;
  insert into public.nutrition_week_plans select (jsonb_populate_record(null::public.nutrition_week_plans,
    v_h.snapshot || jsonb_build_object('id', gen_random_uuid(), 'workspace_id', v_h.workspace_id, 'client_id', v_h.client_id, 'effective_from', v_from, 'updated_at', now(),
      'created_by', v_uid, 'updated_by', v_uid))).* returning id into v_id;
  perform set_config('app.keep_day_overrides', '', true);
  update public.nutrition_week_plan_history set restored_at = now(), restored_by = v_uid where id = v_h.id;
  return v_id;
end;
$$;

reset lock_timeout;
