begin;
select plan(34);

-- AMRAP, database part (plan amrap.md, section 2 and PR 3): every path that puts a plan on a client's calendar (assign,
-- program, Live Sync, any time, edit, day copy, invite, coach swap) refuses an AMRAP for a client whose app is old (a
-- push device or a log of their own, and no workout_level) and allows it for an updated one or one who never used an
-- app. The client's own actions (swapping days, joining by signing in) are never refused. Fictional people only.

-- Live Sync runs at commit (a deferred trigger): ap_try runs a statement, then fires what it queued the way a commit
-- would, and gives the SQLSTATE and hint of an error ('ok' when there is none). Everything it did is undone on an error.
create function tests.ap_try(p_sql text) returns text language plpgsql as $$
declare
  v_state text;
  v_hint text;
begin
  execute p_sql;
  set constraints public.program_live_sync_queue_run immediate;
  set constraints public.program_live_sync_queue_run deferred;
  return 'ok';
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint;
  return v_state || ' ' || coalesce(nullif(v_hint, ''), '-');
end;
$$;

-- A coach's workout doc: one block of two exercises with one set of 10 each; p_key false = no "amrap" key.
create function tests.ap_wdoc(p_id uuid, p_block uuid, p_amrap jsonb, p_key boolean default true) returns jsonb
language sql as $$
  select jsonb_build_object('id', p_id, 'name', 'AP workout', 'notes', null,
    'blocks', jsonb_build_array(jsonb_build_object('id', p_block, 'kind', 'superset',
      'exercises', (select jsonb_agg(jsonb_build_object('id', md5(p_block::text || n)::uuid,
          'exerciseId', (select e.id from public.exercises e where e.name = case n when 1 then 'AP Pull-up' else 'AP Push-up' end),
          'exerciseName', 'x', 'trackingType', 'reps', 'note', null, 'eachSide', false,
          'sets', jsonb_build_array(jsonb_build_object('id', md5(p_block::text || n || 's')::uuid, 'setType', 'normal',
            'targetRepsMin', 10, 'targetRepsMax', 10, 'targetWeightKg', null, 'targetDurationS', null,
            'targetDistanceM', null, 'toFailure', false, 'restSeconds', 0, 'note', null))) order by n)
        from generate_series(1, 2) n))
      || case when p_key then jsonb_build_object('amrap', p_amrap) else '{}'::jsonb end));
$$;
-- How many AMRAP blocks a person's workouts have.
create function tests.ap_count(p_client uuid) returns integer language sql as $$
  select count(*)::int from public.workout_blocks b where b.client_id = p_client and b.amrap_seconds is not null;
$$;
grant execute on all functions in schema tests to authenticated, anon;

