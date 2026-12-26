-- Temporary calorie weeks (plan: sovafit-ops/reviews/temp-calories-plan.md): the coach gives a client other calories from
-- one date to another, and the normal goal is back by itself the day after. Additive: one new table, two functions for the
-- coach, one private helper; four existing functions learn about a stretch and answer as before without one.
--
--   nutrition_temp_goals   one row per stretch of 1 to 28 days, never two on one day for a client. The calories are the
--                          coach's; the grams are copied from the normal goal when the stretch is saved, so a later change
--                          of the normal goal leaves the stretch as it was saved. Linear, or Zigzag with fixed higher
--                          weekdays or the days with a workout, like nutrition_week_plans.
--
-- A low number is not refused: the function answers with the lowest day, the client's minimum (at least 1,200) and
-- under_minimum, so the web page always can show its warning. The number saved is the number of the day: it is never lifted.
--
-- Access
--   coach of the workspace   reads the rows of their clients (a past client's too); writes only through the two functions,
--                            for a current client, after two-step, not while the client is paused.
--   client                   reads their own rows while a client of the workspace. Never writes.
--   everyone else            nothing. No insert / update / delete grant to signed-in users at all.
-- No push: the client sees the new number in the app.

set local lock_timeout = '5s';

-- For the "never two on one day" rule: uuid = inside a gist index. The rule names no operator class (it is the
-- default one for uuid), so it also works where the extension was already installed in another schema.
create extension if not exists btree_gist with schema extensions;

-- 1. Table -------------------------------------------------------------------------------------------------------------

create table public.nutrition_temp_goals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces on delete cascade,
  client_id uuid not null references auth.users on delete cascade,
  starts_on date not null,
  ends_on date not null, -- the last day of the stretch
  label text check (char_length(label) between 1 and 30),
  calories numeric(5, 0) not null check (calories between 1 and 10000),
  -- The normal goal's grams when it was saved (a goal can have calories only).
  protein_g numeric(5, 1) check (protein_g between 0 and 1000),
  carbs_g numeric(5, 1) check (carbs_g between 0 and 1000),
  fat_g numeric(5, 1) check (fat_g between 0 and 1000),
  pattern text not null default 'linear' check (pattern in ('linear', 'zigzag')),
  -- Zigzag: ISO weekdays (1 = Mon ... 7 = Sun) of the higher days, and the grams each higher day adds.
  high_days smallint[] check (
    high_days is null or (cardinality(high_days) between 1 and 3 and array_position(high_days, null) is null
      and 1 <= all (high_days) and 7 >= all (high_days))),
  high_days_from text not null default 'weekdays' check (high_days_from in ('weekdays', 'scheduled')),
  extra_protein_g numeric(4, 1) check (extra_protein_g between 0 and 300),
  extra_carbs_g numeric(4, 1) check (extra_carbs_g between 0 and 300),
  extra_fat_g numeric(4, 1) check (extra_fat_g between 0 and 300),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users on delete set null,
  constraint nutrition_temp_goals_dates check (ends_on >= starts_on and ends_on - starts_on <= 27),
  -- A stretch needs the client's normal goal; it goes with it.
  constraint nutrition_temp_goals_base_fk foreign key (workspace_id, client_id)
    references public.nutrition_targets (workspace_id, client_id) on delete cascade,
  constraint nutrition_temp_goals_no_overlap exclude using gist (
    workspace_id with =, client_id with =,
    daterange(starts_on, ends_on, '[]') with &&),
  constraint nutrition_temp_goals_shape check (
    case pattern
      when 'linear' then num_nonnulls(high_days, extra_protein_g, extra_carbs_g, extra_fat_g) = 0 and high_days_from = 'weekdays'
      else num_nonnulls(high_days, extra_protein_g, extra_carbs_g, extra_fat_g) = 4
        and extra_protein_g + extra_carbs_g + extra_fat_g > 0 and num_nonnulls(protein_g, carbs_g, fat_g) = 3
    end)
);
-- The exclusion index covers (workspace_id, client_id, day) lookups.
create index nutrition_temp_goals_client_idx on public.nutrition_temp_goals (client_id);
create index nutrition_temp_goals_created_by_idx on public.nutrition_temp_goals (created_by);
create index nutrition_temp_goals_updated_by_idx on public.nutrition_temp_goals (updated_by);

