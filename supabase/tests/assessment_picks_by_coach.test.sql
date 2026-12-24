begin;
select plan(26);

-- Who picked each exercise, and when a draft's workout was saved (migration 20261224050000_assessment_picks_by_coach.sql).
-- Fixtures (as postgres): workspace A (coach A, clients a1 and a2), workspace B (coach B).
select tests.create_user('pbc-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('pbc-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('pbc-a2@t.local', 'Client A2') as a2 \gset
select tests.create_user('pbc-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_workspace('PBC Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('PBC Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.create_exercise(:'ws_a', 'PBC A Own', 'reps') as own \gset
select tests.create_exercise(null, 'PBC Builtin', 'reps') as builtin \gset

create function pg_temp.as_owner() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', '', true);
end;
$$;
create function pg_temp.by_coach(p uuid) returns text language sql as $$
  select coalesce(string_agg(muscle_id || '=' || by_coach, ',' order by position), 'none')
  from public.assessment_exercise_picks where assessment_id = p;
$$;
create function pg_temp.saved(p uuid) returns boolean language sql as $$
  select picks_saved_at is not null from public.assessments where id = p;
$$;

-- ---------- Privileges ----------
select ok(not (select prosecdef from pg_proc where oid = 'public.save_assessment_picks(uuid, jsonb)'::regprocedure),
  'save_assessment_picks still runs as the caller');
select ok(not has_function_privilege('anon', 'public.save_assessment_picks(uuid, jsonb)', 'execute'), 'anon cannot call it');
select ok(not has_column_privilege('anon', 'public.assessments', 'picks_saved_at', 'update')
  and not has_column_privilege('anon', 'public.assessments', 'picks_saved_at', 'select'), 'anon can''t touch picks_saved_at');

-- ---------- A draft ----------
select tests.act_as(:'coach_a');
select public.start_assessment(:'ws_a', :'a1', 'initial', false, current_date, null, null, '', array['overhead_squat']) as draft \gset
select ok(not pg_temp.saved(:'draft'), 'a new draft''s workout was never saved');
select lives_ok(format($$select public.save_assessment_picks(%L,
  '[{"muscle_id":"calves","status":"over","exercise_id":"%s"},{"muscle_id":"glute_medius","status":"under","exercise_id":"%s"}]')$$,
  :'draft', :'builtin', :'own'), 'a call without by_coach (today''s web app) still works');
select is(pg_temp.by_coach(:'draft'), 'calves=false,glute_medius=false', 'its picks count as picked by the app');
select ok(pg_temp.saved(:'draft'), 'and the workout is marked saved');
select lives_ok(format($$select public.save_assessment_picks(%L,
  '[{"muscle_id":"calves","status":"over","exercise_id":"%s","by_coach":true},{"muscle_id":"glute_medius","status":"under","exercise_id":"%s","by_coach":false},{"muscle_id":"quads","status":"under","exercise_id":"%s","by_coach":null}]')$$,
  :'draft', :'builtin', :'own', :'own'), 'saving with by_coach');
select is(pg_temp.by_coach(:'draft'), 'calves=true,glute_medius=false,quads=false', 'keeps who picked each, in order; null counts as the app');
select throws_ok(format($$select public.save_assessment_picks(%L,
  '[{"muscle_id":"calves","status":"over","exercise_id":"%s","by_coach":"maybe"}]')$$, :'draft', :'builtin'), '22P02', null, 'by_coach is true or false only');
select lives_ok(format($$select public.save_assessment_picks(%L, '[]')$$, :'draft'), 'the coach removes every exercise');
select is(pg_temp.by_coach(:'draft') || '/' || pg_temp.saved(:'draft'), 'none/true', 'no picks, but saved: not the same as never saved');
select pg_temp.as_owner();

-- ---------- Others ----------
select tests.act_as(:'coach_b');
select throws_ok(format($$select public.save_assessment_picks(%L, '[]')$$, :'draft'), '42501', null, 'another workspace''s coach cannot save picks');
update public.assessments set picks_saved_at = '2020-01-01' where id = :'draft';
select pg_temp.as_owner();
select tests.act_as(:'a1');
select throws_ok(format($$select public.save_assessment_picks(%L, '[]')$$, :'draft'), '42501', null, 'nor can the client');
select is((select count(*)::int from public.assessments where id = :'draft'), 0, 'the client doesn''t read the assessment, so not picks_saved_at either');
update public.assessments set picks_saved_at = '2020-01-01' where id = :'draft';
select pg_temp.as_owner();
select isnt((select picks_saved_at from public.assessments where id = :'draft'), '2020-01-01'::timestamptz,
  'and neither changes picks_saved_at straight on the table');

-- ---------- Finished: picks still change, the assessment row does not ----------
select tests.act_as(:'coach_a');
select public.start_assessment(:'ws_a', :'a2', 'initial', false, current_date, null, null, '', array['push_up']) as fin \gset
select public.finish_assessment(:'fin', '[]', null);
select lives_ok(format($$select public.save_assessment_picks(%L, '[{"muscle_id":"chest","status":"over","exercise_id":"%s","by_coach":true}]')$$,
  :'fin', :'builtin'), 'a finished assessment''s picks can still change');
select is(pg_temp.by_coach(:'fin'), 'chest=true', 'with who picked them');
select ok(not pg_temp.saved(:'fin'), 'its own row is left alone');
update public.assessments set picks_saved_at = now() where id = :'fin';
select ok(not pg_temp.saved(:'fin'), 'and can''t be changed straight on the table');
select pg_temp.as_owner();

-- ---------- A paused client: picks are saved as before, the assessment row stays closed ----------
update public.app_config set billing_enforced = true;
insert into public.paused_clients (workspace_id, user_id) values (:'ws_a', :'a1');
update public.assessments set picks_saved_at = null where id = :'draft';
select tests.act_as(:'coach_a');
select throws_ok(format($$update public.assessments set picks_saved_at = now() where id = %L$$, :'draft'), 'PT429', null,
  'a paused client''s assessment row cannot change');
select lives_ok(format($$select public.save_assessment_picks(%L, '[{"muscle_id":"calves","status":"over","exercise_id":"%s"}]')$$,
  :'draft', :'builtin'), 'their picks are saved, as before this change');
select is(pg_temp.by_coach(:'draft') || '/' || pg_temp.saved(:'draft'), 'calves=false/false', 'without the saved time');
select pg_temp.as_owner();
update public.app_config set billing_enforced = false;
delete from public.paused_clients where workspace_id = :'ws_a';

-- ---------- A removed client: nothing new ----------
delete from public.workspace_members where workspace_id = :'ws_a' and user_id = :'a1';
select tests.act_as(:'coach_a');
select throws_ok(format($$select public.save_assessment_picks(%L, '[]')$$, :'draft'), '42501', null, 'a removed client''s picks stay as they are');
select throws_ok(format($$update public.assessments set picks_saved_at = now() where id = %L$$, :'draft'), '42501', null, 'and so does their row');
select is(pg_temp.by_coach(:'draft'), 'calves=false', 'still readable');
select pg_temp.as_owner();

select * from finish();
rollback;
