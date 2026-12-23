-- Restoring a reset plan no longer fails when the coach who first wrote that plan has since been deleted.
-- The restored row is written by the coach who restores it (created_by = updated_by = the caller); the old snapshot's
-- created_by pointed at a person who may be gone (foreign key 23503).
-- Also: restoring deleted the plan row dated the same day (the plan in force). That row is now kept first, as its own
-- history entry (reason 'replaced by restore'), so a restore removes nothing a coach could still want back.
-- Same grants; same checks. Independent of save_meal_plan / meal_plan_version_day_targets (#811): those live on meal plans,
-- this on the weekly kcal plan (nutrition_week_plans). Deploy order: database first (nothing in the apps changes).

-- A plain SET (not SET LOCAL): the migration runner does not always wrap a file in a transaction.
set lock_timeout = '5s';
alter table public.nutrition_week_plan_history drop constraint nutrition_week_plan_history_reason_check;
alter table public.nutrition_week_plan_history add constraint nutrition_week_plan_history_reason_check
  check (reason in ('goal changed', 'replaced by restore'));

create or replace function public.restore_week_plan_from_history(p_history_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_h public.nutrition_week_plan_history;
  v_old public.nutrition_week_plans;
  v_t public.nutrition_targets;
  v_id uuid;
  v_from date;
begin
  select * into v_h from public.nutrition_week_plan_history where id = p_history_id;
  if v_uid is null or not found or not public.is_coach_of(v_h.workspace_id)
     or v_h.workspace_id = any ((select public.coach_locked_workspaces())::uuid[])
     or not public.is_client_in(v_h.workspace_id, v_h.client_id) then
    raise exception 'You cannot restore this plan.' using errcode = '42501';
  end if;
  if private.is_paused(v_h.workspace_id, v_h.client_id) then
    raise exception 'client_paused' using errcode = 'PT429', hint = 'client_paused',
      detail = 'This client is paused. Unpause them (or upgrade) to edit their plan.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('nutrition_goal:' || v_h.client_id::text, 0));
  -- Read again under the lock (and lock the row): a second restore that waited here sees the first one's restored_at.
  select * into v_h from public.nutrition_week_plan_history where id = p_history_id for update;
  if not found then
    raise exception 'You cannot restore this plan.' using errcode = '42501';
  end if;
  if v_h.restored_at is not null then
    raise exception 'This plan was already restored.' using errcode = '55000', hint = 'already_restored';
  end if;
  select * into v_t from public.nutrition_targets where workspace_id = v_h.workspace_id and client_id = v_h.client_id for share;
  v_old := jsonb_populate_record(null::public.nutrition_week_plans, v_h.snapshot);
  if not found or v_t.calories is null
     or not private.week_plan_fits_goal(v_old, v_t.calories, v_t.protein_g, v_t.carbs_g, v_t.fat_g, greatest(1200, coalesce(v_t.min_calories, 0))) then
    raise exception 'That plan does not fit the current goal.' using errcode = '23514', hint = 'does_not_fit_goal';
  end if;
  -- The whole old plan comes back from today (or its own later date): a plan dated in the past is not rewritten.
  v_from := greatest(v_h.effective_from, coalesce(public.client_today(v_h.client_id, v_h.workspace_id), current_date));
  perform set_config('app.keep_day_overrides', '1', true);
  -- Keep the plan being replaced (same date) as its own history entry, then replace it.
  insert into public.nutrition_week_plan_history (workspace_id, client_id, effective_from, snapshot, reason, goal_calories)
    select p.workspace_id, p.client_id, p.effective_from, to_jsonb(p), 'replaced by restore', v_t.calories
    from public.nutrition_week_plans p
    where p.workspace_id = v_h.workspace_id and p.client_id = v_h.client_id and p.effective_from = v_from;
  delete from public.nutrition_week_plans where workspace_id = v_h.workspace_id and client_id = v_h.client_id
    and effective_from = v_from;
  insert into public.nutrition_week_plans select (jsonb_populate_record(null::public.nutrition_week_plans,
    v_h.snapshot || jsonb_build_object('id', gen_random_uuid(), 'workspace_id', v_h.workspace_id, 'client_id', v_h.client_id, 'effective_from', v_from, 'updated_at', now(),
      'created_by', v_uid, 'updated_by', v_uid))).* returning id into v_id;
  perform set_config('app.keep_day_overrides', '', true);
  update public.nutrition_week_plan_history set restored_at = now(), restored_by = v_uid where id = v_h.id;
  return v_id;
end;
$$;
revoke execute on function public.restore_week_plan_from_history(uuid) from public, anon;
grant execute on function public.restore_week_plan_from_history(uuid) to authenticated;
reset lock_timeout;