revoke all on table public.nutrition_temp_goals from public, anon, authenticated;
grant select on public.nutrition_temp_goals to authenticated;
grant select, insert, update, delete on public.nutrition_temp_goals to service_role;

alter table public.nutrition_temp_goals enable row level security;

create policy nutrition_temp_goals_select on public.nutrition_temp_goals for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or (client_id = (select auth.uid()) and workspace_id = any ((select public.my_client_workspaces())::uuid[])));
create policy coach_two_step on public.nutrition_temp_goals as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));

-- 2. The numbers of one day (private) --------------------------------------------------------------------------------------

-- week-plan.ts zigzagSplit for one weekday of a stretch, with p_high as the week's higher days: they get the extra grams,
-- the other days give the same total back in equal whole steps (1 kcal, 0.1 g), the first ones one step more. No higher
-- days: the stretch's own numbers. Not lifted to a minimum.
create function private.temp_goal_split(p_base numeric, p_extra numeric, p_step numeric, p_high smallint[], p_dow integer)
returns numeric
language sql immutable set search_path = '' as $$
  select p_base + case
    when cardinality(p_high) = 0 then 0
    when p_dow = any (p_high) then p_extra
    else -p_step * (div(p_extra / p_step * cardinality(p_high), 7 - cardinality(p_high))
      -- Its place among the lower days (from 0) against what is left over.
      + case when (select count(*) from generate_series(1, p_dow - 1) g where g <> all (p_high))
          < mod(p_extra / p_step * cardinality(p_high), 7 - cardinality(p_high)) then 1 else 0 end)
  end;
$$;

-- The numbers of p_day when a stretch covers it; no row when none does.
create function private.temp_goal_day(p_ws uuid, p_client uuid, p_day date)
returns table (calories numeric, protein_g numeric, carbs_g numeric, fat_g numeric)
language plpgsql stable security definer set search_path = '' as $$
declare
  t public.nutrition_temp_goals%rowtype;
  v_dow integer := extract(isodow from p_day);
  v_high smallint[] := '{}';
begin
  select * into t from public.nutrition_temp_goals g
  where g.workspace_id = p_ws and g.client_id = p_client and p_day between g.starts_on and g.ends_on;
  if not found then
    return;
  end if;
  if t.pattern = 'linear' then
    return query select t.calories, t.protein_g, t.carbs_g, t.fat_g;
    return;
  end if;
  if t.high_days_from = 'weekdays' then
    v_high := t.high_days;
  else
    -- The first three days with a workout in the day's own week (Monday first), also those outside the stretch.
    select coalesce(array_agg(extract(isodow from s.d)::smallint order by s.d), '{}') into v_high
    from (select distinct w.scheduled_on as d from public.workouts w
      where w.workspace_id = p_ws and w.client_id = p_client and w.scheduled_on between p_day - (v_dow - 1) and p_day - (v_dow - 1) + 6
      order by 1 limit 3) s;
  end if;
  return query select
    private.temp_goal_split(t.calories, private.week_plan_kcal(t.extra_protein_g, t.extra_carbs_g, t.extra_fat_g), 1, v_high, v_dow),
    private.temp_goal_split(t.protein_g, t.extra_protein_g, 0.1, v_high, v_dow),
    private.temp_goal_split(t.carbs_g, t.extra_carbs_g, 0.1, v_high, v_dow),
    private.temp_goal_split(t.fat_g, t.extra_fat_g, 0.1, v_high, v_dow);
end;
$$;

revoke execute on function private.temp_goal_split(numeric, numeric, numeric, smallint[], integer),
  private.temp_goal_day(uuid, uuid, date) from public, anon, authenticated, service_role;

-- 3. Saving and ending a stretch -----------------------------------------------------------------------------------------------

