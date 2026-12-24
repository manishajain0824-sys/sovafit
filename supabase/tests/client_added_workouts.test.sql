-- A client adds a workout to a coming rest day (20261224140000_client_added_workouts.sql): client_added_workouts, its
-- four functions, "gone the next day" in the select policy, the link to the session, and day trades.
begin;
select plan(199);

-- ---------- Fixtures ----------
select tests.create_user('ca-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('ca-john@t.local', 'John') as john \gset
select tests.create_user('ca-mia@t.local', 'Mia') as mia \gset
select tests.create_user('ca-pat@t.local', 'Pat') as pat \gset
select tests.create_user('ca-gone@t.local', 'Gone') as gone \gset
select tests.create_user('ca-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('ca-ben@t.local', 'Ben') as ben \gset
select tests.create_user('ca-coach-c@t.local', 'Coach C') as coach_c \gset
select tests.create_user('ca-zoe@t.local', 'Zoe') as zoe \gset
select tests.create_workspace('CA Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('CA Workspace B', :'coach_b') as ws_b \gset
select tests.create_workspace('CA Workspace C', :'coach_c') as ws_c \gset
select tests.add_client(:'ws_a', u) from unnest(array[:'john', :'mia', :'pat', :'gone']::uuid[]) u;
select tests.add_client(:'ws_b', :'ben');
select tests.add_client(:'ws_c', :'zoe');
-- John is well east of UTC and Mia well west, so their day and UTC's differ for part of every day. Zoe's workspace has
-- no known time zone at all.
update public.profiles set time_zone = 'Asia/Kolkata' where id in (:'john', :'pat', :'gone', :'ben', :'coach_b');
update public.profiles set time_zone = 'America/Los_Angeles' where id = :'mia';
update public.profiles set time_zone = 'UTC' where id in (:'zoe', :'coach_c');
insert into public.client_settings (workspace_id, user_id, allow_workout_swap)
select :'ws_a', u, true from unnest(array[:'john', :'mia', :'pat', :'gone']::uuid[]) u;
insert into public.client_settings (workspace_id, user_id, allow_workout_swap)
values (:'ws_b', :'ben', true), (:'ws_c', :'zoe', true);

select (now() at time zone 'Asia/Kolkata')::date as today \gset
select (now() at time zone 'America/Los_Angeles')::date as today_la \gset
select (now() at time zone 'UTC')::date as today_utc \gset
select tests.create_exercise(null, 'CA Squat') as ex \gset
select tests.create_workout(:'ws_a', 'Library legs', null, null, :'ex') as lib \gset
select tests.create_workout(:'ws_a', 'Old legs', :'john', :'today'::date - 21, :'ex') as w_21 \gset
select tests.create_workout(:'ws_a', 'Older legs', :'john', :'today'::date - 22, :'ex') as w_22 \gset
select tests.create_workout(:'ws_a', 'Today push', :'john', :'today', :'ex') as w_today \gset
select tests.create_workout(:'ws_a', 'Planned pull', :'john', :'today'::date + 5, :'ex') as w_plan \gset
select tests.create_workout(:'ws_a', 'Mia legs', :'mia', :'today_la'::date - 1, :'ex') as w_mia \gset
select tests.create_log(:'ws_a', :'john', null, 'completed') as log_john \gset
select tests.create_log(:'ws_a', :'john', null, 'in_progress') as log_open \gset
select tests.create_log(:'ws_a', :'mia', null, 'completed') as log_mia \gset
select tests.create_log(:'ws_b', :'ben', null, 'completed') as log_ben \gset
update public.workout_logs set name = 'Leg day' where id = :'log_john';
select tests.act_as(:'coach_a');
select gen_random_uuid() as item \gset
select public.share_workout_any_time(:'item', :'lib', :'john');
reset role;

-- SQLSTATE and hint of a statement, 'ok' when it works.
create function tests.ca_err(p_sql text) returns text language plpgsql as $$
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
create function tests.ca_add(p_id uuid, p_day date, p_kind text default 'blank', p_source uuid default null,
  p_name text default 'My own') returns text language sql as $$
  select tests.ca_err(format('select public.add_workout_to_rest_day(%L, %L, %L, %L, %L)', p_id, p_day, p_kind, p_source, p_name));
$$;
create function tests.ca_remove(p_id uuid) returns text language sql as $$
  select tests.ca_err(format('select public.remove_added_workout(%L)', p_id));
$$;
create function tests.ca_move(p_id uuid, p_day date) returns text language sql as $$
  select tests.ca_err(format('select public.move_added_workout(%L, %L)', p_id, p_day));
$$;
create function tests.ca_trade(p_a date, p_b date) returns text language sql as $$
  select tests.ca_err(format('select public.swap_workout_days(%L, %L)', p_a, p_b));
$$;
-- The row as stored, past the read rule.
create function tests.ca_row(p_id uuid) returns public.client_added_workouts language sql security definer as $$
  select * from public.client_added_workouts where id = p_id;
$$;
-- How many of these the caller can read.
create function tests.ca_sees(p_id uuid) returns int language sql as $$
  select count(*)::int from public.client_added_workouts where id = p_id;
$$;
-- A waiting row, written directly.
create function tests.ca_seed(p_ws uuid, p_client uuid, p_day date, p_name text default 'Seeded') returns uuid
language sql security definer as $$
  insert into public.client_added_workouts (id, workspace_id, client_id, day, source_kind, name)
  values (gen_random_uuid(), p_ws, p_client, p_day, 'blank', p_name) returning id;
$$;
-- A log document with one done set. p_extra adds or overrides keys (addedWorkoutId).
create function tests.ca_doc(p_id uuid, p_status text, p_rev int, p_ex uuid, p_extra jsonb default '{}') returns jsonb
language sql as $$
  select jsonb_build_object('id', p_id, 'workoutId', null, 'name', 'Added session', 'status', p_status,
    'startedAt', now() - interval '40 minutes',
    'finishedAt', case when p_status = 'completed' then to_jsonb(now() - interval '1 minute') end,
    'lastActivityAt', now(), 'autoFinished', false, 'revision', p_rev, 'notes', null,
    'blocks', jsonb_build_array(jsonb_build_object('id', md5(p_id || 'b')::uuid, 'kind', 'straight', 'exercises',
      jsonb_build_array(jsonb_build_object('id', md5(p_id || 'e')::uuid, 'exerciseId', p_ex, 'exerciseName', 'x',
        'trackingType', 'weight_reps', 'plannedWorkoutExerciseId', null, 'swappedFromExerciseId', null, 'note', null,
        'sets', jsonb_build_array(jsonb_build_object('id', md5(p_id || 's')::uuid, 'setType', 'normal',
          'target', jsonb_build_object('repsMin', 8, 'repsMax', 8, 'weightKg', 60, 'durationS', null, 'distanceM', null,
            'toFailure', false, 'restSeconds', 60),
          'actualReps', 8, 'actualWeightKg', 60, 'actualDurationS', null, 'actualDistanceM', null,
          'completedAt', now() - interval '5 minutes'))))))) || p_extra;
$$;
-- "applied, stored, linked rows" of one save with this addedWorkoutId, or the error.
create function tests.ca_save(p_log uuid, p_status text, p_rev int, p_ex uuid, p_extra jsonb) returns text
language plpgsql security definer as $$
declare
  v jsonb;
begin
  v := public.save_workout_log(tests.ca_doc(p_log, p_status, p_rev, p_ex, p_extra));
  return (v ->> 'applied') || ',' || coalesce((select l.status::text from public.workout_logs l where l.id = p_log), 'none') || ','
    || (select count(*) from public.client_added_workouts a where a.log_id = p_log);
exception when others then
  return 'raised ' || sqlstate;
end;
$$;
create function tests.ca_link(p_id uuid) returns jsonb language sql as $$
  select jsonb_build_object('addedWorkoutId', p_id);
$$;
grant execute on all functions in schema tests to anon, authenticated;

-- ---------- Structure and grants ----------
select ok((select relrowsecurity from pg_class where oid = 'public.client_added_workouts'::regclass), 'RLS is on');
select policies_are('public', 'client_added_workouts', array['client_added_workouts_select', 'coach_two_step'], 'one read policy, one two-step policy');
select is((select permissive from pg_policies where tablename = 'client_added_workouts' and policyname = 'coach_two_step'),
  'RESTRICTIVE', 'the two-step policy is restrictive');
select table_privs_are('public', 'client_added_workouts', 'authenticated', array['SELECT'], 'signed-in users only read');
select table_privs_are('public', 'client_added_workouts', 'anon', array[]::text[], 'anon has nothing');
select ok(not has_function_privilege(r, f, 'execute'), r || ' can''t run ' || f)
from unnest(array['anon', 'service_role']) r,
  unnest(array['public.add_workout_to_rest_day(uuid,date,text,uuid,text)', 'public.remove_added_workout(uuid)',
    'public.move_added_workout(uuid,date)', 'public.added_day_over(uuid,uuid,date)']) f;
select ok(not has_function_privilege('authenticated', f, 'execute'), 'signed-in users can''t run ' || f)
from unnest(array['private.link_added_workout(uuid,uuid,jsonb)', 'private.unlink_added_workout()',
  'private.save_workout_log_as(jsonb,uuid,uuid)']) f;
select is((select count(*)::int from pg_proc p where p.oid in ('public.add_workout_to_rest_day(uuid,date,text,uuid,text)'::regprocedure,
    'public.remove_added_workout(uuid)'::regprocedure, 'public.move_added_workout(uuid,date)'::regprocedure,
    'public.added_day_over(uuid,uuid,date)'::regprocedure, 'private.link_added_workout(uuid,uuid,jsonb)'::regprocedure,
    'private.unlink_added_workout()'::regprocedure, 'private.save_workout_log_as(jsonb,uuid,uuid)'::regprocedure,
    'public.swap_workout_days(date,date)'::regprocedure)
  and p.prosecdef and p.proconfig = array['search_path=""']), 8, 'all eight are definer with an empty search_path');
select is((select count(*)::int from regexp_matches(pg_get_functiondef('public.swap_workout_days(date,date)'::regprocedure),
  'set_config\(''caltracker\.client_day_swap''', 'g')), 2, 'swap_workout_days keeps both client_day_swap lines');
select ok(pg_get_functiondef('public.add_workout_to_rest_day(uuid,date,text,uuid,text)'::regprocedure)
  like '%pg_advisory_xact_lock(hashtext(''swap_workout_days:'' || v_uid::text))%', 'an add takes the same lock as a day trade');

-- ---------- 1. Adding ----------
select gen_random_uuid() as a_blank \gset
select gen_random_uuid() as a_past \gset
select gen_random_uuid() as a_coach \gset
select tests.act_as(:'john');
select is(tests.ca_add(:'a_blank', :'today'::date + 1, 'blank', null, '  My arms  '), 'ok', 'tomorrow, my own');
select is(tests.ca_add(:'a_past', :'today'::date + 2, 'past', :'log_john', 'Ignored'), 'ok', 'a finished session of his');
select is(tests.ca_add(:'a_coach', :'today'::date + 28, 'coach', :'w_21', 'Ignored'), 'ok', 'a coach workout from 21 days ago, on day 28');
select results_eq(format('select id, day, source_kind, source_id, name, log_id from public.client_added_workouts order by day'),
  format($$values (%L::uuid, %L::date, 'blank'::text, null::uuid, 'My arms'::text, null::uuid),
    (%L, %L, 'past', %L, 'Leg day', null), (%L, %L, 'coach', %L, 'Old legs', null)$$,
    :'a_blank', :'today'::date + 1, :'a_past', :'today'::date + 2, :'log_john', :'a_coach', :'today'::date + 28, :'w_21'),
  'stored as asked, named by the server (a blank: trimmed)');
select is((select count(*)::int from public.workouts where scheduled_on in (:'today'::date + 1, :'today'::date + 2)), 0,
  'and nothing was planned in workouts');

-- Same id twice: one row. Anything else with it: refused.
select is(tests.ca_add(:'a_past', :'today'::date + 2, 'past', :'log_john'), 'ok', 'the same add again is a retry');
select is((select count(*)::int from public.client_added_workouts), 3, 'and adds no row');
select is(tests.ca_add(:'a_past', :'today'::date + 3, 'past', :'log_john'), '23505', 'the id with another day is refused');
select is(tests.ca_add(:'a_past', :'today'::date + 2, 'coach', :'w_21'), '23505', 'the id with another source is refused');
select is(tests.ca_add(gen_random_uuid(), :'today'::date + 2), '22023 not_empty', 'a second id for the same day is refused');

-- Refusals.
select is(tests.ca_add(gen_random_uuid(), :'today'::date), '22023 day', 'today is refused');
select is(tests.ca_add(gen_random_uuid(), :'today'::date - 1), '22023 day', 'a past day is refused');
select is(tests.ca_add(gen_random_uuid(), :'today'::date + 29), '22023 day', 'day 29 is refused');
select is(tests.ca_add(gen_random_uuid(), null), '22023 day', 'no day is refused');
select is(tests.ca_add(gen_random_uuid(), 'infinity'), '22023 day', 'an endless day is refused');
select is(tests.ca_add(null, :'today'::date + 3), '22004', 'no id is refused');
select is(tests.ca_add(gen_random_uuid(), :'today'::date + 5), '22023 not_empty', 'a day with a planned workout is refused');
select is(tests.ca_add(gen_random_uuid(), :'today'::date + 3, 'coach', :'lib'), '42501 source', 'a library workout is refused');
select is(tests.ca_add(gen_random_uuid(), :'today'::date + 3, 'coach', :'w_mia'), '42501 source', 'another client''s workout is refused');
select is(tests.ca_add(gen_random_uuid(), :'today'::date + 3, 'past', :'log_mia'), '42501 source', 'another client''s session is refused');
select is(tests.ca_add(gen_random_uuid(), :'today'::date + 3, 'past', :'log_ben'), '42501 source', 'another workspace''s session is refused');
select is(tests.ca_add(gen_random_uuid(), :'today'::date + 3, 'past', gen_random_uuid()), '42501 source', 'an unknown id gets the same answer');
select is(tests.ca_add(gen_random_uuid(), :'today'::date + 3, 'past', :'log_open'), '42501 source', 'an unfinished session is refused');
select is(tests.ca_add(gen_random_uuid(), :'today'::date + 3, 'coach', :'item'), '42501 source', 'an Any time workout is refused');
select is(tests.ca_add(gen_random_uuid(), :'today'::date + 3, 'coach', :'w_plan'), '42501 source', 'a future planned workout is refused');
select is(tests.ca_add(gen_random_uuid(), :'today'::date + 3, 'coach', :'w_22'), '42501 source', 'a workout from 22 days ago is refused');
select is(tests.ca_add(gen_random_uuid(), :'today'::date + 3, 'coach', :'log_john'), '42501 source', 'a session given as a workout is refused');
select is(tests.ca_add(gen_random_uuid(), :'today'::date + 3, 'alternate', :'w_21'), '22023 source', 'an unknown kind is refused');
select is(tests.ca_add(gen_random_uuid(), :'today'::date + 3, null, null), '22023 source', 'no kind is refused');
select is(tests.ca_add(gen_random_uuid(), :'today'::date + 3, 'past', null), '22023 source', 'a past one without a source is refused');
select is(tests.ca_add(gen_random_uuid(), :'today'::date + 3, 'blank', :'w_21'), '22023 source', 'a blank with a source is refused');
select is(tests.ca_add(gen_random_uuid(), :'today'::date + 3, 'blank', null, '   '), '22023 name', 'a blank without a name is refused');
select is(tests.ca_add(gen_random_uuid(), :'today'::date + 3, 'blank', null, null), '22023 name', 'a null name is refused');
select is(tests.ca_add(gen_random_uuid(), :'today'::date + 3, 'blank', null, repeat('x', 101)), '22023 name', '101 characters are refused');
select is((select count(*)::int from public.client_added_workouts), 3, 'none of the refusals stored anything');

-- Direct writes, client and coach.
select is(tests.ca_err(format($$insert into public.client_added_workouts (id, workspace_id, client_id, day, source_kind, name)
  values (gen_random_uuid(), %L, %L, %L, 'blank', 'X')$$, :'ws_a', :'john', :'today'::date + 9)), '42501', 'a client can''t insert directly');
select is(tests.ca_err($$update public.client_added_workouts set name = 'X'$$), '42501', 'a client can''t update directly');
select is(tests.ca_err($$delete from public.client_added_workouts$$), '42501', 'a client can''t delete directly');
select tests.act_as(:'coach_a');
select is(tests.ca_err(format($$insert into public.client_added_workouts (id, workspace_id, client_id, day, source_kind, name)
  values (gen_random_uuid(), %L, %L, %L, 'blank', 'X')$$, :'ws_a', :'john', :'today'::date + 9)), '42501', 'a coach can''t insert directly');
select is(tests.ca_err($$update public.client_added_workouts set name = 'X'$$), '42501', 'a coach can''t update directly');
select is(tests.ca_err($$delete from public.client_added_workouts$$), '42501', 'a coach can''t delete directly');

-- ---------- 2. Who can read, add, move, remove, ask ----------
select is((select count(*)::int from public.client_added_workouts), 3, 'the coach reads all three');
select is(tests.ca_add(gen_random_uuid(), :'today'::date + 3), '42501', 'a coach can''t add');
select is(public.added_day_over(:'john', :'ws_a', :'today'::date + 5), false, 'the coach gets an answer about a day');

select tests.act_as(:'mia');
select is((select count(*)::int from public.client_added_workouts), 0, 'another client reads nothing');
select is(tests.ca_add(:'a_blank', :'today'::date + 1), '23505', 'and can''t take his id');
select is(tests.ca_remove(:'a_blank'), '42501', 'or remove his');
select is(tests.ca_move(:'a_blank', :'today'::date + 9), '42501', 'or move his');
select is(public.added_day_over(:'john', :'ws_a', :'today'::date + 5), true, 'or learn about his day');

select tests.act_as(:'coach_b');
select is((select count(*)::int from public.client_added_workouts), 0, 'another workspace''s coach reads nothing');
select is(tests.ca_add(gen_random_uuid(), :'today'::date + 3), '42501', 'can''t add');
select is(tests.ca_remove(:'a_blank'), '42501', 'can''t remove');
select is(tests.ca_move(:'a_blank', :'today'::date + 9), '42501', 'can''t move');
select is(public.added_day_over(:'john', :'ws_a', :'today'::date + 5), true, 'learns nothing about his day');
select is(public.added_day_over(:'john', :'ws_b', :'today'::date + 5), true, 'also not by naming their own workspace');

select tests.act_as_anon();
select is(tests.ca_err('select count(*) from public.client_added_workouts'), '42501', 'anon can''t read');
select is(tests.ca_add(gen_random_uuid(), :'today'::date + 3), '42501', 'anon can''t add');
select is(tests.ca_remove(:'a_blank'), '42501', 'anon can''t remove');
select is(tests.ca_move(:'a_blank', :'today'::date + 9), '42501', 'anon can''t move');
select is(tests.ca_err(format('select public.added_day_over(%L, %L, %L)', :'john', :'ws_a', :'today')), '42501', 'anon can''t ask');

-- A former client; and what comes back when they rejoin.
reset role;
select tests.ca_seed(:'ws_a', :'gone', :'today'::date + 3) as g_future \gset
select tests.ca_seed(:'ws_a', :'gone', :'today'::date - 1) as g_old \gset
delete from public.workspace_members where workspace_id = :'ws_a' and user_id = :'gone';
select tests.act_as(:'gone');
select is((select count(*)::int from public.client_added_workouts), 0, 'a former client reads nothing');
select is(tests.ca_add(gen_random_uuid(), :'today'::date + 4), '42501', 'can''t add');
select is(tests.ca_remove(:'g_future'), '42501', 'can''t remove');
select is(tests.ca_move(:'g_future', :'today'::date + 9), '42501', 'can''t move');
select is(public.added_day_over(:'gone', :'ws_a', :'today'::date + 3), true, 'gets no answer about a day');
select tests.act_as(:'coach_a');
select is(tests.ca_sees(:'g_future'), 0, 'their old coach doesn''t read it');
select is(tests.ca_remove(:'g_future'), '42501', 'or remove it');
select is(tests.ca_move(:'g_future', :'today'::date + 9), '42501', 'or move it');
reset role;
select tests.add_client(:'ws_a', :'gone');
select tests.act_as(:'gone');
select results_eq('select id from public.client_added_workouts', format('values (%L::uuid)', :'g_future'),
  'rejoined: only the day that is not over is back');

-- A coach session without the second step reads nothing and can do nothing.
reset role;
select coach_db_two_step as two_step from public.app_config limit 1 \gset
update public.app_config set coach_db_two_step = true;
select gen_random_uuid() as unvouched \gset
select tests.act_as_session(:'coach_a', :'unvouched', 'aal1');
select is((select count(*)::int from public.client_added_workouts), 0, 'a coach without the second step reads nothing');
select is(tests.ca_move(:'a_blank', :'today'::date + 9), '42501', 'and can''t move');
select is(tests.ca_remove(:'a_blank'), '42501', 'or remove');
reset role;
update public.app_config set coach_db_two_step = :'two_step';

-- ---------- 3. The switch, the limits, a paused client ----------
update public.client_settings set allow_workout_swap = false where user_id = :'john';
select tests.act_as(:'john');
select is(tests.ca_add(gen_random_uuid(), :'today'::date + 3), '42501 swap_off', 'swapping off: no new adds');
select is(tests.ca_sees(:'a_blank'), 1, 'what was added stays');
select is(tests.ca_add(:'a_blank', :'today'::date + 1), 'ok', 'a retry of an add already made still answers');
select is(tests.ca_trade(:'today'::date + 1, :'today'::date + 3), '42501', 'and its day can''t be traded');
reset role;
delete from public.client_settings where user_id = :'john';
select tests.act_as(:'john');
select is(tests.ca_add(gen_random_uuid(), :'today'::date + 3), '42501 swap_off', 'no settings row at all: refused');
reset role;
insert into public.client_settings (workspace_id, user_id, allow_workout_swap) values (:'ws_a', :'john', true);

-- Pat: 13 waiting, one gone and one started don't make 14; the 14th does.
select count(tests.ca_seed(:'ws_a', :'pat', :'today'::date + d)) as n from generate_series(1, 13) d \gset
select tests.ca_seed(:'ws_a', :'pat', :'today'::date - 1) as p_over \gset
select tests.ca_seed(:'ws_a', :'pat', :'today'::date) as p_started \gset
update public.client_added_workouts set log_id = gen_random_uuid() where id = :'p_started';
select gen_random_uuid() as p14 \gset
select tests.act_as(:'pat');
select is(tests.ca_add(:'p14', :'today'::date + 14), 'ok', 'the 14th waiting one is fine');
select is(tests.ca_add(gen_random_uuid(), :'today'::date + 15), '54000 limit', 'the 15th is refused');
select is(tests.ca_remove(:'p14'), 'ok', 'after removing one');
select is(tests.ca_add(gen_random_uuid(), :'today'::date + 15), 'ok', 'there is room again');
reset role;
delete from public.client_added_workouts where client_id = :'pat';
insert into public.client_added_workouts (id, workspace_id, client_id, day, source_kind, name, removed_at)
select gen_random_uuid(), :'ws_a', :'pat', :'today'::date + 1, 'blank', 'Removed', now() from generate_series(1, 39);
insert into public.client_added_workouts (id, workspace_id, client_id, day, source_kind, name, removed_at, created_at)
values (gen_random_uuid(), :'ws_a', :'pat', :'today'::date + 1, 'blank', 'Yesterday', now(), now() - interval '25 hours');
select tests.act_as(:'pat');
select is(tests.ca_add(gen_random_uuid(), :'today'::date + 1), 'ok', 'the 40th in 24 hours is fine (removed ones count, older ones don''t)');
select is(tests.ca_add(gen_random_uuid(), :'today'::date + 2), '54000 limit', 'the 41st is refused');

-- Paused.
reset role;
create temp table ca_config as select billing_enforced, billing_lock_min_build, ios_min_build from public.app_config;
update public.app_config set billing_enforced = true, billing_lock_min_build = 25, ios_min_build = 25;
insert into public.paused_clients (workspace_id, user_id) values (:'ws_a', :'john') on conflict do nothing;
select tests.act_as(:'john');
select is(tests.ca_add(gen_random_uuid(), :'today'::date + 3), 'PT429 client_paused', 'a paused client can''t add');
select is(tests.ca_remove(:'a_blank'), 'PT429 client_paused', 'or remove');
select is(tests.ca_trade(:'today'::date + 1, :'today'::date + 3), 'PT429 client_paused', 'or trade a day with only an added one');
select is((select count(*)::int from public.client_added_workouts), 0, 'and reads nothing, without an error');
select tests.act_as(:'coach_a');
select is(tests.ca_move(:'a_blank', :'today'::date + 3), 'PT429 client_paused', 'the coach can''t move a paused client''s');
select is(tests.ca_remove(:'a_blank'), 'PT429 client_paused', 'or remove it');
select is(tests.ca_sees(:'a_blank'), 1, 'but still sees it');
reset role;
delete from public.paused_clients where workspace_id = :'ws_a' and user_id = :'john';
update public.app_config a set billing_enforced = c.billing_enforced, billing_lock_min_build = c.billing_lock_min_build,
  ios_min_build = c.ios_min_build from ca_config c;

-- ---------- 4. Remove and move ----------
select gen_random_uuid() as r1 \gset
select tests.act_as(:'john');
select is(tests.ca_add(:'r1', :'today'::date + 3), 'ok', 'John adds one more');
select is(tests.ca_remove(:'r1'), 'ok', 'and removes it (Undo)');
select is(tests.ca_sees(:'r1'), 0, 'it is off his calendar');
select ok((select r.removed_at is not null and r.removed_by = :'john' from tests.ca_row(:'r1') r), 'kept, with who and when');
select is(tests.ca_remove(:'r1'), 'ok', 'removing it again does nothing');
select is(tests.ca_add(:'r1', :'today'::date + 3), '55000 removed', 'its id can''t be added again');
select is(tests.ca_remove(gen_random_uuid()), '42501', 'an unknown id is refused');
select is(tests.ca_remove(null), '42501', 'so is none');
select is(tests.ca_move(:'a_blank', :'today'::date + 3), '42501', 'a client can''t use the coach''s move');

select tests.act_as(:'coach_a');
select is(tests.ca_move(:'a_blank', :'today'::date + 5), 'ok', 'the coach moves it onto a day with a planned workout');
select is((select row(r.day, r.client_id, r.removed_at)::text from tests.ca_row(:'a_blank') r),
  row(:'today'::date + 5, :'john'::uuid, null::timestamptz)::text, 'it moved and is still his');
select is(tests.ca_move(:'a_blank', :'today'), 'ok', 'today is allowed');
select is(tests.ca_move(:'a_blank', :'today'::date - 1), '22023 day', 'a past day is not');
select is(tests.ca_move(:'a_blank', null), '22023 day', 'nor no day');
select is(tests.ca_move(:'a_blank', 'infinity'), '22023 day', 'nor an endless one');
select is(tests.ca_move(:'r1', :'today'::date + 6), '55000 removed', 'a removed one can''t be moved');
select is(tests.ca_move(gen_random_uuid(), :'today'::date + 6), '42501', 'an unknown one neither');
select is(tests.ca_remove(:'a_coach'), 'ok', 'the coach removes one');
select is((select r.removed_by from tests.ca_row(:'a_coach') r), :'coach_a'::uuid, 'recorded as the coach');
reset role;
select tests.ca_seed(:'ws_a', :'john', :'today'::date - 1) as j_over \gset
select tests.act_as(:'coach_a');
select is(tests.ca_move(:'j_over', :'today'::date + 6), '22023 day', 'one whose day is over can''t be moved back into view');

-- ---------- 5. Gone the next day ----------
reset role;
select tests.ca_seed(:'ws_a', :'mia', :'today_la'::date) as m_today \gset
select tests.ca_seed(:'ws_a', :'mia', :'today_la'::date - 1) as m_over \gset
select tests.ca_seed(:'ws_a', :'mia', :'today_la'::date - 3) as m_started \gset
update public.client_added_workouts set log_id = gen_random_uuid() where id = :'m_started';
select tests.act_as(:'john');
select is(tests.ca_sees(:'a_blank'), 1, 'Kolkata: readable all of its day');
select is(tests.ca_sees(:'j_over'), 0, 'Kolkata: unreadable the day after');
select tests.act_as(:'mia');
select is(tests.ca_sees(:'m_today'), 1, 'Los Angeles: readable all of its day');
select is(tests.ca_sees(:'m_over'), 0, 'Los Angeles: unreadable the day after');
select is(tests.ca_sees(:'m_started'), 1, 'a started one stays readable');
select tests.act_as(:'coach_a');
select is(tests.ca_sees(:'a_blank') + tests.ca_sees(:'m_today') + tests.ca_sees(:'m_started'), 3, 'the coach: the same, by each client''s day');
select is(tests.ca_sees(:'j_over') + tests.ca_sees(:'m_over'), 0, 'the coach: neither of the ones that are over');
reset role;
select is((select count(*)::int from public.client_added_workouts where id in (:'j_over', :'m_over') and removed_at is null), 2, 'both are still in the table');

-- Either side of midnight, whatever time this runs: one zone where it is 0:xx now, and the next one west, 23:xx.
select extract(hour from now() at time zone 'UTC')::int as h \gset
select case when :h <= 11 then 'Etc/GMT+' || :h else 'Etc/GMT-' || (24 - :h) end as zone_after,
  case when :h <= 11 then 'Etc/GMT+' || (:h + 1) when :h = 23 then 'Etc/GMT' else 'Etc/GMT-' || (23 - :h) end as zone_before \gset
select (now() at time zone :'zone_after')::date as new_day \gset
select is(array[extract(hour from now() at time zone :'zone_after')::int, extract(hour from now() at time zone :'zone_before')::int,
  :'new_day'::date - (now() at time zone :'zone_before')::date], array[0, 23, 1], 'the two zones are either side of midnight');
select tests.ca_seed(:'ws_a', :'mia', :'new_day'::date - 1) as m_midnight \gset
update public.profiles set time_zone = :'zone_before' where id = :'mia';
select tests.act_as(:'mia');
select is(tests.ca_sees(:'m_midnight'), 1, '23:xx on its day: readable');
reset role;
update public.profiles set time_zone = :'zone_after' where id = :'mia';
select tests.act_as(:'mia');
select is(tests.ca_sees(:'m_midnight'), 0, '0:xx the day after: gone');
reset role;
update public.profiles set time_zone = 'America/Los_Angeles' where id = :'mia';

-- No known time zone: never hidden early (client_today would say UTC + 1 day).
select is(public.client_zone(:'zoe', :'ws_c'), null, 'Zoe''s zone is unknown');
select tests.ca_seed(:'ws_c', :'zoe', :'today_utc'::date - 1) as z_1 \gset
select tests.ca_seed(:'ws_c', :'zoe', :'today_utc'::date - 2) as z_2 \gset
select tests.ca_seed(:'ws_c', :'zoe', :'today_utc'::date) as z_0 \gset
select tests.act_as(:'zoe');
select is(array[tests.ca_sees(:'z_0'), tests.ca_sees(:'z_1'), tests.ca_sees(:'z_2')], array[1, 1, 0],
  'today and yesterday in UTC are readable, the day before is not');
select is(public.added_day_over(:'zoe', :'ws_c', null), true, 'no day counts as over');

-- ---------- 6. The link to the session ----------
-- One session at a time per client: the open one from the start is out of the way.
reset role;
update public.workout_logs set status = 'discarded' where id = :'log_open';
select gen_random_uuid() as l_ok \gset
select gen_random_uuid() as l_bad \gset
select gen_random_uuid() as l2 \gset
select tests.act_as(:'john');
select is(tests.ca_save(:'l_ok', 'in_progress', 1, :'ex', tests.ca_link(:'a_blank')), 'true,in_progress,1', 'the first save links the session');
select is((select log_id from public.client_added_workouts where id = :'a_blank'), :'l_ok'::uuid, 'the added workout names its session');
select ok((select workout_id is null and any_time_workout_id is null from public.workout_logs where id = :'l_ok'), 'an ordinary client-added log');
select is(tests.ca_save(:'l_ok', 'in_progress', 2, :'ex', tests.ca_link(:'a_blank')), 'true,in_progress,1', 'later saves keep it');
select is(tests.ca_save(:'l_ok', 'in_progress', 3, :'ex', '{}'), 'true,in_progress,1', 'also one without the key');
select is(tests.ca_save(:'l_ok', 'in_progress', 4, :'ex', tests.ca_link(:'a_past')), 'true,in_progress,1', 'a session is linked to one added workout only');
select is((select log_id from public.client_added_workouts where id = :'a_past'), null, 'the second one still waits');
select is(tests.ca_save(:'l2', 'completed', 1, :'ex', tests.ca_link(:'a_blank')), 'true,completed,0', 'a second session of it saves, unlinked');
select is((select log_id from public.client_added_workouts where id = :'a_blank'), :'l_ok'::uuid, 'the first one keeps the link');
select is(tests.ca_remove(:'a_blank'), '22023 started', 'a started one can''t be removed');
select tests.act_as(:'coach_a');
select is(tests.ca_remove(:'a_blank'), '22023 started', 'nor by the coach');
select is(tests.ca_move(:'a_blank', :'today'::date + 6), '22023 started', 'nor moved');

-- Whatever the id is, the save goes through, unlinked.
reset role;
select tests.ca_seed(:'ws_a', :'mia', :'today_la'::date + 2) as m_other \gset
create temp table ca_bad (n int, label text, extra jsonb);
insert into ca_bad values
  (1, 'not a uuid', '{"addedWorkoutId": "nonsense"}'), (2, 'an empty text', '{"addedWorkoutId": ""}'),
  (3, 'null', '{"addedWorkoutId": null}'), (4, 'a number', '{"addedWorkoutId": 12}'),
  (5, 'true', '{"addedWorkoutId": true}'), (6, 'an object', '{"addedWorkoutId": {"id": 1}}'),
  (7, 'a list', '{"addedWorkoutId": ["a"]}'), (8, 'a uuid with a line after it', jsonb_build_object('addedWorkoutId', :'a_past' || E'\n')),
  (9, 'a very long text', jsonb_build_object('addedWorkoutId', repeat('a', 100000))),
  (10, 'an unknown id', tests.ca_link(gen_random_uuid())), (11, 'a removed one', tests.ca_link(:'r1')),
  (12, 'another client''s', tests.ca_link(:'m_other')), (13, 'another workspace''s', tests.ca_link(:'z_0')),
  (14, 'a workout''s id', tests.ca_link(:'w_21'));
grant select on ca_bad to authenticated;
select tests.act_as(:'john');
select is(tests.ca_save(gen_random_uuid(), 'completed', 1, :'ex', extra), 'true,completed,0', 'saved, unlinked: ' || label) from ca_bad order by n;
select is((select r.log_id from tests.ca_row(:'m_other') r), null, 'Mia''s row is untouched');
-- Even if the link itself fails for a reason nobody foresaw.
reset role;
create function tests.ca_break() returns trigger language plpgsql as $$ begin raise exception 'test: broken'; end; $$;
create trigger ca_break before update on public.client_added_workouts for each row execute function tests.ca_break();
select tests.act_as(:'john');
select is(tests.ca_save(:'l_bad', 'completed', 1, :'ex', tests.ca_link(:'a_past')), 'true,completed,0', 'saved even when the link step fails');
reset role;
drop trigger ca_break on public.client_added_workouts;

-- A coach's save never links.
select gen_random_uuid() as l_coach \gset
select tests.act_as(:'coach_a');
select lives_ok(format('select public.coach_save_workout_log(%L, %L::jsonb)', :'john', tests.ca_doc(:'l_coach', 'completed', 1, :'ex', tests.ca_link(:'a_past'))),
  'a coach''s save with the key goes through');
select is((select r.log_id from tests.ca_row(:'a_past') r), null, 'and links nothing');

-- Discarded: it waits again. Discarded after its day: gone.
select tests.act_as(:'john');
select is(tests.ca_save(:'l_ok', 'discarded', 5, :'ex', tests.ca_link(:'a_blank')), 'true,discarded,0', 'discarding gives it back');
select is(tests.ca_sees(:'a_blank'), 1, 'it waits again on its day');
select gen_random_uuid() as l3 \gset
select is(tests.ca_save(:'l3', 'completed', 1, :'ex', tests.ca_link(:'a_blank')), 'true,completed,1', 'and can be started again');
reset role;
select tests.create_log(:'ws_a', :'john', null, 'in_progress') as l_stale \gset
delete from public.log_sets where log_id = :'l_stale';
update public.workout_logs set last_activity_at = now() - interval '4 hours' where id = :'l_stale';
update public.client_added_workouts set log_id = :'l_stale' where id = :'j_over';
select tests.act_as(:'john');
select is(tests.ca_sees(:'j_over'), 1, 'started on a day now over: readable');
reset role;
select lives_ok('select public.auto_finish_stale_logs()', 'the hourly job runs');
select is((select l.status::text || ':' || coalesce(a.log_id::text, 'none') from public.workout_logs l, public.client_added_workouts a
  where l.id = :'l_stale' and a.id = :'j_over'), 'discarded:none', 'it discards an empty session and clears the link');
select tests.act_as(:'john');
select is(tests.ca_sees(:'j_over'), 0, 'which is then gone, its day being over');

-- ---------- 7. Deletions ----------
reset role;
select lives_ok(format('delete from auth.users where id = %L', :'coach_a'), 'deleting the account of a coach who removed one works');
select is((select row(r.removed_by, r.removed_at is not null)::text from tests.ca_row(:'a_coach') r), '(,t)', 'it stays removed, their id cleared');
select lives_ok(format('delete from auth.users where id = %L', :'john'), 'deleting a client''s account works');
select is((select count(*)::int from public.client_added_workouts where client_id = :'john'), 0, 'and takes theirs along');
select lives_ok(format('delete from public.workspaces where id = %L', :'ws_a'), 'deleting the workspace works');
select is((select count(*)::int from public.client_added_workouts where workspace_id = :'ws_a'), 0, 'and takes the rest');
select is((select count(*)::int from public.client_added_workouts where workspace_id = :'ws_c'), 3, 'another workspace''s stay');

-- ---------- 8. Nothing that reads planned workouts sees it ----------
-- Ben: missed-session and quiet-week nudges on, a stretch with no workouts. Every answer is taken without added
-- workouts, with unstarted ones (past, today and coming), and, to show the answers do react, with a planned workout.
select '2027-01-12 09:05+00'::timestamptz as t1 \gset
select set_config('request.jwt.claims', '', true);
update public.profiles set time_zone = 'Europe/London' where id in (:'ben', :'coach_b');
insert into public.automation_settings (workspace_id, client_id, key, enabled, params) values
  (:'ws_b', :'ben', 'missed_session', true, '{"push": true}'), (:'ws_b', :'ben', 'quiet_week', true, '{"push": true}');
insert into public.notification_prefs (user_id) values (:'ben') on conflict do nothing;
create function tests.ca_answers(p_ws uuid, p_client uuid, p_coach uuid, p_t timestamptz) returns jsonb language plpgsql as $$
declare
  v jsonb := '{}';
  v_day date := (now() at time zone 'Europe/London')::date;
begin
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  v := v || jsonb_build_object('insights', public.insights_inputs(p_ws, array[p_client], v_day - 60, v_day));
  v := v || jsonb_build_object('reminders', (select coalesce(jsonb_agg(to_jsonb(c)), '[]') from public.push_reminder_candidates() c where c.user_id = p_client));
  perform set_config('request.jwt.claims', '', true);
  v := v || jsonb_build_object('tick', private.automation_tick(p_t));
  v := v || jsonb_build_object('runs', (select coalesce(jsonb_agg(jsonb_build_array(r.key, r.status, r.body) order by r.key), '[]')
    from public.automation_runs r where r.client_id = p_client));
  perform tests.act_as(p_coach);
  v := v || jsonb_build_object('overview', (select jsonb_agg(to_jsonb(o)) from public.coach_home_overview(p_ws, v_day - 30, v_day + 30, 'Europe/London') o));
  reset role;
  return v;
end;
$$;
savepoint readers;
select tests.ca_answers(:'ws_b', :'ben', :'coach_b', :'t1') as without_added \gset
rollback to savepoint readers;
select count(tests.ca_seed(:'ws_b', :'ben', d)) as n from unnest(array['2027-01-11', '2027-01-12', '2027-01-13',
  current_date - 3, current_date - 1, current_date, current_date + 1, current_date + 2]::date[]) d \gset
select tests.ca_answers(:'ws_b', :'ben', :'coach_b', :'t1') as with_added \gset
rollback to savepoint readers;
select count(tests.create_workout(:'ws_b', 'Planned', :'ben', d, :'ex')) as n
from unnest(array['2027-01-11', current_date - 3, (now() at time zone 'Europe/London')::date]::date[]) d \gset
select tests.ca_answers(:'ws_b', :'ben', :'coach_b', :'t1') as with_planned \gset
rollback to savepoint readers;
select is(:'with_added'::jsonb -> k, :'without_added'::jsonb -> k, label || ': the same with added workouts')
from (values ('tick', 'automation_tick'), ('runs', 'the nudges it wrote'), ('reminders', 'push_reminder_candidates'),
  ('overview', 'coach_home_overview'), ('insights', 'insights_inputs')) t(k, label);
select isnt(:'with_planned'::jsonb -> k, :'without_added'::jsonb -> k, label || ': a planned workout does change it')
from (values ('runs', 'the nudges'), ('reminders', 'push_reminder_candidates'), ('overview', 'coach_home_overview'),
  ('insights', 'insights_inputs')) t(k, label);

-- ---------- A client with sessions in two workspaces ----------
-- Nobody is a client of two at once (one_workspace_per_client, core_rls.test.sql). Ben trained in A before he joined B:
-- his own old session there is refused, his session here is not.
reset role;
select tests.create_log(:'ws_a', :'ben', null, 'completed') as log_ben_a \gset
select tests.act_as(:'ben');
select is(tests.ca_add(gen_random_uuid(), :'today'::date + 3, 'past', :'log_ben_a'), '42501 source',
  'his own session in the other workspace is refused');
select is(tests.ca_add(gen_random_uuid(), :'today'::date + 3, 'past', :'log_ben'), 'ok', 'his session in this one is fine');
reset role;
select is((select array_agg(distinct workspace_id) from public.client_added_workouts where client_id = :'ben'),
  array[:'ws_b'::uuid], 'and nothing was added in the other workspace');

select * from finish();
rollback;
