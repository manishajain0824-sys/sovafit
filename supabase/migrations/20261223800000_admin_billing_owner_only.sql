-- Admin billing is owner-only (owner decision, MJ, Dec 2026). The admin_billing_* reads (20261130200000) accepted any admin
-- role, so a readonly or support admin could call them and download the billing log even though the menu hid it.
-- Same six functions, same bodies and grants; the only change is private.admin_require('owner') instead of 'readonly'.
-- Deploy order: the release workflow runs the database first, then the coach site, then the admin site. In the gap between
-- the database and the admin site, the OLD admin site still asks these functions for every role, so a readonly or support
-- admin gets error pages on Overview, Coaches and the coach page (owners are not affected). Keep the gap short; prod
-- is believed to have owners only today (not verified).

create or replace function public.admin_billing_coaches()
returns table (workspace_id uuid, is_test boolean, has_billing boolean, status public.billing_status,
  tier_code public.billing_tier, "interval" public.billing_interval, market public.billing_market, market_flag text,
  client_limit integer, client_limit_override integer, active_clients integer, paused_clients integer,
  open_invites integer, seats_in_use integer, trial_ends_at timestamptz, current_period_end timestamptz,
  cancel_at_period_end boolean, comp_reason text, comp_until timestamptz, pending_tier_code public.billing_tier)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.admin_require('owner');
  return query
  select w.id, w.is_test, b.workspace_id is not null, b.status, b.tier_code, b.interval, b.market, b.market_flag,
    private.client_limit(w.id), b.client_limit_override,
    (select count(*)::integer from public.workspace_members m
     where m.workspace_id = w.id and m.role = 'client'
       and not exists (select 1 from public.paused_clients p where p.workspace_id = m.workspace_id and p.user_id = m.user_id)),
    (select count(*)::integer from public.paused_clients p
     join public.workspace_members m on m.workspace_id = p.workspace_id and m.user_id = p.user_id and m.role = 'client'
     where p.workspace_id = w.id),
    (select count(*)::integer from public.client_invites i
     where i.workspace_id = w.id and i.accepted_at is null and i.expires_at > now()),
    private.seats_in_use(w.id),
    b.trial_ends_at, b.current_period_end, coalesce(b.cancel_at_period_end, false), b.comp_reason, b.comp_until,
    b.pending_tier_code
  from public.workspaces w
  left join public.workspace_billing b on b.workspace_id = w.id;
end;
$$;

create or replace function public.admin_billing_paused(p_ws uuid)
returns table (user_id uuid, name text, paused_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.admin_require('owner');
  return query
  select p.user_id, private.admin_name(p.user_id), p.paused_at
  from public.paused_clients p
  where p.workspace_id = p_ws
  order by p.paused_at desc, p.user_id;
end;
$$;

create or replace function public.admin_billing_events(p_ws uuid default null, p_type text default null, p_limit integer default 200,
  p_show_test boolean default false)
returns table (id uuid, received_at timestamptz, event_type text, workspace_id uuid, workspace_name text,
  processed_at timestamptz, error text, attempts integer, next_retry_at timestamptz, razorpay_event_id text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.admin_require('owner');
  return query select * from private.admin_billing_event_rows(p_ws, p_type,
    least(greatest(coalesce(p_limit, 200), 1), 1000), coalesce(p_show_test, false));
end;
$$;

create or replace function public.admin_billing_event_types()
returns setof text
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.admin_require('owner');
  return query select distinct e.event_type from public.billing_events e order by 1;
end;
$$;

create or replace function public.admin_billing_events_export(p_ws uuid default null, p_type text default null,
  p_show_test boolean default false)
returns table (id uuid, received_at timestamptz, event_type text, workspace_id uuid, workspace_name text,
  processed_at timestamptz, error text, attempts integer, next_retry_at timestamptz, razorpay_event_id text)
language plpgsql security definer set search_path = '' as $$
declare
  v_rows integer;
begin
  perform private.admin_require('owner');
  return query select * from private.admin_billing_event_rows(p_ws, p_type, 10000, coalesce(p_show_test, false));
  get diagnostics v_rows = row_count;
  perform private.admin_audit('export_billing_log', null,
    jsonb_build_object('workspace_id', p_ws, 'event_type', p_type, 'show_test', coalesce(p_show_test, false), 'rows', v_rows));
end;
$$;

create or replace function public.admin_billing_payments(p_ws uuid default null, p_limit integer default 200)
returns table (id uuid, paid_at timestamptz, created_at timestamptz, workspace_id uuid, workspace_name text,
  is_test boolean, amount_minor bigint, currency text, fee_minor bigint, tax_minor bigint, method text, status text,
  initiated_by text, razorpay_payment_id text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.admin_require('owner');
  return query
  select p.id, p.paid_at, p.created_at, p.workspace_id, coalesce(w.name, p.workspace_name), coalesce(w.is_test, false),
    p.amount_minor, p.currency, p.fee_minor, p.tax_minor, p.method, p.status, p.initiated_by, p.razorpay_payment_id
  from public.billing_payments p
  left join public.workspaces w on w.id = p.workspace_id
  where p_ws is null or p.workspace_id = p_ws
  order by coalesce(p.paid_at, p.created_at) desc, p.id
  limit least(greatest(coalesce(p_limit, 200), 1), 1000);
end;
$$;

