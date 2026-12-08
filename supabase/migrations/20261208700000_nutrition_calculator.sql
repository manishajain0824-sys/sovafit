-- Nutrition N1 (plan: sovafit-ops/plans/nutrition, approved by Luis 8 Dec 2026): the macro calculator, goal history,
-- client goal edits and the coach's bell line for them.
--
--   nutrition_calculations   one row per calculation the coach saves (draft or sent): inputs, method, outputs, coach,
--                            time. Never changed afterwards (no update or delete for anyone signed in).
--   nutrition_goal_changes   one row per change of a client's active goal (nutrition_targets): who, old → new, note,
--                            time, what kind (calculation / coach_edit / client_edit / restore). Written only by the
--                            trigger on nutrition_targets, so every path is recorded (the Food tab's
--                            set_nutrition_targets too). A client edit waits for the coach (review null) until the coach
--                            keeps it, restores the coach's numbers, or sends new ones (replaced).
--   nutrition_targets        stays the one active goal per client; min_calories is the floor the coach set (hard for
--                            the client, the coach's own numbers only warn).
--   coach_notifications      a fourth kind, 'nutrition_goal_changed', pointing at the change (goal_change_id).
--
-- Pushes: the client hears about a coach's new goal or a restore through the existing food_targets push (the
-- nutrition_targets_push trigger). Coaches have no push devices, so the coach's notice is the bell line (realtime).
--
-- Access
--   coach of the workspace   reads calculations and history of their clients; saves calculations
--                            (save_nutrition_calculation); keeps or restores a client's edit (review_nutrition_goal_change).
--   client                   reads their own history and calculations while a client of the workspace; changes their
--                            own goal through set_my_nutrition_goal (not below the coach's floor).
--   everyone else            nothing.

set local lock_timeout = '5s';

-- 1. Active goal: the coach's floor -------------------------------------------------------------------------------------

alter table public.nutrition_targets
  add column min_calories numeric(5, 0) check (min_calories between 0 and 10000);
grant insert (min_calories), update (min_calories) on public.nutrition_targets to authenticated;

-- 2. Calculations ---------------------------------------------------------------------------------------------------------

create table public.nutrition_calculations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces on delete cascade,
  client_id uuid not null references auth.users on delete cascade,
  created_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now(),
  sent boolean not null default false,
  method text not null check (method in ('katch_mcardle', 'mifflin_st_jeor')),
  sex text not null check (sex in ('female', 'male')),
  age integer check (age between 13 and 100),
  height_cm numeric(4, 1) check (height_cm between 100 and 250),
  weight_kg numeric(5, 1) not null check (weight_kg between 25 and 350),
  body_fat_pct numeric(3, 1) check (body_fat_pct between 2 and 75),
  lean_mass_kg numeric(4, 1) check (lean_mass_kg between 10 and 200),
  measurement_id uuid references public.body_measurements on delete set null,
  activity text not null check (activity in ('sedentary', 'light', 'moderate', 'very', 'extra')),
  activity_factor numeric(4, 3) not null check (activity_factor in (1.2, 1.375, 1.55, 1.725, 1.9)),
  direction text not null check (direction in ('lose', 'maintain', 'gain')),
  rate_lb_week numeric(2, 1) not null check (rate_lb_week between 0 and 2 and rate_lb_week * 2 = trunc(rate_lb_week * 2)),
  preset text not null check (preset in ('balanced', 'low_fat', 'low_carb', 'high_protein', 'custom')),
  -- What the calculator gave.
  bmr integer not null check (bmr between 0 and 10000),
  tdee integer not null check (tdee between 0 and 20000),
  calories integer not null check (calories between 0 and 10000),
  protein_g integer not null check (protein_g between 0 and 1000),
  carbs_g integer not null check (carbs_g between 0 and 1000),
  fat_g integer not null check (fat_g between 0 and 1000),
  minimum_calories integer not null check (minimum_calories between 0 and 10000),
  -- What the coach saved (the results can be typed over).
  final_calories integer not null check (final_calories between 0 and 10000),
  final_protein_g integer not null check (final_protein_g between 0 and 1000),
  final_carbs_g integer not null check (final_carbs_g between 0 and 1000),
  final_fat_g integer not null check (final_fat_g between 0 and 1000),
  constraint nutrition_calculations_method_inputs check (
    (method = 'katch_mcardle' and (body_fat_pct is not null or lean_mass_kg is not null))
    or (method = 'mifflin_st_jeor' and age is not null and height_cm is not null))
);
create index nutrition_calculations_client_idx on public.nutrition_calculations (workspace_id, client_id, created_at desc);
create index nutrition_calculations_client_fk_idx on public.nutrition_calculations (client_id);
create index nutrition_calculations_created_by_idx on public.nutrition_calculations (created_by);
create index nutrition_calculations_measurement_idx on public.nutrition_calculations (measurement_id);

