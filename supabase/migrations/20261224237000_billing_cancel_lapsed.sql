set local lock_timeout = '5s';

-- Billing: a coach can also cancel when the plan is over but Razorpay may still have a subscription: the payment failed for
-- good (halted), a refund ended the plan, a checkout was never linked, a replacement, or a comped plan.
--
-- billing_cancel_open looked only at the linked subscription of a plan that runs. Now it opens a request for any stored
-- subscription of the workspace that isn't proven ended (no confirmed cancel request), and says there is nothing to
-- cancel only when none is left. Everything else is as in 20261224234000: the switches, owner only, the row lock, one open
-- request per subscription, five requests an hour.
--
-- It only opens the request. billing_apply already leaves a plan that isn't paid as it is when the cancel is confirmed (no
-- date, tier or status change, no email), and already decides a late charge by the time of the request.
-- Deploy: migration only. Billing stays off.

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
  select s.sub into v_sub from (
    select b.razorpay_subscription_id as sub, 0 as place, null::timestamptz as made
    union all select b.replacement_subscription_id, 1, null
    union all select a.razorpay_subscription_id,
      case when a.status in ('authenticated', 'charged') then 2 when a.status = 'abandoned' then 3 else 4 end, a.created_at
    from public.billing_checkout_attempts a where a.workspace_id = p_ws) s
  where s.sub is not null and not exists (select 1 from public.billing_cancel_requests c
    where c.razorpay_subscription_id = s.sub and c.status = 'confirmed')
  order by s.place, s.made desc nulls last, s.sub limit 1;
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

revoke execute on function public.billing_cancel_open(uuid, uuid) from public, anon, authenticated;
grant execute on function public.billing_cancel_open(uuid, uuid) to service_role;
