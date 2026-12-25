-- "Share without a day" (20261224070000_any_time_workouts.sql): an undated client workout (any_time) that waits in the
-- client's Any time list, sessions linked to it by workout_logs.any_time_workout_id, "Give it a day" and "Take back".
begin;
select plan(171);

-- ---------- Fixtures ----------
select tests.create_user('at-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('at-staff@t.local', 'Staff A') as staff_a \gset
select tests.create_user('at-john@t.local', 'John') as john \gset
select tests.create_user('at-mia@t.local', 'Mia') as mia \gset
select tests.create_user('at-gone@t.local', 'Gone') as gone \gset
select tests.create_user('at-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('at-ben@t.local', 'Ben') as ben \gset
select tests.create_workspace('AT Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('AT Workspace B', :'coach_b') as ws_b \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws_a', :'staff_a', 'staff');
select tests.add_client(:'ws_a', :'john');
select tests.add_client(:'ws_a', :'mia');
select tests.add_client(:'ws_a', :'gone');
select tests.add_client(:'ws_b', :'ben');
-- John is well east of UTC, so his day and UTC's differ for part of every day.
update public.profiles set time_zone = 'Asia/Kolkata' where id in (:'john', :'mia', :'gone');
select (now() at time zone 'Asia/Kolkata')::date as today \gset
select tests.create_exercise(null, 'AT Plank') as ex \gset
select tests.create_workout(:'ws_a', 'Hip and core', null, null, :'ex') as lib \gset
select tests.create_workout(:'ws_a', 'Mobility', null, null, :'ex') as lib2 \gset
select tests.create_workout(:'ws_b', 'B library', null, null, :'ex') as lib_b \gset

-- SQLSTATE and hint of a statement, 'ok' when it works.
create function tests.at_err(p_sql text) returns text language plpgsql as $$
declare
  v_state text;
  v_hint text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint;
  return btrim(v_state || ' ' || coalesce(v_hint, ''));
end;
$$;
-- A log document with one done set. p_extra adds or overrides keys (anyTimeWorkoutId, swap).
create function tests.at_doc(p_id uuid, p_workout uuid, p_status text, p_rev int, p_ex uuid, p_extra jsonb default '{}',
  p_started timestamptz default now() - interval '1 minute') returns jsonb language sql as $$
  select jsonb_build_object('id', p_id, 'workoutId', p_workout, 'name', 'Hip and core', 'status', p_status,
    'startedAt', p_started, 'finishedAt', case when p_status = 'completed' then to_jsonb(p_started + interval '30 minutes') end,
    'lastActivityAt', now(), 'autoFinished', false, 'revision', p_rev, 'notes', null,
    'blocks', jsonb_build_array(jsonb_build_object('id', md5(p_id || 'b')::uuid, 'kind', 'straight', 'exercises',
      jsonb_build_array(jsonb_build_object('id', md5(p_id || 'e')::uuid, 'exerciseId', p_ex, 'exerciseName', 'x',
        'trackingType', 'weight_reps', 'plannedWorkoutExerciseId', null, 'swappedFromExerciseId', null, 'note', null,
        'sets', jsonb_build_array(jsonb_build_object('id', md5(p_id || 's')::uuid, 'setType', 'normal',
          'target', jsonb_build_object('repsMin', 8, 'repsMax', 8, 'weightKg', 60, 'durationS', null, 'distanceM', null,
            'toFailure', false, 'restSeconds', 60),
          'actualReps', 8, 'actualWeightKg', 60, 'actualDurationS', null, 'actualDistanceM', null,
          'completedAt', p_started))))))) || p_extra;
$$;
create function tests.at_link(p_item uuid) returns jsonb language sql as $$
  select jsonb_build_object('anyTimeWorkoutId', p_item);
$$;
-- A workout document for save_workout, one exercise and one set.
create function tests.at_workout(p_id uuid, p_name text, p_ex uuid) returns jsonb language sql as $$
  select jsonb_build_object('id', p_id, 'name', p_name, 'notes', null, 'blocks', jsonb_build_array(jsonb_build_object(
    'id', md5(p_id || 'wb')::uuid, 'kind', 'straight', 'exercises', jsonb_build_array(jsonb_build_object(
      'id', md5(p_id || 'we')::uuid, 'exerciseId', p_ex, 'note', null, 'sets', jsonb_build_array(jsonb_build_object(
        'id', md5(p_id || 'ws')::uuid, 'setType', 'normal', 'targetRepsMin', 5, 'targetRepsMax', 5, 'targetWeightKg', 20,
        'targetDurationS', null, 'targetDistanceM', null, 'toFailure', false, 'restSeconds', 30, 'note', null)))))));
$$;
-- "x of y" for a client: planned workouts, and those done.
create function tests.at_plan(p_client uuid) returns text language sql security definer as $$
  select count(*) filter (where exists (select 1 from public.workout_logs l
    where l.workout_id = w.id and l.status = 'completed')) || ' of ' || count(*)
  from public.workouts w where w.client_id = p_client and w.scheduled_on is not null;
$$;
create function tests.at_done(p_item uuid) returns int language sql security definer as $$
  select count(*)::int from public.workout_logs l where l.any_time_workout_id = p_item and l.status = 'completed';
$$;
create function tests.at_links(p_log uuid) returns text language sql security definer as $$
  select coalesce(l.workout_id::text, '-') || ' ' || coalesce(l.any_time_workout_id::text, '-')
  from public.workout_logs l where l.id = p_log;
$$;
grant execute on all functions in schema tests to anon, authenticated;

select gen_random_uuid() as item \gset
select gen_random_uuid() as mia_item \gset
select gen_random_uuid() as gone_item \gset

-- ---------- Structure ----------
select is((select count(*)::int from pg_constraint where contype = 'f'
    and ((conrelid = 'public.workout_logs'::regclass and confrelid = 'public.workouts'::regclass)
      or (conrelid = 'public.workouts'::regclass and confrelid = 'public.workout_logs'::regclass))),
  1, 'exactly one foreign key joins workout_logs and workouts, so workouts!inner(scheduled_on) stays unambiguous on installed phones');
select is((select count(*)::int from pg_constraint where contype = 'f' and conrelid = 'public.workouts'::regclass
    and confrelid = 'public.workouts'::regclass), 1, 'and workouts points at itself only through source_workout_id');
select is((select count(*)::int from pg_constraint where conrelid in ('public.workouts'::regclass, 'public.workout_logs'::regclass)
    and conname in ('workouts_day_or_any_time', 'workout_logs_any_time_not_swap') and convalidated), 2, 'both new checks are validated');
select is((select count(*)::int from pg_constraint where conrelid = 'public.workouts'::regclass and conname = 'workouts_check'), 0,
  'the old check is replaced');
select is((select count(*)::int from pg_proc p where p.oid in (
    'public.share_workout_any_time(uuid,uuid,uuid)'::regprocedure, 'public.share_new_workout_any_time_row(uuid,uuid,uuid,text,text)'::regprocedure,
    'public.give_any_time_a_day(uuid,uuid,date)'::regprocedure, 'public.take_back_any_time(uuid)'::regprocedure,
    'private.save_workout_log_tree_as(jsonb,uuid,uuid)'::regprocedure, 'private.apply_log_swap(uuid,uuid,jsonb)'::regprocedure,
    'public.set_planned_swap(uuid,text,uuid)'::regprocedure, 'public.swap_client_workout(uuid,uuid)'::regprocedure,
    'private.push_on_single_workout()'::regprocedure)
    and p.prosecdef and p.proconfig @> array['search_path=""']), 9, 'every definer function pins an empty search_path');
select ok(not (select p.prosecdef from pg_proc p where p.oid = 'public.share_new_workout_any_time(uuid,uuid,jsonb)'::regprocedure),
  'share_new_workout_any_time runs as the caller');
select ok(not has_function_privilege('authenticated', 'private.save_workout_log_tree_as(jsonb,uuid,uuid)', 'execute')
  and not has_function_privilege('authenticated', 'private.apply_log_swap(uuid,uuid,jsonb)', 'execute'),
  'the private save functions stay closed to signed-in users');

-- The table's own rules, whoever writes.
select is(tests.at_err(format($$insert into public.workouts (workspace_id, client_id, name) values (%L, %L, 'x')$$, :'ws_a', :'john')),
  '23514', 'the old rule still holds: an ordinary client workout needs a day');
select is(tests.at_err(format($$insert into public.workouts (workspace_id, scheduled_on, name) values (%L, current_date, 'x')$$, :'ws_a')),
  '23514', 'and a library workout has none');
select is(tests.at_err(format($$insert into public.workouts (workspace_id, client_id, any_time, scheduled_on, name) values (%L, %L, true, current_date, 'x')$$, :'ws_a', :'john')),
  '23514', 'an Any time workout can''t have a day');
select is(tests.at_err(format($$insert into public.workouts (workspace_id, any_time, name) values (%L, true, 'x')$$, :'ws_a')),
  '23514', 'an Any time workout needs a client');

-- ---------- Sharing ----------
select tests.act_as(:'coach_a');
select is(public.share_workout_any_time(:'item', :'lib', :'john'), :'item'::uuid, 'the coach shares a library workout with John');
select is(public.share_workout_any_time(:'item', :'lib', :'john'), :'item'::uuid, 'the same id again is a success (a retry)');
select is(public.share_workout_any_time(:'mia_item', :'lib', :'mia'), :'mia_item'::uuid, 'another client can have the same workout');
select is(public.share_workout_any_time(:'gone_item', :'lib', :'gone'), :'gone_item'::uuid, 'and Gone, while still a client');
select is(tests.at_err(format('select public.share_workout_any_time(gen_random_uuid(), %L, %L)', :'lib', :'john')),
  '23505 already_shared', 'a duplicate is refused with the already_shared hint');
select is(tests.at_err(format('select public.share_workout_any_time(%L, %L, %L)', :'item', :'lib2', :'john')),
  '23505', 'the id used for another workout is refused');
select is(tests.at_err(format('select public.share_workout_any_time(null, %L, %L)', :'lib2', :'john')), '22004', 'an id is required');
select is(tests.at_err(format('select public.share_workout_any_time(gen_random_uuid(), %L, %L)', :'item', :'mia')),
  '42501', 'an item is not a library workout, so it can''t be the source');
select tests.act_as(:'staff_a');
select is(tests.at_err(format('select public.share_workout_any_time(gen_random_uuid(), %L, %L)', :'lib', :'john')),
  '23505 already_shared', 'a second coach sharing it sees that he has it');
reset role;
select results_eq(format($$select client_id, scheduled_on, any_time, taken_back_at, assignment_id, source_workout_id, name, customised_at from public.workouts where id = %L$$, :'item'),
  format($$values (%L::uuid, null::date, true, null::timestamptz, null::uuid, %L::uuid, 'Hip and core'::text, null::timestamptz)$$, :'john', :'lib'),
  'the item is an undated, untouched copy of the library workout');
select is((select count(*)::int from public.workouts where client_id = :'john'), 1, 'one row, retries and refusals included');
select is((select count(*)::int from public.workout_sets where workout_id = :'item' and client_id = :'john'), 2, 'with its sets');
select results_eq(format($$select data ->> 'name', data ? 'workoutId' from public.push_outbox where user_id = %L and type = 'workout_assigned'$$, :'john'),
  $$values ('Hip and core'::text, false)$$, 'John gets the usual notification once, with no workoutId so the tap opens Workouts');

-- Built on the spot (assessment).
select gen_random_uuid() as built \gset
select tests.act_as(:'coach_a');
select is(public.share_new_workout_any_time(:'ws_a', :'mia', tests.at_workout(:'built', 'Suggested', :'ex')), :'built'::uuid, 'a workout built on the spot is shared');
select is(public.share_new_workout_any_time(:'ws_a', :'mia', tests.at_workout(:'built', 'Suggested', :'ex')), :'built'::uuid, 'the same id again is a success');
select is(tests.at_err(format('select public.share_new_workout_any_time(%L, %L, tests.at_workout(gen_random_uuid(), ''Suggested'', %L))', :'ws_a', :'mia', :'ex')),
  'ok', 'sharing twice from an assessment is possible (it came from no library workout)');
select is(tests.at_err(format('select public.share_new_workout_any_time(%L, %L, tests.at_workout(%L, ''x'', %L))', :'ws_a', :'john', :'built', :'ex')),
  '23505', 'the id used for another client is refused');
select is(tests.at_err(format('select public.share_new_workout_any_time(%L, %L, tests.at_workout(%L, ''x'', %L))', :'ws_a', :'john', :'item', :'ex')),
  '23505', 'and so is an item shared from the library');
reset role;
select results_eq(format($$select any_time, scheduled_on, client_id, source_workout_id from public.workouts where id = %L$$, :'built'),
  format($$values (true, null::date, %L::uuid, null::uuid)$$, :'mia'), 'it is an undated item from no library workout');
select is((select count(*)::int from public.workout_sets where workout_id = :'built'), 1, 'with the blocks from the document');

-- ---------- Who can read and act ----------
select tests.act_as(:'john');
select is((select count(*)::int from public.workouts where id = :'item'), 1, 'John reads his item');
select is((select count(*)::int from public.workout_sets where workout_id = :'item'), 2, 'and its sets');
select tests.act_as(:'mia');
select is((select count(*)::int from public.workouts where id = :'item'), 0, 'another client can''t read it');
select is((select count(*)::int from public.workout_sets where workout_id = :'item'), 0, 'nor its sets');
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.workouts where id = :'item'), 0, 'workspace B''s coach can''t read it');