-- The coach and the time are the caller's and now, whatever was sent.
create function private.nutrition_calculations_before_insert() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.created_by := coalesce((select auth.uid()), new.created_by);
  new.created_at := now();
  return new;
end;
$$;
revoke execute on function private.nutrition_calculations_before_insert() from public, anon, authenticated, service_role;
create trigger nutrition_calculations_before_insert before insert on public.nutrition_calculations
  for each row execute function private.nutrition_calculations_before_insert();

-- 3. Goal history ---------------------------------------------------------------------------------------------------------

create table public.nutrition_goal_changes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces on delete cascade,
  client_id uuid not null references auth.users on delete cascade,
  changed_by uuid references auth.users on delete set null,
  changed_by_role text not null check (changed_by_role in ('coach', 'client')),
  kind text not null check (kind in ('calculation', 'coach_edit', 'client_edit', 'restore')),
  calculation_id uuid references public.nutrition_calculations on delete set null,
  old_calories numeric(5, 0),
  old_protein_g numeric(5, 1),
  old_carbs_g numeric(5, 1),
  old_fat_g numeric(5, 1),
  new_calories numeric(5, 0),
  new_protein_g numeric(5, 1),
  new_carbs_g numeric(5, 1),
  new_fat_g numeric(5, 1),
  note text not null default '' check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  -- A client's edit: null while it waits for the coach.
  review text check (review in ('kept', 'restored', 'replaced')),
  reviewed_by uuid references auth.users on delete set null,
  reviewed_at timestamptz,
  constraint nutrition_goal_changes_review_only_client check (review is null or kind = 'client_edit')
);
create index nutrition_goal_changes_client_idx on public.nutrition_goal_changes (workspace_id, client_id, created_at desc);
create index nutrition_goal_changes_client_fk_idx on public.nutrition_goal_changes (client_id);
create index nutrition_goal_changes_changed_by_idx on public.nutrition_goal_changes (changed_by);
create index nutrition_goal_changes_reviewed_by_idx on public.nutrition_goal_changes (reviewed_by);
create index nutrition_goal_changes_calculation_idx on public.nutrition_goal_changes (calculation_id);
create index nutrition_goal_changes_pending_idx on public.nutrition_goal_changes (workspace_id, client_id)
  where kind = 'client_edit' and review is null;

-- 4. The coach's bell: a client changed their goal --------------------------------------------------------------------

alter table public.coach_notifications
  drop constraint coach_notifications_kind_check,
  drop constraint coach_notifications_one_source,
  add column goal_change_id uuid references public.nutrition_goal_changes on delete cascade;
alter table public.coach_notifications
  add constraint coach_notifications_kind_check
    check (kind in ('metric_logged', 'metric_changed', 'hand_back_request', 'nutrition_goal_changed')),
  add constraint coach_notifications_one_source check (
    (kind in ('metric_logged', 'metric_changed') and metric_key is not null and value is not null and log_id is null
      and goal_change_id is null and num_nonnulls(body_metric_id, measurement_id) = 1)
    or (kind = 'hand_back_request' and log_id is not null and metric_key is null and value is null
      and body_metric_id is null and measurement_id is null and goal_change_id is null)
    or (kind = 'nutrition_goal_changed' and goal_change_id is not null and log_id is null and metric_key is null
      and value is null and body_metric_id is null and measurement_id is null)
  );
