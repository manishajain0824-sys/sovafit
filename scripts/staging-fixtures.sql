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
--   f. a meal plan on every day from Dana's today to the Sunday of next week (her current and next Mon-Sun week), so
--      the Shopping list always has a week to show
--   g. that plan is "Fixture · Shopping week": every day Milk (Breakfast), the coach recipe "Fixture · Olive oil rice
--      bowl" (rice, chicken, olive oil; Lunch) and Orange juice (Snack), so the list shows recipe cards and ml lines.
--      It is assigned (4 weeks) from the first day not covered by any of Dana's plans, never earlier than yesterday
--      (assign_meal_plan's limit). If another plan of Dana's runs on or after that day, nothing is assigned (assigning
--      would end that plan) and the verify step fails, saying so.
--
-- Marking: every row this file adds is recognisable. Named rows start with "Fixture · "; workouts also carry a note.
-- Metric values have no name or note column, so the ones added here are logged on the Fixture · Push-ups metric
-- (metric_key custom:<its id>). Nothing that is not a fixture is ever changed or deleted (no UPDATE, no DELETE here;
-- assign_meal_plan is only called when no other plan of Dana's runs on or after the start day, so it ends nothing).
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
  c_prefix constant text := 'Fixture · ';
  c_plan_name constant text := 'Fixture · Shopping week';
  c_recipe_name constant text := 'Fixture · Olive oil rice bowl';
  c_metric_name constant text := 'Fixture · Push-ups';
  c_workout_name constant text := 'Fixture · Squat + treadmill';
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

  -- f + g. A meal plan with liquids from Dana's today to the Sunday of next week ---------------------------------------
  v_monday := v_today - (extract(isodow from v_today)::integer - 1);
  -- assign_meal_plan accepts a start from yesterday (server date) on, so earlier days of this week are left as they are.
  v_from := greatest(v_monday, current_date - 1);
  select min(d.day) into v_gap
  from (select g::date as day from generate_series(v_from, v_monday + 13, interval '1 day') g) d
  where not exists (select 1 from public.client_meal_plans a
    where a.workspace_id = v_ws and a.client_id = v_client and d.day between a.starts_on and a.ends_on);
  if v_gap is not null and v_session is not null then
    -- assign_meal_plan ends every plan of Dana's still running on or after the start day: leave those alone.
    select min(a.starts_on) into v_blocker from public.client_meal_plans a
    where a.workspace_id = v_ws and a.client_id = v_client and a.ends_on >= v_gap and a.ends_on >= a.starts_on;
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
            and f.source_id in ('usda:2705385', 'usda:169098', 'usda:171413', 'usda:168878', 'usda:171477');
          if coalesce((select count(*) from jsonb_object_keys(v_fv)), 0) < 5 then
            raise exception 'reference foods (milk, orange juice, olive oil, rice, chicken) are missing';
          end if;
          select r.current_version_id into v_recipe_ver from public.recipes r
          where r.workspace_id = v_ws and r.owner_role = 'coach' and r.name = c_recipe_name and r.deleted_at is null
            and r.current_version_id is not null
          order by r.created_at limit 1;
          if v_recipe_ver is null then
            v_recipe_ver := (public.save_recipe(
              jsonb_build_object('workspace_id', v_ws, 'name', c_recipe_name, 'yield_servings', 1, 'how_to', c_note),
              jsonb_build_array(
                jsonb_build_object('food_version_id', v_fv ->> 'usda:168878', 'serving_label', 'g', 'quantity', 150),
                jsonb_build_object('food_version_id', v_fv ->> 'usda:171477', 'serving_label', 'g', 'quantity', 120),
                jsonb_build_object('food_version_id', v_fv ->> 'usda:171413', 'serving_label', '1 tablespoon', 'quantity', 1)
              )) ->> 'version_id')::uuid;
            v_mp_notes := v_mp_notes || ('recipe "' || c_recipe_name || '"');
          end if;
          -- The document the coach web's meal plan builder sends: one week, the same three items every day.
          v_plan := (public.save_meal_plan(jsonb_build_object('workspace_id', v_ws, 'name', c_plan_name, 'note', c_note,
            'cycle_weeks', 1, 'items', (
              select jsonb_agg(x.item order by x.day, x.slot)
              from (
                select d as day, 1 as slot, jsonb_build_object('week', 1, 'day', d, 'slot', 'Breakfast', 'position', 0,
                  'kind', 'food', 'food_version_id', v_fv ->> 'usda:2705385', 'serving_label', '1 cup', 'quantity', 1) as item
                from generate_series(1, 7) d
                union all
                select d, 2, jsonb_build_object('week', 1, 'day', d, 'slot', 'Lunch', 'position', 0,
                  'kind', 'recipe', 'recipe_version_id', v_recipe_ver, 'serving_label', '1 serving', 'quantity', 1)
                from generate_series(1, 7) d
                union all
                select d, 3, jsonb_build_object('week', 1, 'day', d, 'slot', 'Snack', 'position', 0,
                  'kind', 'food', 'food_version_id', v_fv ->> 'usda:169098', 'serving_label', '1 cup', 'quantity', 1)
                from generate_series(1, 7) d
              ) x))) ->> 'plan_id')::uuid;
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

  perform set_config('fixtures.created', array_to_string(v_created, '; '), true);
  perform set_config('fixtures.coach_session', (v_session is not null)::text, true);
end;
$fixtures$;

select
  coalesce(nullif(current_setting('fixtures.created', true), ''), 'nothing (all present)') as created,
  current_setting('fixtures.coach_session', true)::boolean as coach_session_live;
