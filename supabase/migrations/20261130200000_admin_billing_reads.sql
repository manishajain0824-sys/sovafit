-- Coach billing, step 5 (admin, no payments yet): read functions for the admin site's billing card, Coaches list flags,
-- Billing log (with an audited CSV export) and the Overview counts. Spec: docs/superpowers/specs/2026-11-29-coach-billing-design.md
-- section 9. Plan: docs/superpowers/plans/2026-11-30-admin-billing-view.md.
--
-- Read-only: nothing here changes billing. All need the readonly admin role or higher and an aal2 session
-- (private.admin_require), like admin_coaches. Limits and seats come from private.client_limit / private.seats_in_use,
-- so the admin site shows exactly what enforcement will use. Razorpay payloads and card / UPI details are never returned.

-- One row per workspace (a workspace with no billing row is still listed, has_billing = false).
-- client_limit null = unlimited (comped).
create function public.admin_billing_coaches()
returns table (workspace_id uuid, is_test boolean, has_billing boolean, status public.billing_status,
  tier_code public.billing_tier, "interval" public.billing_interval, market public.billing_market, market_flag text,
  client_limit integer, client_limit_override integer, active_clients integer, paused_clients integer,
  open_invites integer, seats_in_use integer, trial_ends_at timestamptz, current_period_end timestamptz,
  cancel_at_period_end boolean, comp_reason text, comp_until timestamptz, pending_tier_code public.billing_tier)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.admin_require('readonly');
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

-- The workspace's paused clients, most recently paused first.
create function public.admin_billing_paused(p_ws uuid)
returns table (user_id uuid, name text, paused_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.admin_require('readonly');
  return query
  select p.user_id, private.admin_name(p.user_id), p.paused_at
  from public.paused_clients p
  where p.workspace_id = p_ws
  order by p.paused_at desc, p.user_id;
end;
$$;

-- Billing log rows, newest first. p_ws / p_type null = all; test workspaces' events only when p_show_test (events whose
-- workspace was deleted are always shown). Shared by the page and the export.
create function private.admin_billing_event_rows(p_ws uuid, p_type text, p_limit integer, p_show_test boolean)
returns table (id uuid, received_at timestamptz, event_type text, workspace_id uuid, workspace_name text,
  processed_at timestamptz, error text, attempts integer, next_retry_at timestamptz, razorpay_event_id text)
language sql stable security definer set search_path = '' as $$
  select e.id, e.received_at, e.event_type, e.workspace_id, coalesce(w.name, e.workspace_name), e.processed_at, e.error,
    e.attempts, e.next_retry_at, e.razorpay_event_id
  from public.billing_events e
  left join public.workspaces w on w.id = e.workspace_id
  where (p_ws is null or e.workspace_id = p_ws) and (p_type is null or e.event_type = p_type)
    and (p_show_test or not coalesce(w.is_test, false))
  order by e.received_at desc, e.id
  limit p_limit;
$$;
revoke execute on function private.admin_billing_event_rows(uuid, text, integer, boolean) from public, anon, authenticated;

create function public.admin_billing_events(p_ws uuid default null, p_type text default null, p_limit integer default 200,
  p_show_test boolean default false)
returns table (id uuid, received_at timestamptz, event_type text, workspace_id uuid, workspace_name text,
  processed_at timestamptz, error text, attempts integer, next_retry_at timestamptz, razorpay_event_id text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.admin_require('readonly');
  return query select * from private.admin_billing_event_rows(p_ws, p_type,
    least(greatest(coalesce(p_limit, 200), 1), 1000), coalesce(p_show_test, false));
end;
$$;

-- For the Billing log's type filter.
create function public.admin_billing_event_types()
returns setof text
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.admin_require('readonly');
  return query select distinct e.event_type from public.billing_events e order by 1;
end;
$$;

-- The CSV download: the same rows (up to 10,000), and one audit row saying what was exported.
create function public.admin_billing_events_export(p_ws uuid default null, p_type text default null,
  p_show_test boolean default false)
returns table (id uuid, received_at timestamptz, event_type text, workspace_id uuid, workspace_name text,
  processed_at timestamptz, error text, attempts integer, next_retry_at timestamptz, razorpay_event_id text)
language plpgsql security definer set search_path = '' as $$
declare
  v_rows integer;
begin
  perform private.admin_require('readonly');
  return query select * from private.admin_billing_event_rows(p_ws, p_type, 10000, coalesce(p_show_test, false));
  get diagnostics v_rows = row_count;
  perform private.admin_audit('export_billing_log', null,
    jsonb_build_object('workspace_id', p_ws, 'event_type', p_type, 'show_test', coalesce(p_show_test, false), 'rows', v_rows));
end;
$$;

-- Payments (none until payments go live). p_ws null = all; newest first.
create function public.admin_billing_payments(p_ws uuid default null, p_limit integer default 200)
returns table (id uuid, paid_at timestamptz, created_at timestamptz, workspace_id uuid, workspace_name text,
  is_test boolean, amount_minor bigint, currency text, fee_minor bigint, tax_minor bigint, method text, status text,
  initiated_by text, razorpay_payment_id text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.admin_require('readonly');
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

revoke execute on function public.admin_billing_coaches(), public.admin_billing_paused(uuid),
  public.admin_billing_events(uuid, text, integer, boolean), public.admin_billing_event_types(),
  public.admin_billing_events_export(uuid, text, boolean), public.admin_billing_payments(uuid, integer)
  from public, anon, authenticated;
grant execute on function public.admin_billing_coaches(), public.admin_billing_paused(uuid),
  public.admin_billing_events(uuid, text, integer, boolean), public.admin_billing_event_types(),
  public.admin_billing_events_export(uuid, text, boolean), public.admin_billing_payments(uuid, integer)
  to authenticated;
