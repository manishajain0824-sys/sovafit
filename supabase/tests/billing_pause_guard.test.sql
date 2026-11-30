-- Coach billing step 1, part 4: the pause guard on coach writes (20261130000400_billing_pause_guard.sql).
-- While billing is enforced, a coach can't write workouts (and their blocks, exercises and sets), assignments, tasks,
-- forms, assessments, nutrition targets or workout logs for a paused client. Billing off, library templates, the
-- client's own writes, the service role and messages / notes are never stopped.
begin;
select plan(85);

-- Fixtures (as postgres, billing off): one workspace, a paused client (pia) and an active one (ada).
select tests.create_user('pg-coach@t.local', 'PG Coach') as coach \gset
select tests.create_user('pg-pia@t.local', 'Pia Paused') as pia \gset
select tests.create_user('pg-ada@t.local', 'Ada Active') as ada \gset
select tests.create_workspace('PG Guard', :'coach') as ws \gset
select tests.add_client(:'ws', :'pia');
select tests.add_client(:'ws', :'ada');
insert into public.paused_clients (workspace_id, user_id) values (:'ws', :'pia');
select tests.create_exercise(null, 'PG Squat') as ex \gset

-- A library workout and a client workout for each client, each with block, exercise and sets.
select tests.create_workout(:'ws', 'PG Library', ex => :'ex') as lib \gset
select tests.create_workout(:'ws', 'PG Pia', :'pia', current_date, :'ex') as wp \gset
select tests.create_workout(:'ws', 'PG Ada', :'ada', current_date, :'ex') as wa \gset
select id as lib_b from public.workout_blocks where workout_id = :'lib' \gset
select id as lib_e from public.workout_exercises where workout_id = :'lib' \gset
select id as lib_s from public.workout_sets where workout_id = :'lib' and position = 0 \gset
select id as wp_b from public.workout_blocks where workout_id = :'wp' \gset
select id as wp_e from public.workout_exercises where workout_id = :'wp' \gset
select id as wp_s from public.workout_sets where workout_id = :'wp' and position = 0 \gset
select id as wa_b from public.workout_blocks where workout_id = :'wa' \gset
select id as wa_e from public.workout_exercises where workout_id = :'wa' \gset

-- Pia's other client data.
insert into public.program_assignments (workspace_id, client_id, program_name, weeks, start_date)
values (:'ws', :'pia', 'PG Program', 4, current_date) returning id as pa \gset
insert into public.client_tasks (workspace_id, client_id, title) values (:'ws', :'pia', 'Drink water') returning id as task \gset
insert into public.nutrition_targets (workspace_id, client_id, calories) values (:'ws', :'pia', 2000);
select tests.create_log(:'ws', :'pia') as plog \gset
select id as tpl from public.form_templates where workspace_id = :'ws' and ready_made \gset
select tests.act_as(:'coach');
insert into public.client_forms (workspace_id, client_id, template_id) values (:'ws', :'pia', :'tpl') returning id as form \gset
select public.start_assessment(:'ws', :'pia', 'initial', false, current_date, 'flat', 'normal', '',
  array['overhead_squat']) as asmt \gset
select public.get_or_create_conversation(:'pia') as conv \gset
reset role;
select cycle_id as cycle from public.assessments where id = :'asmt' \gset

-- Rows a coach's delete reaches through ON DELETE SET NULL (an UPDATE of Pia's row under the coach's JWT):
--   wpa.assignment_id -> pa; pa2.program_id -> prog; wps.source_workout_id -> lib2; a log of wpl; form2.template_id -> tpl2.
select tests.create_workout(:'ws', 'PG Pia assigned', :'pia', current_date + 10, :'ex') as wpa \gset
update public.workouts set assignment_id = :'pa' where id = :'wpa';
insert into public.programs (workspace_id, name) values (:'ws', 'PG Library program') returning id as prog \gset
insert into public.program_assignments (workspace_id, client_id, program_id, program_name, weeks, start_date)
values (:'ws', :'pia', :'prog', 'PG Library program', 4, current_date) returning id as pa2 \gset
select tests.create_workout(:'ws', 'PG Library 2', ex => :'ex') as lib2 \gset
select tests.create_workout(:'ws', 'PG Pia copy', :'pia', current_date + 11, :'ex') as wps \gset
update public.workouts set source_workout_id = :'lib2' where id = :'wps';
select tests.create_workout(:'ws', 'PG Pia logged', :'pia', current_date - 1, :'ex') as wpl \gset
select tests.create_log(:'ws', :'pia', :'wpl') as plog2 \gset
insert into public.form_templates (workspace_id, name, doc) values (:'ws', 'PG Custom',
  '{"v":1,"sections":[{"id":"s1","title":"Food","questions":[{"id":"q1","title":"Meals a day","type":"number","required":true}]}]}')
