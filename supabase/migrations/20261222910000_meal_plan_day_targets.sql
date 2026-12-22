-- Coach day targets on meal plans. Additive: one new coach-only table, and save_meal_plan replaced (same signature) to write it.
--
--  meal_plan_version_day_targets  one row per plan version that has coach-set targets: {"<week>-<day>": {kcal, protein, carbs, fat}}
--                                 for ONLY the days the coach set (other days are computed by shared zigzagSplit). Coaches of the
--                                 workspace read it (RLS); only save_meal_plan writes it. Clients, other workspaces and anon get nothing.
--                                 Deleting the plan (or workspace) removes its targets (FK cascade through the version).
--
-- save_meal_plan: new optional p_plan.day_targets. Absent or null = carry the previous version's targets forward (days after a
-- shortened cycle dropped); {} = none (no row stored). Written in the same transaction as the version, so a bad value saves nothing.
-- Rename-only saves (no items) make no version and ignore day_targets. Old web code that does not send it keeps saving fine.
-- 22023 for a bad day_targets. Deploy order: this migration before the web change. Free tier: <= 8 KB per version.

set local lock_timeout = '5s';

create table public.meal_plan_version_day_targets (
  version_id uuid primary key,
  workspace_id uuid not null,
  targets jsonb not null check (jsonb_typeof(targets) = 'object' and targets <> '{}' and pg_column_size(targets) <= 8192),
  created_at timestamptz not null default now(),
  foreign key (workspace_id, version_id) references public.meal_plan_versions (workspace_id, id) on delete cascade
);

revoke all on table public.meal_plan_version_day_targets from public, anon, authenticated, service_role;
grant select on public.meal_plan_version_day_targets to authenticated, service_role;
alter table public.meal_plan_version_day_targets enable row level security;
-- Coaches of the workspace only (no client path). Writes only through save_meal_plan (definer).
create policy meal_plan_version_day_targets_select on public.meal_plan_version_day_targets for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[]));
create policy coach_two_step on public.meal_plan_version_day_targets as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));

