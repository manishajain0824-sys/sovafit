-- Coach billing, step 4, part 1: a paused client is locked out (spec 5, 6; step4 must-do 8, 11).
-- Inactive: needs app_config.billing_enforced (false) AND app_config.billing_lock_min_build (new, null) with
-- ios_min_build >= it, so the server only refuses a paused client once every phone in use shows the locked screen
-- (older builds could drop a save the server refuses). Row-level security is not changed; the checks live in triggers.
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
--    coach can't continue or edit a paused client's logged session while billing is enforced.

set local lock_timeout = '5s';

create schema if not exists private;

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
    'community_posts', 'community_comments', 'community_reactions'] loop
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
  elsif tg_table_name in ('workouts', 'program_assignments', 'client_tasks', 'client_forms', 'assessments',
                          'nutrition_targets', 'workout_logs') then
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
