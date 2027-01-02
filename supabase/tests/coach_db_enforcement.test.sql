begin;
select plan(103);

-- Coach two-step enforced by the database (20261121010000_coach_db_enforcement.sql). A coach's session reaches the
-- data of the workspaces they coach only while the coach website has vouched for it in coach_secure_sessions; a
-- password-only session gets nothing through PostgREST, RPCs or Storage. Clients, the service role and admins are
-- unaffected. tests.act_as (00_helpers.sql) vouches for its session; this file builds its own sessions instead.

-- ---------- Catalog guards ----------

select is(
  (select array_agg(t.relname::text order by t.relname::text collate "C")
   from pg_class t join pg_namespace n on n.oid = t.relnamespace
   where n.nspname = 'public' and t.relkind = 'r'
     and exists (select 1 from pg_attribute a where a.attrelid = t.oid and a.attname = 'workspace_id' and not a.attisdropped)
     and exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = t.relname)
     and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = t.relname
       and p.policyname = 'coach_two_step' and p.permissive = 'RESTRICTIVE')),
  null,
  'every table with a workspace_id and a policy has the restrictive coach_two_step policy');

select ok(exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'profiles'
  and policyname = 'coach_two_step' and permissive = 'RESTRICTIVE'), 'profiles has the restrictive policy');
select ok(exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'workspace_members'
  and policyname = 'coach_two_step' and permissive = 'RESTRICTIVE'), 'workspace_members has the restrictive policy');
select ok(exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects'
  and policyname = 'coach_two_step' and permissive = 'RESTRICTIVE'), 'storage.objects has the restrictive policy');
select ok(not has_table_privilege('authenticated', 'public.coach_secure_sessions', 'insert')
  and not has_table_privilege('authenticated', 'public.coach_secure_sessions', 'update')
  and not has_table_privilege('authenticated', 'public.coach_secure_sessions', 'delete')
  and not has_table_privilege('anon', 'public.coach_secure_sessions', 'select'),
  'only the service role writes coach_secure_sessions');
select ok(not has_function_privilege('anon', 'public.coach_locked_workspaces()', 'execute')
  and not has_function_privilege('anon', 'public.coach_session_ok()', 'execute'), 'anon cannot call the helpers');

