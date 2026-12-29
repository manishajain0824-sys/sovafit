set local lock_timeout = '5s';

-- Billing: a workspace can't be deleted while Razorpay may still charge it, and there is always a way out.
--
-- 1. private.billing_unended_subscriptions: the one rule for "may still charge": every stored subscription (linked,
--    replacement, any checkout) without a confirmed cancel request. Used by the cancel, the delete and the daily check.
-- 2. admin_delete_coach_blocker uses it, whatever the plan's status (before: only linked ones on a running plan).
-- 3. A cancel request that failed keeps its reason.
-- 4. claim_billing_unended: what the daily check reads at Razorpay next to paid plans and open requests, so a
--    subscription that was cancelled by hand there, or that expired, is saved as ended even when its event was lost.
--
-- Deploy: this migration, then the functions billing-retry and billing-checkout. Billing stays off.

alter table public.billing_cancel_requests
  add column failed_reason text,
  add constraint billing_cancel_requests_failed_reason check (failed_reason is null or status = 'failed');
alter table public.billing_checkout_attempts add column checked_at timestamptz;  -- last read by the daily check

-- place: 0 linked, 1 replacement, then checkouts, the likeliest to charge first.
create function private.billing_unended_subscriptions(p_ws uuid) returns table (sub text, place integer, made timestamptz)
language sql stable security definer set search_path = '' as $$
  select distinct on (s.sub) s.sub, s.place, s.made from (
    select b.razorpay_subscription_id as sub, 0 as place, null::timestamptz as made
    from public.workspace_billing b where b.workspace_id = p_ws
    union all
    select b.replacement_subscription_id, 1, null from public.workspace_billing b where b.workspace_id = p_ws
    union all
    select a.razorpay_subscription_id,
      case when a.status in ('authenticated', 'charged') then 2 when a.status = 'abandoned' then 3 else 4 end, a.created_at
    from public.billing_checkout_attempts a where a.workspace_id = p_ws) s
  where s.sub is not null and not exists (select 1 from public.billing_cancel_requests c
    where c.razorpay_subscription_id = s.sub and c.status = 'confirmed')
  order by s.sub, s.place;
$$;

