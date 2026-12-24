begin;
select plan(41);

-- Exercise picks for an in-person assessment with no client yet (migration
-- 20261224020000_assessment_picks_without_client.sql): the workspace's coaches can save, read and delete them;
-- another workspace's coach, a client and anon can do neither. Once linked, today's current-client rule applies (a
-- removed client's stay read-only); Add to client and Undo keep the picks, since they hang off the assessment.
-- Fixtures (as postgres): workspace A (coach A, clients a1 and a2), workspace B (coach B, client b1).
select tests.create_user('apn-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('apn-a1@t.local', 'Vera Kim') as a1 \gset
select tests.create_user('apn-a2@t.local', 'Remi Tate') as a2 \gset
select tests.create_user('apn-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('apn-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('APN Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('APN Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_b', :'b1');
select tests.create_exercise(:'ws_a', 'APN A Own', 'reps') as a_own \gset
select tests.create_exercise(:'ws_b', 'APN B Own', 'reps') as b_own \gset
select tests.create_exercise(null, 'APN Builtin Walk', 'reps') as builtin \gset

create function pg_temp.as_owner() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', '', true);
end;
$$;

-- Runs one whole in-person Initial (no client) as the signed-in coach and returns its id.
create function pg_temp.run_in_person(ws uuid, name text) returns uuid language plpgsql as $$
declare
  v_id uuid;
  v_test uuid;
begin
  v_id := public.start_in_person_assessment(ws, name, current_date, 'normal', 'flat', '', array['overhead_squat']);
  select id into v_test from public.assessment_tests where assessment_id = v_id;
  perform public.save_assessment_test(v_test, 'done', '[{"checkpoint_id":"ohs.knee_valgus","side":"L","severity":"severe"}]',
    '[]', '{}', false, false, '', '', 50::smallint);
  perform public.finish_assessment(v_id, jsonb_build_array(jsonb_build_object('test_id', v_test, 'score', 50)), 50::smallint);
  return v_id;
end;
$$;

-- Picks as the caller sees them, "muscle:status:exercise" in order.
create function pg_temp.picks(p uuid) returns text language sql as $$
  select coalesce(string_agg(muscle_id || ':' || status || ':' || exercise_id, ',' order by position), '')
  from public.assessment_exercise_picks where assessment_id = p;
$$;

select tests.act_as(:'coach_a');
select pg_temp.run_in_person(:'ws_a', 'Vera Kim') as ip \gset
select public.start_in_person_assessment(:'ws_a', 'Dani Draft', current_date, null, null, '', array['push_up']) as ip_draft \gset
select is((select client_id from public.assessments where id = :'ip'), null::uuid, 'the assessment has no client');

-- ---------- Own-workspace coach: save, read, delete ----------
select lives_ok(format($$select public.save_assessment_picks(%L,
    '[{"muscle_id":"calves","status":"over","exercise_id":"%s"},{"muscle_id":"glute_medius","status":"under","exercise_id":"%s"}]')$$,
    :'ip', :'builtin', :'a_own'),
  'coach A saves picks for a finished assessment with no client');
select is((select count(*)::int from public.assessment_exercise_picks where assessment_id = :'ip'), 2, 'coach A reads them');
select results_eq(format($$select muscle_id, exercise_id, position::int from public.assessment_exercise_picks
    where assessment_id = %L order by position$$, :'ip'),
  format($$values ('calves'::text, %L::uuid, 0), ('glute_medius'::text, %L::uuid, 1)$$, :'builtin', :'a_own'),
  'in the order saved');
select lives_ok(format($$select public.save_assessment_picks(%L, '[{"muscle_id":"calves","status":"over","exercise_id":"%s"}]')$$,
    :'ip_draft', :'builtin'),
  'and for a draft with no client');
select lives_ok(format($$insert into public.assessment_exercise_picks (assessment_id, workspace_id, muscle_id, status, exercise_id, position)
    values (%L, %L, 'quads', 'under', %L, 2)$$, :'ip', :'ws_a', :'builtin'),
  'coach A adds one pick directly');
select lives_ok(format($$delete from public.assessment_exercise_picks where assessment_id = %L and muscle_id = 'quads'$$, :'ip'),
  'and deletes it');
select is((select count(*)::int from public.assessment_exercise_picks where assessment_id = :'ip'), 2, 'it is gone');
select throws_ok(format($$select public.save_assessment_picks(%L, '[{"muscle_id":"calves","status":"over","exercise_id":"%s"}]')$$,
    :'ip', :'b_own'), '42501', null,
  'another workspace''s exercise can''t be picked');
select throws_ok(format($$insert into public.assessment_exercise_picks (assessment_id, workspace_id, muscle_id, status, exercise_id, position)
    values (%L, %L, 'calves', 'over', %L, 5)$$, :'ip', :'ws_b', :'builtin'), '42501', null,
  'a pick can''t claim another workspace');
select is(pg_temp.picks(:'ip'), format('calves:over:%s,glute_medius:under:%s', :'builtin', :'a_own'), 'the picks are unchanged');
-- Finished findings stay locked: only the picks open up.
select throws_ok(format($$select public.save_assessment_review(%L, '[]', '[]')$$, :'ip'), '42501', null,
  'finished findings still can''t be changed');

-- ---------- Another workspace's coach ----------
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.assessment_exercise_picks where assessment_id = :'ip'), 0, 'coach B reads none');
select throws_ok(format($$select public.save_assessment_picks(%L, '[]')$$, :'ip'), '42501', null, 'coach B can''t save them');
select throws_ok(format($$insert into public.assessment_exercise_picks (assessment_id, workspace_id, muscle_id, status, exercise_id, position)
    values (%L, %L, 'quads', 'under', %L, 3)$$, :'ip', :'ws_a', :'builtin'), '42501', null,
  'coach B can''t add one');
delete from public.assessment_exercise_picks where assessment_id = :'ip';

-- ---------- A client of the same workspace ----------
select tests.act_as(:'a1');
select is((select count(*)::int from public.assessment_exercise_picks where assessment_id = :'ip'), 0, 'a client reads none');
select throws_ok(format($$select public.save_assessment_picks(%L, '[]')$$, :'ip'), '42501', null, 'a client can''t save them');
select throws_ok(format($$insert into public.assessment_exercise_picks (assessment_id, workspace_id, muscle_id, status, exercise_id, position)
    values (%L, %L, 'quads', 'under', %L, 3)$$, :'ip', :'ws_a', :'builtin'), '42501', null,
  'a client can''t add one');
delete from public.assessment_exercise_picks where assessment_id = :'ip';

-- ---------- Anon ----------
select tests.act_as_anon();
select throws_ok(format($$select count(*) from public.assessment_exercise_picks where assessment_id = %L$$, :'ip'), '42501', null,
  'anon can''t read them');
select throws_ok(format($$select public.save_assessment_picks(%L, '[]')$$, :'ip'), '42501', null, 'anon can''t save them');
select throws_ok(format($$delete from public.assessment_exercise_picks where assessment_id = %L$$, :'ip'), '42501', null,
  'anon can''t delete them');
select pg_temp.as_owner();

select is(pg_temp.picks(:'ip'), format('calves:over:%s,glute_medius:under:%s', :'builtin', :'a_own'),
  'nobody else changed the picks');

-- ---------- Add to client and Undo keep the picks ----------
select tests.act_as(:'coach_a');
select is(public.attach_in_person_assessment(:'ip', :'a1'), 'initial', 'Add to client: it becomes Vera''s Initial');
select is(pg_temp.picks(:'ip'), format('calves:over:%s,glute_medius:under:%s', :'builtin', :'a_own'), 'the picks came along');
select is((select count(*)::int from public.assessment_exercise_picks where assessment_id = :'ip'), 2, 'coach A still reads them');
select lives_ok(format($$select public.save_assessment_picks(%L,
    '[{"muscle_id":"calves","status":"over","exercise_id":"%s"},{"muscle_id":"glute_medius","status":"under","exercise_id":"%s"}]')$$,
    :'ip', :'builtin', :'a_own'),
  'a current client''s picks can still be changed');
select is(public.detach_in_person_assessment(:'ip'), true, 'Undo puts it back');
select is(pg_temp.picks(:'ip'), format('calves:over:%s,glute_medius:under:%s', :'builtin', :'a_own'), 'the picks stayed');
select lives_ok(format($$select public.save_assessment_picks(%L, '[{"muscle_id":"calves","status":"over","exercise_id":"%s"}]')$$,
    :'ip', :'builtin'),
  'and can be changed again with no client');
select tests.act_as(:'coach_b');
select throws_ok(format($$select public.save_assessment_picks(%L, '[]')$$, :'ip'), '42501', null, 'coach B still can''t after Undo');

-- ---------- Linked to a client who was then removed: read-only ----------
select tests.act_as(:'coach_a');
select pg_temp.run_in_person(:'ws_a', 'Remi Tate') as r2 \gset
select lives_ok(format($$select public.save_assessment_picks(%L, '[{"muscle_id":"calves","status":"over","exercise_id":"%s"}]')$$,
    :'r2', :'builtin'),
  'Remi''s picks saved before he is added');
select is(public.attach_in_person_assessment(:'r2', :'a2'), 'initial', 'Remi''s is added');
select pg_temp.as_owner();
delete from public.workspace_members where workspace_id = :'ws_a' and user_id = :'a2';
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.assessment_exercise_picks where assessment_id = :'r2'), 1, 'coach A still reads them');
select throws_ok(format($$select public.save_assessment_picks(%L, '[]')$$, :'r2'), '42501', null,
  'but can''t change them once Remi is no longer a client');