create index coach_notifications_goal_change_idx on public.coach_notifications (goal_change_id) where goal_change_id is not null;

-- 5. Recording every change -----------------------------------------------------------------------------------------------

-- The functions below tell the trigger what kind of change they make (kind, note, calculation) in the transaction
-- setting sovafit.nutrition_goal_context; plain table writes (the Food tab) leave it empty: a coach's edit. The
-- trigger clears it once read.
create function private.record_nutrition_goal_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := coalesce((select auth.uid()), new.updated_by);
  v_ctx jsonb := nullif(current_setting('sovafit.nutrition_goal_context', true), '')::jsonb;
  v_role text;
  v_kind text;
  v_change uuid;
  v_coach uuid;
begin
  perform set_config('sovafit.nutrition_goal_context', '', true);
  if tg_op = 'UPDATE' and (new.calories, new.protein_g, new.carbs_g, new.fat_g)
       is not distinct from (old.calories, old.protein_g, old.carbs_g, old.fat_g) then
    return null;
  end if;

  v_role := case when v_uid = new.client_id then 'client' else 'coach' end;
  v_kind := coalesce(v_ctx ->> 'kind', case when v_role = 'client' then 'client_edit' else 'coach_edit' end);
  -- A client never records a coach's kind of change, nor a coach a client's.
  if (v_role = 'client') <> (v_kind = 'client_edit') then
    v_kind := case when v_role = 'client' then 'client_edit' else 'coach_edit' end;
  end if;

  insert into public.nutrition_goal_changes (workspace_id, client_id, changed_by, changed_by_role, kind, calculation_id,
    old_calories, old_protein_g, old_carbs_g, old_fat_g, new_calories, new_protein_g, new_carbs_g, new_fat_g, note)
  values (new.workspace_id, new.client_id, v_uid, v_role, v_kind,
    case when v_kind = 'calculation' then (v_ctx ->> 'calculation_id')::uuid end,
    case when tg_op = 'UPDATE' then old.calories end, case when tg_op = 'UPDATE' then old.protein_g end,
    case when tg_op = 'UPDATE' then old.carbs_g end, case when tg_op = 'UPDATE' then old.fat_g end,
    new.calories, new.protein_g, new.carbs_g, new.fat_g, left(coalesce(v_ctx ->> 'note', ''), 500))
  returning id into v_change;

  if v_role = 'coach' then
    -- The coach's new numbers settle any client edit still waiting, and its bell lines.
    update public.nutrition_goal_changes c
    set review = case when v_kind = 'restore' then 'restored' else 'replaced' end, reviewed_by = v_uid, reviewed_at = now()
    where c.workspace_id = new.workspace_id and c.client_id = new.client_id and c.kind = 'client_edit' and c.review is null;
    update public.coach_notifications n set read_at = now()
    from public.nutrition_goal_changes c
    where n.goal_change_id = c.id and n.read_at is null
      and c.workspace_id = new.workspace_id and c.client_id = new.client_id;
  else
    -- One unread line per client and coach: an earlier unread one gives way to the newest change.
    for v_coach in
      select wm.user_id from public.workspace_members wm
      where wm.workspace_id = new.workspace_id and wm.role in ('owner', 'staff')
    loop
      delete from public.coach_notifications n
      where n.recipient_id = v_coach and n.client_id = new.client_id and n.workspace_id = new.workspace_id
        and n.kind = 'nutrition_goal_changed' and n.read_at is null;
      insert into public.coach_notifications (workspace_id, recipient_id, client_id, kind, goal_change_id)
      values (new.workspace_id, v_coach, new.client_id, 'nutrition_goal_changed', v_change);
    end loop;
  end if;
  return null;
