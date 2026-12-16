-- Coach billing step 4 must-fix items (20261208100000_billing_mustfix.sql):
-- 1. move_invite_email moves an open invite to a new address in place (seat, plan kept; old link dead; no seat taken).
-- 2. A locked-out paused client's DELETE is refused with PT429 client_paused instead of RLS silently hiding the row,
--    under the same switch as the other lock-out guards. Active clients and coaches are unaffected.
begin;
select plan(27);

select tests.create_user('mf-coach@t.local', 'MF Coach') as coach \gset
select tests.create_user('mf-other@t.local', 'MF Other') as other \gset
select tests.create_user('mf-pia@t.local', 'Pia Paused') as pia \gset
select tests.create_user('mf-ada@t.local', 'Ada Active') as ada \gset
select tests.create_workspace('MF', :'coach') as ws \gset
select tests.create_workspace('MF Other', :'other') as ows \gset
select tests.add_client(:'ws', :'pia');
select tests.add_client(:'ws', :'ada');
insert into public.paused_clients (workspace_id, user_id) values (:'ws', :'pia');
insert into public.meals (workspace_id, client_id, eaten_on, calories) values (:'ws', :'pia', current_date, 100) returning id as pmeal_off \gset
insert into public.meals (workspace_id, client_id, eaten_on, calories) values (:'ws', :'pia', current_date, 200) returning id as pmeal \gset
insert into public.meals (workspace_id, client_id, eaten_on, calories) values (:'ws', :'ada', current_date, 300) returning id as ameal \gset
insert into public.body_measurements (workspace_id, client_id, measured_on, entered_by, source)
values (:'ws', :'pia', current_date, :'pia', 'client') returning id as pscan \gset

-- Catalog -----------------------------------------------------------------------------------------------------------
select is(
  (select array_agg(t.tgrelid::regclass::text order by t.tgrelid::regclass::text) from pg_trigger t
   where t.tgname = 'billing_client_lock_delete' and not t.tgisinternal
     and t.tgtype & 1 = 0 and t.tgtype & 2 = 2 and t.tgtype & 8 = 8), -- statement, before, delete
  (select array_agg(t.tgrelid::regclass::text order by t.tgrelid::regclass::text) from pg_trigger t
   where t.tgname = 'billing_client_lock' and not t.tgisinternal),
  'every table with the lock-out guard also refuses a paused client''s delete');
select ok(has_function_privilege('authenticated', 'public.move_invite_email(uuid, text)', 'execute')
  and not has_function_privilege('anon', 'public.move_invite_email(uuid, text)', 'execute'), 'move_invite_email: signed-in only');
select ok(not has_function_privilege('authenticated', 'private.billing_client_lock_guard()', 'execute'), 'the guard stays private');

-- 2. Deletes, lock off ----------------------------------------------------------------------------------------------
select tests.act_as(:'pia');
select lives_ok(format($$delete from public.meals where id = %L$$, :'pmeal_off'), 'off: a paused client deletes a meal');
reset role;
select is((select count(*) from public.meals where id = :'pmeal_off'), 0::bigint, 'off: the meal is gone');

-- Lock on: enforced, lock build reached. Switching enforcement on rebalances (un-pauses with seats free): pause again.
update public.app_config set billing_enforced = true, billing_lock_min_build = 25, ios_min_build = 25;
insert into public.paused_clients (workspace_id, user_id) values (:'ws', :'pia') on conflict do nothing;

select tests.act_as(:'pia');
select throws_ok(format($$delete from public.meals where id = %L$$, :'pmeal'), 'PT429', 'client_paused',
  'on: a paused client''s meal delete is refused, not silently hidden');
select throws_ok($$delete from public.meals where id = gen_random_uuid()$$, 'PT429', 'client_paused',
  'on: refused before any row is read (even a row that does not exist)');
select throws_ok(format($$delete from public.body_measurements where id = %L$$, :'pscan'), 'PT429', 'client_paused',
  'on: a paused client''s weight delete is refused');
