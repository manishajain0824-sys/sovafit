set local lock_timeout = '5s';

-- Billing: what the approved pictures of the subscription page and of Delete coach need.
--
-- 1. A paid plan that ends keeps its name, the time it stopped here and why. my_billing gives them to the owner only
--    (payments.ended_plan). Plans that ended before this migration: unknown, so null.
-- 2. The owner also sees that payments stopped when the subscription ended without their request.
-- 3. Delete coach is refused with the approved words.
-- 4. claim_billing_unended also remembers the check of a subscription without a checkout, which came first every day.
--
-- Deploy: after 20261224239000. No function has to be deployed for it. Billing stays off.

alter table public.workspace_billing
  add column plan_ended_tier public.billing_tier,
  add column plan_ended_at timestamptz,
  add column plan_ended_reason text,
  add constraint workspace_billing_plan_ended check ((plan_ended_tier is null) = (plan_ended_at is null)
    and (plan_ended_reason is null or (plan_ended_at is not null and plan_ended_reason in ('payments_failed', 'refunded', 'other'))));

-- Every way a plan ends goes through here: billing_apply and the hourly billing_end_cancelled_plans.
create function private.billing_plan_ended() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.tier_code <> 'free' then
    new.plan_ended_tier := null;
    new.plan_ended_at := null;
    new.plan_ended_reason := null;
  elsif old.tier_code <> 'free' and old.status <> 'comped' and new.status in ('lapsed', 'cancelled') then
    new.plan_ended_tier := old.tier_code;
    -- A cancelled plan stops at the end of its paid period (private.client_limit); the hourly job only tidies up.
    new.plan_ended_at := case when old.status = 'cancelled' and new.status = 'cancelled'
      then least(now(), coalesce(old.current_period_end, now())) else now() end;
    -- Lapsed is a failed payment or a refund: public.billing_apply, which knows which, fills it in.
    new.plan_ended_reason := case when new.status = 'cancelled' then 'other' end;
  end if;
  return new;
end;
$$;
create trigger workspace_billing_plan_ended before update of tier_code on public.workspace_billing
  for each row execute function private.billing_plan_ended();

