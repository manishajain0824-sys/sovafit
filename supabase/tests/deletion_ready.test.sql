begin;
select plan(73);

-- Account deletion (Apple requires it in the app). The delete-account Edge Function removes the client's files
-- through the Storage API, then deletes the auth user; this file proves the database half: deleting the auth user
-- erases every row about the client, in every table, and nothing of anyone else.

-- ---------- Catalog guards: a new table or bucket must be thought about before it ships ----------

-- Every foreign key pointing at a user (auth.users), a profile or a membership, as table(columns)>target:action.
-- c = cascade (erased with the account), n = set null (the row belongs to someone else and stays).
-- A new table that references a user fails here: add it to this list AND seed it in "Everything goes" below.
select is(
  (select array_agg(k order by k) from (
    select format('%s(%s)>%s:%s', c.conrelid::regclass,
      (select string_agg(a.attname, ',' order by a.attnum) from pg_attribute a
       where a.attrelid = c.conrelid and a.attnum = any(c.conkey)),
      c.confrelid::regclass, c.confdeltype) as k
    from pg_constraint c
    where c.contype = 'f' and c.connamespace = 'public'::regnamespace
      and c.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass, 'public.workspace_members'::regclass)
  ) x),
  array[
    'admin_mfa_attempts(user_id)>auth.users:c', 'admin_secure_sessions(user_id)>auth.users:c',
    'admin_users(created_by)>auth.users:n', 'admin_users(user_id)>auth.users:c',
    'assessment_cycles(client_id)>auth.users:c', 'assessment_cycles(created_by)>auth.users:n',
    'assessments(client_id)>auth.users:c', 'assessments(coach_id)>auth.users:n',
    -- Sova access: goes with the coach; the admin who added it is only a note.
    'assistant_access(added_by)>auth.users:n', 'assistant_access(coach_id)>auth.users:c',
    -- A counted Sova call goes with the coach.
    'assistant_calls(coach_id)>auth.users:c',
    -- Two numbers for the coach's own chat list.
    'assistant_chat_notices(user_id)>auth.users:c',
    -- A coach's Sova uses and cost per day go with the coach.
    'assistant_coach_day(coach_id)>auth.users:c',
    -- A thumbs up or down on a Sova answer goes with the coach who gave it.
    'assistant_feedback(coach_id)>auth.users:c',
    -- A saved Sova chat goes with the coach who had it, and (through its links) with any client in it.
    'assistant_thread_clients(client_id)>auth.users:c', 'assistant_threads(user_id)>auth.users:c',
    'automation_runs(client_id)>auth.users:c', 'automation_settings(client_id)>auth.users:c', 'automation_settings(updated_by)>auth.users:n',
    'award_bonus_queue(client_id)>auth.users:c', 'awards(client_id)>auth.users:c',
    'billing_cancel_requests(requested_by)>auth.users:n', 'billing_checkout_attempts(created_by)>auth.users:n',
    -- The proof of what was agreed is kept like the payments, with the name at that time.
    'billing_renewal_consents(user_id)>auth.users:n',
    'body_measurements(client_id)>auth.users:c', 'body_measurements(entered_by)>auth.users:n',
    'body_metrics(client_id)>auth.users:c', 'body_metrics(edited_by)>auth.users:n',
    'body_metrics(entered_by)>auth.users:n',
    -- Broadcasts: the coach's own sends go with the coach; each recipient's link row goes with the client.
    'broadcast_messages(client_id)>auth.users:c', 'broadcasts(sender_id)>auth.users:c',
    'chat_reports(reporter_id)>auth.users:c', 'chat_reports(resolved_by)>auth.users:n',
    'chat_reports(target_author_id)>auth.users:c',
    'checkin_schedules(client_id)>auth.users:c', 'checkin_schedules(updated_by)>auth.users:n',
    'client_added_workouts(client_id)>auth.users:c', 'client_added_workouts(removed_by)>auth.users:n',
    'client_assistant_choices(client_id)>auth.users:c',
    'client_documents(client_id)>auth.users:c', 'client_documents(uploaded_by)>auth.users:n',
    'client_energy_settings(client_id)>auth.users:c', 'client_energy_settings(updated_by)>auth.users:n',
    'client_flags(client_id)>auth.users:c', 'client_flags(created_by)>auth.users:n',
    'client_food_notes(client_id)>auth.users:c',
    'client_form_answers(answered_by)>auth.users:n',
    'client_forms(client_id)>auth.users:c', 'client_forms(created_by)>auth.users:n',
    'client_goals(client_id)>auth.users:c',
    'client_insights(client_id)>auth.users:c', 'client_insights(updated_by)>auth.users:n',
    'client_invites(accepted_by)>auth.users:c', 'client_invites(created_by)>auth.users:n',
    'client_limitations(client_id)>auth.users:c',
    -- N4 meal plans: an assignment goes with the client; who made a plan or version, assigned or changed a day is cleared.
    'client_meal_plan_days(updated_by)>auth.users:n', 'client_meal_plans(assigned_by)>auth.users:n',
    'client_meal_plans(client_id)>auth.users:c',
    'client_metric_prefs(client_id)>auth.users:c', 'client_metric_prefs(updated_by)>auth.users:n',
    'client_notes(client_id)>auth.users:c', 'client_notes(created_by)>auth.users:n',
    'client_settings(user_id)>auth.users:c',
    'client_stats(client_id)>auth.users:c',
    'client_task_completions(client_id)>auth.users:c', 'client_task_completions(completed_by)>auth.users:n',
    'client_tasks(client_id)>auth.users:c', 'client_tasks(created_by)>auth.users:n',
    'client_weekly_drafts(client_id)>auth.users:c', 'client_weekly_drafts(edited_by)>auth.users:n',
    'client_weekly_drafts(sent_by)>auth.users:n',
    'closed_workspace_clients(user_id)>auth.users:c',
    'coach_home_prefs(coach_id)>auth.users:c',
    -- One recipe list: a Meal shared with picked clients; the share goes with the client, who shared it is cleared.
    'coach_meal_shares(client_id)>auth.users:c', 'coach_meal_shares(shared_by)>auth.users:n',
    'coach_meals(created_by)>auth.users:n',
    'coach_notifications(client_id)>auth.users:c', 'coach_notifications(recipient_id)>auth.users:c',
    -- Coach sign-in security: a coach's own rows; erased with the account (coach_signin_security.test.sql checks).
    'coach_passkeys(user_id)>auth.users:c', 'coach_recovery_codes(user_id)>auth.users:c', 'coach_secure_sessions(user_id)>auth.users:c',
    'coach_security(user_id)>auth.users:c', 'coach_security_events(user_id)>auth.users:c',
    -- An unfinished or finished self sign-up holds the email: erased with the account (trial_claims keeps only the
    -- normalised email, no user id, so one person can't collect a second trial).
    'coach_signups(user_id)>auth.users:c',
    'coach_trusted_devices(user_id)>auth.users:c',
    'coaching_presentations(created_by)>auth.users:n',
    'community_blocks(blocked_id)>auth.users:c', 'community_blocks(blocker_id)>auth.users:c',
    'community_comments(author_id)>profiles:c',
    'community_comments(mention_user_id)>profiles:n',
    'community_members(removed_by)>auth.users:n', 'community_members(workspace_id,user_id)>workspace_members:c',
    'community_notifications(actor_id)>auth.users:c', 'community_notifications(recipient_id)>auth.users:c',
    'community_posts(author_id)>profiles:c', 'community_posts(pinned_by)>auth.users:n',
    'community_reactions(user_id)>profiles:c', 'community_recipes(stopped_by)>auth.users:n',
    'community_reports(reporter_id)>auth.users:c', 'community_reports(resolved_by)>auth.users:n',
    'community_reports(target_author_id)>auth.users:c',
    'conversation_reads(user_id)>auth.users:c',
    'conversations(client_id)>auth.users:c',
    'corrective_exercises(created_by)>auth.users:n',
    'custom_metrics(client_id)>auth.users:c', 'custom_metrics(created_by)>auth.users:n',
    'exercise_favorites(coach_id)>auth.users:c',
    'exercises(created_by)>auth.users:n',
    'food_favourites(user_id)>auth.users:c', 'food_region_prefs(user_id)>auth.users:c',
    'food_versions(created_by)>auth.users:n', 'foods(owner_id)>auth.users:n',
    'form_pins(coach_id)>auth.users:c',
    'form_templates(created_by)>auth.users:n',
    -- Group chats: a client's membership, reads and messages go with them (or with their workspace membership);
    -- who created, added, removed or moderated is cleared.
    'group_chat_members(added_by)>auth.users:n', 'group_chat_members(removed_by)>auth.users:n',
    'group_chat_members(user_id)>auth.users:c', 'group_chat_members(workspace_id,user_id)>workspace_members:c',
    'group_chat_reads(user_id)>auth.users:c', 'group_chat_reads(workspace_id,user_id)>workspace_members:c',
    'group_chats(created_by)>auth.users:n',
    'group_message_reactions(user_id)>auth.users:c',
    'group_messages(deleted_by)>auth.users:n', 'group_messages(sender_id)>auth.users:c',
    'hidden_food_items(user_id)>auth.users:c',
    'meal_items(client_id)>auth.users:c', 'meal_plan_versions(created_by)>auth.users:n',
    'meal_plans(created_by)>auth.users:n', 'meals(client_id)>auth.users:c',
    'message_reactions(user_id)>auth.users:c',
    'messages(sender_id)>auth.users:c',
    'metric_layouts(client_id)>auth.users:c', 'metric_layouts(updated_by)>auth.users:n',
    'notification_prefs(user_id)>auth.users:c',
    'nutrition_calculations(client_id)>auth.users:c', 'nutrition_calculations(created_by)>auth.users:n',
    'nutrition_feedback_wording(client_id)>auth.users:c', 'nutrition_feedback_wording(updated_by)>auth.users:n',
    'nutrition_goal_changes(changed_by)>auth.users:n', 'nutrition_goal_changes(client_id)>auth.users:c',
    'nutrition_goal_changes(reviewed_by)>auth.users:n',
    'nutrition_targets(client_id)>auth.users:c', 'nutrition_targets(updated_by)>auth.users:n',
    'nutrition_temp_goals(client_id)>auth.users:c', 'nutrition_temp_goals(created_by)>auth.users:n',
    'nutrition_temp_goals(updated_by)>auth.users:n',
    'nutrition_week_plan_history(client_id)>auth.users:c', 'nutrition_week_plan_history(restored_by)>auth.users:n',
    'nutrition_week_plans(client_id)>auth.users:c', 'nutrition_week_plans(created_by)>auth.users:n',
    'nutrition_week_plans(updated_by)>auth.users:n',
    'past_clients(removed_by)>auth.users:n', 'past_clients(user_id)>auth.users:c',
    'paused_clients(user_id)>auth.users:c',
    'personal_records(client_id)>auth.users:c',
    'planned_swaps(client_id)>auth.users:c',
    'privacy_prefs(user_id)>auth.users:c',
    'profile_cards(user_id)>auth.users:c',
    'profiles(id)>auth.users:c',
    'program_assignments(client_id)>auth.users:c', 'program_assignments(created_by)>auth.users:n',
    'programs(created_by)>auth.users:n',
    'progress_photo_consents(client_id)>auth.users:c', 'progress_photo_consents(workspace_id,client_id)>workspace_members:c',
    'progress_photos(client_id)>auth.users:c',
    'push_devices(user_id)>auth.users:c',
    'push_outbox(user_id)>auth.users:c',
    -- N2 recipes: a share goes with the client; who shared/made a version and a recipe's owner are cleared (a client's
    -- own recipe is then hidden and emptied by recipes_owner_gone).
    'recipe_shares(client_id)>auth.users:c', 'recipe_shares(shared_by)>auth.users:n',
    'recipe_versions(created_by)>auth.users:n', 'recipes(owner_id)>auth.users:n',
    'recipes(saved_from_user_id)>auth.users:n',
    'scan_field_settings(updated_by)>auth.users:n', 'scanned_foods(user_id)>auth.users:c',
    -- Shopping lists: the client's own; erased with the account (items go with their list).
    'shopping_lists(client_id)>auth.users:c',
    'sticker_awards(client_id)>auth.users:c',
    'user_agreements(user_id)>auth.users:c',
    'user_food_servings(user_id)>auth.users:c',
    'workout_log_comments(author_id)>auth.users:n',
    'workout_logs(client_id)>auth.users:c', 'workout_logs(corrected_by)>auth.users:n',
    'workout_logs(logged_by)>auth.users:n', 'workout_logs(taken_over_from)>auth.users:n',
    'workouts(client_id)>auth.users:c', 'workouts(created_by)>auth.users:n',
    'workspace_members(user_id)>auth.users:c'
  ]::text[] collate "C",
  'every foreign key to a user is on the reviewed list (a new one must be added here and seeded below)');