-- Every security definer function a signed-in user can call bypasses RLS, so each must authorise a coach through the
-- two-step-aware helpers, or be on this reviewed list (functions that only ever act on the caller's own rows, as a client,
-- or answer a yes/no about the caller). A new one fails here: gate it, or add it with a reason.
select is(
  (select array_agg(p.proname::text order by p.proname::text collate "C")
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prosecdef and has_function_privilege('authenticated', p.oid, 'execute')
     and p.prosrc !~ '(is_coach_of|is_client_in|coach_session_ok|coach_secure_session|coach_locked_workspaces|admin_require|can_view_community|can_read_conversation|can_post_to_conversation|can_read_group|can_post_group|group_for_coach|group_for_manager|can_see_group_message)'),
  array[
    'admin_me',                    -- the caller's own admin row
    'analytics_internal',          -- yes/no about the caller's own email (internal analytics list); reads no workspace data
    'assistant_client_allowed',    -- yes/no for a client of a workspace in my_coach_workspaces (two-step built in)
    'assistant_client_swaps',      -- one client's swap switch; private.assistant_settings_guard, and assistant_client_allowed
    'assistant_clients_off',       -- refuses unless the workspace is in my_coach_workspaces (two-step built in)
    'assistant_ids_off',           -- refuses unless the workspace is in my_coach_workspaces (two-step built in)
    'assistant_meal_foods',        -- shared foods and the workspace's own, only for my_assistant_workspace (two-step built in)
    'assistant_my_units',          -- the caller's own units; private.assistant_coach_guard: is_coach_of, my_assistant_workspace (two-step built in)
    'assistant_reaches_me',        -- yes/no about the caller as a client: does their coach have Sova; reads no rows back
    'assistant_read_clients',      -- names only for a workspace in my_coach_workspaces (two-step built in)
    'assistant_save_chat',         -- the caller's own saved chat; private.assistant_coach_guard (two-step built in)
    'assistant_set_calories',      -- one client's calories; private.assistant_settings_guard: is_coach_of, my_assistant_workspace (two-step built in)
    'assistant_set_client_swaps',  -- one client's swap switch; private.assistant_settings_guard, and assistant_client_allowed
    'assistant_set_my_units',      -- the caller's own units only; private.assistant_coach_guard
    'assistant_set_temporary_goal', -- same guard
    'assistant_set_week_plan',     -- same guard
    'assistant_settings_client',   -- same guard, and assistant_client_allowed
    'assistant_swaps_on_for_all',  -- swap switches of the coach's workspace; private.assistant_coach_guard
    'assistant_swaps_overview',    -- same guard; names only of clients who allow the assistant
    'assistant_take_chat_notices', -- same guard; two numbers about the caller's own chats
    'can_delete_progress_photo_file', -- storage policy: only files in the caller's own folder that no photo uses
    'can_read_progress_photo_file',   -- storage policy: own folder, or coach via my_coach_workspaces (two-step built in)
    'claim_invites',               -- a client claiming invites to their own email; refuses coaches
    'clear_meal_plan_choice',       -- deletes only the caller's own plan choice (as the client; meal_plan_my_assignment checks client_id = caller)
    'clear_planned_swap',          -- deletes only the caller's own planned swap (as the client)
    'delete_own_group_message',    -- own message only; same gate as edit_group_message (private.group_message_locked: can_read_group)
    'delete_own_message',          -- own message only; can_see_message -> can_read_conversation (is_coach_of: two-step built in) gates every caller
    'delete_progress_photo',       -- deletes only the caller's own progress photo (as the client)
    'edit_group_message',          -- own message only; can_read_group / can_post_group (is_coach_of: two-step built in) gate every caller
    'edit_message',                -- own message only; can_see_message / can_post_to_conversation (is_coach_of: two-step built in) gate every caller
    'exercise_usable_in',          -- yes/no: a built-in or this workspace's exercise (policies; tables are restricted)
    'get_invite_preview',          -- by invite token, for the invite page; no account involved
    'get_my_coach',                -- a client's own coach
    'get_my_coach_profile',        -- a client's own coach
    'group_unread_counts',         -- counts only for groups in my_coach_workspaces (two-step built in) or my_group_ids
    'has_blocked',                 -- the caller's own blocks
    'has_progress_photos',         -- client-only yes/no on the caller's own consent/photos (auth.uid()); not coach-callable, reads nobody else's
    'is_coach_anywhere',           -- yes/no about the caller
    'is_group_admin',              -- yes/no about the caller's own admin role in a group (as the client; my_group_ids)
    'is_member_of',                -- yes/no about the caller's membership (policies; tables are restricted)
    'join_confirmed_coach',        -- a client joining the coach they confirmed, by an invite to their own email; refuses coaches
    'leave_group_chat',            -- the caller's own group membership (as the client)
    'log_planned_item',            -- the caller logging a meal from their own plan assignment (as the client)
    'my_access',                   -- the caller's own pause status as a client (active / paused / none)
    'my_assistant_choices',        -- the caller's own "AI assistant may read my data" answer (as the client)
    'my_assistant_workspace',      -- the caller's own Sova access, only in a workspace in my_coach_workspaces (two-step built in)
    'my_group_avatar_files',       -- current picture files of people in the caller's own current groups (as the client); avatars policy
    'my_group_ids',                -- the caller's own current group memberships (as the client); used by policies
    'my_group_people',             -- people in the caller's own current groups (as the client; my_group_ids); avatars policy
    'my_locked_workspaces',        -- the caller's own locked-out workspaces (billing step 4); used by the set helpers
    'my_pending_invite',           -- the invite to the caller's own email (read only); nothing for coaches
    'my_removal',                  -- the caller's own removal (a past client)
    'pick_from_recipe_book',       -- the caller picking a recipe for their own plan assignment (as the client)
    'recent_exercises_for_client', -- the caller's own logs
    'register_push_device',        -- the caller's own device
    'save_my_agreements',          -- the caller's own agreements only; a new coach agrees before two-step is set up
    'save_workout_log',            -- the caller logging their own workout as a client
    'search_ref_foods',            -- global reference foods only (kind ref); no workspace data
    'set_group_mute',              -- the caller's own group membership (as the client)
    'set_group_reaction',          -- same gate as edit_group_message: can_read_group / can_post_group (two-step built in)
    'set_message_reaction',        -- same gate as edit_message: can_see_message / can_post_to_conversation (two-step built in)
    'set_my_assistant_choice',     -- the caller's own answer only, as a current client of that workspace; refuses coaches
    'set_share_usage',             -- the caller's own usage-statistics switch
    'swap_planned_item',           -- the caller swapping a meal in their own plan assignment (as the client)
    'unregister_push_device'       -- the caller's own device
  ]::text[] collate "C",
  'every definer function callable by signed-in users checks two-step for coaches, or is on the reviewed list');