-- Every action, as everyone who may not.
create temp table at_actions as select * from (values
  ('share', format('select public.share_workout_any_time(gen_random_uuid(), %L, %L)', :'lib2', :'john')),
  ('share a new one', format('select public.share_new_workout_any_time(%L, %L, tests.at_workout(gen_random_uuid(), ''x'', %L))', :'ws_a', :'john', :'ex')),
  ('write the row of a new one', format('select public.share_new_workout_any_time_row(%L, %L, gen_random_uuid(), ''x'', null)', :'ws_a', :'john')),
  ('give a day', format('select public.give_any_time_a_day(%L, gen_random_uuid(), current_date)', :'item')),
  ('take back', format('select public.take_back_any_time(%L)', :'item'))) as t(label, q);
grant select on at_actions to anon, authenticated;
select tests.act_as(:'coach_b');
select is(tests.at_err(q), '42501', 'workspace B''s coach can''t ' || label) from at_actions;
select is(tests.at_err(format('select public.share_workout_any_time(gen_random_uuid(), %L, %L)', :'lib_b', :'john')),
  '42501', 'nor share his own library workout with A''s client');
select is(tests.at_err(format('select public.coach_save_workout_log(%L, tests.at_doc(gen_random_uuid(), null, ''in_progress'', 1, %L, tests.at_link(%L)))', :'john', :'ex', :'item')),
  '42501', 'nor log a session of it');
