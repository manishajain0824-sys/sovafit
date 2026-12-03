-- Swap today's workout without starting it (20261202200000_planned_swaps.sql).
--   * planned_swaps: one row per planned workout the client swapped but hasn't done yet. Written only through
--     set_planned_swap / clear_planned_swap; read by the client and their coach. Other clients, other workspaces'
--     coaches and anon see nothing.
--   * set_planned_swap refuses anything but the client's own planned workout of today (a day either way), while their
--     coach allows swapping and before it was started or swapped; the source must be the client's own completed log
--     or own coach workout in the same workspace.
--   * The coach switching swapping off removes the client's planned swaps.
--   * The coach moving the planned workout to another day (or client) removes its planned swap: a swap is for one day.
begin;
select plan(43);

-- Fixtures (as postgres): workspace A (coach A, clients Cleo and Dev), workspace B (coach B, client Bea).
select tests.create_user('ps-coach-a@t.local', 'PS Coach A') as coach_a \gset
select tests.create_user('ps-cleo@t.local', 'PS Cleo') as cleo \gset
select tests.create_user('ps-dev@t.local', 'PS Dev') as dev \gset
select tests.create_user('ps-coach-b@t.local', 'PS Coach B') as coach_b \gset
select tests.create_user('ps-bea@t.local', 'PS Bea') as bea \gset
select tests.create_workspace('PS Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('PS Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'cleo');
select tests.add_client(:'ws_a', :'dev');
select tests.add_client(:'ws_b', :'bea');
select tests.create_exercise(null, 'PS Squat') as ex \gset
select tests.create_workout(:'ws_a', 'PS Today', :'cleo', current_date, :'ex') as w_today \gset
select tests.create_workout(:'ws_a', 'PS Coach pick', :'cleo', current_date + 3, :'ex') as w_pick \gset
select tests.create_workout(:'ws_a', 'PS Last week', :'cleo', current_date - 5, :'ex') as w_old \gset
select tests.create_workout(:'ws_a', 'PS Started', :'cleo', current_date, :'ex') as w_started \gset
select tests.create_workout(:'ws_a', 'PS Swapped', :'cleo', current_date, :'ex') as w_swapped \gset
select tests.create_workout(:'ws_a', 'PS Dev today', :'dev', current_date, :'ex') as w_dev \gset
select tests.create_workout(:'ws_a', 'PS Yesterday', :'cleo', public.client_today(:'cleo', :'ws_a') - 1, :'ex') as w_yesterday \gset
select tests.create_workout(:'ws_a', 'PS Tomorrow', :'cleo', public.client_today(:'cleo', :'ws_a') + 1, :'ex') as w_tomorrow \gset
select tests.create_workout(:'ws_a', 'PS Discarded', :'cleo', current_date, :'ex') as w_discarded \gset
select tests.create_workout(:'ws_b', 'PS Bea pick', :'bea', current_date, :'ex') as w_bea \gset
-- Cleo's completed log of last week's workout (a 'past' source), Dev's completed unplanned log, an in-progress log of
-- "PS Started" and an unplanned log done instead of "PS Swapped".
select tests.create_log(:'ws_a', :'cleo', :'w_old') as log_cleo \gset
select tests.create_log(:'ws_a', :'dev', null) as log_dev \gset
select tests.create_log(:'ws_a', :'cleo', :'w_started', 'in_progress') as log_started \gset
select tests.create_log(:'ws_a', :'cleo', null) as log_swap \gset
select tests.create_log(:'ws_a', :'cleo', :'w_discarded') as log_discarded \gset
update public.workout_logs set status = 'discarded' where id = :'log_discarded';
update public.workout_logs set replaces_workout_id = :'w_swapped', swap_kind = 'past' where id = :'log_swap';
insert into public.client_settings (workspace_id, user_id, allow_workout_swap)
values (:'ws_a', :'cleo', true), (:'ws_a', :'dev', true), (:'ws_b', :'bea', true);

create function pg_temp.as_owner() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', '', true);
end;
$$;

-- ---------- Shape and privileges ----------
select ok((select relrowsecurity from pg_class where oid = 'public.planned_swaps'::regclass), 'planned_swaps has RLS on');
select table_privs_are('public', 'planned_swaps', 'anon', array[]::text[], 'anon has no rights on planned_swaps');
select table_privs_are('public', 'planned_swaps', 'authenticated', array['SELECT'], 'signed-in users only read (writes go through the RPCs)');
select ok(exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'planned_swaps'
  and policyname = 'coach_two_step' and permissive = 'RESTRICTIVE'), 'planned_swaps has the coach two-step policy');
