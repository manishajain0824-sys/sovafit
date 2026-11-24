-- Build 13: clients set their own profile photo in the app (avatars/{user id}/avatar.webp + avatar-thumb.webp and
-- profiles.avatar_path). No policy change was needed; this proves a client can write only their own photo and
-- their own avatar_path, never another person's (same workspace, their coach, or another workspace).
begin;
select plan(21);

select tests.create_user('coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('a2@t.local', 'Client A2') as a2 \gset
select tests.create_user('coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_b', :'b1');
insert into storage.objects (bucket_id, name, owner_id) values
  ('avatars', :'a2' || '/avatar.webp', :'a2'),
  ('avatars', :'coach_a' || '/avatar.webp', :'coach_a');
update public.profiles set avatar_path = :'a2' || '/avatar.webp' where id = :'a2';
update public.profiles set avatar_path = :'coach_a' || '/avatar.webp' where id = :'coach_a';

select tests.act_as(:'a1');

-- Storage: own folder only
select lives_ok(format($$insert into storage.objects (bucket_id, name, owner_id) values ('avatars', %L, %L)$$,
  :'a1' || '/avatar.webp', :'a1'), 'client uploads their own photo');
select lives_ok(format($$insert into storage.objects (bucket_id, name, owner_id) values ('avatars', %L, %L)$$,
  :'a1' || '/avatar-thumb.webp', :'a1'), 'client uploads their own thumbnail');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('avatars', %L)$$,
  :'a2' || '/avatar-thumb.webp'), '42501', null, 'client cannot upload into another client''s folder');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('avatars', %L)$$,
  :'coach_a' || '/avatar-thumb.webp'), '42501', null, 'client cannot upload into their coach''s folder');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('avatars', %L)$$,
  :'b1' || '/avatar.webp'), '42501', null, 'client cannot upload into another workspace''s client folder');

with u as (update storage.objects set metadata = '{}'::jsonb
    where bucket_id = 'avatars' and name = :'a2' || '/avatar.webp' returning 1)
select is((select count(*)::int from u), 0, 'client cannot overwrite another client''s photo');
with u as (update storage.objects set metadata = '{}'::jsonb
    where bucket_id = 'avatars' and name = :'coach_a' || '/avatar.webp' returning 1)
select is((select count(*)::int from u), 0, 'client cannot overwrite their coach''s photo');
with u as (update storage.objects set metadata = '{}'::jsonb
    where bucket_id = 'avatars' and name = :'a1' || '/avatar.webp' returning 1)
select is((select count(*)::int from u), 1, 'client can replace their own photo (upsert)');

select set_config('storage.allow_delete_query', 'true', true);
with d as (delete from storage.objects
    where bucket_id = 'avatars' and name = :'a2' || '/avatar.webp' returning 1)
select is((select count(*)::int from d), 0, 'client cannot delete another client''s photo');
with d as (delete from storage.objects
    where bucket_id = 'avatars' and name = :'coach_a' || '/avatar.webp' returning 1)
select is((select count(*)::int from d), 0, 'client cannot delete their coach''s photo');

-- profiles.avatar_path: own row, own folder
select lives_ok(format($$update public.profiles set avatar_path = %L where id = auth.uid()$$, :'a1' || '/avatar.webp'),
  'client points their profile at their own photo');
select throws_ok(format($$update public.profiles set avatar_path = %L where id = auth.uid()$$, :'a2' || '/avatar.webp'),
  '23514', null, 'client cannot point their profile at another person''s photo');
with u as (update public.profiles set avatar_path = :'a2' || '/avatar-thumb.webp' where id = :'a2' returning 1)
select is((select count(*)::int from u), 0, 'client cannot change another client''s avatar_path');
with u as (update public.profiles set avatar_path = null where id = :'coach_a' returning 1)
select is((select count(*)::int from u), 0, 'client cannot clear their coach''s avatar_path');
with u as (update public.profiles set avatar_path = null where id = :'b1' returning 1)
select is((select count(*)::int from u), 0, 'client cannot change another workspace''s client avatar_path');
reset role;

select is((select avatar_path from public.profiles where id = :'a2'), :'a2' || '/avatar.webp', 'other client''s avatar_path unchanged');
select is((select avatar_path from public.profiles where id = :'coach_a'), :'coach_a' || '/avatar.webp', 'coach''s avatar_path unchanged');
select is((select count(*)::int from storage.objects where bucket_id = 'avatars' and name in (:'a2' || '/avatar.webp', :'coach_a' || '/avatar.webp')),
  2, 'other people''s photo files still there');

-- Who sees the client's photo: their coach yes, another workspace no.
select tests.act_as(:'coach_a');
select is((select count(*)::int from storage.objects where bucket_id = 'avatars' and name = :'a1' || '/avatar-thumb.webp'),
  1, 'the client''s coach can read (sign) the client''s photo');
reset role;
select tests.act_as(:'b1');
select is((select count(*)::int from storage.objects where bucket_id = 'avatars' and name = :'a1' || '/avatar-thumb.webp'),
  0, 'someone in another workspace cannot read the client''s photo');
reset role;

-- Remove photo: the client clears their own avatar_path
select tests.act_as(:'a1');
select lives_ok($$update public.profiles set avatar_path = null where id = auth.uid()$$, 'client can remove their photo');
reset role;

select * from finish();
rollback;