select tests.act_as(:'mia');
select is(tests.at_err(q), '42501', 'another client can''t ' || label) from at_actions;
select is(tests.at_err(format('select public.save_workout_log(tests.at_doc(gen_random_uuid(), null, ''completed'', 1, %L, tests.at_link(%L)))', :'ex', :'item')),
  '42501', 'another client can''t log against it');
select is(tests.at_err(format('select public.save_workout_log(tests.at_doc(gen_random_uuid(), %L, ''completed'', 1, %L))', :'item', :'ex')),
  '42501', 'not even by naming it as the planned workout');
select is(tests.at_err(format('select public.save_workout_log(tests.at_doc(gen_random_uuid(), null, ''completed'', 1, %L, tests.at_link(%L)))', :'ex', :'lib')),
  '42501', 'and a library workout is not an item');
select tests.act_as(:'john');
select is(tests.at_err(q), '42501', 'the client himself can''t ' || label) from at_actions;
select tests.act_as_anon();
select is(tests.at_err(q), '42501', 'anon can''t ' || label) from at_actions;
select is(tests.at_err('select 1 from public.workouts'), '42501', 'anon can''t read workouts');
reset role;

-- A removed client.
delete from public.workspace_members where workspace_id = :'ws_a' and user_id = :'gone';
select tests.act_as(:'gone');
select is((select count(*)::int from public.workouts where id = :'gone_item'), 0, 'a removed client can''t read the item');
select is(tests.at_err(format('select public.save_workout_log(tests.at_doc(gen_random_uuid(), null, ''in_progress'', 1, %L, tests.at_link(%L)))', :'ex', :'gone_item')),
  '42501 not_a_client', 'nor start it');
