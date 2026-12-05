-- request_workout_hand_back (20261206100000): the client asks the coach logging their workout to hand it back.
begin;
select plan(34);

select tests.create_user('hb-coach-a@t.local', 'Luca Coach') as coach_a \gset
select tests.create_user('hb-staff-a@t.local', 'Sam Staff') as staff_a \gset
select tests.create_user('hb-c1@t.local', 'Parv Client') as c1 \gset
select tests.create_user('hb-c2@t.local', 'Other Client') as c2 \gset
select tests.create_user('hb-coach-b@t.local', 'Bea Coach') as coach_b \gset
select tests.create_user('hb-b1@t.local', 'Bee Client') as b1 \gset
select tests.create_workspace('HB Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('HB Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'c1');
select tests.add_client(:'ws_a', :'c2');
select tests.add_client(:'ws_b', :'b1');
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws_a', :'staff_a', 'staff');

select tests.create_log(:'ws_a', :'c1', null, 'in_progress') as log1 \gset
select tests.create_log(:'ws_a', :'c2', null, 'in_progress') as log2 \gset
select tests.create_log(:'ws_a', :'c1', null, 'completed') as log_done \gset
select tests.create_log(:'ws_b', :'b1', null, 'in_progress') as log_b \gset
-- Held by the coach: log1 and log_b (by Bea), log2 stays the client's own.
update public.workout_logs set logged_by = :'coach_a' where id = :'log1';
update public.workout_logs set logged_by = :'coach_b' where id = :'log_b';

create function tests.hb_error(sql text) returns text language plpgsql as $$
declare v_state text; v_hint text;
begin
  execute sql;
  return 'no error';
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint;
  return v_state || ' ' || coalesce(nullif(v_hint, ''), '-');
end;
$$;
grant usage on schema tests to authenticated, anon;
grant execute on function tests.hb_error(text) to authenticated, anon;

-- Shape and privileges
select ok((select prosecdef and proconfig @> array['search_path=""'] from pg_proc
  where oid = 'public.request_workout_hand_back(uuid)'::regprocedure), 'definer with an empty search_path');
select ok(has_function_privilege('authenticated', 'public.request_workout_hand_back(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.request_workout_hand_back(uuid)', 'execute')
  and not has_function_privilege('public', 'public.request_workout_hand_back(uuid)', 'execute'),
  'authenticated only; anon and public have no execute');
select ok(not has_function_privilege('authenticated', 'private.clear_hand_back_request()', 'execute'),
  'the clearing trigger function is not callable');

-- Who may ask
select tests.act_as_anon();
select is(tests.hb_error(format('select public.request_workout_hand_back(%L)', :'log1')), '42501 -', 'anon cannot ask');
select tests.act_as(:'coach_a');
select is(tests.hb_error(format('select public.request_workout_hand_back(%L)', :'log1')), '42501 -',
  'the coach holding the log cannot use it on themselves');
select tests.act_as(:'staff_a');
select is(tests.hb_error(format('select public.request_workout_hand_back(%L)', :'log1')), '42501 -', 'another coach cannot');
select tests.act_as(:'c2');
select is(tests.hb_error(format('select public.request_workout_hand_back(%L)', :'log1')), '42501 -', 'another client cannot');
select tests.act_as(:'c1');
select is(tests.hb_error(format('select public.request_workout_hand_back(%L)', :'log_b')), '42501 -',
  'a client cannot ask about another workspace''s log');
select is(tests.hb_error(format('select public.request_workout_hand_back(%L)', gen_random_uuid())), '42501 -', 'an unknown log is refused');
select is(tests.hb_error(format('select public.request_workout_hand_back(%L)', :'log_done')), '23514 -', 'a finished workout cannot be asked about');
select tests.act_as(:'c2');
select is(tests.hb_error(format('select public.request_workout_hand_back(%L)', :'log2')), '55000 -', 'a log nobody holds has nobody to ask');

