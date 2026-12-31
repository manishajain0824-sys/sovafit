-- Coach billing step 4, task 1 (20261130600000_billing_client_lock.sql): a paused client is locked out.
-- While billing is enforced AND every phone in use understands the locked screen (app_config.billing_lock_min_build
-- set and ios_min_build >= it), the server refuses a paused client's writes of coaching data (PT429 client_paused,
-- not final for the phone) and my_access() says 'paused'; a coach can't message a paused client; and the coach pause
-- guard also covers the log's blocks, exercises and sets. With either switch off nothing changes.
begin;
select plan(78);

-- Sets only the JWT claims (stays postgres): triggers see auth.uid() without table privileges getting in the way.
create or replace function tests.cl_claims(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
-- The hint of the error a statement raises (null when it succeeds).
create or replace function tests.cl_hint(p_sql text) returns text language plpgsql as $$
declare
  v_hint text;
begin
  execute p_sql;
  return null;
exception when others then
  get stacked diagnostics v_hint = pg_exception_hint;
  return v_hint;
end;
$$;

select tests.create_user('cl-coach@t.local', 'CL Coach') as coach \gset
select tests.create_user('cl-pia@t.local', 'Pia Paused') as pia \gset
select tests.create_user('cl-ada@t.local', 'Ada Active') as ada \gset
select tests.create_user('cl-out@t.local', 'Out Sider') as outsider \gset
select tests.create_workspace('CL Lock', :'coach') as ws \gset
select tests.add_client(:'ws', :'pia');
select tests.add_client(:'ws', :'ada');
insert into public.paused_clients (workspace_id, user_id) values (:'ws', :'pia');
select tests.create_log(:'ws', :'pia', null, 'in_progress') as plog \gset
select tests.create_log(:'ws', :'ada', null, 'in_progress') as alog \gset
select id as pblock from public.log_blocks where log_id = :'plog' \gset
select id as pexer from public.log_exercises where log_id = :'plog' \gset
select id as pset from public.log_sets where log_id = :'plog' and position = 0 \gset
select tests.act_as(:'coach');
select public.get_or_create_conversation(:'pia') as pconv \gset
select public.get_or_create_conversation(:'ada') as aconv \gset
reset role;

-- Catalog -----------------------------------------------------------------------------------------------------------
select has_column('public', 'app_config', 'billing_lock_min_build', 'app_config has billing_lock_min_build');
select is((select billing_lock_min_build from public.app_config), null, 'the client lock-out ships switched off (null)');
select is(
  (select array_agg(c.relname::text order by c.relname::text collate "C") from pg_trigger t join pg_class c on c.oid = t.tgrelid
   where t.tgname = 'billing_client_lock' and not t.tgisinternal),
  array['body_measurements', 'body_metrics', 'chat_reports', 'client_flags', 'client_form_answers', 'client_forms', 'client_metric_prefs', 'client_settings', 'client_task_completions', 'community_blocks', 'community_comments', 'community_posts', 'community_reactions', 'community_recipes', 'community_reports', 'conversation_reads', 'conversations', 'custom_metrics', 'group_message_reactions', 'group_messages', 'log_blocks', 'log_exercises', 'log_sets', 'meals', 'message_reactions', 'messages', 'metric_layouts', 'notification_prefs', 'profiles', 'workout_log_comments', 'workout_logs']::text[] collate "C",
  'the lock-out guard is on every table a client writes coaching data to');
select ok(not has_function_privilege('authenticated', 'private.client_lock_on()', 'execute'), 'client_lock_on is private');
select ok(has_function_privilege('authenticated', 'public.my_access()', 'execute')
  and not has_function_privilege('anon', 'public.my_access()', 'execute'), 'my_access: signed-in users only');

-- Everything off (billing_enforced false, lock build null) ---------------------------------------------------------------
select tests.act_as(:'pia');
select is(public.my_access(), '{"status":"active"}'::jsonb, 'off: a paused client reads active');
select lives_ok(format($$insert into public.messages (conversation_id, body) values (%L, 'hi coach')$$, :'pconv'),
  'off: a paused client can message');
reset role;
select tests.cl_claims(:'pia');
select lives_ok(format($$update public.log_sets set actual_reps = 9 where id = %L$$, :'pset'), 'off: a paused client saves a set');
select tests.act_as(:'coach');
select lives_ok(format($$insert into public.messages (conversation_id, body) values (%L, 'hi pia')$$, :'pconv'),
  'off: the coach can message a paused client');
reset role;
select tests.act_as(:'coach');
reset role;
select lives_ok(format($$update public.log_sets set actual_reps = 10 where id = %L$$, :'pset'),
  'off: the coach edits a paused client''s logged set');

-- Enforced, but the lock build not set: clients are not locked out; coach log-children guard is on -------------------
update public.app_config set billing_enforced = true;
-- Switching enforcement on rebalances every workspace (step 4, task 2): with seats free that un-pauses Pia, so pause
-- her again by hand.
insert into public.paused_clients (workspace_id, user_id) values (:'ws', :'pia') on conflict do nothing;
select tests.act_as(:'pia');
select is(public.my_access(), '{"status":"active"}'::jsonb, 'enforced, no lock build: a paused client reads active');
select lives_ok(format($$insert into public.messages (conversation_id, body) values (%L, 'still here')$$, :'pconv'),
  'enforced, no lock build: a paused client can still message');
reset role;
select tests.cl_claims(:'pia');
select lives_ok(format($$update public.log_sets set actual_reps = 11 where id = %L$$, :'pset'),
  'enforced, no lock build: a paused client saves a set');
select tests.act_as(:'coach');
select lives_ok(format($$insert into public.messages (conversation_id, body) values (%L, 'hello again')$$, :'pconv'),
  'enforced, no lock build: the coach can message a paused client (messaging pauses with the lock-out)');
reset role;
select tests.act_as(:'coach');
reset role;
select throws_ok(format($$update public.log_sets set actual_reps = 12 where id = %L$$, :'pset'), 'PT429', 'client_paused',
  'enforced: the coach can''t edit a paused client''s logged set');
select throws_ok(format($$update public.log_exercises set note = 'x' where id = %L$$, :'pexer'), 'PT429', 'client_paused',
  'enforced: the coach can''t edit a paused client''s logged exercise');
select throws_ok(format($$update public.log_blocks set kind = 'superset' where id = %L$$, :'pblock'), 'PT429', 'client_paused',
  'enforced: the coach can''t edit a paused client''s logged block');
select throws_ok(format($$insert into public.log_blocks (log_id, position, kind) values (%L, 5, 'straight')$$, :'plog'),
  'PT429', 'client_paused', 'enforced: the coach can''t add a block to a paused client''s log');
select lives_ok(format($$update public.log_sets set actual_reps = 7 where log_id = %L$$, :'alog'),
  'enforced: the coach edits an active client''s logged sets');

-- Lock build set but phones below it may still be in use: still off for clients ------------------------------------------
update public.app_config set billing_lock_min_build = 25, ios_min_build = 24;
select tests.act_as(:'pia');
select is(public.my_access(), '{"status":"active"}'::jsonb, 'ios_min_build below the lock build: active');
reset role;

-- Everything on -----------------------------------------------------------------------------------------------------------
update public.app_config set ios_min_build = 25;
select tests.act_as(:'pia');
select is(public.my_access(), '{"status":"paused"}'::jsonb, 'on: a paused client reads paused');
select throws_ok(format($$insert into public.messages (conversation_id, body) values (%L, 'let me in')$$, :'pconv'),
  'PT429', 'client_paused', 'on: a paused client can''t send a message');
reset role;
select tests.cl_claims(:'pia');
select throws_ok(format($$insert into public.meals (workspace_id, client_id, eaten_on, calories) values (%L, %L, current_date, 300)$$,
  :'ws', :'pia'), 'PT429', 'client_paused', 'on: a paused client can''t log a meal');
select throws_ok(format($$update public.log_sets set actual_reps = 13 where id = %L$$, :'pset'), 'PT429', 'client_paused',
  'on: a paused client can''t save a set');
select throws_ok(format($$update public.workout_logs set notes = 'n' where id = %L$$, :'plog'), 'PT429', 'client_paused',
  'on: a paused client can''t save their log');
select throws_ok(format($$delete from public.log_sets where id = %L$$, :'pset'), 'PT429', 'client_paused',
  'on: a paused client can''t delete a logged set either');
select throws_ok(format($$insert into public.body_metrics (workspace_id, client_id, metric_key, value, measured_on, source, entered_by_role) values (%L, %L, 'weight', 70, current_date, 'manual', 'client')$$,
  :'ws', :'pia'), 'PT429', 'client_paused', 'on: a paused client can''t add a body metric');
select throws_ok(format($$insert into public.client_flags (workspace_id, client_id, type) values (%L, %L, 'injury')$$,
  :'ws', :'pia'), 'PT429', 'client_paused', 'on: a paused client can''t add a client flag');
-- The refusal carries a hint the phone can recognise, and is not the not-a-client (final) hint.
select is(tests.cl_hint(format($$update public.log_sets set actual_reps = 14 where id = %L$$, :'pset')), 'client_paused',
  'the refusal''s hint is client_paused (log sync retries it; never final)');

-- The refusal keys on the caller, never the row: an active client, the coach, the service role and no JWT are untouched.
select tests.act_as(:'ada');
select is(public.my_access(), '{"status":"active"}'::jsonb, 'on: an active client reads active');
select lives_ok(format($$insert into public.messages (conversation_id, body) values (%L, 'hi')$$, :'aconv'),
  'on: an active client messages');
reset role;
select tests.cl_claims(:'ada');
select lives_ok(format($$update public.log_sets set actual_reps = 6 where log_id = %L$$, :'alog'), 'on: an active client saves sets');
select tests.act_as(:'outsider');
select is(public.my_access(), '{"status":"none"}'::jsonb, 'on: someone who is nobody''s client reads none');
select tests.act_as(:'coach');
select is(public.my_access(), '{"status":"none"}'::jsonb, 'on: a coach reads none');
select throws_ok(format($$insert into public.messages (conversation_id, body) values (%L, 'are you there')$$, :'pconv'),
  'PT429', 'client_paused', 'on: the coach can''t message a paused client');
select lives_ok(format($$insert into public.messages (conversation_id, body) values (%L, 'great work')$$, :'aconv'),
  'on: the coach messages an active client');
reset role;
select tests.act_as(:'coach');
reset role;
select lives_ok(format($$insert into public.workout_log_comments (log_id, body) values (%L, 'nice')$$, :'alog'),
  'on: the coach comments on an active client''s log');
select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
select lives_ok(format($$update public.log_sets set actual_reps = 5 where id = %L$$, :'pset'), 'on: the service role is never refused');
select set_config('request.jwt.claims', '', true);
select lives_ok(format($$update public.workout_logs set notes = 'cron' where id = %L$$, :'plog'), 'on: no JWT (cron, migrations) is never refused');

-- Un-pausing gives everything back at once.
delete from public.paused_clients where workspace_id = :'ws' and user_id = :'pia';
select tests.act_as(:'pia');
select is(public.my_access(), '{"status":"active"}'::jsonb, 'un-paused: active again');
select lives_ok(format($$insert into public.messages (conversation_id, body) values (%L, 'back!')$$, :'pconv'),
  'un-paused: the client messages again');
reset role;
select tests.cl_claims(:'pia');
select lives_ok(format($$update public.log_sets set actual_reps = 8 where id = %L$$, :'pset'), 'un-paused: the client saves sets again');
reset role;

-- The lock switch alone does nothing while billing isn't enforced.
insert into public.paused_clients (workspace_id, user_id) values (:'ws', :'pia');
update public.app_config set billing_enforced = false;
select tests.act_as(:'pia');
select is(public.my_access(), '{"status":"active"}'::jsonb, 'lock build reached but billing not enforced: active');
select lives_ok(format($$insert into public.messages (conversation_id, body) values (%L, 'ok')$$, :'pconv'),
  'lock build reached but billing not enforced: the paused client messages');
reset role;
select tests.act_as(:'coach');
reset role;
select lives_ok(format($$update public.log_sets set actual_reps = 4 where id = %L$$, :'pset'),
  'billing not enforced: the coach edits a paused client''s logged set');

-- Fix wave (review of PR #72) ---------------------------------------------------------------------------------------------
-- Fresh fixtures: everything off while they are made.
update public.app_config set billing_enforced = false, billing_lock_min_build = null;
select tests.create_user('cl2-coach@t.local', 'CL2 Coach') as c2 \gset
select tests.create_user('cl2-staff@t.local', 'CL2 Staff') as st2 \gset
select tests.create_user('cl2-pia@t.local', 'Pia Two') as p2 \gset
select tests.create_user('cl2-ada@t.local', 'Ada Two') as a2 \gset
select tests.create_workspace('CL2 Reads', :'c2') as ws2 \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws2', :'st2', 'staff');
select tests.add_client(:'ws2', :'p2');
select tests.add_client(:'ws2', :'a2');
update public.workspace_billing set status = 'comped' where workspace_id = :'ws2';
select tests.create_workout(:'ws2', 'P2 workout', :'p2', current_date) as p2w \gset
select tests.create_workout(:'ws2', 'A2 workout', :'a2', current_date) as a2w \gset
select tests.create_log(:'ws2', :'p2') as p2log \gset
insert into public.meals (workspace_id, client_id, eaten_on, calories) values (:'ws2', :'p2', current_date, 400);
insert into public.body_metrics (workspace_id, client_id, metric_key, value, measured_on, source, entered_by_role)
  values (:'ws2', :'p2', 'weight_kg', 70, current_date, 'manual', 'client');
insert into public.client_tasks (workspace_id, client_id, title) values (:'ws2', :'p2', 'Walk');
insert into public.nutrition_targets (workspace_id, client_id, calories) values (:'ws2', :'p2', 2100);
select tests.act_as(:'c2');
select public.get_or_create_conversation(:'p2') as p2conv \gset
insert into public.messages (conversation_id, body) values (:'p2conv', 'Hi Pia');
insert into public.client_forms (workspace_id, client_id, template_id)
  select :'ws2', :'p2', t.id from public.form_templates t where t.workspace_id = :'ws2' and t.ready_made limit 1;
reset role;

-- Every row the caller can see in a public table or view with a workspace_id, for one workspace ('table:count').
-- A refused read (client_paused raised by a policy) counts as nothing visible.
create or replace function tests.cl_visible(p_ws uuid) returns text[] language plpgsql as $$
declare
  t text;
  n integer;
  found text[] := '{}';
begin
  for t in
    select c.relname::text from pg_class c
    join pg_namespace ns on ns.oid = c.relnamespace
    join pg_attribute a on a.attrelid = c.oid and a.attname = 'workspace_id' and not a.attisdropped
    where ns.nspname = 'public' and c.relkind in ('r', 'v') and has_table_privilege('authenticated', c.oid, 'select')
    order by 1
  loop
    begin
      execute format('select count(*) from public.%I where workspace_id = $1', t) into n using p_ws;
    exception when others then
      n := 0;
    end;
    if n > 0 then
      found := found || (t || ':' || n);
    end if;
  end loop;
  return found;
end;
$$;

-- Off: Pia reads her coaching data as today.
select tests.act_as(:'p2');
select ok(tests.cl_visible(:'ws2') @> array['workouts:1', 'workout_logs:1', 'meals:1', 'messages:1', 'conversations:1',
  'body_metrics:1', 'client_tasks:1', 'nutrition_targets:1']::text[], 'off: a paused client reads their coaching data');
reset role;
insert into public.paused_clients (workspace_id, user_id) values (:'ws2', :'p2');
select tests.act_as(:'p2');
select ok(tests.cl_visible(:'ws2') @> array['workouts:1', 'meals:1', 'messages:1']::text[],
  'off: a pause row alone (billing not enforced) changes no read');
select is(public.my_locked_workspaces(), '{}'::uuid[], 'off: no locked workspaces');
reset role;

-- On: enforced + lock build reached. Pia is comped-workspace-paused by hand (comped never rebalances her back).
update public.app_config set billing_enforced = true, billing_lock_min_build = 30, ios_min_build = 30;
insert into public.paused_clients (workspace_id, user_id) values (:'ws2', :'p2') on conflict do nothing;
update public.workspace_billing set status = 'free', client_limit_override = 1 where workspace_id = :'ws2';
insert into public.paused_clients (workspace_id, user_id) values (:'ws2', :'p2') on conflict do nothing;
delete from public.paused_clients where workspace_id = :'ws2' and user_id = :'a2';
select tests.act_as(:'p2');
select is(public.my_locked_workspaces(), array[:'ws2'::uuid], 'on: the paused client''s workspace is locked');
select is(array(select x from unnest(tests.cl_visible(:'ws2')) x where x not in ('workspace_members:1', 'community_members:1')), '{}'::text[],
  'on: a locked-out client reads nothing of their coaching data (only their own membership rows)');
select is((select count(*)::int from public.profiles where id = :'c2'), 0, 'on: not even their coach''s profile');
select is((select count(*)::int from public.profiles where id = :'p2'), 1, 'on: their own profile stays readable');
select is((select count(*)::int from public.get_my_coach()), 0, 'on: get_my_coach answers nothing');
select is((select count(*)::int from public.get_my_coach_profile()), 0, 'on: get_my_coach_profile answers nothing');
select is((select count(*)::int from public.recent_exercises_for_client()), 0, 'on: recent_exercises_for_client answers nothing');
select throws_ok(format($$select public.is_client_in(%L, %L)$$, :'ws2', :'p2'), 'PT429', 'client_paused',
  'on: is_client_in for themselves refuses with the retryable client_paused (never "not a client")');
select throws_ok(format($$select public.can_access_meal_photo(%L, false)$$,
  :'ws2' || '/' || :'p2' || '/' || gen_random_uuid() || '-' || gen_random_uuid() || '.webp'), 'PT429', 'client_paused',
  'on: storage (meal photos) refuses');
select is(public.can_post_to_conversation(:'p2conv'), false, 'on: can''t post a message (or upload its photo)');
select is(public.is_member_of(:'ws2'), false, 'on: is_member_of says no');
select is(public.my_access(), '{"status":"paused"}'::jsonb, 'on: my_access still answers (the paused screen needs it)');
reset role;
-- New write guards.
select tests.cl_claims(:'p2');
select throws_ok(format($$update public.profiles set avatar_path = null where id = %L$$, :'p2'), 'PT429', 'client_paused',
  'on: profile edits refused');
select throws_ok(format($$insert into public.notification_prefs (user_id) values (%L)$$, :'p2'), 'PT429', 'client_paused',
  'on: notification settings refused');
select throws_ok(format($$update public.client_forms set progress = 1 where client_id = %L$$, :'p2'), 'PT429', 'client_paused',
  'on: form progress refused') ;
select throws_ok(format($$insert into public.conversation_reads (conversation_id, user_id, last_read_at) values (%L, %L, now())$$,
  :'p2conv', :'p2'), 'PT429', 'client_paused', 'on: read marks refused');
reset role;

-- An active client, the coach and staff are unaffected.
select tests.act_as(:'a2');
select ok(tests.cl_visible(:'ws2') @> array['workouts:1']::text[], 'on: an active client still reads their data');
select is(public.my_locked_workspaces(), '{}'::uuid[], 'on: an active client has no locked workspace');
select tests.act_as(:'c2');
select ok(tests.cl_visible(:'ws2') @> array['workouts:2', 'meals:1', 'messages:1']::text[],
  'on: the coach still reads everything, the paused client''s history included');
select tests.act_as(:'st2');
select ok(tests.cl_visible(:'ws2') @> array['workouts:2']::text[], 'on: staff still read everything');
reset role;

-- Coach writes to a paused client's record: flags, body metrics, log comments.
select tests.act_as(:'c2');
reset role;
select throws_ok(format($$insert into public.client_flags (workspace_id, client_id, type, region, side) values (%L, %L, 'injury', null, 'centre')$$,
  :'ws2', :'p2'), 'PT429', 'client_paused', 'enforced: a coach can''t add a flag to a paused client');
select throws_ok(format($$insert into public.body_metrics (workspace_id, client_id, metric_key, value, measured_on, source, entered_by_role) values (%L, %L, 'weight_kg', 71, current_date, 'manual', 'coach')$$,
  :'ws2', :'p2'), 'PT429', 'client_paused', 'enforced: a coach can''t add a body metric for a paused client');
select throws_ok(format($$insert into public.workout_log_comments (log_id, body) values (%L, 'Nice')$$, :'p2log'),
  'PT429', 'client_paused', 'enforced: a coach can''t comment on a paused client''s workout');

-- Pushes are not queued for a locked-out client.
select set_config('request.jwt.claims', '', true);
insert into public.push_outbox (user_id, workspace_id, type, group_key) values (:'p2', :'ws2', 'daily_reminder', 'x'), (:'a2', :'ws2', 'daily_reminder', 'x');
select is((select count(*)::int from public.push_outbox where user_id = :'p2' and group_key = 'x'), 0, 'on: no push queued for a locked-out client');
select is((select count(*)::int from public.push_outbox where user_id = :'a2' and group_key = 'x'), 1, 'on: an active client still gets pushes');

-- Lock off again: everything back.
update public.app_config set billing_lock_min_build = null;
select tests.act_as(:'p2');
select ok(tests.cl_visible(:'ws2') @> array['workouts:1', 'meals:1', 'messages:1']::text[], 'lock off: reads come back');
select is(public.is_client_in(:'ws2', :'p2'), true, 'lock off: is_client_in says yes again');
reset role;

-- Joining paused with a form kept for the invite (review of the fix wave): claim_invites runs under the joining
-- client's JWT; the membership insert pauses them, then attaching the form updates client_forms. The lock-out guard
-- lets that system write through, so they become a member (and see the paused screen) instead of the claim failing.
select tests.create_user('cl3-coach@t.local', 'CL3 Coach') as c3 \gset
select tests.create_workspace('CL3 Join', :'c3') as ws3 \gset
update public.workspace_billing set status = 'free', client_limit_override = 1 where workspace_id = :'ws3';
select tests.add_client(:'ws3', tests.create_user('cl3-first@t.local', 'CL3 First'));
select tests.create_user('cl3-june@t.local', 'June Join') as june3 \gset
select tests.create_invite(:'ws3', 'cl3-june@t.local', 'June Join', :'c3', 'cl3-june-token') as inv3 \gset
select id as tpl3 from public.form_templates where workspace_id = :'ws3' and ready_made limit 1 \gset
select tests.act_as(:'c3');
insert into public.client_forms (workspace_id, filled_by, person_name, template_id) values (:'ws3', 'coach', 'June Join', :'tpl3')
returning id as f3 \gset
update public.client_forms set pending_invite_id = :'inv3' where id = :'f3';
reset role;
update public.app_config set billing_lock_min_build = 30, ios_min_build = 30;
select tests.act_as(:'june3');
select lives_ok('select * from public.claim_invites()', 'lock on: a client who joins over the limit still joins (form attached)');
select is(public.my_access(), '{"status":"paused"}'::jsonb, 'they joined paused and see the paused screen');
reset role;
select is((select client_id from public.client_forms where id = :'f3'), :'june3'::uuid, 'the form kept for the invite is theirs');
update public.app_config set billing_lock_min_build = null;

select * from finish();
rollback;
