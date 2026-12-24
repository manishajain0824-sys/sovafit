-- "Share without a day": a coach shares a workout with a client with no date. It waits in the client's "Any time" list
-- until the coach takes it back, and can be done as often as they like. Additive: no row is rewritten or deleted.
--
-- The model: ONE undated client row in workouts (any_time = true, "the item"), reusing its blocks, sets, RLS, builder
-- and copy code. Each session is an ordinary workout_logs row that names the item in any_time_workout_id. No dated
-- workout is made per session, so nothing that counts planned workouts by day sees the item or its sessions. The item
-- is never stored in workout_logs.workout_id: refuse_done_plan_change would then stop the coach editing it for good.
--
-- "Give it a day" (give_any_time_a_day) makes an ordinary planned copy that remembers the item (from_any_time_id).
-- "Take back" (take_back_any_time) sets taken_back_at; the row stays, because the coach's calendar needs it to tell a
-- shared workout's finished sessions from ones the client added. So a coach can't delete an item through the API.
--
-- NO FOREIGN KEY on workout_logs.any_time_workout_id or workouts.from_any_time_id, on purpose. A second key between
-- workout_logs and workouts makes every PostgREST embed of one from the other ambiguous, and phones already installed
-- embed workouts!inner(scheduled_on) from workout_logs (fetchLogsForDays): Done and Resume would break on all of them.
-- workout_logs.replaces_workout_id has none for the same reason. Don't add one for tidiness.
--
-- Deploy: this migration first; older phones and the current website are unaffected until something is shared.

set local lock_timeout = '5s';

-- Both tables, locked once and up front, in the order the log save takes them (workout_logs, then workouts): so a save
-- running at that moment can't deadlock with this migration. In a do block because "lock table" on its own is refused
-- unless the migration runner opened an explicit transaction.
do $$ begin
  lock table public.workout_logs, public.workouts in access exclusive mode;
end $$;

-- 1. Columns, checks, indexes --------------------------------------------------------------------------------------------

-- No insert or update grants: authenticated has column grants on workouts, and these columns are not in them. Only the
-- definer functions below write them.
alter table public.workouts
  add column any_time boolean not null default false,
  add column taken_back_at timestamptz,
  add column from_any_time_id uuid;

-- The old check, narrowed to rows that are not Any time items, plus the items' own rule.
alter table public.workouts drop constraint workouts_check;
alter table public.workouts add constraint workouts_day_or_any_time check (
  case when any_time then client_id is not null and scheduled_on is null and assignment_id is null
    else (client_id is null) = (scheduled_on is null) end
);

-- A client has a library workout in the list once; two coaches sharing it at once: the second is refused.
create unique index workouts_any_time_once_idx on public.workouts (client_id, source_workout_id)
  where any_time and taken_back_at is null;
create index workouts_any_time_list_idx on public.workouts (client_id, created_at desc)
  where any_time and taken_back_at is null;

alter table public.workout_logs
  add column any_time_workout_id uuid,
  add constraint workout_logs_any_time_not_swap
    check (any_time_workout_id is null or replaces_workout_id is null);
create index workout_logs_any_time_idx on public.workout_logs (any_time_workout_id) where any_time_workout_id is not null;

comment on table public.workouts is
  'Library workouts (client_id null), clients'' planned workouts (client_id + scheduled_on) and Any time workouts shared without a day (any_time, scheduled_on null). A query for planned workouts must filter by scheduled_on or any_time = false.';
comment on column public.workouts.any_time is
  'Shared without a day: an undated client workout in the client''s Any time list. Written only by definer functions.';
comment on column public.workouts.taken_back_at is
  'When the coach took an Any time workout back (off the client''s list; its sessions stay). Null while shared.';
comment on column public.workouts.from_any_time_id is
  'On a planned copy made by "Give it a day": the Any time workout it came from (workouts.id, no foreign key on purpose).';
comment on column public.workout_logs.any_time_workout_id is
  'The Any time workout (workouts.id, no foreign key on purpose: a second one makes API embeds ambiguous) this session was a go at. Set on the first save only.';

-- 2. An item is taken back, never deleted, by a coach --------------------------------------------------------------------

-- Restrictive: on top of workouts_delete. Account and workspace deletion don't go through RLS.
create policy workouts_keep_any_time on public.workouts as restrictive for delete to authenticated
  using (not any_time);

-- 3. Sharing -------------------------------------------------------------------------------------------------------------

