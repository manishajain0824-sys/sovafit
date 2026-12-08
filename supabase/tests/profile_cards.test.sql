begin;
select plan(30);

-- Community profile card (20261208150000_profile_cards.sql): owner-only table, earned-only shelf, capped bio, and
-- get_profile_card returning only switched-on fields to members of the same community.

select tests.create_user('pc-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('pc-a1@t.local', 'Ann One') as a1 \gset
select tests.create_user('pc-a2@t.local', 'Ben Two') as a2 \gset
select tests.create_user('pc-a3@t.local', 'Cat Three') as a3 \gset
select tests.create_user('pc-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('pc-b1@t.local', 'Dee Bee') as b1 \gset
select tests.create_workspace('PC Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('PC Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_a', :'a3');
select tests.add_client(:'ws_b', :'b1');
select id as comm_a from public.communities where workspace_id = :'ws_a' \gset
select id as comm_b from public.communities where workspace_id = :'ws_b' \gset

-- A1 earned a cat (shiny) and a dog here, and a fox with an earlier coach (workspace B rows stay there).
insert into public.sticker_awards (client_id, workspace_id, sticker_key, shiny) values
  (:'a1', :'ws_a', 'cat', true), (:'a1', :'ws_a', 'dog', false), (:'a1', :'ws_b', 'fox', false);
insert into public.client_stats (client_id, workspace_id, workouts, streak, streak_week)
  values (:'a1', :'ws_a', 17, 4, date_trunc('week', now())::date);
-- B1's private numbers in workspace B, and weight data nobody may ever see on a card.
insert into public.client_stats (client_id, workspace_id, workouts, streak) values (:'b1', :'ws_b', 99, 9);
-- A1 and A2 posted, so each can see the other in the community. A3 never posted, commented or reacted.
insert into public.community_posts (community_id, workspace_id, author_id, body) values
  (:'comm_a', :'ws_a', :'a1', 'Hi from Ann'), (:'comm_a', :'ws_a', :'a2', 'Hi from Ben');

-- ---------------------------------------------------------------------------------------------------------------
-- Table: RLS and checks
-- ---------------------------------------------------------------------------------------------------------------
select ok((select relrowsecurity from pg_class where oid = 'public.profile_cards'::regclass), 'profile_cards has RLS on');
select ok(not has_table_privilege('anon', 'public.profile_cards', 'select,insert,update,delete'), 'anon has no access');
select ok(not has_function_privilege('anon', 'public.get_profile_card(uuid, uuid)', 'execute'), 'anon can''t read cards');

select tests.act_as(:'a1');
select lives_ok($$
  insert into public.profile_cards (user_id, bio, shelf, show_member_since, show_streak, show_workouts, show_stickers,
    show_bio, show_shelf)
  values (auth.uid(), 'Early bird, coffee first', array['dog', 'cat', 'fox'], true, true, true, true, true, true)
$$, 'a member saves their own card with stickers they earned (any coach)');
select throws_ok($$ update public.profile_cards set shelf = array['cat', 'lion'] $$, '23514',
  'Only stickers you have earned can go on your shelf.', 'a sticker not earned can''t go on the shelf');
select throws_ok($$ update public.profile_cards set shelf = array['cat', 'cat'] $$, '23514',
  'A sticker can be on the shelf once.', 'no sticker twice');
select throws_ok($$ update public.profile_cards set shelf = array['cat','dog','fox','cat2','cat3','cat4','cat5'] $$,
  '23514', null, 'at most 6 on the shelf');
select throws_ok($$ update public.profile_cards set bio = repeat('a', 81) $$, '23514', null, 'bio is at most 80 characters');
select throws_ok($$ update public.profile_cards set bio = 'see https://example.com' $$, '23514', null, 'no links in the bio');
select throws_ok($$ update public.profile_cards set bio = E'two\nlines' $$, '23514', null, 'bio is one line');
select is((select count(*)::int from public.profile_cards), 1, 'a member reads their own row');

select tests.act_as(:'a2');
select is((select count(*)::int from public.profile_cards), 0, 'another member can''t read the table');
update public.profile_cards set bio = 'hacked' where user_id = :'a1';
select throws_ok(format($$ insert into public.profile_cards (user_id) values (%L) $$, :'a1'), '42501', null,
  'another member can''t write someone else''s card');

-- ---------------------------------------------------------------------------------------------------------------
-- get_profile_card
-- ---------------------------------------------------------------------------------------------------------------
select is(public.get_profile_card(:'a1', :'comm_a') - 'member_since',
  jsonb_build_object('user_id', :'a1', 'first_name', 'Ann', 'last_name', 'One', 'avatar_path', null, 'is_coach', false,
    'streak', 4, 'streak_week', date_trunc('week', now())::date, 'workouts', 17, 'stickers_discovered', 2,
    'bio', 'Early bird, coffee first',
    'shelf', jsonb_build_array(jsonb_build_object('key', 'dog', 'shiny', false), jsonb_build_object('key', 'cat', 'shiny', true))),
  'a member sees the switched-on fields, this workspace''s numbers only, and the update by someone else changed nothing');
select ok(public.get_profile_card(:'a1', :'comm_a') ? 'member_since', 'member since is there when switched on');
select ok(not (public.get_profile_card(:'a1', :'comm_a') ?| array['weight', 'weight_kg', 'body_fat', 'pain', 'notes', 'instagram']),
  'nothing about the body, health, pain or notes is ever returned');

select tests.act_as(:'a1');
select is(public.get_profile_card(:'a2', :'comm_a'),
  jsonb_build_object('user_id', :'a2', 'first_name', 'Ben', 'last_name', 'Two', 'avatar_path', null, 'is_coach', false),
  'by default a card shows only name and photo');
update public.profile_cards set show_workouts = false, show_streak = false, show_shelf = false, show_bio = false,
  show_stickers = false, show_member_since = false;

select tests.act_as(:'a2');
select is(public.get_profile_card(:'a1', :'comm_a'),
  jsonb_build_object('user_id', :'a1', 'first_name', 'Ann', 'last_name', 'One', 'avatar_path', null, 'is_coach', false),
  'hidden fields are not returned');
select is(public.get_profile_card(:'a3', :'comm_a'), null,
  'a client can''t look up a client they have never seen in the community');

select tests.act_as(:'coach_a');
select is(public.get_profile_card(:'a3', :'comm_a') ->> 'first_name', 'Cat', 'the coach sees any member''s card');
select is(public.get_profile_card(:'a1', :'comm_a') - 'user_id',
  jsonb_build_object('first_name', 'Ann', 'last_name', 'One', 'avatar_path', null, 'is_coach', false),
  '... the same card members see');

select tests.act_as(:'a1');
select is(public.get_profile_card(:'coach_a', :'comm_a') ->> 'is_coach', 'true', 'a client sees their coach''s card');
select is(public.get_profile_card(:'a1', :'comm_a') ->> 'first_name', 'Ann', 'a member sees their own card');

-- Another workspace.
select tests.act_as(:'b1');
select is(public.get_profile_card(:'a1', :'comm_a'), null, 'another workspace''s client can''t read the card');
select is(public.get_profile_card(:'a1', :'comm_b'), null, '... nor through their own community');
select tests.act_as(:'coach_b');
select is(public.get_profile_card(:'a1', :'comm_a'), null, 'another workspace''s coach can''t read the card');
select tests.act_as(:'a1');
select is(public.get_profile_card(:'b1', :'comm_b'), null, 'a client can''t read a card in another community');

-- Blocks and removal.
select tests.act_as(:'a2');
insert into public.community_blocks (workspace_id, blocked_id) values (:'ws_a', :'a1');
select is(public.get_profile_card(:'a1', :'comm_a'), null, 'a blocked member''s card isn''t shown');
reset role;
update public.community_members set removed_at = now() where community_id = :'comm_a' and user_id = :'a2';
select tests.act_as(:'a1');
select is(public.get_profile_card(:'a2', :'comm_a'), null, 'a member removed from the community has no card');

-- Account deletion.
reset role;
delete from auth.users where id = :'a1';
select is((select count(*)::int from public.profile_cards where user_id = :'a1'), 0, 'the card goes with the account');

select * from finish();
rollback;