-- p_plan: { "pattern": "linear" } or { "pattern": "zigzag", "highDays": [6, 7], "extra": { "protein": 0, "carbs": 60, "fat": 0 } }.
-- p_id: change a stretch that has not started. Answers { id, lowest_kcal, floor_kcal, under_minimum }.
-- Refuses: 42501 not this coach's current client / two-step / unknown caller or stretch; PT429 client paused; 55000 no normal
-- goal (no_base_goal) or already started (already_started); 22023 bad input (bad_date / bad_calories / bad_label /
-- bad_pattern / bad_high_days_from / bad_high_days / bad_grams / bad_number); 23514 a lower day under 0 g (macro_below_zero)
-- or under 1 kcal (lower_day_zero); 23P01 another stretch on one of the days (overlap, with its label and dates in the detail).
create function public.save_nutrition_temp_goal(
  p_workspace_id uuid, p_client_id uuid, p_starts_on date, p_ends_on date, p_calories numeric,
  p_plan jsonb default '{"pattern": "linear"}', p_high_days_from text default 'weekdays', p_label text default null,
  p_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_base public.nutrition_targets%rowtype;
  v_old public.nutrition_temp_goals%rowtype;
  v_clash public.nutrition_temp_goals%rowtype;
  v_today date;
  v_label text := nullif(btrim(coalesce(p_label, '')), '');
  v_from text := coalesce(p_high_days_from, 'weekdays');
  v_pattern text;
  v_days smallint[];
  v_elem jsonb;
  v_ep numeric; v_ec numeric; v_ef numeric;
  v_kcal numeric;
  v_n integer;
  v_floor numeric;
  v_lowest numeric := p_calories;
  v_id uuid;
begin
  -- Who: a coach of the workspace who passed two-step, for a current client of it, not paused.
  if v_uid is null or p_workspace_id is null or p_client_id is null
     or not public.is_coach_of(p_workspace_id)
     or p_workspace_id = any ((select public.coach_locked_workspaces())::uuid[])
     or not public.is_client_in(p_workspace_id, p_client_id) then
    raise exception 'You cannot set temporary calories for this client.' using errcode = '42501';
  end if;
  if private.is_paused(p_workspace_id, p_client_id) then
    raise exception 'client_paused' using errcode = 'PT429', hint = 'client_paused',
      detail = 'This client is paused. Unpause them (or upgrade) to edit their plan.';
  end if;

  -- Plain inputs. Dates are the client's own calendar days.
  v_today := public.client_today(p_client_id, p_workspace_id);
  if p_starts_on is null or p_ends_on is null or p_starts_on < v_today or p_starts_on > v_today + 366
     or p_ends_on < p_starts_on or p_ends_on - p_starts_on > 27 then
    raise exception 'Pick 1 to 28 days, from today to a year ahead.' using errcode = '22023', hint = 'bad_date';
  end if;
  if p_calories is null or p_calories not between 1 and 10000 or p_calories <> trunc(p_calories) then
    raise exception 'Enter whole calories from 1 to 10,000.' using errcode = '22023', hint = 'bad_calories';
  end if;
  if char_length(v_label) > 30 then
    raise exception 'Keep the label to 30 characters.' using errcode = '22023', hint = 'bad_label';
  end if;
  if p_plan is null or jsonb_typeof(p_plan) <> 'object' or pg_column_size(p_plan) > 4096 then
    raise exception 'The plan is not valid.' using errcode = '22023', hint = 'bad_pattern';
  end if;
  v_pattern := p_plan ->> 'pattern';
  if jsonb_typeof(p_plan -> 'pattern') is distinct from 'string' or v_pattern not in ('linear', 'zigzag') then
    raise exception 'Pick Linear or Zigzag.' using errcode = '22023', hint = 'bad_pattern';
  end if;
  if v_from not in ('weekdays', 'scheduled') or (v_from <> 'weekdays' and v_pattern <> 'zigzag') then
    raise exception 'Choose fixed weekdays or workout days (zigzag only).' using errcode = '22023', hint = 'bad_high_days_from';
  end if;
  if v_pattern = 'zigzag' then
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
    if jsonb_typeof(p_plan -> 'extra') is distinct from 'object' then
      raise exception 'Enter the grams for the higher days.' using errcode = '22023', hint = 'bad_grams';
    end if;
    v_ep := private.week_plan_num(p_plan -> 'extra' -> 'protein', 0, 300, 1, 'higher-day protein');
    v_ec := private.week_plan_num(p_plan -> 'extra' -> 'carbs', 0, 300, 1, 'higher-day carbs');
    v_ef := private.week_plan_num(p_plan -> 'extra' -> 'fat', 0, 300, 1, 'higher-day fat');
    if v_ep + v_ec + v_ef = 0 then
      raise exception 'Add some grams on the higher days.' using errcode = '22023', hint = 'bad_grams';
    end if;
  end if;

  -- The same lock as every goal change, so the normal goal and the other stretches cannot change under this check.
  perform pg_advisory_xact_lock(hashtextextended('nutrition_goal:' || p_client_id::text, 0));
  select * into v_base from public.nutrition_targets t where t.workspace_id = p_workspace_id and t.client_id = p_client_id;
  if not found or v_base.calories is null
     or (v_pattern = 'zigzag' and num_nonnulls(v_base.protein_g, v_base.carbs_g, v_base.fat_g) < 3) then
    raise exception 'Set the client''s daily goal first.' using errcode = '55000', hint = 'no_base_goal';
  end if;

  if v_pattern = 'zigzag' then
    -- Weekdays: the higher days are known. Workout days: a week can have any number of them, so 1 to 3 are all checked.
    v_kcal := private.week_plan_kcal(v_ep, v_ec, v_ef);
    for v_n in select g from generate_series(case when v_from = 'weekdays' then cardinality(v_days) else 1 end,
                                             case when v_from = 'weekdays' then cardinality(v_days) else 3 end) g loop
      if v_base.protein_g * 10 - ceil(v_ep * 10 * v_n / (7 - v_n)) < 0
         or v_base.carbs_g * 10 - ceil(v_ec * 10 * v_n / (7 - v_n)) < 0
         or v_base.fat_g * 10 - ceil(v_ef * 10 * v_n / (7 - v_n)) < 0 then
        raise exception 'A lower day would go under 0 g of a macro.' using errcode = '23514', hint = 'macro_below_zero';
      end if;
      v_lowest := p_calories - ceil(v_kcal * v_n / (7 - v_n));
      if v_lowest < 1 then
        raise exception 'A lower day would go under 1 kcal.' using errcode = '23514', hint = 'lower_day_zero';
      end if;
    end loop;
    if v_from = 'weekdays' then -- the lowest day the stretch really has
      select min(private.temp_goal_split(p_calories, v_kcal, 1, v_days, extract(isodow from p_starts_on + g)::integer)) into v_lowest
      from generate_series(0, p_ends_on - p_starts_on) g;
    end if;
  end if;

  if p_id is not null then
    select * into v_old from public.nutrition_temp_goals t
    where t.id = p_id and t.workspace_id = p_workspace_id and t.client_id = p_client_id for update;
    if not found then
      raise exception 'You cannot change this stretch.' using errcode = '42501';
    end if;
    if v_old.starts_on <= v_today then
      raise exception 'These days have already started. You can end them sooner.' using errcode = '55000', hint = 'already_started';
    end if;
  end if;
  select * into v_clash from public.nutrition_temp_goals t
  where t.workspace_id = p_workspace_id and t.client_id = p_client_id and t.id is distinct from p_id
    and t.starts_on <= p_ends_on and t.ends_on >= p_starts_on
  order by t.starts_on limit 1;
  if found then
    raise exception 'Some of these days already have temporary calories.' using errcode = '23P01', hint = 'overlap',
      detail = jsonb_build_object('label', v_clash.label, 'starts_on', v_clash.starts_on, 'ends_on', v_clash.ends_on)::text;
  end if;

  if p_id is null then
    insert into public.nutrition_temp_goals (workspace_id, client_id, starts_on, ends_on, label, calories, protein_g, carbs_g, fat_g,
      pattern, high_days, high_days_from, extra_protein_g, extra_carbs_g, extra_fat_g, created_by, updated_by)
    values (p_workspace_id, p_client_id, p_starts_on, p_ends_on, v_label, p_calories, v_base.protein_g, v_base.carbs_g, v_base.fat_g,
      v_pattern, v_days, v_from, v_ep, v_ec, v_ef, v_uid, v_uid)
    returning id into v_id;
  else
    update public.nutrition_temp_goals set starts_on = p_starts_on, ends_on = p_ends_on, label = v_label, calories = p_calories,
      protein_g = v_base.protein_g, carbs_g = v_base.carbs_g, fat_g = v_base.fat_g, pattern = v_pattern, high_days = v_days,
      high_days_from = v_from, extra_protein_g = v_ep, extra_carbs_g = v_ec, extra_fat_g = v_ef, updated_at = now(), updated_by = v_uid
    where id = p_id returning id into v_id;
  end if;

  -- week-plan.ts DAY_FLOOR_KCAL, or the coach's own higher minimum for this client. Told, not refused.
  v_floor := greatest(1200, coalesce(v_base.min_calories, 0));
  return jsonb_build_object('id', v_id, 'lowest_kcal', v_lowest, 'floor_kcal', v_floor, 'under_minimum', v_lowest < v_floor);
end;
$$;

-- p_ends_on: end a started stretch sooner, today at the earliest. Without it: remove. One that starts today or later is
-- deleted; one that started before ends yesterday, so the days lived under it keep their number. Touches only that row.
-- Refuses: 42501 not this coach's current client / two-step / unknown stretch; PT429 client paused; 55000 already over
-- (already_over) or not started, which is edited instead (not_started); 22023 not an earlier end (bad_date).
create function public.end_nutrition_temp_goal(p_id uuid, p_ends_on date default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  t public.nutrition_temp_goals%rowtype;
  v_today date;
begin
  select * into t from public.nutrition_temp_goals g where g.id = p_id;
  if v_uid is null or t.id is null
     or not public.is_coach_of(t.workspace_id)
     or t.workspace_id = any ((select public.coach_locked_workspaces())::uuid[])
     or not public.is_client_in(t.workspace_id, t.client_id) then
    raise exception 'You cannot change this stretch.' using errcode = '42501';
  end if;
  if private.is_paused(t.workspace_id, t.client_id) then
    raise exception 'client_paused' using errcode = 'PT429', hint = 'client_paused',
      detail = 'This client is paused. Unpause them (or upgrade) to edit their plan.';
  end if;
  -- Read again under the lock: another tab may have moved or removed it.
  perform pg_advisory_xact_lock(hashtextextended('nutrition_goal:' || t.client_id::text, 0));
  select * into t from public.nutrition_temp_goals g where g.id = p_id for update;
  if not found then
    raise exception 'You cannot change this stretch.' using errcode = '42501';
  end if;
  v_today := public.client_today(t.client_id, t.workspace_id);
  if t.ends_on < v_today then
    raise exception 'These days are already over.' using errcode = '55000', hint = 'already_over';
  end if;
  if p_ends_on is null then
    if t.starts_on >= v_today then
      delete from public.nutrition_temp_goals where id = p_id;
    else
      update public.nutrition_temp_goals set ends_on = v_today - 1, updated_at = now(), updated_by = v_uid where id = p_id;
    end if;
    return;
  end if;
  if t.starts_on > v_today then
    raise exception 'These days have not started yet. Change them instead.' using errcode = '55000', hint = 'not_started';
  end if;
  if p_ends_on < v_today or p_ends_on > t.ends_on then
    raise exception 'Pick a day from today to the last day.' using errcode = '22023', hint = 'bad_date';
  end if;
  update public.nutrition_temp_goals set ends_on = p_ends_on, updated_at = now(), updated_by = v_uid where id = p_id;
end;
$$;

revoke execute on function public.save_nutrition_temp_goal(uuid, uuid, date, date, numeric, jsonb, text, text, uuid),
  public.end_nutrition_temp_goal(uuid, date) from public, anon, service_role;
grant execute on function public.save_nutrition_temp_goal(uuid, uuid, date, date, numeric, jsonb, text, text, uuid),
  public.end_nutrition_temp_goal(uuid, date) to authenticated;

-- 4. The alerts follow the stretch on its days; other days as before (private grants stay) --------------------------------------

create or replace function private.energy_scheduled_plan(p_ws uuid, p_client uuid, p_day date) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select t.pattern = 'zigzag' and t.high_days_from = 'scheduled' from public.nutrition_temp_goals t
      where t.workspace_id = p_ws and t.client_id = p_client and p_day between t.starts_on and t.ends_on),
    (select p.pattern = 'zigzag' and p.high_days_from = 'scheduled'
      from public.nutrition_week_plans p
      where p.workspace_id = p_ws and p.client_id = p_client and p.effective_from <= p_day
      order by p.effective_from desc limit 1), false);