select tests.act_as(:'coach_a');
select is(tests.at_err(format('select public.share_workout_any_time(gen_random_uuid(), %L, %L)', :'lib2', :'gone')),
  '42501', 'the coach can''t share with a removed client');
select is(tests.at_err(format('select public.share_new_workout_any_time(%L, %L, tests.at_workout(gen_random_uuid(), ''x'', %L))', :'ws_a', :'gone', :'ex')),
  '42501', 'nor share a new workout with them');
select is(tests.at_err(format('select public.give_any_time_a_day(%L, gen_random_uuid(), current_date)', :'gone_item')),
  '42501', 'nor plan one for them');
select is(tests.at_err(format('select public.take_back_any_time(%L)', :'gone_item')), '42501', 'nor take one back from them');

-- A client who moved to another coach, with an item and a finished session of it left at the old one.
savepoint moved;
reset role;
select tests.add_client(:'ws_a', :'gone');
select tests.act_as(:'gone');
select public.save_workout_log(tests.at_doc('6d000000-0000-4000-8000-000000000001', null, 'completed', 1, :'ex', tests.at_link(:'gone_item')));
reset role;
delete from public.workspace_members where workspace_id = :'ws_a' and user_id = :'gone';
select tests.add_client(:'ws_b', :'gone');
select gen_random_uuid() as moved_item \gset
select tests.act_as(:'coach_b');
select is(public.share_workout_any_time(:'moved_item', :'lib_b', :'gone'), :'moved_item'::uuid, 'moved client: the new coach can share with them');
select is((select count(*)::int from public.workouts where id = :'gone_item'), 0, 'moved client: the new coach can''t read the old coach''s item');
select is(tests.at_err(format('select public.give_any_time_a_day(%L, gen_random_uuid(), current_date)', :'gone_item')), '42501', 'nor plan it');
select is(tests.at_err(format('select public.take_back_any_time(%L)', :'gone_item')), '42501', 'nor take it back');
select tests.act_as(:'gone');
select public.save_workout_log(tests.at_doc('6d000000-0000-4000-8000-000000000002', null, 'completed', 1, :'ex', tests.at_link(:'moved_item')));
select results_eq('select id from public.workouts where any_time', format('select %L::uuid', :'moved_item'), 'moved client: sees the new coach''s item only');
select tests.act_as(:'coach_a');
select is(tests.at_err(format('select public.share_workout_any_time(gen_random_uuid(), %L, %L)', :'lib2', :'gone')), '42501', 'moved client: the old coach can''t share');
select is(tests.at_err(format('select public.share_new_workout_any_time(%L, %L, tests.at_workout(gen_random_uuid(), ''x'', %L))', :'ws_a', :'gone', :'ex')), '42501', 'nor share a new workout');
select is(tests.at_err(format('select public.share_new_workout_any_time(%L, %L, tests.at_workout(gen_random_uuid(), ''x'', %L))', :'ws_b', :'gone', :'ex')), '42501', 'nor through the new coach''s workspace');
select is(tests.at_err(format('select public.give_any_time_a_day(%L, gen_random_uuid(), current_date)', :'gone_item')), '42501', 'nor give the old item a day');
select is(tests.at_err(format('select public.give_any_time_a_day(%L, gen_random_uuid(), current_date)', :'moved_item')), '42501', 'nor the new coach''s item');
select is(tests.at_err(format('select public.take_back_any_time(%L)', :'moved_item')), '42501', 'nor take back the new coach''s item');
select results_eq(format('select id from public.workouts where any_time and client_id = %L', :'gone'), format('select %L::uuid', :'gone_item'),
  'the old coach still reads the item they shared, not the new coach''s');
select results_eq(format('select id from public.workout_logs where client_id = %L', :'gone'), $$values ('6d000000-0000-4000-8000-000000000001'::uuid)$$,
  'and the sessions logged with them, not the new ones');
select is(tests.at_err(format('select public.take_back_any_time(%L)', :'gone_item')), '42501', 'moved client: the old coach can''t take back their own old item either');
select ok((select taken_back_at is null from public.workouts where id = :'gone_item'), 'which stays as it was');
select tests.act_as(:'coach_b');
select is(tests.at_err(format('select public.take_back_any_time(%L)', :'moved_item')), 'ok', 'the coach of an active client still can');
rollback to savepoint moved;

-- ---------- Direct API writes ----------
select is(tests.at_err(format('insert into public.workouts (workspace_id, client_id, any_time, name) values (%L, %L, true, ''x'')', :'ws_a', :'john')),
  '42501', 'the coach can''t insert an item directly');