-- The ask
select tests.act_as(:'c1');
select is((select public.request_workout_hand_back(:'log1') ->> 'requested'), 'true', 'the client asks');
select is((select public.request_workout_hand_back(:'log1') ->> 'tooSoon'), 'true', 'a second ask at once is too soon');
reset role;
select ok((select hand_back_requested_at is not null from public.workout_logs where id = :'log1'), 'the ask is recorded on the log');
select is((select count(*)::int from public.coach_notifications where log_id = :'log1' and kind = 'hand_back_request'
  and recipient_id = :'coach_a' and client_id = :'c1' and workspace_id = :'ws_a' and read_at is null), 1,
  'the holding coach got one unread line');
select is((select count(*)::int from public.coach_notifications where log_id = :'log1' and recipient_id <> :'coach_a'), 0,
  'nobody else got a line');

-- Rate limit: inside 2 minutes nothing changes, after it a new ask moves the same line up
update public.workout_logs set hand_back_requested_at = now() - interval '119 seconds' where id = :'log1';
select tests.act_as(:'c1');
select is((select public.request_workout_hand_back(:'log1') ->> 'requested'), 'false', '119 seconds later: still too soon');
reset role;
select is((select hand_back_requested_at < now() - interval '100 seconds' from public.workout_logs where id = :'log1'), true,
  'a refused ask leaves the first time');
update public.workout_logs set hand_back_requested_at = now() - interval '121 seconds' where id = :'log1';
update public.coach_notifications set created_at = now() - interval '1 hour' where log_id = :'log1';
select tests.act_as(:'c1');
select is((select public.request_workout_hand_back(:'log1') ->> 'requested'), 'true', '121 seconds later: asks again');
reset role;
select is((select count(*)::int from public.coach_notifications where log_id = :'log1'), 1, 'still one line for the log');
select ok((select created_at > now() - interval '1 minute' from public.coach_notifications where log_id = :'log1'), 'moved to the top');

-- The ask changes nothing else: revision, last activity and who holds it
select ok((select logged_by = :'coach_a'::uuid and status = 'in_progress' from public.workout_logs where id = :'log1'), 'still the coach''s, in progress');
select ok((select last_activity_at < now() - interval '5 minutes' from public.workout_logs where id = :'log1'), 'an ask is not coach activity');

-- What each side can see
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.coach_notifications where log_id = :'log1'), 1, 'the coach reads their line');
select tests.act_as(:'staff_a');
select is((select count(*)::int from public.coach_notifications where log_id = :'log1'), 0, 'another coach does not see it');
select tests.act_as(:'c1');
select is((select count(*)::int from public.coach_notifications), 0, 'the client cannot read the coach''s bell');
select is((select (public.workout_log_logger(:'log1') ->> 'handBackAsked')::boolean), true, 'the phone is told it asked');
select is((select public.workout_log_logger(:'log1') ->> 'coachFirstName'), 'Luca', 'and who it asked');
select ok((select (public.workout_log_logger(:'log1') ->> 'handBackWaitSeconds')::int between 1 and 120), 'and how long until it can ask again');
reset role;
select is((select count(*)::int from public.coach_notifications where log_id = :'log1' and kind = 'metric_logged'), 0, 'not a metric line');
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.unread_notification_client_ids(:'ws_a')), 0, 'it does not mark "New value" on the Clients list');

-- Cleared when the coach hands back
select public.hand_back_workout_log(:'log1');
reset role;
select ok((select hand_back_requested_at is null from public.workout_logs where id = :'log1'), 'handing back clears the ask');
select is((select count(*)::int from public.coach_notifications where log_id = :'log1'), 0, 'and the coach''s line');

-- Cleared when the client reclaims or the workout ends
update public.workout_logs set logged_by = :'coach_a', last_activity_at = now() - interval '30 minutes', hand_back_requested_at = now() where id = :'log1';
insert into public.coach_notifications (workspace_id, recipient_id, client_id, kind, log_id) values (:'ws_a', :'coach_a', :'c1', 'hand_back_request', :'log1');
select tests.act_as(:'c1');
select public.reclaim_workout_log(:'log1');
reset role;
select ok((select hand_back_requested_at is null from public.workout_logs where id = :'log1')
  and not exists (select 1 from public.coach_notifications where log_id = :'log1'), 'reclaiming clears both');

select * from finish();
rollback;
