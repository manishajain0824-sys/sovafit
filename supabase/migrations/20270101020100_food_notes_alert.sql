-- The coach's bell when a client sends food notes (MJ, 1 Jan 2027). Additive; deploy BEFORE or with the web change (the
-- web's badge counts only the kinds it can show, so an older page never counts these lines).
--
--   coach_notifications   two kinds, 'food_notes_sent' (first save) and 'food_notes_changed'. The row carries only who
--                         and when: no diet or allergy answer is copied onto it.
--   client_food_notes     a trigger keeps at most one unread line per coach (owner and staff) and client: a further change
--                         brings it to the top; clearing the notes (or leaving) removes it. Saving the same answers
--                         again, and a coach marking the notes seen, add nothing. No push, no email.
--
-- $0: a few small rows; no cron, no Edge Function, no storage.

set local lock_timeout = '5s';

-- Extend the two checks from whatever they are now (never a fixed kind list: other features add bell kinds).
do $$
declare
  v_kind text;
  v_src text;
begin
  select substring(pg_get_constraintdef(oid) from '^CHECK (.*)$') into v_kind from pg_constraint
  where conrelid = 'public.coach_notifications'::regclass and conname = 'coach_notifications_kind_check';
  select substring(pg_get_constraintdef(oid) from '^CHECK (.*)$') into v_src from pg_constraint
  where conrelid = 'public.coach_notifications'::regclass and conname = 'coach_notifications_one_source';
  if v_kind is null or v_src is null then
    raise exception 'coach_notifications checks not found';
  end if;
  execute 'alter table public.coach_notifications drop constraint coach_notifications_kind_check, '
    || 'drop constraint coach_notifications_one_source';
  execute format('alter table public.coach_notifications add constraint coach_notifications_kind_check '
    || 'check (%s or kind in (%L, %L))', v_kind, 'food_notes_sent', 'food_notes_changed');
  execute format('alter table public.coach_notifications add constraint coach_notifications_one_source check ('
    || '%s or (kind in (%L, %L) and num_nonnulls(metric_key, value, body_metric_id, measurement_id, log_id, '
    || 'goal_change_id, workout_id, plan_choice_id, swap_name, on_date, from_date, insight_id, draft_id) = 0))',
    v_src, 'food_notes_sent', 'food_notes_changed');
end;
$$;

create function private.notify_coaches_of_food_notes() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_ws uuid := case when tg_op = 'DELETE' then old.workspace_id else new.workspace_id end;
  v_client uuid := case when tg_op = 'DELETE' then old.client_id else new.client_id end;
  v_kind text := case when tg_op = 'INSERT' then 'food_notes_sent' else 'food_notes_changed' end;
  v_coach uuid;
begin
  if tg_op = 'DELETE' then
    delete from public.coach_notifications n
    where n.workspace_id = v_ws and n.client_id = v_client and n.read_at is null
      and n.kind in ('food_notes_sent', 'food_notes_changed');
    return null;
  end if;
  for v_coach in
    select m.user_id from public.workspace_members m where m.workspace_id = v_ws and m.role in ('owner', 'staff')
  loop
    update public.coach_notifications n set created_at = now()
    where n.recipient_id = v_coach and n.workspace_id = v_ws and n.client_id = v_client and n.read_at is null
      and n.kind in ('food_notes_sent', 'food_notes_changed');
    if not found then
      insert into public.coach_notifications (workspace_id, recipient_id, client_id, kind)
      values (v_ws, v_coach, v_client, v_kind);
    end if;
  end loop;
  return null;
end;
$$;
revoke execute on function private.notify_coaches_of_food_notes() from public, anon, authenticated, service_role;

create trigger client_food_notes_bell_new after insert or delete on public.client_food_notes
  for each row execute function private.notify_coaches_of_food_notes();
create trigger client_food_notes_bell_changed after update on public.client_food_notes
  for each row when (
    (old.diet, old.diet_own, old.cannot_eat, old.cannot_eat_own, old.leave_out, old.leave_out_own, old.like_proteins,
      old.like_meals, old.weeknight_minutes)
    is distinct from
    (new.diet, new.diet_own, new.cannot_eat, new.cannot_eat_own, new.leave_out, new.leave_out_own, new.like_proteins,
      new.like_meals, new.weeknight_minutes))
  execute function private.notify_coaches_of_food_notes();
