-- N4 meal plans (plan: sovafit-ops/plans/nutrition/n4-plan.md sections 3-5 + owner decisions 17 Dec 2026; shared logic:
-- packages/shared/src/food/meal-plan.ts). Additive only: five new tables, two nullable columns on meals, one column and
-- one bell kind on coach_notifications, new functions. Needs 20261218450000_n2_recipes.sql (recipe_share_add).
--
--  meal_plans               the coach's library (name, note, 1-4 week cycle). Clients never read the library; they read
--                           only plans assigned to them (name and note).
--  meal_plan_versions       immutable; saving a plan's items makes a new version, so past days never change.
--  meal_plan_items          immutable items of a version: week 1-4, ISO day 1-7, slot (Breakfast/Lunch/Dinner/Snack),
--                           position 0-9, kind food | recipe | coach_meal | quick (a named line with numbers) | pick
--                           ("Client picks from recipe book": the numbers are the slot's budget). alt_group = "or" choices
--                           (max 3 per slot group; the first by position counts in totals, as countedItems).
--  client_meal_plans        an assignment: one version from starts_on to ends_on (1-26 weeks), repeating its cycle.
--                           At most one assignment covers a client's day in a workspace (assign ends the older one the
--                           day before; enforced under a per-client advisory lock, writes only through the RPCs).
--  client_meal_plan_days    the coach's change to one slot of one date: new items (jsonb, server-built) or cleared.
--  client_meal_plan_choices the client's choice for one slot of one date (owner 17 Dec: any day of the plan, past, today
--                           or future, changeable or undone any time): a swap (another meal of the same plan, kept as a
--                           server-built snapshot) or picks from the recipe book. Choosing logs nothing; "Log this" logs
--                           the choice, today or earlier only. The coach's change to that slot clears it.
--  meals.plan_item_id       set only by log_planned_item (the planned item or the slot's choice), so "As planned"
--   + plan_assignment_id    is exact. Not in the client's column grants. plan_item_id has no foreign key: it may be the
--                           id of an override item (inside client_meal_plan_days.items).
--
-- Owner rules kept: plans never change targets (nutrition_* untouched); below the client's minimum is a warning returned
-- by assign, never a block; assigning shares the plan's coach recipes with the assigned clients only; picking a coach
-- recipe from the book shares it with that client (idempotent per client + recipe); a swap is any meal of the same plan
-- and adds one bell line per swap (no push). Clients write nothing directly: only the definer RPCs below.
-- Free tier ($0): a version ~20 KB (28 slots x 3 items), an assignment ~0.5 KB, an override <= 8 KB, meals +32 bytes per
-- row. No cron, push, storage, edge function or external API.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------------------
create table public.meal_plans (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces on delete cascade,
  name text not null check (char_length(name) between 1 and 60 and name = btrim(name)),
  note text not null default '' check (char_length(note) <= 500),
  cycle_weeks smallint not null check (cycle_weeks between 1 and 4),
  current_version_id uuid,
  created_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  unique (workspace_id, id)
);
create index meal_plans_workspace_idx on public.meal_plans (workspace_id) where archived_at is null;
create index meal_plans_created_by_idx on public.meal_plans (created_by);

create table public.meal_plan_versions (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null,
  workspace_id uuid not null,
  cycle_weeks smallint not null check (cycle_weeks between 1 and 4),
  -- {"<week>-<day>": {kcal, protein, carbs, fat}} for every day with items (counted items, as planDayTotals).
  totals jsonb not null default '{}' check (jsonb_typeof(totals) = 'object' and pg_column_size(totals) <= 8192),
  created_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now(),
  foreign key (workspace_id, plan_id) references public.meal_plans (workspace_id, id) on delete cascade,
  unique (workspace_id, id)
);
create index meal_plan_versions_plan_idx on public.meal_plan_versions (plan_id, created_at desc);
create index meal_plan_versions_created_by_idx on public.meal_plan_versions (created_by);
alter table public.meal_plans add constraint meal_plans_current_version_fk
  -- set null / cascade: these keys never block deleting a workspace (versions go only with their plan).
  foreign key (current_version_id) references public.meal_plan_versions (id) on delete set null;
create index meal_plans_current_version_idx on public.meal_plans (current_version_id);

create table public.meal_plan_items (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null,
  workspace_id uuid not null,
  week smallint not null check (week between 1 and 4),
  day smallint not null check (day between 1 and 7),
  slot text not null check (slot in ('Breakfast', 'Lunch', 'Dinner', 'Snack')),
  position smallint not null check (position between 0 and 9),
  alt_group smallint check (alt_group between 0 and 9),
  kind text not null check (kind in ('food', 'recipe', 'coach_meal', 'quick', 'pick')),
  food_version_id uuid references public.food_versions,
  recipe_version_id uuid references public.recipe_versions,
  -- No foreign key: coach meals are removed softly and the item keeps its snapshot either way.
  coach_meal_id uuid,
  serving_label text check (serving_label is null or char_length(serving_label) between 1 and 40),
  quantity numeric(8, 2) check (quantity is null or (quantity > 0 and quantity <= 10000)),
  grams numeric(7, 1) check (grams is null or (grams > 0 and grams <= 5000)),
  name text not null check (char_length(name) between 1 and 120),
  brand text check (brand is null or char_length(brand) between 1 and 80),
  kcal numeric(5, 0) not null check (kcal between 0 and 10000),
  protein_g numeric(5, 1) not null check (protein_g between 0 and 1000),
  carbs_g numeric(5, 1) not null check (carbs_g between 0 and 1000),
  fat_g numeric(5, 1) not null check (fat_g between 0 and 1000),
  fiber_g numeric(5, 1) check (fiber_g is null or fiber_g between 0 and 1000),
  foreign key (workspace_id, version_id) references public.meal_plan_versions (workspace_id, id) on delete cascade,
  unique (version_id, week, day, slot, position),
  check (case kind
    when 'food' then food_version_id is not null and recipe_version_id is null and coach_meal_id is null
      and serving_label is not null and quantity is not null and grams is not null
    when 'recipe' then recipe_version_id is not null and food_version_id is null and coach_meal_id is null
      and serving_label is not null and quantity is not null and grams is not null
    when 'coach_meal' then coach_meal_id is not null and food_version_id is null and recipe_version_id is null
    else food_version_id is null and recipe_version_id is null and coach_meal_id is null end),
  check (kind <> 'pick' or kcal > 0)
);
create index meal_plan_items_version_idx on public.meal_plan_items (version_id, week, day);
create index meal_plan_items_food_version_idx on public.meal_plan_items (food_version_id) where food_version_id is not null;
create index meal_plan_items_recipe_version_idx on public.meal_plan_items (recipe_version_id) where recipe_version_id is not null;

create table public.client_meal_plans (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  client_id uuid not null references auth.users on delete cascade,
  plan_id uuid not null,
  version_id uuid not null,
  starts_on date not null,
  -- Last planned day. Ended early: moved back (ends_on = starts_on - 1 means the plan never ran).
  ends_on date not null,
  status text not null default 'active' check (status in ('active', 'ended')),
  assigned_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  foreign key (workspace_id, plan_id) references public.meal_plans (workspace_id, id) on delete cascade,
  foreign key (workspace_id, version_id) references public.meal_plan_versions (workspace_id, id) on delete cascade,
  check (ends_on >= starts_on - 1 and ends_on <= starts_on + 26 * 7 - 1),
  check ((status = 'ended') = (ended_at is not null))
);
create index client_meal_plans_client_idx on public.client_meal_plans (client_id, workspace_id, starts_on);
create index client_meal_plans_workspace_idx on public.client_meal_plans (workspace_id, plan_id);
create index client_meal_plans_version_idx on public.client_meal_plans (version_id);
create index client_meal_plans_assigned_by_idx on public.client_meal_plans (assigned_by);

create table public.client_meal_plan_days (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.client_meal_plans on delete cascade,
  workspace_id uuid not null references public.workspaces on delete cascade,
  day date not null,
  slot text not null check (slot in ('Breakfast', 'Lunch', 'Dinner', 'Snack')),
  cleared boolean not null default false,
  -- Same item shape as meal_plan_items (+ id), built by set_meal_plan_day; [] when cleared.
  items jsonb not null default '[]' check (jsonb_typeof(items) = 'array' and pg_column_size(items) <= 8192),
  updated_by uuid references auth.users on delete set null,
  updated_at timestamptz not null default now(),
  unique (assignment_id, day, slot),
  check (not cleared or items = '[]'::jsonb)
);
create index client_meal_plan_days_workspace_idx on public.client_meal_plan_days (workspace_id);
create index client_meal_plan_days_updated_by_idx on public.client_meal_plan_days (updated_by);

create table public.client_meal_plan_choices (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.client_meal_plans on delete cascade,
  workspace_id uuid not null references public.workspaces on delete cascade,
  day date not null,
  slot text not null check (slot in ('Breakfast', 'Lunch', 'Dinner', 'Snack')),
  kind text not null check (kind in ('swap', 'pick')),
  -- swap: the chosen item (a version item or a day-change item); pick: the slot's "pick from recipe book" item.
  plan_item_id uuid not null,
  -- swap: the chosen item as built by the server (same shape as meal_plan_day_items); pick: null.
  item jsonb check (item is null or (jsonb_typeof(item) = 'object' and pg_column_size(item) <= 2048)),
  -- pick: [{recipe_id, servings}] (1 to 5, checked by the RPC); swap: null.
  picks jsonb check (picks is null or (jsonb_typeof(picks) = 'array' and pg_column_size(picks) <= 2048)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (assignment_id, day, slot),
  check ((kind = 'swap') = (item is not null) and (kind = 'pick') = (picks is not null))
);
create index client_meal_plan_choices_workspace_idx on public.client_meal_plan_choices (workspace_id);

alter table public.meals add column plan_item_id uuid, add column plan_assignment_id uuid;
alter table public.meals add constraint meals_plan_assignment_fk
  foreign key (plan_assignment_id) references public.client_meal_plans (id) on delete set null not valid;
alter table public.meals validate constraint meals_plan_assignment_fk;
alter table public.meals add constraint meals_plan_item_pair check ((plan_item_id is null) = (plan_assignment_id is null)) not valid;
alter table public.meals validate constraint meals_plan_item_pair;
create index meals_plan_assignment_idx on public.meals (plan_assignment_id) where plan_assignment_id is not null;
-- The FK sets only plan_assignment_id null; this keeps the pair check true.
create function private.meals_plan_pair() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.plan_assignment_id is null then
    new.plan_item_id := null;
  end if;
  return new;
end;
$$;
revoke execute on function private.meals_plan_pair() from public, anon, authenticated, service_role;
create trigger meals_plan_pair before update of plan_assignment_id on public.meals
  for each row execute function private.meals_plan_pair();

-- Versions and items never change; deleted only by a cascade (plan or workspace); the only update allowed is the
-- account-deletion set-null of created_by.
create function public.meal_plan_versions_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if pg_trigger_depth() = 1 then
      raise exception 'A meal plan version cannot be changed.' using errcode = '42501';
    end if;
    return old;
  end if;
  -- Only the account-deletion set-null of created_by (a cascade, so depth > 1) may touch a version.
  if tg_table_name = 'meal_plan_versions' and pg_trigger_depth() > 1 and to_jsonb(new) ->> 'created_by' is null
     and to_jsonb(new) - 'created_by' = to_jsonb(old) - 'created_by' then
    return new;
  end if;
  raise exception 'A meal plan version cannot be changed.' using errcode = '42501';
end;
$$;
create trigger meal_plan_versions_immutable before update or delete on public.meal_plan_versions
  for each row execute function public.meal_plan_versions_immutable();
create trigger meal_plan_items_immutable before update or delete on public.meal_plan_items
  for each row execute function public.meal_plan_versions_immutable();

-- ---------------------------------------------------------------------------------------------------------------
-- Privileges and RLS: read only for signed-in users; nobody writes the tables directly.
-- ---------------------------------------------------------------------------------------------------------------
revoke all on table public.meal_plans, public.meal_plan_versions, public.meal_plan_items, public.client_meal_plans,
  public.client_meal_plan_days, public.client_meal_plan_choices from public, anon, authenticated, service_role;
grant select on public.meal_plans, public.meal_plan_versions, public.meal_plan_items, public.client_meal_plans,
  public.client_meal_plan_days, public.client_meal_plan_choices to authenticated, service_role;

alter table public.meal_plans enable row level security;
alter table public.meal_plan_versions enable row level security;
alter table public.meal_plan_items enable row level security;
alter table public.client_meal_plans enable row level security;
alter table public.client_meal_plan_days enable row level security;
alter table public.client_meal_plan_choices enable row level security;

-- Assignments: every coach of the workspace (current and past clients); the client their own while a client.
create policy client_meal_plans_select on public.client_meal_plans for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or (client_id = (select auth.uid()) and workspace_id = any ((select public.my_client_workspaces())::uuid[])));
-- Library: the coach; a client only a plan assigned to them (the subquery runs the assignment policy as the caller).
create policy meal_plans_select on public.meal_plans for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or exists (select 1 from public.client_meal_plans a where a.plan_id = meal_plans.id and a.client_id = (select auth.uid())));
create policy meal_plan_versions_select on public.meal_plan_versions for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or exists (select 1 from public.client_meal_plans a
      where a.version_id = meal_plan_versions.id and a.client_id = (select auth.uid())));
