-- Energy loop E3 (plan: sovafit-ops/plans/nutrition/energy-loop-build-order-2026-12-17.md, "Revised PR list v2" and the
-- Answers sections). Additive only; deploy BEFORE the web / app changes that read it (E4, E5, E7, E8).
--
--   client_energy_settings        one row per (workspace, client): the coach's base activity factor (default 1.20, 1.10-1.60).
--                                 The coach reads the row; writes only through save_client_energy_settings. The client has
--                                 no access at all.
--   nutrition_week_plans          + high_days_from ('weekdays' | 'scheduled' | 'manual', zigzag only) and
--                                 + manual_high_dates date[] (coach-picked high dates, 'manual' only): max 3 per ISO week,
--                                 from the client's current week, up to 8 weeks ahead, 24 in all.
--   save_nutrition_week_plan      two trailing defaulted params (p_high_days_from, p_manual_high_dates); the old signature is
--                                 dropped in the same migration (no overload). Clients already read their own plan rows.
--   automation_settings           key 'extra_workout_day' (coach-only; ON unless the coach switches it off; no push).
--   coach_notifications           kind 'extra_workout_day' (log_id + on_date): one line per coach per client per day, written
--                                 when a client finishes an unplanned workout on a lower zigzag day (mirrors
--                                 isExtraWorkoutDay in packages/shared/src/food/energy-alerts.ts). The kind and one-source
--                                 checks are extended from whatever they are now, never rewritten from a list (as #561).
--
-- $0: a few small rows and one trigger; no cron, no Edge Function, no storage.

set local lock_timeout = '5s';

-- 1. Settings -----------------------------------------------------------------------------------------------------------

create table public.client_energy_settings (
  workspace_id uuid not null references public.workspaces on delete cascade,
  client_id uuid not null references auth.users on delete cascade,
  base_factor numeric(3, 2) not null default 1.20 check (base_factor between 1.10 and 1.60),
  updated_by uuid references auth.users on delete set null,
  updated_at timestamptz not null default now(),
  primary key (workspace_id, client_id)
);
create index client_energy_settings_client_idx on public.client_energy_settings (client_id);
create index client_energy_settings_updated_by_idx on public.client_energy_settings (updated_by);

revoke all on table public.client_energy_settings from public, anon, authenticated;
grant select on public.client_energy_settings to authenticated;
grant select, insert, update, delete on public.client_energy_settings to service_role;

alter table public.client_energy_settings enable row level security;
-- Coaches only (a past client's row too, like N1 history). The client has no policy, so no access.
create policy client_energy_settings_select on public.client_energy_settings for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[]));
create policy coach_two_step on public.client_energy_settings as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));

-- Sets the client's base factor; null puts the default (1.20) back by removing the row.
-- Refuses: 42501 not this coach's current client / two-step / unknown caller; PT429 client paused;
-- 22023 (hint bad_factor) outside 1.10-1.60 or more than 2 decimals.
create function public.save_client_energy_settings(p_workspace_id uuid, p_client_id uuid, p_base_factor numeric)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null or p_workspace_id is null or p_client_id is null
     or not public.is_coach_of(p_workspace_id)
     or p_workspace_id = any ((select public.coach_locked_workspaces())::uuid[])
     or not public.is_client_in(p_workspace_id, p_client_id) then
    raise exception 'You cannot change this client''s energy settings.' using errcode = '42501';
  end if;
  if private.is_paused(p_workspace_id, p_client_id) then
    raise exception 'client_paused' using errcode = 'PT429', hint = 'client_paused',
      detail = 'This client is paused. Unpause them (or upgrade) to change their settings.';
  end if;
  if p_base_factor is null then
    delete from public.client_energy_settings where workspace_id = p_workspace_id and client_id = p_client_id;
    return;
  end if;
  if p_base_factor < 1.10 or p_base_factor > 1.60 or p_base_factor <> round(p_base_factor, 2) then
    raise exception 'The base factor must be between 1.10 and 1.60.' using errcode = '22023', hint = 'bad_factor';
  end if;
  insert into public.client_energy_settings (workspace_id, client_id, base_factor, updated_by)
  values (p_workspace_id, p_client_id, p_base_factor, v_uid)
  on conflict (workspace_id, client_id) do update
    set base_factor = excluded.base_factor, updated_by = excluded.updated_by, updated_at = now();
end;
$$;
revoke execute on function public.save_client_energy_settings(uuid, uuid, numeric) from public, anon;
grant execute on function public.save_client_energy_settings(uuid, uuid, numeric) to authenticated;

-- 2. Plan option: weekdays / scheduled / manual -------------------------------------------------------------------------

alter table public.nutrition_week_plans
  add column high_days_from text not null default 'weekdays' check (high_days_from in ('weekdays', 'scheduled', 'manual')),
  add column manual_high_dates date[] not null default '{}'
    check (cardinality(manual_high_dates) <= 24 and array_position(manual_high_dates, null) is null),
  add constraint nutrition_week_plans_high_days_from_shape check (
    (high_days_from = 'weekdays' and cardinality(manual_high_dates) = 0)
    or (high_days_from = 'scheduled' and cardinality(manual_high_dates) = 0 and pattern = 'zigzag')
    or (high_days_from = 'manual' and pattern = 'zigzag'));