end;
$$;
revoke execute on function private.record_nutrition_goal_change() from public, anon, authenticated, service_role;
create trigger nutrition_targets_record_change after insert or update on public.nutrition_targets
  for each row execute function private.record_nutrition_goal_change();

-- 6. Functions --------------------------------------------------------------------------------------------------------------

-- The coach saves a calculation (p_calc: the calculator's inputs and outputs, p_goal: the numbers the coach settled on,
-- { calories, protein_g, carbs_g, fat_g }). With p_send the goal becomes the client's active goal (the client gets the
-- food_targets push) and the floor becomes the recommended minimum, or the goal itself when the coach went lower.
-- Security invoker: RLS lets only a coach of the workspace, for a current client (42501 otherwise). Returns the id.
create function public.save_nutrition_calculation(
  p_workspace_id uuid, p_client_id uuid, p_calc jsonb, p_goal jsonb, p_send boolean, p_note text default ''
) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid;
  v_kcal integer := (p_goal ->> 'calories')::integer;
  v_floor integer;
begin
  if not (public.is_coach_of(p_workspace_id) and public.is_client_in(p_workspace_id, p_client_id)) then
    raise exception 'You cannot set goals for this client.' using errcode = '42501';
  end if;
  insert into public.nutrition_calculations (workspace_id, client_id, sent, method, sex, age, height_cm, weight_kg,
    body_fat_pct, lean_mass_kg, measurement_id, activity, activity_factor, direction, rate_lb_week, preset, bmr, tdee,
    calories, protein_g, carbs_g, fat_g, minimum_calories, final_calories, final_protein_g, final_carbs_g, final_fat_g)
  values (p_workspace_id, p_client_id, coalesce(p_send, false), p_calc ->> 'method', p_calc ->> 'sex',
    (p_calc ->> 'age')::integer, (p_calc ->> 'height_cm')::numeric, (p_calc ->> 'weight_kg')::numeric,
    (p_calc ->> 'body_fat_pct')::numeric, (p_calc ->> 'lean_mass_kg')::numeric, (p_calc ->> 'measurement_id')::uuid,
    p_calc ->> 'activity', (p_calc ->> 'activity_factor')::numeric, p_calc ->> 'direction',
    (p_calc ->> 'rate_lb_week')::numeric, p_calc ->> 'preset', (p_calc ->> 'bmr')::integer, (p_calc ->> 'tdee')::integer,
    (p_calc ->> 'calories')::integer, (p_calc ->> 'protein_g')::integer, (p_calc ->> 'carbs_g')::integer,
    (p_calc ->> 'fat_g')::integer, (p_calc ->> 'minimum_calories')::integer,
    v_kcal, (p_goal ->> 'protein_g')::integer, (p_goal ->> 'carbs_g')::integer, (p_goal ->> 'fat_g')::integer)
  returning id into v_id;

  if coalesce(p_send, false) then
    perform pg_advisory_xact_lock(hashtextextended('nutrition_goal:' || p_client_id::text, 0));
    v_floor := least((p_calc ->> 'minimum_calories')::integer, v_kcal);
    perform set_config('sovafit.nutrition_goal_context', jsonb_build_object('kind', 'calculation', 'note', left(coalesce(p_note, ''), 500), 'calculation_id', v_id)::text, true);
    insert into public.nutrition_targets (workspace_id, client_id, calories, protein_g, carbs_g, fat_g, min_calories)
    values (p_workspace_id, p_client_id, v_kcal, (p_goal ->> 'protein_g')::numeric, (p_goal ->> 'carbs_g')::numeric,
      (p_goal ->> 'fat_g')::numeric, v_floor)
    on conflict (workspace_id, client_id) do update
      set calories = excluded.calories, protein_g = excluded.protein_g, carbs_g = excluded.carbs_g,
          fat_g = excluded.fat_g, min_calories = excluded.min_calories;
  end if;
  return v_id;
end;
$$;

