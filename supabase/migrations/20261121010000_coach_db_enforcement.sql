-- Coach two-step sign-in, enforced by the database (follow-up to 20261121009000_coach_signin_security.sql).
--
-- The coach website already refuses a password-only session (lib/coach-security/rule.ts). This closes the other doors:
-- the same session calling PostgREST, Storage or Realtime directly with the public anon key. From here on a coach's
-- session gets coach access to a workspace's data only while the website has vouched for it in coach_secure_sessions.
--
-- Who is affected:
--   * Coaches (owner or staff of a workspace), and only for the workspaces they coach. A coach who is also a client
--     somewhere keeps their client access there (the iPhone app has no two-step and doesn't need it).
--   * Not clients, not the service role (Edge Functions, cron), not the admin RPCs (admin_require already demands aal2
--     and an admin_users row; they read through security definer code, which this doesn't touch).
--
-- How (four layers, all keyed on the same check):
--   1. coach_secure_sessions: one row per Supabase session (JWT session_id) that passed the website's rule. Written only
--      by the website's server (service role), read back by the coach for their own rows.
--   2. private.coach_secure_session(): does the caller's JWT name a session in that table that hasn't expired and isn't
--      older than the last "Sign out everywhere" / recovery code / new password / admin reset (coach_security.epoch_at,
--      minus epoch_keep_session, exactly as the website's 'stale' rule)?
--   3. public.is_coach_of(ws) now also requires it. Every coach policy and every security definer RPC that authorises a
--      coach through is_coach_of / is_client_in / can_read_conversation / can_view_community … closes at once. The three
--      definer functions that check the coach role by hand get the same guard below.
--   4. A RESTRICTIVE policy on every table holding workspace data (and on storage.objects) as a second wall: when the
--      caller coaches a workspace without a secure session, no row of that workspace passes, whatever any permissive
--      policy says. Computed once per statement ((select …) initplan), so it costs a few index lookups per query.
--
-- Pre-two-step reads the website needs (sign-in, /security set-up and code step) stay open: the coach's own
-- workspace_members row, own profile, own coach_security / coach_passkeys / coach_trusted_devices / coach_secure_sessions
-- rows, and the workspace's name (workspaces SELECT is not restricted; updates are).

-- 1. The vouched-for sessions ----------------------------------------------------------------------------------------

create table public.coach_secure_sessions (
  -- The Supabase session (auth.sessions.id = the JWT session_id claim). It survives token refreshes and an aal1 -> aal2
  -- step-up, and ends with sign-out.
  session_id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- Which part of the website's rule passed (for support; the check doesn't care).
  via text not null check (via in ('passkey', 'totp', 'verified', 'trusted_device', 'setup')),
  created_at timestamptz not null default now(),
  -- When this session last proved who it is (the newest JWT amr timestamp, whole seconds), as the website saw it. A
  -- session that signed in before the last epoch change never counts, even if a page load that raced the change
  -- wrote its row afterwards. Stored here so the check doesn't parse the JWT's amr on every row.
  auth_at timestamptz not null,
  -- When the website's proof runs out: the trusted-device cookie (30 days) or the session-step cookie (7 days). The
  -- website writes a fresh row on the next page load while its own rule still passes, so this only ever ends access
  -- that the website would end too.
  expires_at timestamptz not null
);
create index coach_secure_sessions_user_idx on public.coach_secure_sessions (user_id, expires_at);
comment on table public.coach_secure_sessions is
  'Coach sessions that passed two-step sign-in on the coach website. Read: owner. Write: service role (website server).';

revoke all on table public.coach_secure_sessions from public, anon, authenticated, service_role;
grant select, insert, update, delete on table public.coach_secure_sessions to service_role;
grant select on table public.coach_secure_sessions to authenticated;
alter table public.coach_secure_sessions enable row level security;
create policy coach_secure_sessions_own on public.coach_secure_sessions for select to authenticated
  using (user_id = (select auth.uid()));

-- An epoch change ("Sign out everywhere", a recovery code, a new password, the admin reset) ends every vouched-for
-- session of the coach except epoch_keep_session (the session that made the change). The check below also ignores
-- older rows, so this is housekeeping as much as security.
create function private.coach_secure_sessions_on_epoch() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.epoch_at is not null and (tg_op = 'INSERT' or new.epoch_at is distinct from old.epoch_at) then
    delete from public.coach_secure_sessions s
    where s.user_id = new.user_id and s.session_id is distinct from new.epoch_keep_session;
  end if;
  return null;
end;
$$;
revoke execute on function private.coach_secure_sessions_on_epoch() from public, anon, authenticated, service_role;
create trigger coach_secure_sessions_on_epoch
  after insert or update of epoch_at on public.coach_security
  for each row execute function private.coach_secure_sessions_on_epoch();

-- A rewrite (the website's upsert) is a fresh vouch: created_at moves to the database's now, so a row the check refused
-- for being older than the last epoch change is repaired. It still has to pass the rest of the rule (auth_at after the
-- change, or the kept session), so a session that signed in before the change stays refused.
create function private.coach_secure_sessions_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.created_at := now();
  return new;
end;
$$;
revoke execute on function private.coach_secure_sessions_touch() from public, anon, authenticated, service_role;
create trigger coach_secure_sessions_touch
  before update on public.coach_secure_sessions
  for each row execute function private.coach_secure_sessions_touch();

-- 2. The check ---------------------------------------------------------------------------------------------------------

-- Kill switch, without a migration: `update public.app_config set coach_db_two_step = false;` (service role / SQL
-- editor) turns the database half off (every session counts as secure again; the website's own rule still applies).
-- Only for an emergency (say the website can't write coach_secure_sessions): turn it back on as soon as it's fixed.
alter table public.app_config add column coach_db_two_step boolean not null default true;

-- Is the caller's session one the coach website vouched for, and still good? Same rule as the website's 'stale'
-- verdict: after the last epoch change only the session that made it (epoch_keep_session) and sessions signed in since
-- count (amr timestamps are whole seconds: the same second counts as after). Security definer (reads the tables
-- whatever the caller's RLS); search_path '' and every name qualified. A Supabase JWT always carries a uuid session_id.
create function private.coach_secure_session() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.app_config c where not c.coach_db_two_step) or exists (
    select 1
    from public.coach_secure_sessions s
    left join public.coach_security k on k.user_id = s.user_id
    where s.session_id = nullif(auth.jwt() ->> 'session_id', '')::uuid
      and s.user_id = (select auth.uid())
      and s.expires_at > now()
      and (k.epoch_at is null or s.session_id = k.epoch_keep_session
        or (s.created_at >= k.epoch_at and s.auth_at >= date_trunc('second', k.epoch_at)))
  );
$$;
revoke execute on function private.coach_secure_session() from public, anon, authenticated, service_role;

-- The policy helpers. They live in public because row-level security runs as the caller and the private schema is
-- closed to signed-in users; each answers only about the caller, so exposing them as RPCs reveals nothing new.

-- True unless the caller coaches somewhere without a secure session. Clients (and anyone who coaches nowhere): true.
create function public.coach_session_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when exists (select 1 from public.workspace_members m where m.user_id = (select auth.uid()) and m.role in ('owner', 'staff'))
      then private.coach_secure_session()
    else true
  end;
$$;

-- The workspaces the caller coaches but may not touch right now (no secure session). Empty for clients, for anyone
-- who coaches nowhere, and for a coach with a secure session.
create function public.coach_locked_workspaces() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(m.workspace_id), '{}'::uuid[])
  from public.workspace_members m
  where m.user_id = (select auth.uid()) and m.role in ('owner', 'staff')
    and not private.coach_secure_session();
$$;

-- Is this person (not the caller) in a workspace the caller coaches but may not touch right now? Their profile and avatar
-- stay hidden. One person at a time: a locked coach can't list their roster through it. `p_locked` is the caller's
-- coach_locked_workspaces() (computed once per statement by the policy); empty = nothing locked, answered at once.
create function public.coach_person_locked(p_user uuid, p_locked uuid[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select cardinality(p_locked) > 0 and p_user is distinct from (select auth.uid()) and exists (
    select 1 from public.workspace_members m
    where m.user_id = p_user
      and m.workspace_id = any (p_locked)
      -- Only the caller's own locked workspaces count, whatever array is passed in.
      and m.workspace_id = any (public.coach_locked_workspaces())
  );
$$;

revoke execute on function public.coach_session_ok(), public.coach_locked_workspaces(), public.coach_person_locked(uuid, uuid[])
  from public, anon;
grant execute on function public.coach_session_ok(), public.coach_locked_workspaces(), public.coach_person_locked(uuid, uuid[])
  to authenticated, service_role;

-- 3. is_coach_of and the hand-written coach checks ---------------------------------------------------------------------

-- Same as 20261103000100_core.sql plus the secure-session check, written out in one query rather than calling
-- private.coach_secure_session(): policies call this once per row, and a nested definer call costs five times as much.
create or replace function public.is_coach_of(ws uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = ws and m.user_id = (select auth.uid()) and m.role in ('owner', 'staff')
      and exists (select 1 from public.app_config c where not c.coach_db_two_step)
  ) or exists (
    select 1
    from public.workspace_members m
    join public.coach_secure_sessions s
      on s.session_id = nullif(auth.jwt() ->> 'session_id', '')::uuid
     and s.user_id = m.user_id
    left join public.coach_security k on k.user_id = s.user_id
    where m.workspace_id = ws and m.user_id = (select auth.uid()) and m.role in ('owner', 'staff')
      and s.expires_at > now()
      and (k.epoch_at is null or s.session_id = k.epoch_keep_session
        or (s.created_at >= k.epoch_at and s.auth_at >= date_trunc('second', k.epoch_at)))
  );
$$;

-- Same as 20261121005000_client_roster_privacy.sql, except that when the caller is a coach in the shared workspace
-- (me.role owner/staff) every person there, clients and fellow staff alike, needs a secure session. A client still
-- sees their coaches (them.role owner/staff).
create or replace function public.can_read_profile(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_user = (select auth.uid())
    or exists (
      select 1
      from public.workspace_members me
      join public.workspace_members them on them.workspace_id = me.workspace_id
      where me.user_id = (select auth.uid()) and them.user_id = p_user
        and case when me.role in ('owner', 'staff') then private.coach_secure_session() else them.role in ('owner', 'staff') end
    );
$$;

-- Same as before plus the guard (the coach role is checked inside private.save_workout_log_as, not with is_coach_of).
create or replace function public.coach_save_workout_log(p_client_id uuid, p_doc jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Sign in to save a workout.' using errcode = '42501';
  end if;
  if p_client_id is null or p_client_id = v_uid then
    raise exception 'Only a coach of this client can log their workout.' using errcode = '42501';
  end if;
  if not public.coach_session_ok() then
    raise exception 'Finish two-step sign-in on the coach website first.' using errcode = '42501';
  end if;
  return private.save_workout_log_as(p_doc, p_client_id, v_uid);
end;
$$;

-- Same as before plus the guard (the owner role is checked by hand).
create or replace function public.update_workspace_name(p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_ws uuid;
begin
  select m.workspace_id into v_ws
  from public.workspace_members m
  where m.user_id = (select auth.uid()) and m.role = 'owner'
  order by m.created_at
  limit 1; -- an owner owns exactly one workspace; the order only makes the pick deterministic
  if v_ws is null then
    raise exception 'only the owner can rename the business' using errcode = '42501';
  end if;
  if not public.coach_session_ok() then
    raise exception 'Finish two-step sign-in on the coach website first.' using errcode = '42501';
  end if;
  if char_length(v_name) < 1 or char_length(v_name) > 80 then
    raise exception 'business name must be 1 to 80 characters' using errcode = '23514';
  end if;
  update public.workspaces set name = v_name where id = v_ws;
end;
$$;

-- 4. Restrictive policies ------------------------------------------------------------------------------------------------

-- Every table with a workspace_id that signed-in users can reach. A row passes unless its workspace is one the caller
-- coaches without a secure session (a null workspace_id is a built-in, shared row). supabase/tests/
-- coach_db_enforcement.test.sql fails if a new table with workspace_id and a policy is missing from this list.
do $$
declare
  t text;
begin
  foreach t in array array[
    'assessment_checkpoint_results', 'assessment_checks', 'assessment_cycles', 'assessment_exercise_picks',
    'assessment_measure_results', 'assessment_muscle_marks', 'assessment_templates', 'assessment_test_definitions',
    'assessment_tests', 'assessments', 'award_bonus_queue', 'awards', 'body_measurements', 'body_metrics',
    'client_documents', 'client_flags', 'client_goals', 'client_invite_plan_items', 'client_invites',
    'client_limitations', 'client_notes', 'client_stats', 'client_task_completions', 'client_tasks', 'coach_meals',
    'communities', 'community_blocks', 'community_comments', 'community_members', 'community_notifications',
    'community_post_images', 'community_posts', 'community_reactions', 'community_reports', 'conversations',
    'corrective_exercise_muscles', 'corrective_exercises', 'custom_metrics', 'exercise_overrides', 'exercise_prefs',
    'exercises', 'live_sync_tombstones', 'log_blocks', 'log_exercises', 'log_sets', 'meals', 'messages',
    'nutrition_targets', 'past_clients', 'personal_records', 'program_assignments', 'program_workouts', 'programs',
    'sticker_awards', 'workout_blocks', 'workout_exercises', 'workout_log_comments', 'workout_logs', 'workout_sets',
    'workout_substitutes', 'workouts'
  ] loop
    execute format(
      'create policy coach_two_step on public.%I as restrictive for all to authenticated '
      'using (workspace_id is null or workspace_id <> all ((select public.coach_locked_workspaces())::uuid[])) '
      'with check (workspace_id is null or workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))', t);
  end loop;
end;
$$;

-- Memberships: the caller's own row always (the website needs it before two-step to know they are a coach).
create policy coach_two_step on public.workspace_members as restrictive for all to authenticated
  using (user_id = (select auth.uid()) or workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (user_id = (select auth.uid()) or workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));

-- Profiles: their own always; nobody from a locked workspace.
create policy coach_two_step on public.profiles as restrictive for all to authenticated
  using (not public.coach_person_locked(id, (select public.coach_locked_workspaces())))
  with check (not public.coach_person_locked(id, (select public.coach_locked_workspaces())));

-- The business itself: reading its name stays open (the sign-in pages show it); changing anything doesn't.
create policy coach_two_step on public.workspaces as restrictive for update to authenticated
  using (id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (id <> all ((select public.coach_locked_workspaces())::uuid[]));

-- Storage: the workspace (or, for avatars, the person) a file belongs to, from its path. Every workspace bucket starts
-- with the workspace id; exercise-images has custom/<workspace id>/…; avatars start with the person's id. Built-in
-- exercise images and any other path have no owner here and pass.
create function public.coach_storage_path_open(p_bucket text, p_name text, p_locked uuid[]) returns boolean
language sql stable set search_path = '' as $$
  select case
    when cardinality(p_locked) = 0 then true
    when p_bucket = 'avatars' then not coalesce(public.coach_person_locked(
      substring(lower(p_name) from '^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/')::uuid, p_locked), false)
    when p_bucket = 'exercise-images' then not coalesce(
      substring(lower(p_name) from '^custom/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/')::uuid = any (p_locked), false)
    else not coalesce(
      substring(lower(p_name) from '^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/')::uuid = any (p_locked), false)
  end;
$$;
revoke execute on function public.coach_storage_path_open(text, text, uuid[]) from public, anon;
grant execute on function public.coach_storage_path_open(text, text, uuid[]) to authenticated, service_role;

create policy coach_two_step on storage.objects as restrictive for all to authenticated
  using (public.coach_storage_path_open(bucket_id, name, (select public.coach_locked_workspaces())))
  with check (public.coach_storage_path_open(bucket_id, name, (select public.coach_locked_workspaces())));

-- 5. Community: the membership path ---------------------------------------------------------------------------------

-- Every coach also has a community_members row (role 'coach'), so can_view_community's membership branch would let a
-- password-only coach post, report, count members and preview cards through the definer RPCs. Same as
-- 20261106013000_community.sql, except a coach's membership counts only with a secure session (clients unchanged).
create or replace function public.can_view_community(p_community_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.communities c
    where c.id = p_community_id
      and (
        public.is_coach_of(c.workspace_id)
        or exists (
          select 1 from public.community_members cm
          where cm.community_id = c.id and cm.user_id = (select auth.uid()) and cm.removed_at is null
            and (cm.role <> 'coach' or public.coach_session_ok())
        )
      )
  );
$$;

-- Same as before, except notifications in a workspace the caller coaches without a secure session are left alone.
create or replace function public.mark_community_notifications_read() returns void
language sql security definer set search_path = '' as $$
  update public.community_notifications n set read_at = now()
  where n.recipient_id = (select auth.uid()) and n.read_at is null
    and n.workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]);
$$;

-- Realtime: postgres_changes (the only Realtime the apps use) checks each change against the subscriber's RLS with
-- their JWT, so the policies above cover it. No broadcast or presence channels are authorised in realtime.messages.