select is(
  (select count(*)::int from pg_constraint c
   where c.contype = 'f' and c.confrelid = 'auth.users'::regclass and c.confdeltype not in ('c', 'n')),
  0, 'no foreign key to auth.users can block deleting an account (each is cascade or set null)');

-- User ids kept without a foreign key. The client_id copies on workout and log children go with their parent row;
-- the admin audit log is append-only and is kept on purpose (it records what support staff did).
-- billing_email_outbox.handled_by and billing_events.handled_by: the Sovafit admin who marked a billing row as handled,
-- kept like the audit log, which has the same id for the same press. Only admin_billing_mark_handled writes them, with the
-- caller's own id after the owner admin check: never the id of the coach or client the row is about.
select is(
  (select array_agg(c.table_name || '.' || c.column_name order by c.table_name || '.' || c.column_name collate "C")
   from information_schema.columns c
   join pg_tables t on t.schemaname = 'public' and t.tablename = c.table_name
   where c.table_schema = 'public' and c.udt_name = 'uuid'
     and c.column_name ~ '((^|_)(user|client|author|actor|sender|recipient|owner|admin|member|coach|blocker|blocked|reporter)_id|_by)$'
     and not exists (
       select 1 from pg_constraint k join pg_attribute a on a.attrelid = k.conrelid and a.attnum = any(k.conkey)
       where k.contype = 'f' and k.conrelid = to_regclass('public.' || quote_ident(c.table_name))
         and a.attname = c.column_name)),
  array[
    'admin_audit_log.admin_id', 'admin_audit_log.target_user_id',
    'billing_email_outbox.handled_by', 'billing_events.handled_by',
    'log_blocks.client_id', 'log_exercises.client_id', 'log_sets.client_id',
    'workout_blocks.client_id', 'workout_exercises.client_id', 'workout_log_comments.client_id',
    'workout_sets.client_id', 'workout_substitutes.client_id'
  ]::text[],
  'user id columns without a foreign key are on the reviewed list');