select is(tests.at_err(format('insert into public.workouts (workspace_id, client_id, scheduled_on, from_any_time_id, name) values (%L, %L, current_date, %L, ''x'')', :'ws_a', :'john', :'item')),
  '42501', 'nor claim a copy came from one');
select is(tests.at_err(format('insert into public.workouts (workspace_id, client_id, name) values (%L, %L, ''x'')', :'ws_a', :'john')),
  '23514', 'nor insert a client workout with no day');
select is(tests.at_err(format('update public.workouts set any_time = false where id = %L', :'item')), '42501', 'nor change any_time');
select is(tests.at_err(format('update public.workouts set taken_back_at = now() where id = %L', :'item')), '42501', 'nor taken_back_at');
select is(tests.at_err(format('update public.workouts set from_any_time_id = null where id = %L', :'item')), '42501', 'nor from_any_time_id');
select is(tests.at_err(format('update public.workouts set scheduled_on = current_date where id = %L', :'item')), '23514', 'nor give an item a day');
select is(tests.at_err(format('update public.workout_logs set any_time_workout_id = %L', :'item')), '42501', 'nor write the link on a log');
delete from public.workouts where id = :'item';
reset role;
select is((select count(*)::int from public.workouts where id = :'item'), 1, 'nor delete an item');

-- ---------- Sessions: the behaviour table ----------
select gen_random_uuid() as l1 \gset
select gen_random_uuid() as l2 \gset
select gen_random_uuid() as l3 \gset
select gen_random_uuid() as l4 \gset
select gen_random_uuid() as l5 \gset
select gen_random_uuid() as l6 \gset
select gen_random_uuid() as l7 \gset
select gen_random_uuid() as l8 \gset
select gen_random_uuid() as l9 \gset
select gen_random_uuid() as l10 \gset
select gen_random_uuid() as l11 \gset
select gen_random_uuid() as l12 \gset
select gen_random_uuid() as l13 \gset
select gen_random_uuid() as l14 \gset
select gen_random_uuid() as c1 \gset
select gen_random_uuid() as c2 \gset
select gen_random_uuid() as c3 \gset
select gen_random_uuid() as c4 \gset
select gen_random_uuid() as c5 \gset
select gen_random_uuid() as c6 \gset
select gen_random_uuid() as c7 \gset
select gen_random_uuid() as c8 \gset
select gen_random_uuid() as c9 \gset

select tests.act_as(:'john');
select public.save_workout_log(tests.at_doc(:'l1', null, 'completed', 1, :'ex', tests.at_link(:'item')));
select is(tests.at_links(:'l1'), '- ' || :'item', 'from the list, no plan that day: linked, no planned workout');
select is(tests.at_done(:'item') || ' / ' || tests.at_plan(:'john'), '1 / 0 of 0', 'count +1, "x of y" unchanged');

select tests.act_as(:'coach_a');
select is(public.give_any_time_a_day(:'item', :'c1', :'today'), :'c1'::uuid, 'the coach gives it a day');
select is(public.give_any_time_a_day(:'item', :'c1', :'today'), :'c1'::uuid, 'the same id again is a success');
select is(tests.at_err(format('select public.give_any_time_a_day(%L, %L, %L::date + 1)', :'item', :'c1', :'today')), '23505', 'the id for another day is refused');
select is(tests.at_err(format('select public.give_any_time_a_day(%L, %L, %L)', :'item', :'item', :'today')), '23505', 'and so is the item''s own id');
select is(tests.at_err(format('select public.give_any_time_a_day(%L, gen_random_uuid(), current_date)', :'lib')), '42501', 'only an item can be given a day this way');
select public.give_any_time_a_day(:'item', :'c2', :'today'::date - 1);
select public.give_any_time_a_day(:'item', :'c3', :'today'::date + 1);
select public.give_any_time_a_day(:'item', :'c4', :'today'::date - 3);
select public.give_any_time_a_day(:'item', :'c5', :'today'::date - 5);
select public.give_any_time_a_day(:'item', :'c6', :'today'::date - 7);
select public.give_any_time_a_day(:'item', :'c7', :'today'::date - 9);
select public.give_any_time_a_day(:'item', :'c8', :'today'::date - 11);
select public.give_any_time_a_day(:'item', :'c9', :'today'::date + 5);
reset role;
select results_eq(format($$select client_id, scheduled_on, any_time, from_any_time_id, assignment_id, source_workout_id, customised_at is not null from public.workouts where id = %L$$, :'c1'),
  format($$values (%L::uuid, %L::date, false, %L::uuid, null::uuid, %L::uuid, true)$$, :'john', :'today', :'item', :'lib'),
  'the copy is an ordinary planned workout that remembers the item');
select is((select count(*)::int from public.workout_sets where workout_id = :'c1'), 2, 'with the item''s sets');
select ok((select scheduled_on is null and any_time and taken_back_at is null from public.workouts where id = :'item'), 'the item is unchanged');
select is((select data ->> 'workoutId' from public.push_outbox where user_id = :'john' and group_key = 'workout_assigned:' || :'c1'),
  :'c1', 'a day sends the usual notification, which opens that workout');
select tests.act_as(:'coach_a');
select is(tests.at_err(format('update public.workouts set scheduled_on = null where id = %L', :'c1')), '23514', 'a planned copy can''t lose its day');
delete from public.workouts where id = :'c9';
reset role;
select is((select count(*)::int from public.workouts where id = :'c9'), 0, 'a planned copy can still be deleted');
select is(tests.at_plan(:'john'), '0 of 8', 'eight planned copies left');