-- The client changes their own active goal (Meals › Goals). Not below the coach's floor (23514), only while a client
-- of the workspace (42501). Every coach of the workspace gets a bell line with old → new and the note.
create function public.set_my_nutrition_goal(
  p_workspace_id uuid, p_calories numeric, p_protein_g numeric, p_carbs_g numeric, p_fat_g numeric, p_note text default ''
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_floor numeric;
begin
  if v_uid is null or not public.is_client_in(p_workspace_id, v_uid) then
    raise exception 'Only a current client can change their goals.' using errcode = '42501';
  end if;
  if p_calories is null then
    raise exception 'Enter your daily calories.' using errcode = '23514';
  end if;
  if char_length(coalesce(p_note, '')) > 500 then
    raise exception 'Keep the note to 500 characters.' using errcode = '23514';
  end if;
  -- One goal change per client at a time (a coach's restore or send, another edit).
  perform pg_advisory_xact_lock(hashtextextended('nutrition_goal:' || v_uid::text, 0));
  select t.min_calories into v_floor from public.nutrition_targets t
  where t.workspace_id = p_workspace_id and t.client_id = v_uid;
  if v_floor is not null and p_calories < v_floor then
    raise exception 'Lowest allowed: % kcal (set by your coach).', v_floor using errcode = '23514', hint = 'below_floor';
  end if;
  perform set_config('sovafit.nutrition_goal_context', jsonb_build_object('kind', 'client_edit', 'note', coalesce(p_note, ''), 'calculation_id', null::uuid)::text, true);
  insert into public.nutrition_targets (workspace_id, client_id, calories, protein_g, carbs_g, fat_g)
  values (p_workspace_id, v_uid, round(p_calories), round(p_protein_g, 1), round(p_carbs_g, 1), round(p_fat_g, 1))
  on conflict (workspace_id, client_id) do update
    set calories = excluded.calories, protein_g = excluded.protein_g, carbs_g = excluded.carbs_g, fat_g = excluded.fat_g;
end;
$$;

-- The coach answers a client's edit: 'keep' accepts it (the bell line is read), 'restore' puts back the coach's last
-- numbers (the newest coach change, else what the client started from) and the client gets the food_targets push.
-- Only a coach of the workspace, for a current client, and only an edit still waiting (else 55000).
create function public.review_nutrition_goal_change(p_change_id uuid, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_change public.nutrition_goal_changes%rowtype;
  v_coach public.nutrition_goal_changes%rowtype;
  v_first public.nutrition_goal_changes%rowtype;
begin
  select * into v_change from public.nutrition_goal_changes c where c.id = p_change_id;
  if not found or v_uid is null or not public.is_coach_of(v_change.workspace_id)
     or (v_change.workspace_id = any ((select public.coach_locked_workspaces())::uuid[])) then
    raise exception 'You cannot answer this change.' using errcode = '42501';
  end if;
  if not public.is_client_in(v_change.workspace_id, v_change.client_id) then
    raise exception 'This person is no longer your client.' using errcode = '42501';
  end if;
  if p_action not in ('keep', 'restore') then
    raise exception 'Keep or restore.' using errcode = '22023';
  end if;
  -- Locked before the check, so two answers (or an answer and a new edit) never interleave; the row is read again.
  perform pg_advisory_xact_lock(hashtextextended('nutrition_goal:' || v_change.client_id::text, 0));
  select * into v_change from public.nutrition_goal_changes c where c.id = p_change_id;
  if v_change.kind <> 'client_edit' or v_change.review is not null then
    raise exception 'This change was already answered.' using errcode = '55000';
  end if;

  if p_action = 'keep' then
    update public.nutrition_goal_changes c set review = 'kept', reviewed_by = v_uid, reviewed_at = now()
    where c.workspace_id = v_change.workspace_id and c.client_id = v_change.client_id and c.kind = 'client_edit'
      and c.review is null;
    update public.coach_notifications n set read_at = now()
    from public.nutrition_goal_changes c
    where n.goal_change_id = c.id and n.read_at is null
      and c.workspace_id = v_change.workspace_id and c.client_id = v_change.client_id;
    return;
  end if;

  select * into v_coach from public.nutrition_goal_changes c
  where c.workspace_id = v_change.workspace_id and c.client_id = v_change.client_id and c.changed_by_role = 'coach'
  order by c.created_at desc, c.id desc limit 1;
  if not found then
    select * into v_first from public.nutrition_goal_changes c
    where c.workspace_id = v_change.workspace_id and c.client_id = v_change.client_id and c.kind = 'client_edit'
      and c.review is null
    order by c.created_at, c.id limit 1;
    v_coach.new_calories := v_first.old_calories;
    v_coach.new_protein_g := v_first.old_protein_g;
    v_coach.new_carbs_g := v_first.old_carbs_g;
    v_coach.new_fat_g := v_first.old_fat_g;
  end if;
  -- The client's own first edit made the goal: there are no coach numbers to put back.
  if v_coach.new_calories is null then
    raise exception 'There is no coach goal to restore. Send a calculation instead.' using errcode = '55000',
      hint = 'nothing_to_restore';
  end if;

  perform set_config('sovafit.nutrition_goal_context', jsonb_build_object('kind', 'restore', 'note', '', 'calculation_id', null::uuid)::text, true);
  update public.nutrition_targets t
  set calories = v_coach.new_calories, protein_g = v_coach.new_protein_g, carbs_g = v_coach.new_carbs_g,
      fat_g = v_coach.new_fat_g, updated_by = v_uid
  where t.workspace_id = v_change.workspace_id and t.client_id = v_change.client_id;
end;
$$;

-- 7. Privileges and RLS -------------------------------------------------------------------------------------------------

revoke all on table public.nutrition_calculations, public.nutrition_goal_changes from public, anon, authenticated;
grant select on public.nutrition_calculations, public.nutrition_goal_changes to authenticated;
grant insert (workspace_id, client_id, sent, method, sex, age, height_cm, weight_kg, body_fat_pct, lean_mass_kg,
  measurement_id, activity, activity_factor, direction, rate_lb_week, preset, bmr, tdee, calories, protein_g, carbs_g,
  fat_g, minimum_calories, final_calories, final_protein_g, final_carbs_g, final_fat_g)
  on public.nutrition_calculations to authenticated;
grant select, insert, update, delete on public.nutrition_calculations, public.nutrition_goal_changes to service_role;

revoke execute on function public.save_nutrition_calculation(uuid, uuid, jsonb, jsonb, boolean, text),
  public.set_my_nutrition_goal(uuid, numeric, numeric, numeric, numeric, text),
  public.review_nutrition_goal_change(uuid, text) from public, anon;
grant execute on function public.save_nutrition_calculation(uuid, uuid, jsonb, jsonb, boolean, text),
  public.set_my_nutrition_goal(uuid, numeric, numeric, numeric, numeric, text),
  public.review_nutrition_goal_change(uuid, text) to authenticated;

alter table public.nutrition_calculations enable row level security;
alter table public.nutrition_goal_changes enable row level security;

-- Calculations: the coach reads their clients' (a past client's too) and adds them for current clients; the client
-- reads their own sent ones (never a draft) while a client. Nobody changes or deletes one.
create policy nutrition_calculations_select on public.nutrition_calculations for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or (sent and client_id = (select auth.uid()) and workspace_id = any ((select public.my_client_workspaces())::uuid[])));
create policy nutrition_calculations_insert on public.nutrition_calculations for insert to authenticated
  with check (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    and public.is_client_in(workspace_id, client_id));
create policy coach_two_step on public.nutrition_calculations as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));

-- History: read like calculations; written only by the trigger and review_nutrition_goal_change.
create policy nutrition_goal_changes_select on public.nutrition_goal_changes for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or (client_id = (select auth.uid()) and workspace_id = any ((select public.my_client_workspaces())::uuid[])));
create policy coach_two_step on public.nutrition_goal_changes as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));
