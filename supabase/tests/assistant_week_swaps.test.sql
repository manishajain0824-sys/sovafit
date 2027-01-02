begin;
select plan(13);

-- 20270101063000_assistant_week_swaps.sql: assistant_read_week calls a planned workout done when a swap was finished in
-- its place, and "left undone" only when no swap stands for it. Home's rules (packages/shared/src/coach-home/home.ts).
-- The cases are packages/shared/test/assistant/missed-cases.ts, by name (the dates are the website's part).

select is((select pg_get_function_result('public.assistant_read_week(uuid,uuid,date,date)'::regprocedure)),
  'TABLE(scheduled_on date, name text, done boolean, left_undone boolean)', 'nothing else is returned: not that it was a swap, nor its name');
select ok((select not p.prosecdef and p.proconfig = array['search_path=""'] and p.provolatile = 's'
  from pg_proc p where p.oid = 'public.assistant_read_week(uuid,uuid,date,date)'::regprocedure), 'still runs as the caller, read-only, fixed search path');
select function_privs_are('public', 'assistant_read_week', array['uuid', 'uuid', 'date', 'date'], 'authenticated', array['EXECUTE'], 'signed-in users can call it');
select function_privs_are('public', 'assistant_read_week', array['uuid', 'uuid', 'date', 'date'], 'anon', array[]::text[], 'anon cannot');
select function_privs_are('public', 'assistant_read_week', array['uuid', 'uuid', 'date', 'date'], 'service_role', array[]::text[], 'nor service_role, as before');

select tests.create_user('aw-coach@t.local', 'Ann Coach') as coach_a \gset
select tests.create_user('aw-sam@t.local', 'Sam On') as sam \gset
select tests.create_user('aw-kim@t.local', 'Kim Other') as kim \gset
select tests.create_user('aw-coach-b@t.local', 'Bob Coach') as coach_b \gset
select tests.create_workspace('AW A', :'coach_a') as ws_a \gset
select tests.create_workspace('AW B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'sam');
select tests.add_client(:'ws_a', :'kim');

create temp table aw_cases (name text, own text, swap text);
insert into aw_cases values
  ('finished', 'completed', null),
  ('nothing done', null, null),
  ('discarded', 'discarded', null),
  ('started only', 'in_progress', null),
  ('swap done', null, 'done'),
  ('swap chosen', null, 'chosen'),
  ('swap started, not finished', null, 'started'),
  ('swap chosen, then done', null, 'chosen and done'),
  ('swap chosen, then the planned one started', 'in_progress', 'chosen'),
  ('swap chosen, then the planned one finished', 'completed', 'chosen');

-- One client can't have two workouts running; these cases each stand alone, so the rule is off for this test only.
drop index public.one_active_log_per_client;

do $$
declare
  c record;
  v_ws uuid := (select id from public.workspaces where name = 'AW A');
  v_sam uuid := (select id from auth.users where email = 'aw-sam@t.local');
  v_workout uuid;
  v_log uuid;
begin
  for c in select * from aw_cases loop
    v_workout := tests.create_workout(v_ws, c.name, v_sam, current_date - 2);
    if c.own is not null then
      perform tests.create_log(v_ws, v_sam, v_workout, c.own);
    end if;
    if c.swap in ('done', 'started', 'chosen and done') then
      v_log := tests.create_log(v_ws, v_sam, null, case when c.swap = 'started' then 'in_progress' else 'completed' end);
      update public.workout_logs set replaces_workout_id = v_workout, swap_kind = 'own' where id = v_log;
    end if;
    if c.swap like 'chosen%' then
      insert into public.planned_swaps (workout_id, workspace_id, client_id, source_kind, source_id, name)
      values (v_workout, v_ws, v_sam, 'coach', gen_random_uuid(), 'Secret swap');
    end if;
  end loop;
end $$;
-- Another client's log can't make this client's workout done.
select tests.create_workout(:'ws_a', 'named by another client', :'sam', current_date - 2) as w_named \gset
select tests.create_log(:'ws_a', :'kim', null) as l_kim \gset
update public.workout_logs set replaces_workout_id = :'w_named', swap_kind = 'own' where id = :'l_kim';

select tests.act_as(:'coach_a');
select results_eq(format('select name, done, left_undone from public.assistant_read_week(%L, %L, current_date - 6, current_date) order by name collate "C"', :'ws_a', :'sam'),
  $$values
    ('discarded'::text, false, true),
    ('finished', true, false),
    ('named by another client', false, true),
    ('nothing done', false, true),
    ('started only', false, true),
    ('swap chosen', false, false),
    ('swap chosen, then done', true, false),
    ('swap chosen, then the planned one finished', true, false),
    ('swap chosen, then the planned one started', false, true),
    ('swap done', true, false),
    ('swap started, not finished', false, true)$$,
  'done and left undone, as Home counts them');
select is((select count(*)::int from public.assistant_read_week(:'ws_a', :'sam', current_date - 1, current_date)), 0, 'only the days asked for');

-- Who can't read it.
select tests.act_as_session(:'coach_a', gen_random_uuid());
select throws_ok(format('select * from public.assistant_read_week(%L, %L, current_date - 6, current_date)', :'ws_a', :'sam'), '42501', 'client_not_allowed', 'without two-step: refused');
select tests.act_as(:'coach_b');
select throws_ok(format('select * from public.assistant_read_week(%L, %L, current_date - 6, current_date)', :'ws_a', :'sam'), '42501', 'client_not_allowed', 'another workspace''s coach: refused');
select throws_ok(format('select * from public.assistant_read_week(%L, %L, current_date - 6, current_date)', :'ws_b', :'sam'), '42501', 'client_not_allowed', 'nor through their own workspace');
select tests.act_as(:'kim');
select throws_ok(format('select * from public.assistant_read_week(%L, %L, current_date - 6, current_date)', :'ws_a', :'sam'), '42501', 'client_not_allowed', 'another client of the same coach: refused');
select tests.act_as(:'sam');
select public.set_my_assistant_choice(:'ws_a', false);
select tests.act_as(:'coach_a');
select throws_ok(format('select * from public.assistant_read_week(%L, %L, current_date - 6, current_date)', :'ws_a', :'sam'), '42501', 'client_not_allowed', 'assistant off: refused');
reset role;
select tests.act_as_anon();
select throws_ok(format('select * from public.assistant_read_week(%L, %L, current_date - 6, current_date)', :'ws_a', :'sam'), '42501', null, 'anon: refused');
reset role;

select * from finish();
rollback;
