begin;
select plan(13);

select tests.create_user('bb-coach@t.local', 'BB Coach') as coach \gset
select tests.create_workspace('BB One', :'coach') as ws1 \gset

-- billing_row_on_any_workspace_insert
select is((select count(*)::int from public.workspace_billing where workspace_id = :'ws1'), 1, 'new workspace gets exactly one billing row');
select results_eq(format($$select status::text, tier_code::text, market::text, price_book, trial_ends_at is null
  from public.workspace_billing where workspace_id = %L$$, :'ws1'),
  $$values ('trialing', 'free', 'usd', 1, true)$$, 'default row: trialing, free, usd, price book 1, trial_ends_at null');
select has_trigger('public', 'workspaces', 'workspaces_billing_row', 'trigger exists');

-- Known workspaces (fresh insert via trigger => trialing; the backfill must comp them)
insert into public.workspaces (id, name) values
  ('ac9c2903-24ed-406d-8622-664fe86da4f3', 'Luis Bueno Coaching'),
  ('9686a502-bc17-448f-be61-459e3a458253', 'Smoke Test'),
  ('62a25fe7-44f0-467e-ab0b-222063302102', 'Pat Test Gym'),
  ('ad74b837-e68c-4ce6-a06a-1b38732b4e3c', 'Pump Daddy Coaching')
on conflict (id) do nothing;
insert into public.workspaces (name, is_test) values ('BB Flagged Test', true) returning id as ws_t \gset
insert into public.workspaces (name) values ('BB Other') returning id as ws_o \gset
-- make sure the known rows start from the trigger default, and the other rows too
update public.workspace_billing set status = 'trialing', comp_reason = null, comp_until = null, client_limit_override = 7
  where workspace_id in ('ac9c2903-24ed-406d-8622-664fe86da4f3', '9686a502-bc17-448f-be61-459e3a458253',
  '62a25fe7-44f0-467e-ab0b-222063302102', 'ad74b837-e68c-4ce6-a06a-1b38732b4e3c');
update public.workspaces set is_test = false where id = 'ad74b837-e68c-4ce6-a06a-1b38732b4e3c';
delete from public.workspace_billing where workspace_id in (:'ws_t', :'ws_o');

select private.billing_backfill();

select results_eq($$select status::text, comp_reason, client_limit_override, comp_until from public.workspace_billing
  where workspace_id = 'ac9c2903-24ed-406d-8622-664fe86da4f3'$$,
  $$values ('comped', 'partner', null::integer, null::timestamptz)$$, 'Luis is comped as partner, unlimited, no end');
select results_eq($$select workspace_id::text, status::text, comp_reason from public.workspace_billing
  where workspace_id in ('9686a502-bc17-448f-be61-459e3a458253', '62a25fe7-44f0-467e-ab0b-222063302102',
  'ad74b837-e68c-4ce6-a06a-1b38732b4e3c') order by workspace_id$$,
  $$values ('62a25fe7-44f0-467e-ab0b-222063302102', 'comped', 'test'), ('9686a502-bc17-448f-be61-459e3a458253', 'comped', 'test'),
  ('ad74b837-e68c-4ce6-a06a-1b38732b4e3c', 'comped', 'test')$$, 'three test workspaces comped as test');
select is((select is_test from public.workspaces where id = 'ad74b837-e68c-4ce6-a06a-1b38732b4e3c'), true, 'Pump Daddy is flagged is_test');
select results_eq(format($$select status::text, comp_reason from public.workspace_billing where workspace_id = %L$$, :'ws_t'),
  $$values ('comped', 'test')$$, 'other is_test workspace is comped as test');
select results_eq(format($$select status::text, comp_reason, trial_ends_at is null from public.workspace_billing where workspace_id = %L$$, :'ws_o'),
  $$values ('trialing', null, true)$$, 'other workspace is trialing with no trial end');
select is((select count(*)::int from public.workspaces w where not exists
  (select 1 from public.workspace_billing b where b.workspace_id = w.id)), 0, 'every workspace has a billing row');

-- Idempotent, and does not overwrite other workspaces' rows
update public.workspace_billing set status = 'active', tier_code = 'pro' where workspace_id = :'ws_o';
select private.billing_backfill();
select results_eq(format($$select status::text, tier_code::text from public.workspace_billing where workspace_id = %L$$, :'ws_o'),
  $$values ('active', 'pro')$$, 'backfill leaves unknown workspaces alone on re-run');
select is((select status::text from public.workspace_billing where workspace_id = 'ac9c2903-24ed-406d-8622-664fe86da4f3'), 'comped', 'known rows stay comped on re-run');

-- Not callable by app roles
select tests.act_as(:'coach');
select throws_ok($$select private.billing_backfill()$$, '42501', null, 'authenticated cannot run backfill');
select throws_ok($$select private.create_billing_row()$$, '42501', null, 'authenticated cannot call the trigger function');
reset role;

select finish();
rollback;
