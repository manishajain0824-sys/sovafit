-- Coach read of a client's push state: one boolean, coach of that workspace only.
begin;
select plan(11);

select tests.create_user('cno-coach@t.local', 'Coach A') as coach \gset
select tests.create_workspace('CNO A', :'coach') as ws \gset
select tests.create_user('cno-coach2@t.local', 'Coach B') as coach2 \gset
select tests.create_workspace('CNO B', :'coach2') as ws2 \gset
select tests.create_user('cno-on@t.local', 'On Client') as c_on \gset
select tests.create_user('cno-nodev@t.local', 'No Device') as c_nodev \gset
select tests.create_user('cno-alloff@t.local', 'All Off') as c_off \gset
select tests.create_user('cno-other@t.local', 'Other Client') as c_other \gset
select tests.add_client(:'ws', :'c_on');
select tests.add_client(:'ws', :'c_nodev');
select tests.add_client(:'ws', :'c_off');
select tests.add_client(:'ws2', :'c_other');

insert into public.push_devices (token, user_id) values
  (repeat('a', 64), :'c_on'), (repeat('b', 64), :'c_off'), (repeat('c', 64), :'c_other');
insert into public.notification_prefs (user_id, disabled) values
  (:'c_off', array['workout_assigned', 'workout_changed', 'daily_reminder', 'coach_logged', 'still_training', 'message',
    'workout_comment', 'meal_comment', 'food_targets', 'community_coach_post', 'community_activity']);

select ok(not has_function_privilege('anon', 'public.client_notifications_on(uuid, uuid)', 'execute'),
  'anon cannot call it');
select ok(has_function_privilege('authenticated', 'public.client_notifications_on(uuid, uuid)', 'execute'),
  'authenticated can call it');

select tests.act_as(:'coach');
select is(public.client_notifications_on(:'ws', :'c_on'), true, 'coach: client with a device is on');
select is(public.client_notifications_on(:'ws', :'c_nodev'), false, 'coach: client with no device is off');
select is(public.client_notifications_on(:'ws', :'c_off'), false, 'coach: client with every type off is off');
select is(public.client_notifications_on(:'ws', :'c_other'), null, 'coach: another workspace''s client gives nothing');
select is(public.client_notifications_on(:'ws2', :'c_other'), null, 'coach: a workspace they do not coach gives nothing');
select is(public.client_notifications_on(:'ws', :'coach'), null, 'coach: a non-client (themselves) gives nothing');
reset role;

select tests.act_as(:'c_on');
select is(public.client_notifications_on(:'ws', :'c_on'), null, 'a client cannot use it, even on themselves');
reset role;

select tests.act_as(:'coach2');
select is(public.client_notifications_on(:'ws', :'c_on'), null, 'a coach of another workspace gets nothing');
reset role;

select tests.act_as(:'coach');
select is(public.client_notifications_on(:'ws', gen_random_uuid()), null, 'an unknown user gives nothing');
reset role;

select * from finish();
rollback;