-- As in 20261224237000, with the shared rule.
create or replace function public.billing_cancel_open(p_ws uuid, p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  b public.workspace_billing%rowtype;
  r public.billing_cancel_requests%rowtype;
  v_sub text;
begin
  if not private.billing_enabled() then
    raise exception 'billing_disabled' using errcode = '55000';
  end if;
  if not coalesce((select c.billing_cancel_enabled from public.app_config c limit 1), false) then
    raise exception 'cancel_disabled' using errcode = '55000';
  end if;
  if p_ws is null or p_user is null or not exists (select 1 from public.workspace_members m
      where m.workspace_id = p_ws and m.user_id = p_user and m.role = 'owner') then
    raise exception 'only the workspace owner can cancel the plan' using errcode = '42501';
  end if;
  -- Billing row lock first, as in billing_apply: a second request waits here, then finds the first one.
  select * into b from public.workspace_billing wb where wb.workspace_id = p_ws for update;
  if not found then
    raise exception 'no billing row for this workspace' using errcode = 'P0002';
  end if;
  -- One subscription a press: the plan's own first, then a replacement, then checkouts, the likeliest to charge first.
  select u.sub into v_sub from private.billing_unended_subscriptions(p_ws) u
  order by u.place, u.made desc nulls last, u.sub limit 1;
  if v_sub is null then
    if b.status = 'comped' then
      raise exception 'comped' using errcode = '55000';
    end if;
    if b.status = 'cancelled' or b.razorpay_subscription_id is not null then
      return jsonb_build_object('state', 'already_cancelled', 'subscription_id', b.razorpay_subscription_id,
        'period_end', case when b.tier_code <> 'free' and b.current_period_end > now() then b.current_period_end end);
    end if;
    raise exception 'nothing_to_cancel' using errcode = '55000';
  end if;
  select * into r from public.billing_cancel_requests c
  where c.workspace_id = p_ws and c.razorpay_subscription_id = v_sub and c.status = 'open';
  if not found then
    if (select count(*) from public.billing_cancel_requests c
        where c.workspace_id = p_ws and c.source = 'owner' and c.requested_at > now() - interval '1 hour') >= 5 then
      raise exception 'too_many_attempts' using errcode = '55000';
    end if;
    insert into public.billing_cancel_requests (workspace_id, razorpay_subscription_id, source, requested_by)
    values (p_ws, v_sub, 'owner', p_user)
    returning * into r;
  end if;
  return jsonb_build_object('state', 'open', 'request_id', r.id, 'subscription_id', r.razorpay_subscription_id,
    'requested_at', r.requested_at);
end;
$$;

-- As in 20261224232000; only the Razorpay case changed.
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
      then 'Razorpay may still charge this coach, so the workspace can''t be deleted yet. Stop the payments first: the coach uses '
        || 'Cancel plan, or you cancel it in the Razorpay dashboard. Then delete. If you still see this after cancelling, try '
        || 'again tomorrow: we check with Razorpay once a day. Not ended yet: '
        || (select string_agg(u.sub, ', ' order by u.place, u.sub) from private.billing_unended_subscriptions(p_ws) u) || '.'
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

-- As in 20261224234000, plus the reason.
create function public.billing_cancel_failed(p_request uuid, p_reason text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_ws uuid := (select c.workspace_id from public.billing_cancel_requests c where c.id = p_request);
begin
  if v_ws is null then
    raise exception 'unknown cancel request' using errcode = 'P0002';
  end if;
  perform 1 from public.workspace_billing wb where wb.workspace_id = v_ws for update;
  update public.billing_cancel_requests set status = 'failed', closed_at = now(),
    failed_reason = left(nullif(btrim(p_reason), ''), 200)
  where id = p_request and status = 'open';
  if found then
    perform private.billing_wake_waiting(v_ws);  -- a charge that waited is an ordinary renewal
  end if;
  return (select c.status from public.billing_cancel_requests c where c.id = p_request);
end;
$$;

create or replace function public.billing_cancel_failed(p_request uuid) returns text
language sql security definer set search_path = '' as $$
  select public.billing_cancel_failed(p_request, null::text);
$$;

-- Subscriptions not proven ended that nothing else checks: not the one of a running plan (claim_billing_reconcile), not
-- one with an open request, not a checkout from the last day. The one read longest ago comes first, so everyone gets a turn.
create function public.claim_billing_unended(p_limit integer default 25)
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
    where not (u.place < 2 and b.status in ('active', 'past_due'))
      and (a.id is null or a.created_at < now() - interval '1 day')
      and not exists (select 1 from public.billing_cancel_requests c
        where c.razorpay_subscription_id = u.sub and c.status = 'open')
    order by a.checked_at nulls first, a.created_at, u.sub
    limit least(greatest(coalesce(p_limit, 25), 1), 100)
  ), marked as (
    update public.billing_checkout_attempts x set checked_at = now() from due d where x.id = d.attempt_id
  )
  select d.ws, d.sub from due d;
end;
$$;

revoke execute on function private.billing_unended_subscriptions(uuid), private.admin_delete_coach_blocker(uuid, uuid)
  from public, anon, authenticated, service_role;
revoke execute on function public.billing_cancel_open(uuid, uuid), public.billing_cancel_failed(uuid),
  public.billing_cancel_failed(uuid, text), public.claim_billing_unended(integer) from public, anon, authenticated;
grant execute on function public.billing_cancel_open(uuid, uuid), public.billing_cancel_failed(uuid),
  public.billing_cancel_failed(uuid, text), public.claim_billing_unended(integer) to service_role;
