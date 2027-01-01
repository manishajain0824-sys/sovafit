-- Admin support actions, the test notification and "View as" data
-- (docs/superpowers/specs/2026-11-09-admin-dashboard-design.md).
begin;
select plan(77);

select tests.create_user('aa-owner@t.local', 'Olive Owner') as owner \gset
select tests.create_user('aa-support@t.local', 'Sue Port') as support \gset
select tests.create_user('aa-ro@t.local', 'Rita Reader') as ro \gset
select tests.create_user('aa-nobody@t.local', 'No Body') as nobody \gset
insert into public.admin_users (user_id, role)
values (:'owner', 'owner'), (:'support', 'support'), (:'ro', 'readonly');

select tests.create_user('aa-ann@t.local', 'Ann Coach') as ann \gset
select tests.create_workspace('AA Alpha', :'ann') as ws \gset
select tests.create_user('aa-bea@t.local', 'Bea Coach') as bea \gset
select tests.create_workspace('AA Beta', :'bea') as ws_b \gset
select tests.create_user('aa-sam@t.local', 'Sam Lee') as sam \gset
select tests.add_client(:'ws', :'sam');
select tests.create_user('aa-kim@t.local', 'Kim Park') as kim \gset
select tests.add_client(:'ws', :'kim');
select tests.create_user('aa-lee@t.local', 'Lee Ray') as lee \gset
select tests.add_client(:'ws', :'lee');
update public.workspace_members set created_at = now() - interval '30 days' where user_id in (:'sam', :'kim');

-- Lee has data for "View as": today's workout (done), a meal, targets, a goal, a coach meal and a best.
select public.client_today(:'lee', :'ws') as lee_today \gset
select tests.create_workout(:'ws', 'AA Legs', :'lee', :'lee_today') as w_today \gset
select tests.create_log(:'ws', :'lee', :'w_today') as log_lee \gset
insert into public.meals (workspace_id, client_id, eaten_at, eaten_on, name, calories, protein_g)
values (:'ws', :'lee', now(), :'lee_today', 'AA Oats', 450, 20);
insert into public.nutrition_targets (workspace_id, client_id, calories, protein_g) values (:'ws', :'lee', 2200, 150);
insert into public.client_goals (workspace_id, client_id, goal) values (:'ws', :'lee', 'Run 10k');
insert into public.coach_meals (workspace_id, name, created_by) values (:'ws', 'AA Bowl', :'ann');
-- Narrowed Meals: one picked for Lee, one picked for others only (Lee does not see it).
select gen_random_uuid() as cm_lee \gset
insert into public.coach_meals (id, workspace_id, name, created_by, audience) values
  (:'cm_lee', :'ws', 'AA Wrap', :'ann', 'picked'), (gen_random_uuid(), :'ws', 'AA Hidden', :'ann', 'picked');
insert into public.coach_meal_shares (coach_meal_id, workspace_id, client_id, shared_by) values (:'cm_lee', :'ws', :'lee', :'ann');
select tests.create_exercise(null, 'AA Squat') as squat \gset
insert into public.personal_records (client_id, workspace_id, exercise_id, kind, value_kg, reps, log_id, achieved_at)
values (:'lee', :'ws', :'squat', 'heaviest', 100, 5, :'log_lee', now());

select tests.create_invite(:'ws', 'aa-new@t.local', 'New Person', :'ann', 'tok-aa-new-0000000000000') as inv_new \gset
select tests.create_invite(:'ws', 'aa-lee@t.local', 'Lee Ray', :'ann', 'tok-aa-lee-0000000000000') as inv_done \gset
update public.client_invites set accepted_at = now(), accepted_by = :'lee' where id = :'inv_done';

select ok(has_function_privilege('authenticated', 'public.admin_remove_client(uuid)', 'execute'),
  'admin_remove_client stays for one release (the old admin site''s Move calls it)');
select ok(not has_function_privilege('authenticated', 'private.remove_client_core(uuid, uuid, uuid)', 'execute'),
  'remove_client_core is not callable through the API');

-- readonly is denied for every action (and so are non-admins and aal1 support).
select tests.act_as_aal(:'ro', 'aal2');
select throws_ok(q, '42501', 'admin: not authorised', 'readonly denied: ' || q) from unnest(array[
  format('select public.admin_cancel_invite(%L)', :'inv_new'), format('select public.admin_move_client(%L, %L, %L)', :'kim', :'ws', :'ws_b'),
  format('select public.admin_log_action(%L, %L, %L)', 'password_reset', :'kim', '{}'),
  format('select public.admin_send_test_push(%L)', :'kim'), format('select public.admin_view_as_snapshot(%L)', :'kim'),
  format('select public.admin_log_timeline_view(%L)', :'kim')]) q;