-- Every bucket is handled by storage_objects_for_user (client folders) or holds only coach library files
-- (exercise-override-photos: a coach's pictures of built-ins, listed by owner and with the workspace).
select is((select array_agg(id::text order by id::text collate "C") from storage.buckets),
  array['avatars', 'client-documents', 'coach-meal-photos', 'coaching-logos', 'community-images', 'exercise-images',
        'exercise-override-photos', 'group-chat-icons', 'group-chat-images', 'meal-photos', 'message-images', 'progress-photos',
        'recipe-photos', 'scan-attachments']::text[],
  'the bucket list is the reviewed one (a new bucket must be added to storage_objects_for_user)');

-- ---------- Grants ----------
select ok(has_function_privilege('service_role', 'public.storage_objects_for_user(uuid)', 'execute'),
  'the service role can list a user''s files');
select ok(not has_function_privilege('authenticated', 'public.storage_objects_for_user(uuid)', 'execute'),
  'signed-in users cannot list anyone''s files');
select ok(not has_function_privilege('anon', 'public.storage_objects_for_user(uuid)', 'execute'),
  'anon cannot list anyone''s files');
select ok(has_function_privilege('service_role', 'public.account_deletion_info(uuid)', 'execute'),
  'the service role can read the deletion summary');
select ok(not has_function_privilege('authenticated', 'public.account_deletion_info(uuid)', 'execute'),
  'signed-in users cannot read a deletion summary');
select ok(not has_function_privilege('anon', 'public.account_deletion_info(uuid)', 'execute'),
  'anon cannot read a deletion summary');

-- ---------- Seed: a coach, the client who leaves (Vic), a client who stays (Kay), and a second coach ----------
select tests.create_user('dr-coach@t.local', 'Luca Banks') as coach \gset
select tests.create_workspace('DR Coaching', :'coach') as ws \gset
select tests.create_user('dr-coach2@t.local', 'Other Coach') as coach2 \gset
select tests.create_workspace('DR Other', :'coach2') as ws2 \gset
select tests.create_user('dr-vic@t.local', 'Vic Leaves') as vic \gset
select tests.create_user('dr-kay@t.local', 'Kay Stays') as kay \gset
select tests.add_client(:'ws', :'vic');
select tests.add_client(:'ws', :'kay');
select id as comm from public.communities where workspace_id = :'ws' \gset

-- Vic was a client of the other coach earlier.
insert into public.past_clients (workspace_id, user_id, email, first_name, last_name, removed_by)
values (:'ws2', :'vic', 'dr-vic@t.local', 'Vic', 'Leaves', :'coach2');

-- Invites: the accepted one (with a plan item), and an older expired one to the same address.
select tests.create_invite(:'ws', 'dr-vic@t.local', 'Vic Leaves', :'coach', 'dr-vic-token') as inv \gset
update public.client_invites set accepted_at = now(), accepted_by = :'vic' where id = :'inv';
select tests.create_invite(:'ws', 'dr-vic@t.local', 'Vic Leaves', :'coach', 'dr-vic-old',
  now() - interval '1 day', now() - interval '15 days') as inv_old \gset
select tests.create_invite(:'ws', 'dr-kay@t.local', 'Kay Stays', :'coach', 'dr-kay-token') as inv_kay \gset
update public.client_invites set accepted_at = now(), accepted_by = :'kay' where id = :'inv_kay';

-- The coach's library: a program, a library workout, a custom exercise, a coach meal.
insert into public.programs (workspace_id, name, created_by) values (:'ws', 'DR Strength', :'coach') returning id as prog \gset
select tests.create_workout(:'ws', 'DR Library day') as lib_workout \gset
select tests.create_exercise(:'ws', 'DR Coach press') as coach_ex \gset
insert into public.exercise_favorites (coach_id, exercise_id) values (:'coach', :'coach_ex');
insert into public.form_pins (coach_id, workspace_id, template_id)
select :'coach', :'ws', t.id from public.form_templates t where t.workspace_id = :'ws' limit 1;
-- A pin under Vic's id too (a user column the delete must clear; written as the owner, whatever Vic's role).
insert into public.form_pins (coach_id, workspace_id, template_id)
select :'vic', :'ws', t.id from public.form_templates t where t.workspace_id = :'ws' limit 1;
-- A Home layout under Vic's id too (coach_home_prefs; written as the owner, whatever Vic's role).
insert into public.coach_home_prefs (coach_id, workspace_id) values (:'vic', :'ws');
-- A checkout attempt under Vic's id (billing_checkout_attempts.created_by; in real use only the owner starts one): the
-- attempt is the workspace's and stays, with the user cleared.
insert into public.billing_checkout_attempts (workspace_id, razorpay_subscription_id, tier_code, interval, market, created_by)
values (:'ws', 'dr_sub_vic', 'solo', 'month', 'usd', :'vic');
-- The same for a cancel request (billing_cancel_requests.requested_by).
insert into public.billing_cancel_requests (workspace_id, razorpay_subscription_id, source, requested_by)
values (:'ws', 'dr_sub_vic', 'owner', :'vic');
-- The same for a renewal consent (billing_renewal_consents.user_id), which also keeps the name.
insert into public.billing_consent_versions (id, sentence) values ('test-1', 'Test words only.');
insert into public.billing_renewal_consents (user_id, user_name, workspace_id, workspace_name, consent_version, tier_code,
  interval, amount_minor, currency, razorpay_subscription_id)
values (:'vic', 'Vic Leaves', :'ws', 'DR', 'test-1', 'solo', 'month', 2900, 'USD', 'dr_sub_vic');
insert into public.coach_meals (workspace_id, name, calories, created_by)
values (:'ws', 'DR Oats', 400, :'coach') returning id as coach_meal \gset
insert into public.coach_meal_shares (coach_meal_id, workspace_id, client_id, shared_by) values (:'coach_meal', :'ws', :'vic', :'coach');
insert into public.client_invite_plan_items (invite_id, workspace_id, program_id, start_on)
values (:'inv', :'ws', :'prog', current_date);

-- Vic's training: an assignment, an assigned workout, a finished log with a coach comment, awards and stats.
insert into public.program_assignments (workspace_id, client_id, program_id, program_name, weeks, start_date, created_by)
values (:'ws', :'vic', :'prog', 'DR Strength', 4, current_date, :'coach');
select tests.create_workout(:'ws', 'DR Vic day', :'vic', current_date) as vic_workout \gset
select tests.create_log(:'ws', :'vic', :'vic_workout') as vic_log \gset
insert into public.workout_log_comments (log_id, workspace_id, client_id, author_id, body)
values (:'vic_log', :'ws', :'vic', :'coach', 'Great work');
insert into public.awards (log_id, client_id, workspace_id, result) values (:'vic_log', :'vic', :'ws', '{}');
insert into public.sticker_awards (client_id, workspace_id, sticker_key, first_log_id) values (:'vic', :'ws', 'cat', :'vic_log');
select gen_random_uuid() as vic_pp \gset
insert into public.progress_photo_consents (workspace_id, client_id) values (:'ws', :'vic');
insert into public.progress_photos (id, workspace_id, client_id, angle, taken_at, taken_on, photo_path, thumb_path,
  photo_bytes, thumb_bytes, consented_at)
values (:'vic_pp', :'ws', :'vic', 'front', now(), (now() at time zone 'utc')::date,
  :'ws' || '/' || :'vic' || '/' || :'vic_pp' || '.webp', :'ws' || '/' || :'vic' || '/' || :'vic_pp' || '-thumb.webp',
  1, 1, now());
insert into public.award_bonus_queue (client_id, workspace_id, earned_log_id, kind, sticker_key, earned_at)
values (:'vic', :'ws', :'vic_log', 'landmark', 'petra', now());
insert into public.client_stats (client_id, workspace_id, workouts) values (:'vic', :'ws', 1);
insert into public.personal_records (client_id, workspace_id, exercise_id, kind, value_kg, achieved_at, log_id)
values (:'vic', :'ws', :'coach_ex', 'heaviest', 60, now(), :'vic_log');

-- Messages: both sides, with photos, and both read markers.
insert into public.conversations (workspace_id, client_id) values (:'ws', :'vic') returning id as conv \gset
insert into public.messages (conversation_id, workspace_id, sender_id, body, image_paths)
values (:'conv', :'ws', :'coach', 'Hi Vic', array[:'ws' || '/' || :'conv' || '/coach.webp']),
       (:'conv', :'ws', :'vic', 'Hi coach', array[:'ws' || '/' || :'conv' || '/vic.webp']);
insert into public.conversation_reads (conversation_id, user_id) values (:'conv', :'vic'), (:'conv', :'coach');

