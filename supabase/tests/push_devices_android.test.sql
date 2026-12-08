-- Android devices (migration 20261208300000_push_devices_android.sql): FCM tokens, platform rules, the sender context
-- keeps iOS and Android apart, and the FCM token cache stays service-role only.
begin;
select plan(32);

select tests.create_user('pda-coach@t.local', 'Coach') as coach \gset
select tests.create_workspace('PDA Coaching', :'coach') as ws \gset
select tests.create_user('pda-sam@t.local', 'Sam') as sam \gset
select tests.add_client(:'ws', :'sam');
select tests.create_user('pda-kim@t.local', 'Kim') as kim \gset
select tests.add_client(:'ws', :'kim');
select tests.create_user('pda-eve@t.local', 'Eve') as eve \gset
select tests.add_client(:'ws', :'eve');

-- An FCM token: opaque, mixed case, with a colon, 163 characters.
\set fcm '''dQw4w9WgXcQ:APA91bH-Ab_CdEfGhIjKlMnOpQrStUvWxYz0123456789-abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_0123456789abcdefghijklmnopqrstuvwxyzABCDEFGH'''
\set fcm2 '''eXyZ:APA91b' `printf 'Q%.0s' $(seq 120)` ''''
\set ios_tok '''' `printf 'b%.0s' $(seq 64)` ''''
\set secret '''phone-secret-0123456789abcdefghijklmnop'''
\set wrong '''attacker-secret-0123456789abcdefghijklm'''

-- Structure and privileges.
select ok(has_function_privilege('authenticated', 'public.register_push_device(text, text, text, integer, text)', 'execute'),
  'authenticated can register');
select ok(not has_function_privilege('anon', 'public.register_push_device(text, text, text, integer, text)', 'execute'),
  'anon cannot register');
select hasnt_function('public', 'register_push_device', array['text', 'text', 'text', 'integer'],
  'the four-argument version is gone (no ambiguity)');
select ok(not has_column_privilege('authenticated', 'public.push_devices', 'secret_hash', 'select'), 'clients cannot read the secret hash');
select ok(has_column_privilege('authenticated', 'public.push_devices', 'platform', 'select'), 'clients can read their platform');
select table_privs_are('public', 'push_sender_state', 'authenticated', array[]::text[], 'authenticated: nothing on the sender state');
select table_privs_are('public', 'push_sender_state', 'anon', array[]::text[], 'anon: nothing on the sender state');
select ok(not has_column_privilege('authenticated', 'public.push_sender_state', 'fcm_access_token', 'select')
  and not has_column_privilege('authenticated', 'public.push_sender_state', 'fcm_token_expires_at', 'select')
  and not has_column_privilege('authenticated', 'public.push_sender_state', 'fcm_key_id', 'select'),
  'authenticated cannot read the FCM token cache');
select ok(has_column_privilege('service_role', 'public.push_sender_state', 'fcm_access_token', 'update'),
  'the sender (service role) can store the FCM token');
select ok(not has_function_privilege('anon', 'public.push_user_context(uuid[])', 'execute')
  and not has_function_privilege('authenticated', 'public.push_user_context(uuid[])', 'execute'), 'clients cannot read push context');

-- Android registration.
select tests.act_as(:'sam');
select lives_ok(format('select public.register_push_device(p_token => %L, p_app_version => %L, p_secret => %L, p_app_build => 20, p_platform => %L)',
  :fcm, '1.0.0', :secret, 'android'), 'sam registers an FCM token');
reset role;
select is((select platform from public.push_devices where token = :fcm), 'android', 'stored as android');
select is((select token from public.push_devices where user_id = :'sam'), :fcm, 'kept verbatim (upper case and colon)');

select tests.act_as(:'sam');
select throws_ok(format('select public.register_push_device(p_token => %L, p_app_version => %L, p_platform => %L)',
  :fcm, '1.0.0', 'ios'), '22023', 'this push token belongs to another platform', 'a token never switches platform');
select throws_ok(format('select public.register_push_device(p_token => %L, p_app_version => %L, p_platform => %L)',
  :fcm2, '1.0.0', 'windows'), '22023', 'unknown platform', 'an unknown platform is refused');