-- ---------- People and data ----------
-- Ann coaches A (client Cat). Bob coaches B (client Dan). Dee coaches D and is also Ann's client. Ada is an admin.

select tests.create_user('ann@enf.test', 'Ann Coach') as ann \gset
select tests.create_user('cat@enf.test', 'Cat Client') as cat \gset
select tests.create_user('bob@enf.test', 'Bob Coach') as bob \gset
select tests.create_user('dan@enf.test', 'Dan Client') as dan \gset
select tests.create_user('dee@enf.test', 'Dee Coach') as dee \gset
select tests.create_user('ada@enf.test', 'Ada Admin') as ada \gset
select tests.create_workspace('A', :'ann') as ws_a \gset
select tests.create_workspace('B', :'bob') as ws_b \gset
select tests.create_workspace('D', :'dee') as ws_d \gset
select tests.add_client(:'ws_a', :'cat');
select tests.add_client(:'ws_b', :'dan');
select tests.add_client(:'ws_a', :'dee');
insert into public.admin_users (user_id, role) values (:'ada', 'owner');
select tests.create_user('sid@enf.test', 'Sid Staff') as sid \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws_a', :'sid', 'staff');
select id as comm_a from public.communities where workspace_id = :'ws_a' \gset
insert into public.community_posts (id, community_id, workspace_id, author_id, body)
values (gen_random_uuid(), :'comm_a', :'ws_a', :'cat', 'Cat post') returning id as cat_post \gset
insert into public.community_notifications (workspace_id, community_id, recipient_id, kind, post_id, actor_id)
values (:'ws_a', :'comm_a', :'ann', 'comment', :'cat_post', :'cat');

select tests.create_workout(:'ws_a', 'A library') as a_lib \gset
select tests.create_workout(:'ws_a', 'Cat day', :'cat', current_date) as cat_day \gset
select tests.create_workout(:'ws_a', 'Dee day', :'dee', current_date) as dee_day \gset
select tests.create_workout(:'ws_b', 'B library') as b_lib \gset
select tests.create_workout(:'ws_d', 'D library') as d_lib \gset
select tests.create_log(:'ws_a', :'cat', :'cat_day') as cat_log \gset
select tests.create_log(:'ws_a', :'dee', :'dee_day') as dee_log \gset
select tests.create_exercise(:'ws_a', 'A custom') as a_ex \gset
insert into public.programs (workspace_id, name, created_by) values (:'ws_a', 'A program', :'ann') returning id as a_prog \gset
insert into public.client_notes (workspace_id, client_id, body, created_by) values (:'ws_a', :'cat', 'Knee', :'ann');
insert into public.client_goals (workspace_id, client_id, goal) values (:'ws_a', :'cat', 'Run 5k');
insert into public.conversations (workspace_id, client_id) values (:'ws_a', :'cat') returning id as a_conv \gset
insert into public.messages (conversation_id, workspace_id, sender_id, body) values (:'a_conv', :'ws_a', :'ann', 'Hi Cat');
insert into public.body_measurements (workspace_id, client_id, measured_on, entered_by, source)
values (:'ws_a', :'cat', current_date, :'ann', 'coach') returning id as a_scan \gset
insert into public.body_measurement_values (measurement_id, metric_key, value) values (:'a_scan', 'weight_kg', 70);
select tests.create_invite(:'ws_a', 'new@enf.test', 'New Person', :'ann', 'enf-token');
insert into public.client_notes (workspace_id, client_id, body, created_by) values (:'ws_b', :'dan', 'B note', :'bob');
insert into storage.objects (bucket_id, name, owner_id) values
  ('client-documents', :'ws_a' || '/' || :'cat' || '/' || gen_random_uuid() || '.pdf', :'ann'),
  ('scan-attachments', :'ws_a' || '/' || :'cat' || '/' || gen_random_uuid() || '.pdf', :'ann'),
  ('meal-photos', :'ws_a' || '/' || :'cat' || '/' || gen_random_uuid() || '-' || gen_random_uuid() || '.webp', :'cat'),
  ('avatars', :'cat' || '/avatar.webp', :'cat'),
  ('avatars', :'ann' || '/avatar.webp', :'ann'),
  ('client-documents', :'ws_b' || '/' || :'dan' || '/' || gen_random_uuid() || '.pdf', :'bob');

