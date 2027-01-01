-- STAGING ONLY. Tops up the test data that device and web checks on staging (test.sovafit.app) rely on, so a check
-- never stalls because an earlier one used something up. Run it through scripts/staging-fixtures.sh, which refuses any
-- project but staging; never paste it into the production SQL editor. See docs/runbooks/environments.md, "Test fixtures".
--
-- Who (looked up by email on every run; the ids are only noted here):
--   client  test-client@sovafit.app, shown as "Dana K."   (51a5142e-ef61-4fa2-83de-45c1197f8866 on staging)
--   coach   smoke@sovafit.app, "Smoke Test", a coach of the workspace where Dana is a client
--
-- What it guarantees (adds only what is missing; safe to run any number of times):
--   e. an active custom metric created by the coach, for Dana only: "Fixture · Push-ups" (reps, 0-100)
--   a. at least one metric value the COACH logged for Dana     (if none: the coach logs Fixture · Push-ups = 20)
--   b. at least one metric value DANA logged herself           (if none: Dana logs Fixture · Push-ups = 22)
--   c. an unstarted fixture workout on Dana's today and one on her tomorrow ("today" = public.client_today, the same
--      day the app and the push triggers use: Dana's time zone, else her coach's)
--   d. each fixture workout holds a cardio exercise: Walking (treadmill), tracked as cardio_incline
--   h. a meal plan on every day from Dana's today to the Sunday of next week (her current and next Mon-Sun week), so
--      the Shopping list always has a week to show
--   i. that plan is "Fixture · Shopping week" (one week, repeating), so the Shopping list shows recipe lines and ml
--      lines and the My meal plan screen shows every kind of slot. Mon-Sat:
--        Breakfast  Milk + Orange juice                     (a meal with two items; liquids)
--        Lunch      "Fixture · Olive oil rice bowl" OR "Fixture · Salmon tray bake"   (an "or" slot)
--        Dinner     "Fixture · Salmon tray bake"
--        Snack      Pick from recipe book                   (a recipe-book slot)
--      Sunday is a free day (nothing planned). Both coach recipes have prep and cook minutes (rice bowl: rice, chicken,
--      olive oil; tray bake: salmon, potato, olive oil). No photos: SQL cannot upload a picture to Storage.
--      It is assigned (4 weeks) from the first day not covered by any of Dana's plans, never earlier than yesterday
--      (assign_meal_plan's limit). If another plan of Dana's runs on or after that day, nothing is assigned (assigning
--      would end that plan) and the verify step fails, saying so.
--      Exception: her other plans named "Fixture · ..." are leftovers of device checks. They do not count as covering
--      a day and do not block; while one still runs, the plan is assigned from Dana's today (never earlier), which ends
--      the leftover the day before.
--   j. a swapped meal: on the first Mon-Sat from Dana's today in that plan whose Dinner she has not chosen anything
--      for, Dana swaps Dinner for the rice bowl (swap_planned_item, as the phone does; the coach gets a bell line, no
--      push). Added only while no swap of hers is on a running plan day from today to the Sunday of next week.
--   f. one recipe of Dana's own, "Fixture · Egg and rice bowl", with 3 ingredients from the food database (so its
--      nutrition is worked out), for checking Recipes on the phone
--   g. two scanned foods for Dana (Saved > Foods, tag "Scanned", Remove button), taken from the food database
--
-- Marking: every row this file adds is recognisable. Named rows start with "Fixture · "; workouts also carry a note.
-- Metric values have no name or note column, so the ones added here are logged on the Fixture · Push-ups metric
-- (metric_key custom:<its id>). Nothing that is not a fixture is ever changed or deleted (no UPDATE, no DELETE here;
-- assign_meal_plan is only called when no other plan of Dana's runs on or after the start day, apart from plans named
-- "Fixture · ...", so those are the only ones it can end).
-- A workout counts as unstarted while it has no log other than discarded ones. Metric values are counted in
-- public.metric_entries (body_metrics plus the older body_measurements weigh-ins and scans), as the Metrics tab does.
--
-- How rows are written: exactly as the apps write them. The Management API connects as postgres, but every write below
-- switches to the authenticated role with the user's JWT claims (request.jwt.claims), so RLS, column grants, defaults
-- (entered_by = auth.uid()) and triggers (created_by_role, coach bell, pushes) behave as for the real user:
--   coach  inserts into custom_metrics and body_metrics as the coach web does, and creates calendar workouts through
--          public.create_client_workout (the coach web's "New workout" for a client), and the meal plan through
--          public.save_recipe, public.save_meal_plan and public.assign_meal_plan (the coach web's recipe and meal plan
--          builders; assigning shares the recipe with Dana).
--   client inserts into body_metrics as the phone does (source manual, entered_by_role client).
-- Coach writes need the coach's database two-step (app_config.coach_db_two_step): they borrow the smoke coach's
-- newest live row in coach_secure_sessions (written whenever the coach signs in to test.sovafit.app; the deploy
-- smoke test does this on every staging deploy). Without one, the coach items are skipped and the verify step fails,
-- saying so. Reads (what exists already) run as postgres.
--
-- Returns one row: created = what this run added (an empty list when everything was already there).

do $fixtures$
declare
  v_client uuid;
  v_coach uuid;
  v_ws uuid;
  v_session uuid;
  v_today date;
  v_metric uuid;
  v_day date;
  v_ex_strength uuid;
  v_ex_cardio uuid;
  v_created text[] := '{}';
  v_mp_notes text[];
  v_monday date;
  v_from date;
  v_gap date;
  v_blocker date;
  v_plan uuid;
  v_recipe_ver uuid;
  v_fv jsonb;
  v_recipes jsonb;
  v_spec jsonb;
  v_swap_a uuid;
  v_swap_day date;
  v_swap_item uuid;
  c_prefix constant text := 'Fixture · ';
  c_plan_name constant text := 'Fixture · Shopping week';
  c_recipe_name constant text := 'Fixture · Olive oil rice bowl';
  c_recipe2_name constant text := 'Fixture · Salmon tray bake';
  c_metric_name constant text := 'Fixture · Push-ups';
  c_workout_name constant text := 'Fixture · Squat + treadmill';
  c_client_recipe_name constant text := 'Fixture · Egg and rice bowl';
  v_vers jsonb;
  c_note constant text := 'Staging test fixture (scripts/staging-fixtures.sql). Use it up freely: it is topped up daily.';
begin
  -- Who and where -----------------------------------------------------------------------------------------------------
  select u.id into v_client from auth.users u where u.email = 'test-client@sovafit.app';
  select u.id into v_coach from auth.users u where u.email = 'smoke@sovafit.app';
  if v_client is null or v_coach is null then
    raise exception 'staging-fixtures: test-client@sovafit.app or smoke@sovafit.app does not exist on this project.';
  end if;
  select c.workspace_id into v_ws
  from public.workspace_members c
  join public.workspace_members k on k.workspace_id = c.workspace_id and k.user_id = v_coach and k.role in ('owner', 'staff')
  where c.user_id = v_client and c.role = 'client'
  order by c.created_at
  limit 1;
  if v_ws is null then
    raise exception 'staging-fixtures: Dana (test-client@sovafit.app) is not a client of the smoke coach''s workspace.';
  end if;
  v_today := public.client_today(v_client, v_ws);

  -- The coach's newest live secure session (same test as private.coach_secure_session), borrowed for coach writes.
  select s.session_id into v_session
  from public.coach_secure_sessions s
  left join public.coach_security k on k.user_id = s.user_id
  where s.user_id = v_coach
    and s.expires_at > now() + interval '5 minutes'
    and (k.epoch_at is null or s.session_id = k.epoch_keep_session
      or (s.created_at >= k.epoch_at and s.auth_at >= date_trunc('second', k.epoch_at)))
  order by s.expires_at desc
  limit 1;

  select e.id into v_ex_strength from public.exercises e
  where e.workspace_id is null and e.source = 'builtin' and e.external_id = 'Bodyweight_Squat';
  select e.id into v_ex_cardio from public.exercises e
  where e.workspace_id is null and e.source = 'builtin' and e.external_id = 'Walking_Treadmill'
    and e.tracking_type_v2 = 'cardio_incline';
  if v_ex_strength is null or v_ex_cardio is null then
    raise exception 'staging-fixtures: built-in exercises Bodyweight_Squat / Walking_Treadmill (cardio_incline) are missing. Run the import-exercises seed first.';
  end if;

  -- e. A custom metric created by the coach (one-client, for Dana) ----------------------------------------------------
  select m.id into v_metric from public.custom_metrics m
  where m.workspace_id = v_ws and m.client_id = v_client and m.created_by_role = 'coach' and m.archived_at is null
    and m.name = c_metric_name;
  if v_metric is null and v_session is not null then
    perform set_config('request.jwt.claims',
      json_build_object('sub', v_coach, 'role', 'authenticated', 'session_id', v_session)::text, true);
    perform set_config('role', 'authenticated', true);
    insert into public.custom_metrics (workspace_id, client_id, name, kind, unit_label, min, max, decimals)
    values (v_ws, v_client, c_metric_name, 'number', 'reps', 0, 100, 0)
    returning id into v_metric;
    perform set_config('role', 'none', true);
    perform set_config('request.jwt.claims', '', true);
    v_created := v_created || ('custom metric "' || c_metric_name || '"');
  end if;

  -- a. A metric value logged by the coach -----------------------------------------------------------------------------
  if v_metric is not null and v_session is not null and not exists (
    select 1 from public.metric_entries x
    where x.workspace_id = v_ws and x.client_id = v_client and x.entered_by_role = 'coach'
  ) then
    perform set_config('request.jwt.claims',
      json_build_object('sub', v_coach, 'role', 'authenticated', 'session_id', v_session)::text, true);
    perform set_config('role', 'authenticated', true);
    insert into public.body_metrics (workspace_id, client_id, metric_key, value, measured_on, source, entered_by_role)
    values (v_ws, v_client, 'custom:' || v_metric, 20, v_today, 'manual', 'coach');
    perform set_config('role', 'none', true);
    perform set_config('request.jwt.claims', '', true);
    v_created := v_created || ('coach-logged ' || c_metric_name || ' = 20 on ' || v_today);
  end if;

  -- b. A metric value logged by the client ----------------------------------------------------------------------------
  if v_metric is not null and not exists (
    select 1 from public.metric_entries x
    where x.workspace_id = v_ws and x.client_id = v_client and x.entered_by_role = 'client'
  ) then
    perform set_config('request.jwt.claims',
      json_build_object('sub', v_client, 'role', 'authenticated')::text, true);
    perform set_config('role', 'authenticated', true);
    insert into public.body_metrics (workspace_id, client_id, metric_key, value, measured_on, source, entered_by_role)
    values (v_ws, v_client, 'custom:' || v_metric, 22, v_today, 'manual', 'client');
    perform set_config('role', 'none', true);
    perform set_config('request.jwt.claims', '', true);
    v_created := v_created || ('client-logged ' || c_metric_name || ' = 22 on ' || v_today);
  end if;

  -- c + d. An unstarted fixture workout (with a treadmill) on Dana's today and tomorrow ---------------------------------
  foreach v_day in array array[v_today, v_today + 1] loop
    if v_session is not null and not exists (
      select 1 from public.workouts w
      where w.workspace_id = v_ws and w.client_id = v_client and w.scheduled_on = v_day
        and w.name like c_prefix || '%'
        and not exists (select 1 from public.workout_logs l where l.workout_id = w.id and l.status <> 'discarded')
    ) then
      perform set_config('request.jwt.claims',
        json_build_object('sub', v_coach, 'role', 'authenticated', 'session_id', v_session)::text, true);
      perform set_config('role', 'authenticated', true);
      -- The document the coach web's workout builder sends (packages/shared workout doc): ids are made by the caller.
      perform public.create_client_workout(v_ws, v_client, v_day, jsonb_build_object(
        'id', gen_random_uuid(),
        'name', c_workout_name,
        'notes', c_note,
        'blocks', jsonb_build_array(
          jsonb_build_object('id', gen_random_uuid(), 'kind', 'straight', 'exercises', jsonb_build_array(
            jsonb_build_object('id', gen_random_uuid(), 'exerciseId', v_ex_strength, 'eachSide', false,
              'weightPerSide', false, 'sets', jsonb_build_array(
                jsonb_build_object('id', gen_random_uuid(), 'setType', 'normal', 'targetRepsMin', 10,
                  'targetRepsMax', 12, 'restSeconds', 60),
                jsonb_build_object('id', gen_random_uuid(), 'setType', 'normal', 'targetRepsMin', 10,
                  'targetRepsMax', 12, 'restSeconds', 60))))),
          jsonb_build_object('id', gen_random_uuid(), 'kind', 'straight', 'exercises', jsonb_build_array(
            jsonb_build_object('id', gen_random_uuid(), 'exerciseId', v_ex_cardio, 'eachSide', false,
              'weightPerSide', false, 'sets', jsonb_build_array(
                jsonb_build_object('id', gen_random_uuid(), 'setType', 'normal', 'targetDurationS', 600,
                  'targetDistanceM', 1000, 'targetInclinePct', 3, 'restSeconds', 0)))))
        )));
      perform set_config('role', 'none', true);
      perform set_config('request.jwt.claims', '', true);
      v_created := v_created || ('workout "' || c_workout_name || '" on ' || v_day);
    end if;
  end loop;

  -- h + i. A meal plan with liquids from Dana's today to the Sunday of next week ---------------------------------------
  v_monday := v_today - (extract(isodow from v_today)::integer - 1);
  -- assign_meal_plan accepts a start from yesterday (server date) on, so earlier days of this week are left as they are.
  v_from := greatest(v_monday, current_date - 1);
  -- A leftover "Fixture · " plan (not the Shopping week one) is ignored below, so assigning may end it: from today on.
  if exists (select 1 from public.client_meal_plans a join public.meal_plans m on m.id = a.plan_id
    where a.workspace_id = v_ws and a.client_id = v_client and greatest(a.starts_on, a.ends_on) >= v_from
      and m.name like c_prefix || '%' and m.name <> c_plan_name) then
    v_from := greatest(v_from, v_today);
  end if;
  select min(d.day) into v_gap
  from (select g::date as day from generate_series(v_from, v_monday + 13, interval '1 day') g) d
  where not exists (select 1 from public.client_meal_plans a join public.meal_plans m on m.id = a.plan_id
    where a.workspace_id = v_ws and a.client_id = v_client and d.day between a.starts_on and a.ends_on
      and (m.name = c_plan_name or m.name not like c_prefix || '%'));
  if v_gap is not null and v_session is not null then
    -- assign_meal_plan ends every plan of Dana's still running on or after the start day: leave those alone.
    select min(a.starts_on) into v_blocker from public.client_meal_plans a join public.meal_plans m on m.id = a.plan_id
    where a.workspace_id = v_ws and a.client_id = v_client and a.ends_on >= v_gap and a.ends_on >= a.starts_on
      and (m.name = c_plan_name or m.name not like c_prefix || '%');
    if v_blocker is not null then
      v_created := v_created || ('meal plan NOT assigned: Dana has another meal plan from ' || v_blocker || ' (left as is)');
    else
      -- In its own block: if anything here fails (Dana paused, a food missing), the items above are still kept.
      begin
        v_mp_notes := '{}';
        perform set_config('request.jwt.claims',
          json_build_object('sub', v_coach, 'role', 'authenticated', 'session_id', v_session)::text, true);
        perform set_config('role', 'authenticated', true);
        select m.id into v_plan from public.meal_plans m
        where m.workspace_id = v_ws and m.name = c_plan_name and m.archived_at is null and m.current_version_id is not null
        order by m.created_at limit 1;
        if v_plan is null then
          -- Built-in reference foods (loaded by the usda_ref_foods migrations, the same ids on every project).
          select jsonb_object_agg(f.source_id, f.current_version_id) into v_fv from public.foods f
          where f.kind = 'ref' and f.deleted_at is null and f.current_version_id is not null
            and f.source_id in ('usda:2705385', 'usda:169098', 'usda:171413', 'usda:168878', 'usda:171477',
              'usda:175168', 'usda:170093');
          if coalesce((select count(*) from jsonb_object_keys(v_fv)), 0) < 7 then
            raise exception 'reference foods (milk, orange juice, olive oil, rice, chicken, salmon, potato) are missing';
          end if;
          -- The two coach recipes (name -> current version), made the way the coach web's recipe editor saves them.
          v_recipes := '{}';
          for v_spec in select value from jsonb_array_elements(jsonb_build_array(
              jsonb_build_object('name', c_recipe_name, 'prep_minutes', 10, 'cook_minutes', 20, 'ingredients', jsonb_build_array(
                jsonb_build_object('food_version_id', v_fv ->> 'usda:168878', 'serving_label', 'g', 'quantity', 150),
                jsonb_build_object('food_version_id', v_fv ->> 'usda:171477', 'serving_label', 'g', 'quantity', 120),
                jsonb_build_object('food_version_id', v_fv ->> 'usda:171413', 'serving_label', '1 tablespoon', 'quantity', 1))),
              jsonb_build_object('name', c_recipe2_name, 'prep_minutes', 10, 'cook_minutes', 25, 'ingredients', jsonb_build_array(
                jsonb_build_object('food_version_id', v_fv ->> 'usda:175168', 'serving_label', 'g', 'quantity', 150),
                jsonb_build_object('food_version_id', v_fv ->> 'usda:170093', 'serving_label', 'g', 'quantity', 200),
                jsonb_build_object('food_version_id', v_fv ->> 'usda:171413', 'serving_label', '1 tablespoon', 'quantity', 1)))))
          loop
            select r.current_version_id into v_recipe_ver from public.recipes r
            where r.workspace_id = v_ws and r.owner_role = 'coach' and r.name = v_spec ->> 'name' and r.deleted_at is null
              and r.current_version_id is not null
            order by r.created_at limit 1;
            if v_recipe_ver is null then
              v_recipe_ver := (public.save_recipe(
                jsonb_build_object('workspace_id', v_ws, 'name', v_spec ->> 'name', 'yield_servings', 1, 'how_to', c_note,
                  'prep_minutes', v_spec -> 'prep_minutes', 'cook_minutes', v_spec -> 'cook_minutes'),
                v_spec -> 'ingredients') ->> 'version_id')::uuid;
              v_mp_notes := v_mp_notes || ('recipe "' || (v_spec ->> 'name') || '"');
            end if;
            v_recipes := v_recipes || jsonb_build_object(v_spec ->> 'name', v_recipe_ver);
          end loop;
          -- The document the coach web's meal plan builder sends: one week, Mon-Sat the same slots, Sunday free.
          v_plan := (public.save_meal_plan(jsonb_build_object('workspace_id', v_ws, 'name', c_plan_name, 'note', c_note,
            'cycle_weeks', 1, 'items', (
              select jsonb_agg(jsonb_build_object('week', 1, 'day', d) || x.item order by d, x.ord)
              from generate_series(1, 6) d, (values
                (1, jsonb_build_object('slot', 'Breakfast', 'position', 0, 'kind', 'food',
                  'food_version_id', v_fv ->> 'usda:2705385', 'serving_label', '1 cup', 'quantity', 1)),
                (2, jsonb_build_object('slot', 'Breakfast', 'position', 1, 'kind', 'food',
                  'food_version_id', v_fv ->> 'usda:169098', 'serving_label', '1 cup', 'quantity', 1)),
                (3, jsonb_build_object('slot', 'Lunch', 'position', 0, 'alt_group', 0, 'kind', 'recipe',
                  'recipe_version_id', v_recipes ->> c_recipe_name, 'serving_label', '1 serving', 'quantity', 1)),
                (4, jsonb_build_object('slot', 'Lunch', 'position', 1, 'alt_group', 0, 'kind', 'recipe',
                  'recipe_version_id', v_recipes ->> c_recipe2_name, 'serving_label', '1 serving', 'quantity', 1)),
                (5, jsonb_build_object('slot', 'Dinner', 'position', 0, 'kind', 'recipe',
                  'recipe_version_id', v_recipes ->> c_recipe2_name, 'serving_label', '1 serving', 'quantity', 1)),
                (6, jsonb_build_object('slot', 'Snack', 'position', 0, 'kind', 'pick', 'name', 'Pick from recipe book',
                  'kcal', 300, 'protein', 15, 'carbs', 30, 'fat', 10))
              ) x(ord, item)))) ->> 'plan_id')::uuid;
          v_mp_notes := v_mp_notes || ('meal plan "' || c_plan_name || '"');
        end if;
        perform public.assign_meal_plan(v_plan, array[v_client], v_gap, 4);
        perform set_config('role', 'none', true);
        perform set_config('request.jwt.claims', '', true);
        v_created := v_created || v_mp_notes
          || ('meal plan "' || c_plan_name || '" assigned ' || v_gap || ' to ' || (v_gap + 27));
      exception when others then
        -- The block's writes and role switch are rolled back; the verify step reports the missing plan.
        v_created := v_created || ('meal plan NOT assigned: ' || sqlerrm);
      end;
    end if;
  end if;

  -- h. A swapped meal (Dana's own choice) on the fixture plan, from her today to the Sunday of next week ---------------
  if not exists (
    select 1 from public.client_meal_plan_choices c join public.client_meal_plans a on a.id = c.assignment_id
    where a.workspace_id = v_ws and a.client_id = v_client and c.kind = 'swap' and c.day between v_today and v_monday + 13
      and c.day between a.starts_on and a.ends_on
  ) then
    -- The first Mon-Sat with the fixture plan whose Dinner Dana (or her coach) has not changed: nothing is overwritten.
    select a.id, d.day, i.id into v_swap_a, v_swap_day, v_swap_item
    from public.client_meal_plans a
    join public.meal_plans m on m.id = a.plan_id and m.name = c_plan_name
    cross join lateral (select g::date as day from generate_series(greatest(v_today, a.starts_on),
      least(a.ends_on, v_monday + 13), interval '1 day') g) d
    join public.meal_plan_items i on i.version_id = a.version_id and i.week = 1
      and i.day = extract(isodow from d.day)::integer and i.slot = 'Lunch' and i.position = 0 and i.kind = 'recipe'
    where a.workspace_id = v_ws and a.client_id = v_client
      and exists (select 1 from public.meal_plan_items x where x.version_id = a.version_id and x.week = 1
        and x.day = i.day and x.slot = 'Dinner')
      and not exists (select 1 from public.client_meal_plan_choices c where c.assignment_id = a.id and c.day = d.day
        and c.slot = 'Dinner')
      and not exists (select 1 from public.client_meal_plan_days x where x.assignment_id = a.id and x.day = d.day
        and x.slot = 'Dinner')
    order by d.day limit 1;
    if v_swap_a is not null then
      begin
        perform set_config('request.jwt.claims', json_build_object('sub', v_client, 'role', 'authenticated')::text, true);
        perform set_config('role', 'authenticated', true);
        perform public.swap_planned_item(v_swap_a, v_swap_day, 'Dinner', v_swap_item);
        perform set_config('role', 'none', true);
        perform set_config('request.jwt.claims', '', true);
        v_created := v_created || ('Dana swapped Dinner on ' || v_swap_day || ' for "' || c_recipe_name || '"');
      exception when others then
        v_created := v_created || ('swap NOT added: ' || sqlerrm);
      end;
    end if;
  end if;

  -- f. A recipe of the client's own, with ingredients from the food database ------------------------------------------
  if not exists (
    select 1 from public.recipes r
    where r.workspace_id = v_ws and r.owner_id = v_client and r.owner_role = 'client' and r.name = c_client_recipe_name
      and r.deleted_at is null
  ) then
    select jsonb_agg(jsonb_build_object('food_version_id', x.current_version_id, 'serving_label', '100 g', 'quantity', x.q)) into v_vers
    from (
      select f.current_version_id, (array[1.5, 1, 0.5])[row_number() over (order by f.name)] as q
      from public.foods f
      join public.food_versions fv on fv.id = f.current_version_id
      where f.kind in ('usda', 'off') and f.deleted_at is null and fv.kcal > 0 and fv.protein_g >= 0
      order by f.name
      limit 3
    ) x;
    if v_vers is not null and jsonb_array_length(v_vers) >= 2 then
      perform set_config('request.jwt.claims', json_build_object('sub', v_client, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      perform public.save_recipe(
        jsonb_build_object('workspace_id', v_ws, 'name', c_client_recipe_name, 'yield_servings', 2,
          'how_to', 'Staging test fixture (scripts/staging-fixtures.sql). Mix and serve.'),
        v_vers);
      perform set_config('role', 'none', true);
      perform set_config('request.jwt.claims', '', true);
      v_created := v_created || ('recipe "' || c_client_recipe_name || '"');
    end if;
  end if;

  -- g. Scanned foods for the client (Saved > Foods), from foods already in the database (packaged ones first; staging may hold none) ----------------------
  -- Top up to two: a re-run restores the rows a Remove check took away (staging only).
  insert into public.scanned_foods (user_id, food_id)
  select v_client, f.id
  from public.foods f
  join public.food_versions fv on fv.id = f.current_version_id
  where f.kind in ('off', 'usda') and f.deleted_at is null and fv.kcal > 0
    and not exists (select 1 from public.scanned_foods sf where sf.user_id = v_client and sf.food_id = f.id)
  order by (f.kind = 'off') desc, f.name
  limit greatest(0, 2 - (select count(*) from public.scanned_foods sf2 where sf2.user_id = v_client))
  on conflict do nothing;
  if found then
    v_created := v_created || array['scanned foods'];
  end if;

  perform set_config('fixtures.created', array_to_string(v_created, '; '), true);
  perform set_config('fixtures.coach_session', (v_session is not null)::text, true);
end;
$fixtures$;

select
  coalesce(nullif(current_setting('fixtures.created', true), ''), 'nothing (all present)') as created,
  current_setting('fixtures.coach_session', true)::boolean as coach_session_live;