-- As in 20261224239000, plus why the plan ended.
create or replace function public.billing_apply(p_ws uuid, p_intent text, p_facts jsonb, p_event_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb := private.billing_apply(p_ws, p_intent, p_facts, p_event_id);
begin
  if p_intent in ('cancelled', 'completed') and (p_facts ->> 'ended_at')::timestamptz <= now() then
    update public.billing_cancel_requests set ended_at = (p_facts ->> 'ended_at')::timestamptz
    where workspace_id = p_ws and razorpay_subscription_id = p_facts ->> 'subscription_id' and status = 'confirmed'
      and ended_at is null;
  end if;
  -- The trigger has just saved that the plan ended; only here is it known why. Empty only within this transaction.
  if p_intent in ('halted', 'refund_full', 'refund_partial', 'dispute_lost') then
    update public.workspace_billing set plan_ended_reason = case p_intent when 'halted' then 'payments_failed'
      when 'dispute_lost' then 'other' else 'refunded' end
    where workspace_id = p_ws and status = 'lapsed' and plan_ended_at is not null and plan_ended_reason is null;
  end if;
  return r;
end;
$$;

-- As in 20261224239000, plus ended_plan and payments that stopped without the owner's request.
create or replace function private.billing_owner_payments(p_ws uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  b public.workspace_billing%rowtype;
  r public.billing_cancel_requests%rowtype;
begin
  select * into b from public.workspace_billing wb where wb.workspace_id = p_ws;
  -- The newest one still open, else the newest failed one whose subscription isn't proven ended. The end of another
  -- subscription doesn't clear a failure: the first may still charge.
  select * into r from public.billing_cancel_requests c
  where c.workspace_id = p_ws and (c.status = 'open' or (c.status = 'failed'
    and c.razorpay_subscription_id in (select u.sub from private.billing_unended_subscriptions(p_ws) u)))
  order by (c.status = 'open') desc, c.requested_at desc limit 1;
  if not found then
    -- The plan's own subscription. Without one: the last that the owner cancelled, or that was approved or charged and
    -- then ended by itself or by hand at Razorpay. A try nobody approved that expired says nothing.
    select * into r from public.billing_cancel_requests c
    where c.workspace_id = p_ws and c.status = 'confirmed'
      and case when b.razorpay_subscription_id is not null then c.razorpay_subscription_id = b.razorpay_subscription_id
        else c.source = 'owner'
          or exists (select 1 from public.billing_checkout_attempts a where a.workspace_id = p_ws
            and a.razorpay_subscription_id = c.razorpay_subscription_id and a.status in ('authenticated', 'charged', 'abandoned'))
          or exists (select 1 from public.billing_payments bp where bp.workspace_id = p_ws
            and bp.razorpay_subscription_id = c.razorpay_subscription_id) end
    order by c.closed_at desc limit 1;
  end if;
  return jsonb_build_object(
    'cancel_request', case when r.id is null then 'none'
      when r.status = 'open' and r.requested_at < now() - interval '2 minutes' then 'unconfirmed' else r.status end,
    'cancel_requested_at', case when r.status in ('open', 'failed') then r.requested_at end,
    'payments_stopped_at', r.ended_at,
    'may_still_charge', exists (select 1 from private.billing_unended_subscriptions(p_ws) u
      where u.sub not in (select x from private.billing_unapproved_checkouts(p_ws) x)),
    'new_plan_blocked', private.billing_checkout_blocked(p_ws),
    -- The paid plan that ended here, while nothing replaced it. ended_at: when the plan stopped, not the payments.
    'ended_plan', case when b.tier_code = 'free' and b.status in ('lapsed', 'cancelled') and b.plan_ended_tier is not null then
      jsonb_build_object('tier', b.plan_ended_tier, 'ended_at', b.plan_ended_at, 'reason', b.plan_ended_reason) end);
end;
$$;

-- As in 20261224238000; only the words of the Razorpay case changed.
create or replace function private.admin_delete_coach_blocker(p_admin uuid, p_ws uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when exists (select 1 from public.workspace_members m where m.workspace_id = p_ws and m.user_id = p_admin)
      then 'You can''t delete a workspace you belong to.'
    when exists (select 1 from public.workspace_members m join public.admin_users a on a.user_id = m.user_id
                 where m.workspace_id = p_ws and m.role in ('owner', 'staff'))
      then 'A coach in this workspace is a Sovafit admin. Remove them on the Admins page first.'
    -- Deleting the workspace removes its billing row, so Razorpay would keep charging with no workspace to apply it to.
    -- Whatever the plan's status here: only a confirmed end at Razorpay counts.
    when exists (select 1 from private.billing_unended_subscriptions(p_ws))
      then 'You can’t delete this coach yet. Razorpay may still charge this coach. Stop the payments first: Ask the coach to '
        || 'open Settings › Subscription and choose “Cancel plan” or “Stop the payments”. Or cancel the subscription in the '
        || 'Razorpay dashboard. Then come back and delete.'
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

-- When the daily check last read a subscription that has no checkout to save it on.
create table private.billing_subscription_checks (
  subscription_id text primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  checked_at timestamptz not null
);
create index billing_subscription_checks_workspace on private.billing_subscription_checks (workspace_id);
alter table private.billing_subscription_checks enable row level security;
revoke all on private.billing_subscription_checks from public, anon, authenticated, service_role;

-- As in 20261224238000, plus that table: the one read longest ago comes first, so everyone gets a turn.
create or replace function public.claim_billing_unended(p_limit integer default 25)
returns table (workspace_id uuid, subscription_id text)
language plpgsql security definer set search_path = '' as $$
begin
  if not private.billing_enabled() then
    return;
  end if;
  return query
  with due as (
    select b.workspace_id as ws, u.sub, a.id as attempt_id
    from public.workspace_billing b
    cross join lateral private.billing_unended_subscriptions(b.workspace_id) u
    left join public.billing_checkout_attempts a on a.razorpay_subscription_id = u.sub
    left join private.billing_subscription_checks k on k.subscription_id = u.sub
    where not (u.place < 2 and b.status in ('active', 'past_due'))
      and (a.id is null or a.created_at < now() - interval '1 day')
      and not exists (select 1 from public.billing_cancel_requests c
        where c.razorpay_subscription_id = u.sub and c.status = 'open')
    order by coalesce(a.checked_at, k.checked_at) nulls first, a.created_at, u.sub
    limit least(greatest(coalesce(p_limit, 25), 1), 100)
  ), marked as (
    update public.billing_checkout_attempts x set checked_at = now() from due d where x.id = d.attempt_id
  ), marked_without_checkout as (
    insert into private.billing_subscription_checks (subscription_id, workspace_id, checked_at)
    select d.sub, d.ws, now() from due d where d.attempt_id is null
    on conflict on constraint billing_subscription_checks_pkey do update set checked_at = now()
  )
  select d.ws, d.sub from due d;
end;
$$;

revoke execute on function private.billing_plan_ended(), private.billing_owner_payments(uuid),
  private.admin_delete_coach_blocker(uuid, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.billing_apply(uuid, text, jsonb, text), public.claim_billing_unended(integer)
  from public, anon, authenticated;
grant execute on function public.billing_apply(uuid, text, jsonb, text), public.claim_billing_unended(integer) to service_role;