select tests.act_as(:'john');
select public.save_workout_log(tests.at_doc(:'l2', null, 'completed', 1, :'ex', tests.at_link(:'item'), :'today'::timestamp at time zone 'Asia/Kolkata' + interval '10 minutes'));
select is(tests.at_links(:'l2'), :'c1' || ' ' || :'item', 'from the list, planned that day: also that day''s workout');
select is(tests.at_done(:'item') || ' / ' || tests.at_plan(:'john'), '2 / 1 of 8', 'count +1, and the day is ticked, once');

select public.save_workout_log(tests.at_doc(:'l3', null, 'completed', 1, :'ex', tests.at_link(:'item'), :'today'::timestamp at time zone 'Asia/Kolkata' + interval '20 minutes'));
select is(tests.at_links(:'l3'), '- ' || :'item', 'a second go that day is an Any time session');
select is(tests.at_done(:'item') || ' / ' || tests.at_plan(:'john'), '3 / 1 of 8', 'count +1, "x of y" unchanged');

select public.save_workout_log(tests.at_doc(:'l4', :'c2', 'completed', 1, :'ex'));
select is(tests.at_links(:'l4'), :'c2' || ' ' || :'item', 'from the day: linked too');
select is(tests.at_done(:'item') || ' / ' || tests.at_plan(:'john'), '4 / 2 of 8', 'done from the day also raises the Any time count (MJ, 24 Dec)');

select public.save_workout_log(tests.at_doc(:'l5', null, 'completed', 1, :'ex', tests.at_link(:'item'), (:'today'::date - 2)::timestamp at time zone 'Asia/Kolkata' + interval '12 hours'));
select is(tests.at_links(:'l5'), '- ' || :'item', 'from the list on another day: no planned workout');
select is(tests.at_done(:'item') || ' / ' || tests.at_plan(:'john'), '5 / 2 of 8', 'count +1, the planned days stay planned');

-- The day is the client's own day the session started on.
select public.save_workout_log(tests.at_doc(:'l6', null, 'completed', 1, :'ex', tests.at_link(:'item'), (:'today'::date - 3)::timestamp at time zone 'Asia/Kolkata' + interval '23 hours 50 minutes'));
select is(tests.at_links(:'l6'), :'c4' || ' ' || :'item', '23:50 to 00:20 ticks the first day');
select public.save_workout_log(tests.at_doc(:'l7', null, 'completed', 1, :'ex', tests.at_link(:'item'), (:'today'::date - 5)::timestamp at time zone 'Asia/Kolkata' + interval '1 hour'));
select is(tests.at_links(:'l7'), :'c5' || ' ' || :'item', '01:00 is the client''s day, though it is still the day before in UTC');

-- A copy swapped for something else is not matched.
reset role;
insert into public.planned_swaps (workout_id, workspace_id, client_id, source_kind, source_id, name)
values (:'c6', :'ws_a', :'john', 'past', :'l1', 'Something else');
select tests.act_as(:'john');
select public.save_workout_log(tests.at_doc(:'l8', null, 'completed', 1, :'ex', tests.at_link(:'item'), (:'today'::date - 7)::timestamp at time zone 'Asia/Kolkata' + interval '9 hours'));
select is(tests.at_links(:'l8'), '- ' || :'item', 'a swapped day is not ticked by a list session');

-- An older phone that opened the item as a planned workout; discarded sessions.
select public.save_workout_log(tests.at_doc(:'l9', :'item', 'discarded', 1, :'ex', '{}', (:'today'::date - 20)::timestamp at time zone 'Asia/Kolkata'));
select is(tests.at_links(:'l9'), '- ' || :'item', 'an item named as the planned workout is stored as the link, never in workout_id');
select is(tests.at_done(:'item'), 8, 'a discarded session does not count');

-- An item that no longer exists (its phone copy outlived it): the workout is saved, without the link.
savepoint gone;
select public.save_workout_log(tests.at_doc('6c000000-0000-4000-8000-000000000001', null, 'completed', 1, :'ex', tests.at_link(gen_random_uuid())));
select is(tests.at_links('6c000000-0000-4000-8000-000000000001'), '- -', 'a session of an item that no longer exists is saved without the link');
select public.save_workout_log(tests.at_doc('6c000000-0000-4000-8000-000000000002', :'c3', 'completed', 1, :'ex', tests.at_link(gen_random_uuid())));
select is(tests.at_links('6c000000-0000-4000-8000-000000000002'), :'c3' || ' ' || :'item', 'from the day with such an id: the day''s own link');
select is(tests.at_err(format('select public.save_workout_log(tests.at_doc(gen_random_uuid(), null, ''completed'', 1, %L, tests.at_link(%L)))', :'ex', :'mia_item')),
  '42501', 'an item of another client is still refused');
select is(tests.at_err(format('select public.save_workout_log(tests.at_doc(gen_random_uuid(), %L, ''completed'', 1, %L))', :'mia_item', :'ex')),
  '42501', 'the same answer as naming it as the planned workout, so the link reveals nothing new about an id');
rollback to savepoint gone;