-- Ann's sessions: s1 password-only (never vouched), s2 vouched, s3 vouched and expired.
select gen_random_uuid() as s1, gen_random_uuid() as s2, gen_random_uuid() as s3, gen_random_uuid() as s4 \gset
insert into public.coach_secure_sessions (session_id, user_id, via, auth_at, expires_at) values
  (:'s2', :'ann', 'totp', now(), now() + interval '7 days'),
  (:'s3', :'ann', 'trusted_device', now(), now() - interval '1 minute');

-- Rows of workspace A in every restricted table, as the current caller sees them (0 for every table = locked out).
create function pg_temp.visible_in(ws uuid) returns text[]
language plpgsql as $$
declare
  t text;
  n bigint;
  seen text[] := '{}';
begin
  for t in
    select p.tablename from pg_policies p where p.schemaname = 'public' and p.policyname = 'coach_two_step'
      and exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = p.tablename
        and c.column_name = 'workspace_id')
      and p.tablename <> 'workspace_members'
    order by 1
  loop
    execute format('select count(*) from public.%I where workspace_id = $1', t) into n using ws;
    if n > 0 then seen := seen || t; end if;
  end loop;
  return seen;
end;
$$;
grant execute on function pg_temp.visible_in(uuid) to authenticated;

-- ---------- A password-only (aal1) coach session: refused everywhere ----------

select tests.act_as_session(:'ann', :'s1', 'aal1');
select is(public.coach_session_ok(), false, 'aal1 coach: coach_session_ok is false');
select is(public.is_coach_of(:'ws_a'), false, 'aal1 coach: is_coach_of(own workspace) is false');
select is(public.coach_locked_workspaces(), array[:'ws_a'::uuid], 'aal1 coach: their workspace is locked (restrictive layer)');
select is(pg_temp.visible_in(:'ws_a'), '{}'::text[], 'aal1 coach: no row of their workspace in any restricted table');
select is((select count(*)::int from public.workspace_members where workspace_id = :'ws_a'), 1,
  'aal1 coach: only their own membership row (not the clients'')');
select is((select count(*)::int from public.profiles where id = :'cat'), 0, 'aal1 coach: no client profile');
select is((select count(*)::int from public.community_profiles where id = :'cat'), 0, 'aal1 coach: no client in community_profiles');
select is((select count(*)::int from public.body_measurement_values), 0, 'aal1 coach: no scan values (via the parent row)');
select is((select count(*)::int from storage.objects where bucket_id in ('client-documents', 'scan-attachments', 'meal-photos')), 0,
  'aal1 coach: no client files in storage');
select is((select count(*)::int from storage.objects where bucket_id = 'avatars' and name like :'cat' || '/%'), 0,
  'aal1 coach: no client avatar');
