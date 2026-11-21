begin;
select plan(31);

-- Security audit H1: a client must not be able to list the other clients of their coach. They see their own profile,
-- their coach, and only the name and photo of people they meet in the community.

select tests.create_user('rp-coach-a@t.local', 'Coach Ay') as coach_a \gset
select tests.create_user('rp-a1@t.local', 'Ann One') as a1 \gset
select tests.create_user('rp-a2@t.local', 'Ben Two') as a2 \gset
select tests.create_user('rp-a3@t.local', 'Cat Three') as a3 \gset
select tests.create_user('rp-coach-b@t.local', 'Coach Bee') as coach_b \gset
select tests.create_user('rp-b1@t.local', 'Dee Bee') as b1 \gset
select tests.create_workspace('RP Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('RP Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_a', :'a3');
select tests.add_client(:'ws_b', :'b1');
select id as comm_a from public.communities where workspace_id = :'ws_a' \gset
update public.profiles set bio = 'Knee rehab', time_zone = 'Europe/Paris', avatar_path = id || '/avatar.webp'
where id in (:'a1', :'a2', :'a3', :'b1');
update public.profiles set bio = 'Coach bio' where id = :'coach_a';
insert into storage.objects (bucket_id, name, owner_id) values
  ('avatars', :'a1' || '/avatar.webp', :'a1'),
  ('avatars', :'a2' || '/avatar.webp', :'a2'),
  ('avatars', :'a3' || '/avatar.webp', :'a3'),
  ('avatars', :'b1' || '/avatar.webp', :'b1'),
  ('avatars', :'coach_a' || '/avatar.webp', :'coach_a');

-- Grants on the new objects.
select ok(not has_table_privilege('anon', 'public.community_profiles', 'select'), 'anon cannot read community_profiles');
select ok(not has_table_privilege('authenticated', 'public.community_profiles', 'insert')
  and not has_table_privilege('authenticated', 'public.community_profiles', 'update')
  and not has_table_privilege('authenticated', 'public.community_profiles', 'delete'),
  'community_profiles is read-only (an update through it would skip profiles RLS)');
select ok(not has_function_privilege('anon', 'public.community_member_count(uuid)', 'execute'),
  'anon cannot count members');

-- A2 posts; A1 comments on it. A3 does nothing in the community.
select tests.act_as(:'a2');
select public.create_community_post(gen_random_uuid(), :'comm_a', 'Hi all') as post_a2 \gset
reset role;
select tests.act_as(:'a1');
select lives_ok(format($$insert into public.community_comments (post_id, body) values (%L, 'Nice')$$, :'post_a2'),
  'A1 comments on A2''s post');

-- profiles as client A1
select is((select count(*)::int from public.profiles), 2, 'A1 lists only themselves and their coach');
select is((select bio from public.profiles where id = :'a1'), 'Knee rehab', 'A1 reads their own bio');
select is((select bio from public.profiles where id = :'coach_a'), 'Coach bio', 'A1 reads their coach''s bio');
select is((select count(*)::int from public.profiles where id = :'a2'), 0,
  'A1 cannot read the profile row (bio, time zone) of a co-client, even one who posted');
select is((select count(*)::int from public.profiles where id = :'a3'), 0, 'A1 cannot read a silent co-client');
select is((select count(*)::int from public.profiles where id in (:'b1', :'coach_b')), 0, 'A1 cannot read workspace B');

-- community_profiles as A1: the post author and the coach, never the silent co-client
select is((select first_name || ' ' || last_name from public.community_profiles where id = :'a2'), 'Ben Two',
  'A1 sees the post author''s name');
select is((select avatar_path from public.community_profiles where id = :'a2'), :'a2' || '/avatar.webp',
  'A1 sees the post author''s photo path');
select is((select count(*)::int from public.community_profiles where id = :'a3'), 0,
  'A1 cannot see a co-client who never posted');
select is((select count(*)::int from public.community_profiles where id = :'b1'), 0, 'A1 cannot see workspace B');
select is((select count(*)::int from public.community_profiles), 3, 'A1 sees themselves, the coach and the author');
select throws_ok(format($$update public.community_profiles set first_name = 'X' where id = %L$$, :'a2'), '42501', null,
  'A1 cannot rename someone through the view');

-- community_members as A1: own row and the coach only; the count comes from the function
select is((select count(*)::int from public.community_members where community_id = :'comm_a'), 2,
  'A1 sees only their own membership and the coach''s');
select is((select count(*)::int from public.community_members where user_id in (:'a2', :'a3')), 0,
  'A1 cannot list co-client members');
select is(public.community_member_count(:'comm_a'), 4, 'A1 still gets the member count');

-- avatars as A1
select is((select count(*)::int from storage.objects where bucket_id = 'avatars' and name = :'a2' || '/avatar.webp'), 1,
  'A1 can load the post author''s photo');
select is((select count(*)::int from storage.objects where bucket_id = 'avatars' and name = :'a3' || '/avatar.webp'), 0,
  'A1 cannot load a silent co-client''s photo');
select is((select count(*)::int from storage.objects where bucket_id = 'avatars' and name = :'coach_a' || '/avatar.webp'), 1,
  'A1 can load the coach''s photo');
select is((select count(*)::int from storage.objects where bucket_id = 'avatars' and name = :'b1' || '/avatar.webp'), 0,
  'A1 cannot load a photo from workspace B');
reset role;

-- A3 sees both authors in the community, but still not their profile rows.
select tests.act_as(:'a3');
select is((select count(*)::int from public.community_profiles where id in (:'a1', :'a2')), 2,
  'A3 sees the post and comment authors');
select is((select count(*)::int from public.profiles where id in (:'a1', :'a2')), 0, 'A3 still cannot read their profiles');
reset role;

-- Client of B sees nothing of A, and the count of A's community is hidden.
select tests.act_as(:'b1');
select is((select count(*)::int from public.community_profiles where id in (:'a1', :'a2', :'a3', :'coach_a')), 0,
  'B1 sees no one from workspace A');
select is(public.community_member_count(:'comm_a'), null, 'B1 cannot count A''s community');
reset role;

-- Coaches are unchanged.
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.profiles where id in (:'a1', :'a2', :'a3')), 3,
  'coach A reads every client profile');
select is((select bio from public.profiles where id = :'a3'), 'Knee rehab', 'coach A reads a client''s bio');
select is((select count(*)::int from public.community_members where community_id = :'comm_a'), 4,
  'coach A lists every member');
select is((select count(*)::int from storage.objects where bucket_id = 'avatars'
  and name in (:'a1' || '/avatar.webp', :'a2' || '/avatar.webp', :'a3' || '/avatar.webp')), 3,
  'coach A loads every client photo');
reset role;

select * from finish();
rollback;