-- Share a library workout with a client without a day. p_new_id is made by the app: a retry with the same id (same
-- client and source) returns it without copying again; the id used for anything else raises 23505. Already in the
-- client's list: 23505 with hint 'already_shared'. 42501 unless p_workout_id is a library workout of a workspace the
-- caller coaches and p_client_id is a current client of it. A paused client: PT429 from the billing pause guard.
create function public.share_workout_any_time(p_new_id uuid, p_workout_id uuid, p_client_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_workspace_id uuid;
  v_existing public.workouts%rowtype;
  v_prev text := coalesce(current_setting('caltracker.system_write', true), '');
  v_rows integer;
begin
  select w.workspace_id into v_workspace_id from public.workouts w where w.id = p_workout_id and w.client_id is null;
  if not found or not public.is_coach_of(v_workspace_id) or not public.is_client_in(v_workspace_id, p_client_id) then
    raise exception 'Only a coach of this workspace can share its library workouts with its clients'
      using errcode = '42501';
  end if;
  if p_new_id is null then
    raise exception 'A workout id is required' using errcode = '22004';
  end if;

  -- A system write, like copy_workout: an untouched copy of the library workout, not a hand edit.
  perform set_config('caltracker.system_write', 'on', true);
  begin
    insert into public.workouts (id, workspace_id, client_id, any_time, source_workout_id, name, notes, source_hash)
    select p_new_id, w.workspace_id, p_client_id, true, w.id, w.name, w.notes, public.workout_content_hash(w.id)
    from public.workouts w where w.id = p_workout_id and w.client_id is null
    on conflict (id) do nothing;
    get diagnostics v_rows = row_count;
  exception when unique_violation then
    raise exception 'This client already has this workout' using errcode = '23505', hint = 'already_shared';
  end;
  if v_rows = 1 then
    perform public.copy_workout_children(p_workout_id, p_new_id);
  end if;
  perform set_config('caltracker.system_write', v_prev, true);
  if v_rows = 1 then
    return p_new_id;
  end if;

  select * into v_existing from public.workouts w where w.id = p_new_id;
  if v_existing.any_time and v_existing.workspace_id = v_workspace_id and v_existing.client_id = p_client_id
     and v_existing.source_workout_id = p_workout_id then
    if v_existing.taken_back_at is not null then
      raise exception 'This workout was taken back' using errcode = '55000', hint = 'taken_back';
    end if;
    return p_new_id;
  end if;
  raise exception 'This workout id is already used for a different workout' using errcode = '23505';
end;
$$;
revoke execute on function public.share_workout_any_time(uuid, uuid, uuid) from public, anon;
grant execute on function public.share_workout_any_time(uuid, uuid, uuid) to authenticated;

-- A workout built on the spot (an assessment's suggested workout) shared without a day: the twin of
-- create_client_workout. The row alone is a definer write, checked here; save_workout then writes its blocks,
-- exercises and sets as the caller, under RLS. It came from no library workout, so "already has it" can't apply.
create function public.share_new_workout_any_time_row(p_workspace_id uuid, p_client_id uuid, p_id uuid, p_name text,
  p_notes text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_existing public.workouts%rowtype;
  v_prev text := coalesce(current_setting('caltracker.system_write', true), '');
  v_rows integer;
begin
  if not public.is_coach_of(p_workspace_id) or not public.is_client_in(p_workspace_id, p_client_id) then
    raise exception 'Only a coach of this workspace can share workouts with its clients' using errcode = '42501';
  end if;
  if p_id is null then
    raise exception 'A workout id is required' using errcode = '22004';
  end if;
  perform set_config('caltracker.system_write', 'on', true);
  insert into public.workouts (id, workspace_id, client_id, any_time, name, notes, customised_at)
  values (p_id, p_workspace_id, p_client_id, true, coalesce(btrim(p_name), ''), p_notes, now())
  on conflict (id) do nothing;
  get diagnostics v_rows = row_count;
  perform set_config('caltracker.system_write', v_prev, true);
  if v_rows = 0 then
    select * into v_existing from public.workouts w where w.id = p_id;
    if not v_existing.any_time or v_existing.workspace_id is distinct from p_workspace_id
       or v_existing.client_id is distinct from p_client_id or v_existing.source_workout_id is not null then
      raise exception 'This workout id is already used for a different workout' using errcode = '23505';
    end if;
    if v_existing.taken_back_at is not null then
      raise exception 'This workout was taken back' using errcode = '55000', hint = 'taken_back';
    end if;
  end if;
end;
$$;
revoke execute on function public.share_new_workout_any_time_row(uuid, uuid, uuid, text, text) from public, anon;
grant execute on function public.share_new_workout_any_time_row(uuid, uuid, uuid, text, text) to authenticated;

create function public.share_new_workout_any_time(p_workspace_id uuid, p_client_id uuid, p_doc jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
begin
  perform public.share_new_workout_any_time_row(p_workspace_id, p_client_id, (p_doc ->> 'id')::uuid, p_doc ->> 'name',
    p_doc ->> 'notes');
  return public.save_workout(p_workspace_id, p_doc);
end;
$$;
revoke execute on function public.share_new_workout_any_time(uuid, uuid, jsonb) from public, anon;
grant execute on function public.share_new_workout_any_time(uuid, uuid, jsonb) to authenticated;

-- create_client_workout_row (latest: 20261120000400) with one change: an id already used by an Any time item is refused
-- like any other id in use. Its retry branch would accept it, and save_workout would then overwrite the item.
create or replace function public.create_client_workout_row(p_workspace_id uuid, p_client_id uuid, p_date date, p_id uuid,
  p_name text, p_notes text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_existing public.workouts%rowtype;
  v_prev text := coalesce(current_setting('caltracker.system_write', true), '');
  v_rows integer;
begin
  if not public.is_coach_of(p_workspace_id) or not public.is_client_in(p_workspace_id, p_client_id) then
    raise exception 'Only a coach of this workspace can add workouts for its clients' using errcode = '42501';
  end if;
  if p_id is null or p_date is null then
    raise exception 'A workout id and a date are required' using errcode = '22004';
  end if;
  perform set_config('caltracker.system_write', 'on', true);
  insert into public.workouts (id, workspace_id, client_id, scheduled_on, assignment_id, source_workout_id, name, notes,
    planned_on, source_hash, customised_at)
  values (p_id, p_workspace_id, p_client_id, p_date, null, null, coalesce(btrim(p_name), ''), p_notes, null, null, now())
  on conflict (id) do nothing;
  get diagnostics v_rows = row_count;
  perform set_config('caltracker.system_write', v_prev, true);
  if v_rows = 0 then
    select * into v_existing from public.workouts w where w.id = p_id;
    if v_existing.workspace_id is distinct from p_workspace_id or v_existing.client_id is distinct from p_client_id
       or v_existing.assignment_id is not null or v_existing.any_time then
      raise exception 'This workout id is already used for a different workout' using errcode = '23505';
    end if;
  end if;
end;
$$;

-- schedule_workout (latest: 20261105000400) with one change: given an Any time item's id it raised nothing and planned
-- nothing, because the item matches a retry's workspace, client and source. Now it is an id in use.
create or replace function public.schedule_workout(p_new_id uuid, p_workout_id uuid, p_client_id uuid, p_date date)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_workspace_id uuid;
  v_existing public.workouts%rowtype;
begin
  select w.workspace_id into v_workspace_id from public.workouts w where w.id = p_workout_id and w.client_id is null;
  if not found or not public.is_coach_of(v_workspace_id) or not public.is_client_in(v_workspace_id, p_client_id) then
    raise exception 'Only a coach of this workspace can schedule its library workouts for its clients'
      using errcode = '42501';
  end if;
  if p_new_id is null or p_date is null then
    raise exception 'A workout id and a date are required' using errcode = '22004';
  end if;

  if public.copy_workout(p_workout_id, p_client_id, p_date, null, p_new_id) is not null then
    return p_new_id;
  end if;

  select * into v_existing from public.workouts w where w.id = p_new_id;
  if v_existing.workspace_id = v_workspace_id and v_existing.client_id = p_client_id
     and v_existing.source_workout_id = p_workout_id and v_existing.assignment_id is null
     and not v_existing.any_time then
    return p_new_id;
  end if;
  raise exception 'This workout id is already used for a different workout' using errcode = '23505';
end;
$$;

-- 4. Give it a day, take it back -----------------------------------------------------------------------------------------

-- Plan a copy of an item, as it is now, on one of the same client's days. The copy is an ordinary single workout, like
-- copy_client_workout's, that remembers the item. The item is unchanged. A retry with the same id returns the copy.
-- 42501 unless the caller coaches the item's workspace and its client is still a client there; 55000 with hint
-- 'taken_back' once it was taken back.
create function public.give_any_time_a_day(p_item_id uuid, p_new_id uuid, p_date date) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_item public.workouts%rowtype;
  v_existing public.workouts%rowtype;
  v_prev text := coalesce(current_setting('caltracker.system_write', true), '');
begin
  select * into v_item from public.workouts w where w.id = p_item_id and w.any_time;
  if not found or not public.is_coach_of(v_item.workspace_id)
     or not public.is_client_in(v_item.workspace_id, v_item.client_id) then
    raise exception 'Only a coach of this workspace can plan its clients'' workouts' using errcode = '42501';
  end if;
  if p_new_id is null or p_date is null then
    raise exception 'A workout id and a date are required' using errcode = '22004';
  end if;

  -- Waits for a take back under way, and is then refused (a retry of a copy already made is not).
  select * into v_item from public.workouts w where w.id = p_item_id for share;
  if v_item.taken_back_at is not null
     and not exists (select 1 from public.workouts w where w.id = p_new_id and w.from_any_time_id = p_item_id) then
    raise exception 'This workout was taken back' using errcode = '55000', hint = 'taken_back';
  end if;

  perform set_config('caltracker.system_write', 'on', true);
  insert into public.workouts (id, workspace_id, client_id, scheduled_on, source_workout_id, name, notes, customised_at,
    from_any_time_id)
  values (p_new_id, v_item.workspace_id, v_item.client_id, p_date, v_item.source_workout_id, v_item.name, v_item.notes,
    now(), v_item.id)
  on conflict (id) do nothing;
  if not found then
    perform set_config('caltracker.system_write', v_prev, true);
    select * into v_existing from public.workouts w where w.id = p_new_id;
    if v_existing.from_any_time_id = p_item_id and v_existing.scheduled_on = p_date then
      return p_new_id;
    end if;
    raise exception 'This workout id is already used for a different workout' using errcode = '23505';
  end if;
  perform public.copy_workout_children(p_item_id, p_new_id);
  perform set_config('caltracker.system_write', v_prev, true);
  return p_new_id;
end;
$$;
revoke execute on function public.give_any_time_a_day(uuid, uuid, date) from public, anon;
grant execute on function public.give_any_time_a_day(uuid, uuid, date) to authenticated;

-- Take an item back: off the client's list, its sessions and planned copies stay. Refused (55000, hint 'in_progress')
-- while the client is in a session of it. "for update" against the "for key share" of a session's first save: either
-- the session is saved first and this is refused, or this goes first and the session still saves. Already taken back:
-- nothing to do. 42501 unless the caller coaches the item's workspace and its client is still a client there.
create function public.take_back_any_time(p_item_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_item public.workouts%rowtype;
begin
  select * into v_item from public.workouts w where w.id = p_item_id and w.any_time;
  if not found or not public.is_coach_of(v_item.workspace_id)
     or not public.is_client_in(v_item.workspace_id, v_item.client_id) then
    raise exception 'Only a coach of this workspace can take back its clients'' workouts' using errcode = '42501';
  end if;
  perform 1 from public.workouts w where w.id = p_item_id for update;
  if exists (select 1 from public.workout_logs l where l.any_time_workout_id = p_item_id and l.status = 'in_progress') then
    raise exception 'The client is doing this workout now' using errcode = '55000', hint = 'in_progress';
  end if;
  update public.workouts w set taken_back_at = now() where w.id = p_item_id and w.taken_back_at is null;
end;
$$;
revoke execute on function public.take_back_any_time(uuid) from public, anon;
grant execute on function public.take_back_any_time(uuid) to authenticated;

-- 5. private.save_workout_log_tree_as (the 20261208500000 version): the Any time link --------------------------------------

-- The doc gains an optional "anyTimeWorkoutId". Only the link steps are new; a doc without it that names no item and
-- no copy of one saves exactly as before.
create or replace function private.save_workout_log_tree_as(p_doc jsonb, p_client uuid, p_logger uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := p_client; -- the log's client (the caller for a client save)
  v_log_id uuid := (p_doc ->> 'id')::uuid;
  v_revision integer := (p_doc ->> 'revision')::integer;
  v_status public.log_status := (p_doc ->> 'status')::public.log_status;
  v_doc_workout_id uuid := (p_doc ->> 'workoutId')::uuid;
  v_blocks jsonb := coalesce(p_doc -> 'blocks', '[]'::jsonb);
  v_sections jsonb := case when jsonb_typeof(p_doc -> 'sections') = 'array' then p_doc -> 'sections' else '[]'::jsonb end;
  v_section_id uuid;
  v_log public.workout_logs%rowtype;
  v_exists boolean;
  v_plan public.workouts%rowtype;
  v_workout_id uuid;
  -- The Any time workout this session is a go at: what the doc names, the locked item, and the link to store.
  v_doc_item_id uuid := (p_doc ->> 'anyTimeWorkoutId')::uuid;
  v_item public.workouts%rowtype;
  v_item_id uuid;
  v_workspace_id uuid;
  v_workspaces uuid[];
  v_finished_at timestamptz;
  v_auto_finished boolean;
  v_block jsonb;
  v_block_pos bigint;
  v_block_id uuid;
  v_ex jsonb;
  v_ex_pos bigint;
  v_ex_id uuid;
  v_set jsonb;
  v_set_pos bigint;
  v_set_id uuid;
  v_set_type public.set_type;
  v_t_incline numeric;
  v_a_incline numeric;
  v_t_level smallint;
  v_a_level smallint;
  v_rest smallint;
  v_to_failure boolean;
  v_bad text;
  v_block_ids uuid[];
  v_ex_ids uuid[];
  v_set_ids uuid[];
  v_final_save boolean := false;
  -- A log from an older build has no "eachSide": its exercises keep what they had.
  v_has_opts boolean;
  -- A log from a build before Weight per side has no "weightPerSide": its exercises keep theirs.
  v_has_wps boolean;
  -- A log from a build before Undo of a swap has no "swappedFrom": its exercises keep theirs.
  v_has_sf boolean;
  v_sf jsonb;
  v_lib public.tracking_type;
  v_legacy public.tracking_type;
  v_override public.tracking_type;
begin
  if v_uid is null or p_logger is null then
    raise exception 'Sign in to save a workout.' using errcode = '42501';
  end if;
  if v_log_id is null or v_revision is null or v_status is null or jsonb_typeof(v_blocks) <> 'array' then
    raise exception 'A workout log needs an id, a status, a revision and blocks.' using errcode = '22023';
  end if;

  -- One save per log id at a time (two quick saves of a brand-new log would otherwise both insert).
  perform pg_advisory_xact_lock(hashtextextended('save_workout_log:' || v_log_id::text, 0));

  select * into v_log from public.workout_logs l where l.id = v_log_id for update;
  v_exists := found;
  if v_exists and v_log.client_id <> v_uid then
    raise exception 'This workout belongs to someone else.' using errcode = '42501';
  end if;

  if v_doc_workout_id is not null then
    select * into v_plan from public.workouts w where w.id = v_doc_workout_id;
    if found then
      if v_plan.client_id is distinct from v_uid then
        raise exception 'This workout is not planned for you.' using errcode = '42501';
      end if;
      if v_plan.any_time then
        -- An item is never stored in workout_id (the done-plan lock would stop the coach editing it): it is the link.
        v_doc_item_id := coalesce(v_doc_item_id, v_plan.id);
      else
        v_workout_id := v_plan.id;
      end if;
    end if;
  end if;

  -- The Any time link, decided on the first save only (later saves keep it, like workout_id). "for key share" waits for
  -- a take_back_any_time under way, and makes a later one wait for this save.
  if not v_exists and v_doc_item_id is not null then
    -- Started from the list. A taken-back item still counts: the client may have started it with no signal.
    select * into v_item from public.workouts w
    where w.id = v_doc_item_id and w.any_time and w.client_id = v_uid for key share;
    if found then
      if v_workout_id is not null and v_plan.workspace_id <> v_item.workspace_id then
        raise exception 'This workout is not shared with you.' using errcode = '42501';
      end if;
      v_item_id := v_item.id;
    elsif exists (select 1 from public.workouts w where w.id = v_doc_item_id) then
      raise exception 'This workout is not shared with you.' using errcode = '42501';
    end if;
    -- An id that is gone (like a workoutId that is gone): saved without the link, or the phone would retry for ever.
  end if;
  if not v_exists and v_item_id is null and v_workout_id is not null and v_plan.from_any_time_id is not null then
    -- Started from the day the coach gave it: the same workout, so the link too, unless it was taken back.
    select * into v_item from public.workouts w
    where w.id = v_plan.from_any_time_id and w.any_time and w.client_id = v_uid for key share;
    if found and v_item.taken_back_at is null then
      v_item_id := v_item.id;
    end if;
  end if;

  if v_exists then
    v_workspace_id := v_log.workspace_id;
    if v_workout_id is not null and v_plan.workspace_id <> v_workspace_id then
      raise exception 'This workout is not planned for you.' using errcode = '42501';
    end if;
  elsif v_workout_id is not null then
    v_workspace_id := v_plan.workspace_id;
  elsif v_item_id is not null then
    v_workspace_id := v_item.workspace_id;
  else
    select array_agg(m.workspace_id) into v_workspaces
    from public.workspace_members m where m.user_id = v_uid and m.role = 'client'
      -- A coach's unplanned log goes in the workspace they coach the client in.
      and (p_logger = v_uid or exists (select 1 from public.workspace_members c
        where c.workspace_id = m.workspace_id and c.user_id = p_logger and c.role in ('owner', 'staff')));
    if coalesce(cardinality(v_workspaces), 0) = 0 and p_logger <> v_uid then
      raise exception 'Only a coach of this client can log their workout.' using errcode = '42501';
    end if;
    if coalesce(cardinality(v_workspaces), 0) = 0 then
      raise exception 'Only a current client of this coach can save workouts.'
        using errcode = '42501', hint = 'not_a_client';
    end if;
    if cardinality(v_workspaces) <> 1 then
      raise exception 'You need exactly one coach to log a workout without a plan.' using errcode = '42501';
    end if;
    v_workspace_id := v_workspaces[1];
  end if;

  -- A coach logs only for a client of a workspace they coach. Checked before the client check, so another
  -- workspace's coach (or another client) gets the plain refusal, never the removed-client hint.
  if p_logger <> v_uid and not exists (select 1 from public.workspace_members c
      where c.workspace_id = v_workspace_id and c.user_id = p_logger and c.role in ('owner', 'staff')) then
    raise exception 'Only a coach of this client can log their workout.' using errcode = '42501';
  end if;

  if not public.is_client_in(v_workspace_id, v_uid) then
    raise exception 'Only a current client of this coach can save workouts.'
      using errcode = '42501', hint = 'not_a_client';
  end if;

  if v_revision < 1 then
    raise exception 'Revision must be at least 1.' using errcode = '23514';
  end if;

  -- Single active logger: only the person logging a workout changes it (take_over_workout_log,
  -- hand_back_workout_log and reclaim_workout_log move it). Not an error, like a stale save: the other side
  -- adopts the server copy and never pushes its own (loggedByOther). A log whose logger's account was deleted
  -- (logged_by null) stays the client's.
  if v_exists and coalesce(v_log.logged_by, v_log.client_id) <> p_logger then
    -- The final save of whoever logged it just before a take over (sets ticked on the phone, not yet uploaded):
    -- applied once, while the log is still in progress and the new holder has saved nothing since the take over
    -- (their first save clears taken_over_from). Nothing the new holder did can be lost, and the answer still says
    -- loggedByOther, so the phone then shows the coach's copy. A finish or discard is not a final save.
    if not (coalesce(v_log.taken_over_from = p_logger, false) and v_log.status = 'in_progress' and v_status = 'in_progress'
        and v_revision > v_log.revision) then
      return jsonb_build_object('applied', false, 'revision', v_log.revision, 'status', v_log.status,
        'loggedByOther', true);
    end if;
    v_final_save := true;
    -- Stored 1000 above the take over's revision (as hand back and reclaim do): the coach's page counts its own
    -- revisions up from the take over's, so without the jump a coach save could rank above this one and replace the
    -- whole log, dropping the client's sets. With it, the coach's next save is stale: the page reloads this copy and
    -- re-applies its own edits on top.
    v_revision := greatest(v_revision, v_log.revision + 1000);
  end if;

  -- A coach starts a session only for today's workout or a missed one, never a later day's (the client's today,
  -- the same day Live Sync uses: public.client_today).
  if not v_exists and p_logger <> v_uid and v_workout_id is not null and v_plan.scheduled_on is not null
      and v_plan.scheduled_on > public.client_today(v_uid, v_workspace_id) then
    raise exception 'This workout is on a later day. Log it on the day.' using errcode = '22023', hint = 'future_workout';
  end if;

  -- Stale, repeated or locked: keep the server copy and tell the phone to adopt it.
  if v_exists and (
    v_revision <= v_log.revision
    or not (
      v_log.status = 'in_progress'
      or (v_log.auto_finished and v_log.corrected_at is null)
    )
  ) then
    return jsonb_build_object('applied', false, 'revision', v_log.revision, 'status', v_log.status);
  end if;

  -- Document guards, before any write. Messages match WorkoutLogDoc / WorkoutDoc in packages/shared.
  if v_status = 'completed'
     and not jsonb_path_exists(v_blocks, '$[*].exercises[*].sets[*] ? (@.completedAt != null)') then
    raise exception 'Complete at least one set to finish.' using errcode = '23514';
  end if;
  for v_block in select value from jsonb_array_elements(v_blocks) loop
    if v_block ->> 'kind' = 'superset' and coalesce(jsonb_array_length(v_block -> 'exercises'), 0) < 2 then
      raise exception 'A superset needs at least two exercises.' using errcode = '23514';
    end if;
    if v_block ->> 'sectionId' is not null and not exists (
      select 1 from jsonb_array_elements(v_sections) s where s.value ->> 'id' = v_block ->> 'sectionId'
    ) then
      raise exception 'Unknown section.' using errcode = '23514';
    end if;
    if v_block ->> 'kind' = 'choice'
       and coalesce(jsonb_array_length(v_block -> 'exercises'), 0) not between 2 and 5 then
      raise exception 'A pick-one group needs 2 to 5 exercises.' using errcode = '23514';
    end if;
    if v_block ->> 'pickedExerciseId' is not null then
      if v_block ->> 'kind' is distinct from 'choice' then
        raise exception 'Only a pick-one group can have a pick.' using errcode = '23514';
      end if;
      if not jsonb_path_exists(v_block, '$.exercises[*] ? (@.id == $p)',
          jsonb_build_object('p', v_block ->> 'pickedExerciseId')) then
        raise exception 'The pick must be one of the group''s exercises.' using errcode = '23514';
      end if;
    end if;
    -- Only the picked option may have done sets, so everything that counts done sets ignores the others.
    if v_block ->> 'kind' = 'choice' and jsonb_path_exists(v_block,
        '$.exercises[*] ? (@.id != $p || $p == null).sets[*] ? (@.completedAt != null)',
        jsonb_build_object('p', v_block -> 'pickedExerciseId')) then
      raise exception 'Only the picked option can have done sets.' using errcode = '23514';
    end if;
    for v_ex in select value from jsonb_array_elements(coalesce(v_block -> 'exercises', '[]'::jsonb)) loop
      if coalesce(jsonb_array_length(v_ex -> 'sets'), 0) = 0 then
        raise exception 'Every exercise needs at least one set.' using errcode = '23514';
      end if;
      -- Substitutes: the exercise's own fields and sets are the option being done; the options are a planned
      -- snapshot. A log saved before substitutes has neither key.
      if v_ex ? 'substituteOptions' and jsonb_typeof(v_ex -> 'substituteOptions') is distinct from 'array'
         or coalesce(jsonb_array_length(case when jsonb_typeof(v_ex -> 'substituteOptions') = 'array'
              then v_ex -> 'substituteOptions' end), 0) > 4 then
        raise exception 'An exercise has at most 4 substitute options.' using errcode = '23514';
      end if;
      if v_ex ->> 'substituteId' is not null and not jsonb_path_exists(v_ex,
          '$.substituteOptions[*] ? (@.substituteId == $p)', jsonb_build_object('p', v_ex ->> 'substituteId')) then
        raise exception 'The substitute must be one of the options.' using errcode = '23514';
      end if;
      if jsonb_path_exists(v_ex, '$.substituteOptions[*].sets[*] ? (@.completedAt != null)') then
        raise exception 'Only the exercise being done can have done sets.' using errcode = '23514';
      end if;
      -- The shape of LogSubstituteOption, so the coach's page and the phone can always read the options back.
      if jsonb_typeof(v_ex -> 'substituteOptions') = 'array' and exists (
        select 1 from jsonb_array_elements(v_ex -> 'substituteOptions') o(v)
        where not (
          jsonb_typeof(o.v) = 'object'
          and (o.v -> 'substituteId' = 'null'::jsonb or (jsonb_typeof(o.v -> 'substituteId') = 'string'
            and public.uuid_text_ok(o.v ->> 'substituteId')))
          and jsonb_typeof(o.v -> 'exerciseId') = 'string'
          and public.uuid_text_ok(o.v ->> 'exerciseId')
          and jsonb_typeof(o.v -> 'exerciseName') = 'string'
          and o.v ->> 'trackingType' in (select t::text from unnest(enum_range(null::public.tracking_type)) t)
          and (o.v -> 'note' is null or o.v -> 'note' = 'null'::jsonb
            or (jsonb_typeof(o.v -> 'note') = 'string' and char_length(o.v ->> 'note') <= 500))
          and jsonb_typeof(o.v -> 'sets') = 'array' and jsonb_array_length(o.v -> 'sets') between 1 and 30
          and not exists (select 1 from jsonb_array_elements(o.v -> 'sets') s(v)
            where jsonb_typeof(s.v) <> 'object' or coalesce(s.v ->> 'setType', '') not in ('normal', 'warmup', 'drop')
              or jsonb_typeof(s.v -> 'target') <> 'object')
        )
      ) then
        raise exception 'A substitute option is not valid.' using errcode = '23514';
      end if;
      if v_ex -> 'sets' -> 0 ->> 'setType' = 'drop' then
        raise exception 'A drop set must follow a normal or warm-up set.' using errcode = '23514';
      end if;
      for v_set in select value from jsonb_array_elements(v_ex -> 'sets') loop
        if v_set ->> 'setType' = 'drop' and coalesce((v_set -> 'target' ->> 'restSeconds')::integer, 0) <> 0 then
          raise exception 'A drop set has no rest.' using errcode = '23514';
        end if;
        if coalesce((v_set -> 'target' ->> 'toFailure')::boolean, false) and v_set ->> 'setType' = 'warmup' then
          raise exception 'A warm-up can''t be "to failure".' using errcode = '23514';
        end if;
      end loop;
    end loop;
  end loop;

  select coalesce(array_agg(x #>> '{}'), '{}')::uuid[] into v_block_ids from jsonb_path_query(v_blocks, '$[*].id') x;
  select coalesce(array_agg(x #>> '{}'), '{}')::uuid[] into v_ex_ids from jsonb_path_query(v_blocks, '$[*].exercises[*].id') x;
  select coalesce(array_agg(x #>> '{}'), '{}')::uuid[] into v_set_ids
  from jsonb_path_query(v_blocks, '$[*].exercises[*].sets[*].id') x;

  select ids.id::text into v_bad
  from (select unnest(v_block_ids) as id union all select unnest(v_ex_ids) union all select unnest(v_set_ids)) ids
  group by ids.id having count(*) > 1 limit 1;
  if v_bad is not null then
    raise exception 'Row % appears twice in the log.', v_bad using errcode = '23514';
  end if;

  -- No id may name another log's row.
  select x.id::text into v_bad from (
    select b.id from public.log_blocks b where b.id = any (v_block_ids) and b.log_id <> v_log_id
    union all select e.id from public.log_exercises e where e.id = any (v_ex_ids) and e.log_id <> v_log_id
    union all select s.id from public.log_sets s where s.id = any (v_set_ids) and s.log_id <> v_log_id
  ) x limit 1;
  if v_bad is not null then
    raise exception 'Row % belongs to another log.', v_bad using errcode = '23514';
  end if;

  select x.ex into v_bad from (
    select jsonb_path_query(v_blocks, '$[*].exercises[*].exerciseId') #>> '{}' as ex
    union select jsonb_path_query(v_blocks, '$[*].exercises[*].swappedFromExerciseId ? (@ != null)') #>> '{}'
  ) x where not public.exercise_usable_in(x.ex::uuid, v_workspace_id) limit 1;
  if v_bad is not null then
    raise exception 'Exercise % is not available in this workspace.', v_bad using errcode = '42501';
  end if;

  -- The log row. Completed always has finished_at (a table check), even when the doc left it out.
  v_finished_at := (p_doc ->> 'finishedAt')::timestamptz;
  if v_status = 'completed' then
    v_finished_at := coalesce(v_finished_at, now());
  end if;
  if v_status <> 'in_progress' and (not v_exists or v_log.status = 'in_progress' or v_log.auto_finished) then
    v_auto_finished := coalesce((p_doc ->> 'autoFinished')::boolean, false);
  elsif v_exists then
    v_auto_finished := v_log.auto_finished;
  else
    v_auto_finished := false;
  end if;

  if v_exists then
    -- workout_id, any_time_workout_id, started_at and the owner columns stay as first saved.
    update public.workout_logs l set
      name = btrim(p_doc ->> 'name'),
      status = v_status,
      finished_at = v_finished_at,
      -- A final save keeps the take over's time: the coach's 20 minutes count from then.
      last_activity_at = case when v_final_save then v_log.last_activity_at when p_logger <> v_uid then now()
        else least(coalesce((p_doc ->> 'lastActivityAt')::timestamptz, now()), now()) end,
      taken_over_from = null,
      auto_finished = v_auto_finished,
      revision = v_revision,
      notes = p_doc ->> 'notes'
    where l.id = v_log_id;
  else
    if v_item_id is not null and v_workout_id is null then
      -- Started from the list on a day the coach also planned it: this session is that day's workout. The day is the
      -- client's own day the session started on. Not a copy already started, done or swapped for something else.
      select w.id into v_workout_id from public.workouts w
      where w.client_id = v_uid and w.workspace_id = v_workspace_id and w.from_any_time_id = v_item_id
        and w.scheduled_on = (coalesce((p_doc ->> 'startedAt')::timestamptz, now())
          at time zone coalesce(public.client_zone(v_uid, v_workspace_id), 'UTC'))::date
        and not exists (select 1 from public.workout_logs l
          where (l.workout_id = w.id or l.replaces_workout_id = w.id) and l.status <> 'discarded')
        and not exists (select 1 from public.planned_swaps s where s.workout_id = w.id)
      order by w.created_at, w.id limit 1
      for key share of w;
    end if;
    insert into public.workout_logs (id, workspace_id, client_id, workout_id, any_time_workout_id, name, status, started_at,
      finished_at, last_activity_at, auto_finished, logged_by, revision, notes)
    values (v_log_id, v_workspace_id, v_uid, v_workout_id, v_item_id, btrim(p_doc ->> 'name'), v_status,
      coalesce((p_doc ->> 'startedAt')::timestamptz, now()), v_finished_at,
      case when p_logger <> v_uid then now()
        else least(coalesce((p_doc ->> 'lastActivityAt')::timestamptz, now()), now()) end,
      v_auto_finished, p_logger, v_revision, p_doc ->> 'notes');
  end if;

  -- The tree. Owner columns come from inherit_log_owner; each update is guarded to rows of this log.
  for v_block, v_block_pos in select value, ordinality - 1 from jsonb_array_elements(v_blocks) with ordinality loop
    v_block_id := (v_block ->> 'id')::uuid;
    v_section_id := (v_block ->> 'sectionId')::uuid;

    insert into public.log_blocks (id, log_id, position, kind, section_id, section_name, picked_exercise_id)
    values (v_block_id, v_log_id, v_block_pos, (v_block ->> 'kind')::public.block_kind, v_section_id,
      (select btrim(s.value ->> 'name') from jsonb_array_elements(v_sections) s
        where s.value ->> 'id' = v_block ->> 'sectionId' limit 1),
      (v_block ->> 'pickedExerciseId')::uuid)
    on conflict (id) do update set position = excluded.position, kind = excluded.kind,
        section_id = excluded.section_id, section_name = excluded.section_name,
        picked_exercise_id = excluded.picked_exercise_id
      where public.log_blocks.log_id = excluded.log_id
        and (public.log_blocks.position, public.log_blocks.kind, public.log_blocks.section_id,
             public.log_blocks.section_name, public.log_blocks.picked_exercise_id)
          is distinct from (excluded.position, excluded.kind, excluded.section_id, excluded.section_name,
             excluded.picked_exercise_id);
    if not found and not exists (select 1 from public.log_blocks b where b.id = v_block_id and b.log_id = v_log_id) then
      raise exception 'Row % belongs to another log.', v_block_id using errcode = '23514';
    end if;

    for v_ex, v_ex_pos in select value, ordinality - 1 from jsonb_array_elements(v_block -> 'exercises') with ordinality loop
      v_ex_id := (v_ex ->> 'id')::uuid;
      v_has_opts := v_ex ? 'eachSide';
      v_has_wps := v_ex ? 'weightPerSide';
      v_has_sf := v_ex ? 'swappedFrom';
      v_sf := case when jsonb_typeof(v_ex -> 'swappedFrom') = 'object' and octet_length((v_ex -> 'swappedFrom')::text) <= 65536
        then v_ex -> 'swappedFrom' end;
      -- What the plan measured, when it differs from the exercise's library kind (null follows the library).
      -- As in save_workout: the library kind newer builds track, and any pick that has a type (cardio keeps its kind).
      select e.tracking_type, coalesce(e.tracking_type_v2, e.tracking_type) into v_legacy, v_lib
      from public.exercises e where e.id = (v_ex ->> 'exerciseId')::uuid;
      v_override := case
        when v_lib is null or v_lib in ('cardio', 'cardio_incline', 'cardio_level') or v_ex ->> 'trackingType' is null
          or v_ex ->> 'trackingType' not in ('weight_reps', 'reps', 'time', 'weight_time', 'weight', 'reps_time',
            'weight_reps_time', 'distance', 'weight_distance')
          or v_ex ->> 'trackingType' = v_lib::text then null
        -- A build from before tracking_type_v2 sends the older kind for such an exercise (Suitcase Carry: "distance")
        -- whatever the coach planned. It is a pick only when the plan (this workspace's, same exercise) or this log
        -- already has exactly that; otherwise it follows the library, as before.
        when v_ex ->> 'trackingType' = v_legacy::text and not exists (
            select 1 from public.workout_exercises we
            where we.id = (v_ex ->> 'plannedWorkoutExerciseId')::uuid and we.exercise_id = (v_ex ->> 'exerciseId')::uuid
              and we.workspace_id = v_workspace_id and we.tracking_type = v_legacy)
          and not exists (
            select 1 from public.log_exercises le
            where le.id = (v_ex ->> 'id')::uuid and le.log_id = v_log_id
              and le.exercise_id = (v_ex ->> 'exerciseId')::uuid and le.tracking_type = v_legacy) then null
        else (v_ex ->> 'trackingType')::public.tracking_type end;

      -- Moved to another block of this log: re-insert it there (its sets follow below).
      delete from public.log_exercises e where e.id = v_ex_id and e.log_id = v_log_id and e.block_id <> v_block_id;

      insert into public.log_exercises (id, block_id, position, exercise_id, planned_workout_exercise_id,
        swapped_from_exercise_id, note, tracking_type, each_side, tempo, substitute_id, substitute_options, weight_per_side,
        swapped_from)
      values (v_ex_id, v_block_id, v_ex_pos, (v_ex ->> 'exerciseId')::uuid,
        (v_ex ->> 'plannedWorkoutExerciseId')::uuid, (v_ex ->> 'swappedFromExerciseId')::uuid, v_ex ->> 'note',
        v_override, coalesce(case when jsonb_typeof(v_ex -> 'eachSide') = 'boolean' then (v_ex ->> 'eachSide')::boolean end, false),
        -- A tempo that isn't valid is dropped rather than refusing the save (the phone would drop the workout).
        case when v_ex ->> 'tempo' ~ '^[0-9X]-[0-9X]-[0-9X]-[0-9X]$' then v_ex ->> 'tempo' end,
        (v_ex ->> 'substituteId')::uuid,
        -- Only the exercise actually done must be usable. An option whose exercise is not (say the coach deleted
        -- that custom exercise mid-workout) is left out rather than refusing the save, which the phone would treat
        -- as final and drop the workout.
        (select coalesce(jsonb_agg(o.value order by o.ordinality), '[]'::jsonb)
           from jsonb_array_elements(coalesce(v_ex -> 'substituteOptions', '[]'::jsonb)) with ordinality o
           where public.exercise_usable_in((o.value ->> 'exerciseId')::uuid, v_workspace_id)),
        case when v_has_wps
          then coalesce(case when jsonb_typeof(v_ex -> 'weightPerSide') = 'boolean' then (v_ex ->> 'weightPerSide')::boolean end,
            false)
          -- A build from before Weight per side doesn't send it: take the plan's, so the coach still sees "/ side".
          -- Only while the exercise is the planned one itself (a swap or substitute never inherits it), and only from
          -- this workspace's plan.
          else coalesce((select we.weight_per_side from public.workout_exercises we
            where we.id = (v_ex ->> 'plannedWorkoutExerciseId')::uuid and we.exercise_id = (v_ex ->> 'exerciseId')::uuid
              and we.workspace_id = v_workspace_id), false) end,
        v_sf)
      on conflict (id) do update set position = excluded.position, exercise_id = excluded.exercise_id,
          planned_workout_exercise_id = excluded.planned_workout_exercise_id,
          swapped_from_exercise_id = excluded.swapped_from_exercise_id, note = excluded.note,
          substitute_id = excluded.substitute_id, substitute_options = excluded.substitute_options,
          tracking_type = case when v_has_opts then excluded.tracking_type else public.log_exercises.tracking_type end,
          each_side = case when v_has_opts then excluded.each_side else public.log_exercises.each_side end,
          tempo = case when v_has_opts then excluded.tempo else public.log_exercises.tempo end,
          -- Without the key: a swap or substitute on an older build (another exercise) takes the plan's value worked out
          -- above (false unless it is the planned exercise again) rather than keeping "/ side" on the wrong exercise.
          weight_per_side = case when v_has_wps then excluded.weight_per_side
            when excluded.exercise_id <> public.log_exercises.exercise_id then excluded.weight_per_side
            else public.log_exercises.weight_per_side end,
          swapped_from = case when v_has_sf then excluded.swapped_from else public.log_exercises.swapped_from end
        where public.log_exercises.log_id = excluded.log_id
          and ((public.log_exercises.position, public.log_exercises.exercise_id,
               public.log_exercises.planned_workout_exercise_id, public.log_exercises.swapped_from_exercise_id,
               public.log_exercises.note, public.log_exercises.substitute_id, public.log_exercises.substitute_options)
            is distinct from (excluded.position, excluded.exercise_id, excluded.planned_workout_exercise_id,
               excluded.swapped_from_exercise_id, excluded.note, excluded.substitute_id, excluded.substitute_options)
            or v_has_opts and (public.log_exercises.tracking_type, public.log_exercises.each_side, public.log_exercises.tempo)
              is distinct from (excluded.tracking_type, excluded.each_side, excluded.tempo)
            or v_has_wps and public.log_exercises.weight_per_side is distinct from excluded.weight_per_side
            or v_has_sf and public.log_exercises.swapped_from is distinct from excluded.swapped_from);
      if not found and not exists (
        select 1 from public.log_exercises e where e.id = v_ex_id and e.log_id = v_log_id and e.block_id = v_block_id
      ) then
        raise exception 'Row % belongs to another log.', v_ex_id using errcode = '23514';
      end if;

      for v_set, v_set_pos in select value, ordinality - 1 from jsonb_array_elements(v_ex -> 'sets') with ordinality loop
        v_set_id := (v_set ->> 'id')::uuid;
        v_set_type := (v_set ->> 'setType')::public.set_type;
        v_rest := (v_set -> 'target' ->> 'restSeconds')::smallint;
        v_to_failure := coalesce((v_set -> 'target' ->> 'toFailure')::boolean, false);
        -- Incline % and machine level (cardio), planned and done. A save without the key (every build before them)
        -- keeps what the set has; a value that isn't a number in range is stored as none, never a refused save (the
        -- phone treats a refusal as final and would drop the workout).
        v_t_incline := case when jsonb_typeof(v_set -> 'target') = 'object' and v_set -> 'target' ? 'inclinePct'
          then case when jsonb_typeof(v_set -> 'target' -> 'inclinePct') = 'number' and (v_set -> 'target' -> 'inclinePct' #>> '{}')::numeric between 0 and 40
            then round((v_set -> 'target' -> 'inclinePct' #>> '{}')::numeric, 1) end
          else (select s.target_incline_pct from public.log_sets s where s.id = v_set_id and s.log_id = v_log_id) end;
        v_a_incline := case when v_set ? 'actualInclinePct'
          then case when jsonb_typeof(v_set -> 'actualInclinePct') = 'number' and (v_set -> 'actualInclinePct' #>> '{}')::numeric between 0 and 40
            then round((v_set -> 'actualInclinePct' #>> '{}')::numeric, 1) end
          else (select s.actual_incline_pct from public.log_sets s where s.id = v_set_id and s.log_id = v_log_id) end;
        v_t_level := case when jsonb_typeof(v_set -> 'target') = 'object' and v_set -> 'target' ? 'level'
          then case when jsonb_typeof(v_set -> 'target' -> 'level') = 'number' and (v_set -> 'target' -> 'level' #>> '{}')::numeric between 0 and 100
            then round((v_set -> 'target' -> 'level' #>> '{}')::numeric)::smallint end
          else (select s.target_level from public.log_sets s where s.id = v_set_id and s.log_id = v_log_id) end;
        v_a_level := case when v_set ? 'actualLevel'
          then case when jsonb_typeof(v_set -> 'actualLevel') = 'number' and (v_set -> 'actualLevel' #>> '{}')::numeric between 0 and 100
            then round((v_set -> 'actualLevel' #>> '{}')::numeric)::smallint end
          else (select s.actual_level from public.log_sets s where s.id = v_set_id and s.log_id = v_log_id) end;

        delete from public.log_sets s where s.id = v_set_id and s.log_id = v_log_id and s.log_exercise_id <> v_ex_id;

        insert into public.log_sets (id, log_exercise_id, position, set_type, target_reps_min, target_reps_max,
          target_weight_kg, target_duration_s, target_distance_m, to_failure, rest_seconds,
          actual_reps, actual_weight_kg, actual_duration_s, actual_distance_m, completed_at,
          target_incline_pct, actual_incline_pct, target_level, actual_level)
        values (v_set_id, v_ex_id, v_set_pos, v_set_type,
          (v_set -> 'target' ->> 'repsMin')::smallint, (v_set -> 'target' ->> 'repsMax')::smallint,
          (v_set -> 'target' ->> 'weightKg')::numeric, (v_set -> 'target' ->> 'durationS')::integer,
          (v_set -> 'target' ->> 'distanceM')::numeric, v_to_failure, v_rest,
          (v_set ->> 'actualReps')::smallint, (v_set ->> 'actualWeightKg')::numeric,
          (v_set ->> 'actualDurationS')::integer, (v_set ->> 'actualDistanceM')::numeric,
          (v_set ->> 'completedAt')::timestamptz, v_t_incline, v_a_incline, v_t_level, v_a_level)
        on conflict (id) do update set position = excluded.position, set_type = excluded.set_type,
            target_reps_min = excluded.target_reps_min, target_reps_max = excluded.target_reps_max,
            target_weight_kg = excluded.target_weight_kg, target_duration_s = excluded.target_duration_s,
            target_distance_m = excluded.target_distance_m, to_failure = excluded.to_failure,
            rest_seconds = excluded.rest_seconds, actual_reps = excluded.actual_reps,
            actual_weight_kg = excluded.actual_weight_kg, actual_duration_s = excluded.actual_duration_s,
            actual_distance_m = excluded.actual_distance_m, completed_at = excluded.completed_at,
            target_incline_pct = excluded.target_incline_pct, actual_incline_pct = excluded.actual_incline_pct,
            target_level = excluded.target_level, actual_level = excluded.actual_level
          where public.log_sets.log_id = excluded.log_id
            and (public.log_sets.position, public.log_sets.set_type, public.log_sets.target_reps_min,
                 public.log_sets.target_reps_max, public.log_sets.target_weight_kg, public.log_sets.target_duration_s,
                 public.log_sets.target_distance_m, public.log_sets.to_failure, public.log_sets.rest_seconds,
                 public.log_sets.actual_reps, public.log_sets.actual_weight_kg, public.log_sets.actual_duration_s,
                 public.log_sets.actual_distance_m, public.log_sets.completed_at, public.log_sets.target_incline_pct,
                 public.log_sets.actual_incline_pct, public.log_sets.target_level, public.log_sets.actual_level)
              is distinct from (excluded.position, excluded.set_type, excluded.target_reps_min,
                 excluded.target_reps_max, excluded.target_weight_kg, excluded.target_duration_s,
                 excluded.target_distance_m, excluded.to_failure, excluded.rest_seconds, excluded.actual_reps,
                 excluded.actual_weight_kg, excluded.actual_duration_s, excluded.actual_distance_m,
                 excluded.completed_at, excluded.target_incline_pct, excluded.actual_incline_pct, excluded.target_level,
                 excluded.actual_level);
        if not found and not exists (
          select 1 from public.log_sets s where s.id = v_set_id and s.log_id = v_log_id and s.log_exercise_id = v_ex_id
        ) then
          raise exception 'Row % belongs to another log.', v_set_id using errcode = '23514';
        end if;
      end loop;
    end loop;
  end loop;

  -- Rows of this log that the doc no longer has.
  delete from public.log_sets s where s.log_id = v_log_id and not (s.id = any (v_set_ids));
  delete from public.log_exercises e where e.log_id = v_log_id and not (e.id = any (v_ex_ids));
  delete from public.log_blocks b where b.log_id = v_log_id and not (b.id = any (v_block_ids));

  if v_final_save then
    return jsonb_build_object('applied', true, 'revision', v_revision, 'status', v_status, 'loggedByOther', true);
  end if;
  return jsonb_build_object('applied', true, 'revision', v_revision, 'status', v_status);
end;
$$;

-- 6. apply_log_swap (the 20261208950000 version): an Any time session is never a swap --------------------------------------

-- The table check forbids both on one log; here the swap is dropped, so the save is never refused (the phone treats a
-- refusal as final and would lose the workout).
create or replace function private.apply_log_swap(p_log_id uuid, p_client uuid, p_swap jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_log public.workout_logs%rowtype;
  v_target uuid;
  v_kind text;
  v_ok boolean := false;
begin
  select * into v_log from public.workout_logs l where l.id = p_log_id and l.client_id = p_client;
  if not found then
    return;
  end if;
  if jsonb_typeof(p_swap) = 'object' and jsonb_typeof(p_swap -> 'replacesWorkoutId') = 'string'
      and public.uuid_text_ok(p_swap ->> 'replacesWorkoutId') and p_swap ->> 'kind' in ('past', 'own') then
    v_target := (p_swap ->> 'replacesWorkoutId')::uuid;
    v_kind := p_swap ->> 'kind';
  end if;
  -- The same swap as stored stays, whatever today is now.
  if v_target is not null and v_target = v_log.replaces_workout_id and v_kind = v_log.swap_kind then
    return;
  end if;
  if v_target is not null and v_log.workout_id is null and v_log.any_time_workout_id is null then
    v_ok := exists (
      select 1 from public.workouts w
      where w.id = v_target and w.client_id = p_client and w.workspace_id = v_log.workspace_id
        and w.scheduled_on between public.client_today(p_client, v_log.workspace_id) - 1
          and public.client_today(p_client, v_log.workspace_id) + 1
    ) and (
      exists (
        select 1 from public.client_settings s
        where s.workspace_id = v_log.workspace_id and s.user_id = p_client and s.allow_workout_swap
      )
      -- The coach's alternate for that day, chosen through set_planned_swap (which checked it), done as written: the
      -- log's exercises come from that alternate (planned_workout_exercise_id points into it), not any other workout.
      or v_kind = 'past' and exists (
        select 1 from public.planned_swaps ps
        join public.log_blocks lb on lb.log_id = p_log_id
        join public.log_exercises le on le.block_id = lb.id
        join public.workout_exercises we on we.id = le.planned_workout_exercise_id
        where ps.workout_id = v_target and ps.client_id = p_client and ps.source_kind = 'alternate'
          and we.workout_id = ps.source_id
      )
    );
  end if;
  update public.workout_logs l
  set replaces_workout_id = case when v_ok then v_target end, swap_kind = case when v_ok then v_kind end
  where l.id = p_log_id
    and (l.replaces_workout_id, l.swap_kind) is distinct from (case when v_ok then v_target end, case when v_ok then v_kind end);
end;
$$;

-- 7. The swap functions refuse an Any time workout -------------------------------------------------------------------------

-- set_planned_swap (the 20261208950000 version).
create or replace function public.set_planned_swap(p_workout_id uuid, p_source_kind text, p_source_id uuid)
returns public.planned_swaps
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_planned public.workouts%rowtype;
  v_name text;
  v_today date;
  v_allowed boolean;
  v_row public.planned_swaps;
begin
  if v_uid is null then
    raise exception 'Sign in to swap a workout' using errcode = '42501';
  end if;
  if p_source_kind is null or p_source_kind not in ('past', 'coach', 'alternate') or p_source_id is null then
    raise exception 'Choose a workout to swap in' using errcode = '22023';
  end if;

  select * into v_planned from public.workouts w where w.id = p_workout_id;
  if not found or v_planned.client_id is distinct from v_uid
      or not public.is_client_in(v_planned.workspace_id, v_uid) then
    raise exception 'That workout isn''t yours to swap' using errcode = '42501';
  end if;
  -- for share: a coach switching swapping off waits for this swap to be stored, and the trigger then removes it.
  select s.allow_workout_swap into v_allowed from public.client_settings s
  where s.workspace_id = v_planned.workspace_id and s.user_id = v_uid
  for share;
  -- An alternate the coach added for this day needs no switch; anything else does.
  if p_source_kind <> 'alternate' and v_allowed is not true then
    raise exception 'Your coach hasn''t turned on swapping' using errcode = '42501';
  end if;
  v_today := public.client_today(v_uid, v_planned.workspace_id);
  -- An Any time workout has no day (a null day would slip past the check below).
  if v_planned.any_time or v_planned.scheduled_on not between v_today - 1 and v_today + 1 then
    raise exception 'Only today''s workout can be swapped' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.workout_logs l
    where (l.workout_id = p_workout_id or l.replaces_workout_id = p_workout_id) and l.status <> 'discarded'
  ) then
    raise exception 'This workout was already started or swapped' using errcode = '22023';
  end if;

  if p_source_kind = 'past' then
    select l.name into v_name from public.workout_logs l
    where l.id = p_source_id and l.client_id = v_uid and l.workspace_id = v_planned.workspace_id
      and l.status = 'completed';
  elsif p_source_kind = 'coach' then
    if p_source_id = p_workout_id then
      raise exception 'A workout can''t be swapped for itself' using errcode = '22023';
    end if;
    select w.name into v_name from public.workouts w
    where w.id = p_source_id and w.client_id = v_uid and w.workspace_id = v_planned.workspace_id and not w.any_time;
  else
    select w.name into v_name from public.workouts w
    where w.id = p_source_id and w.client_id is null and w.workspace_id = v_planned.workspace_id
      and exists (select 1 from private.workout_alternate_ids(p_workout_id) a where a.workout_id = p_source_id);
  end if;
  if v_name is null then
    raise exception 'That workout isn''t yours to swap in' using errcode = '42501';
  end if;

  insert into public.planned_swaps (workout_id, workspace_id, client_id, source_kind, source_id, name)
  values (p_workout_id, v_planned.workspace_id, v_uid, p_source_kind, p_source_id, v_name)
  on conflict (workout_id) do update
    set workspace_id = excluded.workspace_id, client_id = excluded.client_id, source_kind = excluded.source_kind,
      source_id = excluded.source_id, name = excluded.name
  returning * into v_row;

  perform private.notify_coaches_of_swap(v_planned.workspace_id, v_uid, p_workout_id, v_name);
  return v_row;
end;
$$;

-- swap_client_workout (the 20261205100000 version). A planned copy of an item that is swapped for another library
-- workout also stops pointing at the item. swap_workout_days needs no change: it finds workouts by day.
create or replace function public.swap_client_workout(p_workout_id uuid, p_library_id uuid)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_workout public.workouts%rowtype;
  v_library public.workouts%rowtype;
  v_prev text := coalesce(current_setting('caltracker.system_write', true), '');
begin
  select * into v_workout from public.workouts w
  where w.id = p_workout_id and w.client_id is not null
  for update;
  if not found or not public.is_coach_of(v_workout.workspace_id)
     or not public.is_client_in(v_workout.workspace_id, v_workout.client_id) then
    raise exception 'Only a coach of this workspace can swap its clients'' workouts' using errcode = '42501';
  end if;

  if v_workout.any_time then
    raise exception 'An Any time workout can''t be swapped. Take it back and share another.'
      using errcode = '22023', hint = 'any_time';
  end if;

  select * into v_library from public.workouts w
  where w.id = p_library_id and w.client_id is null and w.workspace_id = v_workout.workspace_id
  for share;
  if not found then
    raise exception 'Pick a workout from this workspace''s library' using errcode = '42501';
  end if;

  if exists (select 1 from public.workout_logs l
             where l.workout_id = p_workout_id and l.status in ('in_progress', 'completed'))
     or exists (select 1 from public.workout_logs l
                where l.replaces_workout_id = p_workout_id and l.status in ('in_progress', 'completed')) then
    raise exception 'workout_started' using errcode = '55000',
      detail = 'This workout was started or done, so it can''t be swapped.';
  end if;

  -- A system write: the copy's rows don't count as hand edits one by one; the tracking columns are set below.
  perform set_config('caltracker.system_write', 'on', true);

  delete from public.planned_swaps s where s.workout_id = p_workout_id;
  delete from public.workout_blocks b where b.workout_id = p_workout_id;

  if v_workout.assignment_id is not null then
    update public.workouts w
    set name = v_library.name, notes = v_library.notes, customised_at = now()
    where w.id = p_workout_id;
  else
    update public.workouts w
    set name = v_library.name, notes = v_library.notes, source_workout_id = v_library.id,
      source_hash = public.workout_content_hash(v_library.id), customised_at = null,
      from_any_time_id = null -- another workout now, so doing it is no longer a go at the Any time one
    where w.id = p_workout_id;
  end if;

  perform public.copy_workout_children(v_library.id, p_workout_id);
  perform set_config('caltracker.system_write', v_prev, true);
  return p_workout_id;
end;
$$;

-- 8. push_on_single_workout (the 20261123000100 version): no workoutId for an Any time workout -----------------------------
create or replace function private.push_on_single_workout() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
begin
  if new.client_id is null or new.assignment_id is not null or v_actor is null or v_actor = new.client_id
     or not private.push_is_coach(new.workspace_id, v_actor) then
    return null;
  end if;
  perform private.push_enqueue(new.client_id, new.workspace_id, 'workout_assigned', 'workout_assigned:' || new.id,
    -- An Any time workout has no day to open: with no id, the tap opens the Workouts tab on every app version.
    jsonb_build_object('actorName', private.push_first_name(v_actor), 'name', new.name)
      || case when new.any_time then '{}'::jsonb else jsonb_build_object('workoutId', new.id) end);
  return null;
end;
$$;