select throws_ok(format($$insert into public.client_notes (workspace_id, client_id, body) values (%L, %L, 'x')$$,
  :'ws_a', :'cat'), '42501', 'new row violates row-level security policy for table "client_notes"',
  'aal1 coach: cannot add a client note');
select throws_ok(format($$insert into storage.objects (bucket_id, name, owner_id) values ('client-documents', %L, %L)$$,
  :'ws_a' || '/' || :'cat' || '/' || gen_random_uuid() || '.pdf', :'ann'), '42501', null, 'aal1 coach: cannot upload a client document');
update public.workouts set name = 'hacked' where workspace_id = :'ws_a';
delete from public.client_goals where workspace_id = :'ws_a';
select throws_ok(format($$select public.assign_program(%L, %L, %L, current_date)$$, gen_random_uuid(), :'a_prog', :'cat'),
  null, 'aal1 coach: assign_program refused');
select throws_ok(format($$select public.copy_client_workout(%L, %L, %L, current_date)$$, :'cat_day', gen_random_uuid(), :'cat'),
  null, 'aal1 coach: copy_client_workout refused');
select throws_ok(format($$select public.get_or_create_conversation(%L)$$, :'cat'), null, 'aal1 coach: get_or_create_conversation refused');
select throws_ok(format($$select public.coach_save_workout_log(%L, '{}'::jsonb)$$, :'cat'), '42501', null,
  'aal1 coach: coach_save_workout_log refused');
select throws_ok($$select public.update_workspace_name('Hacked')$$, '42501', null, 'aal1 coach: update_workspace_name refused');
select throws_ok(format($$select public.remove_client(%L, %L)$$, :'ws_a', :'cat'), null, 'aal1 coach: remove_client refused');
select is((select count(*)::int from public.progression_history(:'cat', array[]::uuid[])), 0, 'aal1 coach: progression_history empty');
select is(public.can_read_conversation(:'a_conv'), false, 'aal1 coach: can_read_conversation false');

select is((select count(*)::int from public.profiles where id = :'sid'), 0, 'aal1 coach: no fellow staff profile');
select is((select count(*)::int from public.community_profiles where id = :'sid'), 0, 'aal1 coach: no fellow staff in community_profiles');
select is(public.coach_person_locked(:'cat', array[:'ws_a'::uuid]), true, 'aal1 coach: their client is locked (one person at a time)');

-- Community: every coach also has a community membership, which must not open the definer RPCs without two-step.
select is(public.can_view_community(:'comm_a'), false, 'aal1 coach: cannot view the community');
select throws_ok(format($$select public.create_community_post(%L, %L, 'Hi all')$$, gen_random_uuid(), :'comm_a'), '42501', null,
  'aal1 coach: cannot post to the community');
select throws_ok(format($$select public.report_community_content('spam', %L)$$, :'cat_post'), '42501', null,
  'aal1 coach: cannot report community content');
select is(public.community_member_count(:'comm_a'), null, 'aal1 coach: no member count');
select throws_ok(format($$select public.preview_community_card(%L, '{}'::jsonb)$$, :'comm_a'), '42501', null,
  'aal1 coach: cannot preview a community card');
select public.mark_community_notifications_read();
reset role;
select is((select read_at from public.community_notifications where recipient_id = :'ann'), null,
  'aal1 coach: marking notifications read leaves their workspace''s alone');
select tests.act_as_session(:'ann', :'s1', 'aal1');

-- What the two-step pages need before two-step stays open.
select is((select count(*)::int from public.workspace_members where user_id = :'ann' and role = 'owner'), 1,
  'aal1 coach: own coach membership readable (the website knows they are a coach)');
select is((select count(*)::int from public.profiles where id = :'ann'), 1, 'aal1 coach: own profile readable');
select is((select name from public.workspaces where id = :'ws_a'), 'A', 'aal1 coach: own business name readable');
select is((select count(*)::int from storage.objects where bucket_id = 'avatars' and name like :'ann' || '/%'), 1,
  'aal1 coach: own avatar readable');
