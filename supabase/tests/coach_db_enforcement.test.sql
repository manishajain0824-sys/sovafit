begin;
select plan(77);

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
select is((select count(*)::int from public.workspace_members where workspace_id = :'ws_a'), 3, 'vouched session: sees the roster');
select is((select count(*)::int from public.profiles where id = :'cat'), 1, 'vouched session: sees the client profile');
select is((select count(*)::int from storage.objects where bucket_id in ('client-documents', 'scan-attachments', 'meal-photos')), 3,
  'vouched session: sees the client files');
select lives_ok(format($$insert into public.client_notes (workspace_id, client_id, body) values (%L, %L, 'ok')$$,
  :'ws_a', :'cat'), 'vouched session: adds a client note');
select lives_ok($$select public.update_workspace_name('A')$$, 'vouched session: renames the business');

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

-- A row written after the bump for a session that signed in before it (a racing page load) still doesn't count.
reset role;
update public.coach_security set epoch_at = now() + interval '1 hour', epoch_keep_session = null where user_id = :'ann';
insert into public.coach_secure_sessions (session_id, user_id, via, auth_at, created_at, expires_at) values
  (:'s2', :'ann', 'totp', now(), now() + interval '2 hours', now() + interval '7 days');
select tests.act_as_session(:'ann', :'s2', 'aal1');
select is(public.coach_session_ok(), false, 'epoch bump: a session signed in before the bump is refused even with a new row');
reset role;
update public.coach_secure_sessions set auth_at = now() + interval '2 hours' where session_id = :'s2';
select tests.act_as_session(:'ann', :'s2', 'aal1');
select is(public.coach_session_ok(), true, 'epoch bump: a sign-in after the bump with a new row works');
select is(public.is_coach_of(:'ws_a'), true, 'epoch bump: is_coach_of applies the same rule (after)');
reset role;
update public.coach_secure_sessions set auth_at = now() where session_id = :'s2';
select tests.act_as_session(:'ann', :'s2', 'aal1');
select is(public.is_coach_of(:'ws_a'), false, 'epoch bump: is_coach_of applies the same rule (before)');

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

-- ---------- Service role and admins: unaffected ----------

reset role;
select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
set local role service_role;
select is((select count(*)::int from public.workouts where workspace_id = :'ws_a'), 3, 'service role: sees everything');
reset role;

-- Ada is an admin (aal2, admin-site authenticator) with no coach session vouched for.
select tests.act_as_session(:'ada', gen_random_uuid(), 'aal2');
select is((public.admin_coach(:'ann') ->> 'user_id')::uuid, :'ann'::uuid, 'admin: admin_coach works without a coach session');
select lives_ok($$select public.admin_overview()$$, 'admin: admin_overview works');

select * from finish();
rollback;
