-- Coach billing, step 4, part 1: a paused client is locked out (spec 5, 6; step4 must-do 8, 11).
-- Inactive: needs app_config.billing_enforced (false) AND app_config.billing_lock_min_build (new, null) with
-- ios_min_build >= it, so the server only refuses a paused client once every phone in use shows the locked screen
-- (older builds could drop a save the server refuses). No policy is added or changed: writes are refused by triggers,
-- and reads by the caller's set helpers (7), which every policy already uses.
--
-- 1. app_config.billing_lock_min_build and private.client_lock_on().
-- 2. public.my_access(): the caller's status as a client ('active', 'paused' or 'none'), read by the phone at launch.
-- 3. private.billing_client_lock_guard(): BEFORE INSERT/UPDATE/DELETE on every table a client writes coaching data to.
--    While the lock is on, a caller who is a paused client is refused with PT429 'client_paused' (hint 'client_paused').
--    Keyed on the caller, never on the row's columns, so nothing can be written around it. The phone's log sync treats
--    it as "not yet" (it retries; never final), so a workout logged offline is never dropped.
-- 4. private.billing_message_guard(): while the lock is on, a coach can't message a paused client (spec 6: messaging is
--    paused too, since the client is locked out).
-- 5. private.billing_pause_guard() (20261130000400) also covers log_blocks, log_exercises and log_sets (must-do 8): a
--    coach can't continue or edit a paused client's logged session while billing is enforced. Also client_flags,
--    body_metrics and workout_log_comments: a coach can't add to a paused client's record either.
-- 6. More caller-keyed write guards: the client's forms (progress and submit), profile, notification and app settings,
--    metric layouts, conversations and read marks, and community likes, blocks and reports.
-- 7. Reads (owner decision 29 Nov: paused = fully locked out). public.my_locked_workspaces() lists the workspaces where
--    the caller is a locked-out paused client (empty unless the lock is on). The helpers every policy and the client's
--    definer RPCs use leave those workspaces out: my_client_workspaces, my_workspaces, is_member_of, is_client_in (for
--    the caller themselves it refuses with client_paused rather than saying no, so a save is never mistaken for
--    "removed by the coach"), my_viewable_communities / can_view_community, readable_people,
--    my_readable_conversations, can_post_to_conversation, plus get_my_coach(_profile) and recent_exercises_for_client.
--    So a locked-out client reads nothing of their coaching data through PostgREST, RPCs, Storage (its policies use the
--    same helpers) or Realtime (it follows RLS). Coaches and staff are never in the list. Their own profile and
--    membership row stay readable (the app needs them to sign in and show the paused screen).
-- 8. Pushes: nothing is queued for a locked-out client (reminders, community, messages).

set local lock_timeout = '5s';

create schema if not exists private;

-- The guards, my_locked_workspaces and my_access look a client's pause up by user_id (the primary key starts with
-- workspace_id), and deleting a user cascades on it.
create index paused_clients_user_id_idx on public.paused_clients (user_id);

alter table public.app_config add column billing_lock_min_build int check (billing_lock_min_build > 0);
comment on column public.app_config.billing_lock_min_build is
  'First iOS build that shows the paused (locked) screen. Paused clients are refused only while billing_enforced and '
  'ios_min_build >= this; null = never.';

create function private.client_lock_on() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select c.billing_enforced and c.billing_lock_min_build is not null
                          and c.ios_min_build >= c.billing_lock_min_build
                   from public.app_config c limit 1), false);
$$;

-- The caller is a paused client (of the one workspace they belong to as a client).
create function private.caller_paused() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.paused_clients p
    join public.workspace_members m on m.workspace_id = p.workspace_id and m.user_id = p.user_id and m.role = 'client'
    where p.user_id = (select auth.uid()));
$$;

-- {"status": "active" | "paused" | "none"}: none = not anyone's client. Paused only while the lock-out is on.
create function public.my_access() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('status',
    case
      when not exists (select 1 from public.workspace_members m where m.user_id = (select auth.uid()) and m.role = 'client')
        then 'none'
      when private.client_lock_on() and private.caller_paused() then 'paused'
      else 'active'
    end);
