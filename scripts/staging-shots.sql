-- STAGING ONLY. Screenshot-only accounts for chats that capture phone screens (same data as the earlier demo accounts, but its own workspace): a fresh "Shots Coaching" workspace with a coach and two
-- clients who have programs, finished workouts and chats. Run it through scripts/staging-shots.sh, which refuses any
-- project but staging and fills in the password; never paste it into the production SQL editor.
--
-- Who (all looked up by email on every run; the shots password comes from STAGING_SHOTS_PASSWORD, never stored here):
--   coach   shot-coach@sovafit.app   Dana Mehta   (owner of the workspace "Shots Coaching")
--   client  shot-marco@sovafit.app   Marco Rossi
--   client  shot-priya@sovafit.app   Priya Shah
--
-- What it adds (only what is missing; safe to run any number of times; no UPDATE or DELETE of anything that is not a
-- shots row, and the only UPDATEs are on the shots workspace and its own billing/profile rows):
--   - the three accounts (auth.users + auth.identities as supabase/seed.sql does; the profile comes from the
--     on_auth_user_created trigger), the workspace (is_test = true, so billing and referrals ignore it), its billing
--     row (a trial, as signup_complete leaves it), a trial claim, and the two client invites accepted through
--     accept_invite_for (client membership, client_settings, community, billing seat)
--   - the program "Upper Superset" (2 weeks; one library workout with a straight block, a superset and a straight block;
--     slots on week 1 and 2, days 1 and 4), assigned to Marco starting on his today, so he has an unstarted workout today
--   - a finished "Full Body A" for Priya (yesterday) and for Marco (two days ago), each with a full log with sets
--   - a short chat between Dana and each client (5 messages each)
--
-- How rows are written: as the apps write them. Every coach write and client write below switches to the user's JWT
-- claims (request.jwt.claims + role authenticated), so RLS, column grants, defaults and triggers behave as for the real
-- user. The coach's writes need the database two-step (app_config.coach_db_two_step): Dana never signs in, so a short
-- coach_secure_sessions row is inserted as postgres (30 minutes, it expires on its own) and its id goes into the claims.
-- Inserted as postgres, with a reason each: auth.users / auth.identities (accounts cannot be made through RLS),
-- the workspace and its members, billing row, trial claim and client invites (what signup_complete / the invite email
-- do as security definer), and profile details.
--
-- The password: the first statement stores it in the transaction-local setting shots.password. scripts/staging-shots.sh
-- replaces the placeholder below with the password from the environment (SQL-quoted), so it is never in the repo.

select set_config('shots.password', '__SHOTS_PASSWORD__', true);

-- Switch to a user's identity (as the app would be), and back. Claims carry the coach's secure session when given.
create or replace function pg_temp.act_as(p_user uuid, p_session uuid default null) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', (json_build_object('sub', p_user, 'role', 'authenticated')::jsonb
    || case when p_session is null then '{}'::jsonb else jsonb_build_object('session_id', p_session) end)::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;
create or replace function pg_temp.act_postgres() returns void language plpgsql as $$
begin
  perform set_config('role', 'none', true);
  perform set_config('request.jwt.claims', '', true);
end;
$$;

-- A built-in exercise by external id (first that exists), else by name pattern.
create or replace function pg_temp.ex(p_ids text[], p_name text) returns uuid language plpgsql as $$
declare v uuid;
begin
  select e.id into v from public.exercises e
  where e.workspace_id is null and e.source = 'builtin' and e.external_id = any (p_ids)
  order by array_position(p_ids, e.external_id) limit 1;
  if v is null then
    select e.id into v from public.exercises e
    where e.workspace_id is null and e.source = 'builtin' and e.name ilike p_name order by e.name limit 1;
  end if;
  if v is null then
    raise exception 'staging-shots: built-in exercise % (%) is missing. Run the import-exercises seed first.', p_ids[1], p_name;
  end if;
  return v;
end;
$$;

-- One exercise of a workout document (what the coach web's builder sends): n sets of the given target.
create or replace function pg_temp.ex_doc(p_exercise uuid, p_sets int, p_reps_min int, p_reps_max int, p_kg numeric, p_secs int,
  p_rest int) returns jsonb language sql as $$
  select jsonb_build_object('id', gen_random_uuid(), 'exerciseId', p_exercise, 'eachSide', false, 'weightPerSide', false,
    'sets', (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', gen_random_uuid(), 'setType', 'normal',
      'targetRepsMin', p_reps_min, 'targetRepsMax', p_reps_max, 'targetWeightKg', p_kg, 'targetDurationS', p_secs,
      'restSeconds', p_rest))) from generate_series(1, p_sets)));
