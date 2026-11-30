-- Coach billing step 4, task 2 (20261130410000_billing_rebalance.sql): the active/paused split follows every limit
-- change (billing row updates, cancelled and expired invites, switching enforcement on), choose_active_clients counts
-- open invites, Live Sync skips paused clients, trial_ends_at is set when billing is switched on, and my_billing gives
-- a coach their numbers. Nothing changes while billing_enforced = false.
begin;
select plan(76);

create or replace function tests.rb_paused(p_ws uuid) returns integer language sql as $$
  select count(*)::integer from public.paused_clients where workspace_id = p_ws;
$$;
create or replace function tests.rb_clients(p_ws uuid, p_prefix text, p_n integer) returns void language plpgsql as $$
begin
  for i in 1..p_n loop
    perform tests.add_client(p_ws, tests.create_user(p_prefix || i || '@t.local', p_prefix || ' ' || i));
  end loop;
end;
$$;
create or replace function tests.rb_user(p_email text) returns uuid language sql stable security definer set search_path = '' as $$
  select u.id from auth.users u where u.email = p_email;
$$;
create or replace function tests.flush() returns void language plpgsql as $$
begin
  set constraints public.program_live_sync_queue_run immediate;
  set constraints public.program_live_sync_queue_run deferred;
end;
$$;
grant execute on function tests.flush() to authenticated, anon;

-- Catalog -------------------------------------------------------------------------------------------------------------
select ok(has_function_privilege('service_role', 'public.billing_rebalance(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.billing_rebalance(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.billing_rebalance(uuid)', 'execute'),
  'billing_rebalance(ws): the service role only');
select ok(has_function_privilege('authenticated', 'public.my_billing(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.my_billing(uuid)', 'execute'), 'my_billing: signed-in users only');
select is((select schedule from cron.job where jobname = 'billing-rebalance'), '23 * * * *', 'hourly rebalance job');
select ok(not has_function_privilege('authenticated', 'private.billing_rebalance_all()', 'execute'), 'rebalance_all is private');

-- Fixtures while billing is off ---------------------------------------------------------------------------------------
select tests.create_user('rb-coach@t.local', 'RB Coach') as coach \gset
select tests.create_workspace('RB Free', :'coach') as ws \gset
update public.workspace_billing set status = 'free' where workspace_id = :'ws';
select tests.rb_clients(:'ws', 'rb-c', 7);
select tests.create_user('rb-coach2@t.local', 'RB Coach 2') as coach2 \gset
select tests.create_workspace('RB Trial', :'coach2') as ws2 \gset
select tests.create_user('rb-comp@t.local', 'RB Comp') as coach3 \gset
select tests.create_workspace('RB Comped', :'coach3') as ws3 \gset
update public.workspace_billing set status = 'comped' where workspace_id = :'ws3';
select tests.rb_clients(:'ws3', 'rb-k', 6);

-- Off: nothing changes -------------------------------------------------------------------------------------------------
select is((select trial_ends_at from public.workspace_billing where workspace_id = :'ws2'), null,
  'off: a new workspace''s trial has no end yet (it starts when billing is switched on)');
update public.workspace_billing set client_limit_override = 2 where workspace_id = :'ws';
select is(tests.rb_paused(:'ws'), 0, 'off: a lower limit pauses nobody');
update public.workspace_billing set client_limit_override = null where workspace_id = :'ws';
select tests.create_invite(:'ws', 'rb-inv0@t.local', 'Inv Zero', :'coach', 'rb-tok0') as inv0 \gset
delete from public.client_invites where id = :'inv0';
select is(tests.rb_paused(:'ws'), 0, 'off: cancelling an invite changes nobody');
select is(private.billing_rebalance_all(), 0, 'off: the hourly job does nothing');
set local role service_role;
select lives_ok(format($$select public.billing_rebalance(%L)$$, :'ws'), 'off: the service role may call billing_rebalance');
reset role;
select is(tests.rb_paused(:'ws'), 0, 'off: billing_rebalance pauses nobody');