reset role;
select tests.act_as_aal(:'nobody', 'aal2');
select throws_ok(q, '42501', 'admin: not authorised', 'non-admin denied: ' || q) from unnest(array[
  format('select public.admin_cancel_invite(%L)', :'inv_new'), format('select public.admin_move_client(%L, %L, %L)', :'kim', :'ws', :'ws_b'),
  format('select public.admin_log_action(%L, %L, %L)', 'password_reset', :'kim', '{}'),
  format('select public.admin_send_test_push(%L)', :'kim'), format('select public.admin_view_as_snapshot(%L)', :'kim'),
  format('select public.admin_log_timeline_view(%L)', :'kim')]) q;
reset role;
select tests.act_as_aal(:'support', 'aal1');
select throws_ok(q, '42501', 'admin: not authorised', 'aal1 support denied: ' || q) from unnest(array[
  format('select public.admin_cancel_invite(%L)', :'inv_new'), format('select public.admin_move_client(%L, %L, %L)', :'kim', :'ws', :'ws_b'),
  format('select public.admin_log_action(%L, %L, %L)', 'password_reset', :'kim', '{}'),
  format('select public.admin_send_test_push(%L)', :'kim'), format('select public.admin_view_as_snapshot(%L)', :'kim'),
  format('select public.admin_log_timeline_view(%L)', :'kim')]) q;
reset role;
select is((select count(*)::int from public.admin_audit_log), 0, 'denied calls write no audit rows');

-- admin_move_client removes Kim from the coach named (leaving a past_clients row identical to a coach removal: twins
-- Sam and Kim) and writes one move_client audit row; the invite that follows is not audited again.
select tests.act_as(:'ann');
select lives_ok(format('select public.remove_client(%L, %L)', :'ws', :'sam'), 'Ann removes Sam herself');
reset role;
select tests.act_as_aal(:'support', 'aal2');
select throws_ok(format('select public.admin_move_client(%L, %L, %L)', :'kim', :'ws', :'ws'), '22023',
  'admin: pick a different coach', 'moving to the same coach is refused');
select throws_ok(format('select public.admin_move_client(%L, %L, %L)', :'kim', :'ws', gen_random_uuid()), 'P0002',
  'admin: no such coach', 'moving to a workspace that does not exist is refused');
select lives_ok(format('select public.admin_move_client(%L, %L, %L)', :'kim', :'ws', :'ws_b'), 'support moves Kim');
select throws_ok(format('select public.admin_move_client(%L, %L, %L)', :'kim', :'ws', :'ws_b'), 'P0002',
  'admin: not a client of that coach', 'someone who is not a client of that coach cannot be moved from it');
reset role;
select results_eq(
  format($$select removed_by, joined_at, removed_at::date, split_part(email, '@', 2)
    from public.past_clients where user_id = %L$$, :'kim'),
  format($$select removed_by, joined_at, removed_at::date, split_part(email, '@', 2)
    from public.past_clients where user_id = %L$$, :'sam'),
  'admin_move_client leaves the same past_clients record as a coach removal (removed by the workspace owner)');
select results_eq(format('select email, first_name, last_name from public.past_clients where user_id = %L', :'kim'),
  $$values ('aa-kim@t.local'::text, 'Kim'::text, 'Park'::text)$$, 'Kim''s name and email are kept');