-- source_id has no foreign key: no new embed path between workouts and workout_logs.
select is((select count(*)::int from pg_constraint where conrelid = 'public.planned_swaps'::regclass and contype = 'f'
  and confrelid in ('public.workouts'::regclass, 'public.workout_logs'::regclass)), 1,
  'only workout_id references workouts; source_id has no foreign key');

-- ---------- Cleo swaps today's workout ----------
select tests.act_as(:'cleo');
select is((public.set_planned_swap(:'w_today', 'coach', :'w_pick')).name, 'PS Coach pick',
  'a client swaps today''s workout for one from her coach; the name is copied from it');
select results_eq(format($$select source_kind, source_id, workspace_id, client_id from public.planned_swaps where workout_id = %L$$, :'w_today'),
  format($$values ('coach'::text, %L::uuid, %L::uuid, %L::uuid)$$, :'w_pick', :'ws_a', :'cleo'),
  'and the swap is stored for that workout');
select lives_ok(format($$select public.set_planned_swap(%L, 'past', %L)$$, :'w_today', :'log_cleo'),
  'swapping again for a past workout');
select results_eq(format($$select source_kind, source_id, name from public.planned_swaps where workout_id = %L$$, :'w_today'),
  format($$values ('past'::text, %L::uuid, 'PS Last week'::text)$$, :'log_cleo'),
  'replaces the stored swap (still one row)');
-- Today (the client's, from her time zone; with none known, UTC's tomorrow) is a day either way; a discarded start
-- doesn't count.
select lives_ok(format($$select public.set_planned_swap(%L, 'coach', %L)$$, :'w_yesterday', :'w_pick'),
  'yesterday''s planned workout can be swapped');
select lives_ok(format($$select public.set_planned_swap(%L, 'coach', %L)$$, :'w_tomorrow', :'w_pick'),
  'tomorrow''s planned workout can be swapped');
select lives_ok(format($$select public.set_planned_swap(%L, 'coach', %L)$$, :'w_discarded', :'w_pick'),
  'a workout whose only log was discarded can be swapped');
select pg_temp.as_owner();
delete from public.planned_swaps where workout_id in (:'w_yesterday', :'w_tomorrow', :'w_discarded');
select tests.act_as(:'cleo');

-- ---------- Refused ----------
select throws_ok(format($$select public.set_planned_swap(%L, 'coach', %L)$$, :'w_dev', :'w_pick'),
  '42501', null, 'another client''s workout can''t be swapped (cross-client)');
select throws_ok(format($$select public.set_planned_swap(%L, 'coach', %L)$$, :'w_old', :'w_pick'),
  '22023', null, 'a workout from 5 days ago can''t be swapped');
select throws_ok(format($$select public.set_planned_swap(%L, 'coach', %L)$$, :'w_today', :'w_today'),
  '22023', null, 'a workout can''t be swapped for itself');
select throws_ok(format($$select public.set_planned_swap(%L, 'own', %L)$$, :'w_today', :'w_pick'),
  '22023', null, 'an unknown kind is refused');
select throws_ok(format($$select public.set_planned_swap(%L, 'past', %L)$$, :'w_today', :'log_dev'),
  '42501', null, 'another client''s past workout can''t be the source (cross-client)');
select throws_ok(format($$select public.set_planned_swap(%L, 'coach', %L)$$, :'w_today', :'w_bea'),
  '42501', null, 'another workspace''s workout can''t be the source (cross-workspace)');
select throws_ok(format($$select public.set_planned_swap(%L, 'past', %L)$$, :'w_today', :'log_started'),
  '42501', null, 'a log that isn''t completed can''t be the source');
select throws_ok(format($$select public.set_planned_swap(%L, 'coach', %L)$$, :'w_started', :'w_pick'),
  '22023', null, 'a workout already started can''t be swapped');
select throws_ok(format($$select public.set_planned_swap(%L, 'coach', %L)$$, :'w_swapped', :'w_pick'),
  '22023', null, 'a workout already swapped (a swap log) can''t be swapped again');