-- Body scans, documents, goal, limitations, coach notes.
select gen_random_uuid() as scan_file \gset
insert into public.body_measurements (workspace_id, client_id, measured_on, entered_by, source, attachment_path)
values (:'ws', :'vic', current_date, :'coach', 'coach', :'ws' || '/' || :'vic' || '/' || :'scan_file' || '.pdf')
returning id as scan \gset
insert into public.body_measurement_values (measurement_id, metric_key, value) values (:'scan', 'weight_kg', 80);
insert into public.body_metrics (workspace_id, client_id, metric_key, value, measured_on, source, entered_by_role, entered_by, external_id)
values (:'ws', :'vic', 'vo2_max', 40, current_date, 'manual', 'coach', :'coach', null),
       (:'ws', :'vic', 'waist_cm', 80, current_date, 'manual', 'client', :'vic', null),
       (:'ws', :'vic', 'weight_kg', 80, current_date, 'apple_health', 'client', :'vic', 'hk-vic-1');
-- Kay's value whose last-editor column holds Vic (a user column the delete must clear).
insert into public.body_metrics (workspace_id, client_id, metric_key, value, measured_on, source, entered_by_role, entered_by,
  edited_by, edited_by_role)
values (:'ws', :'kay', 'waist_cm', 70, current_date, 'manual', 'coach', :'coach', :'vic', 'coach');
-- The coach's bell line about Vic's typed waist value (coach_notifications: goes with Vic).
insert into public.coach_notifications (workspace_id, recipient_id, client_id, kind, metric_key, value, body_metric_id)
select :'ws', :'coach', :'vic', 'metric_logged', 'waist_cm', 80, b.id
from public.body_metrics b where b.client_id = :'vic' and b.metric_key = 'waist_cm';
-- Vic's coach-only insight and weekly draft (go with Vic); Kay's insight and sent draft last acted on under Vic's id
-- (user columns the delete must clear).
insert into public.client_insights (workspace_id, client_id, rule_key, category, sufficiency, period_key, period_start,
  period_end, title, summary, updated_by)
values (:'ws', :'vic', 'protein_under', 'nutrition', 'enough', 'current', current_date - 7, current_date - 1, 'Protein', 'Under.', :'coach'),
  (:'ws', :'kay', 'protein_under', 'nutrition', 'enough', 'current', current_date - 7, current_date - 1, 'Protein', 'Under.', :'vic');
insert into public.client_weekly_drafts (workspace_id, client_id, week_start, message, status, sent_at, sent_by, edited_at, edited_by)
values (:'ws', :'vic', date_trunc('week', current_date)::date, 'Hi', 'draft', null, null, null, null),
  (:'ws', :'kay', date_trunc('week', current_date)::date, 'Hi', 'sent', now(), :'vic', now(), :'vic');
-- Vic's own Metrics layout, and the coach's default last saved under Vic's id (a user column the delete must clear).
insert into public.metric_layouts (workspace_id, client_id, tile_order, updated_by) values (:'ws', :'vic', array['weight_kg'], :'coach'),
  (:'ws', null, array['waist_cm'], :'vic');
-- Vic's answer about the coach's assistant.
insert into public.client_assistant_choices (workspace_id, client_id, allowed) values (:'ws', :'vic', false);
-- A thumbs down on a Sova answer saved under Vic's id (goes with the account).
insert into public.assistant_feedback (workspace_id, coach_id, answer_kind, thumb, reason, question)
values (:'ws', :'vic', 'which', 'down', 'wrong_client', 'Which client?');
-- The coach's saved Sova chat about Vic (the link takes the chat with it).
insert into public.assistant_threads (id, workspace_id, user_id, title) values (gen_random_uuid(), :'ws', :'coach', 'How is Vic?') returning id as vic_chat \gset
insert into public.assistant_thread_clients (thread_id, client_id) values (:'vic_chat', :'vic');
insert into public.assistant_messages (thread_id, id, role, text) values (:'vic_chat', gen_random_uuid(), 'sova', 'Vic trained twice.');
-- Vic's own Metrics prefs, and another client's row last changed by Vic (a user column the delete must clear).
insert into public.client_metric_prefs (workspace_id, client_id, hidden, updated_by) values (:'ws', :'vic', array['vo2_max'], :'vic'),
  (:'ws', :'kay', '{}', :'vic');
-- The workspace's InBody field choice, last saved under Vic's id (a user column the delete must clear).
insert into public.scan_field_settings (workspace_id, fields, updated_by) values (:'ws', array['weight_kg'], :'vic');
-- Vic's own custom metric (client-made, one-client), and a coach's all-client metric whose creator column holds Vic.
insert into public.custom_metrics (workspace_id, client_id, name, min, max, created_by_role, created_by)
values (:'ws', :'vic', 'Vic hips', 1, 300, 'client', :'vic'), (:'ws', null, 'Shared hips', 1, 300, 'coach', :'vic');
select gen_random_uuid() as doc_file \gset
insert into public.client_documents (workspace_id, client_id, name, storage_path, content_type, size_bytes, uploaded_by)
values (:'ws', :'vic', 'InBody', :'ws' || '/' || :'vic' || '/' || :'doc_file' || '.pdf', 'application/pdf', 100, :'coach');
insert into public.client_goals (workspace_id, client_id, goal) values (:'ws', :'vic', 'Run 5k');
insert into public.client_limitations (workspace_id, client_id, body) values (:'ws', :'vic', 'Knee');
insert into public.client_flags (workspace_id, client_id, region, side, type, note, created_by) values (:'ws', :'vic', 'knee', 'L', 'pain', 'Knee', :'coach');
insert into public.client_food_notes (workspace_id, client_id, diet, cannot_eat_own) values (:'ws', :'vic', '{vegetarian}', '{Kiwi}');
insert into public.client_notes (workspace_id, client_id, body, created_by) values (:'ws', :'vic', 'Note', :'coach');
insert into public.client_settings (workspace_id, user_id, allow_workout_swap) values (:'ws', :'vic', true);
insert into public.planned_swaps (workout_id, workspace_id, client_id, source_kind, source_id, name)
values (:'vic_workout', :'ws', :'vic', 'coach', gen_random_uuid(), 'DR Swap');
insert into public.client_added_workouts (id, workspace_id, client_id, day, source_kind, name, removed_at, removed_by)
values (gen_random_uuid(), :'ws', :'vic', current_date + 2, 'blank', 'DR Added', null, null),
       (gen_random_uuid(), :'ws', :'vic', current_date + 3, 'blank', 'DR Removed', now(), :'vic');
insert into public.client_tasks (workspace_id, client_id, title, created_by) values (:'ws', :'vic', 'Task', :'coach') returning id as vic_task \gset
insert into public.client_task_completions (task_id, workspace_id, client_id) values (:'vic_task', :'ws', :'vic');
insert into public.client_forms (workspace_id, client_id, template_id)
values (:'ws', :'vic', (select id from public.form_templates where workspace_id = :'ws' limit 1)) returning id as vic_form \gset
insert into public.client_form_answers (form_id, question_id, value) values (:'vic_form', 'why', '{"text":"Kids"}');

-- A movement assessment with a rating and a number.
insert into public.assessment_cycles (workspace_id, client_id, number, created_by) values (:'ws', :'vic', 1, :'coach')
returning id as vic_cycle \gset
insert into public.assessments (workspace_id, client_id, cycle_id, slot, assessed_on, coach_id)
values (:'ws', :'vic', :'vic_cycle', 'initial', current_date, :'coach') returning id as vic_assessment \gset
insert into public.assessment_tests (workspace_id, assessment_id, position, definition_id)
values (:'ws', :'vic_assessment', 0, (select id from public.assessment_test_definitions where test_key = 'shoulder_mobility'))
returning id as vic_test \gset
insert into public.assessment_checkpoint_results (test_id, workspace_id, checkpoint_id, side, severity)
values (:'vic_test', :'ws', 'shm.shoulder_hike', 'L', 'slight');
insert into public.assessment_measure_results (test_id, workspace_id, measure_id, side, value, unit, higher_is_better)
values (:'vic_test', :'ws', 'shm.reach_gap', 'L', 14, 'cm', false);
-- Step 2: a muscle mark, a ticked check and a pick on it, and a corrective exercise the coach tagged.
insert into public.assessment_muscle_marks (assessment_id, workspace_id, muscle_id, side, status, review, sources)
values (:'vic_assessment', :'ws', 'upper_traps', 'L', 'over', 'confirmed', '{shm.shoulder_hike}');
insert into public.assessment_checks (assessment_id, workspace_id, check_id) values (:'vic_assessment', :'ws', 'upper_back_mobility');
insert into public.corrective_exercises (workspace_id, exercise_id, direction, created_by)
values (:'ws', (select id from public.exercises where workspace_id = :'ws' limit 1), 'over', :'coach') returning id as vic_corrective \gset
insert into public.assessment_exercise_picks (assessment_id, workspace_id, muscle_id, status, exercise_id, position)
values (:'vic_assessment', :'ws', 'upper_traps', 'over', (select exercise_id from public.corrective_exercises where id = :'vic_corrective'), 0);

