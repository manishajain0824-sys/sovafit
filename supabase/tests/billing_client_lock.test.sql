-- Coach billing step 4, task 1 (20261130400000_billing_client_lock.sql): a paused client is locked out.
-- While billing is enforced AND every phone in use understands the locked screen (app_config.billing_lock_min_build
-- set and ios_min_build >= it), the server refuses a paused client's writes of coaching data (PT429 client_paused,
-- not final for the phone) and my_access() says 'paused'; a coach can't message a paused client; and the coach pause
-- guard also covers the log's blocks, exercises and sets. With either switch off nothing changes.
begin;
select plan(45);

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
  array['body_measurements', 'body_metrics', 'client_flags', 'client_form_answers', 'client_task_completions',
        'community_comments', 'community_posts', 'community_reactions', 'log_blocks', 'log_exercises', 'log_sets',
        'meals', 'messages', 'workout_log_comments', 'workout_logs']::text[] collate "C",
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

select * from finish();
rollback;