-- my_billing while off.
select tests.act_as(:'coach');
select is((public.my_billing(:'ws') ->> 'enforced')::boolean, false, 'my_billing says billing is not enforced');
select is((public.my_billing(:'ws') ->> 'clients_locked_out')::boolean, false, 'my_billing says paused clients are not locked out');
select is((public.my_billing(:'ws') ->> 'active')::int, 7, 'my_billing: 7 active clients');
select is((public.my_billing(:'ws') ->> 'limit')::int, 5, 'my_billing: free limit 5');
select is((public.my_billing(:'ws') ->> 'choice_free')::boolean, true, 'my_billing: the first choice is free');
select ok(not (public.my_billing(:'ws') ? 'razorpay_subscription_id'), 'my_billing has no payment details');
select throws_ok(format($$select public.my_billing(%L)$$, :'ws2'), '42501', null, 'my_billing: not for another workspace');
reset role;
select tests.act_as(tests.rb_user('rb-c1@t.local'));
select throws_ok(format($$select public.my_billing(%L)$$, :'ws'), '42501', null, 'my_billing: not for a client');
reset role;

-- billing_enabled on: trials get their end date (must-do 6) ---------------------------------------------------------
update public.app_config set billing_enabled = true;
select ok((select trial_ends_at between now() + interval '29 days 23 hours' and now() + interval '30 days 1 hour'
  from public.workspace_billing where workspace_id = :'ws2'), 'billing enabled: a trialing workspace''s trial ends in 30 days');
select is((select trial_ends_at from public.workspace_billing where workspace_id = :'ws'), null, 'billing enabled: a free workspace gets no trial');
select tests.create_user('rb-coach4@t.local', 'RB Coach 4') as coach4 \gset
select tests.create_workspace('RB New', :'coach4') as ws4 \gset
select ok((select trial_ends_at > now() + interval '29 days' from public.workspace_billing where workspace_id = :'ws4'),
  'billing enabled: a new workspace starts a 30-day trial');
select is(tests.rb_paused(:'ws'), 0, 'billing enabled but not enforced: still nobody paused');

-- billing_enforced on: one-time rebalance across all workspaces (must-do 5) ---------------------------------------------
update public.app_config set billing_enforced = true;
select is(tests.rb_paused(:'ws'), 2, 'enforced: the free workspace with 7 clients is rebalanced at once (2 paused)');
select is(tests.rb_paused(:'ws3'), 0, 'enforced: comped workspaces never pause');

-- Billing row updates rebalance (must-do 4) ---------------------------------------------------------------------------
update public.workspace_billing set status = 'active', tier_code = 'solo', interval = 'month' where workspace_id = :'ws';
select is(tests.rb_paused(:'ws'), 0, 'upgrade to Solo (15): everyone is active again at once');
update public.workspace_billing set status = 'lapsed' where workspace_id = :'ws';
select is(tests.rb_paused(:'ws'), 2, 'lapse to Free: back to 5 active');
update public.workspace_billing set client_limit_override = 6 where workspace_id = :'ws';
select is(tests.rb_paused(:'ws'), 1, 'override 6: one more client active');
update public.workspace_billing set status = 'comped', client_limit_override = null where workspace_id = :'ws';
select is(tests.rb_paused(:'ws'), 0, 'comped: nobody paused');
update public.workspace_billing set status = 'trialing', trial_ends_at = now() - interval '1 minute' where workspace_id = :'ws';
select is(tests.rb_paused(:'ws'), 2, 'trial already ended: Free limits');
update public.workspace_billing set status = 'free', trial_ends_at = null where workspace_id = :'ws';
select is(tests.rb_paused(:'ws'), 2, 'still 2 paused on Free');
update public.workspace_billing set updated_at = now() where workspace_id = :'ws';
select is(tests.rb_paused(:'ws'), 2, 'an update that changes no limit input changes nothing');

