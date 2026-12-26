set local lock_timeout = '5s';

-- Billing step 3, PR 4 review fix: a workspace can create at most 5 Razorpay subscriptions an hour through checkout
-- (alternating tier / interval would otherwise create one per call). A checkout that reuses an unpaid subscription
-- creates nothing and is not counted. It also returns recent_subscription_ids (this workspace's unpaid-as-far-as-we-know
-- attempts of the last day), so the function can refuse a new checkout while one of them was already paid at Razorpay
-- but the webhook has not linked it yet (else a second tap would create, and charge, a second subscription). The refusal is 55000 'too_many_attempts'.
-- Must deploy BEFORE the billing-checkout function that maps it to 409 (the function also copes if it is not there yet:
-- without this migration nothing is limited, as before). Only replaces public.billing_checkout_prepare; the grants
-- of the original stay.

create or replace function public.billing_checkout_prepare(p_ws uuid, p_user uuid, p_tier public.billing_tier,
  p_interval public.billing_interval) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  t public.billing_tiers%rowtype := private.billing_checkout_tier(p_ws, p_user, p_tier, p_interval);
  b public.workspace_billing%rowtype;
  v_reuse text;
  v_recent jsonb;
begin
  select * into b from public.workspace_billing wb where wb.workspace_id = p_ws;
  v_reuse := (select a.razorpay_subscription_id from public.billing_checkout_attempts a
      where a.workspace_id = p_ws and a.tier_code = t.code and a.interval = t.interval and a.status = 'created'
        and a.created_at > now() - interval '1 day'
      order by a.created_at desc limit 1);
  v_recent := coalesce((select jsonb_agg(r.razorpay_subscription_id) from (
      select a.razorpay_subscription_id from public.billing_checkout_attempts a
      where a.workspace_id = p_ws and a.status in ('created', 'superseded') and a.created_at > now() - interval '1 day'
      order by a.created_at desc limit 5) r), '[]'::jsonb);
  if v_reuse is null and (select count(*) from public.billing_checkout_attempts a
      where a.workspace_id = p_ws and a.created_at > now() - interval '1 hour') >= 5 then
    raise exception 'too_many_attempts' using errcode = '55000';
  end if;
  return jsonb_build_object(
    'plan_id', t.razorpay_plan_id, 'amount_minor', t.amount_minor, 'currency', upper(t.market::text),
    'client_limit', t.client_limit, 'market', t.market,
    'start_at', case when b.status = 'trialing' and t.code = 'solo' and b.trial_ends_at > now() + interval '10 minutes'
                     then b.trial_ends_at end,
    'reuse_subscription_id', v_reuse, 'recent_subscription_ids', v_recent);
end;
$$;
