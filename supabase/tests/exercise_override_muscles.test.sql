-- Planner muscle editing (20261212100000_exercise_override_muscles.sql): a coach's own primary/secondary muscles for an
-- exercise, workspace-wide. Coach-only writes, workspace-only reads, other workspaces and clients blocked, names checked.
begin;
select plan(22);

select tests.create_user('coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_b', :'b1');

select '00000000-0000-0000-0000-0000000000b1'::uuid as bi \gset
insert into public.exercises (id, source, external_id, name, tracking_type, primary_muscles, secondary_muscles)
values (:'bi', 'builtin', 'Test_Muscle_Builtin', 'Test Muscle Builtin', 'reps', '{chest}', '{triceps}');
select tests.create_exercise(:'ws_b', 'B Custom Move') as bx \gset

-- Privileges
select ok(has_column_privilege('authenticated', 'public.exercise_overrides', 'primary_muscles', 'update')
  and has_column_privilege('authenticated', 'public.exercise_overrides', 'secondary_muscles', 'insert'),
  'signed-in users may write the muscle columns (policies decide who)');
select ok(not has_table_privilege('anon', 'public.exercise_overrides', 'select'), 'anon reads no overrides');

-- Coach A writes
select tests.act_as(:'coach_a');
select lives_ok(format($$insert into public.exercise_overrides (workspace_id, exercise_id, primary_muscles, secondary_muscles)
  values (%L, %L, '{quadriceps,glutes}', '{hamstrings}')$$, :'ws_a', :'bi'), 'coach A sets muscles on a built-in');
select is((select primary_muscles from public.exercise_overrides where workspace_id = :'ws_a' and exercise_id = :'bi'),
  array['quadriceps', 'glutes'], 'the override reads back');
select lives_ok(format($$update public.exercise_overrides set primary_muscles = '{lats}', secondary_muscles = '{}'
  where workspace_id = %L and exercise_id = %L$$, :'ws_a', :'bi'), 'coach A edits them');
select is((select secondary_muscles from public.exercise_overrides where workspace_id = :'ws_a' and exercise_id = :'bi'),
  '{}'::text[], 'an empty secondary list is kept (a real answer, not "not overridden")');

-- Names and pairing are checked
select throws_ok(format($$update public.exercise_overrides set primary_muscles = '{biceps,wings}', secondary_muscles = '{}'
  where workspace_id = %L and exercise_id = %L$$, :'ws_a', :'bi'), '23514', null, 'an unknown muscle name is refused');
select throws_ok(format($$update public.exercise_overrides set primary_muscles = '{biceps}', secondary_muscles = null
  where workspace_id = %L and exercise_id = %L$$, :'ws_a', :'bi'), '23514', null, 'primary without secondary is refused');
select lives_ok(format($$update public.exercise_overrides set primary_muscles = null, secondary_muscles = null
  where workspace_id = %L and exercise_id = %L$$, :'ws_a', :'bi'), 'both null puts the built-in tags back');
select lives_ok(format($$update public.exercise_overrides set primary_muscles = '{chest}', secondary_muscles = '{triceps}'
  where workspace_id = %L and exercise_id = %L$$, :'ws_a', :'bi'), 'coach A sets them again');

-- Cross-workspace: coach A cannot write into workspace B, nor override B's custom exercise
select throws_ok(format($$insert into public.exercise_overrides (workspace_id, exercise_id, primary_muscles, secondary_muscles)
  values (%L, %L, '{chest}', '{}')$$, :'ws_b', :'bi'), '42501', null, 'coach A cannot insert into workspace B');
select throws_ok(format($$insert into public.exercise_overrides (workspace_id, exercise_id, primary_muscles, secondary_muscles)
  values (%L, %L, '{chest}', '{}')$$, :'ws_a', :'bx'), '42501', null, 'coach A cannot override workspace B''s custom exercise');

-- Coach B: sees nothing of A's, and an update of A's row changes nothing
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.exercise_overrides where workspace_id = :'ws_a'), 0, 'coach B cannot read workspace A''s override');
select lives_ok(format($$update public.exercise_overrides set primary_muscles = '{calves}', secondary_muscles = '{}'
  where workspace_id = %L and exercise_id = %L$$, :'ws_a', :'bi'), 'coach B''s update of A''s row runs and touches nothing (checked below)');
select throws_ok(format($$update public.exercise_overrides set workspace_id = %L where workspace_id = %L$$, :'ws_b', :'ws_a'),
  '42501', null, 'workspace_id stays unchangeable');
select lives_ok(format($$insert into public.exercise_overrides (workspace_id, exercise_id, primary_muscles, secondary_muscles)
  values (%L, %L, '{calves}', '{}')$$, :'ws_b', :'bi'), 'coach B sets their own muscles for the same built-in');

-- Client A1: reads their workspace's override, writes nothing
select tests.act_as(:'a1');
select is((select primary_muscles from public.exercise_overrides where workspace_id = :'ws_a' and exercise_id = :'bi'),
  array['chest'], 'a client reads their own workspace''s override');
select is((select count(*)::int from public.exercise_overrides where workspace_id = :'ws_b'), 0, 'a client cannot read another workspace''s');
select throws_ok(format($$insert into public.exercise_overrides (workspace_id, exercise_id, primary_muscles, secondary_muscles)
  values (%L, %L, '{chest}', '{}')$$, :'ws_a', gen_random_uuid()), '42501', null, 'a client cannot insert');
select lives_ok(format($$update public.exercise_overrides set primary_muscles = '{neck}', secondary_muscles = '{}'
  where workspace_id = %L$$, :'ws_a'), 'a client''s update runs and touches nothing (checked below)');

-- Coach A's row is untouched by all of that
reset role;
select is((select primary_muscles from public.exercise_overrides where workspace_id = :'ws_a' and exercise_id = :'bi'),
  array['chest'], 'workspace A''s override is unchanged');
select is((select primary_muscles from public.exercise_overrides where workspace_id = :'ws_b' and exercise_id = :'bi'),
  array['calves'], 'and workspace B''s is its own');

select * from finish();
rollback;
