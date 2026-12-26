set local lock_timeout = '5s';

-- Billing audit (21 Dec 2026), PR C (DRAFT, waits for the CA's answers: ~/sovafit-ops/audits/billing-ca-questions.md):
--   H4a the buyer's state and GSTIN are stored; place of supply (CGST+SGST or IGST) follows the buyer's state vs ours
--   H4b public.billing_live_readiness() lists what is still missing before real money (invoice switch, our state, ...)
--   H4c a refund issues a credit note (series CNS live / CNT test), gap-free like invoices
-- H4d (coach can see and download invoices) and the live-checkout block are app/function work: later PRs.
-- Billing stays off; nothing here runs until a payment is captured.

-- H4a ---------------------------------------------------------------------------------------------------------------------
alter table public.app_config
  add column supplier_state_code text check (supplier_state_code ~ '^(0[1-9]|[12][0-9]|3[0-8]|97)$');

alter table public.workspace_billing
  add column buyer_legal_name text check (char_length(buyer_legal_name) <= 200),
  add column buyer_gstin text check (buyer_gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  add column buyer_state_code text check (buyer_state_code ~ '^(0[1-9]|[12][0-9]|3[0-8]|97)$');
-- The new columns are not in the coaches' column grant: they set them through set_billing_buyer_details only.

alter table public.billing_invoices add column buyer_state_code text;

create function public.set_billing_buyer_details(p_ws uuid, p_name text, p_gstin text, p_state text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_name text := nullif(btrim(p_name), '');
  v_gstin text := nullif(upper(btrim(p_gstin)), '');
  v_state text := nullif(btrim(p_state), '');
begin
  if not private.billing_enabled() then
    raise exception 'billing is switched off' using errcode = '55000';
  end if;
  if (select auth.uid()) is null or not private.is_workspace_owner(p_ws) or not public.is_coach_of(p_ws) then
    raise exception 'only the workspace owner can set billing details' using errcode = '42501';
  end if;
  -- A GSTIN starts with the state code: they must agree, so the tax split cannot be gamed.
  if v_gstin is not null and v_state is not null and left(v_gstin, 2) <> v_state then
    raise exception 'GSTIN does not match the state' using errcode = '22023';
  end if;
  v_state := coalesce(v_state, left(v_gstin, 2));
  -- The table's own checks, asked first: these errors name no value.
  if char_length(v_name) > 200 then
    raise exception 'the name is too long' using errcode = '22023';
  end if;
  if v_gstin !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' then
    raise exception 'not a GSTIN' using errcode = '22023';
  end if;
  if v_state !~ '^(0[1-9]|[12][0-9]|3[0-8]|97)$' then
    raise exception 'not a state code' using errcode = '22023';
  end if;
  update public.workspace_billing
  set buyer_legal_name = v_name, buyer_gstin = v_gstin, buyer_state_code = v_state
  where workspace_id = p_ws;
  if not found then
    raise exception 'this workspace has no billing row' using errcode = 'P0002';
  end if;
end;
$$;
revoke execute on function public.set_billing_buyer_details(uuid, text, text, text) from public, anon;
grant execute on function public.set_billing_buyer_details(uuid, text, text, text) to authenticated;

-- Same as 20261217100000 plus: place of supply from the buyer's state (when both states are known), buyer name, GSTIN
-- and state copied onto the invoice. Unknown state: the caller's p_supply as before.
create or replace function private.billing_issue_invoice(p_payment uuid, p_supply text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  p public.billing_payments%rowtype;
  b public.workspace_billing%rowtype;
  v_id uuid;
  v_test boolean := not coalesce((select c.billing_invoices_live from public.app_config c limit 1), false);
  v_ours text := (select c.supplier_state_code from public.app_config c limit 1);
  v_fy text;
  v_taxable bigint;
  v_gst bigint;
  v_supply text;
begin
  select * into p from public.billing_payments where id = p_payment for update;
  if not found or p.status <> 'captured' then
    return null;
  end if;
  select i.id into v_id from public.billing_invoices i where i.billing_payment_id = p_payment;
  if found then
    return v_id;
  end if;
  select * into b from public.workspace_billing where workspace_id = p.workspace_id;
  v_fy := private.billing_fy(coalesce(p.paid_at, now()));
  if upper(p.currency) = 'INR' then
    v_supply := case
      -- ASSUMPTION (CA Q2, Q0): the buyer's own state decides; with no state known (the webhook never sends place_of_supply)
      -- the invoice is CGST+SGST. Q0: we are not GST-registered yet, but the invoice still charges 18%.
      when v_ours is not null and b.buyer_state_code is not null then case when v_ours = b.buyer_state_code then 'intra' else 'inter' end
      when p_supply = 'inter' then 'inter'
      else 'intra' end;
    v_taxable := round(p.amount_minor::numeric * 100 / 118)::bigint;
  else
    -- ASSUMPTION (CA Q8): USD is an export of services (no GST) even if the coach has an Indian GSTIN or state.
    v_supply := 'export';
    v_taxable := p.amount_minor;
  end if;
  v_gst := p.amount_minor - v_taxable;
  insert into public.billing_invoices (workspace_id, workspace_name, billing_payment_id, number, fy, currency,
    amount_minor, taxable_minor, cgst_minor, sgst_minor, igst_minor, place_of_supply, buyer_name, buyer_gstin,
    buyer_state_code, issued_at, is_test)
  values (p.workspace_id, p.workspace_name, p.id, private.billing_alloc_invoice_no(v_fy, v_test), v_fy, upper(p.currency),
    p.amount_minor, v_taxable,
    case when v_supply = 'intra' then v_gst / 2 else 0 end,
    case when v_supply = 'intra' then v_gst - v_gst / 2 else 0 end,
    case when v_supply = 'inter' then v_gst else 0 end,
    v_supply, coalesce(b.buyer_legal_name, p.workspace_name), b.buyer_gstin, b.buyer_state_code,
    coalesce(p.paid_at, now()), v_test)
  returning id into v_id;
  update public.billing_payments set tax_minor = v_gst where id = p.id;
  return v_id;
end;
$$;

-- H4c ---------------------------------------------------------------------------------------------------------------------
alter table public.billing_invoice_counters drop constraint billing_invoice_counters_prefix_check;
alter table public.billing_invoice_counters
  add constraint billing_invoice_counters_prefix_check check (prefix in ('SOV', 'TST', 'CNS', 'CNT'));

create table public.billing_credit_notes (
  id uuid primary key default gen_random_uuid(),
  -- The invoice carries the workspace; a credit note is a tax record, so its invoice can never be deleted.
  billing_invoice_id uuid not null unique references public.billing_invoices (id) on delete restrict,
  number text not null unique check (char_length(number) <= 16),
  fy text not null check (fy ~ '^\d{4}-\d{2}$'),
  currency text not null,
  amount_minor bigint not null check (amount_minor >= 0),
  taxable_minor bigint not null check (taxable_minor >= 0),
  cgst_minor bigint not null default 0 check (cgst_minor >= 0),
  sgst_minor bigint not null default 0 check (sgst_minor >= 0),
  igst_minor bigint not null default 0 check (igst_minor >= 0),
  issued_at timestamptz not null default now(),
  is_test boolean not null,
  check (taxable_minor + cgst_minor + sgst_minor + igst_minor = amount_minor)
);
alter table public.billing_credit_notes enable row level security;
revoke all on table public.billing_credit_notes from public, anon, authenticated, service_role;
grant select on table public.billing_credit_notes to service_role;

-- Series number like billing_alloc_invoice_no, own prefix (CNS/26-27/000001).
create function private.billing_alloc_credit_note_no(p_fy text, p_test boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_prefix text := case when p_test then 'CNT' else 'CNS' end;
  v_no integer;
begin
  if p_fy is null or p_fy !~ '^\d{4}-\d{2}$' then
    raise exception 'financial year must look like 2026-27' using errcode = '22023';
  end if;
  insert into public.billing_invoice_counters as c (fy, prefix, next_no) values (p_fy, v_prefix, 2)
  on conflict (fy, prefix) do update set next_no = c.next_no + 1
  returning c.next_no - 1 into v_no;
  return v_prefix || '/' || substr(p_fy, 3) || '/' || lpad(v_no::text, 6, '0');
end;
$$;

-- ASSUMPTION (CA Q7): a lost dispute gets a credit note like a refund (the CA may say: keep the invoice, book a loss).
-- A payment that turns refunded (or a lost dispute) gets one credit note for the whole invoice (the app only handles
-- full refunds, billing_apply refund_full). Partial refunds are not modelled: see the CA questions.
create function private.billing_credit_note_on_refund() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  i public.billing_invoices%rowtype;
  v_fy text := private.billing_fy(now());
begin
  select * into i from public.billing_invoices where billing_payment_id = new.id;
  if not found or exists (select 1 from public.billing_credit_notes n where n.billing_invoice_id = i.id) then
    return new;
  end if;
  insert into public.billing_credit_notes (billing_invoice_id, number, fy, currency, amount_minor,
    taxable_minor, cgst_minor, sgst_minor, igst_minor, is_test)
  values (i.id, private.billing_alloc_credit_note_no(v_fy, i.is_test), v_fy, i.currency, i.amount_minor,
    i.taxable_minor, i.cgst_minor, i.sgst_minor, i.igst_minor, i.is_test);
  return new;
end;
$$;
create trigger billing_payments_credit_note
  after update of status on public.billing_payments
  for each row when (new.status in ('refunded', 'dispute_lost') and old.status is distinct from new.status)
  execute function private.billing_credit_note_on_refund();
revoke execute on function private.billing_alloc_credit_note_no(text, boolean), private.billing_credit_note_on_refund()
  from public, anon, authenticated, service_role;

-- H4b ---------------------------------------------------------------------------------------------------------------------
-- What is still missing before the first real payment (run it from the SQL editor, runbook billing-switch-on.md).
create function public.billing_live_readiness() returns table (problem text)
language sql stable security definer set search_path = '' as $$
  select p from (
    select 'billing_invoices_live is off: real payments would get TST (test) invoices' as p
      where not coalesce((select c.billing_invoices_live from public.app_config c limit 1), false)
    union all
    select 'supplier_state_code is not set: every INR invoice would be CGST+SGST'
      where (select c.supplier_state_code from public.app_config c limit 1) is null
    union all
    select 'workspace ' || coalesce(pay.workspace_name, pay.workspace_id::text) || ' paid in INR but has no buyer_state_code'
    from (select distinct bp.workspace_id, bp.workspace_name from public.billing_payments bp
          where bp.status = 'captured' and upper(bp.currency) = 'INR') pay
    left join public.workspace_billing wb on wb.workspace_id = pay.workspace_id
    where wb.buyer_state_code is null
  ) x;
$$;
revoke execute on function public.billing_live_readiness() from public, anon, authenticated;
grant execute on function public.billing_live_readiness() to service_role;
