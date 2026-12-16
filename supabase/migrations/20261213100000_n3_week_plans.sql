-- Nutrition N3 (plan: sovafit-ops/plans/nutrition/n3-plan.md, owner decisions 13 Dec 2026): the coach's weekly pattern
-- for a client. Additive only: one new table, two private helpers, one function. Nothing existing changes.
--
--   nutrition_week_plans   one row per (workspace, client, effective_from): the pattern that applies from that date on
--                          (Linear / Zigzag / Training-rest), Zigzag higher weekdays and the grams they add, Training-rest
--                          grams per day kind (or a whole target per kind), the client's "Show week hints" and
--                          "Positive messages" switches, the coach's note, who changed it and when. The plan in effect
--                          on a day is the row with the latest effective_from <= that day; no row = Linear. Past rows
--                          stay, so past weeks are judged against the plan in effect then.
--
-- Every day's target is computed, not stored: packages/shared/src/food/week-plan.ts (dayTargets, zigzagSplit,
-- validateWeekPlan). save_nutrition_week_plan re-checks the same rules here, so a plan the shared code calls an error
-- can never be saved: the floor is max(1,200 kcal = DAY_FLOOR_KCAL, the coach's min_calories from N1).
--
-- Access
--   coach of the workspace   reads the rows of their clients (a past client's too, like N1 history); writes only through
--                            save_nutrition_week_plan, for a current client, after two-step, not while the client is
--                            paused.
--   client                   reads their own rows while a client of the workspace. Never writes (Luis #3: the coach
--                            sets the pattern; the client asks the coach).
--   everyone else            nothing. No insert / update / delete grant to signed-in users at all.
--
-- Push: the client hears about a new plan through the existing food_targets push ("your coach updated your targets").

set local lock_timeout = '5s';

-- 1. Table -------------------------------------------------------------------------------------------------------------

create table public.nutrition_week_plans (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces on delete cascade,
  client_id uuid not null references auth.users on delete cascade,
  effective_from date not null,
  pattern text not null check (pattern in ('linear', 'zigzag', 'training_rest')),
  -- Zigzag: ISO weekdays (1 = Mon ... 7 = Sun) of the higher days, and the grams each higher day adds.
  high_days smallint[] check (
    high_days is null or (cardinality(high_days) between 1 and 3 and array_position(high_days, null) is null
      and 1 <= all (high_days) and 7 >= all (high_days))),
  extra_protein_g numeric(4, 1) check (extra_protein_g between 0 and 300),
  extra_carbs_g numeric(4, 1) check (extra_carbs_g between 0 and 300),
  extra_fat_g numeric(4, 1) check (extra_fat_g between 0 and 300),
  -- Training / rest: grams added to (negative: cut from) the base goal on a training day / a rest day.
  train_protein_g numeric(4, 1) check (train_protein_g between -300 and 300),
  train_carbs_g numeric(4, 1) check (train_carbs_g between -300 and 300),
  train_fat_g numeric(4, 1) check (train_fat_g between -300 and 300),
  rest_protein_g numeric(4, 1) check (rest_protein_g between -300 and 300),
  rest_carbs_g numeric(4, 1) check (rest_carbs_g between -300 and 300),
  rest_fat_g numeric(4, 1) check (rest_fat_g between -300 and 300),
  -- Training / rest: optional whole target for a day kind (replaces base + grams). All four numbers or none.
  training_calories numeric(5, 0) check (training_calories between 0 and 10000),
  training_protein_g numeric(5, 1) check (training_protein_g between 0 and 1000),
  training_carbs_g numeric(5, 1) check (training_carbs_g between 0 and 1000),
  training_fat_g numeric(5, 1) check (training_fat_g between 0 and 1000),
  rest_calories numeric(5, 0) check (rest_calories between 0 and 10000),
  rest_override_protein_g numeric(5, 1) check (rest_override_protein_g between 0 and 1000),
  rest_override_carbs_g numeric(5, 1) check (rest_override_carbs_g between 0 and 1000),
  rest_override_fat_g numeric(5, 1) check (rest_override_fat_g between 0 and 1000),
  -- The client's card switches (day-feedback.ts FeedbackOptions): week hints default off, praise default on.
  hints_on boolean not null default false,
  positive_on boolean not null default true,
  note text not null default '' check (char_length(note) <= 280),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users on delete set null,
  -- A plan needs the client's base goal; it goes with it.
  constraint nutrition_week_plans_base_fk foreign key (workspace_id, client_id)
    references public.nutrition_targets (workspace_id, client_id) on delete cascade,
  constraint nutrition_week_plans_one_per_day unique (workspace_id, client_id, effective_from),
  constraint nutrition_week_plans_shape check (
    case pattern
      when 'linear' then num_nonnulls(high_days, extra_protein_g, extra_carbs_g, extra_fat_g,
        train_protein_g, train_carbs_g, train_fat_g, rest_protein_g, rest_carbs_g, rest_fat_g,
        training_calories, training_protein_g, training_carbs_g, training_fat_g,
        rest_calories, rest_override_protein_g, rest_override_carbs_g, rest_override_fat_g) = 0
      when 'zigzag' then num_nonnulls(high_days, extra_protein_g, extra_carbs_g, extra_fat_g) = 4
        and (extra_protein_g + extra_carbs_g + extra_fat_g) > 0
        and num_nonnulls(train_protein_g, train_carbs_g, train_fat_g, rest_protein_g, rest_carbs_g, rest_fat_g,
          training_calories, training_protein_g, training_carbs_g, training_fat_g,
          rest_calories, rest_override_protein_g, rest_override_carbs_g, rest_override_fat_g) = 0
      else num_nonnulls(train_protein_g, train_carbs_g, train_fat_g, rest_protein_g, rest_carbs_g, rest_fat_g) = 6
        and num_nonnulls(high_days, extra_protein_g, extra_carbs_g, extra_fat_g) = 0
        and num_nonnulls(training_calories, training_protein_g, training_carbs_g, training_fat_g) in (0, 4)
        and num_nonnulls(rest_calories, rest_override_protein_g, rest_override_carbs_g, rest_override_fat_g) in (0, 4)
    end)
);
-- The FK's leading columns and the unique key cover (workspace_id, client_id[, effective_from]) lookups.
create index nutrition_week_plans_client_idx on public.nutrition_week_plans (client_id);
create index nutrition_week_plans_created_by_idx on public.nutrition_week_plans (created_by);
create index nutrition_week_plans_updated_by_idx on public.nutrition_week_plans (updated_by);

-- 2. Helpers (private: not callable through the API) ---------------------------------------------------------------------

-- A JSON number in [p_min, p_max] with at most p_scale decimals, else 22023 (bad_number). JSON has no NaN / Infinity,
-- and a string such as "NaN" or "1e999" is refused for not being a JSON number.
create function private.week_plan_num(p_value jsonb, p_min numeric, p_max numeric, p_scale integer, p_what text)
returns numeric
language plpgsql immutable set search_path = '' as $$
declare
  v numeric;
begin
  if p_value is null or jsonb_typeof(p_value) <> 'number' then
    raise exception 'Enter a number for %.', p_what using errcode = '22023', hint = 'bad_number';
  end if;
  v := p_value::numeric;
  if v < p_min or v > p_max or v <> round(v, p_scale) then
    raise exception '% must be between % and %.', p_what, p_min, p_max using errcode = '22023', hint = 'bad_number';
  end if;
  return v;
end;
$$;

-- Whole kcal of grams, rounded like JavaScript's Math.round (half up, also for negatives): week-plan.ts gramsKcal.
create function private.week_plan_kcal(p_protein numeric, p_carbs numeric, p_fat numeric) returns numeric
language sql immutable set search_path = '' as $$
  select floor(p_protein * 4 + p_carbs * 4 + p_fat * 9 + 0.5);
$$;

revoke execute on function private.week_plan_num(jsonb, numeric, numeric, integer, text),
  private.week_plan_kcal(numeric, numeric, numeric) from public, anon, authenticated, service_role;

-- 3. Saving a plan ---------------------------------------------------------------------------------------------------------

-- The coach saves the weekly pattern that applies to the client from p_effective_from (today or later; yesterday too,
-- for a coach whose evening is already tomorrow in UTC). Saving again for the same date replaces that row.
-- p_plan is week-plan.ts's WeekPlan:
--   { "pattern": "linear" }
--   { "pattern": "zigzag", "highDays": [6, 7], "extra": { "protein": 0, "carbs": 60, "fat": 0 } }
--   { "pattern": "training_rest", "train": { "protein": 0, "carbs": 50, "fat": 0 }, "rest": { ... },
--     "overrides": { "training": { "calories": 2400, "protein": 150, "carbs": 280, "fat": 70 }, "rest": { ... } } }
-- Refuses (validateWeekPlan's errors): 42501 not this coach's current client / two-step / unknown caller; PT429 client
-- paused; 55000 no base goal (hint no_base_goal); 22023 bad input (hint bad_number / bad_pattern / bad_high_days /
-- bad_grams / bad_date / bad_note); 23514 a day under the floor (hint below_floor) or a macro under zero (hint
-- macro_below_zero). Returns the row id.
create function public.save_nutrition_week_plan(
  p_workspace_id uuid, p_client_id uuid, p_effective_from date, p_plan jsonb,
  p_hints_on boolean default false, p_positive_on boolean default true, p_note text default ''
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_base public.nutrition_targets%rowtype;
  v_floor numeric;
  v_pattern text;
  v_days smallint[];
  v_n integer;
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
    -- 1-3 distinct whole weekdays 1..7.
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
    if v_base.protein_g * 10 - ceil(v_ep * 10 * v_n / (7 - v_n)) < 0
       or v_base.carbs_g * 10 - ceil(v_ec * 10 * v_n / (7 - v_n)) < 0
       or v_base.fat_g * 10 - ceil(v_ef * 10 * v_n / (7 - v_n)) < 0 then
      raise exception 'A lower day would go under 0 g of a macro.' using errcode = '23514', hint = 'macro_below_zero';
    end if;
    v_extra_kcal := private.week_plan_kcal(v_ep, v_ec, v_ef);
    v_lowest := v_base.calories - ceil(v_extra_kcal * v_n / (7 - v_n));
    if v_lowest < v_floor then
      raise exception 'Lower days would be % kcal, under the % kcal floor.', v_lowest, v_floor
        using errcode = '23514', hint = 'below_floor';
    end if;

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
    hints_on, positive_on, note, created_by, updated_by)
  values (p_workspace_id, p_client_id, p_effective_from, v_pattern, v_days,
    v_ep, v_ec, v_ef, v_tp, v_tc, v_tf, v_rp, v_rc, v_rf,
    v_to[1], v_to[2], v_to[3], v_to[4], v_ro[1], v_ro[2], v_ro[3], v_ro[4],
    coalesce(p_hints_on, false), coalesce(p_positive_on, true), coalesce(p_note, ''), v_uid, v_uid)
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
    updated_at = now(), updated_by = excluded.updated_by
  returning p.id into v_id;

  -- The client hears about it like a new daily goal (one pending push, a minute after the first change).
  perform private.push_enqueue(p_client_id, p_workspace_id, 'food_targets', 'food_targets',
    jsonb_build_object('actorName', private.push_first_name(v_uid)), interval '1 minute', true);
  return v_id;
end;
$$;

-- 4. Privileges and RLS ----------------------------------------------------------------------------------------------------

revoke all on table public.nutrition_week_plans from public, anon, authenticated;
grant select on public.nutrition_week_plans to authenticated;
grant select, insert, update, delete on public.nutrition_week_plans to service_role;

revoke execute on function public.save_nutrition_week_plan(uuid, uuid, date, jsonb, boolean, boolean, text)
  from public, anon;
grant execute on function public.save_nutrition_week_plan(uuid, uuid, date, jsonb, boolean, boolean, text)
  to authenticated;

alter table public.nutrition_week_plans enable row level security;

-- The coach reads their clients' plans (a past client's too, like N1 history); the client reads their own while a
-- client of the workspace. There is no write policy: signed-in users write only through save_nutrition_week_plan.
create policy nutrition_week_plans_select on public.nutrition_week_plans for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or (client_id = (select auth.uid()) and workspace_id = any ((select public.my_client_workspaces())::uuid[])));
create policy coach_two_step on public.nutrition_week_plans as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));