-- Food: a meal from the coach's list, a photo meal, and targets.
insert into public.meals (workspace_id, client_id, eaten_on, name, calories, coach_meal_id)
values (:'ws', :'vic', current_date, 'DR Oats', 400, :'coach_meal');
insert into public.nutrition_targets (workspace_id, client_id, calories, updated_by) values (:'ws', :'vic', 2000, :'coach');
insert into public.nutrition_week_plan_history (workspace_id, client_id, effective_from, snapshot, restored_by, restored_at)
values (:'ws', :'vic', current_date, '{}'::jsonb, :'coach', now());

-- Push: a device, preferences and a sent notification.
insert into public.push_devices (token, user_id) values (repeat('a', 64), :'vic');
insert into public.notification_prefs (user_id) values (:'vic');
-- Privacy: Vic switched usage statistics off.
insert into public.privacy_prefs (user_id, share_usage) values (:'vic', false);
-- Food region (regional food search order), Vic's own.
insert into public.food_region_prefs (user_id, regions) values (:'vic', '{IN}');
-- A favourite food, Vic's own.
insert into public.foods (kind, source_id, name) values ('usda', 'dr-fav-1', 'Deletion favourite') returning id as dr_fav_food \gset
insert into public.food_favourites (user_id, food_id, serving_label, quantity) values (:'vic', :'dr_fav_food', '100 g', 1);
insert into public.scanned_foods (user_id, food_id) values (:'vic', :'dr_fav_food');
insert into public.hidden_food_items (user_id, kind, item_key) values (:'vic', 'saved_food', 'dr-hidden');
insert into public.user_agreements (user_id, kind, version, agreed_at, source) select :'vic', v.kind, v.version, now(), 'join' from public.agreement_versions v;
insert into public.user_food_servings (user_id, food_id, label, grams) values (:'vic', :'dr_fav_food', 'Packet (34 g)', 34);
-- A shopping list with an item, Vic's own.
insert into public.shopping_lists (workspace_id, client_id, kind, name) values (:'ws', :'vic', 'own', 'DR list') returning id as dr_sl \gset
insert into public.shopping_list_items (list_id, source, name, amount) values (:'dr_sl', 'own', 'DR bananas', '6');
insert into public.profile_cards (user_id, bio, shelf, show_shelf) values (:'vic', 'Leg day fan', array['cat'], true);
insert into public.push_outbox (user_id, workspace_id, type, group_key) values (:'vic', :'ws', 'message', 'dr-vic');
-- Recipes (N2): a coach recipe shared with Vic, and Vic's own recipe with steps, a photo and a version.
select gen_random_uuid() as dr_cr, gen_random_uuid() as dr_vr, gen_random_uuid() as dr_vrp \gset
insert into public.recipes (id, workspace_id, owner_id, owner_role, name, yield_servings)
values (:'dr_cr', :'ws', :'coach', 'coach', 'DR coach recipe', 2);
insert into public.recipe_shares (recipe_id, workspace_id, client_id, shared_by) values (:'dr_cr', :'ws', :'vic', :'coach');
insert into public.recipes (id, workspace_id, owner_id, owner_role, name, yield_servings, how_to, photo_path, photo_thumb_path,
  photo_width, photo_height)
values (:'dr_vr', :'ws', :'vic', 'client', 'DR Vic recipe', 1, 'Vic secret steps',
  :'ws' || '/' || :'dr_vr' || '-' || :'dr_vrp' || '.webp', :'ws' || '/' || :'dr_vr' || '-' || :'dr_vrp' || '-thumb.webp', 100, 100);
insert into public.recipe_versions (recipe_id, name, yield_servings, total_grams, grams_per_serving, kcal, protein_g, carbs_g,
  fat_g, fiber_g, sugar_g, sat_fat_g, sodium_mg, kcal_100g, protein_100g, carbs_100g, fat_100g, fiber_100g, sugar_100g,
  sat_fat_100g, sodium_100g, created_by)
values (:'dr_vr', 'DR Vic recipe', 1, 100, 100, 100, 1, 1, 1, 0, 0, 0, 0, 100, 1, 1, 1, 0, 0, 0, 0, :'vic');
-- Meal plans (N4): a plan and an (immutable) version made under Vic's id (user columns the delete must clear), Vic's
-- assignment with a per-day change under Vic's id, a meal logged from the plan, Vic's swap and the coach's bell line.
insert into public.meal_plans (workspace_id, name, cycle_weeks, created_by) values (:'ws', 'DR plan', 1, :'vic') returning id as dr_mp \gset
insert into public.meal_plan_versions (plan_id, workspace_id, cycle_weeks, created_by) values (:'dr_mp', :'ws', 1, :'vic')
returning id as dr_mpv \gset
insert into public.meal_plan_items (version_id, workspace_id, week, day, slot, position, kind, name, kcal, protein_g, carbs_g, fat_g)
values (:'dr_mpv', :'ws', 1, 1, 'Lunch', 0, 'quick', 'DR bowl', 500, 30, 50, 10) returning id as dr_mpi \gset
update public.meal_plans set current_version_id = :'dr_mpv' where id = :'dr_mp';
insert into public.client_meal_plans (workspace_id, client_id, plan_id, version_id, starts_on, ends_on, assigned_by)
values (:'ws', :'vic', :'dr_mp', :'dr_mpv', current_date, current_date + 6, :'coach') returning id as dr_cmp \gset
insert into public.client_meal_plan_days (assignment_id, workspace_id, day, slot, cleared, updated_by)
values (:'dr_cmp', :'ws', current_date, 'Dinner', true, :'vic');
insert into public.meals (workspace_id, client_id, eaten_on, name, calories, plan_item_id, plan_assignment_id)
values (:'ws', :'vic', current_date, 'DR bowl', 500, :'dr_mpi', :'dr_cmp') returning id as dr_pmeal \gset
insert into public.client_meal_plan_choices (assignment_id, workspace_id, day, slot, kind, plan_item_id, item)
values (:'dr_cmp', :'ws', current_date + 1, 'Lunch', 'swap', :'dr_mpi', jsonb_build_object('id', :'dr_mpi', 'kind', 'quick',
  'name', 'DR bowl', 'kcal', 500)) returning id as dr_choice \gset
insert into public.coach_notifications (workspace_id, recipient_id, client_id, kind, plan_choice_id, swap_name)
values (:'ws', :'coach', :'vic', 'meal_plan_swapped', :'dr_choice', 'Lunch: DR bowl');

-- Kay's own things, which must all survive.
select tests.create_log(:'ws', :'kay') as kay_log \gset
insert into public.conversations (workspace_id, client_id) values (:'ws', :'kay') returning id as kay_conv \gset
insert into public.messages (conversation_id, workspace_id, sender_id, body) values (:'kay_conv', :'ws', :'coach', 'Hi Kay');
insert into public.meals (workspace_id, client_id, eaten_on, calories) values (:'ws', :'kay', current_date, 300);
insert into public.body_measurements (workspace_id, client_id, measured_on, source) values (:'ws', :'kay', current_date, 'client');
insert into public.sticker_awards (client_id, workspace_id, sticker_key) values (:'kay', :'ws', 'cat');

