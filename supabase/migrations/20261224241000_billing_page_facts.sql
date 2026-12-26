set local lock_timeout = '5s';

-- Billing: two more facts for the subscription page, for the workspace owner only (my_billing -> payments).
--
--   cancelled_on        when the owner asked for the cancellation that is now confirmed. Null when it ended another way.
--   subscription_plan   tier and interval of the subscription the cancel buttons are about: the one asked to stop, else the
--                       next one a press would end, else the one that stopped. Null when it isn't known. No ids.
--
-- Deploy: after 20261224240000. No function has to be deployed for it. Billing stays off.

-- As in 20261224240000, plus those two.
create or replace function private.billing_owner_payments(p_ws uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  b public.workspace_billing%rowtype;
  r public.billing_cancel_requests%rowtype;
  v_next text;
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
  -- The next one a press ends: the order of billing_cancel_open, without the tries nobody approved.
  select u.sub into v_next from private.billing_unended_subscriptions(p_ws) u
  where u.sub not in (select x from private.billing_unapproved_checkouts(p_ws) x)
  order by u.place, u.made desc nulls last, u.sub limit 1;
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
      jsonb_build_object('tier', b.plan_ended_tier, 'ended_at', b.plan_ended_at, 'reason', b.plan_ended_reason) end,
    'cancelled_on', case when r.status = 'confirmed' and r.source = 'owner' then r.requested_at end,
    'subscription_plan', (select jsonb_build_object('tier', a.tier_code, 'interval', a.interval)
      from public.billing_checkout_attempts a where a.workspace_id = p_ws
        and a.razorpay_subscription_id = case when r.status = 'open' then r.razorpay_subscription_id
          else coalesce(v_next, r.razorpay_subscription_id) end));
end;
$$;

revoke execute on function private.billing_owner_payments(uuid) from public, anon, authenticated, service_role;