select throws_ok($$delete from public.body_metrics where source = 'apple_health'$$, 'PT429', 'client_paused',
  'on: a paused client''s Apple Health clean-up is refused');
select throws_ok($$delete from public.client_task_completions where occurred_on = current_date$$, 'PT429', 'client_paused',
  'on: a paused client''s task un-tick is refused');
select throws_ok($$delete from public.community_reactions where reaction = 'like'$$, 'PT429', 'client_paused',
  'on: a paused client''s reaction removal is refused');
select throws_ok($$delete from public.community_blocks where true$$, 'PT429', 'client_paused',
  'on: a paused client''s unblock is refused');
reset role;
select is((select count(*) from public.meals where id = :'pmeal'), 1::bigint, 'on: the paused client''s meal is still there');
select is((select count(*) from public.body_measurements where id = :'pscan'), 1::bigint, 'on: the weight entry is still there');

select tests.act_as(:'ada');
select lives_ok(format($$delete from public.meals where id = %L$$, :'ameal'), 'on: an active client deletes a meal');
reset role;
select is((select count(*) from public.meals where id = :'ameal'), 0::bigint, 'on: the active client''s meal is gone');

select tests.act_as(:'coach');
select lives_ok(format($$delete from public.meals where id = %L$$, :'pmeal'), 'on: a coach''s delete is never refused by it');
reset role;

-- Off again (enforced, but older phones in use): the paused client deletes as before.
update public.app_config set ios_min_build = 24;
select tests.act_as(:'pia');
select lives_ok(format($$delete from public.body_measurements where id = %L$$, :'pscan'),
  'ios_min_build below the lock build: a paused client deletes as before');
reset role;
update public.app_config set billing_enforced = false, billing_lock_min_build = null;

-- 1. move_invite_email ------------------------------------------------------------------------------------------------
select tests.create_invite(:'ws', 'old@mf.test', 'Ana Torres', :'coach', 'mf-old-token',
  now() + interval '10 days', now() - interval '4 days') as inv \gset
select tests.create_invite(:'ws', 'taken@mf.test', 'Tom Taken', :'coach', 'mf-taken-token') as taken \gset
select expires_at as inv_expires, token_hash as inv_hash from public.client_invites where id = :'inv' \gset
select private.seats_in_use(:'ws') as seats_before \gset

select tests.act_as(:'other');
select throws_ok(format($$select public.move_invite_email(%L, 'x@mf.test')$$, :'inv'), '42501', null,
  'another workspace''s coach can''t move the invite');
reset role;
select tests.act_as(:'coach');
select throws_ok(format($$select public.move_invite_email(%L, ' OLD@mf.test ')$$, :'inv'), '22023', null, 'the same email is refused');
select throws_ok(format($$select public.move_invite_email(%L, 'taken@mf.test')$$, :'inv'), '23505', null,
  'an email with an open invite already is refused');
select lives_ok(format($$select public.move_invite_email(%L, ' New@MF.test ')$$, :'inv'), 'the coach moves the invite');
reset role;
select is((select email::text from public.client_invites where id = :'inv'), 'new@mf.test', 'same row, new (normalised) email');
select isnt((select token_hash from public.client_invites where id = :'inv'), :'inv_hash', 'the old link no longer works');
select ok((select sent_at < now() - interval '2 minutes' and expires_at = :'inv_expires'::timestamptz
           from public.client_invites where id = :'inv'),
  'sent_at backdated past the resend cooldown; the expiry (and so its seat) unchanged');
select is(private.seats_in_use(:'ws'), :'seats_before'::integer, 'no seat taken or freed');

update public.client_invites set accepted_at = now(), accepted_by = :'ada' where id = :'taken';
select tests.act_as(:'coach');
select throws_ok(format($$select public.move_invite_email(%L, 'z@mf.test')$$, :'taken'), '55000', null,
  'an accepted invite can''t be moved');
reset role;

select * from finish();
rollback;