-- One session is one log: eight finished, eight completed logs, and the item stays editable.
reset role;
select is((select count(*)::int from public.workout_logs where client_id = :'john' and status = 'completed'), 8, 'each session is one log in history');
select is((select count(*)::int from public.workout_logs l join public.workouts w on w.id = l.workout_id where w.any_time), 0, 'no log has an item as its planned workout');
select tests.act_as(:'coach_a');
select is(tests.at_err(format('select public.save_workout(%L, tests.at_workout(%L, ''Hip and core v2'', %L))', :'ws_a', :'item', :'ex')), 'ok', 'finished sessions leave the item editable');
select is(tests.at_err(format('select public.save_workout(%L, tests.at_workout(%L, ''x'', %L))', :'ws_a', :'c1', :'ex')), '23514', 'the planned copy still locks once done');
select is(tests.at_err(format('select public.create_client_workout(%L, %L, current_date, tests.at_workout(%L, ''Overwritten'', %L))', :'ws_a', :'john', :'item', :'ex')),
  '23505', 'a new planned workout can''t reuse an item''s id and overwrite it');
select is(tests.at_err(format('select public.schedule_workout(%L, %L, %L, current_date)', :'item', :'lib', :'john')),
  '23505', 'scheduling the same library workout with an item''s id is refused, not reported as planned');
reset role;
select ok((select any_time and name = 'Hip and core v2' and scheduled_on is null from public.workouts where id = :'item'), 'the edit is saved and it is still an item');

-- ---------- Later saves keep the links ----------
select tests.act_as(:'john');
select public.save_workout_log(tests.at_doc(:'l10', null, 'in_progress', 1, :'ex', tests.at_link(:'item')));
select is(public.save_workout_log(tests.at_doc(:'l10', null, 'in_progress', 2, :'ex')) ->> 'applied', 'true', 'a later save without the key is applied');
select is(tests.at_links(:'l10'), '- ' || :'item', 'and keeps the link');
select public.save_workout_log(tests.at_doc(:'l10', null, 'in_progress', 3, :'ex', tests.at_link(gen_random_uuid())));
select is(tests.at_links(:'l10'), '- ' || :'item', 'a later save can''t change it');
select public.save_workout_log(tests.at_doc(:'l10', :'item', 'in_progress', 4, :'ex'));
select is(tests.at_links(:'l10'), '- ' || :'item', 'nor move it to workout_id');

-- ---------- Take back ----------
select tests.act_as(:'coach_a');
select is(tests.at_err(format('select public.take_back_any_time(%L)', :'item')), '55000 in_progress', 'take back is refused while John is in a session');
select is(tests.at_err(format('select public.take_back_any_time(%L)', :'c1')), '42501', 'only an item can be taken back');
reset role;
update public.workout_logs set last_activity_at = now() - interval '4 hours' where id = :'l10';
select public.auto_finish_stale_logs();
select is((select status::text from public.workout_logs where id = :'l10'), 'completed', 'a stuck session is finished by the hourly job');
select tests.act_as(:'coach_a');
select is(tests.at_err(format('select public.take_back_any_time(%L)', :'item')), 'ok', 'after which take back works');
reset role;
select ok((select taken_back_at is not null from public.workouts where id = :'item'), 'taken_back_at is set; the row stays');
select tests.act_as(:'coach_a');
select is(tests.at_err(format('select public.take_back_any_time(%L)', :'item')), 'ok', 'taking it back again does nothing');
select is(tests.at_err(format('select public.give_any_time_a_day(%L, gen_random_uuid(), current_date)', :'item')), '55000 taken_back', 'a taken-back item can''t be given a day');
select is(public.give_any_time_a_day(:'item', :'c3', :'today'::date + 1), :'c3'::uuid, 'a retry of a day already given is still a success');
reset role;
select is((select count(*)::int from public.workouts where from_any_time_id = :'item'), 8, 'the planned copies stay');
select is(tests.at_done(:'item'), 9, 'and so do the finished sessions');

select tests.act_as(:'coach_a');
select is(tests.at_err(format('select public.share_workout_any_time(%L, %L, %L)', :'item', :'lib', :'john')),
  '55000 taken_back', 'sharing again with the taken-back item''s id is refused, not reported as shared');
select public.take_back_any_time(:'built');
select is(tests.at_err(format('select public.share_new_workout_any_time(%L, %L, tests.at_workout(%L, ''Suggested'', %L))', :'ws_a', :'mia', :'built', :'ex')),
  '55000 taken_back', 'and so for a workout built on the spot');

-- Sessions after a take back.
select tests.act_as(:'john');
select public.save_workout_log(tests.at_doc(:'l11', null, 'completed', 1, :'ex', tests.at_link(:'item'), (:'today'::date - 9)::timestamp at time zone 'Asia/Kolkata' + interval '9 hours'));
select is(tests.at_links(:'l11'), :'c7' || ' ' || :'item', 'a session started with no signal still saves after a take back, and ticks its day');
select public.save_workout_log(tests.at_doc(:'l12', :'c8', 'completed', 1, :'ex'));
select is(tests.at_links(:'l12'), :'c8' || ' -', 'from the day after a take back: the planned workout only');

-- Shared again: a new item that starts at "Not started".
select gen_random_uuid() as item2 \gset
select tests.act_as(:'coach_a');
select is(public.share_workout_any_time(:'item2', :'lib', :'john'), :'item2'::uuid, 'after a take back it can be shared again');
select is(tests.at_done(:'item2'), 0, 'and starts with no sessions');