select throws_ok(format('select public.register_push_device(p_token => %L, p_app_version => %L, p_platform => %L)',
  'short:token', '1.0.0', 'android'), '23514', null, 'a too-short FCM token is refused');
select throws_ok(format('select public.register_push_device(p_token => %L, p_app_version => %L, p_platform => %L)',
  repeat('a', 90) || ' ' || repeat('b', 20), '1.0.0', 'android'), '23514', null, 'an FCM token with a space is refused');
select throws_ok(format('select public.register_push_device(p_token => %L, p_app_version => %L, p_platform => %L)',
  :fcm2, '1.0.0', 'ios'), '23514', null, 'an FCM-shaped token sent as ios still fails the iOS rule');
-- iOS rules unchanged: upper-case hex is still refused for iOS.
select throws_ok(format('select public.register_push_device(%L, %L)', upper(:ios_tok), '1.0.0'), '23514', null,
  'iOS tokens are still lower-case hex only');
-- Old phones: 4 named arguments, no platform: stored as ios.
select lives_ok(format('select public.register_push_device(p_token => %L, p_app_version => %L, p_secret => %L, p_app_build => 18)',
  :ios_tok, '1.0.0', :secret), 'an old build (4 named args) still registers');
reset role;
select is((select platform from public.push_devices where token = :ios_tok), 'ios', 'and its device is ios');

-- Install secret rules apply to android tokens too.
select tests.act_as(:'eve');
select throws_ok(format('select public.register_push_device(p_token => %L, p_app_version => %L, p_secret => %L, p_platform => %L)',
  :fcm, '1.0.0', :wrong, 'android'), '42501', null, 'eve with the wrong secret cannot take an android token');
select throws_ok(format('select public.register_push_device(p_token => %L, p_app_version => %L, p_platform => %L)',
  :fcm, '1.0.0', 'android'), '42501', null, 'nor without a secret');
-- RLS: eve sees none of sam's devices.
select is((select count(*)::int from public.push_devices), 0, 'eve sees no one else''s devices');
reset role;
select tests.act_as(:'kim');
select lives_ok(format('select public.register_push_device(p_token => %L, p_app_version => %L, p_secret => %L, p_platform => %L)',
  :fcm, '1.0.1', :secret, 'android'), 'the same phone (same secret) moves to kim');
reset role;
select is((select user_id from public.push_devices where token = :fcm), :'kim'::uuid, 'now kim''s');

-- Sender context: iOS tokens only in tokens/builds, Android in android_tokens/android_builds.
select tests.act_as(:'kim');
select lives_ok(format('select public.register_push_device(p_token => %L, p_app_version => %L, p_app_build => 21, p_platform => %L)',
  :fcm2, '1.0.1', 'android'), 'kim adds a second android phone');
select lives_ok(format('select public.register_push_device(p_token => %L, p_app_version => %L, p_app_build => 19)',
  repeat('c', 64), '1.0.1'), 'and an iPhone');
reset role;
update public.push_devices set updated_at = now() - interval '1 hour' where token = :fcm;
select results_eq(
  format($$select tokens, builds, android_tokens, android_builds from public.push_user_context(array[%L]::uuid[])$$, :'kim'),
  format($$values (array[%L]::text[], array[19]::int[], array[%L, %L]::text[], array[21, null]::int[])$$, repeat('c', 64), :fcm2, :fcm),
  'tokens/builds are iOS only; android_tokens/android_builds aligned, newest first');
select results_eq(
  format($$select tokens, android_tokens from public.push_user_context(array[%L]::uuid[])$$, :'sam'),
  format($$values (array[%L]::text[], '{}'::text[])$$, :ios_tok),
  'an iOS-only user has no android tokens');

-- finish_push_batch deletes a dead FCM token by value, like an APNs one.
select lives_ok(format($$select public.finish_push_batch('[]'::jsonb, array[%L])$$, :fcm2), 'finish removes a dead FCM token');
select is((select count(*)::int from public.push_devices where token = :fcm2), 0, 'gone');

select * from finish();
rollback;