returning id as tpl2 \gset
select tests.act_as(:'coach');
insert into public.client_forms (workspace_id, client_id, template_id) values (:'ws', :'pia', :'tpl2') returning id as form2 \gset
reset role;

-- Act as the coach without taking the authenticated role: what the trigger sees inside a coach's definer RPC
-- (workout logs, assignments and assessments are written that way). Clears and restores the JWT.
create function pg_temp.as_definer(p_user uuid) returns void language plpgsql as $$
begin
  perform tests.act_as(p_user);
  reset role;
end;
$$;
create function pg_temp.as_owner() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  reset role;
end;
$$;
-- Switching enforcement on rebalances every workspace (step 4, 20261130410000): with seats free that un-pauses Pia, so
-- she is paused again by hand right after.
create function pg_temp.enforce(p_on boolean) returns void language sql as $$
  update public.app_config set billing_enforced = p_on;
  insert into public.paused_clients (workspace_id, user_id)
  select w.id, u.id from public.workspaces w, auth.users u
  where p_on and w.name = 'PG Guard' and u.email = 'pg-pia@t.local'
  on conflict do nothing;
$$;

-- ---------- Structure ----------
select ok((select p.prosecdef from pg_proc p where p.oid = 'private.billing_pause_guard()'::regprocedure),
  'billing_pause_guard is security definer');
select ok((select p.proconfig @> array['search_path=""'] from pg_proc p where p.oid = 'private.billing_pause_guard()'::regprocedure),
  'billing_pause_guard pins an empty search_path');
select ok(not has_function_privilege('authenticated', 'private.billing_pause_guard()', 'execute')
  and not has_function_privilege('anon', 'private.billing_pause_guard()', 'execute')
  and not has_function_privilege('authenticated', 'private.coach_can_write_for(uuid, uuid)', 'execute')
  and not has_function_privilege('anon', 'private.coach_can_write_for(uuid, uuid)', 'execute'),
  'neither function is callable by anon or authenticated');
select is(
  (select array_agg(c.relname::text order by c.relname::text) from pg_trigger t join pg_class c on c.oid = t.tgrelid
    where t.tgname = 'billing_pause_guard' and not t.tgisinternal
      and t.tgfoid = 'private.billing_pause_guard()'::regprocedure
      -- BEFORE (2) | ROW (1) | INSERT (4) | UPDATE (16), and nothing else
      and t.tgtype = (1 | 2 | 4 | 16)),
  array['assessments', 'body_metrics', 'client_flags', 'client_forms', 'client_tasks', 'log_blocks', 'log_exercises',
    'log_sets', 'nutrition_targets', 'program_assignments', 'workout_blocks', 'workout_exercises', 'workout_log_comments',
    'workout_logs', 'workout_sets', 'workouts'],
  'a BEFORE INSERT OR UPDATE row trigger billing_pause_guard on exactly the sixteen guarded tables (step 4 added six)');
select is((select count(*)::int from pg_trigger t
  where t.tgrelid in ('public.messages'::regclass, 'public.client_notes'::regclass, 'public.client_goals'::regclass)
    and t.tgfoid = 'private.billing_pause_guard()'::regprocedure), 0, 'messages, notes and goals are not guarded');
select ok(position('billing_enforced' in p.prosrc) < position('auth.uid' in p.prosrc)
  and position('billing_enforced' in p.prosrc) > 0,
  'the guard checks billing_enforced before anything else')
from pg_proc p where p.oid = 'private.billing_pause_guard()'::regprocedure;