$$;

create function private.billing_client_lock_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not private.client_lock_on() then
    return coalesce(new, old);
  end if;
  if auth.uid() is null or coalesce(auth.jwt() ->> 'role', '') = 'service_role' then
    return coalesce(new, old);
  end if;
  -- The system writing on the client's behalf while they join (claim_invites / accept_invite_for attach the forms and
  -- in-person assessments kept with the invite; Live Sync and friends set system_write). A client who joins paused
  -- must still become a member, or the whole claim would roll back and every retry fail.
  if coalesce(current_setting('caltracker.form_attach', true), '') = 'on'
     or coalesce(current_setting('caltracker.assessment_attach', true), '') = 'on'
     or coalesce(current_setting('caltracker.system_write', true), '') = 'on' then
    return coalesce(new, old);
  end if;
  if private.caller_paused() then
    raise exception 'client_paused' using errcode = 'PT429', hint = 'client_paused',
      detail = 'Your coach has paused your account. Please contact your coach to continue.';
  end if;
  return coalesce(new, old);
end;
$$;

create function private.billing_message_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid;
  v_ws uuid;
  v_client uuid;
begin
  if not private.client_lock_on() then
    return new;
  end if;
  v_uid := auth.uid();
  if v_uid is null or coalesce(auth.jwt() ->> 'role', '') = 'service_role' then
    return new;
  end if;
  select c.workspace_id, c.client_id into v_ws, v_client from public.conversations c where c.id = new.conversation_id;
  -- The client's own messages are billing_client_lock_guard's job.
  if v_client is null or v_client = v_uid then
    return new;
  end if;
  if private.is_paused(v_ws, v_client) then
    raise exception 'client_paused' using errcode = 'PT429', hint = 'client_paused',
      detail = 'This client is paused, so messaging is paused too. Make them active (or upgrade) to message them.';
  end if;
  return new;
end;
$$;

revoke execute on function private.client_lock_on(), private.caller_paused(), private.billing_client_lock_guard(),
  private.billing_message_guard() from public, anon, authenticated;
revoke execute on function public.my_access() from public, anon;
grant execute on function public.my_access() to authenticated;

do $$
declare
  t text;