$$;
create or replace function pg_temp.block_doc(p_kind text, p_exercises jsonb[]) returns jsonb language sql as $$
  select jsonb_build_object('id', gen_random_uuid(), 'kind', p_kind, 'exercises', to_jsonb(p_exercises));
$$;

-- The finished log document for a planned workout (what the phone's logger saves): every set done, a few reps under
-- the target on the last set, one set every 3 minutes from p_start.
create or replace function pg_temp.log_doc(p_workout uuid, p_log uuid, p_start timestamptz) returns jsonb language plpgsql as $$
declare
  b record; e record; s record;
  v_blocks jsonb := '[]'; v_exs jsonb; v_sets jsonb; v_n int := 0; v_last int; v_reps int;
  v_end timestamptz := p_start;
begin
  for b in select * from public.workout_blocks where workout_id = p_workout order by position loop
    v_exs := '[]';
    for e in
      select we.*, ex.name as ex_name, coalesce(we.tracking_type, ex.tracking_type_v2, ex.tracking_type)::text as tt
      from public.workout_exercises we join public.exercises ex on ex.id = we.exercise_id
      where we.block_id = b.id order by we.position
    loop
      v_sets := '[]';
      select count(*) into v_last from public.workout_sets where workout_exercise_id = e.id;
      for s in select * from public.workout_sets where workout_exercise_id = e.id order by position loop
        v_n := v_n + 1;
        v_end := p_start + make_interval(mins => 3 * v_n);
        v_reps := case when s.target_reps_max is null then null
          else s.target_reps_max - (case when s.position = v_last - 1 then 1 else 0 end) end;
        v_sets := v_sets || jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'setType', s.set_type,
          'target', jsonb_build_object('repsMin', s.target_reps_min, 'repsMax', s.target_reps_max,
            'weightKg', s.target_weight_kg, 'durationS', s.target_duration_s, 'distanceM', s.target_distance_m,
            'toFailure', coalesce(s.to_failure, false), 'restSeconds', s.rest_seconds),
          'actualReps', v_reps, 'actualWeightKg', s.target_weight_kg, 'actualDurationS', s.target_duration_s,
          'actualDistanceM', s.target_distance_m, 'completedAt', v_end));
      end loop;
      v_exs := v_exs || jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'exerciseId', e.exercise_id,
        'exerciseName', e.ex_name, 'trackingType', e.tt, 'plannedWorkoutExerciseId', e.id,
        'swappedFromExerciseId', null, 'note', null, 'sets', v_sets));
    end loop;
    v_blocks := v_blocks || jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'kind', b.kind,
      'exercises', v_exs));
  end loop;
  return jsonb_build_object('id', p_log, 'workoutId', p_workout, 'name', (select name from public.workouts where id = p_workout),
    'status', 'completed', 'startedAt', p_start, 'finishedAt', v_end + interval '1 minute',
    'lastActivityAt', v_end, 'autoFinished', false, 'revision', 1, 'notes', null, 'blocks', v_blocks);
end;
$$;

do $shots$
declare
  c_password text := current_setting('shots.password');
  c_ws_name constant text := 'Shots Coaching';
  c_zone constant text := 'Asia/Kolkata';
  c_instance constant uuid := '00000000-0000-0000-0000-000000000000';
  v_coach uuid; v_marco uuid; v_priya uuid;
  v_ws uuid; v_session uuid; v_inv uuid; v_res text;
  v_prog uuid; v_lib uuid; v_asg uuid; v_slot uuid;
  v_today_m date; v_today_p date;
  v_w uuid; v_log uuid; v_conv uuid;
  v_ex_bench uuid; v_ex_row uuid; v_ex_curl uuid; v_ex_ext uuid; v_ex_fly uuid; v_ex_squat uuid; v_ex_rdl uuid;
  v_ex_pull uuid; v_ex_plank uuid;
  v_created text[] := '{}';
  v_who record;
  v_client uuid; v_day date; v_hour int;
  v_i int;
  v_msgs text[];
  v_msg uuid;