-- Vic's recipe shared with the community (a live copy): it goes with the account.
insert into public.community_recipes (community_id, workspace_id, author_id, recipe_id, post_id, name, how_to,
  how_to_marks, categories, yield_servings, ingredients, numbers, source_updated_at, fingerprint)
values (:'comm', :'ws', :'vic', :'dr_vr', gen_random_uuid(), 'DR Vic recipe', 'Vic secret steps', '[]', '{}', 1, '[]',
  '{}', now(), 'x');

-- Community: a post each; Vic comments and reacts on Kay's post and Kay on Vic's; blocks and reports both ways;
-- a notification to Vic and one from Vic.
insert into public.community_posts (community_id, workspace_id, author_id, body, image_count)
values (:'comm', :'ws', :'vic', 'Vic post', 1) returning id as vic_post \gset
insert into public.community_post_images (post_id, workspace_id, position, path, thumb_path, width, height)
values (:'vic_post', :'ws', 0, :'ws' || '/' || :'vic' || '/' || :'vic_post' || '/a.webp',
  :'ws' || '/' || :'vic' || '/' || :'vic_post' || '/a-thumb.webp', 100, 100);
insert into public.community_posts (community_id, workspace_id, author_id, body)
values (:'comm', :'ws', :'kay', 'Kay post') returning id as kay_post \gset
insert into public.community_comments (post_id, community_id, workspace_id, author_id, body)
values (:'kay_post', :'comm', :'ws', :'vic', 'Nice from Vic'), (:'vic_post', :'comm', :'ws', :'kay', 'Nice from Kay');
insert into public.community_reactions (post_id, community_id, workspace_id, user_id, reaction)
values (:'kay_post', :'comm', :'ws', :'vic', 'heart'), (:'vic_post', :'comm', :'ws', :'kay', 'fire');
insert into public.community_blocks (workspace_id, blocker_id, blocked_id) values (:'ws', :'vic', :'kay'), (:'ws', :'kay', :'vic');
insert into public.community_reports (workspace_id, community_id, reporter_id, target_kind, post_id, target_author_id,
  target_body, reason)
values (:'ws', :'comm', :'vic', 'post', :'kay_post', :'kay', 'Kay post', 'spam'),
       (:'ws', :'comm', :'kay', 'post', :'vic_post', :'vic', 'Vic post', 'spam');
insert into public.community_notifications (workspace_id, community_id, recipient_id, kind, post_id, actor_id)
values (:'ws', :'comm', :'vic', 'comment', :'vic_post', :'kay'), (:'ws', :'comm', :'kay', 'comment', :'kay_post', :'vic');
insert into public.push_outbox (user_id, workspace_id, type, group_key, data)
values (:'kay', :'ws', 'community_activity', 'dr-kay-from-vic', jsonb_build_object('actorId', :'vic', 'actorName', 'Vic'));