select tests.act_as(:'bea');
select throws_ok(format($$select public.set_planned_swap(%L, 'coach', %L)$$, :'w_today', :'w_bea'),
  '42501', null, 'another workspace''s client can''t swap workspace A''s workout (cross-workspace)');
select tests.act_as(:'coach_a');
select throws_ok(format($$select public.set_planned_swap(%L, 'coach', %L)$$, :'w_today', :'w_pick'),
  '42501', null, 'the coach can''t swap for the client');
select tests.act_as_anon();
select throws_ok(format($$select public.set_planned_swap(%L, 'coach', %L)$$, :'w_today', :'w_pick'),
  '42501', null, 'anon can''t call set_planned_swap');

-- ---------- Who reads it ----------
select tests.act_as(:'dev');
select is(public.set_planned_swap(:'w_dev', 'past', :'log_dev') is not null, true, 'Dev swaps his own workout');
select is((select count(*)::int from public.planned_swaps), 1, 'another client of the same coach reads only his own (cross-client)');
select tests.act_as(:'cleo');
select is((select count(*)::int from public.planned_swaps), 1, 'Cleo reads her own swap, and only hers');
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.planned_swaps), 2, 'her coach reads his clients'' swaps');
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.planned_swaps), 0, 'another workspace''s coach reads none (cross-workspace)');
select tests.act_as(:'bea');
select is((select count(*)::int from public.planned_swaps), 0, 'another workspace''s client reads none (cross-workspace)');
select tests.act_as_anon();
select throws_ok('select count(*) from public.planned_swaps', '42501', null, 'anon can''t read planned swaps');

-- ---------- No direct writes ----------
select tests.act_as(:'cleo');
select throws_ok(format($$insert into public.planned_swaps (workout_id, workspace_id, client_id, source_kind, source_id, name)
  values (%L, %L, %L, 'coach', %L, 'X')$$, :'w_started', :'ws_a', :'cleo', :'w_pick'),
  '42501', null, 'a client can''t insert directly');
select throws_ok(format($$update public.planned_swaps set name = 'X' where workout_id = %L$$, :'w_today'),
  '42501', null, 'or update directly');
select throws_ok(format($$delete from public.planned_swaps where workout_id = %L$$, :'w_today'),
  '42501', null, 'or delete directly');

-- ---------- Clearing ----------
select tests.act_as(:'dev');
select lives_ok(format($$select public.clear_planned_swap(%L)$$, :'w_today'), 'clearing another client''s swap is a no-op');
select pg_temp.as_owner();
select is((select count(*)::int from public.planned_swaps where workout_id = :'w_today'), 1, 'and leaves it (cross-client)');
select tests.act_as(:'cleo');
select lives_ok(format($$select public.clear_planned_swap(%L)$$, :'w_today'), 'Cleo undoes her swap');
select pg_temp.as_owner();
select is((select count(*)::int from public.planned_swaps where workout_id = :'w_today'), 0, 'and it is gone');

-- ---------- The coach moves the swapped workout ----------
select tests.act_as(:'cleo');
select public.set_planned_swap(:'w_today', 'coach', :'w_pick');
select pg_temp.as_owner();
update public.workouts set name = 'PS Today renamed' where id = :'w_today';
select is((select count(*)::int from public.planned_swaps where workout_id = :'w_today'), 1,
  'renaming the swapped workout keeps the swap');
update public.workouts set scheduled_on = scheduled_on + 2 where id = :'w_today';
select is((select count(*)::int from public.planned_swaps where workout_id = :'w_today'), 0,
  'moving it to another day removes the swap (it was for that day)');
update public.workouts set scheduled_on = scheduled_on - 2 where id = :'w_today';

-- ---------- The coach switches swapping off ----------
select tests.act_as(:'cleo');
select public.set_planned_swap(:'w_today', 'coach', :'w_pick');
select tests.act_as(:'coach_a');
update public.client_settings set allow_workout_swap = false where user_id = :'cleo';
select pg_temp.as_owner();
select is((select count(*)::int from public.planned_swaps where client_id = :'cleo'), 0,
  'switching swapping off removes the client''s planned swaps');
select is((select count(*)::int from public.planned_swaps where client_id = :'dev'), 1, 'and only hers');
select tests.act_as(:'cleo');
select throws_ok(format($$select public.set_planned_swap(%L, 'coach', %L)$$, :'w_today', :'w_pick'),
  '42501', null, 'with swapping off she can''t swap');

select * from finish();
rollback;
