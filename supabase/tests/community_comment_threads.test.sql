begin;
select plan(38);

-- Comment threads (20261204300000_comment_threads.sql): one level of replies, the same insert path as comments,
-- stubs for deleted comments with replies, and who is told about a reply.

select tests.create_user('ct-coach@t.local', 'Coach A') as coach_a \gset
select tests.create_user('ct-a1@t.local', 'Ann One') as a1 \gset
select tests.create_user('ct-a2@t.local', 'Ben Two') as a2 \gset
select tests.create_user('ct-a3@t.local', 'Cy Three') as a3 \gset
select tests.create_user('ct-a4@t.local', 'Di Four') as a4 \gset
select tests.create_user('ct-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('ct-b1@t.local', 'Eve Bee') as b1 \gset
select tests.create_workspace('CT Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('CT Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_a', :'a3');
select tests.add_client(:'ws_a', :'a4');
select tests.add_client(:'ws_b', :'b1');
select id as comm_a from public.communities where workspace_id = :'ws_a' \gset
select id as comm_b from public.communities where workspace_id = :'ws_b' \gset
select gen_random_uuid() as p1 \gset
select gen_random_uuid() as p2 \gset
select gen_random_uuid() as pb \gset

-- a1 posts p1 and p2; a2 comments (top); b1 has a post in the other workspace.
select tests.act_as(:'a1');
select public.create_community_post(:'p1', :'comm_a', 'Post one');
select public.create_community_post(:'p2', :'comm_a', 'Post two');
reset role;
select tests.act_as(:'b1');
select public.create_community_post(:'pb', :'comm_b', 'Other workspace');
reset role;

select tests.act_as(:'a2');
insert into public.community_comments (post_id, body) values (:'p1', 'Top by Ben') returning id as top1 \gset
insert into public.community_comments (post_id, body) values (:'p2', 'Top on post two') returning id as top_p2 \gset
reset role;

-- 1. parent rules --------------------------------------------------------------------------------------------------
select tests.act_as(:'a3');
select lives_ok(format($$insert into public.community_comments (post_id, body, parent_id) values (%L, 'Reply by Cy', %L)$$, :'p1', :'top1'),
  'a member replies to a top-level comment');
select is((select parent_id from public.community_comments where body = 'Reply by Cy'), :'top1'::uuid, 'the reply hangs under it');
select throws_ok(format($$insert into public.community_comments (post_id, body, parent_id) values (%L, 'Wrong post', %L)$$, :'p1', :'top_p2'),
  '42501', null, 'a parent from another post is refused');
select throws_ok(format($$insert into public.community_comments (post_id, body, parent_id) values (%L, 'Nowhere', %L)$$, :'p1', gen_random_uuid()),
  '42501', null, 'a parent that does not exist is refused');
select ok(not has_column_privilege('authenticated', 'public.community_comments', 'mention_user_id', 'insert')
  and not has_column_privilege('authenticated', 'public.community_comments', 'deleted_at', 'insert'),
  'mention_user_id and deleted_at cannot be set by the caller');
reset role;
select id as r1 from public.community_comments where body = 'Reply by Cy' \gset

-- replying to a reply goes under the same top-level comment and names its author
select tests.act_as(:'a4');
insert into public.community_comments (post_id, body, parent_id) values (:'p1', 'agreed', :'r1') returning id as r2 \gset
reset role;
select is((select parent_id from public.community_comments where id = :'r2'), :'top1'::uuid, 'a reply to a reply is moved under the top-level comment (one level only)');
select is((select mention_user_id from public.community_comments where id = :'r2'), :'a3'::uuid, 'and records who was answered');
select is((select mention_user_id from public.community_comments where id = :'r1'), null, 'a reply to a top-level comment mentions nobody');
select ok(not exists (select 1 from public.community_comments c join public.community_comments p on p.id = c.parent_id where p.parent_id is not null), 'no reply has a reply');
select tests.act_as(:'a2');
select throws_ok(format($$update public.community_comments set parent_id = %L where id = %L$$, :'r1', :'top1'), '42501', null, 'parent_id cannot be changed by a client');
reset role;

-- another workspace sees nothing and cannot reply
select tests.act_as(:'b1');
select is((select count(*)::int from public.community_comments where post_id = :'p1'), 0, 'another workspace sees no replies');
select throws_ok(format($$insert into public.community_comments (post_id, body, parent_id) values (%L, 'Outsider', %L)$$, :'p1', :'top1'),
  '42501', null, 'another workspace cannot reply');
reset role;

-- 2. notifications -------------------------------------------------------------------------------------------------
-- r1 (Cy -> Ben's comment): Ben gets a reply notice, Ann (post author) a comment notice, Cy nothing.
select is((select count(*)::int from public.community_notifications where comment_id = :'r1' and recipient_id = :'a2' and kind = 'reply'), 1, 'the parent author is told of the reply');
select is((select count(*)::int from public.community_notifications where comment_id = :'r1' and recipient_id = :'a1' and kind = 'comment'), 1, 'the post author gets the usual comment notice');
select is((select count(*)::int from public.community_notifications where comment_id = :'r1' and recipient_id = :'a3'), 0, 'the replier is not told');
-- r2 (Di -> Cy's reply): Ben (top author) and Cy (mentioned) get reply notices, Ann the comment notice.
select is((select count(*)::int from public.community_notifications where comment_id = :'r2' and kind = 'reply'), 2, 'the top-level author and the mentioned person are each told once');
select is((select count(*)::int from public.community_notifications where comment_id = :'r2' and kind = 'reply' and recipient_id = :'a3'), 1, 'the mentioned person is told');
select is((select count(*)::int from public.community_notifications where comment_id = :'r2' and recipient_id = :'a1'), 1, 'the post author is told once');

-- the post author who is also the parent's author gets only the reply notice
select tests.act_as(:'a1');
insert into public.community_comments (post_id, body) values (:'p1', 'Top by Ann') returning id as top_ann \gset
reset role;
select tests.act_as(:'a2');
insert into public.community_comments (post_id, body, parent_id) values (:'p1', 'Reply to Ann', :'top_ann') returning id as r3 \gset
reset role;
select results_eq(format($$select kind from public.community_notifications where comment_id = %L and recipient_id = %L$$, :'r3', :'a1'),
  $$values ('reply'::text)$$, 'the post author who wrote the parent gets one notice, the reply one, not a duplicate');

-- blocks: Ben blocks Cy, so Cy's later reply does not notify Ben
select tests.act_as(:'a2');
insert into public.community_blocks (workspace_id, blocked_id) values (:'ws_a', :'a3');
reset role;
select tests.act_as(:'a3');
insert into public.community_comments (post_id, body, parent_id) values (:'p1', 'Second by Cy', :'top1') returning id as r4 \gset
reset role;
select is((select count(*)::int from public.community_notifications where comment_id = :'r4' and recipient_id = :'a2'), 0, 'someone who blocked the replier is not notified');
-- Cy cannot see Ben's blocked-by... Ben blocked Cy: Ben cannot reply to Cy's reply (block wins)
select tests.act_as(:'a2');
select throws_ok(format($$insert into public.community_comments (post_id, body, parent_id) values (%L, 'Reply to blocked', %L)$$, :'p1', :'r1'),
  '42501', null, 'you cannot reply to someone you blocked');
select is((select count(*)::int from public.community_comments where id = :'r1'), 0, 'and their replies are hidden from you');
reset role;

-- blocks reach the top-level author: Di blocks Ben (top1's author), so Di cannot reply to Cy's reply under Ben's comment
select tests.act_as(:'a4');
insert into public.community_blocks (workspace_id, blocked_id) values (:'ws_a', :'a2');
select throws_ok(format($$insert into public.community_comments (post_id, body, parent_id) values (%L, 'Via a reply', %L)$$, :'p1', :'r1'),
  '42501', null, 'a reply to a reply is refused when the top-level author is blocked');
delete from public.community_blocks where blocker_id = :'a4';
reset role;

-- push: a reply queues one grouped activity push for the parent's author (Ann here), not the replier
select is((select count(*)::int from public.push_outbox where user_id = :'a1' and data ->> 'activity' = 'reply'), 1, 'a reply queues a community push for its recipient');

-- 3. rate limit ----------------------------------------------------------------------------------------------------
select tests.act_as(:'a4');
select lives_ok(format($$insert into public.community_comments (post_id, body, parent_id) select %L, 'r' || g, %L from generate_series(1, 29) g$$, :'p1', :'top1'),
  'a client replies 29 more times in a minute (30 comments and replies together)');
select throws_ok(format($$insert into public.community_comments (post_id, body, parent_id) values (%L, 'more', %L)$$, :'p1', :'top1'),
  'PT429', 'rate_limited', 'replies share the comment rate limit');
reset role;

-- 4. delete: stub when replies exist, real delete otherwise ---------------------------------------------------------
select tests.act_as(:'a2');
select lives_ok(format($$delete from public.community_comments where id = %L$$, :'top_ann'), 'someone else''s delete runs without error but deletes nothing');
reset role;
select is((select count(*)::int from public.community_comments where id = :'top_ann'), 1, 'someone else''s comment is not deleted');

select tests.act_as(:'a2');
delete from public.community_comments where id = :'top1';
reset role;
select results_eq(format($$select body, deleted_at is not null from public.community_comments where id = %L$$, :'top1'),
  $$values ('[deleted]'::text, true)$$, 'deleting a comment that has replies leaves a stub, its words gone');
select cmp_ok((select count(*)::int from public.community_comments where parent_id = :'top1'), '>', 0, 'its replies stay');
select throws_ok(format($$insert into public.community_comments (post_id, body, parent_id) values (%L, 'To a stub', %L)$$, :'p1', :'top1'),
  '22023', null, 'nobody replies to the stub itself');
select tests.act_as(:'a2');
select throws_ok(format($$select public.edit_community_comment(%L, 'Back from the dead')$$, :'top1'), '42501', null, 'a stub cannot be edited');
reset role;
select tests.act_as(:'a4');
select throws_ok(format($$insert into public.community_reactions (comment_id, reaction) values (%L, 'fire')$$, :'top1'), '42501', null, 'a stub cannot be reacted to');
select throws_ok(format($$select public.report_community_content('spam', null, %L)$$, :'top1'), '42501', null, 'a stub cannot be reported');
reset role;

-- deleting every reply removes the stub (a coach deletes: moderation uses the same path)
select tests.act_as(:'coach_a');
delete from public.community_comments where parent_id = :'top1';
reset role;
select is((select count(*)::int from public.community_comments where id = :'top1'), 0, 'when the last reply goes the stub goes too');

-- a comment with no replies is deleted for real
select tests.act_as(:'a2');
delete from public.community_comments where id = :'top_p2';
reset role;
select is((select count(*)::int from public.community_comments where id = :'top_p2'), 0, 'a comment without replies is deleted for real');

-- deleting the post removes stubs and replies with it
select tests.act_as(:'a1');
insert into public.community_comments (post_id, body) values (:'p2', 'Top on p2') returning id as t2 \gset
reset role;
select tests.act_as(:'a2');
insert into public.community_comments (post_id, body, parent_id) values (:'p2', 'Reply on p2', :'t2');
reset role;
select tests.act_as(:'a1');
delete from public.community_comments where id = :'t2';
select lives_ok(format($$delete from public.community_posts where id = %L$$, :'p2'), 'deleting the post works with a stub in it');
reset role;
select is((select count(*)::int from public.community_comments where post_id = :'p2'), 0, 'the post''s stubs and replies went with it');

select * from finish();
rollback;