-- Invites (must-do 7) ---------------------------------------------------------------------------------------------------
-- Raise the limit to 7 with an open invite: one seat is the invite's, so one client stays paused.
select tests.create_invite(:'ws', 'rb-inv1@t.local', 'Inv One', :'coach', 'rb-tok1') as inv1 \gset
update public.workspace_billing set client_limit_override = 7 where workspace_id = :'ws';
select is(tests.rb_paused(:'ws'), 1, 'limit 7 with one open invite: 6 active, 1 paused (the invite holds a seat)');
delete from public.client_invites where id = :'inv1';
select is(tests.rb_paused(:'ws'), 0, 'cancelling the invite frees its seat for the paused client');
update public.workspace_billing set client_limit_override = 6 where workspace_id = :'ws';
select tests.create_invite(:'ws', 'rb-inv2@t.local', 'Inv Two', :'coach', 'rb-tok2') as inv2 \gset
select is(tests.rb_paused(:'ws'), 1, 'limit 6: one paused');
update public.workspace_billing set client_limit_override = 7 where workspace_id = :'ws';
select is(tests.rb_paused(:'ws'), 1, 'limit 7 with an open invite: still one paused');
update public.client_invites set expires_at = now() - interval '1 minute', sent_at = now() - interval '14 days' where id = :'inv2';
select is(tests.rb_paused(:'ws'), 1, 'an invite expiring is noticed by the hourly job, not at once');
select ok(private.billing_rebalance_all() >= 1, 'the hourly job runs over the workspaces');
select is(tests.rb_paused(:'ws'), 0, 'after the hourly job, the expired invite''s seat went to the paused client');

-- choose_active_clients counts open invites (must-do 3) -----------------------------------------------------------------
update public.workspace_billing set client_limit_override = 5 where workspace_id = :'ws';
select tests.create_invite(:'ws', 'rb-inv3@t.local', 'Inv Three', :'coach', 'rb-tok3') as inv3 \gset
select tests.act_as(:'coach');
select throws_ok(format($$select public.choose_active_clients(%L, array[%L, %L, %L, %L, %L]::uuid[])$$, :'ws',
  tests.rb_user('rb-c1@t.local'), tests.rb_user('rb-c2@t.local'), tests.rb_user('rb-c3@t.local'),
  tests.rb_user('rb-c4@t.local'), tests.rb_user('rb-c5@t.local')), 'PT429', 'client_limit',
  'limit 5 with one open invite: choosing 5 is refused');
select lives_ok(format($$select public.choose_active_clients(%L, array[%L, %L, %L, %L]::uuid[])$$, :'ws',
  tests.rb_user('rb-c1@t.local'), tests.rb_user('rb-c2@t.local'), tests.rb_user('rb-c3@t.local'),
  tests.rb_user('rb-c4@t.local')), 'limit 5 with one open invite: choosing 4 works');
select is(tests.rb_paused(:'ws'), 3, 'the other 3 are paused');
select is((public.my_billing(:'ws') ->> 'choice_free')::boolean, false, 'my_billing: the next change has a wait');
select ok((public.my_billing(:'ws') ->> 'next_choice_at')::timestamptz > now() + interval '29 days',
  'my_billing: the next change is in 30 days');
select is((public.my_billing(:'ws') ->> 'seats_in_use')::int, 5, 'my_billing: 4 active + 1 invite = 5 seats');
reset role;