-- Group chat: Vic and Kay in a group (Vic's id in every user column), a photo message each, read markers, reports
-- both ways, a report Vic resolved; broadcasts: the coach's to Vic and one under Vic's id.
insert into public.group_chats (workspace_id, name, created_by) values (:'ws', 'DR Group', :'vic') returning id as grp \gset
insert into public.group_chat_members (group_id, workspace_id, user_id, added_by, removed_by, removed_at)
values (:'grp', :'ws', :'vic', :'coach', null, null), (:'grp', :'ws', :'kay', :'vic', :'vic', null);
insert into public.group_chat_reads (group_id, workspace_id, user_id) values (:'grp', :'ws', :'vic'), (:'grp', :'ws', :'coach');
select gen_random_uuid() as vic_gfile \gset
select gen_random_uuid() as kay_gfile \gset
insert into public.group_messages (group_id, workspace_id, sender_id, body, image_paths)
values (:'grp', :'ws', :'vic', 'Vic in group', array[:'ws' || '/' || :'grp' || '/' || :'vic' || '/' || :'vic_gfile' || '.webp'])
returning id as vic_gmsg \gset
insert into public.group_messages (group_id, workspace_id, sender_id, body, image_paths, reply_to_id, deleted_at, deleted_by)
values (:'grp', :'ws', :'kay', 'Kay in group', array[:'ws' || '/' || :'grp' || '/' || :'kay' || '/' || :'kay_gfile' || '.webp'],
  :'vic_gmsg', now(), :'vic') returning id as kay_gmsg \gset
insert into public.chat_reports (workspace_id, group_id, group_message_id, reporter_id, target_author_id, target_body, reason,
  resolved_at, resolved_by, resolution)
values (:'ws', :'grp', :'kay_gmsg', :'vic', :'kay', 'Kay in group', 'spam', null, null, null),
       (:'ws', :'grp', :'vic_gmsg', :'kay', :'vic', 'Vic in group', 'spam', null, null, null),
       (:'ws', :'grp', null, :'kay', :'coach', 'Coach in group', 'other', now(), :'vic', 'kept');
insert into public.broadcasts (workspace_id, sender_id, body, audience, recipient_count, client_req_id)
values (:'ws', :'coach', 'Hello all', '{"all":true}', 1, gen_random_uuid()) returning id as bc \gset
insert into public.broadcast_messages (message_id, broadcast_id, workspace_id, client_id)
select m.id, :'bc', :'ws', :'vic' from public.messages m where m.conversation_id = :'conv' and m.body = 'Hi Vic';
insert into public.broadcasts (workspace_id, sender_id, body, audience, client_req_id)
values (:'ws', :'vic', 'Vic broadcast', '{"all":true}', gen_random_uuid());

-- Files. Some of Vic's were uploaded by the coach (owner = coach) and must still go.
insert into storage.objects (bucket_id, name, owner_id) values
  ('avatars', :'vic' || '/avatar.webp', :'vic'),
  ('client-documents', :'ws' || '/' || :'vic' || '/' || :'doc_file' || '.pdf', :'coach'),
  ('scan-attachments', :'ws' || '/' || :'vic' || '/' || :'scan_file' || '.pdf', :'coach'),
  ('meal-photos', :'ws' || '/' || :'vic' || '/m-1.webp', :'vic'),
  ('message-images', :'ws' || '/' || :'conv' || '/coach.webp', :'coach'),
  ('message-images', :'ws' || '/' || :'conv' || '/vic.webp', :'vic'),
  ('community-images', :'ws' || '/' || :'vic' || '/' || :'vic_post' || '/a.webp', :'vic'),
  ('progress-photos', :'ws' || '/' || :'vic' || '/' || :'vic_pp' || '.webp', :'vic'),
  ('recipe-photos', :'ws' || '/' || :'dr_vr' || '-' || :'dr_vrp' || '.webp', :'vic'),
  ('avatars', :'kay' || '/avatar.webp', :'kay'),
  ('meal-photos', :'ws' || '/' || :'kay' || '/m-2.webp', :'kay'),
  ('message-images', :'ws' || '/' || :'kay_conv' || '/coach.webp', :'coach'),
  ('group-chat-images', :'ws' || '/' || :'grp' || '/' || :'vic' || '/' || :'vic_gfile' || '.webp', :'vic'),
  ('group-chat-images', :'ws' || '/' || :'grp' || '/' || :'kay' || '/' || :'kay_gfile' || '.webp', :'kay'),
  ('avatars', :'coach' || '/avatar.webp', :'coach'),
  ('coach-meal-photos', :'ws' || '/' || :'coach_meal' || '-p.webp', :'coach'),
  ('exercise-images', 'dr/coach-press.webp', :'coach');

-- ---------- What the Edge Function reads before deleting ----------
select results_eq(
  format('select bucket_id, name from public.storage_objects_for_user(%L) order by 1, 2', :'vic'),
  format($$values ('avatars'::text, %L::text), ('client-documents', %L), ('community-images', %L), ('group-chat-images', %L),
    ('meal-photos', %L), ('message-images', %L), ('message-images', %L), ('progress-photos', %L), ('recipe-photos', %L),
    ('scan-attachments', %L)$$,
    :'vic' || '/avatar.webp',
    :'ws' || '/' || :'vic' || '/' || :'doc_file' || '.pdf',
    :'ws' || '/' || :'vic' || '/' || :'vic_post' || '/a.webp',
    :'ws' || '/' || :'grp' || '/' || :'vic' || '/' || :'vic_gfile' || '.webp',
    :'ws' || '/' || :'vic' || '/m-1.webp',
    :'ws' || '/' || :'conv' || '/coach.webp',
    :'ws' || '/' || :'conv' || '/vic.webp',
    :'ws' || '/' || :'vic' || '/' || :'vic_pp' || '.webp',
    :'ws' || '/' || :'dr_vr' || '-' || :'dr_vrp' || '.webp',
    :'ws' || '/' || :'vic' || '/' || :'scan_file' || '.pdf'),
  'Vic''s files are listed, including those the coach uploaded, and nothing of Kay''s or the coach''s');

select results_eq(
  format('select is_coach, client_name, coach_email, coach_first_name from public.account_deletion_info(%L)', :'vic'),
  $$values (false, 'Vic Leaves'::text, 'dr-coach@t.local'::text, 'Luca'::text)$$,
  'a client: not a coach, with their name and their coach''s email captured before the delete');
select results_eq(
  format('select is_coach from public.account_deletion_info(%L)', :'coach'),
  $$values (true)$$, 'a coach is flagged so the function refuses');

-- Counts to compare afterwards.
create temp table before_counts as
select
  (select count(*) from public.workspaces where id in (:'ws', :'ws2')) as workspaces,
  (select count(*) from public.workspace_members where user_id in (:'coach', :'coach2', :'kay')) as members,
  (select count(*) from public.profiles where id in (:'coach', :'coach2', :'kay')) as profiles,
  (select count(*) from public.programs where workspace_id = :'ws') as programs,
  (select count(*) from public.workouts where workspace_id = :'ws' and client_id is null) as library_workouts,
  (select count(*) from public.exercises where workspace_id = :'ws') as exercises,
  (select count(*) from public.exercise_favorites where coach_id = :'coach') as favorites,
  (select count(*) from public.form_pins where coach_id = :'coach') as form_pins,
  (select count(*) from public.coach_meals where workspace_id = :'ws') as coach_meals,
  (select count(*) from public.workout_logs where client_id = :'kay') as kay_logs,
  (select count(*) from public.log_sets where client_id = :'kay') as kay_sets,
  (select count(*) from public.messages where conversation_id = :'kay_conv') as kay_messages,
  (select count(*) from public.meals where client_id = :'kay') as kay_meals,
  (select count(*) from public.body_measurements where client_id = :'kay') as kay_scans,
  (select count(*) from public.sticker_awards where client_id = :'kay') as kay_stickers,
  (select count(*) from public.client_invites where accepted_by = :'kay') as kay_invites,
  (select count(*) from public.community_posts where author_id = :'kay') as kay_posts,
  (select count(*) from public.communities where workspace_id = :'ws') as communities;

-- ---------- The delete ----------
select lives_ok(format('delete from auth.users where id = %L', :'vic'), 'deleting Vic''s account succeeds');
select is((select row(deleted_at is not null, how_to, photo_path is null, owner_id is null)::text from public.recipes where id = :'dr_vr'),
  '(t,"",t,t)', 'Vic''s own recipe is hidden, its steps and photo cleared');
select is((select row(p.created_by is null, v.created_by is null)::text from public.meal_plans p
    join public.meal_plan_versions v on v.plan_id = p.id where p.id = :'dr_mp'),
  '(t,t)', 'the meal plan and its version stay, Vic''s id cleared (the version''s immutability allows only that)');
select is((select count(*)::int from public.recipes where id = :'dr_cr' and deleted_at is null)
  + (select count(*)::int from public.recipe_shares where recipe_id = :'dr_cr'), 1, 'the coach recipe stays; Vic''s share goes');
select is((select count(*)::int from public.coach_meals where id = :'coach_meal')
  + (select count(*)::int from public.coach_meal_shares where coach_meal_id = :'coach_meal'), 1, 'the coach Meal stays; Vic''s Meal share goes');

-- Every user column in public (with or without a foreign key), counted for Vic. Zero everywhere.
create function pg_temp.rows_for(p_user uuid) returns table (col text, n bigint)
language plpgsql as $$
declare
  r record;
begin
  for r in
    select distinct c.table_name::text as tbl, c.column_name::text as colname
    from information_schema.columns c
    join pg_tables t on t.schemaname = 'public' and t.tablename = c.table_name
    where c.table_schema = 'public' and c.udt_name = 'uuid' and c.table_name <> 'admin_audit_log'
      and (
        c.column_name ~ '((^|_)(user|client|author|actor|sender|recipient|owner|admin|member|coach|blocker|blocked|reporter)_id|_by)$'
        or exists (
          select 1 from pg_constraint k join pg_attribute a on a.attrelid = k.conrelid and a.attnum = any(k.conkey)
          where k.contype = 'f' and k.conrelid = to_regclass('public.' || quote_ident(c.table_name))
            and a.attname = c.column_name
            and k.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass)))
  loop
    col := r.tbl || '.' || r.colname;
    execute format('select count(*) from public.%I where %I = $1', r.tbl, r.colname) into n using p_user;
    return next;
  end loop;
end;
$$;

select ok((select count(*) from pg_temp.rows_for(:'vic')) >= 60, 'the scan covers every user column (60 or more)');
select is((select string_agg(col || '=' || n, ', ') from pg_temp.rows_for(:'vic') where n > 0), null,
  'no row anywhere still holds Vic''s id');

select is((select count(*)::int from public.client_invites where email = 'dr-vic@t.local'), 0,
  'every invite to Vic''s address is gone (accepted and expired)');
select is((select count(*)::int from public.past_clients where email = 'dr-vic@t.local'), 0,
  'the other coach''s past-client record of Vic is gone');
select is((select count(*)::int from public.client_invite_plan_items where invite_id = :'inv'), 0,
  'the plan items of Vic''s invite are gone');
select is((select count(*)::int from public.push_outbox where data ->> 'actorId' = :'vic'), 0,
  'notifications to others that name Vic are gone');
select is((select count(*)::int from public.community_reports where target_body in ('Vic post', 'Kay post')), 0,
  'reports Vic filed and reports about Vic''s posts are gone (they copy Vic''s words)');
select is((select count(*)::int from public.community_comments where body = 'Nice from Vic'), 0,
  'Vic''s comment on Kay''s post is gone');
select is((select count(*)::int from public.community_reactions where post_id = :'kay_post'), 0,
  'Vic''s reaction on Kay''s post is gone');
select is((select count(*)::int from public.assistant_threads where id = :'vic_chat') + (select count(*)::int from public.assistant_messages where thread_id = :'vic_chat'), 0,
  'the coach''s saved Sova chat about Vic is gone');
select is((select count(*)::int from public.community_posts where id = :'vic_post'), 0, 'Vic''s post is gone');
select is((select count(*)::int from public.community_post_images where post_id = :'vic_post'), 0,
  'Vic''s post photos rows are gone');
select is((select count(*)::int from public.messages where conversation_id = :'conv'), 0,
  'both sides of Vic''s message thread are gone');
select is((select count(*)::int from public.body_measurement_values where measurement_id = :'scan'), 0,
  'Vic''s body scan values are gone');
select is((select count(*)::int from public.workout_log_comments where log_id = :'vic_log'), 0,
  'the coach''s comment on Vic''s log is gone');
select is((select count(*)::int from public.workouts where id = :'vic_workout'), 0, 'Vic''s assigned workout is gone');
select is((select count(*)::int from public.meals where coach_meal_id = :'coach_meal'), 0,
  'Vic''s meal from the coach''s list is gone');