select throws_ok(format($$insert into public.assessment_exercise_picks (assessment_id, workspace_id, muscle_id, status, exercise_id, position)
    values (%L, %L, 'quads', 'under', %L, 3)$$, :'r2', :'ws_a', :'builtin'), '42501', null,
  'nor add one');
delete from public.assessment_exercise_picks where assessment_id = :'r2';
select is(pg_temp.picks(:'r2'), format('calves:over:%s', :'builtin'), 'nor delete them');

-- ---------- A removed coach: no-client picks are out of reach ----------
select pg_temp.as_owner();
select tests.create_user('apn-staff-a@t.local', 'Staff A') as staff_a \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws_a', :'staff_a', 'staff');
select tests.act_as(:'staff_a');
select lives_ok(format($$select public.save_assessment_picks(%L, '[{"muscle_id":"calves","status":"over","exercise_id":"%s"}]')$$,
    :'ip', :'builtin'),
  'a staff coach saves picks for an assessment with no client');
select pg_temp.as_owner();
delete from public.workspace_members where workspace_id = :'ws_a' and user_id = :'staff_a';
select tests.act_as(:'staff_a');
select throws_ok(format($$select public.save_assessment_picks(%L, '[]')$$, :'ip'), '42501', null,
  'once removed, the staff coach can''t save them');
delete from public.assessment_exercise_picks where assessment_id = :'ip';
select pg_temp.as_owner();
select is(pg_temp.picks(:'ip'), format('calves:over:%s', :'builtin'), 'nor delete them');

-- ---------- A coach session that hasn't done the two-step ----------
select gen_random_uuid() as s_locked \gset
select tests.act_as_session(:'coach_a', :'s_locked', 'aal1');
select throws_ok(format($$select public.save_assessment_picks(%L, '[]')$$, :'ip'), '42501', null,
  'two-step locked: can''t save picks with no client');
delete from public.assessment_exercise_picks where assessment_id = :'ip';
select pg_temp.as_owner();
select is(pg_temp.picks(:'ip'), format('calves:over:%s', :'builtin'), 'two-step locked: can''t delete them');

select * from finish();
rollback;