$$;

create or replace function private.is_extra_lower_day(p_ws uuid, p_client uuid, p_day date) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  v_pattern text;
  v_from text;
  v_high smallint[];
  v_dates date[];
  v_monday date := p_day - (extract(isodow from p_day)::integer - 1);
  v_sched date[];
begin
  select t.pattern, t.high_days_from, t.high_days, '{}'::date[] into v_pattern, v_from, v_high, v_dates
  from public.nutrition_temp_goals t
  where t.workspace_id = p_ws and t.client_id = p_client and p_day between t.starts_on and t.ends_on;
  if not found then
    select p.pattern, p.high_days_from, p.high_days, p.manual_high_dates into v_pattern, v_from, v_high, v_dates
    from public.nutrition_week_plans p
    where p.workspace_id = p_ws and p.client_id = p_client and p.effective_from <= p_day
    order by p.effective_from desc limit 1;
  end if;
  if not found or v_pattern <> 'zigzag' then
    return false;
  end if;
  select coalesce(array_agg(d order by d), '{}') into v_sched
  from (select distinct w.scheduled_on d from public.workouts w
    where w.workspace_id = p_ws and w.client_id = p_client and w.scheduled_on between v_monday and v_monday + 6) s;
  if p_day = any (v_sched) then
    return false;
  end if;
  if v_from = 'weekdays' then
    return not (extract(isodow from p_day)::smallint = any (v_high));
  end if;
  if v_from = 'manual' and exists (
       select 1 from unnest(v_dates) d where d between v_monday and v_monday + 6) then
    return not (p_day = any (v_dates));
  end if;
  -- Scheduled rule: higher days are the week's scheduled dates, so an unscheduled day is lower when any exist.
  return cardinality(v_sched) > 0;