-- ---------- coach_can_write_for ----------
select is(private.coach_can_write_for(:'ws', :'pia'), true, 'coach_can_write_for: billing off -> true even when paused');
select pg_temp.enforce(true);
select is(private.coach_can_write_for(:'ws', :'pia'), false, 'coach_can_write_for: enforced and paused -> false');
select is(private.coach_can_write_for(:'ws', :'ada'), true, 'coach_can_write_for: enforced, not paused -> true');
select pg_temp.enforce(false);

-- ---------- guard_noop_when_off: billing off, Pia paused, the coach edits her workouts ----------
select tests.act_as(:'coach');
select lives_ok(format($$insert into public.workouts (workspace_id, client_id, scheduled_on, name)
  values (%L, %L, current_date + 1, 'Off new')$$, :'ws', :'pia'), 'guard_noop_when_off: coach inserts a workout for a paused client');
select lives_ok(format($$update public.workouts set name = 'Off edit' where id = %L$$, :'wp'), 'guard_noop_when_off: workout update');
select lives_ok(format($$insert into public.workout_blocks (workout_id, position, kind) values (%L, 1, 'straight')$$, :'wp'),
  'guard_noop_when_off: block insert');
select lives_ok(format($$update public.workout_blocks set kind = 'superset' where id = %L$$, :'wp_b'), 'guard_noop_when_off: block update');
select lives_ok(format($$insert into public.workout_exercises (block_id, position, exercise_id) values (%L, 1, %L)$$, :'wp_b', :'ex'),
  'guard_noop_when_off: exercise insert');
select lives_ok(format($$update public.workout_exercises set note = 'off' where id = %L$$, :'wp_e'), 'guard_noop_when_off: exercise update');
select lives_ok(format($$insert into public.workout_sets (workout_exercise_id, position, set_type) values (%L, 5, 'normal')$$, :'wp_e'),
  'guard_noop_when_off: set insert');
select lives_ok(format($$update public.workout_sets set note = 'off' where id = %L$$, :'wp_s'), 'guard_noop_when_off: set update');
select lives_ok(format($$update public.client_tasks set title = 'Off task' where id = %L$$, :'task'), 'guard_noop_when_off: task update');
select pg_temp.as_definer(:'coach');
select lives_ok(format($$update public.workout_logs set notes = 'off' where id = %L$$, :'plog'), 'guard_noop_when_off: log update');
select lives_ok(format($$update public.program_assignments set weeks = 5 where id = %L$$, :'pa'), 'guard_noop_when_off: assignment update');
select pg_temp.as_owner();

-- ---------- Enforced, Pia paused: every coach write for her is refused ----------
select pg_temp.enforce(true);
select tests.act_as(:'coach');
select throws_ok(format($$insert into public.workouts (workspace_id, client_id, scheduled_on, name)
  values (%L, %L, current_date + 2, 'New')$$, :'ws', :'pia'), 'PT429', 'client_paused', 'workouts insert refused');
select throws_ok(format($$update public.workouts set name = 'Edit' where id = %L$$, :'wp'), 'PT429', 'client_paused', 'workouts update refused');
select throws_ok(format($$insert into public.workout_blocks (workout_id, position, kind) values (%L, 2, 'straight')$$, :'wp'),
  'PT429', 'client_paused', 'workout_blocks insert refused');
select throws_ok(format($$update public.workout_blocks set kind = 'straight' where id = %L$$, :'wp_b'),
  'PT429', 'client_paused', 'workout_blocks update refused');
select throws_ok(format($$insert into public.workout_exercises (block_id, position, exercise_id) values (%L, 2, %L)$$, :'wp_b', :'ex'),
  'PT429', 'client_paused', 'workout_exercises insert refused');
select throws_ok(format($$update public.workout_exercises set note = 'x' where id = %L$$, :'wp_e'),
  'PT429', 'client_paused', 'workout_exercises update refused');
select throws_ok(format($$insert into public.workout_sets (workout_exercise_id, position, set_type) values (%L, 6, 'normal')$$, :'wp_e'),
  'PT429', 'client_paused', 'workout_sets insert refused');