select is((select count(*)::int from public.workspace_members where user_id = :'kim'), 0, 'Kim no longer has a membership');
select results_eq(format($$select admin_id, target_user_id, details from public.admin_audit_log where action = 'move_client'$$),
  format($$values (%L::uuid, %L::uuid, '{"from_workspace_id": "%s", "to_workspace_id": "%s",
    "from_workspace_name": "AA Alpha", "to_workspace_name": "AA Beta"}'::jsonb)$$, :'support', :'kim', :'ws', :'ws_b'),
  'a move writes one move_client audit row');
select tests.act_as_aal(:'support', 'aal2');
select ok(public.admin_can_invite(:'ws_b', '{aa-kim@t.local}'), 'the move''s invite to the new coach is allowed');
reset role;
select is((select count(*)::int from public.admin_audit_log where action = 'resend_invite'), 0,
  'the move''s invite is not audited again');
select tests.act_as_aal(:'support', 'aal2');
select ok(public.admin_can_invite(:'ws_b', '{aa-kim@t.local}'), 'a later resend is allowed');
reset role;
select is((select count(*)::int from public.admin_audit_log where action = 'resend_invite'), 1,
  'a later resend is audited as usual');

-- A pending move covers only its own admin, workspace and the next 10 minutes; every other invite is audited.
reset role;
insert into private.admin_pending_moves (admin_id, user_id, workspace_id) values (:'support', :'kim', :'ws');
select tests.act_as_aal(:'support', 'aal2');
select ok(public.admin_can_invite(:'ws_b', '{aa-kim@t.local}'), 'invite to a workspace the pending move is not for');
reset role;
select is((select count(*)::int from public.admin_audit_log where action = 'resend_invite'), 2,
  'a pending move for a different workspace does not hide the invite');
insert into private.admin_pending_moves (admin_id, user_id, workspace_id, created_at)
values (:'support', :'kim', :'ws_b', now() - interval '11 minutes');
select tests.act_as_aal(:'support', 'aal2');
select ok(public.admin_can_invite(:'ws_b', '{aa-kim@t.local}'), 'invite after the pending move expired');
reset role;
select is((select count(*)::int from public.admin_audit_log where action = 'resend_invite'), 3,
  'an expired pending move does not hide the invite');
select tests.act_as_aal(:'owner', 'aal2');
select ok(public.admin_can_invite(:'ws', '{aa-kim@t.local}'), 'another admin invites to the pending move''s workspace');
reset role;
select is((select count(*)::int from public.admin_audit_log where action = 'resend_invite' and admin_id = :'owner'), 1,
  'a pending move by a different admin does not hide the invite');
select is((select count(*)::int from private.admin_pending_moves where admin_id = :'support' and workspace_id = :'ws'), 1,
  'another admin''s invite does not use up the pending move');

-- cancel only pending.
select tests.act_as_aal(:'support', 'aal2');
select lives_ok(format('select public.admin_cancel_invite(%L)', :'inv_new'), 'support cancels a pending invite');
select throws_ok(format('select public.admin_cancel_invite(%L)', :'inv_done'), 'P0002', 'admin: invite is not pending',
  'an accepted invite cannot be cancelled');
select throws_ok(format('select public.admin_cancel_invite(%L)', :'inv_new'), 'P0002', 'admin: invite is not pending',
  'cancelling twice reports not pending');
reset role;
select is((select count(*)::int from public.client_invites where id = :'inv_new'), 0, 'the pending invite is gone');
select is((select count(*)::int from public.client_invites where id = :'inv_done'), 1, 'the accepted invite is kept');
select results_eq($$select target_user_id, details - 'invite_id' from public.admin_audit_log where action = 'cancel_invite'$$,
  format($$values (null::uuid, '{"workspace_id": "%s", "email": "aa-new@t.local"}'::jsonb)$$, :'ws'),
  'cancel_invite writes one audit row');

-- test push row inserted.
select tests.act_as_aal(:'support', 'aal2');
select public.admin_send_test_push(:'lee') as push_id \gset
select throws_ok(format('select public.admin_send_test_push(%L)', :'lee'), 'P0001',
  'admin: test notification already sent, wait a minute', 'a second test push within 60 seconds is refused');
reset role;
select is((select count(*)::int from public.push_outbox where user_id = :'lee' and type = 'test'), 1,
  'the refused second test push queued nothing');
-- A minute later another one is fine.
update public.push_outbox set created_at = now() - interval '61 seconds' where id = :'push_id';
select tests.act_as_aal(:'support', 'aal2');
select public.admin_send_test_push(:'lee') as push_id2 \gset
reset role;
update public.push_outbox set created_at = now() where id = :'push_id';
delete from public.push_outbox where id = :'push_id2';
select set_config('request.jwt.claims', '', true);
-- (the audit log is append-only, so the second send's audit row stays; it is counted below)
select results_eq(format('select user_id, workspace_id, type, sent_at from public.push_outbox where id = %L', :'push_id'),
  format($$values (%L::uuid, %L::uuid, 'test'::text, null::timestamptz)$$, :'lee', :'ws'), 'test push row inserted');
select results_eq($$select target_user_id, details->>'push_id' from public.admin_audit_log where action = 'send_test_push' order by id limit 1$$,
  format($$values (%L::uuid, %L::text)$$, :'lee', :'push_id'), 'send_test_push writes an audit row with the push id');
select throws_ok($$insert into public.push_outbox (user_id, type, group_key) values (gen_random_uuid(), 'nope', 'x')$$,
  '23514', null, 'other unknown types are still refused');

-- log_action: only password_reset (a resend is audited by admin_can_invite, once).
select tests.act_as_aal(:'support', 'aal2');
select throws_ok(format('select public.admin_log_action(%L, %L, %L)', 'resend_invite', :'lee', '{}'), '22023',
  'admin: unknown action', 'log_action no longer accepts resend_invite');
select throws_ok(format('select public.admin_log_action(%L, %L, %L)', 'password_reset', gen_random_uuid(), '{}'), '22023',
  'admin: target is not a user', 'log_action rejects a target that is not a user');
select throws_ok(format('select public.admin_log_action(%L, %L, %L)', 'password_reset', :'lee',
    jsonb_build_object('note', repeat('x', 2100))), '22023',
  'admin: details too large', 'log_action rejects details over 2 KB');
select lives_ok(format('select public.admin_log_action(%L, null, %L)', 'password_reset', '{"email": "nobody@t.local"}'),
  'log_action accepts no target');
select lives_ok(format('select public.admin_log_action(%L, %L, %L)', 'password_reset', :'lee', '{"email": "aa-lee@t.local"}'),
  'support logs a password reset');
select throws_ok(format('select public.admin_log_action(%L, %L, %L)', 'drop_everything', :'lee', '{}'), '22023',
  'admin: unknown action', 'log_action rejects unknown action');
reset role;
select results_eq($$select target_user_id, details from public.admin_audit_log where action = 'password_reset' order by id$$,
  format($$values (null::uuid, '{"email": "nobody@t.local"}'::jsonb), (%L::uuid, '{"email": "aa-lee@t.local"}'::jsonb)$$, :'lee'),
  'password_reset writes one audit row per call; refused calls write none');

-- view as snapshot keys: a client with data.
select tests.act_as_aal(:'support', 'aal2');
select public.admin_view_as_snapshot(:'lee') as snap \gset
select public.admin_view_as_snapshot(:'kim') as snap_removed \gset
select lives_ok(format('select public.admin_log_timeline_view(%L)', :'lee'), 'support opens Lee''s timeline');
reset role;
select is((select array_agg(k order by k) from jsonb_object_keys(:'snap'::jsonb) k),
  array['bests', 'coach', 'coach_meals', 'goal', 'meals_today', 'profile', 'recent_logs', 'targets', 'today', 'week'],
  'view as snapshot keys');
select is(:'snap'::jsonb->'profile', '{"name": "Lee Ray", "units": "lb"}'::jsonb, 'snapshot: profile');
select is(:'snap'::jsonb->'coach', '{"name": "Ann Coach"}'::jsonb, 'snapshot: coach');
select is(:'snap'::jsonb->'today', format('{"date": "%s", "workouts": [{"id": "%s", "name": "AA Legs", "status": "done"}]}',
  :'lee_today', :'w_today')::jsonb, 'snapshot: today''s workout');
select is(:'snap'::jsonb->'week', '{"done": 1, "planned": 1}'::jsonb, 'snapshot: this week');
select is((select jsonb_agg(e - 'finished_at' - 'duration_s') from jsonb_array_elements(:'snap'::jsonb->'recent_logs') e),
  format('[{"id": "%s", "title": "AA Legs", "volume": null}]', :'log_lee')::jsonb, 'snapshot: recent logs');
select is((:'snap'::jsonb->'recent_logs'->0->>'duration_s')::int, 3000, 'snapshot: log duration in seconds');
select is(:'snap'::jsonb->'meals_today', '[{"name": "AA Oats", "kcal": 450, "protein_g": 20}]'::jsonb, 'snapshot: meals today');
select is(:'snap'::jsonb->'targets', '{"kcal": 2200, "protein_g": 150}'::jsonb, 'snapshot: targets');
select is(:'snap'::jsonb->'goal', '{"text": "Run 10k", "target_date": null}'::jsonb, 'snapshot: goal');
select is((:'snap'::jsonb->>'coach_meals')::int, 2, 'snapshot: the coach meals this client sees, not one picked for others');
select is((select jsonb_agg(e - 'at') from jsonb_array_elements(:'snap'::jsonb->'bests') e),
  '[{"exercise": "AA Squat", "weight": 100, "reps": 5}]'::jsonb, 'snapshot: bests');

-- view as snapshot keys: a removed client with no coach.
select is(:'snap_removed'::jsonb - 'today',
  '{"profile": {"name": "Kim Park", "units": "lb"}, "coach": null, "week": {"done": 0, "planned": 0}, "recent_logs": [],
    "meals_today": [], "targets": null, "goal": null, "coach_meals": 0, "bests": []}'::jsonb,
  'snapshot for a removed client: coach null, empty arrays');
select is(:'snap_removed'::jsonb->'today'->'workouts', '[]'::jsonb, 'snapshot for a removed client: no workouts today');
select ok((:'snap_removed'::jsonb->'today'->>'date') is not null, 'snapshot for a removed client: today still has a date');

-- each action wrote one audit row with the right action.
select results_eq('select action, count(*)::int from public.admin_audit_log group by action order by action',
  $$values ('cancel_invite'::text, 1), ('log_timeline_view', 1), ('move_client', 1), ('password_reset', 2),
    ('resend_invite', 4), ('send_test_push', 2), ('view_as_snapshot', 2)$$,
  'each action writes one audit row with the right action');
select results_eq($$select target_user_id from public.admin_audit_log where action = 'log_timeline_view'$$,
  format($$values (%L::uuid)$$, :'lee'), 'the timeline view is logged against the client');

select * from finish();
rollback;