-- The coach logs a session of it.
select gen_random_uuid() as lc \gset
select public.coach_save_workout_log(:'john', tests.at_doc(:'lc', null, 'in_progress', 1, :'ex', tests.at_link(:'item2')));
select is(tests.at_links(:'lc'), '- ' || :'item2', 'a coach''s Log session links it the same way');
select public.coach_save_workout_log(:'john', tests.at_doc(:'lc', null, 'completed', 2, :'ex'));
select is(tests.at_done(:'item2'), 1, 'and counts once finished');

-- ---------- Documents from before this ----------
select tests.act_as(:'coach_a');
select gen_random_uuid() as plain \gset
select public.schedule_workout(:'plain', :'lib2', :'john', :'today');
select tests.act_as(:'john');
select public.save_workout_log(tests.at_doc(:'l13', :'plain', 'completed', 1, :'ex'));
select is(tests.at_links(:'l13'), :'plain' || ' -', 'an ordinary planned workout saves as before');
select public.save_workout_log(tests.at_doc(:'l14', null, 'completed', 1, :'ex'));
select is(tests.at_links(:'l14'), '- -', 'and so does an unplanned one, even with an item in the list');

-- ---------- Swaps ----------
reset role;
insert into public.client_settings (workspace_id, user_id, allow_workout_swap) values (:'ws_a', :'john', true)
  on conflict (workspace_id, user_id) do update set allow_workout_swap = true;
select gen_random_uuid() as c10 \gset
select gen_random_uuid() as c11 \gset
select gen_random_uuid() as ls \gset
select tests.act_as(:'coach_a');
select public.schedule_workout(:'c10', :'lib2', :'john', :'today');
select public.give_any_time_a_day(:'item2', :'c11', :'today'::date + 6);
select is(tests.at_err(format('select public.swap_client_workout(%L, %L)', :'item2', :'lib2')), '22023 any_time', 'the coach''s Swap refuses an item');
select public.swap_client_workout(:'c11', :'lib2');
select tests.act_as(:'john');
select is(tests.at_err(format('select public.set_planned_swap(%L, ''past'', %L)', :'item2', :'l1')), '22023', 'the client can''t swap an item for something');
select is(tests.at_err(format('select public.set_planned_swap(%L, ''coach'', %L)', :'c10', :'item2')), '42501', 'nor swap one in');
select is(tests.at_err(format('select public.set_planned_swap(%L, ''past'', %L)', :'c10', :'l1')), 'ok', 'an ordinary swap still works');
select is(public.save_workout_log(tests.at_doc(:'ls', null, 'completed', 1, :'ex', tests.at_link(:'item2')
  || jsonb_build_object('swap', jsonb_build_object('replacesWorkoutId', :'c10', 'kind', 'past')))) ->> 'applied',
  'true', 'a document with both a link and a swap is saved, not refused');
reset role;
select results_eq(format('select any_time_workout_id, replaces_workout_id from public.workout_logs where id = %L', :'ls'),
  format('values (%L::uuid, null::uuid)', :'item2'), 'and keeps the link, not the swap');
select ok((select from_any_time_id is null and name = 'Mobility' from public.workouts where id = :'c11'),
  'a planned copy swapped for another workout stops pointing at the item');
select is(tests.at_err(format('update public.workout_logs set replaces_workout_id = %L, swap_kind = ''past'' where id = %L', :'c10', :'ls')),
  '23514', 'the table refuses both on one log');

-- ---------- Paused client ----------
update public.app_config set billing_enforced = true;
insert into public.paused_clients (workspace_id, user_id) values (:'ws_a', :'john') on conflict do nothing;
select tests.act_as(:'coach_a');
select is(tests.at_err(format('select public.share_workout_any_time(gen_random_uuid(), %L, %L)', :'lib2', :'john')), 'PT429', 'a paused client can''t be shared with');
select is(tests.at_err(format('select public.share_new_workout_any_time(%L, %L, tests.at_workout(gen_random_uuid(), ''x'', %L))', :'ws_a', :'john', :'ex')), 'PT429', 'nor with a new workout');
select is(tests.at_err(format('select public.give_any_time_a_day(%L, gen_random_uuid(), current_date)', :'item2')), 'PT429', 'nor given a day');
select is(tests.at_err(format('select public.take_back_any_time(%L)', :'item2')), 'PT429', 'nor have an item taken back');
reset role;
update public.app_config set billing_enforced = false;
delete from public.paused_clients where user_id = :'john';

-- ---------- Deletion ----------
delete from auth.users where id = :'john';
select is((select count(*)::int from public.workouts where client_id = :'john') + (select count(*)::int from public.workout_logs where client_id = :'john'),
  0, 'deleting the account removes his items, copies and sessions');
select is((select count(*)::int from public.workouts where any_time and client_id = :'mia'), 3, 'and nobody else''s');
select tests.act_as(:'mia');
select public.save_workout_log(tests.at_doc(gen_random_uuid(), null, 'completed', 1, :'ex', tests.at_link(:'mia_item')));
reset role;
set local role service_role;
delete from public.workspaces where id = :'ws_a';
reset role;
select is((select count(*)::int from public.workspaces where id = :'ws_a'), 0, 'deleting a workspace with items in it completes');
select is((select count(*)::int from public.workouts where workspace_id = :'ws_a') + (select count(*)::int from public.workout_logs where workspace_id = :'ws_a'),
  0, 'and removes its items and sessions');

select * from finish();
rollback;
