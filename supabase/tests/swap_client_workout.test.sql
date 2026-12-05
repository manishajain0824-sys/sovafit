begin;
select plan(37);

-- swap_client_workout: "Swap…" on a client's calendar workout replaces it with a library workout, in place (same row,
-- day and place within the day), in one transaction. A program copy keeps its program links and is marked customised
-- (Live Sync leaves it alone); a single workout becomes an untouched copy of the new library workout. Started, done or
-- client-swapped workouts are refused, as are other workspaces, removed clients, unvouched coach sessions and (billing
-- enforced) paused clients.

create or replace function tests.sw_flush() returns void language plpgsql as $$
begin
  set constraints public.program_live_sync_queue_run immediate;
  set constraints public.program_live_sync_queue_run deferred;
end;
$$;

select (now() at time zone 'UTC')::date as today \gset
select (:'today'::date + 3) as d3 \gset
select tests.create_user('sw-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('sw-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('sw-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('sw-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('SW Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('SW Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_b', :'b1');
select tests.create_exercise(null, 'SW Squat') as ex_squat \gset
select tests.create_exercise(null, 'SW Row') as ex_row \gset

-- Library: the program's workout and the one to swap in (with notes, two exercises and a substitute).
select tests.create_workout(:'ws_a', 'SW Program Day', null, null, :'ex_squat') as lib_prog \gset
select tests.create_workout(:'ws_a', 'SW Pull', null, null, :'ex_row') as lib_pull \gset
update public.workouts set notes = 'Slow negatives' where id = :'lib_pull';
insert into public.workout_exercises (block_id, position, exercise_id)
select b.id, 1, :'ex_squat' from public.workout_blocks b where b.workout_id = :'lib_pull';
insert into public.workout_substitutes (workout_exercise_id, position, exercise_id, sets)
select e.id, 0, :'ex_squat', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'setType', 'normal',
  'targetRepsMin', 8, 'targetRepsMax', 8, 'targetWeightKg', 20, 'targetDurationS', null, 'targetDistanceM', null,
  'toFailure', false, 'restSeconds', 90, 'note', null)) from public.workout_exercises e where e.workout_id = :'lib_pull' and e.position = 0;
select tests.create_workout(:'ws_b', 'SW B Library', null, null, :'ex_row') as lib_b \gset

-- A1: a single workout on d3 (two on that day, to check order), a program copy on d3, a done one, a started one.
select tests.create_workout(:'ws_a', 'SW Single', :'a1', :'d3', :'ex_squat') as single \gset
select tests.create_workout(:'ws_a', 'SW Later', :'a1', :'d3', :'ex_squat') as later \gset
update public.workouts set created_at = now() - interval '1 day' where id = :'single';
insert into public.programs (workspace_id, name, weeks, live_sync) values (:'ws_a', 'SW Program', 1, true) returning id as prog \gset
insert into public.program_workouts (program_id, week, day, workout_id) values (:'prog', 1, 1, :'lib_prog');
select tests.act_as(:'coach_a');
select public.assign_program(gen_random_uuid(), :'prog', :'a1', :'d3') as asg \gset
reset role;
select tests.sw_flush();
select id as copy from public.workouts where assignment_id = :'asg' \gset
select tests.create_workout(:'ws_a', 'SW Done', :'a1', :'today', :'ex_squat') as done \gset
select tests.create_log(:'ws_a', :'a1', :'done', 'completed');
select tests.create_workout(:'ws_a', 'SW Started', :'a1', :'today', :'ex_squat') as started \gset
select tests.create_log(:'ws_a', :'a1', :'started', 'in_progress');
select tests.create_workout(:'ws_a', 'SW Swapped by client', :'a1', :'today', :'ex_squat') as client_swapped \gset
select tests.create_log(:'ws_a', :'a1', null, 'completed') as own_log \gset
update public.workout_logs set replaces_workout_id = :'client_swapped', swap_kind = 'own' where id = :'own_log';
-- A2 (one live log per client: A1 already has one): training a workout of their own instead of this one, now.
select tests.create_user('sw-a2@t.local', 'Client A2') as a2 \gset
select tests.add_client(:'ws_a', :'a2');
select tests.create_workout(:'ws_a', 'SW Client training instead', :'a2', :'today', :'ex_squat') as client_training \gset
select tests.create_log(:'ws_a', :'a2', null, 'in_progress') as own_live \gset
update public.workout_logs set replaces_workout_id = :'client_training', swap_kind = 'own' where id = :'own_live';
select tests.create_workout(:'ws_a', 'SW Discarded', :'a1', :'d3', :'ex_squat') as discarded \gset
select tests.create_log(:'ws_a', :'a1', :'discarded', 'discarded');
select tests.create_workout(:'ws_b', 'SW B workout', :'b1', :'d3', :'ex_row') as b_workout \gset

select created_at as single_created from public.workouts where id = :'single' \gset
select id as old_block from public.workout_blocks where workout_id = :'single' \gset
select array_agg(id)::text as old_exercises from public.workout_exercises where workout_id = :'single' \gset
select array_agg(id)::text as old_sets from public.workout_sets where workout_id = :'single' \gset

-- ---------- Structure ----------
select ok((select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid = 'public.swap_client_workout(uuid, uuid)'::regprocedure),
  'security definer with an empty search_path');
select ok(not has_function_privilege('anon', 'public.swap_client_workout(uuid, uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.swap_client_workout(uuid, uuid)', 'execute'),
  'callable by authenticated only');

-- ---------- A single workout ----------
select tests.act_as(:'coach_a');
select is(public.swap_client_workout(:'single', :'lib_pull'), :'single'::uuid, 'the coach swaps a single workout');
reset role;
select results_eq(
  format($$select client_id, scheduled_on, name, notes, assignment_id, source_workout_id, created_at from public.workouts where id = %L$$, :'single'),
  format($$values (%L::uuid, %L::date, 'SW Pull'::text, 'Slow negatives'::text, null::uuid, %L::uuid, %L::timestamptz)$$, :'a1', :'d3', :'lib_pull', :'single_created'),
  'same row, client, day and place in the day; the library workout''s name and notes; linked to it');
select is((select count(*)::int from public.workouts where client_id = :'a1' and scheduled_on = :'d3' and name in ('SW Single', 'SW Pull')), 1,
  'never both: one workout where there was one');
select is((select array_agg(e.exercise_id order by e.position) from public.workout_exercises e where e.workout_id = :'single'),
  array[:'ex_row', :'ex_squat']::uuid[], 'the new workout''s exercises are copied, in order');
select is((select count(*)::int from public.workout_sets where workout_id = :'single'), 2, 'with its sets');
select is((select count(*)::int from public.workout_substitutes s join public.workout_exercises e on e.id = s.workout_exercise_id where e.workout_id = :'single'), 1,
  'and its substitutes');
select is((select count(*)::int from public.workout_blocks where id = :'old_block'), 0, 'the old exercises are gone');
select is((select count(*)::int from public.workout_exercises where id = any(:'old_exercises'::uuid[])), 0, 'none of the old exercise rows is left');
select is((select count(*)::int from public.workout_sets where id = any(:'old_sets'::uuid[])), 0, 'none of the old set rows is left');
select is((select client_id from public.workout_sets where workout_id = :'single' limit 1), :'a1'::uuid, 'the copied rows belong to the client');
select ok((select customised_at is null and source_hash = public.workout_content_hash(:'lib_pull') from public.workouts where id = :'single'),
  'an untouched copy of the library workout (not customised, its hash)');
select tests.act_as(:'coach_a');
select is(array(select public.untouched_library_copies(array[:'single'::uuid])), array[:'single'::uuid], 'so it shows "In Library"');
reset role;
select is((select array_agg(id order by created_at, id) from public.workouts where client_id = :'a1' and scheduled_on = :'d3' and assignment_id is null and id in (:'single', :'later')),
  array[:'single', :'later']::uuid[], 'the order within the day stays put');

-- ---------- A program copy ----------
select planned_on as copy_planned from public.workouts where id = :'copy' \gset
select tests.act_as(:'coach_a');
select is(public.swap_client_workout(:'copy', :'lib_pull'), :'copy'::uuid, 'the coach swaps a program copy');
reset role;
select results_eq(
  format($$select name, assignment_id, planned_on, source_workout_id, scheduled_on from public.workouts where id = %L$$, :'copy'),
  format($$values ('SW Pull'::text, %L::uuid, %L::date, %L::uuid, %L::date)$$, :'asg', :'copy_planned', :'lib_prog', :'d3'),
  'it keeps its assignment, program day and program library link, on the same day');
select ok((select customised_at is not null from public.workouts where id = :'copy'), 'and is marked customised');
select is((select count(*)::int from public.workout_exercises where workout_id = :'copy'), 2, 'with the new workout''s exercises');
-- Live Sync runs (a program change): it neither refreshes the swap back nor adds the program's workout beside it.
select tests.act_as(:'coach_a');
update public.workouts set notes = 'changed' where id = :'lib_prog';
reset role;
select tests.sw_flush();
select is((select array_agg(name) from public.workouts where assignment_id = :'asg'), array['SW Pull'], 'Live Sync leaves the swapped day alone');

-- ---------- A client's planned swap of it is dropped ----------
insert into public.planned_swaps (workout_id, workspace_id, client_id, source_kind, source_id, name)
values (:'later', :'ws_a', :'a1', 'coach', :'lib_prog', 'SW Program Day');
select tests.act_as(:'coach_a');
select lives_ok(format($$select public.swap_client_workout(%L, %L)$$, :'later', :'lib_pull'), 'a workout the client planned to swap can be swapped');
reset role;
select is((select count(*)::int from public.planned_swaps where workout_id = :'later'), 0, 'and the client''s planned swap goes');

-- ---------- Refused ----------
select tests.act_as(:'coach_a');
select throws_ok(format($$select public.swap_client_workout(%L, %L)$$, :'done', :'lib_pull'), '55000', 'workout_started', 'not a done workout');
select throws_ok(format($$select public.swap_client_workout(%L, %L)$$, :'started', :'lib_pull'), '55000', 'workout_started', 'not one in progress');
select throws_ok(format($$select public.swap_client_workout(%L, %L)$$, :'client_swapped', :'lib_pull'), '55000', 'workout_started', 'not one the client did something else instead of');
select throws_ok(format($$select public.swap_client_workout(%L, %L)$$, :'client_training', :'lib_pull'), '55000', 'workout_started', 'not one the client is training something else instead of right now');
select lives_ok(format($$select public.swap_client_workout(%L, %L)$$, :'discarded', :'lib_pull'), 'a discarded log doesn''t count as started');
select throws_ok(format($$select public.swap_client_workout(%L, %L)$$, :'lib_prog', :'lib_pull'), '42501', null, 'not a library workout');
select throws_ok(format($$select public.swap_client_workout(%L, %L)$$, :'single', :'single'), '42501', null, 'the new one must be a library workout');
select throws_ok(format($$select public.swap_client_workout(%L, %L)$$, :'single', :'lib_b'), '42501', null, 'not another workspace''s library workout');
select throws_ok(format($$select public.swap_client_workout(%L, %L)$$, :'b_workout', :'lib_pull'), '42501', null, 'not another workspace''s client');
reset role;
select is((select name from public.workouts where id = :'b_workout'), 'SW B workout', 'B''s workout is unchanged');

select tests.act_as(:'b1');
select throws_ok(format($$select public.swap_client_workout(%L, %L)$$, :'b_workout', :'lib_b'), '42501', null, 'a client can''t swap their own workout this way');
reset role;

-- A coach session the website hasn't vouched for (no two-step).
select tests.act_as_session(:'coach_a', gen_random_uuid(), 'aal1');
select throws_ok(format($$select public.swap_client_workout(%L, %L)$$, :'later', :'lib_prog'), '42501', null, 'not from an unvouched coach session');
reset role;

-- Billing enforced and A1 paused: refused like any coach write; nothing changed.
update public.app_config set billing_enforced = true;
insert into public.paused_clients (workspace_id, user_id) values (:'ws_a', :'a1') on conflict do nothing;
select tests.act_as(:'coach_a');
select throws_ok(format($$select public.swap_client_workout(%L, %L)$$, :'later', :'lib_prog'), 'PT429', 'client_paused', 'not for a paused client');
reset role;
select is((select name from public.workouts where id = :'later'), 'SW Pull', 'the paused client''s workout is unchanged');
update public.app_config set billing_enforced = false;

-- A removed client: no longer a current client.
delete from public.workspace_members where workspace_id = :'ws_a' and user_id = :'a1';
select tests.act_as(:'coach_a');
select throws_ok(format($$select public.swap_client_workout(%L, %L)$$, :'later', :'lib_prog'), '42501', null, 'not for a removed client');
reset role;

select * from finish();
rollback;