end;
$$;

-- 5. Weekly insights and the admin site's "view as": the live definitions plus the stretch (grants stay) ------------------------

create or replace function public.insights_inputs(p_workspace_id uuid, p_client_ids uuid[], p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_client uuid;
  v_zone text;
  v_out jsonb := '[]'::jsonb;
begin
  if (select auth.uid()) is not null then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_client_ids is null or cardinality(p_client_ids) > 25 or p_from is null or p_to is null or p_to < p_from
     or p_to - p_from > 70 then
    raise exception 'insights_inputs: bad range' using errcode = '22023';
  end if;
  foreach v_client in array p_client_ids loop
    -- Current clients of this workspace only.
    if not exists (select 1 from public.workspace_members m
                   where m.workspace_id = p_workspace_id and m.user_id = v_client and m.role = 'client') then
      continue;
    end if;
    v_zone := coalesce(public.client_zone(v_client, p_workspace_id), private.workspace_zone(p_workspace_id));
    v_out := v_out || jsonb_build_object(
      'client_id', v_client,
      'scheduled', coalesce((
        select jsonb_agg(jsonb_build_object('d', w.scheduled_on, 'src', w.source_workout_id, 'name', w.name,
          'done', exists (select 1 from public.workout_logs l where l.workout_id = w.id and l.status = 'completed'))
          order by w.scheduled_on, w.id)
        from public.workouts w
        where w.workspace_id = p_workspace_id and w.client_id = v_client
          and w.scheduled_on between p_from and p_to), '[]'::jsonb),
      'logs', coalesce((
        select jsonb_agg(jsonb_build_object('id', l.id, 'd', (l.finished_at at time zone v_zone)::date, 'feel', l.feel,
          'src', w.source_workout_id, 'name', coalesce(w.name, l.name),
          'sets', coalesce((
            select jsonb_agg(jsonb_build_array(coalesce(e.name, ''), le.tracking_type, coalesce(le.weight_per_side, false),
              s.actual_weight_kg, s.actual_reps) order by le.position, s.position)
            from public.log_sets s
            join public.log_exercises le on le.id = s.log_exercise_id
            left join public.exercises e on e.id = le.exercise_id
            where s.log_id = l.id and s.completed_at is not null), '[]'::jsonb))
          order by l.finished_at, l.id)
        from public.workout_logs l left join public.workouts w on w.id = l.workout_id
        where l.workspace_id = p_workspace_id and l.client_id = v_client and l.status = 'completed'
          and l.finished_at is not null
          and (l.finished_at at time zone v_zone)::date between p_from and p_to), '[]'::jsonb),
      -- One row per logged day. A day whose meals carry no number keeps null (logged, no number), never 0.
      'meals', coalesce((
        select jsonb_agg(jsonb_build_object('d', x.d, 'kcal', x.kcal, 'p', x.p) order by x.d)
        from (select ml.eaten_on as d, sum(ml.calories) as kcal, sum(ml.protein_g) as p
              from public.meals ml
              where ml.workspace_id = p_workspace_id and ml.client_id = v_client
                and ml.eaten_on between p_from and p_to
              group by ml.eaten_on) x), '[]'::jsonb),
      'first_meal', (select min(ml.eaten_on) from public.meals ml
                     where ml.workspace_id = p_workspace_id and ml.client_id = v_client),
      'target', (select jsonb_build_object('calories', t.calories, 'protein', t.protein_g, 'carbs', t.carbs_g,
                   'fat', t.fat_g, 'min_calories', t.min_calories)
                 from public.nutrition_targets t where t.workspace_id = p_workspace_id and t.client_id = v_client),
      'week_plans', coalesce((
        select jsonb_agg(to_jsonb(wp) - 'id' - 'workspace_id' - 'client_id' - 'note' - 'created_by' - 'updated_by'
          order by wp.effective_from)
        from public.nutrition_week_plans wp where wp.workspace_id = p_workspace_id and wp.client_id = v_client),
        '[]'::jsonb),
      -- Temporary weeks that touch these days (nutrition_temp_goals): their label and who saved them stay out.
      'temp_goals', coalesce((
        select jsonb_agg(to_jsonb(tg) - 'id' - 'workspace_id' - 'client_id' - 'label' - 'created_at' - 'created_by' - 'updated_at' - 'updated_by'
          order by tg.starts_on)
        from public.nutrition_temp_goals tg
        where tg.workspace_id = p_workspace_id and tg.client_id = v_client and tg.starts_on <= p_to and tg.ends_on >= p_from),
        '[]'::jsonb),
      'goal', (select jsonb_build_object('direction', nc.direction, 'rate_lb_week', nc.rate_lb_week)
               from public.nutrition_calculations nc
               where nc.workspace_id = p_workspace_id and nc.client_id = v_client and nc.sent
               order by nc.created_at desc limit 1),
      'weights', coalesce((
        select jsonb_agg(jsonb_build_object('d', b.measured_on, 'kg', b.value) order by b.measured_on, b.measured_at)
        from public.body_metrics b
        where b.workspace_id = p_workspace_id and b.client_id = v_client and b.metric_key = 'weight_kg'
          and b.measured_on between p_from and p_to), '[]'::jsonb),
      'sleep', coalesce((
        select jsonb_agg(jsonb_build_object('d', b.measured_on, 'h', b.value) order by b.measured_on, b.measured_at)
        from public.body_metrics b
        where b.workspace_id = p_workspace_id and b.client_id = v_client and b.metric_key = 'sleep_hours'
          and b.measured_on between p_from and p_to), '[]'::jsonb),
      'last_scan', (select max(bm.measured_on) from public.body_measurements bm
                    where bm.workspace_id = p_workspace_id and bm.client_id = v_client),
      'prs', coalesce((
        select jsonb_agg((pr.achieved_at at time zone v_zone)::date order by pr.achieved_at)
        from public.personal_records pr
        where pr.workspace_id = p_workspace_id and pr.client_id = v_client
          and (pr.achieved_at at time zone v_zone)::date between p_from and p_to), '[]'::jsonb),
      'open_insights', (select count(*) from public.client_insights i
                        where i.workspace_id = p_workspace_id and i.client_id = v_client
                          and i.status not in ('resolved', 'dismissed'))
    );
  end loop;
  return v_out;
end;
$function$;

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
    'coach_meals', (select count(*) from public.coach_meals cm where cm.workspace_id = v_ws and cm.deleted_at is null),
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