select throws_ok(format($$update public.workout_sets set note = 'x' where id = %L$$, :'wp_s'),
  'PT429', 'client_paused', 'workout_sets update refused');
select throws_ok(format($$insert into public.client_tasks (workspace_id, client_id, title) values (%L, %L, 'New task')$$, :'ws', :'pia'),
  'PT429', 'client_paused', 'client_tasks insert refused');
select throws_ok(format($$update public.client_tasks set title = 'Edit task' where id = %L$$, :'task'),
  'PT429', 'client_paused', 'client_tasks update refused');
select throws_ok(format($$insert into public.client_forms (workspace_id, client_id, template_id) values (%L, %L, %L)$$, :'ws', :'pia', :'tpl'),
  'PT429', 'client_paused', 'client_forms insert refused');
select throws_ok(format($$update public.client_forms set reviewed_at = now() where id = %L$$, :'form'),
  'PT429', 'client_paused', 'client_forms update refused');
select throws_ok(format($$update public.assessments set note = 'x' where id = %L$$, :'asmt'),
  'PT429', 'client_paused', 'assessments update refused');
select throws_ok(format($$insert into public.nutrition_targets (workspace_id, client_id, calories) values (%L, %L, 1800)
  on conflict (workspace_id, client_id) do nothing$$, :'ws', :'pia'),
  'PT429', 'client_paused', 'nutrition_targets insert refused');
select throws_ok(format($$update public.nutrition_targets set calories = 1900 where workspace_id = %L and client_id = %L$$, :'ws', :'pia'),
  'PT429', 'client_paused', 'nutrition_targets update refused');
-- Written through definer RPCs: the caller is still the coach.
select pg_temp.as_definer(:'coach');
select throws_ok(format($$insert into public.program_assignments (workspace_id, client_id, program_name, weeks, start_date)
  values (%L, %L, 'P2', 4, current_date)$$, :'ws', :'pia'), 'PT429', 'client_paused', 'program_assignments insert refused');
select throws_ok(format($$update public.program_assignments set weeks = 6 where id = %L$$, :'pa'),
  'PT429', 'client_paused', 'program_assignments update refused');