begin
  if length(c_password) < 8 or left(c_password, 6) = '__SHOTS' then
    raise exception 'staging-shots: the shots password is missing or too short (scripts/staging-shots.local.json).';
  end if;

  -- 1. Accounts (as postgres: auth.users cannot be written through RLS) ---------------------------------------------
  for v_who in
    select * from (values
      ('shot-coach@sovafit.app', 'Dana', 'Mehta'),
      ('shot-marco@sovafit.app', 'Marco', 'Rossi'),
      ('shot-priya@sovafit.app', 'Priya', 'Shah')
    ) as t(email, first_name, last_name)
  loop
    if not exists (select 1 from auth.users u where u.email = v_who.email) then
      insert into auth.users (
        instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
        raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
        confirmation_token, recovery_token, email_change_token_new, email_change
      ) values (
        c_instance, gen_random_uuid(), 'authenticated', 'authenticated',
        v_who.email, extensions.crypt(c_password, extensions.gen_salt('bf')), now(),
        '{"provider":"email","providers":["email"]}',
        jsonb_build_object('first_name', v_who.first_name, 'last_name', v_who.last_name, 'email_verified', true),
        now(), now(), '', '', '', ''
      );
      insert into auth.identities (id, provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
      select gen_random_uuid(), u.id::text, u.id,
        jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true), 'email', now(), now(), now()
      from auth.users u where u.email = v_who.email;
      v_created := v_created || ('account ' || v_who.email);
    else
      -- Re-runs set the three shot-* accounts back to the password in the local fixture file (shot-* rows only).
      update auth.users u set encrypted_password = extensions.crypt(c_password, extensions.gen_salt('bf')), updated_at = now()
      where u.email = v_who.email;
    end if;
  end loop;
  select id into v_coach from auth.users where email = 'shot-coach@sovafit.app';
  select id into v_marco from auth.users where email = 'shot-marco@sovafit.app';
  select id into v_priya from auth.users where email = 'shot-priya@sovafit.app';

  -- The profile row comes from the on_auth_user_created trigger; only fill the time zone when it is empty
  -- (demo rows only). "Today" for the app, the push jobs and this script is public.client_today.
  update public.profiles set time_zone = c_zone where id in (v_coach, v_marco, v_priya) and time_zone is null;

  -- 2. Workspace: what signup_complete does (as postgres, it is security definer) --------------------------------------
  select m.workspace_id into v_ws from public.workspace_members m
  join public.workspaces w on w.id = m.workspace_id and w.name = c_ws_name
  where m.user_id = v_coach and m.role = 'owner';
  if v_ws is null then
    if exists (select 1 from public.workspace_members m where m.user_id = v_coach) then
      raise exception 'staging-shots: shot-coach@sovafit.app is already a member of another workspace.';
    end if;
    insert into public.workspaces (name, is_test) values (c_ws_name, true) returning id into v_ws;
    insert into public.workspace_members (workspace_id, user_id, role) values (v_ws, v_coach, 'owner');
    insert into public.trial_claims (normalised_email, business_key, workspace_id)
    values ('shotcoach@sovafit.app', private.business_key(c_ws_name) || '/shots', v_ws)
    on conflict do nothing;
    -- The billing row comes from the workspaces trigger; this makes it the 30-day trial, as signup_complete does.
    update public.workspace_billing b
    set market = 'inr', status = 'trialing', tier_code = 'free', price_book = 1, trial_ends_at = now() + interval '30 days',
        signup_ip_country = 'IN', timezone = c_zone
    where b.workspace_id = v_ws;
    v_created := v_created || 'workspace "Shots Coaching" (is_test)'::text;
  end if;
  -- Keep the shots workspace out of billing and referrals even if an earlier run left it unmarked (demo row only).
  update public.workspaces set is_test = true where id = v_ws and not is_test;

  -- 3. Clients: an invite, accepted the way the invite link does (accept_invite_for is security definer) -------------
  foreach v_client in array array[v_marco, v_priya] loop
    if not exists (select 1 from public.workspace_members m where m.workspace_id = v_ws and m.user_id = v_client) then
      insert into public.client_invites (workspace_id, email, token_hash, expires_at, created_by, first_name, last_name)
      select v_ws, u.email, encode(extensions.digest(gen_random_uuid()::text, 'sha256'), 'hex'), now() + interval '7 days',
        v_coach, p.first_name, p.last_name
      from auth.users u join public.profiles p on p.id = u.id where u.id = v_client
      returning id into v_inv;
      v_res := public.accept_invite_for(v_inv, v_client);
      if v_res <> 'ok' then
        raise exception 'staging-shots: accepting the invite for % failed: %', v_client, v_res;
      end if;
      v_created := v_created || ('client ' || v_client);
    end if;
  end loop;

  -- 4. A coach secure session (Dana never signs in; see the header) --------------------------------------------------
  select s.session_id into v_session from public.coach_secure_sessions s
  where s.user_id = v_coach and s.expires_at > now() + interval '10 minutes' limit 1;
  if v_session is null then
    insert into public.coach_secure_sessions (session_id, user_id, via, auth_at, expires_at)
    values (gen_random_uuid(), v_coach, 'verified', now(), now() + interval '30 minutes')
    returning session_id into v_session;
  end if;

  v_today_m := public.client_today(v_marco, v_ws);
  v_today_p := public.client_today(v_priya, v_ws);

  v_ex_bench := pg_temp.ex(array['Barbell_Bench_Press_-_Medium_Grip', 'marketing_bench_press'], 'Barbell Bench Press%');
  v_ex_row := pg_temp.ex(array['Pullups', 'Bent_Over_Barbell_Row'], 'Pullups');
  v_ex_curl := pg_temp.ex(array['Dumbbell_Bicep_Curl'], 'Dumbbell Bicep Curl');
  v_ex_ext := pg_temp.ex(array['Dumbbell_Skull_Crusher', 'Triceps_Pushdown'], '%Skull Crusher%');
  v_ex_fly := pg_temp.ex(array['Cable_Crossover'], 'Cable Crossover');
  v_ex_squat := pg_temp.ex(array['Barbell_Squat'], 'Barbell Squat');
  v_ex_rdl := pg_temp.ex(array['caltracker:dumbbell-romanian-deadlift', 'Romanian_Deadlift'], '%Romanian Deadlift%');
  v_ex_pull := pg_temp.ex(array['Pullups'], 'Pullups');
  v_ex_plank := pg_temp.ex(array['Plank'], 'Plank');

  -- 5. Program "Upper Superset": library workout, program, slots, assignment (as Dana, like the coach web) -------------
  select w.id into v_lib from public.workouts w
  where w.workspace_id = v_ws and w.client_id is null and w.name = 'Upper Superset';
  if v_lib is null then
    perform pg_temp.act_as(v_coach, v_session);
    v_lib := public.save_workout(v_ws, jsonb_build_object('id', gen_random_uuid(), 'name', 'Upper Superset',
      'notes', 'Press, then a biceps and triceps superset, then a finisher.',
      'blocks', jsonb_build_array(
        pg_temp.block_doc('straight', array[pg_temp.ex_doc(v_ex_bench, 4, 6, 8, 60, null, 120)]),
        pg_temp.block_doc('superset', array[pg_temp.ex_doc(v_ex_curl, 3, 10, 12, 12, null, 0),
                                            pg_temp.ex_doc(v_ex_ext, 3, 10, 12, 15, null, 60)]),
        pg_temp.block_doc('straight', array[pg_temp.ex_doc(v_ex_fly, 3, 12, 15, 15, null, 60)]))));
    perform pg_temp.act_postgres();
    v_created := v_created || 'library workout "Upper Superset"'::text;
  end if;

  select p.id into v_prog from public.programs p where p.workspace_id = v_ws and p.name = 'Upper Superset';
  if v_prog is null then
    perform pg_temp.act_as(v_coach, v_session);
    insert into public.programs (workspace_id, name, description, weeks)
    values (v_ws, 'Upper Superset', 'Upper-body strength with a biceps and triceps superset.', 2)
    returning id into v_prog;
    insert into public.program_workouts (program_id, week, day, position, workout_id)
    select v_prog, wk, d, 0, v_lib from generate_series(1, 2) wk, (values (1), (4)) as t(d);
    perform pg_temp.act_postgres();
    v_created := v_created || 'program "Upper Superset"'::text;
  end if;

  if not exists (select 1 from public.program_assignments a
    where a.workspace_id = v_ws and a.client_id = v_marco and a.program_id = v_prog and a.cancelled_on is null) then
    perform pg_temp.act_as(v_coach, v_session);
    perform public.assign_program(gen_random_uuid(), v_prog, v_marco, v_today_m);
    perform pg_temp.act_postgres();
    v_created := v_created || ('program assigned to Marco from ' || v_today_m);
  end if;

  -- 6. A finished "Full Body A" for each client: planned by Dana on the day, logged by the client -------------------
  for v_who in select * from (values (v_priya, v_today_p - 1, 18), (v_marco, v_today_m - 2, 7)) as t(client, day, hour) loop
    select w.id into v_w from public.workouts w
    where w.workspace_id = v_ws and w.client_id = v_who.client and w.name = 'Full Body A' and w.scheduled_on = v_who.day;
    if v_w is null then
      perform pg_temp.act_as(v_coach, v_session);
      v_w := public.create_client_workout(v_ws, v_who.client, v_who.day, jsonb_build_object(
        'id', gen_random_uuid(), 'name', 'Full Body A', 'notes', 'Squat, press, pull, hinge, core.',
        'blocks', jsonb_build_array(
          pg_temp.block_doc('straight', array[pg_temp.ex_doc(v_ex_squat, 3, 8, 10, 50, null, 90)]),
          pg_temp.block_doc('straight', array[pg_temp.ex_doc(v_ex_bench, 3, 8, 10, 40, null, 90)]),
          pg_temp.block_doc('straight', array[pg_temp.ex_doc(v_ex_pull, 3, 6, 8, 0, null, 90)]),
          pg_temp.block_doc('straight', array[pg_temp.ex_doc(v_ex_rdl, 3, 10, 12, 20, null, 60)]),
          pg_temp.block_doc('straight', array[pg_temp.ex_doc(v_ex_plank, 2, null, null, null, 45, 30)]))));
      perform pg_temp.act_postgres();
      v_created := v_created || ('workout "Full Body A" for ' || v_who.client || ' on ' || v_who.day);
    end if;
    if not exists (select 1 from public.workout_logs l where l.workout_id = v_w and l.status = 'completed') then
      perform pg_temp.act_as(v_who.client);
      perform public.save_workout_log(pg_temp.log_doc(v_w, gen_random_uuid(),
        (v_who.day + make_time(v_who.hour, 0, 0)) at time zone c_zone));
      perform pg_temp.act_postgres();
      v_created := v_created || ('finished log of "Full Body A" for ' || v_who.client);
    end if;
  end loop;

  -- 7. Chat: Dana and each client, 5 messages (the conversation comes from get_or_create_conversation) ---------------
  for v_who in select * from (values
    (v_marco, v_today_m, 'Marco'), (v_priya, v_today_p, 'Priya')) as t(client, today, first_name)
  loop
    perform pg_temp.act_as(v_coach, v_session);
    v_conv := public.get_or_create_conversation(v_who.client);
    perform pg_temp.act_postgres();
    if not exists (select 1 from public.messages m where m.conversation_id = v_conv) then
      v_msgs := case when v_who.first_name = 'Marco' then array[
          'c|Hi Marco, your new program is in. Upper Superset starts today. The biceps and triceps pair is back to back, no rest between them.',
          'm|Thanks Dana! Quick question: how heavy should the curls feel?',
          'c|Leave one or two reps in the tank. If the last set feels easy, add 2 kg next week.',
          'm|Got it. Full Body A on Tuesday felt great, by the way.',
          'c|Nice work. Your squat is moving well. Keep it up.']
        else array[
          'c|Hi Priya, great session yesterday. Full Body A looks solid.',
          'p|Thank you! The last set of squats was tough but I got there.',
          'c|That is exactly where we want it. Same weights next time, one more rep on the press.',
          'p|Will do. Can I swap the plank for something else if my wrist hurts?',
          'c|Yes, use the side plank on your forearms. Tell me how it goes.'] end;
      for v_i in 1 .. array_length(v_msgs, 1) loop
        if split_part(v_msgs[v_i], '|', 1) = 'c' then
          perform pg_temp.act_as(v_coach, v_session);
        else
          perform pg_temp.act_as(v_who.client);
        end if;
        -- Sent as the user (RLS; sender_id defaults to the signed-in user; triggers). created_at is not a column the app may set, so the thread is
        -- spread over the last 2 hours afterwards, as postgres, on the message just inserted (a shots row).
        v_msg := gen_random_uuid();
        insert into public.messages (client_msg_id, conversation_id, body) values (v_msg, v_conv, substr(v_msgs[v_i], 3));
        perform pg_temp.act_postgres();
        update public.messages set created_at = now() - make_interval(mins => (6 - v_i) * 20) where conversation_id = v_conv and client_msg_id = v_msg;
        perform pg_temp.act_postgres();
      end loop;
      update public.conversations set last_message_at = (select max(created_at) from public.messages where conversation_id = v_conv)
      where id = v_conv;
      v_created := v_created || ('5 chat messages with ' || v_who.first_name);
    end if;
  end loop;

  perform set_config('shots.created', array_to_string(v_created, '; '), true);
end;
$shots$;

select coalesce(nullif(current_setting('shots.created', true), ''), 'nothing (all present)') as created;
