-- Ask the coach to hand a workout back (2026-12-05).
--
-- While a coach logs a client's workout the phone is read only (take_over_workout_log). The client could only wait
-- 20 minutes (reclaim_workout_log). Now the client can ask: request_workout_hand_back(log) records the ask on the log
-- and puts a line in the holding coach's bell ("Parv wants to log on their phone"), which opens that session, where
-- the coach sees a banner with "Hand back".
--
-- Design (cheapest safe shape, no new table):
--   * workout_logs.hand_back_requested_at: when the client last asked. A plain column: it never touches revision or
--     last_activity_at (an ask is not coach activity, and the save flow is unchanged); the log's row still changes, so
--     the coach's page and the phone hear it over the existing Realtime feed.
--   * the coach's bell: coach_notifications gets a third kind, 'hand_back_request', pointing at the log (log_id).
--     One unread line per log and coach: asking again moves it to the top instead of adding a second.
--   * rate limit, enforced here: one ask per log per 2 minutes (a second ask inside the window changes nothing).
--   * cleared by a trigger when the log changes hands (hand back, reclaim, another coach's take over) or ends
--     (finish, discard): the column goes back to null and the bell's line goes.
-- No push and no email: like the rest of the bell, the coach site reads the table and its realtime feed.

set local lock_timeout = '5s';

alter table public.workout_logs add column hand_back_requested_at timestamptz;

-- coach_notifications: a hand-back line has no metric or value, and points at the log.
alter table public.coach_notifications
  drop constraint coach_notifications_kind_check,
  drop constraint coach_notifications_one_source,
  alter column metric_key drop not null,
  alter column value drop not null,
  add column log_id uuid references public.workout_logs on delete cascade;
alter table public.coach_notifications
  add constraint coach_notifications_kind_check check (kind in ('metric_logged', 'metric_changed', 'hand_back_request')),
  add constraint coach_notifications_one_source check (
    (kind in ('metric_logged', 'metric_changed') and metric_key is not null and value is not null and log_id is null
      and num_nonnulls(body_metric_id, measurement_id) = 1)
    or (kind = 'hand_back_request' and log_id is not null and metric_key is null and value is null
      and body_metric_id is null and measurement_id is null)
  );
create index coach_notifications_log_idx on public.coach_notifications (log_id) where log_id is not null;

-- "New value" on the Clients list is about metric values only.
create or replace function public.unread_notification_client_ids(p_workspace uuid default null)
returns setof uuid
language sql stable security invoker set search_path = '' as $$
  select distinct n.client_id from public.coach_notifications n
  where n.recipient_id = (select auth.uid()) and n.read_at is null
    and n.kind in ('metric_logged', 'metric_changed')
    and (p_workspace is null or n.workspace_id = p_workspace);
$$;

-- The ask goes when the log changes hands or ends.
create function private.clear_hand_back_request() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.hand_back_requested_at := null;
  delete from public.coach_notifications n where n.log_id = new.id and n.kind = 'hand_back_request';
  return new;
end;
$$;
revoke execute on function private.clear_hand_back_request() from public, anon, authenticated, service_role;

create trigger workout_logs_clear_hand_back_request before update of logged_by, status on public.workout_logs
  for each row
  when (old.hand_back_requested_at is not null
    and (new.logged_by is distinct from old.logged_by or new.status is distinct from 'in_progress'))
  execute function private.clear_hand_back_request();

-- request_workout_hand_back: the client asks the coach logging their in-progress workout to hand it back.
-- { requested, tooSoon, requestedAt, waitSeconds, coachFirstName }. requested false + tooSoon true: asked less than
-- 2 minutes ago (nothing changes; waitSeconds says how long to wait).
create function public.request_workout_hand_back(p_log_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_log public.workout_logs%rowtype;
  v_first text;
  v_wait integer;
  v_at timestamptz;
begin
  if v_uid is null then
    raise exception 'Sign in to ask your coach.' using errcode = '42501';
  end if;
  -- The same lock as a save and a hand over of this log, so the ask never interleaves with them.
  perform pg_advisory_xact_lock(hashtextextended('save_workout_log:' || p_log_id::text, 0));
  select * into v_log from public.workout_logs l where l.id = p_log_id for update;
  if not found or v_log.client_id <> v_uid then
    raise exception 'This workout belongs to someone else.' using errcode = '42501';
  end if;
  if not public.is_client_in(v_log.workspace_id, v_uid) then
    raise exception 'Only a current client of this coach can ask.' using errcode = '42501', hint = 'not_a_client';
  end if;
  if v_log.status <> 'in_progress' then
    raise exception 'This workout is not in progress any more.' using errcode = '23514';
  end if;
  -- Held by someone else, and that someone is a coach of the workspace (a removed coach's log is the client's to
  -- reclaim, with nobody to ask).
  if coalesce(v_log.logged_by, v_uid) = v_uid or not exists (select 1 from public.workspace_members m
      where m.workspace_id = v_log.workspace_id and m.user_id = v_log.logged_by and m.role in ('owner', 'staff')) then
    raise exception 'Your coach is not logging this workout.' using errcode = '55000';
  end if;

  select nullif(btrim(p.first_name), '') into v_first from public.profiles p where p.id = v_log.logged_by;

  v_wait := ceil(extract(epoch from (v_log.hand_back_requested_at + interval '2 minutes' - now())))::integer;
  if v_log.hand_back_requested_at is not null and v_wait > 0 then
    return jsonb_build_object('requested', false, 'tooSoon', true, 'requestedAt', v_log.hand_back_requested_at,
      'waitSeconds', v_wait, 'coachFirstName', v_first);
  end if;

  update public.workout_logs l set hand_back_requested_at = now() where l.id = p_log_id
  returning l.hand_back_requested_at into v_at;

  -- One unread line for the coach holding it: asking again moves it to the top.
  update public.coach_notifications n set created_at = now()
  where n.log_id = p_log_id and n.recipient_id = v_log.logged_by and n.kind = 'hand_back_request' and n.read_at is null;
  if not found then
    insert into public.coach_notifications (workspace_id, recipient_id, client_id, kind, log_id)
    values (v_log.workspace_id, v_log.logged_by, v_uid, 'hand_back_request', p_log_id);
  end if;

  return jsonb_build_object('requested', true, 'tooSoon', false, 'requestedAt', v_at,
    'waitSeconds', 120, 'coachFirstName', v_first);
end;
$$;

revoke execute on function public.request_workout_hand_back(uuid) from public, anon, service_role;
grant execute on function public.request_workout_hand_back(uuid) to authenticated;

-- workout_log_logger (from 20261106012000): also says whether the client has asked, so the phone shows "Asked Luca"
-- after a restart. handBackWaitSeconds: seconds until the client may ask again (0 when they may), as a duration so a
-- wrong phone clock can't matter; coachFirstName: the holder's first name when a coach holds it (null otherwise).
create or replace function public.workout_log_logger(p_log_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_log public.workout_logs%rowtype;
  v_held boolean;
  v_holder_is_coach boolean;
  v_first text;
begin
  select * into v_log from public.workout_logs l where l.id = p_log_id;
  if not found or v_uid is null or v_log.client_id <> v_uid or not public.is_client_in(v_log.workspace_id, v_uid) then
    return null;
  end if;
  v_held := coalesce(v_log.logged_by, v_log.client_id) <> v_log.client_id;
  v_holder_is_coach := exists (select 1 from public.workspace_members m
    where m.workspace_id = v_log.workspace_id and m.user_id = v_log.logged_by and m.role in ('owner', 'staff'));
  if v_held and v_holder_is_coach then
    select nullif(btrim(p.first_name), '') into v_first from public.profiles p where p.id = v_log.logged_by;
  end if;
  return jsonb_build_object('status', v_log.status, 'heldByOther', v_held, 'lastActivityAt', v_log.last_activity_at,
    'canReclaim', v_held and v_log.status = 'in_progress'
      and (not v_holder_is_coach or v_log.last_activity_at < now() - private.reclaim_after()),
    'coachFirstName', v_first,
    'handBackAsked', v_held and v_log.status = 'in_progress' and v_log.hand_back_requested_at is not null,
    'handBackWaitSeconds', case when v_held and v_log.status = 'in_progress' and v_log.hand_back_requested_at is not null
      then greatest(0, ceil(extract(epoch from (v_log.hand_back_requested_at + interval '2 minutes' - now())))::integer)
      else 0 end);
end;
$$;