-- Same as N3's function plus the two trailing params. Everything else is unchanged (see 20261213100000_n3_week_plans.sql
-- for the plan JSON and the error hints). New: 22023 hint bad_high_days_from (not weekdays / scheduled / manual, or not
-- a zigzag) and hint bad_manual_dates (more than 3 in a week, more than 24, a date before the client's current week or
-- more than 8 weeks ahead, or dates without 'manual'). For 'scheduled' and 'manual' the highDays list stays the stored
-- fallback and the floor / macro checks run for 1, 2 and 3 higher days (the worst case of each, like the shared code).
drop function public.save_nutrition_week_plan(uuid, uuid, date, jsonb, boolean, boolean, text);
create function public.save_nutrition_week_plan(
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
    if cardinality(v_dates) > 24 or exists (select 1 from unnest(v_dates) d where d < v_monday or d > v_today + 56)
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
revoke execute on function public.save_nutrition_week_plan(uuid, uuid, date, jsonb, boolean, boolean, text, text, date[])
  from public, anon;
grant execute on function public.save_nutrition_week_plan(uuid, uuid, date, jsonb, boolean, boolean, text, text, date[])
  to authenticated;

-- 3. Automation key 'extra_workout_day' (coach-only; ON unless a row switches it off) -------------------------------------
-- The key check is extended from whatever it is now. The tick, the nudge cards and the client text never see this key.

do $$
declare
  v_def text;
begin
  select substring(pg_get_constraintdef(oid) from '^CHECK (.*)$') into v_def from pg_constraint
  where conrelid = 'public.automation_settings'::regclass and conname = 'automation_settings_key_check';
  if v_def is null then
    raise exception 'automation_settings_key_check not found';
  end if;
  execute 'alter table public.automation_settings drop constraint automation_settings_key_check';
  execute format('alter table public.automation_settings add constraint automation_settings_key_check '
    || 'check (%s or key = %L)', v_def, 'extra_workout_day');
end;
$$;

create or replace function private.automation_defaults(p_key text) returns jsonb
language sql immutable set search_path = '' as $$
  select case p_key
    when 'checkin_reminder' then '{"delay_hours": 24}'::jsonb
    when 'missed_session' then '{"push": false}'::jsonb
    when 'quiet_week' then '{"days": 5, "push": false}'::jsonb
    when 'rescan' then '{"weeks": 4, "push": false}'::jsonb
    when 'extra_workout_day' then '{"push": false}'::jsonb
  end;
$$;

create or replace function private.automation_check_params(p_key text, p_params jsonb) returns void
language plpgsql immutable set search_path = '' as $$
declare
  v_specs constant jsonb := '{
    "checkin_reminder": {"delay_hours": [12, 72]},
    "missed_session": {"push": "bool"},
    "quiet_week": {"days": [3, 14], "push": "bool"},
    "rescan": {"weeks": [2, 12], "push": "bool"},
    "extra_workout_day": {"push": "bool"}
  }';
  v_spec jsonb := v_specs -> p_key;
  v_k text;
  v_v jsonb;