select is((select count(*)::int from public.client_notes where body = 'Note'), 0, 'the coach''s notes about Vic are gone');
select is((select count(*)::int from public.assessment_tests where id = :'vic_test')
  + (select count(*)::int from public.assessment_checkpoint_results where test_id = :'vic_test')
  + (select count(*)::int from public.assessment_measure_results where test_id = :'vic_test')
  + (select count(*)::int from public.assessment_muscle_marks where assessment_id = :'vic_assessment')
  + (select count(*)::int from public.assessment_checks where assessment_id = :'vic_assessment')
  + (select count(*)::int from public.assessment_exercise_picks where assessment_id = :'vic_assessment'), 0,
  'Vic''s assessment tests, ratings, numbers, muscle marks, checks and picks are gone');
select is((select count(*)::int from public.corrective_exercises where id = :'vic_corrective'), 1,
  'the coach''s corrective exercise stays');
select is((select count(*)::int from auth.identities where user_id = :'vic'), 0, 'Vic''s sign-in identity is gone');
select is((select count(*)::int from public.group_messages where id = :'vic_gmsg'), 0, 'Vic''s group message is gone');
select results_eq(format('select deleted_by, reply_to_id from public.group_messages where id = %L', :'kay_gmsg'),
  $$values (null::uuid, null::uuid)$$, 'Kay''s group message stays, with Vic''s id and the reply link cleared');
select is((select count(*)::int from public.group_chats where id = :'grp' and created_by is null), 1,
  'the group stays, its creator cleared');
select is((select count(*)::int from public.chat_reports where target_body in ('Vic in group', 'Kay in group')), 0,
  'group reports Vic filed and reports about Vic are gone (they copy Vic''s words)');
select is((select count(*)::int from public.chat_reports where target_body = 'Coach in group' and resolved_by is null), 1,
  'a report Vic resolved stays, resolver cleared');
select is((select count(*)::int from public.broadcast_messages where broadcast_id = :'bc'), 0,
  'the broadcast link to Vic''s message is gone');
select is((select count(*)::int from public.broadcasts where id = :'bc'), 1, 'the coach''s broadcast record stays');

-- ---------- Everyone else is untouched ----------
create temp table after_counts as
select
  (select count(*) from public.workspaces where id in (:'ws', :'ws2')) as workspaces,
  (select count(*) from public.workspace_members where user_id in (:'coach', :'coach2', :'kay')) as members,
  (select count(*) from public.profiles where id in (:'coach', :'coach2', :'kay')) as profiles,
  (select count(*) from public.programs where workspace_id = :'ws') as programs,
  (select count(*) from public.workouts where workspace_id = :'ws' and client_id is null) as library_workouts,
  (select count(*) from public.exercises where workspace_id = :'ws') as exercises,
  (select count(*) from public.exercise_favorites where coach_id = :'coach') as favorites,
  (select count(*) from public.form_pins where coach_id = :'coach') as form_pins,
  (select count(*) from public.coach_meals where workspace_id = :'ws') as coach_meals,
  (select count(*) from public.workout_logs where client_id = :'kay') as kay_logs,
  (select count(*) from public.log_sets where client_id = :'kay') as kay_sets,
  (select count(*) from public.messages where conversation_id = :'kay_conv') as kay_messages,
  (select count(*) from public.meals where client_id = :'kay') as kay_meals,
  (select count(*) from public.body_measurements where client_id = :'kay') as kay_scans,
  (select count(*) from public.sticker_awards where client_id = :'kay') as kay_stickers,
  (select count(*) from public.client_invites where accepted_by = :'kay') as kay_invites,
  (select count(*) from public.community_posts where author_id = :'kay') as kay_posts,
  (select count(*) from public.communities where workspace_id = :'ws') as communities;

select is((select workspaces from after_counts), (select workspaces from before_counts), 'both workspaces remain');
select is((select members from after_counts), (select members from before_counts), 'the coaches and Kay keep their memberships');
select is((select profiles from after_counts), (select profiles from before_counts), 'the coaches and Kay keep their profiles');
select is((select programs from after_counts), (select programs from before_counts), 'the coach keeps their programs');
select is((select library_workouts from after_counts), (select library_workouts from before_counts),
  'the coach keeps their library workouts');
select is((select exercises from after_counts), (select exercises from before_counts), 'the coach keeps their exercises');
select is((select favorites from after_counts), (select favorites from before_counts), 'the coach keeps their favourites');
select is((select form_pins from after_counts), (select form_pins from before_counts), 'the coach keeps their pinned forms');
select is((select form_pins from before_counts), 1::bigint, 'the coach''s pinned form was seeded');
select is((select coach_meals from after_counts), (select coach_meals from before_counts), 'the coach keeps their meal list');
select is((select created_by from public.billing_checkout_attempts where razorpay_subscription_id = 'dr_sub_vic'), null,
  'a checkout attempt stays with the workspace, its creator cleared');
select results_eq($$select status, requested_by from public.billing_cancel_requests where razorpay_subscription_id = 'dr_sub_vic'$$,
  $$values ('open', null::uuid)$$, 'a cancel request stays with the workspace, its requester cleared');
select results_eq(format($$select user_id, user_name, workspace_id = %L from public.billing_renewal_consents$$, :'ws'),
  $$values (null::uuid, 'Vic Leaves'::text, true)$$, 'a renewal consent stays, its user cleared and the name kept');
select is((select kay_logs from after_counts), (select kay_logs from before_counts), 'Kay keeps her logs');
select is((select kay_sets from after_counts), (select kay_sets from before_counts), 'Kay keeps her sets');
select is((select kay_messages from after_counts), (select kay_messages from before_counts), 'Kay keeps her messages');
select is((select kay_meals from after_counts), (select kay_meals from before_counts), 'Kay keeps her meals');
select is((select kay_scans from after_counts), (select kay_scans from before_counts), 'Kay keeps her body scans');
select is((select kay_stickers from after_counts), (select kay_stickers from before_counts), 'Kay keeps her stickers');
select is((select kay_invites from after_counts), (select kay_invites from before_counts), 'Kay keeps her invite record');
select is((select kay_posts from after_counts), (select kay_posts from before_counts), 'Kay keeps her community post');
select is((select communities from after_counts), (select communities from before_counts), 'the community remains');

-- ---------- Deleting a coach (dashboard or script) never takes the workspace's invites with them ----------
-- An invite belongs to the workspace: when the coach who sent it goes, it stays with created_by cleared.
select tests.create_user('dr-staff@t.local', 'Stan Staff') as stan \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws', :'stan', 'staff');
select tests.create_invite(:'ws', 'dr-kay2@t.local', 'Kay Two', :'stan', 'dr-stan-accepted') as stan_accepted \gset
update public.client_invites set accepted_at = now(), accepted_by = :'kay' where id = :'stan_accepted';
select tests.create_invite(:'ws', 'dr-new@t.local', 'New Client', :'stan', 'dr-stan-pending') as stan_pending \gset
insert into public.client_invite_plan_items (invite_id, workspace_id, program_id, start_on)
values (:'stan_pending', :'ws', :'prog', current_date);
select lives_ok(format('delete from auth.users where id = %L', :'stan'), 'deleting a staff coach succeeds');
select is((select count(*)::int from public.client_invites where id in (:'stan_accepted', :'stan_pending')), 2,
  'the invites the staff coach sent (accepted and pending) stay with the workspace');
select is((select count(*)::int from public.client_invites
           where id in (:'stan_accepted', :'stan_pending') and created_by is null), 2,
  'their sender is cleared');
select is((select count(*)::int from public.client_invite_plan_items where invite_id = :'stan_pending'), 1,
  'the pending invite keeps its plan');
select is((select accepted_by from public.client_invites where id = :'stan_accepted'), :'kay'::uuid,
  'Kay''s accepted invite still points at Kay');

select * from finish();
rollback;