-- Live Sync skips a paused client (must-do 1) ----------------------------------------------------------------------------
select tests.create_user('rb-ls@t.local', 'RB LS Coach') as lsc \gset
select tests.create_workspace('RB LS', :'lsc') as lsws \gset
update public.workspace_billing set status = 'comped' where workspace_id = :'lsws';
select tests.create_user('rb-lsp@t.local', 'LS Paused') as lsp \gset
select tests.create_user('rb-lsa@t.local', 'LS Active') as lsa \gset
select tests.add_client(:'lsws', :'lsp');
select tests.add_client(:'lsws', :'lsa');
select tests.create_workout(:'lsws', 'LS One') as lslib \gset
select tests.create_workout(:'lsws', 'LS Two') as lslib2 \gset
select gen_random_uuid() as lsprog \gset
select tests.act_as(:'lsc');
insert into public.programs (id, workspace_id, name, weeks, live_sync) values (:'lsprog', :'lsws', 'LS Program', 2, true);
insert into public.program_workouts (program_id, week, day, position, workout_id) values (:'lsprog', 2, 1, 0, :'lslib');
select public.assign_program(gen_random_uuid(), :'lsprog', :'lsp', current_date);
select public.assign_program(gen_random_uuid(), :'lsprog', :'lsa', current_date);
select tests.flush();
reset role;
update public.workspace_billing set status = 'free' where workspace_id = :'lsws';
insert into public.paused_clients (workspace_id, user_id) values (:'lsws', :'lsp');
select is(tests.rb_paused(:'lsws'), 1, 'LS: one client paused');
select tests.act_as(:'lsc');
select lives_ok(format($$insert into public.program_workouts (program_id, week, day, position, workout_id) values (%L, 2, 2, 0, %L)$$,
  :'lsprog', :'lslib2'), 'the coach adds a day to a Live Sync program with a paused client');
select lives_ok('select tests.flush()', 'the sync runs without failing on the paused client');
reset role;
select is((select count(*)::int from public.workouts where client_id = :'lsa' and source_workout_id = :'lslib2'), 1,
  'the active client gets the new day');
select is((select count(*)::int from public.workouts where client_id = :'lsp' and source_workout_id = :'lslib2'), 0,
  'the paused client''s program is left as it was');

-- Fix wave (review of PR #72) ---------------------------------------------------------------------------------------------
select is((select command from cron.job where jobname = 'billing-rebalance'), 'call private.billing_rebalance_hourly()',
  'the hourly job is the per-workspace procedure (commits after each workspace)');
select ok(not has_function_privilege('authenticated', 'public.billing_enforce_dry_run()', 'execute')
  and has_function_privilege('service_role', 'public.billing_enforce_dry_run()', 'execute'), 'dry run: service role only');

-- Owner only, and exactly min(limit - open invites, clients).
select tests.create_user('rb-o@t.local', 'RB Owner') as own \gset
select tests.create_user('rb-st@t.local', 'RB Staff') as stf \gset
select tests.create_workspace('RB Owner WS', :'own') as wso \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'wso', :'stf', 'staff');
update public.workspace_billing set status = 'free' where workspace_id = :'wso';
select tests.rb_clients(:'wso', 'rb-x', 7);
select is(tests.rb_paused(:'wso'), 2, 'seven clients on Free: two paused');
select tests.act_as(:'stf');
select throws_ok(format($$select public.choose_active_clients(%L, array[%L, %L, %L, %L, %L]::uuid[])$$, :'wso',
  tests.rb_user('rb-x1@t.local'), tests.rb_user('rb-x2@t.local'), tests.rb_user('rb-x3@t.local'),
  tests.rb_user('rb-x4@t.local'), tests.rb_user('rb-x5@t.local')), '42501', null, 'staff can''t choose who is active');
select is((public.my_billing(:'wso') ->> 'is_owner')::boolean, false, 'my_billing: staff are not the owner');
select tests.act_as(:'own');
select is((public.my_billing(:'wso') ->> 'is_owner')::boolean, true, 'my_billing: the owner is');
select throws_ok(format($$select public.choose_active_clients(%L, array[%L, %L, %L]::uuid[])$$, :'wso',
  tests.rb_user('rb-x1@t.local'), tests.rb_user('rb-x2@t.local'), tests.rb_user('rb-x3@t.local')),
  '22023', 'active_choice_count', 'choosing fewer than the free seats is refused (the next rebalance would undo it)');