begin
  if v_spec is null then
    raise exception 'Unknown automation.' using errcode = '22023', hint = 'bad_key';
  end if;
  if p_params is null or jsonb_typeof(p_params) <> 'object' or pg_column_size(p_params) > 1024 then
    raise exception 'The settings are not valid.' using errcode = '22023', hint = 'bad_params';
  end if;
  for v_k, v_v in select * from jsonb_each(p_params) loop
    if not v_spec ? v_k then
      raise exception 'Unknown setting %.', v_k using errcode = '22023', hint = 'bad_param';
    end if;
    if v_spec -> v_k = '"bool"'::jsonb then
      if jsonb_typeof(v_v) <> 'boolean' then
        raise exception 'Setting % must be on or off.', v_k using errcode = '22023', hint = 'bad_param';
      end if;
    elsif jsonb_typeof(v_v) <> 'number' or (v_v #>> '{}')::numeric <> trunc((v_v #>> '{}')::numeric) then
      raise exception 'Setting % must be a whole number.', v_k using errcode = '22023', hint = 'bad_param';
    elsif (v_v #>> '{}')::numeric < (v_spec -> v_k ->> 0)::numeric or (v_v #>> '{}')::numeric > (v_spec -> v_k ->> 1)::numeric then
      raise exception 'Setting % must be between % and %.', v_k, v_spec -> v_k ->> 0, v_spec -> v_k ->> 1
        using errcode = '22023', hint = 'out_of_range';
    end if;
  end loop;
end;
$$;

-- 4. Coach bell kind 'extra_workout_day' --------------------------------------------------------------------------------

alter table public.coach_notifications add column on_date date;
do $$
declare
  v_kind text;
  v_src text;
begin
  select substring(pg_get_constraintdef(oid) from '^CHECK (.*)$') into v_kind from pg_constraint
  where conrelid = 'public.coach_notifications'::regclass and conname = 'coach_notifications_kind_check';
  select substring(pg_get_constraintdef(oid) from '^CHECK (.*)$') into v_src from pg_constraint
  where conrelid = 'public.coach_notifications'::regclass and conname = 'coach_notifications_one_source';
  if v_kind is null or v_src is null then
    raise exception 'coach_notifications checks not found';
  end if;
  execute 'alter table public.coach_notifications drop constraint coach_notifications_kind_check, '
    || 'drop constraint coach_notifications_one_source';
  execute format('alter table public.coach_notifications add constraint coach_notifications_kind_check '
    || 'check (%s or kind = %L)', v_kind, 'extra_workout_day');
  execute format('alter table public.coach_notifications add constraint coach_notifications_one_source check ('
    || '(%s and on_date is null) or (kind = %L and log_id is not null and on_date is not null '
    || 'and num_nonnulls(metric_key, value, body_metric_id, measurement_id, goal_change_id, workout_id, plan_choice_id, swap_name) = 0))',
    v_src, 'extra_workout_day');
end;
$$;
-- One line per coach per client per day, however many extra workouts that day.
create unique index coach_notifications_extra_day_uniq on public.coach_notifications (recipient_id, client_id, kind, on_date)
  where on_date is not null;

-- 5. The alert ---------------------------------------------------------------------------------------------------------

-- Is p_day a lower zigzag day with no workout scheduled on it, in the plan in effect (latest effective_from <= p_day)?
-- Mirrors dayKindOf + resolveWeekPlan: weekdays = not in high_days; scheduled = the week's earliest 3 scheduled dates are
-- higher (none scheduled = linear, no lower day); manual = the picked dates of that ISO week are higher, a week with no
-- picks follows the scheduled rule. A day with a workout is never an "extra" day.
create function private.is_extra_lower_day(p_ws uuid, p_client uuid, p_day date) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  v_plan public.nutrition_week_plans%rowtype;
  v_monday date := p_day - (extract(isodow from p_day)::integer - 1);
  v_sched date[];
begin
  select * into v_plan from public.nutrition_week_plans p
  where p.workspace_id = p_ws and p.client_id = p_client and p.effective_from <= p_day
  order by p.effective_from desc limit 1;
  if not found or v_plan.pattern <> 'zigzag' then
    return false;
  end if;
  select coalesce(array_agg(d order by d), '{}') into v_sched
  from (select distinct w.scheduled_on d from public.workouts w
    where w.workspace_id = p_ws and w.client_id = p_client and w.scheduled_on between v_monday and v_monday + 6) s;
  if p_day = any (v_sched) then
    return false;
  end if;
  if v_plan.high_days_from = 'weekdays' then
    return not (extract(isodow from p_day)::smallint = any (v_plan.high_days));
  end if;
  if v_plan.high_days_from = 'manual' and exists (
       select 1 from unnest(v_plan.manual_high_dates) d where d between v_monday and v_monday + 6) then
    return not (p_day = any (v_plan.manual_high_dates));
  end if;
  -- Scheduled rule: higher days are the week's scheduled dates, so an unscheduled day is lower when any exist.
  return cardinality(v_sched) > 0;
end;
$$;
revoke execute on function private.is_extra_lower_day(uuid, uuid, date) from public, anon, authenticated, service_role;

create function private.notify_extra_workout_day() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_day date;
  v_on boolean;
  v_coach uuid;
begin
  -- Never block a client from finishing a workout.
  begin
    if new.status = 'completed' and new.finished_at is not null
       and (tg_op = 'INSERT' or old.status is distinct from 'completed') then
      v_day := (new.finished_at at time zone coalesce(public.client_zone(new.client_id, new.workspace_id), 'UTC'))::date;
      -- On unless a row switches it off (the client's own row first, else the workspace row).
      select coalesce((select a.enabled from public.automation_settings a
        where a.workspace_id = new.workspace_id and a.key = 'extra_workout_day'
          and (a.client_id = new.client_id or a.client_id is null)
        order by a.client_id nulls last limit 1), true) into v_on;
      if v_on and not private.is_paused(new.workspace_id, new.client_id)
         and private.is_extra_lower_day(new.workspace_id, new.client_id, v_day) then
        for v_coach in
          select wm.user_id from public.workspace_members wm
          where wm.workspace_id = new.workspace_id and wm.role in ('owner', 'staff')
        loop
          insert into public.coach_notifications (workspace_id, recipient_id, client_id, kind, log_id, on_date)
          values (new.workspace_id, v_coach, new.client_id, 'extra_workout_day', new.id, v_day)
          on conflict (recipient_id, client_id, kind, on_date) where on_date is not null do nothing;
        end loop;
      end if;
    end if;
  exception when others then
    null;
  end;
  return null;
end;
$$;
revoke execute on function private.notify_extra_workout_day() from public, anon, authenticated, service_role;

create trigger workout_logs_extra_workout_day after insert or update of status on public.workout_logs
  for each row when (new.status = 'completed') execute function private.notify_extra_workout_day();
