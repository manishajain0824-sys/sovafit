set local lock_timeout = '5s';

-- Billing audit (21 Dec 2026), PR B: M5, M1, M2.
--   M5  signed-in coaches (staff too) could read razorpay ids, normalised_email, signup_ip_country, comp_reason,
--       market_flag and promo_discount of the workspace_billing row: those columns are no longer granted.
--   M1  a trial that ends with a Solo subscription waiting for its first charge keeps the trial limit for 48 h and gets
--       no "your trial ended" email (the coach would fall to 5 clients for minutes to days until subscription.charged).
--   M2  no reconcile: a daily job (billing-retry function, task reconcile) re-fetches subscriptions whose period ended
--       a day ago or that have been past due 4 days, and applies what Razorpay says; admin_billing_attention lists
--       dead events (10 attempts, never processed) and flagged ones.
-- Deploy: migration, then the billing-retry function. Billing stays off.

-- M5 ---------------------------------------------------------------------------------------------------------------------
revoke select (market_flag, razorpay_customer_id, razorpay_subscription_id, replacement_subscription_id, comp_reason,
  promo_discount, signup_ip_country, normalised_email) on table public.workspace_billing from authenticated;

-- M1 ---------------------------------------------------------------------------------------------------------------------
create or replace function private.client_limit(p_ws uuid) returns integer
language plpgsql stable security definer set search_path = '' as $$
declare
  b public.workspace_billing%rowtype;
  v_limit integer;
begin
  select * into b from public.workspace_billing wb where wb.workspace_id = p_ws;
  if not found then
    return 5;
  end if;
  if b.status = 'comped' then
    return null;
  end if;
  if b.client_limit_override is not null then
    return b.client_limit_override;
  end if;
  if b.status = 'trialing' then
    return case
      when b.trial_ends_at is null or b.trial_ends_at > now() then 15
      -- Solo waiting for its first charge: the trial limit stays for 48 h after the trial ends (billing_expire_trials).
      when b.pending_tier_code is not null and b.razorpay_subscription_id is not null
           and b.trial_ends_at + interval '48 hours' > now() then 15
      else 5 end;
  end if;
  if b.status in ('active', 'past_due')
     or (b.status = 'cancelled' and b.current_period_end is not null and b.current_period_end > now()) then
    select t.client_limit into v_limit
    from public.billing_tiers t
    where t.code = b.tier_code and t.market = b.market and t.price_book = b.price_book
    order by (t.interval is not distinct from b.interval) desc, t.interval nulls first
    limit 1;
    return coalesce(v_limit, 5);
  end if;
  return 5;
end;
$$;

create or replace function private.billing_expire_trials() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
begin
  if not private.billing_enabled() then
    return 0;
  end if;
  update public.workspace_billing b set status = 'free'
  where b.status = 'trialing' and b.trial_ends_at is not null and b.trial_ends_at <= now()
    -- Solo is waiting for its first charge (the subscription starts at the trial end): the trial limit holds for 48 h.
    and not (b.pending_tier_code is not null and b.razorpay_subscription_id is not null
             and b.trial_ends_at + interval '48 hours' > now());
  get diagnostics v_count = row_count;
  delete from public.coach_signups s where s.completed_at is null and s.created_at < now() - interval '7 days';
  return v_count;
end;
$$;