create or replace function public.save_meal_plan(p_plan jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  v_uid uuid := (select auth.uid());
  v_ws uuid;
  v_id uuid;
  v_plan public.meal_plans;
  v_exists boolean := false;
  v_name text;
  v_note text;
  v_cycle integer;
  v_items jsonb := '[]';
  it jsonb;
  v_b jsonb;
  v_ver uuid;
  v_word text;
  v_dt jsonb;
  v_k text;
  v_v jsonb;
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if p_plan is null or jsonb_typeof(p_plan) <> 'object' or jsonb_typeof(p_plan -> 'workspace_id') is distinct from 'string'
     or (p_plan ->> 'workspace_id') !~ c_uuid
     or (p_plan ? 'id' and jsonb_typeof(p_plan -> 'id') <> 'null'
       and (jsonb_typeof(p_plan -> 'id') <> 'string' or (p_plan ->> 'id') !~ c_uuid)) then
    raise exception 'The meal plan is not valid.' using errcode = '22023';
  end if;
  v_ws := (p_plan ->> 'workspace_id')::uuid;
  if not public.is_coach_of(v_ws) then
    raise exception 'You cannot save meal plans here.' using errcode = '42501';
  end if;
  if not private.rate_take('meal_plan:' || v_uid::text, interval '1 minute', 30) then
    raise exception 'rate_limited' using errcode = 'PT429', hint = 'Too many meal plan changes. Try again in a minute.';
  end if;
  v_id := nullif(p_plan ->> 'id', '')::uuid;
  if v_id is not null then
    select * into v_plan from public.meal_plans where id = v_id for update;
    v_exists := found;
    if v_exists and v_plan.workspace_id <> v_ws then
      raise exception 'You cannot change this meal plan.' using errcode = '42501';
    end if;
  end if;
  if not v_exists and (select count(*) from public.meal_plans where workspace_id = v_ws and archived_at is null) >= 500 then
    raise exception 'You have reached the meal plan limit.' using errcode = '54000';
  end if;

  v_name := btrim(p_plan ->> 'name');
  if jsonb_typeof(p_plan -> 'name') is distinct from 'string' or char_length(coalesce(v_name, '')) not between 1 and 60 then
    raise exception 'The name must be 1 to 60 characters.' using errcode = '22023';
  end if;
  if p_plan ? 'note' and jsonb_typeof(p_plan -> 'note') not in ('string', 'null') then
    raise exception 'The note is not valid.' using errcode = '22023';
  end if;
  v_note := btrim(coalesce(p_plan ->> 'note', case when v_exists then v_plan.note else '' end));
  if char_length(v_note) > 500 then
    raise exception 'The note must be 500 characters or fewer.' using errcode = '22023';
  end if;
  v_word := coalesce(private.meal_plan_banned_word(v_name), private.meal_plan_banned_word(v_note));
  if v_word is not null then
    raise exception 'Please do not use "%".', v_word using errcode = '22023', hint = 'banned_word';
  end if;
  if p_plan ? 'archived' and jsonb_typeof(p_plan -> 'archived') <> 'boolean' then
    raise exception 'The meal plan is not valid.' using errcode = '22023';
  end if;

  if not p_plan ? 'items' then
    if not v_exists then
      raise exception 'A new meal plan needs its items.' using errcode = '22023';
    end if;
    update public.meal_plans set name = v_name, note = v_note, updated_at = now(),
      archived_at = case when p_plan ? 'archived' then case when (p_plan ->> 'archived')::boolean
        then coalesce(archived_at, now()) end else archived_at end
    where id = v_id;
    return jsonb_build_object('plan_id', v_id, 'version_id', v_plan.current_version_id);
  end if;

  if jsonb_typeof(p_plan -> 'cycle_weeks') is distinct from 'number' or (p_plan ->> 'cycle_weeks')::numeric not in (1, 2, 3, 4) then
    raise exception 'A plan repeats every 1 to 4 weeks.' using errcode = '22023';
  end if;
  v_cycle := (p_plan ->> 'cycle_weeks')::integer;
  if jsonb_typeof(p_plan -> 'items') <> 'array' or jsonb_array_length(p_plan -> 'items') > 400 then
    raise exception 'A plan has at most 400 items.' using errcode = '22023';
  end if;
  for it in select value from jsonb_array_elements(p_plan -> 'items') loop
    v_b := private.meal_plan_build_item(v_ws, it, true);
    if (v_b ->> 'week')::integer > v_cycle then
      raise exception 'An item is in a week after the cycle.' using errcode = '22023';
    end if;
    v_items := v_items || jsonb_build_array(v_b);
  end loop;
  perform private.meal_plan_check_items(v_items);
  -- day_targets (optional): {"<week>-<day>": {kcal, protein, carbs, fat}} for the days the coach set. Absent or null = carry
  -- the previous version's forward; {} = none. Old callers that do not send it keep saving as before.
  if p_plan ? 'day_targets' and jsonb_typeof(p_plan -> 'day_targets') <> 'null' then
    v_dt := p_plan -> 'day_targets';
    if jsonb_typeof(v_dt) <> 'object' or pg_column_size(v_dt) > 8192 then
      raise exception 'The day targets are not valid.' using errcode = '22023';
    end if;
    for v_k, v_v in select key, value from jsonb_each(v_dt) loop
      if v_k !~ '^[1-4]-[1-7]$' or split_part(v_k, '-', 1)::integer > v_cycle or jsonb_typeof(v_v) <> 'object'
         or exists (select 1 from jsonb_object_keys(v_v) k where k not in ('kcal', 'protein', 'carbs', 'fat'))
         or exists (select 1 from unnest(array['kcal', 'protein', 'carbs', 'fat']) f
           where jsonb_typeof(v_v -> f) is distinct from 'number' or (v_v ->> f)::numeric not between 0 and 10000) then
        raise exception 'The day targets are not valid.' using errcode = '22023';
      end if;
    end loop;
  elsif v_exists and v_plan.current_version_id is not null then
    select t.targets into v_dt from public.meal_plan_version_day_targets t where t.version_id = v_plan.current_version_id;
    if v_dt is not null then
      select coalesce(jsonb_object_agg(e.key, e.value), '{}') into v_dt from jsonb_each(v_dt) e
      where split_part(e.key, '-', 1)::integer <= v_cycle;
    end if;
  end if;

  if v_exists then
    update public.meal_plans set name = v_name, note = v_note, cycle_weeks = v_cycle, updated_at = now(),
      archived_at = case when p_plan ? 'archived' then case when (p_plan ->> 'archived')::boolean
        then coalesce(archived_at, now()) end else archived_at end
    where id = v_id;
  else
    insert into public.meal_plans (id, workspace_id, name, note, cycle_weeks, created_by, archived_at)
    values (coalesce(v_id, gen_random_uuid()), v_ws, v_name, v_note, v_cycle, v_uid,
      case when (p_plan ->> 'archived')::boolean then now() end)
    returning id into v_id;
  end if;
  -- Totals per day: every plain item and the first (by position) of each "or" group (countedItems + sumMacros).
  insert into public.meal_plan_versions (plan_id, workspace_id, cycle_weeks, created_by, totals)
  values (v_id, v_ws, v_cycle, v_uid, (
    select coalesce(jsonb_object_agg(t.k, jsonb_build_object('kcal', round(t.kcal), 'protein', round(t.protein, 1),
      'carbs', round(t.carbs, 1), 'fat', round(t.fat, 1))), '{}')
    from (select (c.x ->> 'week') || '-' || (c.x ->> 'day') as k, sum((c.x ->> 'kcal')::numeric) as kcal,
        sum((c.x ->> 'protein')::numeric) as protein, sum((c.x ->> 'carbs')::numeric) as carbs,
        sum((c.x ->> 'fat')::numeric) as fat
      from (select x, row_number() over (partition by x ->> 'week', x ->> 'day', x ->> 'slot', x ->> 'alt_group'
          order by (x ->> 'position')::integer) as rn
        from jsonb_array_elements(v_items) x) c
      where c.x ->> 'alt_group' is null or c.rn = 1
      group by 1) t))
  returning id into v_ver;
  if v_dt is not null and v_dt <> '{}' then
    insert into public.meal_plan_version_day_targets (version_id, workspace_id, targets) values (v_ver, v_ws, v_dt);
  end if;
  insert into public.meal_plan_items (version_id, workspace_id, week, day, slot, position, alt_group, kind, food_version_id,
    recipe_version_id, coach_meal_id, serving_label, quantity, grams, name, brand, kcal, protein_g, carbs_g, fat_g, fiber_g)
  select v_ver, v_ws, (x ->> 'week')::smallint, (x ->> 'day')::smallint, x ->> 'slot', (x ->> 'position')::smallint,
    (x ->> 'alt_group')::smallint, x ->> 'kind', (x ->> 'food_version_id')::uuid, (x ->> 'recipe_version_id')::uuid,
    (x ->> 'coach_meal_id')::uuid, x ->> 'serving_label', (x ->> 'quantity')::numeric, (x ->> 'grams')::numeric,
    x ->> 'name', x ->> 'brand', (x ->> 'kcal')::numeric, (x ->> 'protein')::numeric, (x ->> 'carbs')::numeric,
    (x ->> 'fat')::numeric, (x ->> 'fiber')::numeric
  from jsonb_array_elements(v_items) x;
  update public.meal_plans set current_version_id = v_ver where id = v_id;
  return jsonb_build_object('plan_id', v_id, 'version_id', v_ver);
end;
$$;

revoke execute on function public.save_meal_plan(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.save_meal_plan(jsonb) to authenticated;
