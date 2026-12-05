begin;
select plan(16);

-- Editing a community comment (20261204200000_edit_community_comment.sql): author only, any time, no notification,
-- edited_at set, same validation as posting, and a report keeps the words it was filed with.

select tests.create_user('ec-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('ec-a1@t.local', 'Ann One') as a1 \gset
select tests.create_user('ec-a2@t.local', 'Ben Two') as a2 \gset
select tests.create_user('ec-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('ec-b1@t.local', 'Dee Bee') as b1 \gset
select tests.create_workspace('EC Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('EC Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_b', :'b1');
select id as comm_a from public.communities where workspace_id = :'ws_a' \gset
select gen_random_uuid() as p1 \gset

select tests.act_as(:'a2');
select public.create_community_post(:'p1', :'comm_a', 'A post');
reset role;

select tests.act_as(:'a1');
insert into public.community_comments (post_id, body) values (:'p1', 'Origial text') returning id as c1 \gset
select is((select edited_at from public.community_comments where id = :'c1'), null, 'a new comment is not edited');
reset role;

-- Someone reports it before the edit.
select tests.act_as(:'a2');
select public.report_community_content('spam', null, :'c1') as rep \gset
reset role;
select count(*)::int as notes_before from public.community_notifications \gset

select tests.act_as(:'a1');
select ok(not has_table_privilege('authenticated', 'public.community_comments', 'update'),
  'comments cannot be updated directly, only through the function');
select isnt(public.edit_community_comment(:'c1', '  Original text  '), null, 'the author edits (words trimmed)');
select results_eq(format($$select body, edited_at is not null from public.community_comments where id = %L$$, :'c1'),
  $$values ('Original text'::text, true)$$, 'the new words are saved and edited_at is set');
select is(public.edit_community_comment(:'c1', 'Original text'), (select edited_at from public.community_comments where id = :'c1'),
  'saving the same words is not another edit');
select throws_ok(format($$select public.edit_community_comment(%L, '   ')$$, :'c1'), '23514', null, 'blank words are refused');
select throws_ok(format($$select public.edit_community_comment(%L, %L)$$, :'c1', repeat('x', 1001)), '23514', null,
  'over 1000 characters is refused');
select lives_ok(format($$select public.edit_community_comment(%L, %L)$$, :'c1', repeat('x', 1000)), '1000 characters is fine');
select public.edit_community_comment(:'c1', 'Original text');
reset role;

select tests.act_as(:'a2');
select throws_ok(format($$select public.edit_community_comment(%L, 'Hijacked')$$, :'c1'), '42501', null,
  'another member cannot edit it');
reset role;

select tests.act_as(:'coach_a');
select throws_ok(format($$select public.edit_community_comment(%L, 'Coach edit')$$, :'c1'), '42501', null,
  'not even the coach edits a client''s words');
reset role;

select tests.act_as(:'b1');
select throws_ok(format($$select public.edit_community_comment(%L, 'Other workspace')$$, :'c1'), '42501', null,
  'a member of another workspace cannot edit it');
reset role;

select tests.act_as(:'coach_b');
select throws_ok(format($$select public.edit_community_comment(%L, 'Other coach')$$, :'c1'), '42501', null,
  'another workspace''s coach cannot edit it');
reset role;

select ok(not has_function_privilege('anon', 'public.edit_community_comment(uuid, text)', 'execute'), 'anon cannot edit');
select is((select body from public.community_comments where id = :'c1'), 'Original text', 'nothing refused changed the comment');

select is((select count(*)::int from public.community_notifications), :'notes_before'::int, 'editing sends no notification');
select is((select target_body from public.community_reports where id = :'rep'), 'Origial text',
  'the report keeps the words it was filed with');

select * from finish();
rollback;
