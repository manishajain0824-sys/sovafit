set local lock_timeout = '5s';

-- Billing audit (21 Dec 2026), PR D, M4: a coach with a live Razorpay subscription cannot be deleted until it is cancelled
-- (the delete used to remove the billing row while the mandate kept charging). Same function as 20261128000300 plus one case.
-- Deploy: migration only. Billing stays off.

create or replace function private.admin_delete_coach_blocker(p_admin uuid, p_ws uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when exists (select 1 from public.workspace_members m where m.workspace_id = p_ws and m.user_id = p_admin)
      then 'You can''t delete a workspace you belong to.'
    when exists (select 1 from public.workspace_members m join public.admin_users a on a.user_id = m.user_id
                 where m.workspace_id = p_ws and m.role in ('owner', 'staff'))
      then 'A coach in this workspace is a Sovafit admin. Remove them on the Admins page first.'
    -- Billing audit M4: deleting the workspace removes its billing row, so a live Razorpay mandate would keep charging
    -- with no workspace to apply the payments to. Cancel the subscription first (it is then free / cancelled / lapsed).
    when exists (select 1 from public.workspace_billing b where b.workspace_id = p_ws
                 and (b.razorpay_subscription_id is not null or b.replacement_subscription_id is not null)
                 and b.status in ('trialing', 'free', 'active', 'past_due'))  -- free: a trial ended while a Solo subscription waits for its first charge
      then 'This coach still has a live Razorpay subscription. Cancel it first (billing page or the Razorpay dashboard), then delete.'
    -- Workouts, substitutes and logs refuse to lose an exercise (on delete restrict). Another workspace can't normally
    -- use this workspace's custom exercises; refuse clearly (before any file is removed) instead of failing on the
    -- foreign key if one ever does. supabase/tests/admin_coach.test.sql checks every such key is covered here.
    when exists (select 1 from public.workout_exercises we join public.workout_blocks b on b.id = we.block_id
                 join public.workouts w on w.id = b.workout_id join public.exercises e on e.id = we.exercise_id
                 where e.workspace_id = p_ws and w.workspace_id <> p_ws)
      or exists (select 1 from public.workout_substitutes s join public.exercises e on e.id = s.exercise_id
                 where e.workspace_id = p_ws and s.workspace_id <> p_ws)
      or exists (select 1 from public.log_exercises le join public.log_blocks b on b.id = le.block_id
                 join public.workout_logs l on l.id = b.log_id join public.exercises e on e.id = le.exercise_id
                 where e.workspace_id = p_ws and l.workspace_id <> p_ws)
      then 'Another workspace uses this coach''s custom exercises, so it can''t be deleted. Ask a developer.'
    else ''
  end;
$$;