create or replace function public.claim_trial_emails()
returns table (workspace_id uuid, kind text, about timestamptz, email text, first_name text, timezone text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not private.billing_enabled() then
    return;
  end if;
  return query
  with due as (
    select b.workspace_id, 'trial_ending'::text as kind, b.trial_ends_at as about, b.timezone
    from public.workspace_billing b
    where b.status = 'trialing' and b.trial_ends_at > now() and b.trial_ends_at <= now() + interval '3 days'
    union all
    select b.workspace_id, 'trial_ended', b.trial_ends_at, b.timezone
    from public.workspace_billing b
    where b.status = 'free' and b.trial_ends_at is not null
      and b.trial_ends_at <= now() and b.trial_ends_at > now() - interval '7 days'
      and b.pending_tier_code is null  -- a Solo subscription is on its way: "your trial ended" would be wrong
  ),
  claimed as (
    insert into public.billing_email_log as l (workspace_id, kind, about)
    select d.workspace_id, d.kind, d.about from due d
    on conflict do nothing
    returning l.workspace_id, l.kind, l.about
  )
  select c.workspace_id, c.kind, c.about, u.email::text, coalesce(p.first_name, ''), d.timezone
  from claimed c
  join due d on d.workspace_id = c.workspace_id and d.kind = c.kind
  join lateral (
    select m.user_id from public.workspace_members m
    where m.workspace_id = c.workspace_id and m.role = 'owner'
    order by m.created_at, m.user_id limit 1
  ) o on true
  join auth.users u on u.id = o.user_id
  left join public.profiles p on p.id = o.user_id;
end;
$$;

-- M2 ---------------------------------------------------------------------------------------------------------------------
-- Subscriptions worth asking Razorpay about: paid, linked, and either a day past their period end (a renewal event never
-- came) or past due for 4 days (the halt never came). Billing off: none.
create or replace function public.claim_billing_reconcile(p_limit integer default 25)
returns table (workspace_id uuid, subscription_id text, status text, current_period_end timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.billing_enabled() then
    return;
  end if;
  return query
  select b.workspace_id, b.razorpay_subscription_id, b.status::text, b.current_period_end
  from public.workspace_billing b
  where b.razorpay_subscription_id is not null and b.status in ('active', 'past_due')
    and ((b.current_period_end is not null and b.current_period_end < now() - interval '1 day')
         or (b.status = 'past_due' and b.past_due_since < now() - interval '4 days'))
    -- already flagged "period behind" in the last 7 days: one flag a week, so stuck rows cannot starve the others
    and not exists (select 1 from public.billing_events e
      where e.razorpay_event_id like 'reconcile\_' || b.razorpay_subscription_id || '\_period\_behind\_%'
        and e.received_at > now() - interval '7 days')
  order by b.current_period_end nulls first, b.workspace_id
  limit least(greatest(coalesce(p_limit, 25), 1), 100);
end;
$$;
revoke execute on function public.claim_billing_reconcile(integer) from public, anon, authenticated;
grant execute on function public.claim_billing_reconcile(integer) to service_role;

-- Posts {"task":"reconcile"} to the billing-retry function (same Vault secrets as billing_retry_dispatch).
create function public.billing_reconcile_dispatch() returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_url text;
  v_secret text;
begin
  if not private.billing_enabled() then
    return;
  end if;
  select s.decrypted_secret into v_url from vault.decrypted_secrets s where s.name = 'billing_retry_url';
  select s.decrypted_secret into v_secret from vault.decrypted_secrets s where s.name = 'billing_retry_secret';
  if coalesce(v_url, '') = '' or coalesce(v_secret, '') = '' then
    raise exception 'billing_reconcile_dispatch: create the Vault secrets billing_retry_url and billing_retry_secret '
      '(docs/runbooks/billing-retry.md)' using errcode = '55000';
  end if;
  perform net.http_post(
    url := v_url,
    body := '{"task":"reconcile"}'::jsonb,
    headers := jsonb_build_object('content-type', 'application/json', 'x-billing-secret', v_secret),
    timeout_milliseconds := 55000
  );
end;
$$;
revoke execute on function public.billing_reconcile_dispatch() from public, anon, authenticated, service_role;

-- Daily at 04:47 (cron_stagger.test.sql: no shared schedule, no quarter-hour). Re-running must not duplicate the job.
select cron.unschedule(jobid) from cron.job where jobname = 'billing-reconcile';
select cron.schedule('billing-reconcile', '47 4 * * *', 'select public.billing_reconcile_dispatch()');

-- "Needs attention" for the admin: events that died (10 attempts, never processed) and flagged ones of the last 30 days.
-- Owner only, like every other admin billing read (20261223800000_admin_billing_owner_only.sql).
create function public.admin_billing_attention(p_limit integer default 100)
returns table (id uuid, received_at timestamptz, event_type text, workspace_id uuid, workspace_name text,
  processed_at timestamptz, error text, attempts integer, flag text, razorpay_event_id text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.admin_require('owner');
  return query
  select e.id, e.received_at, e.event_type, e.workspace_id, coalesce(w.name, e.workspace_name), e.processed_at, e.error,
    e.attempts, e.flag, e.razorpay_event_id
  from public.billing_events e
  left join public.workspaces w on w.id = e.workspace_id
  where not coalesce(w.is_test, false)
    and ((e.processed_at is null and e.attempts >= 10)
         or (e.flag is not null and e.received_at > now() - interval '30 days'))
  order by e.received_at desc, e.id
  limit least(greatest(coalesce(p_limit, 100), 1), 500);
end;
$$;
revoke execute on function public.admin_billing_attention(integer) from public, anon;
grant execute on function public.admin_billing_attention(integer) to authenticated;