select lives_ok($$select * from public.coach_security$$, 'aal1 coach: own coach_security readable');
select is((select count(*)::int from public.coach_secure_sessions), 2, 'aal1 coach: reads own vouched sessions');
select throws_ok(format($$insert into public.coach_secure_sessions (session_id, user_id, via, auth_at, expires_at)
  values (%L, %L, 'totp', now(), now() + interval '1 day')$$, :'s1', :'ann'), '42501', null, 'aal1 coach: cannot vouch for itself');

-- An aal2 token alone isn't enough either: the website vouches (it also checks which authenticator was used).
select tests.act_as_session(:'ann', :'s1', 'aal2');
select is(pg_temp.visible_in(:'ws_a'), '{}'::text[], 'unvouched aal2 coach session: still refused');

reset role;
select is((select count(*)::int from public.workouts where workspace_id = :'ws_a' and name = 'hacked'), 0, 'the aal1 update changed nothing');
select is((select count(*)::int from public.client_goals where workspace_id = :'ws_a'), 1, 'the aal1 delete removed nothing');

-- An expired vouch, and a vouch for someone else's session id, don't count.
select tests.act_as_session(:'ann', :'s3', 'aal1');
select is(public.coach_session_ok(), false, 'expired vouch: refused');
select is(pg_temp.visible_in(:'ws_a'), '{}'::text[], 'expired vouch: no rows');
select tests.act_as_session(:'bob', :'s2', 'aal1');
select is(public.is_coach_of(:'ws_b'), false, 'another user''s vouched session id: refused');

-- ---------- A vouched session: works ----------

select tests.act_as_session(:'ann', :'s2', 'aal1');
select is(public.coach_session_ok(), true, 'vouched session: coach_session_ok');
select is(public.is_coach_of(:'ws_a'), true, 'vouched session: is_coach_of');
select ok(pg_temp.visible_in(:'ws_a') @> array['workouts', 'workout_sets', 'workout_logs', 'log_sets', 'client_notes',
  'conversations', 'messages', 'body_measurements', 'programs', 'exercises', 'client_invites', 'client_goals'],
  'vouched session: sees their workspace in every seeded table');
select is((select count(*)::int from public.workspace_members where workspace_id = :'ws_a'), 4, 'vouched session: sees the roster (Ann, Sid, Cat, Dee)');
select is((select count(*)::int from public.profiles where id = :'cat'), 1, 'vouched session: sees the client profile');
select is((select count(*)::int from storage.objects where bucket_id in ('client-documents', 'scan-attachments', 'meal-photos')), 3,
  'vouched session: sees the client files');
select lives_ok(format($$insert into public.client_notes (workspace_id, client_id, body) values (%L, %L, 'ok')$$,
  :'ws_a', :'cat'), 'vouched session: adds a client note');
select lives_ok($$select public.update_workspace_name('A')$$, 'vouched session: renames the business');

select is((select count(*)::int from public.profiles where id = :'sid'), 1, 'vouched session: sees fellow staff');
select is(public.can_view_community(:'comm_a'), true, 'vouched session: views the community');
select lives_ok(format($$select public.create_community_post(%L, %L, 'Welcome!')$$, gen_random_uuid(), :'comm_a'),
  'vouched session: posts to the community');
select is(public.community_member_count(:'comm_a'), 4, 'vouched session: member count (Ann, Sid, Cat, Dee)');
select public.mark_community_notifications_read();
reset role;
select isnt((select read_at from public.community_notifications where recipient_id = :'ann'), null,
  'vouched session: marks their notifications read');
select tests.act_as_session(:'ann', :'s2', 'aal1');

-- A locked coach can't use coach_person_locked to probe a workspace they don't coach.
select tests.act_as_session(:'bob', gen_random_uuid(), 'aal1');
select is(public.coach_person_locked(:'cat', array[:'ws_a'::uuid]), false, 'coach_person_locked answers only for the caller''s own locked workspaces');
select tests.act_as_session(:'ann', :'s2', 'aal1');