select lives_ok(format($$select public.choose_active_clients(%L, array[%L, %L, %L, %L, %L]::uuid[])$$, :'wso',
  tests.rb_user('rb-x1@t.local'), tests.rb_user('rb-x2@t.local'), tests.rb_user('rb-x3@t.local'),
  tests.rb_user('rb-x4@t.local'), tests.rb_user('rb-x5@t.local')), 'the owner chooses exactly five');
reset role;
select ok(private.is_paused(:'wso', tests.rb_user('rb-x6@t.local')) and private.is_paused(:'wso', tests.rb_user('rb-x7@t.local'))
  and tests.rb_paused(:'wso') = 2, 'the two not chosen are paused');
select is(private.billing_rebalance_all() > 0, true, 'an hourly-style rebalance runs');
select ok(private.is_paused(:'wso', tests.rb_user('rb-x6@t.local')) and tests.rb_paused(:'wso') = 2,
  'and leaves the choice as it was');

-- Ranking by any activity: a meal or a message counts, not only workouts.
select tests.create_user('rb-m@t.local', 'RB Meal coach') as mc \gset
select tests.create_workspace('RB Meals', :'mc') as wsm \gset
update public.workspace_billing set status = 'comped' where workspace_id = :'wsm';
select tests.rb_clients(:'wsm', 'rb-m', 3);
update public.workspace_members set created_at = now() - interval '1 day' where user_id = tests.rb_user('rb-m3@t.local');
update public.workspace_members set created_at = now() - interval '30 days' where user_id in (tests.rb_user('rb-m1@t.local'), tests.rb_user('rb-m2@t.local'));
insert into public.meals (workspace_id, client_id, eaten_on, calories) values (:'wsm', tests.rb_user('rb-m1@t.local'), current_date, 500);
insert into public.workout_logs (workspace_id, client_id, name, status, started_at, last_activity_at, finished_at)
values (:'wsm', tests.rb_user('rb-m2@t.local'), 'Old', 'completed', now() - interval '20 days', now() - interval '20 days', now() - interval '20 days');
set local role service_role;
select is((select would_pause_names from public.billing_enforce_dry_run() where workspace_id = :'wsm'), '{}'::text[],
  'dry run: comped would pause nobody');
reset role;
update public.workspace_billing set status = 'free', client_limit_override = 2 where workspace_id = :'wsm';
-- (that update rebalanced: billing is enforced in this file by now)
select ok(private.is_paused(:'wsm', tests.rb_user('rb-m3@t.local')) and tests.rb_paused(:'wsm') = 1,
  'limit 2: the client with no activity at all is paused; a meal today counts as activity');
delete from public.paused_clients where workspace_id = :'wsm';
update public.workspace_billing set client_limit_override = 1 where workspace_id = :'wsm';
select ok(not private.is_paused(:'wsm', tests.rb_user('rb-m1@t.local')) and tests.rb_paused(:'wsm') = 2,
  'limit 1: the client whose last sign of life is a meal today stays active over an older workout');

-- Dry run: who WOULD be paused, without changing anything.
update public.app_config set billing_enforced = false;
delete from public.paused_clients where workspace_id = :'wsm';
update public.workspace_billing set client_limit_override = 2 where workspace_id = :'wsm';
select tests.rb_user('rb-m3@t.local') as m3 \gset
set local role service_role;
select is((select would_pause from public.billing_enforce_dry_run() where workspace_id = :'wsm'),
  array[:'m3'::uuid], 'dry run: names the client who would be paused (least recent activity)');
select is((select client_limit from public.billing_enforce_dry_run() where workspace_id = :'wsm'), 2, 'dry run: the limit');
reset role;
select is(tests.rb_paused(:'wsm'), 0, 'dry run changed nothing');