create policy meal_plan_items_select on public.meal_plan_items for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or exists (select 1 from public.client_meal_plans a
      where a.version_id = meal_plan_items.version_id and a.client_id = (select auth.uid())));
create policy client_meal_plan_days_select on public.client_meal_plan_days for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or exists (select 1 from public.client_meal_plans a
      where a.id = client_meal_plan_days.assignment_id and a.client_id = (select auth.uid())));
create policy client_meal_plan_choices_select on public.client_meal_plan_choices for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or exists (select 1 from public.client_meal_plans a
      where a.id = client_meal_plan_choices.assignment_id and a.client_id = (select auth.uid())));

create policy coach_two_step on public.meal_plans as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));
create policy coach_two_step on public.meal_plan_versions as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));
create policy coach_two_step on public.meal_plan_items as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));
create policy coach_two_step on public.client_meal_plans as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));
create policy coach_two_step on public.client_meal_plan_days as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));
create policy coach_two_step on public.client_meal_plan_choices as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));

-- ---------------------------------------------------------------------------------------------------------------
-- The coach's bell: one line per swapped slot (kind meal_plan_swapped, plan_choice_id + swap_name = "Slot: meal chosen").
-- Changing the swap updates the line (unread again); undoing it (or the coach's change to that slot) removes it. The kind
-- and one-source checks are extended from whatever they are now (I1 PR5 also extends them), never rewritten from a list.
-- ---------------------------------------------------------------------------------------------------------------
alter table public.coach_notifications add column plan_choice_id uuid references public.client_meal_plan_choices on delete cascade;
create index coach_notifications_plan_choice_idx on public.coach_notifications (plan_choice_id) where plan_choice_id is not null;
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
    || 'check (%s or kind = %L)', v_kind, 'meal_plan_swapped');
  execute format('alter table public.coach_notifications add constraint coach_notifications_one_source check ('
    || '(%s and plan_choice_id is null) or (kind = %L and plan_choice_id is not null and swap_name is not null '
    || 'and num_nonnulls(metric_key, value, body_metric_id, measurement_id, log_id, goal_change_id, workout_id) = 0))',
    v_src, 'meal_plan_swapped');
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Private helpers (nobody can call them; the RPCs run as their owner)
-- ---------------------------------------------------------------------------------------------------------------