-- Another workspace is still blocked.
select is(pg_temp.visible_in(:'ws_b'), '{}'::text[], 'vouched session: nothing of another workspace');
select is((select count(*)::int from storage.objects where name like :'ws_b' || '/%'), 0, 'vouched session: no files of another workspace');
select is(public.is_coach_of(:'ws_b'), false, 'vouched session: not coach of another workspace');

-- ---------- Epoch changes end vouched sessions ----------

reset role;
insert into public.coach_secure_sessions (session_id, user_id, via, auth_at, expires_at) values
  (:'s4', :'ann', 'passkey', now() - interval '1 day', now() + interval '7 days');
-- "Sign out everywhere" from s4: every other vouched session goes, s4 stays.
select public.coach_security_bump_epoch(:'ann', :'s4');
select is((select array_agg(session_id) from public.coach_secure_sessions where user_id = :'ann'), array[:'s4'::uuid],
  'epoch bump: every vouched session but the one making the change is removed');
select tests.act_as_session(:'ann', :'s2', 'aal1');
select is(public.coach_session_ok(), false, 'epoch bump: an ended session is refused');
select tests.act_as_session(:'ann', :'s4', 'aal1', now() - interval '1 day');
select is(public.coach_session_ok(), true, 'epoch bump: the kept session keeps working');

-- Rewrites after an epoch change (one transaction: now() is fixed, so the change is put an hour back). The website
-- rewrites a row the database refuses; created_at then moves to now (trigger), and the rest of the rule decides.
reset role;
update public.coach_security set epoch_at = now() - interval '1 hour', epoch_keep_session = null where user_id = :'ann';
-- A row older than the change, for a session that signed in again after it (say an authenticator step-up).
insert into public.coach_secure_sessions (session_id, user_id, via, auth_at, created_at, expires_at) values
  (:'s2', :'ann', 'totp', now(), now() - interval '2 hours', now() + interval '7 days');
select tests.act_as_session(:'ann', :'s2', 'aal1');
select is(public.coach_session_ok(), false, 'epoch bump: a row written before the change is refused');
reset role;
insert into public.coach_secure_sessions as s (session_id, user_id, via, auth_at, expires_at)
values (:'s2', :'ann', 'totp', now(), now() + interval '7 days')
on conflict (session_id) do update set via = excluded.via, auth_at = excluded.auth_at, expires_at = excluded.expires_at;
select is((select created_at from public.coach_secure_sessions where session_id = :'s2'), now(), 'a rewrite moves created_at to the database''s now');
select tests.act_as_session(:'ann', :'s2', 'aal1');
select is(public.coach_session_ok(), true, 'epoch bump: rewriting the row of a session signed in since the change repairs it');
select is(public.is_coach_of(:'ws_a'), true, 'epoch bump: is_coach_of applies the same rule (after)');

-- A session that signed in before the change (a racing page load): a rewrite doesn't help.
reset role;
insert into public.coach_secure_sessions as s (session_id, user_id, via, auth_at, expires_at)
values (:'s2', :'ann', 'totp', now() - interval '2 hours', now() + interval '7 days')
on conflict (session_id) do update set via = excluded.via, auth_at = excluded.auth_at, expires_at = excluded.expires_at;
select tests.act_as_session(:'ann', :'s2', 'aal1');
select is(public.coach_session_ok(), false, 'epoch bump: rewriting the row of a session signed in before the change still refuses it');
select is(public.is_coach_of(:'ws_a'), false, 'epoch bump: is_coach_of applies the same rule (before)');

-- Unless it is the session that made the change.
reset role;
update public.coach_security set epoch_keep_session = :'s2' where user_id = :'ann';
select tests.act_as_session(:'ann', :'s2', 'aal1');
select is(public.coach_session_ok(), true, 'epoch bump: the kept session counts whatever its sign-in time');
reset role;
update public.coach_security set epoch_keep_session = null where user_id = :'ann';

-- The admin reset ends them all.
reset role;
update public.coach_security set epoch_at = null where user_id = :'ann';
select public.admin_reset_two_step(:'ada', :'ann', '{}'::jsonb);
select is((select count(*)::int from public.coach_secure_sessions where user_id = :'ann'), 0, 'admin reset: every vouched session removed');
select tests.act_as_session(:'ann', :'s2', 'aal1', now() + interval '2 hours');
select is(public.coach_session_ok(), false, 'admin reset: refused afterwards');

