-- Coach billing, step 1, part 2: every workspace gets a billing row, and the existing workspaces are classified (spec 8.1).
-- Still inactive: nothing reads workspace_billing yet. trial_ends_at stays null = "the trial starts when billing is switched
-- on" (Step 2). New workspaces start as usd; an admin action or sign-up detection changes the market later.

create or replace function private.create_billing_row() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.workspace_billing (workspace_id, market, status, tier_code, price_book, trial_ends_at)
  values (new.id, 'usd', 'trialing', 'free', 1, null)
  on conflict (workspace_id) do nothing;
  return new;
end;
$$;
revoke execute on function private.create_billing_row() from public, anon, authenticated, service_role;

create trigger workspaces_billing_row after insert on public.workspaces
  for each row execute function private.create_billing_row();

-- Idempotent: known ids are (re)set; every other workspace only gets a row if it has none.
create or replace function private.billing_backfill() returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_unclassified text;
begin
  update public.workspaces set is_test = true where id = 'ad74b837-e68c-4ce6-a06a-1b38732b4e3c' and not is_test;

  insert into public.workspace_billing (workspace_id, status, comp_reason, client_limit_override, comp_until)
  select k.id, 'comped', k.reason, null, null
  from (values
    ('ac9c2903-24ed-406d-8622-664fe86da4f3'::uuid, 'partner'),   -- Luis Bueno Coaching
    ('9686a502-bc17-448f-be61-459e3a458253'::uuid, 'test'),      -- Smoke Test
    ('62a25fe7-44f0-467e-ab0b-222063302102'::uuid, 'test'),      -- Pat Test Gym
    ('ad74b837-e68c-4ce6-a06a-1b38732b4e3c'::uuid, 'test')       -- Pump Daddy Coaching
  ) as k(id, reason)
  where exists (select 1 from public.workspaces w where w.id = k.id)
  on conflict (workspace_id) do update
    set status = 'comped', comp_reason = excluded.comp_reason, client_limit_override = null, comp_until = null;

  -- Everything else: test workspaces are comped, the rest trial (the trial clock starts when billing is switched on).
  insert into public.workspace_billing (workspace_id, status, comp_reason)
  select w.id, case when w.is_test then 'comped'::public.billing_status else 'trialing' end,
         case when w.is_test then 'test' end
  from public.workspaces w
  on conflict (workspace_id) do nothing;

  select string_agg(w.id || ' (' || w.name || ')', ', ') into v_unclassified
  from public.workspaces w
  where not w.is_test and w.id not in ('ac9c2903-24ed-406d-8622-664fe86da4f3', '9686a502-bc17-448f-be61-459e3a458253',
    '62a25fe7-44f0-467e-ab0b-222063302102', 'ad74b837-e68c-4ce6-a06a-1b38732b4e3c');
  if v_unclassified is not null then
    raise notice 'billing backfill: workspaces left as trialing: %', v_unclassified;
  end if;
end;
$$;
revoke execute on function private.billing_backfill() from public, anon, authenticated, service_role;

select private.billing_backfill();