begin
  foreach t in array array['workout_logs', 'log_blocks', 'log_exercises', 'log_sets', 'workout_log_comments', 'messages',
    'meals', 'body_metrics', 'body_measurements', 'client_form_answers', 'client_task_completions', 'client_flags',
    'community_posts', 'community_comments', 'community_reactions', 'community_blocks',
    'community_reports', 'client_forms', 'profiles', 'notification_prefs', 'client_settings', 'metric_layouts',
    'conversations', 'conversation_reads'] loop
    execute format('create trigger billing_client_lock before insert or update or delete on public.%I
      for each row execute function private.billing_client_lock_guard()', t);
  end loop;
end;
$$;

create trigger billing_message_guard before insert on public.messages
  for each row execute function private.billing_message_guard();

-- The coach pause guard, now also on a workout log's blocks, exercises and sets (resolved through the parent: the
-- children's copied owner columns are filled by *_inherit_owner, which fires after this trigger). Otherwise unchanged.
create or replace function private.billing_pause_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid;
  v_ws uuid;
  v_client uuid;
  v_fk text[];
  v_skip text[];
  v_old jsonb;
  v_new jsonb;
begin
  if not private.billing_enforced() then
    return new;
  end if;

  v_uid := auth.uid();
  if v_uid is null or coalesce(auth.jwt() ->> 'role', '') = 'service_role' then
    return new;
  end if;

  if tg_table_name = 'workout_blocks' then
    select w.workspace_id, w.client_id into v_ws, v_client
    from public.workouts w where w.id = new.workout_id;
  elsif tg_table_name = 'workout_exercises' then
    select w.workspace_id, w.client_id into v_ws, v_client
    from public.workout_blocks b join public.workouts w on w.id = b.workout_id
    where b.id = new.block_id;
  elsif tg_table_name = 'workout_sets' then
    select w.workspace_id, w.client_id into v_ws, v_client
    from public.workout_exercises we join public.workouts w on w.id = we.workout_id
    where we.id = new.workout_exercise_id;
  elsif tg_table_name = 'log_blocks' then
    select l.workspace_id, l.client_id into v_ws, v_client
    from public.workout_logs l where l.id = new.log_id;
  elsif tg_table_name = 'log_exercises' then
    select l.workspace_id, l.client_id into v_ws, v_client
    from public.log_blocks b join public.workout_logs l on l.id = b.log_id
    where b.id = new.block_id;
  elsif tg_table_name = 'log_sets' then
    select l.workspace_id, l.client_id into v_ws, v_client
    from public.log_exercises e join public.workout_logs l on l.id = e.log_id
    where e.id = new.log_exercise_id;
  elsif tg_table_name = 'workout_log_comments' then
    select l.workspace_id, l.client_id into v_ws, v_client
    from public.workout_logs l where l.id = new.log_id;
  elsif tg_table_name in ('workouts', 'program_assignments', 'client_tasks', 'client_forms', 'assessments',
                          'nutrition_targets', 'workout_logs', 'client_flags', 'body_metrics') then
    v_ws := new.workspace_id;
    v_client := new.client_id;
  else
    raise exception 'billing_pause_guard() is not for table %', tg_table_name;
  end if;

  -- Library rows, a missing parent (the insert fails on its own), the client's own writes.
  if v_client is null or v_ws is null or v_client = v_uid then
    return new;
  end if;

  if private.is_paused(v_ws, v_client) and public.is_coach_of(v_ws) then
    -- An ON DELETE SET NULL cascade (the coach deletes an assignment, a library program or workout, a logged
    -- workout's plan, a form template, an invite, ...) runs as an UPDATE of this row under the coach's JWT.
    -- Let it through: an update whose only changes are set-null foreign key columns going to null (updated_at,
    -- which an earlier trigger may touch, and generated columns are ignored).
    if tg_op = 'UPDATE' then
      select coalesce(array_agg(a.attname::text), '{}') into v_fk
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
      where c.conrelid = tg_relid and c.contype = 'f' and c.confdeltype = 'n';
      select coalesce(array_agg(a.attname::text), '{}') || array['updated_at'] into v_skip
      from pg_attribute a
      where a.attrelid = tg_relid and a.attnum > 0 and not a.attisdropped and a.attgenerated <> '';
      v_old := to_jsonb(old) - v_skip;
      v_new := to_jsonb(new) - v_skip;
      if v_fk <> '{}' and v_new <> v_old and (v_new - v_fk) = (v_old - v_fk)
         and not exists (select 1 from unnest(v_fk) k
                         where v_new -> k is distinct from v_old -> k and v_new -> k <> 'null'::jsonb) then
        return new;
      end if;
    end if;
    raise exception 'client_paused' using errcode = 'PT429',
      detail = 'This client is paused. Unpause them (or upgrade) to edit their training.';
  end if;

  return new;
end;
$$;

create trigger billing_pause_guard before insert or update on public.log_blocks
  for each row execute function private.billing_pause_guard();
create trigger billing_pause_guard before insert or update on public.log_exercises
  for each row execute function private.billing_pause_guard();
create trigger billing_pause_guard before insert or update on public.log_sets
  for each row execute function private.billing_pause_guard();
create trigger billing_pause_guard before insert or update on public.workout_log_comments
  for each row execute function private.billing_pause_guard();
create trigger billing_pause_guard before insert or update on public.client_flags
  for each row execute function private.billing_pause_guard();
create trigger billing_pause_guard before insert or update on public.body_metrics
  for each row execute function private.billing_pause_guard();

-- 7. Reads ----------------------------------------------------------------------------------------------------------
-- The caller's locked-out workspaces. Public like coach_locked_workspaces (policies run as the caller); it only
-- answers about the caller. Empty, after one app_config read, whenever the lock is off.
create function public.my_locked_workspaces() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select case when not private.client_lock_on() then '{}'::uuid[] else coalesce((
    select array_agg(p.workspace_id)
    from public.paused_clients p
    join public.workspace_members m on m.workspace_id = p.workspace_id and m.user_id = p.user_id and m.role = 'client'
    where p.user_id = (select auth.uid())), '{}'::uuid[]) end;
$$;
revoke execute on function public.my_locked_workspaces() from public, anon;
grant execute on function public.my_locked_workspaces() to authenticated, service_role;

create or replace function public.my_client_workspaces() returns uuid[]
language sql stable set search_path = '' as $$
  select coalesce(array_agg(m.workspace_id), '{}'::uuid[])
  from public.workspace_members m
  where m.user_id = (select auth.uid()) and m.role = 'client'
    and m.workspace_id <> all ((select public.my_locked_workspaces())::uuid[]);
$$;

create or replace function public.my_workspaces() returns uuid[]
language sql stable set search_path = '' as $$
  select coalesce(array_agg(m.workspace_id), '{}'::uuid[])
  from public.workspace_members m
  where m.user_id = (select auth.uid())
    and m.workspace_id <> all ((select public.my_locked_workspaces())::uuid[]);
$$;

-- Raises client_paused (PT429, hint client_paused). Used where answering "no" would be mistaken for "not a client any
-- more": save_workout_log turns that into the phone's final not_a_client refusal, which would drop an offline workout.
create function private.billing_raise_paused() returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  raise exception 'client_paused' using errcode = 'PT429', hint = 'client_paused',
    detail = 'Your coach has paused your account. Please contact your coach to continue.';
end;
$$;
revoke execute on function private.billing_raise_paused() from public, anon, authenticated;

-- For the caller themselves in a locked-out workspace: refuses (client_paused) instead of answering. Every definer RPC
-- that checks the caller with it (save_workout_log, progression_history, my_client_flags, workout_log_logger, the meal
-- photo storage policy, ...) then refuses with the retryable client_paused, never the final "not a client". Coaches
-- asking about a client (uid <> caller) are unaffected.
create or replace function public.is_client_in(ws uuid, uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when uid = (select auth.uid()) and ws = any ((select public.my_locked_workspaces())::uuid[])
      then private.billing_raise_paused()
    else (uid = (select auth.uid()) or public.is_coach_of(ws))
      and exists (
        select 1 from public.workspace_members m
        where m.workspace_id = ws and m.user_id = uid and m.role = 'client'
      )
  end;
$$;

create or replace function public.is_member_of(ws uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = ws and m.user_id = (select auth.uid())
  ) and ws <> all ((select public.my_locked_workspaces())::uuid[]);
$$;

create or replace function public.my_viewable_communities() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(c.id), '{}'::uuid[])
  from public.communities c
  where c.workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or (exists (
      select 1 from public.community_members cm
      where cm.community_id = c.id and cm.user_id = (select auth.uid()) and cm.removed_at is null
        and (cm.role <> 'coach' or (select public.coach_session_ok()))
    ) and c.workspace_id <> all ((select public.my_locked_workspaces())::uuid[]));
$$;

create or replace function public.can_view_community(p_community_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.communities c
    where c.id = p_community_id
      and (
        public.is_coach_of(c.workspace_id)
        or (exists (
          select 1 from public.community_members cm
          where cm.community_id = c.id and cm.user_id = (select auth.uid()) and cm.removed_at is null
            and (cm.role <> 'coach' or public.coach_session_ok())
        ) and c.workspace_id <> all ((select public.my_locked_workspaces())::uuid[]))
      )
  );
$$;

create or replace function public.readable_people() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select array(
    select (select auth.uid()) where (select auth.uid()) is not null
    union
    select them.user_id
    from public.workspace_members me
    join public.workspace_members them on them.workspace_id = me.workspace_id
    where me.user_id = (select auth.uid())
      and me.workspace_id <> all ((select public.my_locked_workspaces())::uuid[])
      and case when me.role in ('owner', 'staff') then (select private.coach_secure_session())
          else them.role in ('owner', 'staff') end
  );
$$;

create or replace function public.my_readable_conversations() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(c.id), '{}'::uuid[])
  from public.conversations c
  where (c.workspace_id in (
           select m.workspace_id from public.workspace_members m
           where m.user_id = (select auth.uid()) and m.role in ('owner', 'staff'))
         and (select private.coach_secure_session()))
    or (c.client_id = (select auth.uid()) and exists (
          select 1 from public.workspace_members m where m.workspace_id = c.workspace_id and m.user_id = (select auth.uid()))
        and c.workspace_id <> all ((select public.my_locked_workspaces())::uuid[]));
$$;

create or replace function public.can_post_to_conversation(p_conversation_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.conversations c
    where c.id = p_conversation_id
      and exists (
        select 1 from public.workspace_members m
        where m.workspace_id = c.workspace_id and m.user_id = c.client_id and m.role = 'client'
      )
      and (public.is_coach_of(c.workspace_id)
        or (c.client_id = (select auth.uid()) and c.workspace_id <> all ((select public.my_locked_workspaces())::uuid[])))
  );
$$;

create or replace function public.get_my_coach()
returns table (coach_name text)
language sql stable security definer set search_path = '' as $$
  select p.full_name
  from public.workspace_members me
  join public.workspace_members owner on owner.workspace_id = me.workspace_id and owner.role = 'owner'
  join public.profiles p on p.id = owner.user_id
  where me.user_id = (select auth.uid()) and me.role = 'client'
    and me.workspace_id <> all ((select public.my_locked_workspaces())::uuid[])
  limit 1;
$$;

create or replace function public.get_my_coach_profile()
returns table (coach_name text, business_name text, bio text, avatar_path text, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.full_name, w.name, p.bio, p.avatar_path, p.updated_at
  from public.workspace_members me
  join public.workspace_members owner on owner.workspace_id = me.workspace_id and owner.role = 'owner'
  join public.profiles p on p.id = owner.user_id
  join public.workspaces w on w.id = me.workspace_id
  where me.user_id = (select auth.uid()) and me.role = 'client'
    and me.workspace_id <> all ((select public.my_locked_workspaces())::uuid[])
  order by owner.created_at
  limit 1;
$$;

create or replace function public.recent_exercises_for_client(p_limit int default 20)
returns table (exercise_id uuid, last_used timestamptz)
language sql stable security definer set search_path = '' as $$
  select le.exercise_id, max(l.finished_at) as last_used
  from public.workout_logs l
  join public.log_exercises le on le.log_id = l.id
  join public.log_blocks b on b.id = le.block_id
  where l.client_id = (select auth.uid())
    and l.workspace_id <> all ((select public.my_locked_workspaces())::uuid[])
    and l.status = 'completed'
    and (b.kind <> 'choice' or b.picked_exercise_id = le.id)
  group by le.exercise_id
  order by last_used desc, le.exercise_id
  limit least(greatest(coalesce(p_limit, 20), 0), 100);
$$;

-- 8. Pushes ---------------------------------------------------------------------------------------------------------
-- Every push goes through push_outbox (send-push drains it): skip the row for a locked-out client.
create function private.billing_push_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.client_lock_on() and exists (
    select 1 from public.paused_clients p
    join public.workspace_members m on m.workspace_id = p.workspace_id and m.user_id = p.user_id and m.role = 'client'
    where p.user_id = new.user_id) then
    return null;
  end if;
  return new;
end;
$$;
revoke execute on function private.billing_push_guard() from public, anon, authenticated;
create trigger billing_push_guard before insert on public.push_outbox
  for each row execute function private.billing_push_guard();