-- (assessments_before_write fires first and wants no open draft, so drop Pia's draft before the insert.)
select pg_temp.as_owner();
delete from public.assessments where id = :'asmt';
select pg_temp.as_definer(:'coach');
select throws_ok(format($$insert into public.assessments (workspace_id, client_id, cycle_id, slot, assessed_on)
  values (%L, %L, %L, 'initial', current_date)$$, :'ws', :'pia', :'cycle'), 'PT429', 'client_paused', 'assessments insert refused');
select throws_ok(format($$insert into public.workout_logs (workspace_id, client_id, name, logged_by) values (%L, %L, 'In person', %L)$$,
  :'ws', :'pia', :'coach'), 'PT429', 'client_paused', 'workout_logs insert refused (coach in-person log)');
select throws_ok(format($$update public.workout_logs set notes = 'x' where id = %L$$, :'plog'),
  'PT429', 'client_paused', 'workout_logs update refused');
select pg_temp.as_owner();
select is((select name from public.workouts where id = :'wp'), 'Off edit', 'the refused update left the workout unchanged');

-- ---------- library_template_unchecked (enforced) ----------
select tests.act_as(:'coach');
select lives_ok(format($$insert into public.workouts (workspace_id, name) values (%L, 'New library')$$, :'ws'),
  'library_template_unchecked: coach inserts a library workout');
select lives_ok(format($$update public.workouts set name = 'Library edit' where id = %L$$, :'lib'), 'library_template_unchecked: workout update');
select lives_ok(format($$insert into public.workout_blocks (workout_id, position, kind) values (%L, 1, 'straight')$$, :'lib'),
  'library_template_unchecked: block insert');
select lives_ok(format($$update public.workout_blocks set kind = 'superset' where id = %L$$, :'lib_b'), 'library_template_unchecked: block update');
select lives_ok(format($$insert into public.workout_exercises (block_id, position, exercise_id) values (%L, 1, %L)$$, :'lib_b', :'ex'),
  'library_template_unchecked: exercise insert');
select lives_ok(format($$update public.workout_exercises set note = 'lib' where id = %L$$, :'lib_e'), 'library_template_unchecked: exercise update');
select lives_ok(format($$insert into public.workout_sets (workout_exercise_id, position, set_type) values (%L, 5, 'normal')$$, :'lib_e'),
  'library_template_unchecked: set insert');
select lives_ok(format($$update public.workout_sets set note = 'lib' where id = %L$$, :'lib_s'), 'library_template_unchecked: set update');

-- ---------- Not paused (enforced): Ada's coach writes go through ----------
select lives_ok(format($$insert into public.workouts (workspace_id, client_id, scheduled_on, name)
  values (%L, %L, current_date + 1, 'Ada new')$$, :'ws', :'ada'), 'active client: workout insert');
select lives_ok(format($$update public.workouts set name = 'Ada edit' where id = %L$$, :'wa'), 'active client: workout update');
select lives_ok(format($$insert into public.workout_blocks (workout_id, position, kind) values (%L, 1, 'straight')$$, :'wa'),
  'active client: block insert');
select lives_ok(format($$insert into public.workout_exercises (block_id, position, exercise_id) values (%L, 1, %L)$$, :'wa_b', :'ex'),
  'active client: exercise insert');
select lives_ok(format($$insert into public.workout_sets (workout_exercise_id, position, set_type) values (%L, 5, 'normal')$$, :'wa_e'),
  'active client: set insert');
select lives_ok(format($$insert into public.client_tasks (workspace_id, client_id, title) values (%L, %L, 'Ada task')$$, :'ws', :'ada'),
  'active client: task insert');
select lives_ok(format($$insert into public.nutrition_targets (workspace_id, client_id, calories) values (%L, %L, 2100)$$, :'ws', :'ada'),
  'active client: nutrition target insert');
select pg_temp.as_definer(:'coach');
select lives_ok(format($$insert into public.program_assignments (workspace_id, client_id, program_name, weeks, start_date)
  values (%L, %L, 'Ada program', 4, current_date)$$, :'ws', :'ada'), 'active client: assignment insert');
select lives_ok(format($$insert into public.workout_logs (workspace_id, client_id, name, logged_by) values (%L, %L, 'In person', %L)$$,
  :'ws', :'ada', :'coach'), 'active client: coach in-person log insert');
select pg_temp.as_owner();

-- ---------- Messages and notes for a paused client still work (enforced) ----------
select tests.act_as(:'coach');
select lives_ok(format($$insert into public.client_notes (workspace_id, client_id, body) values (%L, %L, 'Paused for now')$$, :'ws', :'pia'),
  'coach adds a note for a paused client');
select lives_ok(format($$insert into public.messages (conversation_id, body) values (%L, 'See you soon')$$, :'conv'),
  'coach messages a paused client');

-- ---------- client_own_writes_allowed (enforced, Pia paused) ----------
select tests.act_as(:'pia');
select lives_ok(format($$update public.client_forms set progress = 1 where id = %L$$, :'form'),
  'client_own_writes_allowed: the paused client updates her own form');
select pg_temp.as_definer(:'pia');
select lives_ok(format($$insert into public.workout_logs (workspace_id, client_id, name, logged_by) values (%L, %L, 'My session', %L)$$,
  :'ws', :'pia', :'pia'), 'client_own_writes_allowed: the paused client inserts her own workout log');
select lives_ok(format($$update public.workout_logs set notes = 'felt good' where id = %L$$, :'plog'),
  'client_own_writes_allowed: the paused client updates her own workout log');
select pg_temp.as_owner();

-- ---------- service_role_allowed (enforced, Pia paused) ----------
select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
set local role service_role;
select lives_ok(format($$insert into public.workouts (workspace_id, client_id, scheduled_on, name)
  values (%L, %L, current_date + 3, 'Service')$$, :'ws', :'pia'), 'service_role_allowed: workout insert for a paused client');
select lives_ok(format($$update public.workouts set name = 'Service edit' where id = %L$$, :'wp'), 'service_role_allowed: workout update');
select lives_ok(format($$insert into public.program_assignments (workspace_id, client_id, program_name, weeks, start_date)
  values (%L, %L, 'Service program', 4, current_date)$$, :'ws', :'pia'), 'service_role_allowed: assignment insert');
select lives_ok(format($$insert into public.workout_logs (workspace_id, client_id, name, status, finished_at)
  values (%L, %L, 'Service log', 'completed', now())$$, :'ws', :'pia'),
  'service_role_allowed: workout log insert');
select lives_ok(format($$update public.client_tasks set title = 'Service task' where id = %L$$, :'task'), 'service_role_allowed: task update');
select pg_temp.as_owner();
-- No JWT at all (migrations, cron, the database owner).
select lives_ok(format($$update public.workout_sets set note = 'owner' where id = %L$$, :'wp_s'), 'no JWT: set update allowed');
select lives_ok(format($$update public.nutrition_targets set calories = 1700 where workspace_id = %L and client_id = %L$$, :'ws', :'pia'),
  'no JWT: nutrition target update allowed');

-- ---------- Enforced, Pia paused: deletes that set Pia's references to null still work ----------
select pg_temp.as_definer(:'coach');
select lives_ok(format($$delete from public.program_assignments where id = %L$$, :'pa'),
  'set-null cascade: the coach deletes a paused client''s assignment');
select is((select assignment_id from public.workouts where id = :'wpa'), null, '... and her workout lost the assignment link');
select pg_temp.as_owner();
select tests.act_as(:'coach');
select lives_ok(format($$delete from public.programs where id = %L$$, :'prog'),
  'set-null cascade: the coach deletes a library program assigned to a paused client');
select is((select program_id from public.program_assignments where id = :'pa2'), null, '... and her assignment lost the program link');
select lives_ok(format($$delete from public.workouts where id = %L$$, :'lib2'),
  'set-null cascade: the coach deletes a library workout a paused client''s workout was copied from');
select is((select source_workout_id from public.workouts where id = :'wps'), null, '... and her copy lost the source link');
select lives_ok(format($$delete from public.workouts where id = %L$$, :'wpl'),
  'set-null cascade: the coach deletes a paused client''s logged workout');
select is((select workout_id from public.workout_logs where id = :'plog2'), null, '... and her log lost the plan link');
select lives_ok(format($$delete from public.form_templates where id = %L$$, :'tpl2'),
  'set-null cascade: the coach deletes a form template a paused client''s form came from');
select is((select template_id from public.client_forms where id = :'form2'), null, '... and her form lost the template link');
select pg_temp.as_definer(:'coach');
select throws_ok(format($$update public.workouts set name = 'Sneaky', source_workout_id = null where id = %L$$, :'wp'),
  'PT429', 'client_paused', 'an ordinary edit is still refused, even with a foreign key nulled alongside');
select pg_temp.as_owner();

-- ---------- Unpausing lifts the guard; switching billing off again lifts it too ----------
delete from public.paused_clients where workspace_id = :'ws' and user_id = :'pia';
select tests.act_as(:'coach');
select lives_ok(format($$update public.workouts set name = 'Unpaused' where id = %L$$, :'wp'), 'unpaused: coach edits the workout again');
select pg_temp.as_owner();
insert into public.paused_clients (workspace_id, user_id) values (:'ws', :'pia');
select pg_temp.enforce(false);
select tests.act_as(:'coach');
select lives_ok(format($$update public.workouts set name = 'Off again' where id = %L$$, :'wp'), 'billing off again: coach edits the workout');
select lives_ok(format($$update public.workout_sets set note = 'off again' where id = %L$$, :'wp_s'), 'billing off again: set update');
select pg_temp.as_owner();

-- ---------- Another workspace's coach is not this guard's business (RLS refuses them) ----------
select tests.create_user('pg-coach2@t.local', 'PG Coach 2') as coach2 \gset
select tests.create_workspace('PG Other', :'coach2') as ws2 \gset
select pg_temp.enforce(true);
select tests.act_as(:'coach2');
select throws_ok(format($$insert into public.workouts (workspace_id, client_id, scheduled_on, name)
  values (%L, %L, current_date + 4, 'Cross')$$, :'ws', :'pia'), '42501', null,
  'a coach of another workspace is refused by RLS, not the pause guard');
select pg_temp.as_owner();

select * from finish();
rollback;