-- my_billing tells the website whether billing is enabled (the Subscription page is hidden until then).
select tests.act_as(:'own');
select is((public.my_billing(:'wso') ->> 'enabled')::boolean, true, 'my_billing: enabled (switched on earlier in this file)');
reset role;

-- Second review: the same target for the automatic result and the choice; invites using every seat.
update public.app_config set billing_enforced = true;
select tests.create_user('rb-t@t.local', 'RB Target') as tc \gset
select tests.create_workspace('RB Target WS', :'tc') as wst \gset
update public.workspace_billing set status = 'comped' where workspace_id = :'wst';
select tests.rb_clients(:'wst', 'rb-t', 4);
select tests.create_invite(:'wst', 'rb-tinv1@t.local', 'T Inv 1', :'tc', 'rb-tok-t1');
update public.workspace_billing set status = 'free', client_limit_override = 4 where workspace_id = :'wst';
select is(tests.rb_paused(:'wst'), 1, 'limit 4, 4 clients, 1 open invite: 3 active, the invite holds the 4th seat');
select tests.act_as(:'tc');
select lives_ok(format($$select public.choose_active_clients(%L, array[%L, %L, %L]::uuid[])$$, :'wst',
  tests.rb_user('rb-t1@t.local'), tests.rb_user('rb-t2@t.local'), tests.rb_user('rb-t3@t.local')),
  'the coach can choose exactly the same number (3)');
reset role;
select private.billing_rebalance(:'wst');
select is(tests.rb_paused(:'wst'), 1, 'a rebalance leaves the choice as it is');
select tests.create_invite(:'wst', 'rb-tinv2@t.local', 'T Inv 2', :'tc', 'rb-tok-t2');
select tests.create_invite(:'wst', 'rb-tinv3@t.local', 'T Inv 3', :'tc', 'rb-tok-t3');
select tests.create_invite(:'wst', 'rb-tinv4@t.local', 'T Inv 4', :'tc', 'rb-tok-t4');
update public.workspace_billing set active_choice_at = null where workspace_id = :'wst';
select tests.act_as(:'tc');
select throws_ok(format($$select public.choose_active_clients(%L, array[]::uuid[])$$, :'wst'), 'PT429', 'client_limit',
  'invites using every seat: the choice is refused with "cancel an invite or upgrade", never a silent pause of everyone');
select ok(public.my_billing(:'wst') is not null, 'my_billing still answers');
select is((select count(*)::int from public.billing_client_activity(:'wst')), 4, 'billing_client_activity: one row per client for the coach');
reset role;
select tests.act_as(tests.rb_user('rb-t1@t.local'));
select is((select count(*)::int from public.billing_client_activity(:'wst')), 0, 'billing_client_activity: nothing for a client');
reset role;

-- Dry run: a workspace with no billing row counts as Free (5), and leftover pause rows are accounted for.
select tests.create_user('rb-nb@t.local', 'RB No Billing') as nbc \gset
select tests.create_workspace('RB No Billing WS', :'nbc') as wsnb \gset
update public.app_config set billing_enforced = false;
select tests.rb_clients(:'wsnb', 'rb-nb', 6);
delete from public.workspace_billing where workspace_id = :'wsnb';
insert into public.paused_clients (workspace_id, user_id) values (:'wsnb', tests.rb_user('rb-nb1@t.local'));
select tests.rb_user('rb-nb1@t.local') as nb1 \gset
set local role service_role;
select is((select client_limit from public.billing_enforce_dry_run() where workspace_id = :'wsnb'), 5,
  'dry run: no billing row counts as Free (5)');
select is((select would_pause from public.billing_enforce_dry_run() where workspace_id = :'wsnb'), array[:'nb1'::uuid],
  'dry run: 6 clients, 1 already paused: that one stays paused and nobody else is');
reset role;

select * from finish();
rollback;