-- ---------- Clients: unaffected ----------

select tests.act_as_session(:'cat', gen_random_uuid(), 'aal1');
select is(public.coach_session_ok(), true, 'client: coach_session_ok is true');
select is(public.coach_locked_workspaces(), '{}'::uuid[], 'client: nothing locked');
select is((select count(*)::int from public.workouts where client_id = :'cat'), 1, 'client: sees their workout');
select is((select count(*)::int from public.workout_logs where client_id = :'cat'), 1, 'client: sees their log');
select is((select count(*)::int from public.messages), 1, 'client: sees their messages');
select is((select count(*)::int from public.profiles where id = :'ann'), 1, 'client: sees their coach');
select is((select count(*)::int from storage.objects where bucket_id = 'avatars' and name like :'ann' || '/%'), 1,
  'client: sees their coach''s avatar');
select is((select count(*)::int from storage.objects where bucket_id = 'meal-photos'), 1, 'client: sees their meal photo');
select is((select count(*)::int from public.client_notes), 0, 'client: still no coach notes (unchanged)');
select is((select count(*)::int from public.workouts where workspace_id = :'ws_b'), 0, 'client: still nothing of another workspace');

-- A coach who is also a client: their client side keeps working on a password-only session, their own business doesn't.
select tests.act_as_session(:'dee', gen_random_uuid(), 'aal1');
select is(public.coach_locked_workspaces(), array[:'ws_d'::uuid], 'coach who is also a client: only their own business is locked');
select is((select count(*)::int from public.workouts where workspace_id = :'ws_d'), 0, 'coach who is also a client: own business refused');
select is((select count(*)::int from public.workouts where client_id = :'dee'), 1, 'coach who is also a client: sees their own plan');
select is((select count(*)::int from public.workout_logs where client_id = :'dee'), 1, 'coach who is also a client: sees their own log');
select is((select count(*)::int from public.profiles where id = :'ann'), 1, 'coach who is also a client: sees their coach');

select tests.act_as_session(:'cat', gen_random_uuid(), 'aal1');
select is(public.can_view_community(:'comm_a'), true, 'client: views the community');
select lives_ok(format($$select public.create_community_post(%L, %L, 'Client post')$$, gen_random_uuid(), :'comm_a'),
  'client: posts to the community');
select lives_ok($$select public.mark_community_notifications_read()$$, 'client: marks notifications read');
select is((select count(*)::int from public.profiles where id = :'ann'), 1, 'client: still sees their coach');

-- ---------- The kill switch (app_config.coach_db_two_step) ----------

reset role;
update public.app_config set coach_db_two_step = false;
select tests.act_as_session(:'ann', :'s1', 'aal1');
select is(public.is_coach_of(:'ws_a'), true, 'switch off: a password-only coach session passes again');
select ok(pg_temp.visible_in(:'ws_a') @> array['workouts', 'client_notes'], 'switch off: restrictive policies open too');
reset role;
update public.app_config set coach_db_two_step = true;
select tests.act_as_session(:'ann', :'s1', 'aal1');
select is(public.is_coach_of(:'ws_a'), false, 'switch back on: refused again');

-- ---------- Service role and admins: unaffected ----------

reset role;
select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
set local role service_role;
select is((select count(*)::int from public.workouts where workspace_id = :'ws_a'), 3, 'service role: sees everything');
reset role;

-- Ada is an admin (aal2, admin-site authenticator) with no coach session vouched for.
select tests.vouch_admin_session(:'ada', '0000ada0-0000-4000-8000-000000000001');
select tests.act_as_session(:'ada', '0000ada0-0000-4000-8000-000000000001', 'aal2');
select is((public.admin_coach(:'ann') ->> 'user_id')::uuid, :'ann'::uuid, 'admin: admin_coach works without a coach session');
select lives_ok($$select public.admin_overview()$$, 'admin: admin_overview works');

select * from finish();
rollback;