select (now() at time zone 'UTC')::date as today \gset
select tests.create_user('ap-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('ap-old@t.local', 'Old Phone') as old \gset
select tests.create_user('ap-logonly@t.local', 'Logged Once') as logonly \gset
select tests.create_user('ap-upd@t.local', 'Updated Phone') as upd \gset
select tests.create_user('ap-fresh@t.local', 'Never Used') as fresh \gset
select tests.create_workspace('AP Workspace A', :'coach_a') as ws_a \gset
select tests.add_client(:'ws_a', :'old');
select tests.add_client(:'ws_a', :'logonly');
select tests.add_client(:'ws_a', :'upd');
select tests.add_client(:'ws_a', :'fresh');
update public.profiles set time_zone = 'Etc/UTC' where id in (:'old', :'logonly', :'upd', :'fresh');
select tests.create_exercise(null, 'AP Pull-up', 'reps') as ex1 \gset
select tests.create_exercise(null, 'AP Push-up', 'reps') as ex2 \gset
insert into public.push_devices (token, user_id, app_version) values
  (repeat('0a', 32), :'old', '1.0.0'), (repeat('0b', 32), :'upd', '1.0.0');
update public.profiles set workout_level = 1 where id = :'upd';
select tests.create_log(:'ws_a', :'logonly');

select gen_random_uuid() as la \gset
select tests.create_workout(:'ws_a', 'AP Plain') as lp \gset
select tests.create_workout(:'ws_a', 'AP Sync Old') as ls_old \gset
select tests.create_workout(:'ws_a', 'AP Sync Upd') as ls_upd \gset
select gen_random_uuid() as s_old \gset
select gen_random_uuid() as s_upd \gset
select gen_random_uuid() as item_old \gset
select gen_random_uuid() as item_upd \gset
select gen_random_uuid() as e_old \gset
select gen_random_uuid() as e_upd \gset

select tests.act_as(:'coach_a');
select is(public.save_workout(:'ws_a', tests.ap_wdoc(:'la', gen_random_uuid(), '{"seconds": 720, "name": "Cindy"}')), :'la'::uuid,
  'a library AMRAP is saved (a library workout belongs to no client)');
reset role;

-- Before: an AMRAP the old phone's client got while their app was up to date (they went back to old code since).
update public.profiles set workout_level = 1 where id = :'old';
select tests.act_as(:'coach_a');
select public.schedule_workout(:'s_old', :'la', :'old', :'today'::date + 4);
select public.share_workout_any_time(:'item_old', :'la', :'old');
select public.schedule_workout(:'e_old', :'lp', :'old', :'today'::date + 3);
select public.schedule_workout(:'s_upd', :'la', :'upd', :'today'::date + 4);
select public.share_workout_any_time(:'item_upd', :'la', :'upd');
select public.schedule_workout(:'e_upd', :'lp', :'upd', :'today'::date + 3);
reset role;
update public.profiles set workout_level = null where id = :'old';

-- ---------- Assign ----------
select tests.act_as(:'coach_a');
select is(tests.ap_try(format('select public.schedule_workout(%L, %L, %L, %L)', gen_random_uuid(), :'la', :'old', :'today'::date + 1)),
  '55000 client_needs_update', 'assign: refused for a client on an old phone');
select is(tests.ap_try(format('select public.schedule_workout(%L, %L, %L, %L)', gen_random_uuid(), :'la', :'logonly', :'today'::date + 1)),
  '55000 client_needs_update', '… and for one who logged on an app (no phone for notifications)');
select is(tests.ap_try(format('select public.schedule_workout(%L, %L, %L, %L)', gen_random_uuid(), :'la', :'upd', :'today'::date + 1)),
  'ok', '… allowed for an updated phone');
select is(tests.ap_try(format('select public.schedule_workout(%L, %L, %L, %L)', gen_random_uuid(), :'la', :'fresh', :'today'::date + 1)),
  'ok', '… and for a client who never used an app (they install the current one)');
select is(tests.ap_try(format('select public.schedule_workout(%L, %L, %L, %L)', gen_random_uuid(), :'lp', :'old', :'today'::date + 1)),
  'ok', 'a workout without an AMRAP is never refused');
reset role;
select is(tests.ap_count(:'old'), 2, 'the old phone''s client has only the AMRAPs from before');

-- ---------- Program ----------
select tests.act_as(:'coach_a');
insert into public.programs (workspace_id, name, weeks, live_sync) values (:'ws_a', 'AP Program', 1, false) returning id as prog \gset
insert into public.program_workouts (program_id, week, day, position, workout_id) values (:'prog', 1, 1, 0, :'la');
select is(tests.ap_try(format('select public.assign_program(%L, %L, %L, %L)', gen_random_uuid(), :'prog', :'old', :'today'::date + 1)),
  '55000 client_needs_update', 'program: refused for a client on an old phone');
select is(tests.ap_try(format('select public.assign_program(%L, %L, %L, %L)', gen_random_uuid(), :'prog', :'upd', :'today'::date + 1)),
  'ok', '… allowed for an updated phone');
reset role;
select is((select count(*)::int from public.program_assignments where client_id = :'old'), 0, 'the refused assignment is undone');

-- ---------- Live Sync ----------
select tests.act_as(:'coach_a');
insert into public.programs (workspace_id, name, weeks, live_sync) values (:'ws_a', 'AP Sync Old', 1, true) returning id as p_old \gset
insert into public.programs (workspace_id, name, weeks, live_sync) values (:'ws_a', 'AP Sync Upd', 1, true) returning id as p_upd \gset
insert into public.program_workouts (program_id, week, day, position, workout_id) values
  (:'p_old', 1, 1, 0, :'ls_old'), (:'p_upd', 1, 1, 0, :'ls_upd');
select is(tests.ap_try(format('select public.assign_program(%L, %L, %L, %L)', gen_random_uuid(), :'p_old', :'old', :'today'::date + 1)),
  'ok', 'a program without an AMRAP is assigned to the old phone''s client');
select is(tests.ap_try(format('select public.assign_program(%L, %L, %L, %L)', gen_random_uuid(), :'p_upd', :'upd', :'today'::date + 1)),
  'ok', '… and to the updated one');
select is(tests.ap_try(format('select public.save_workout(%L, %L)', :'ws_a',
    tests.ap_wdoc(:'ls_old', gen_random_uuid(), '{"seconds": 600, "name": null}'))),
  '55000 client_needs_update', 'Live Sync: the coach''s save that would send an AMRAP to an old phone is refused');
select is((select count(*)::int from public.workout_blocks where workout_id = :'ls_old' and amrap_seconds is not null), 0,
  '… and undone whole, so the program and its copies never differ');
select is(tests.ap_try(format('select public.save_workout(%L, %L)', :'ws_a',
    tests.ap_wdoc(:'ls_upd', gen_random_uuid(), '{"seconds": 600, "name": null}'))),
  'ok', '… allowed for an updated phone');
reset role;
select is((select count(*)::int from public.workout_blocks b join public.workouts w on w.id = b.workout_id
    where w.client_id = :'upd' and w.source_workout_id = :'ls_upd' and b.amrap_seconds = 600), 1,
  'Live Sync sent the AMRAP to the updated phone''s copy');

-- ---------- Any time ----------
select tests.act_as(:'coach_a');
select is(tests.ap_try(format('select public.share_workout_any_time(%L, %L, %L)', gen_random_uuid(), :'la', :'fresh')),
  'ok', 'any time: allowed for a client who never used an app');
reset role;
insert into public.push_devices (token, user_id, app_version) values (repeat('0c', 32), :'fresh', '1.0.0');
select tests.act_as(:'coach_a');
select is(tests.ap_try(format('select public.schedule_workout(%L, %L, %L, %L)', gen_random_uuid(), :'la', :'fresh', :'today'::date + 2)),
  '55000 client_needs_update', '… who is refused once a phone with old code signs in');
select is(tests.ap_try(format('select public.give_any_time_a_day(%L, %L, %L)', :'item_old', gen_random_uuid(), :'today'::date + 2)),
  '55000 client_needs_update', 'any time given a day: refused for an old phone');
select is(tests.ap_try(format('select public.give_any_time_a_day(%L, %L, %L)', :'item_upd', gen_random_uuid(), :'today'::date + 2)),
  'ok', '… allowed for an updated phone');
reset role;
delete from public.push_devices where user_id = :'fresh';
insert into public.push_devices (token, user_id, app_version) values (repeat('0d', 32), :'logonly', '1.0.0');
select tests.act_as(:'coach_a');
select is(tests.ap_try(format('select public.share_workout_any_time(%L, %L, %L)', gen_random_uuid(), :'la', :'logonly')),
  '55000 client_needs_update', 'sharing an AMRAP any time: refused for an old phone');

-- ---------- Edit (the coach changes a client's workout) ----------
select is(tests.ap_try(format('select public.save_workout(%L, %L)', :'ws_a',
    tests.ap_wdoc(:'e_old', gen_random_uuid(), '{"seconds": 600, "name": null}'))),
  '55000 client_needs_update', 'edit: making a client''s workout an AMRAP is refused for an old phone');
select is(tests.ap_try(format('select public.save_workout(%L, %L)', :'ws_a',
    tests.ap_wdoc(:'e_upd', gen_random_uuid(), '{"seconds": 600, "name": null}'))),
  'ok', '… allowed for an updated phone');
select (select id from public.workout_blocks where workout_id = :'s_old') as s_old_block \gset
select is(tests.ap_try(format('select public.save_workout(%L, %L)', :'ws_a',
    tests.ap_wdoc(:'s_old', :'s_old_block', null, false) || '{"name": "Renamed"}')),
  'ok', 'an AMRAP the old phone''s client already has can still be edited (it is not a new one)');

-- ---------- Day copy ----------
select is(tests.ap_try(format('select public.copy_client_workout(%L, %L, %L, %L)', :'s_upd', gen_random_uuid(), :'old', :'today'::date + 5)),
  '55000 client_needs_update', 'day copy: refused for an old phone');
select is(tests.ap_try(format('select public.copy_client_workout(%L, %L, %L, %L)', :'s_upd', gen_random_uuid(), :'upd', :'today'::date + 5)),
  'ok', '… allowed for an updated phone');

-- ---------- Coach swap ----------
select is(tests.ap_try(format('select public.swap_client_workout(%L, %L)', :'e_old', :'la')),
  '55000 client_needs_update', 'a coach''s swap to an AMRAP: refused for an old phone');
select is(tests.ap_try(format('select public.swap_client_workout(%L, %L)', :'e_upd', :'la')),
  'ok', '… allowed for an updated phone');
reset role;

-- ---------- Client swap (the client acts: never refused) ----------
insert into public.client_settings (workspace_id, user_id, allow_workout_swap) values (:'ws_a', :'old', true);
select tests.act_as(:'old');
select lives_ok(format('select public.swap_workout_days(%L, %L)', :'today'::date + 4, :'today'::date + 6),
  'the old phone''s client still swaps days with an AMRAP on one of them');
reset role;
select is((select scheduled_on from public.workouts where id = :'s_old'), :'today'::date + 6, '… and the AMRAP moves');

-- ---------- Invite ----------
select tests.create_user('ap-inv-old@t.local', 'Invited Old') as inv_old \gset
select tests.create_user('ap-inv-upd@t.local', 'Invited Upd') as inv_upd \gset
insert into public.push_devices (token, user_id, app_version) values
  (repeat('1a', 32), :'inv_old', '1.0.0'), (repeat('1b', 32), :'inv_upd', '1.0.0');
update public.profiles set workout_level = 1 where id = :'inv_upd';
select tests.create_invite(:'ws_a', 'ap-inv-old@t.local', 'Invited Old', :'coach_a', 'tok-ap-iold-000000000000') as i_old \gset
select tests.create_invite(:'ws_a', 'ap-inv-upd@t.local', 'Invited Upd', :'coach_a', 'tok-ap-iupd-000000000000') as i_upd \gset
insert into public.client_invite_plan_items (invite_id, workspace_id, workout_id, start_on, position) values
  (:'i_old', :'ws_a', :'la', :'today'::date + 2, 1), (:'i_upd', :'ws_a', :'la', :'today'::date + 2, 1);
select is(public.accept_invite_for(:'i_old', :'inv_old'), 'ok', 'invite: an old phone still joins (accepting never fails)');
select is(tests.ap_count(:'inv_old'), 0, '… without the AMRAP (that plan item is skipped)');
select is(public.accept_invite_for(:'i_upd', :'inv_upd'), 'ok', 'an updated phone joins');
select is(tests.ap_count(:'inv_upd'), 1, '… with the AMRAP');

select * from finish();
rollback;