-- findBannedWord (packages/shared/src/food/day-feedback.ts BANNED_WORDS): the first banned whole word, any case, or null.
create function private.meal_plan_banned_word(p_text text) returns text
language sql immutable set search_path = '' as $$
  select w from unnest(array['fast', 'fasting', 'skip', 'skipping', 'skipped', 'cheat', 'cheating', 'burn off', 'earn',
    'make up for', 'making up for', 'compensate', 'compensating', 'punish', 'punishment', 'bad day', 'guilt', 'guilty',
    'restrict', 'restricting', 'restriction', 'detox', 'cleanse', 'starve', 'starving', 'be good', 'diet']) with ordinality u(w, n)
  where lower(replace(coalesce(p_text, ''), '’', '''')) ~ ('(^|[^a-z])' || replace(w, ' ', '\s+') || '($|[^a-z])')
  order by n limit 1;
$$;

-- cycleWeekOf: the 1-based cycle week of p_day for an assignment starting p_starts (Monday-first weeks).
create function private.meal_plan_cycle_week(p_starts date, p_day date, p_cycle integer) returns integer
language sql immutable set search_path = '' as $$
  select ((((p_day - (extract(isodow from p_day)::integer - 1)) - (p_starts - (extract(isodow from p_starts)::integer - 1))) / 7
    % p_cycle + p_cycle) % p_cycle) + 1;
$$;

-- fitCheck: null planned = free; no target = fits; within 10% fits; else under/over with the whole percent rounded up.
create function private.meal_plan_fit(p_planned numeric, p_target numeric, p_tolerance numeric default 0.1) returns jsonb
language sql immutable set search_path = '' as $$
  select case
    when p_planned is null then '{"kind":"free"}'::jsonb
    when p_target is null or p_target <= 0 then '{"kind":"fits"}'::jsonb
    when abs((p_planned - p_target) / p_target) <= p_tolerance + 1e-9 then '{"kind":"fits"}'::jsonb
    else jsonb_build_object('kind', case when p_planned < p_target then 'under' else 'over' end,
      'pct', ceil(abs((p_planned - p_target) / p_target) * 100 - 1e-9)::integer) end;
$$;

-- mealTypeForMinutes: Breakfast 04-11, Lunch 11-15, Dinner 17-22, Snack the rest.
create function private.meal_plan_slot_of(p_at timestamptz, p_zone text) returns text
language sql stable set search_path = '' as $$
  select case
    when m >= 240 and m < 660 then 'Breakfast' when m >= 660 and m < 900 then 'Lunch'
    when m >= 1020 and m < 1320 then 'Dinner' else 'Snack' end
  from (select extract(hour from l)::integer * 60 + extract(minute from l)::integer as m
        from (select p_at at time zone coalesce(p_zone, 'UTC') as l) x) y;
$$;

-- One item, checked and snapshotted. p_item: {kind, slot, position, alt_group?, week?, day?, food_version_id |
-- recipe_version_id + serving_label + quantity | coach_meal_id | name + kcal/protein/carbs/fat (quick, pick)}.
-- Foods: usda/off/ref or the workspace pantry; recipes and coach meals: live ones of the workspace (coach recipes only).
-- Numbers of food/recipe/coach-meal items are worked out here, never taken from the caller.
create function private.meal_plan_build_item(p_ws uuid, p_item jsonb, p_with_place boolean) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  c_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  v_kind text;
  v_vals jsonb;
  v_ref uuid;
  v_cm public.coach_meals;
  v_name text;
  v_out jsonb;
  k text;
begin
  if p_item is null or jsonb_typeof(p_item) <> 'object' or jsonb_typeof(p_item -> 'kind') is distinct from 'string'
     or jsonb_typeof(p_item -> 'slot') is distinct from 'string' or jsonb_typeof(p_item -> 'position') is distinct from 'number' then
    raise exception 'Every item needs a kind, a meal and a place.' using errcode = '22023';
  end if;
  v_kind := p_item ->> 'kind';
  if (p_item ->> 'slot') not in ('Breakfast', 'Lunch', 'Dinner', 'Snack')
     or (p_item ->> 'position')::numeric not between 0 and 9 or (p_item ->> 'position')::numeric <> trunc((p_item ->> 'position')::numeric)
     or (p_item ? 'alt_group' and jsonb_typeof(p_item -> 'alt_group') <> 'null'
       and (jsonb_typeof(p_item -> 'alt_group') <> 'number' or (p_item ->> 'alt_group')::numeric not between 0 and 9
         or (p_item ->> 'alt_group')::numeric <> trunc((p_item ->> 'alt_group')::numeric))) then
    raise exception 'An item has a meal or place that is not valid.' using errcode = '22023';
  end if;
  v_out := jsonb_build_object('kind', v_kind, 'slot', p_item ->> 'slot', 'position', (p_item ->> 'position')::integer,
    'alt_group', case when jsonb_typeof(p_item -> 'alt_group') = 'number' then (p_item ->> 'alt_group')::integer end);
  if p_with_place then
    if jsonb_typeof(p_item -> 'week') is distinct from 'number' or jsonb_typeof(p_item -> 'day') is distinct from 'number'
       or (p_item ->> 'week')::numeric not in (1, 2, 3, 4) or (p_item ->> 'day')::numeric not in (1, 2, 3, 4, 5, 6, 7) then
      raise exception 'An item has a week or day that is not valid.' using errcode = '22023';
    end if;
    v_out := v_out || jsonb_build_object('week', (p_item ->> 'week')::integer, 'day', (p_item ->> 'day')::integer);
  end if;

  if v_kind in ('food', 'recipe') then
    k := case v_kind when 'food' then 'food_version_id' else 'recipe_version_id' end;
    if jsonb_typeof(p_item -> k) is distinct from 'string' or (p_item ->> k) !~ c_uuid
       or jsonb_typeof(p_item -> 'serving_label') is distinct from 'string'
       or jsonb_typeof(p_item -> 'quantity') is distinct from 'number' then
      raise exception 'A food item needs a food, serving and amount.' using errcode = '22023';
    end if;
    v_ref := (p_item ->> k)::uuid;
    if v_kind = 'food' then
      if not exists (select 1 from public.food_versions fv join public.foods f on f.id = fv.food_id
          where fv.id = v_ref and f.deleted_at is null
            and (f.kind in ('usda', 'off', 'ref') or (f.workspace_id = p_ws and f.owner_role = 'coach'))) then
        raise exception 'You cannot use this food.' using errcode = '42501';
      end if;
      v_vals := private.food_item_values(v_ref, p_item ->> 'serving_label', (p_item ->> 'quantity')::numeric);
    else
      if not exists (select 1 from public.recipe_versions rv join public.recipes r on r.id = rv.recipe_id
          where rv.id = v_ref and r.workspace_id = p_ws and r.owner_role = 'coach' and r.deleted_at is null) then
        raise exception 'You cannot use this recipe.' using errcode = '42501';
      end if;
      v_vals := private.recipe_item_values(v_ref, p_item ->> 'serving_label', (p_item ->> 'quantity')::numeric);
    end if;
    return v_out || jsonb_build_object(k, v_ref, 'serving_label', btrim(p_item ->> 'serving_label'),
      'quantity', round((p_item ->> 'quantity')::numeric, 2), 'grams', (v_vals ->> 'grams')::numeric,
      'name', left(v_vals ->> 'name', 120), 'brand', v_vals ->> 'brand',
      'kcal', (v_vals ->> 'kcal')::numeric, 'protein', (v_vals ->> 'protein')::numeric,
      'carbs', (v_vals ->> 'carbs')::numeric, 'fat', (v_vals ->> 'fat')::numeric, 'fiber', (v_vals ->> 'fiber')::numeric);
  elsif v_kind = 'coach_meal' then
    if jsonb_typeof(p_item -> 'coach_meal_id') is distinct from 'string' or (p_item ->> 'coach_meal_id') !~ c_uuid then
      raise exception 'A coach meal item needs the meal.' using errcode = '22023';
    end if;
    select * into v_cm from public.coach_meals where id = (p_item ->> 'coach_meal_id')::uuid and workspace_id = p_ws
      and deleted_at is null;
    if not found then
      raise exception 'You cannot use this meal.' using errcode = '42501';
    end if;
    return v_out || jsonb_build_object('coach_meal_id', v_cm.id, 'name', v_cm.name, 'kcal', coalesce(v_cm.calories, 0),
      'protein', coalesce(v_cm.protein_g, 0), 'carbs', coalesce(v_cm.carbs_g, 0), 'fat', coalesce(v_cm.fat_g, 0));
  elsif v_kind in ('quick', 'pick') then
    v_name := btrim(coalesce(p_item ->> 'name', case when v_kind = 'pick' then 'Pick from recipe book' end));
    if jsonb_typeof(coalesce(p_item -> 'name', '""')) <> 'string' or char_length(coalesce(v_name, '')) not between 1 and 40
       or jsonb_typeof(p_item -> 'kcal') is distinct from 'number' or jsonb_typeof(p_item -> 'protein') is distinct from 'number'
       or jsonb_typeof(p_item -> 'carbs') is distinct from 'number' or jsonb_typeof(p_item -> 'fat') is distinct from 'number'
       or (p_item ->> 'kcal')::numeric not between 0 and 10000 or (p_item ->> 'protein')::numeric not between 0 and 1000
       or (p_item ->> 'carbs')::numeric not between 0 and 1000 or (p_item ->> 'fat')::numeric not between 0 and 1000
       or (v_kind = 'pick' and round((p_item ->> 'kcal')::numeric) <= 0) then
      raise exception 'A line needs a name (up to 40 characters) and amounts.' using errcode = '22023';
    end if;
    if private.meal_plan_banned_word(v_name) is not null then
      raise exception 'Please do not use "%".', private.meal_plan_banned_word(v_name) using errcode = '22023', hint = 'banned_word';
    end if;
    return v_out || jsonb_build_object('name', v_name, 'kcal', round((p_item ->> 'kcal')::numeric),
      'protein', round((p_item ->> 'protein')::numeric, 1), 'carbs', round((p_item ->> 'carbs')::numeric, 1),
      'fat', round((p_item ->> 'fat')::numeric, 1));
  end if;
  raise exception 'Unknown item kind.' using errcode = '22023';
end;
$$;

-- Checks a built list: positions unique and "or" groups of at most 3 within each (week, day, slot); at most 40 a day.
create function private.meal_plan_check_items(p_items jsonb) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if exists (select 1 from jsonb_array_elements(p_items) i
      group by i ->> 'week', i ->> 'day', i ->> 'slot', i ->> 'position' having count(*) > 1) then
    raise exception 'Two items share one place in a meal.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_items) i where i ->> 'alt_group' is not null
      group by i ->> 'week', i ->> 'day', i ->> 'slot', i ->> 'alt_group' having count(*) > 3) then
    raise exception 'Offer at most 3 choices in one meal.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_items) i group by i ->> 'week', i ->> 'day' having count(*) > 40) then
    raise exception 'A day has at most 40 items.' using errcode = '22023';
  end if;
end;
$$;

-- Every item of an assignment's day (version items, with the coach's per-slot changes applied), as jsonb with "slot",
-- "id", "kind", "position", "alt_group", refs, "serving_label", "quantity", "name", "kcal", "protein", "carbs", "fat".
-- Nothing outside starts_on..ends_on (planDay).
create function private.meal_plan_day_items(p_a public.client_meal_plans, p_day date) returns setof jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', i.id, 'slot', i.slot, 'kind', i.kind, 'position', i.position, 'alt_group', i.alt_group,
      'food_version_id', i.food_version_id, 'recipe_version_id', i.recipe_version_id, 'coach_meal_id', i.coach_meal_id,
      'serving_label', i.serving_label, 'quantity', i.quantity, 'name', i.name, 'kcal', i.kcal, 'protein', i.protein_g,
      'carbs', i.carbs_g, 'fat', i.fat_g)
  from public.meal_plan_items i join public.meal_plan_versions v on v.id = i.version_id
  where p_day between p_a.starts_on and p_a.ends_on and i.version_id = p_a.version_id
    and i.week = private.meal_plan_cycle_week(p_a.starts_on, p_day, v.cycle_weeks)
    and i.day = extract(isodow from p_day)::integer
    and not exists (select 1 from public.client_meal_plan_days d where d.assignment_id = p_a.id and d.day = p_day and d.slot = i.slot)
  union all
  select e.value || jsonb_build_object('slot', d.slot)
  from public.client_meal_plan_days d cross join lateral jsonb_array_elements(d.items) e
  where p_day between p_a.starts_on and p_a.ends_on and d.assignment_id = p_a.id and d.day = p_day and not d.cleared;
$$;

-- The caller's own assignment covering p_day (any status: an assignment ended early still covers its days up to ends_on).
-- Refuses another client's assignment, a former client (is_client_in) and a day outside the plan; with p_log also a day
-- after today on the client's clock (owner 17 Dec: choose any day, log only today or earlier).
create function private.meal_plan_my_assignment(p_assignment_id uuid, p_day date, p_log boolean) returns public.client_meal_plans
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_a public.client_meal_plans;
begin
  select * into v_a from public.client_meal_plans where id = p_assignment_id;
  if v_uid is null or not found or v_a.client_id <> v_uid or not public.is_client_in(v_a.workspace_id, v_uid) then
    raise exception 'This is not your meal plan.' using errcode = '42501';
  end if;
  if p_day is null or p_day not between v_a.starts_on and v_a.ends_on then
    raise exception 'That day is not in your meal plan.' using errcode = '22023';
  end if;
  if p_log and p_day > public.client_today(v_uid, v_a.workspace_id) then
    raise exception 'You can log this meal on the day.' using errcode = '22023';
  end if;
  return v_a;
end;
$$;

-- Makes the caller's meal from one plan item (food / recipe through add_food_to_new_meal, so access, shares, limits and
-- the meal_items rate limit are the same as normal logging; coach meal / quick line as a named meal with its numbers),
-- then links it to the plan. p_slot sets the default time (USUAL_MEAL_MINUTES on the client's clock).
create function private.meal_plan_log(p_meal_id uuid, p_a public.client_meal_plans, p_day date, p_item jsonb,
  p_slot text, p_eaten_at timestamptz) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_at timestamptz;
  v_cm uuid;
begin
  v_at := coalesce(p_eaten_at, (p_day::timestamp + make_interval(mins => case p_slot when 'Breakfast' then 480
    when 'Lunch' then 750 when 'Dinner' then 1140 else 930 end))
    at time zone coalesce(public.client_zone(v_uid, p_a.workspace_id), 'UTC'));
  -- Today's later meal logged early stays within what meals accept (now + 1 day).
  v_at := least(v_at, now() + interval '23 hours');
  if p_item ->> 'kind' in ('food', 'recipe') then
    perform public.add_food_to_new_meal(p_meal_id, p_a.workspace_id, v_at, p_day, jsonb_build_array(
      jsonb_strip_nulls(jsonb_build_object('food_version_id', p_item -> 'food_version_id',
        'recipe_version_id', p_item -> 'recipe_version_id', 'serving_label', p_item -> 'serving_label',
        'quantity', p_item -> 'quantity'))));
    update public.meals set plan_item_id = (p_item ->> 'id')::uuid, plan_assignment_id = p_a.id where id = p_meal_id;
  elsif p_item ->> 'kind' in ('coach_meal', 'quick') then
    select id into v_cm from public.coach_meals where id = (p_item ->> 'coach_meal_id')::uuid
      and workspace_id = p_a.workspace_id and deleted_at is null;
    insert into public.meals (id, workspace_id, client_id, eaten_at, eaten_on, name, calories, protein_g, carbs_g, fat_g,
      coach_meal_id, plan_item_id, plan_assignment_id)
    values (p_meal_id, p_a.workspace_id, v_uid, v_at, p_day, left(p_item ->> 'name', 40), (p_item ->> 'kcal')::numeric,
      (p_item ->> 'protein')::numeric, (p_item ->> 'carbs')::numeric, (p_item ->> 'fat')::numeric, v_cm,
      (p_item ->> 'id')::uuid, p_a.id);
  else
    raise exception 'Pick from the recipe book for this meal.' using errcode = '22023';
  end if;
  return p_meal_id;
end;
$$;

-- Checks the client's picks ([{recipe_id, servings 0.25..20}], 1 to 5): each a live coach recipe of the workspace with a
-- current version (the recipe book). Returns them as [{recipe_id, servings}] (servings rounded to 2 places). 22023 / 42501.
create function private.meal_plan_check_picks(p_workspace uuid, p_picks jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  c_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  p jsonb;
  v_r public.recipes;
  v_out jsonb := '[]';
begin
  if p_picks is null or jsonb_typeof(p_picks) <> 'array' or jsonb_array_length(p_picks) not between 1 and 5 then
    raise exception 'Pick 1 to 5 recipes.' using errcode = '22023';
  end if;
  for p in select value from jsonb_array_elements(p_picks) loop
    if jsonb_typeof(p) <> 'object' or jsonb_typeof(p -> 'recipe_id') is distinct from 'string' or (p ->> 'recipe_id') !~ c_uuid
       or jsonb_typeof(p -> 'servings') is distinct from 'number' or (p ->> 'servings')::numeric not between 0.25 and 20 then
      raise exception 'Each pick needs a recipe and servings (0.25 to 20).' using errcode = '22023';
    end if;
    select * into v_r from public.recipes where id = (p ->> 'recipe_id')::uuid;
    if not found or v_r.workspace_id <> p_workspace or v_r.owner_role <> 'coach' or v_r.deleted_at is not null
       or v_r.current_version_id is null then
      raise exception 'This recipe is not in your recipe book.' using errcode = '42501';
    end if;
    v_out := v_out || jsonb_build_array(jsonb_build_object('recipe_id', v_r.id, 'servings', round((p ->> 'servings')::numeric, 2)));
  end loop;
  return v_out;
end;
$$;

-- Logs the stored picks of a pick slot as one meal (current recipe versions, through add_food_to_new_meal), shares each
-- recipe with the client again (idempotent) and links the meal to the pick item.
create function private.meal_plan_log_picks(p_meal_id uuid, p_a public.client_meal_plans, p_day date, p_slot text,
  p_plan_item_id uuid, p_picks jsonb, p_eaten_at timestamptz) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_picks jsonb := private.meal_plan_check_picks(p_a.workspace_id, p_picks);
  p jsonb;
  v_lines jsonb := '[]';
  v_at timestamptz;
begin
  for p in select value from jsonb_array_elements(v_picks) loop
    perform private.recipe_share_add((p ->> 'recipe_id')::uuid, array[v_uid], p_a.assigned_by);
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('recipe_version_id',
      (select current_version_id from public.recipes where id = (p ->> 'recipe_id')::uuid),
      'serving_label', '1 serving', 'quantity', (p ->> 'servings')::numeric));
  end loop;
  v_at := coalesce(p_eaten_at, (p_day::timestamp + make_interval(mins => case p_slot when 'Breakfast' then 480
    when 'Lunch' then 750 when 'Dinner' then 1140 else 930 end))
    at time zone coalesce(public.client_zone(v_uid, p_a.workspace_id), 'UTC'));
  v_at := least(v_at, now() + interval '23 hours');
  perform public.add_food_to_new_meal(p_meal_id, p_a.workspace_id, v_at, p_day, v_lines);
  update public.meals set plan_item_id = p_plan_item_id, plan_assignment_id = p_a.id where id = p_meal_id;
  return p_meal_id;
end;
$$;

-- A repeat of the same call (same meal id, same plan item) returns the meal; any other existing id is refused.
create function private.meal_plan_existing(p_meal_id uuid, p_plan_item_id uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  v_m public.meals;
begin
  if p_meal_id is null then
    raise exception 'A meal id is needed.' using errcode = '22023';
  end if;
  select * into v_m from public.meals where id = p_meal_id;
  if not found then
    return false;
  end if;
  if v_m.client_id <> (select auth.uid()) or v_m.plan_item_id is distinct from p_plan_item_id then
    raise exception 'You cannot use this meal id.' using errcode = '42501';
  end if;
  return true;
end;
$$;

-- Shares every live coach recipe used by a version (or a list of items) with the clients; idempotent. Returns new rows.
create function private.meal_plan_share_recipes(p_version_ver uuid[], p_client_ids uuid[], p_by uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_r uuid;
  v_n integer := 0;
begin
  for v_r in select distinct r.id from public.recipe_versions rv join public.recipes r on r.id = rv.recipe_id
      where rv.id = any (p_version_ver) and r.owner_role = 'coach' and r.deleted_at is null loop
    v_n := v_n + private.recipe_share_add(v_r, p_client_ids, p_by);
  end loop;
  return v_n;
end;
$$;

revoke execute on function public.meal_plan_versions_immutable(), private.meal_plan_banned_word(text),
  private.meal_plan_cycle_week(date, date, integer), private.meal_plan_fit(numeric, numeric, numeric),
  private.meal_plan_slot_of(timestamptz, text), private.meal_plan_build_item(uuid, jsonb, boolean),
  private.meal_plan_check_items(jsonb), private.meal_plan_day_items(public.client_meal_plans, date),
  private.meal_plan_my_assignment(uuid, date, boolean),
  private.meal_plan_log(uuid, public.client_meal_plans, date, jsonb, text, timestamptz),
  private.meal_plan_check_picks(uuid, jsonb),
  private.meal_plan_log_picks(uuid, public.client_meal_plans, date, text, uuid, jsonb, timestamptz),
  private.meal_plan_existing(uuid, uuid), private.meal_plan_share_recipes(uuid[], uuid[], uuid)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- Coach RPCs
-- ---------------------------------------------------------------------------------------------------------------

-- save_meal_plan(p_plan) -> {plan_id, version_id}. p_plan: {workspace_id, id?, name, note?, cycle_weeks, items?: [...],
-- archived?: boolean}. A coach of the workspace. items (0 to 400) make a new version; leaving items out on an existing
-- plan changes only name / note / archived. Assigned clients keep the version they have until assigned again.
-- 42501 not allowed, 22023 bad input (hint banned_word), PT429 too many calls, 54000 too many plans.
create function public.save_meal_plan(p_plan jsonb) returns jsonb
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

-- assign_meal_plan(plan, clients 1..50, starts_on, weeks 1..26) -> {assignments: [{client_id, assignment_id,
-- below_minimum: ["w-d", ...], off_target: [{day, kind, pct}]}], shared: n}. A coach of the plan's workspace; every client
-- a current, not paused client (all or nothing; paused = PT429 client_paused). Ends each client's overlapping assignment the day before; shares the
-- plan's coach recipes with these clients only. Below the client's minimum or >10% off their daily goal only warns.
-- 42501 not allowed, 22023 bad input, PT429 too many calls.
create function public.assign_meal_plan(p_plan_id uuid, p_client_ids uuid[], p_starts_on date, p_weeks integer) returns jsonb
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
  end loop;
  if not private.rate_take('meal_plan_assign:' || v_uid::text, interval '1 minute', 30) then
    raise exception 'rate_limited' using errcode = 'PT429', hint = 'Too many changes. Try again in a minute.';
  end if;
  select * into v_ver from public.meal_plan_versions where id = v_plan.current_version_id;

  foreach v_c in array p_client_ids loop
    perform pg_advisory_xact_lock(hashtextextended('meal_plan:' || v_plan.workspace_id::text || ':' || v_c::text, 0));
    update public.client_meal_plans set status = 'ended', ended_at = coalesce(ended_at, now()),
      ends_on = greatest(starts_on, p_starts_on) - 1
    where workspace_id = v_plan.workspace_id and client_id = v_c and ends_on >= p_starts_on and ends_on >= starts_on;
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

-- end_meal_plan(assignment, last day): the plan stops after p_last_day (starts_on - 1 = never runs). Not before
-- yesterday (past days keep what was planned). A coach of the workspace (former clients too). 42501 / 22023.
create function public.end_meal_plan(p_assignment_id uuid, p_last_day date) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_a public.client_meal_plans;
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  select * into v_a from public.client_meal_plans where id = p_assignment_id for update;
  if not found or not public.is_coach_of(v_a.workspace_id) then
    raise exception 'You cannot change this meal plan.' using errcode = '42501';
  end if;
  if p_last_day is null or p_last_day not between v_a.starts_on - 1 and v_a.ends_on or p_last_day < current_date - 1 then
    raise exception 'Pick a last day within the plan, from yesterday.' using errcode = '22023';
  end if;
  if not private.rate_take('meal_plan:' || v_uid::text, interval '1 minute', 30) then
    raise exception 'rate_limited' using errcode = 'PT429', hint = 'Too many meal plan changes. Try again in a minute.';
  end if;
  update public.client_meal_plans set ends_on = p_last_day, status = 'ended', ended_at = coalesce(ended_at, now())
  where id = p_assignment_id;
end;
$$;

-- set_meal_plan_day(assignment, day, slot, items): the coach's change to one slot of one day. items null = back to the
-- plan; [] = nothing planned in that slot; 1..10 items (same shape as save_meal_plan, no week/day). Coach recipes in it
-- are shared with this client. Current, not paused client; day within the plan, from yesterday. Clears the client's
-- choice for that slot. Returns the stored items (null when reset). 42501 / 22023 / PT429.
create function public.set_meal_plan_day(p_assignment_id uuid, p_day date, p_slot text, p_items jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_a public.client_meal_plans;
  v_items jsonb := '[]';
  it jsonb;
  v_b jsonb;
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  select * into v_a from public.client_meal_plans where id = p_assignment_id;
  if not found or not public.is_coach_of(v_a.workspace_id) or not public.is_client_in(v_a.workspace_id, v_a.client_id) then
    raise exception 'You cannot change this meal plan.' using errcode = '42501';
  end if;
  if private.is_paused(v_a.workspace_id, v_a.client_id) then
    raise exception 'client_paused' using errcode = 'PT429', hint = 'client_paused',
      detail = 'This client is paused. Unpause them (or upgrade) to change their meal plan.';
  end if;
  if p_day is null or p_day not between v_a.starts_on and v_a.ends_on or p_day < current_date - 1
     or p_slot is null or p_slot not in ('Breakfast', 'Lunch', 'Dinner', 'Snack') then
    raise exception 'Pick a day within the plan and a meal.' using errcode = '22023';
  end if;
  if not private.rate_take('meal_plan:' || v_uid::text, interval '1 minute', 30) then
    raise exception 'rate_limited' using errcode = 'PT429', hint = 'Too many meal plan changes. Try again in a minute.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('meal_plan:' || v_a.workspace_id::text || ':' || v_a.client_id::text, 0));
  -- The coach planned this slot anew: the client's swap or picks for it go (with the bell line).
  delete from public.client_meal_plan_choices where assignment_id = p_assignment_id and day = p_day and slot = p_slot;
  if p_items is null or jsonb_typeof(p_items) = 'null' then
    delete from public.client_meal_plan_days where assignment_id = p_assignment_id and day = p_day and slot = p_slot;
    return null;
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 10 then
    raise exception 'A meal has at most 10 items.' using errcode = '22023';
  end if;
  for it in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(it) <> 'object' then
      raise exception 'Every item needs a kind, a meal and a place.' using errcode = '22023';
    end if;
    v_b := private.meal_plan_build_item(v_a.workspace_id, it || jsonb_build_object('slot', p_slot), false);
    v_items := v_items || jsonb_build_array(jsonb_strip_nulls(v_b - 'slot') || jsonb_build_object('id', gen_random_uuid()));
  end loop;
  perform private.meal_plan_check_items(v_items);
  insert into public.client_meal_plan_days (assignment_id, workspace_id, day, slot, cleared, items, updated_by)
  values (p_assignment_id, v_a.workspace_id, p_day, p_slot, jsonb_array_length(v_items) = 0, v_items, v_uid)
  on conflict (assignment_id, day, slot) do update set cleared = excluded.cleared, items = excluded.items,
    updated_by = excluded.updated_by, updated_at = now();
  perform private.meal_plan_share_recipes(
    (select coalesce(array_agg((x ->> 'recipe_version_id')::uuid), '{}') from jsonb_array_elements(v_items) x
     where x ? 'recipe_version_id'), array[v_a.client_id], v_uid);
  return v_items;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Client RPCs (the assignment's own client only). Choices (swap, picks, undo) work on any day of the plan and log
-- nothing; logging (p_meal_id made on the phone, doubles as the idempotency key) only today or earlier.
-- ---------------------------------------------------------------------------------------------------------------

-- log_planned_item: "Log this", today or an earlier day of the plan (never a future day). p_plan_item_id is, in this
-- order: the slot's choice (a swapped-in item: logs that meal; a pick item with stored picks: logs the picks), or an
-- item planned that day. p_slot (optional) limits both to one slot. The meal gets its time from the slot unless
-- p_eaten_at is given. Returns the meal id (a repeat returns the same meal). 42501 / 22023 / PT429.
create function public.log_planned_item(p_meal_id uuid, p_assignment_id uuid, p_day date, p_plan_item_id uuid,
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

-- swap_planned_item: the client's choice to eat another meal of the same plan in a slot that has something planned
-- (owner: any meal of the plan, same-slot options first in the app), on any day of the plan (past, today, future).
-- Logs nothing ("Log this" does, on the day). The item may be any item of the assignment's version or of its per-day
-- changes, not a recipe-book pick. Choosing an item already planned in that slot undoes the swap (returns null).
-- Returns the choice id; a repeat returns it unchanged. One bell line per swapped slot for each coach (no push): a
-- change updates it (unread again), an undo removes it. 42501 / 22023 / PT429.
create function public.swap_planned_item(p_assignment_id uuid, p_day date, p_slot text, p_plan_item_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_a public.client_meal_plans;
  v_item jsonb;
  v_c public.client_meal_plan_choices;
  v_id uuid;
  v_coach uuid;
begin
  v_a := private.meal_plan_my_assignment(p_assignment_id, p_day, false);
  if p_slot is null or p_slot not in ('Breakfast', 'Lunch', 'Dinner', 'Snack') or p_plan_item_id is null then
    raise exception 'Pick a meal.' using errcode = '22023';
  end if;
  if not private.rate_take('meal_plan_choice:' || v_uid::text, interval '1 minute', 60) then
    raise exception 'rate_limited' using errcode = 'PT429', hint = 'Too many meal plan changes. Try again in a minute.';
  end if;
  select jsonb_strip_nulls(jsonb_build_object('id', i.id, 'slot', i.slot, 'kind', i.kind, 'food_version_id', i.food_version_id,
      'recipe_version_id', i.recipe_version_id, 'coach_meal_id', i.coach_meal_id, 'serving_label', i.serving_label,
      'quantity', i.quantity, 'name', i.name, 'kcal', i.kcal, 'protein', i.protein_g, 'carbs', i.carbs_g, 'fat', i.fat_g))
    into v_item from public.meal_plan_items i where i.id = p_plan_item_id and i.version_id = v_a.version_id;
  if v_item is null then
    select e.value || jsonb_build_object('slot', d.slot) into v_item
    from public.client_meal_plan_days d cross join lateral jsonb_array_elements(d.items) e
    where d.assignment_id = v_a.id and e.value ->> 'id' = p_plan_item_id::text limit 1;
  end if;
  if v_item is null then
    raise exception 'You can swap only for a meal in your plan.' using errcode = '42501';
  end if;
  if v_item ->> 'kind' = 'pick' then
    raise exception 'Pick from the recipe book for this meal.' using errcode = '22023';
  end if;
  if not exists (select 1 from private.meal_plan_day_items(v_a, p_day) x where x ->> 'slot' = p_slot) then
    raise exception 'Nothing is planned for this meal.' using errcode = '22023';
  end if;
  -- Same lock as the coach's day changes: a choice and a change to the same slot never cross.
  perform pg_advisory_xact_lock(hashtextextended('meal_plan:' || v_a.workspace_id::text || ':' || v_a.client_id::text, 0));
  select * into v_c from public.client_meal_plan_choices c where c.assignment_id = v_a.id and c.day = p_day and c.slot = p_slot;
  if exists (select 1 from private.meal_plan_day_items(v_a, p_day) x
      where x ->> 'slot' = p_slot and x ->> 'id' = p_plan_item_id::text) then
    delete from public.client_meal_plan_choices c where c.id = v_c.id;
    return null;
  end if;
  if v_c.id is not null and v_c.kind = 'swap' and v_c.plan_item_id = p_plan_item_id then
    return v_c.id;
  end if;
  insert into public.client_meal_plan_choices (assignment_id, workspace_id, day, slot, kind, plan_item_id, item)
  values (v_a.id, v_a.workspace_id, p_day, p_slot, 'swap', p_plan_item_id, v_item)
  on conflict (assignment_id, day, slot) do update set kind = 'swap', plan_item_id = excluded.plan_item_id,
    item = excluded.item, picks = null, updated_at = now()
  returning id into v_id;
  delete from public.coach_notifications where plan_choice_id = v_id;
  for v_coach in select wm.user_id from public.workspace_members wm
      where wm.workspace_id = v_a.workspace_id and wm.role in ('owner', 'staff') loop
    insert into public.coach_notifications (workspace_id, recipient_id, client_id, kind, plan_choice_id, swap_name)
    values (v_a.workspace_id, v_coach, v_uid, 'meal_plan_swapped', v_id, left(p_slot || ': ' || (v_item ->> 'name'), 200));
  end loop;
  return v_id;
end;
$$;

-- clear_meal_plan_choice: the client undoes their swap or picks for one slot of one day of the plan (any day; nothing
-- logged is changed). No choice there is fine. 42501 / 22023 / PT429.
create function public.clear_meal_plan_choice(p_assignment_id uuid, p_day date, p_slot text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_a public.client_meal_plans;
begin
  v_a := private.meal_plan_my_assignment(p_assignment_id, p_day, false);
  if p_slot is null or p_slot not in ('Breakfast', 'Lunch', 'Dinner', 'Snack') then
    raise exception 'Pick a meal.' using errcode = '22023';
  end if;
  if not private.rate_take('meal_plan_choice:' || v_uid::text, interval '1 minute', 60) then
    raise exception 'rate_limited' using errcode = 'PT429', hint = 'Too many meal plan changes. Try again in a minute.';
  end if;
  delete from public.client_meal_plan_choices c where c.assignment_id = v_a.id and c.day = p_day and c.slot = p_slot;
end;
$$;

-- meal_plan_recipe_book(assignment): the client's recipe book for a "Client picks from recipe book" slot = every live
-- coach recipe of the workspace (owner: shared ones + every recipe the coach made). Only for the assignment's client
-- while the plan (or one of its per-day changes) has a pick slot. Numbers per serving (plus categories, description and prep/cook
-- minutes for the Filters sheet); ingredients, steps and photo stay
-- behind the share (the photo path only for recipes already shared). 42501.
create function public.meal_plan_recipe_book(p_assignment_id uuid) returns table (recipe_id uuid, version_id uuid, name text,
  kcal numeric, protein_g numeric, carbs_g numeric, fat_g numeric, grams_per_serving numeric, categories text[],
  description text, prep_minutes smallint, cook_minutes smallint, shared boolean, photo_thumb_path text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_uid uuid := (select auth.uid());
  v_a public.client_meal_plans;
begin
  select * into v_a from public.client_meal_plans a where a.id = p_assignment_id;
  if v_uid is null or not found or v_a.client_id <> v_uid or not public.is_client_in(v_a.workspace_id, v_uid)
     or not (exists (select 1 from public.meal_plan_items i where i.version_id = v_a.version_id and i.kind = 'pick')
       or exists (select 1 from public.client_meal_plan_days d cross join lateral jsonb_array_elements(d.items) e
         where d.assignment_id = v_a.id and e.value ->> 'kind' = 'pick')) then
    raise exception 'This is not your recipe book.' using errcode = '42501';
  end if;
  return query
  select r.id, rv.id, rv.name, rv.kcal, rv.protein_g, rv.carbs_g, rv.fat_g, rv.grams_per_serving, r.categories,
    r.description, r.prep_minutes, r.cook_minutes, s.client_id is not null, case when s.client_id is not null then r.photo_thumb_path end
  from public.recipes r join public.recipe_versions rv on rv.id = r.current_version_id
  left join public.recipe_shares s on s.recipe_id = r.id and s.client_id = v_uid
  where r.workspace_id = v_a.workspace_id and r.owner_role = 'coach' and r.deleted_at is null
  order by rv.name, r.id;
end;
$$;

-- pick_from_recipe_book: the client's picks for a pick slot planned that day ([{recipe_id, servings 0.25..20}], 1 to 5),
-- stored as that slot's choice on any day of the plan (past, today, future); "Log this" logs them as one meal, on the
-- day. Any live coach recipe of the workspace; one not shared yet is shared with this client now (idempotent per
-- client + recipe). Off-budget picks are allowed (the app shows the fit; targets never change). Picking again replaces
-- the picks (and a swap of that slot). Returns the choice id. 42501 / 22023 / PT429.
create function public.pick_from_recipe_book(p_assignment_id uuid, p_day date, p_plan_item_id uuid, p_picks jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_a public.client_meal_plans;
  v_item jsonb;
  v_picks jsonb;
  p jsonb;
  v_id uuid;
begin
  v_a := private.meal_plan_my_assignment(p_assignment_id, p_day, false);
  if not private.rate_take('meal_plan_choice:' || v_uid::text, interval '1 minute', 60) then
    raise exception 'rate_limited' using errcode = 'PT429', hint = 'Too many meal plan changes. Try again in a minute.';
  end if;
  select x into v_item from private.meal_plan_day_items(v_a, p_day) x
  where x ->> 'id' = p_plan_item_id::text and x ->> 'kind' = 'pick';
  if v_item is null then
    raise exception 'This is not a recipe-book meal in your plan for that day.' using errcode = '42501';
  end if;
  v_picks := private.meal_plan_check_picks(v_a.workspace_id, p_picks);
  perform pg_advisory_xact_lock(hashtextextended('meal_plan:' || v_a.workspace_id::text || ':' || v_a.client_id::text, 0));
  for p in select value from jsonb_array_elements(v_picks) loop
    perform private.recipe_share_add((p ->> 'recipe_id')::uuid, array[v_uid], v_a.assigned_by);
  end loop;
  insert into public.client_meal_plan_choices (assignment_id, workspace_id, day, slot, kind, plan_item_id, picks)
  values (v_a.id, v_a.workspace_id, p_day, v_item ->> 'slot', 'pick', p_plan_item_id, v_picks)
  on conflict (assignment_id, day, slot) do update set kind = 'pick', plan_item_id = excluded.plan_item_id, item = null,
    picks = excluded.picks, updated_at = now()
  returning id into v_id;
  -- Picks are not a swap: a swap this replaced takes its bell line with it.
  delete from public.coach_notifications where plan_choice_id = v_id;
  return v_id;
end;
$$;

revoke execute on function public.save_meal_plan(jsonb), public.assign_meal_plan(uuid, uuid[], date, integer),
  public.end_meal_plan(uuid, date), public.set_meal_plan_day(uuid, date, text, jsonb),
  public.log_planned_item(uuid, uuid, date, uuid, timestamptz, text),
  public.swap_planned_item(uuid, date, text, uuid), public.clear_meal_plan_choice(uuid, date, text),
  public.meal_plan_recipe_book(uuid), public.pick_from_recipe_book(uuid, date, uuid, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.save_meal_plan(jsonb), public.assign_meal_plan(uuid, uuid[], date, integer),
  public.end_meal_plan(uuid, date), public.set_meal_plan_day(uuid, date, text, jsonb),
  public.log_planned_item(uuid, uuid, date, uuid, timestamptz, text),
  public.swap_planned_item(uuid, date, text, uuid), public.clear_meal_plan_choice(uuid, date, text),
  public.meal_plan_recipe_book(uuid), public.pick_from_recipe_book(uuid, date, uuid, jsonb)
  to authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- Planned vs eaten (private; for I1, called by N4 PR5 from the service-role-only insights_inputs). Same rules as plannedVsEaten / planAdherence in meal-plan.ts:
-- per slot as_planned (a meal of that slot logged from one of the slot's items), swapped (logged from another item of the
-- same assignment or chosen by the client: "Swapped within plan"), other (something else logged), not_logged, free (nothing planned). A meal's slot = its time on the
-- client's clock (mealTypeForTime). Planned = counted items (first of each "or" group); eaten = sum of the slot's meals
-- (null when none: "Not logged", never 0). Only days covered by an assignment; at most 92 days.
-- ---------------------------------------------------------------------------------------------------------------
create function private.planned_vs_eaten(p_workspace uuid, p_client uuid, p_from date, p_to date)
returns table (day date, slot text, state text, planned_kcal numeric, planned_protein numeric, eaten_kcal numeric,
  eaten_protein numeric)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_zone text := public.client_zone(p_client, p_workspace);
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 91 then
    raise exception 'Pick up to 92 days.' using errcode = '22023';
  end if;
  return query
  with days as (
    select d::date as day, a as a
    from generate_series(p_from, p_to, interval '1 day') d
    join public.client_meal_plans a on a.workspace_id = p_workspace and a.client_id = p_client
      and d::date between a.starts_on and a.ends_on
  ), items as (
    select ds.day, (ds.a).id as aid, x as item from days ds cross join lateral private.meal_plan_day_items(ds.a, ds.day) x
  ), counted as (
    select i.day, i.item ->> 'slot' as slot, i.item from (
      select it.*, row_number() over (partition by it.day, it.item ->> 'slot', it.item ->> 'alt_group'
        order by (it.item ->> 'position')::integer) as rn
      from items it) i
    where i.item ->> 'alt_group' is null or i.rn = 1
  ), plan_ids as (
    select ds.day, array(select i.id::text from public.meal_plan_items i where i.version_id = (ds.a).version_id)
      || array(select e.value ->> 'id' from public.client_meal_plan_days o cross join lateral jsonb_array_elements(o.items) e
         where o.assignment_id = (ds.a).id)
      || array(select c.plan_item_id::text from public.client_meal_plan_choices c where c.assignment_id = (ds.a).id) as ids
    from days ds
  ), eaten as (
    select m.eaten_on as day, private.meal_plan_slot_of(m.eaten_at, v_zone) as slot, m.plan_item_id::text as pid,
      coalesce(m.calories, 0) as kcal, coalesce(m.protein_g, 0) as protein
    from public.meals m
    where m.workspace_id = p_workspace and m.client_id = p_client and m.eaten_on between p_from and p_to
  )
  select ds.day, s.slot,
    case
      when not exists (select 1 from items i where i.day = ds.day and i.item ->> 'slot' = s.slot) then 'free'
      when exists (select 1 from eaten e join items i on i.day = e.day and i.item ->> 'slot' = e.slot and i.item ->> 'id' = e.pid
        where e.day = ds.day and e.slot = s.slot) then 'as_planned'
      when exists (select 1 from eaten e join plan_ids p on p.day = e.day where e.day = ds.day and e.slot = s.slot
        and e.pid = any (p.ids)) then 'swapped'
      when exists (select 1 from eaten e where e.day = ds.day and e.slot = s.slot) then 'other'
      else 'not_logged' end,
    (select round(sum((c.item ->> 'kcal')::numeric)) from counted c where c.day = ds.day and c.slot = s.slot),
    (select round(sum((c.item ->> 'protein')::numeric), 1) from counted c where c.day = ds.day and c.slot = s.slot),
    (select round(sum(e.kcal)) from eaten e where e.day = ds.day and e.slot = s.slot),
    (select round(sum(e.protein), 1) from eaten e where e.day = ds.day and e.slot = s.slot)
  from days ds cross join (values (1, 'Breakfast'), (2, 'Lunch'), (3, 'Dinner'), (4, 'Snack')) s(n, slot)
  order by ds.day, s.n;
end;
$$;
-- Nobody calls it directly: N4 PR5 calls it from the service-role-only public.insights_inputs (definer).
revoke execute on function private.planned_vs_eaten(uuid, uuid, date, date) from public, anon, authenticated, service_role;
