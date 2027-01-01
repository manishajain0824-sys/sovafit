begin;
select plan(67);

-- The recipe post card and recipe reports (20261230930000_community_recipe_posts.sql). Workspace A: coach A, clients
-- A1 (sharer), A2 (reporter), A3. Workspace B: coach B, client B1.
select tests.create_user('rp-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('rp-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('rp-a2@t.local', 'Client A2') as a2 \gset
select tests.create_user('rp-a3@t.local', 'Client A3') as a3 \gset
select tests.create_user('rp-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('rp-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('RP A', :'coach_a') as ws_a \gset
select tests.create_workspace('RP B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_a', :'a3');
select tests.add_client(:'ws_b', :'b1');
select id as comm_a from public.communities where workspace_id = :'ws_a' and is_default \gset
select gen_random_uuid() as r1, gen_random_uuid() as r2, gen_random_uuid() as ph1, gen_random_uuid() as ph1b,
  gen_random_uuid() as post1, gen_random_uuid() as post2, gen_random_uuid() as post3, gen_random_uuid() as post4,
  gen_random_uuid() as again, gen_random_uuid() as other \gset
select :'ws_a' || '/' || :'r1' || '-' || :'ph1' as photo, :'ws_a' || '/' || :'r1' || '-' || :'ph1b' as new_photo \gset
update public.app_config set ios_min_build = 30, community_recipes_min_build = 30;

-- ---------------------------------------------------------------------------------------------------------------
-- Structure
-- ---------------------------------------------------------------------------------------------------------------
select has_column('public', 'community_reports', 'share_id', 'reports can name a shared recipe');
select ok((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p
    where p.oid = to_regprocedure('public.report_community_recipe(uuid, text, text)')),
  'report_community_recipe is security definer with an empty search_path');
select ok(not has_function_privilege('anon', 'public.report_community_recipe(uuid, text, text)', 'execute')
  and not has_function_privilege('service_role', 'public.report_community_recipe(uuid, text, text)', 'execute')
  and has_function_privilege('authenticated', 'public.report_community_recipe(uuid, text, text)', 'execute'),
  'only signed-in users report');
select ok(not has_function_privilege('anon', 'public.build_community_card(uuid, uuid, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.build_community_card(uuid, uuid, jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.resolve_community_report(uuid, text)', 'execute'),
  'the replaced functions keep their grants');
select throws_ok(format($$insert into public.community_posts (community_id, workspace_id, author_id, card)
  values (%L, %L, %L, '{"kind":"other"}')$$, :'comm_a', :'ws_a', :'a1'), '23514', null, 'other card kinds stay refused');
select throws_ok(format($$insert into public.community_reports (workspace_id, community_id, target_kind, reason)
  values (%L, %L, 'chat', 'spam')$$, :'ws_a', :'comm_a'), '23514', null, 'other report kinds stay refused');

-- Two recipes of A1: r1 with a photo and notes, r2 without a photo.
select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
set local role service_role;
select public.cache_external_food('{"kind":"usda","source_id":"990001","name":"RP oats","kcal":400,"protein":10,"carbs":60,"fat":6}'::jsonb) as oats \gset
reset role;
insert into storage.objects (bucket_id, name) values
  ('recipe-photos', :'photo' || '.webp'), ('recipe-photos', :'photo' || '-thumb.webp'),
  ('recipe-photos', :'new_photo' || '.webp'), ('recipe-photos', :'new_photo' || '-thumb.webp');
select set_config('app.ings', format('[{"food_version_id":"%s","serving_label":"g","quantity":100}]', :'oats'), true);
select tests.act_as(:'a1');
select public.save_recipe(json_build_object('workspace_id', :'ws_a', 'id', :'r1', 'name', 'RP porridge', 'yield_servings', 2,
  'description', 'Warm and quick', 'how_to', 'Boil and stir', 'notes', 'PRIVATE NOTE', 'prep_minutes', 10,
  'cook_minutes', 15,
  'photo', json_build_object('path', :'photo' || '.webp', 'thumb_path', :'photo' || '-thumb.webp', 'width', 800,
    'height', 600))::jsonb, current_setting('app.ings')::jsonb);
select public.save_recipe(json_build_object('workspace_id', :'ws_a', 'id', :'r2', 'name', 'RP bowl', 'yield_servings', 1)::jsonb,
  current_setting('app.ings')::jsonb);

-- ---------------------------------------------------------------------------------------------------------------
-- Share makes the post
-- ---------------------------------------------------------------------------------------------------------------
select (public.share_community_recipe(:'r1', :'post1', '  Try this  ')).id as s1 \gset
reset role;
select is((select row(community_id, workspace_id, author_id, body, image_count)::text from public.community_posts
    where id = :'post1'),
  row(:'comm_a'::uuid, :'ws_a'::uuid, :'a1'::uuid, 'Try this'::text, 0)::text, 'share creates the post with its words');
select is((select card from public.community_posts where id = :'post1'),
  jsonb_build_object('kind', 'recipe', 'shareId', :'s1', 'name', 'RP porridge', 'kcal', 200, 'proteinG', 5,
    'prepMinutes', 10, 'cookMinutes', 15, 'servings', 2, 'thumbPath', :'photo' || '-thumb.webp'),
  'the card has name, kcal and protein per serving, the times, servings and the thumbnail, nothing else');
select tests.act_as(:'a1');
select public.share_community_recipe(:'r1', :'post1', 'Try this');
reset role;
select is((select count(*)::int from public.community_posts where community_id = :'comm_a'), 1, 'a retry adds no post');
select tests.act_as(:'a2');
select is((select count(*)::int from public.community_posts where id = :'post1'), 1, 'a member sees the post');
select tests.act_as(:'b1');
select is((select count(*)::int from public.community_posts where id = :'post1'), 0, 'another workspace does not');

-- A post id that is already a post: nothing is shared.
select tests.act_as(:'a1');
select public.create_community_post(:'other', :'comm_a', 'just words');
select throws_ok(format('select public.share_community_recipe(%L, %L)', :'r2', :'other'), '22023', 'post_id_used',
  'a post id already used by a post is refused');
select is((select count(*)::int from public.community_recipes where recipe_id = :'r2'), 0, 'and nothing was shared');
select (public.share_community_recipe(:'r2', :'post2')).id as s2 \gset
reset role;
select is((select row(body, card -> 'thumbPath')::text from public.community_posts where id = :'post2'),
  row(''::text, 'null'::jsonb)::text, 'a recipe without a photo posts with a null thumbnail and no words');
select is((select jsonb_build_array(card -> 'prepMinutes', card -> 'cookMinutes', card -> 'servings')
    from public.community_posts where id = :'post2'), '[null, null, 1]'::jsonb,
  'a recipe without times posts with null times');

-- ---------------------------------------------------------------------------------------------------------------
-- The card from create_community_post: the caller's own live share only
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'a1');
select lives_ok(format($$select public.create_community_post(%L, %L, 'again', '{"kind":"recipe","shareId":"%s"}')$$,
  :'again', :'comm_a', :'s1'), 'the sharer can post their live share again');
select throws_ok(format($$select public.create_community_post(gen_random_uuid(), %L, '', '{"kind":"recipe","shareId":"%s","name":"Fake"}')$$,
  :'comm_a', :'s1'), '22023', null, 'the app cannot send its own card words');
select throws_ok(format($$select public.create_community_post(gen_random_uuid(), %L, '', '{"kind":"recipe","shareId":"%s","prepMinutes":1,"cookMinutes":1,"servings":99}')$$,
  :'comm_a', :'s1'), '22023', null, 'nor its own times or servings');
select throws_ok(format($$select public.create_community_post(gen_random_uuid(), %L, '', '{"kind":"recipe","shareId":"x"}')$$,
  :'comm_a'), '22023', null, 'the share id must be a uuid');
select tests.act_as(:'a2');
select throws_ok(format($$select public.create_community_post(gen_random_uuid(), %L, '', '{"kind":"recipe","shareId":"%s"}')$$,
  :'comm_a', :'s1'), '42501', null, 'no card for a share that is not yours');
select tests.act_as(:'coach_a');
select throws_ok(format($$select public.create_community_post(gen_random_uuid(), %L, '', '{"kind":"recipe","shareId":"%s"}')$$,
  :'comm_a', :'s1'), '42501', null, 'not even the coach''s');

-- ---------------------------------------------------------------------------------------------------------------
-- Update rewrites the card
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'a1');
select public.save_recipe(json_build_object('workspace_id', :'ws_a', 'id', :'r1', 'name', 'RP porridge v2', 'yield_servings', 1,
  'description', 'Warm and quick', 'how_to', 'Boil and stir', 'prep_minutes', 5,
  'cook_minutes', null,
  'photo', json_build_object('path', :'new_photo' || '.webp', 'thumb_path', :'new_photo' || '-thumb.webp', 'width', 800,
    'height', 600))::jsonb, current_setting('app.ings')::jsonb);
reset role;
select is((select card ->> 'name' from public.community_posts where id = :'post1'), 'RP porridge',
  'editing the recipe leaves the post as it was');
select tests.act_as(:'a1');
select public.update_community_recipe(:'s1');
reset role;
select is((select array_agg(distinct card) from public.community_posts where id in (:'post1', :'again')),
  array[jsonb_build_object('kind', 'recipe', 'shareId', :'s1', 'name', 'RP porridge v2', 'kcal', 400, 'proteinG', 10,
    'prepMinutes', 5, 'cookMinutes', null, 'servings', 1, 'thumbPath', :'new_photo' || '-thumb.webp')],
  'Update rewrites every post card of the share');
select is((select body from public.community_posts where id = :'post1'), 'Try this', 'and keeps the words');
select is((select card ->> 'name' from public.community_posts where id = :'post2'), 'RP bowl', 'other posts are untouched');
select tests.act_as(:'a1');
delete from public.community_posts where id = :'again';
reset role;
select is((select count(*)::int from public.community_recipes where id = :'s1' and stopped_at is null), 1,
  'deleting only the post keeps the share');

-- ---------------------------------------------------------------------------------------------------------------
-- Reports
-- ---------------------------------------------------------------------------------------------------------------
set local role anon;
select throws_ok(format($$select public.report_community_recipe(%L, 'spam')$$, :'s1'), '42501', null, 'anon cannot report');
reset role;
select tests.act_as(:'b1');
select throws_ok(format($$select public.report_community_recipe(%L, 'spam')$$, :'s1'), '42501', 'not_allowed',
  'another community cannot report it');
select tests.act_as(:'coach_b');
select throws_ok(format($$select public.report_community_recipe(%L, 'spam')$$, :'s1'), '42501', 'not_allowed',
  'nor another coach');
select tests.act_as(:'a1');
select throws_ok(format($$select public.report_community_recipe(%L, 'spam')$$, :'s1'), '22023', 'own_recipe',
  'you cannot report your own recipe');
reset role;
update public.community_members set removed_at = now() where community_id = :'comm_a' and user_id = :'a3';
select tests.act_as(:'a3');
select throws_ok(format($$select public.report_community_recipe(%L, 'spam')$$, :'s1'), '42501', 'not_allowed',
  'a removed member cannot report');
reset role;
update public.community_members set removed_at = null where community_id = :'comm_a' and user_id = :'a3';
select tests.act_as(:'a3');
insert into public.community_blocks (workspace_id, blocked_id) values (:'ws_a', :'a1');
select throws_ok(format($$select public.report_community_recipe(%L, 'spam')$$, :'s1'), '42501', 'not_allowed',
  'a blocked author''s recipe is not there to report');
delete from public.community_blocks where workspace_id = :'ws_a';

select tests.act_as(:'a2');
select public.report_community_recipe(:'s1', 'inappropriate', '  not ok  ') as rep1 \gset
select is(public.report_community_recipe(:'s1', 'spam'), :'rep1'::uuid, 'reporting twice returns the open report');
select is((select count(*)::int from public.community_reports), 0, 'the reporter cannot see reports');
select tests.act_as(:'a1');
select is((select count(*)::int from public.community_reports), 0, 'nor can the reported author');
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.community_reports), 0, 'nor another coach');
select throws_ok(format($$select public.resolve_community_report(%L, 'removed')$$, :'rep1'), '42501', null,
  'another coach cannot resolve it');
select tests.act_as(:'a2');
select throws_ok(format($$select public.resolve_community_report(%L, 'removed')$$, :'rep1'), '42501', null,
  'a client cannot resolve it');

select tests.act_as(:'coach_a');
select is((select row(target_kind, share_id, post_id, target_author_id, reporter_id, target_body, target_image_count,
    reason, note)::text from public.community_reports where id = :'rep1'),
  row('recipe'::text, :'s1'::uuid, null::uuid, :'a1'::uuid, :'a2'::uuid,
    E'RP porridge v2\n\nWarm and quick\n\nBoil and stir'::text, 1::smallint, 'inappropriate'::text, 'not ok'::text)::text,
  'the coach sees the copied name, text and photo count');
select is((select count(*)::int from public.community_notifications where report_id = :'rep1' and recipient_id = :'coach_a'), 1,
  'and is notified');

reset role;
update public.app_config set coach_db_two_step = true;
select tests.act_as_session(:'coach_a', gen_random_uuid(), 'aal1');
select throws_ok(format($$select public.report_community_recipe(%L, 'spam')$$, :'s1'), '42501', 'not_allowed',
  'a coach without two-step reports nothing');
select throws_ok(format($$select public.resolve_community_report(%L, 'removed')$$, :'rep1'), '42501', null,
  'and resolves nothing');
reset role;
update public.app_config set coach_db_two_step = false;

-- Kept: nothing is removed.
select tests.act_as(:'a3');
select public.report_community_recipe(:'s2', 'other') as rep2 \gset
select tests.act_as(:'coach_a');
select public.resolve_community_report(:'rep2', 'kept');
select ok((select count(*) from public.community_recipes where id = :'s2' and stopped_at is null) = 1
  and (select count(*) from public.community_posts where id = :'post2') = 1, 'kept leaves the share and its post');

-- Removed: also a second reporter's report, and the recipe shared again after the report (stop then share).
select tests.act_as(:'a3');
select public.report_community_recipe(:'s1', 'spam') as rep3 \gset
select tests.act_as(:'a1');
select public.stop_community_recipe(:'s1');
reset role;
select is((select count(*)::int from public.community_posts where id = :'post1'), 0, 'Stop sharing removes the post');
select tests.act_as(:'a1');
select (public.share_community_recipe(:'r1', :'post3', 'back')).id as s3 \gset
select tests.act_as(:'coach_a');
select lives_ok(format($$select public.resolve_community_report(%L, 'removed')$$, :'rep1'), 'the coach removes it');
select is((select array_agg(stop_reason order by id = :'s3') from public.community_recipes where id in (:'s1', :'s3')),
  array['coach', 'coach'], 'the reported share and the same recipe shared again are removed by the coach');
select is((select count(*)::int from public.community_posts where id = :'post3'), 0, 'with their posts');
select is((select array_agg(resolution order by resolution) from public.community_reports where id in (:'rep1', :'rep3')),
  array['removed', 'removed'], 'every open report about it is closed');
select tests.act_as(:'a1');
select is((select row(name, deleted_at, notes)::text from public.recipes where id = :'r1'),
  row('RP porridge v2'::text, null::timestamptz, 'PRIVATE NOTE'::text)::text, 'the client keeps the recipe');
select throws_ok(format('select public.share_community_recipe(%L, %L)', :'r1', :'post4'), '42501', 'removed_by_coach',
  'and cannot share it again unchanged');
select tests.act_as(:'a2');
select throws_ok(format($$select public.report_community_recipe(%L, 'spam')$$, :'s3'), '42501', 'not_allowed',
  'a stopped share cannot be reported');
select tests.act_as(:'a1');
select throws_ok(format($$select public.create_community_post(gen_random_uuid(), %L, '', '{"kind":"recipe","shareId":"%s"}')$$,
  :'comm_a', :'s3'), '42501', null, 'no card for a stopped share');

-- Deleting the recipe removes its post; a coach deleting a post leaves the share.
select tests.act_as(:'coach_a');
delete from public.community_posts where id = :'post2';
select is((select count(*)::int from public.community_recipes where id = :'s2' and stopped_at is null), 1,
  'a coach deleting the post leaves the share');
select tests.act_as(:'a1');
select public.create_community_post(gen_random_uuid(), :'comm_a', 'once more',
  jsonb_build_object('kind', 'recipe', 'shareId', :'s2'));
select public.save_recipe(json_build_object('workspace_id', :'ws_a', 'id', :'r2', 'name', 'RP bowl', 'yield_servings', 1,
  'delete', true)::jsonb, '[]');
reset role;
select is((select array_agg(body order by body) from public.community_posts where community_id = :'comm_a'),
  array['just words'], 'deleting the recipe removes its post; plain posts stay');

-- ---------------------------------------------------------------------------------------------------------------
-- A card is there for members only while its share is live and theirs to see
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'a1');
select public.save_recipe(json_build_object('workspace_id', :'ws_a', 'name', 'RP dal', 'yield_servings', 1)::jsonb,
  current_setting('app.ings')::jsonb) ->> 'recipe_id' as r4 \gset
select gen_random_uuid() as post5, gen_random_uuid() as post6, gen_random_uuid() as post7, gen_random_uuid() as post8,
  gen_random_uuid() as post9, gen_random_uuid() as post10 \gset
select (public.share_community_recipe(:'r4', :'post5')).id as s5 \gset
reset role;
update public.community_members set removed_at = now() where community_id = :'comm_a' and user_id = :'a1';
select tests.act_as(:'a2');
select is((select count(*)::int from public.community_posts where id = :'post5'), 0,
  'members see no card once the author is removed from the community');
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.community_posts where id = :'post5'), 1, 'the coach still sees it, to delete it');
reset role;
update public.community_members set removed_at = null where community_id = :'comm_a' and user_id = :'a1';
select tests.act_as(:'a2');
select is((select count(*)::int from public.community_posts where id = :'post5'), 1, 'and it is back when the author is');

select tests.act_as(:'a3');
select public.save_recipe(json_build_object('workspace_id', :'ws_a', 'name', 'RP idli', 'yield_servings', 1)::jsonb,
  current_setting('app.ings')::jsonb) ->> 'recipe_id' as r5 \gset
select public.share_community_recipe(:'r5', :'post6');
select tests.act_as(:'coach_a');
select public.remove_client(:'ws_a', :'a3');
select tests.act_as(:'a2');
select is((select count(*)::int from public.community_posts where id = :'post6'), 0,
  'members see no card once the author has left the coach');
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.community_posts where id = :'post6'), 1, 'the coach can still find and delete it');

-- A post written late, after the share stopped, is refused; a card is always read from the share as it is now.
reset role;
select throws_ok(format($$insert into public.community_posts (community_id, workspace_id, author_id, card)
  values (%L, %L, %L, '{"kind":"recipe","shareId":"%s"}')$$, :'comm_a', :'ws_a', :'a1', :'s3'), '42501', null,
  'no post can be written for a stopped share');
insert into public.community_posts (id, community_id, workspace_id, author_id, card)
values (:'post10', :'comm_a', :'ws_a', :'a1', jsonb_build_object('kind', 'recipe', 'shareId', :'s5', 'name', 'Old words'));
select is((select card ->> 'name' from public.community_posts where id = :'post10'), 'RP dal',
  'a new card is built from the share when it is written');

-- ---------------------------------------------------------------------------------------------------------------
-- Update cannot bring back what the coach removed
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'a2');
select public.save_recipe(json_build_object('workspace_id', :'ws_a', 'name', 'RP soup', 'yield_servings', 1)::jsonb,
  current_setting('app.ings')::jsonb) ->> 'recipe_id' as r6 \gset
select (public.share_community_recipe(:'r6', :'post7')).id as s7 \gset
select tests.act_as(:'coach_a');
select public.remove_community_recipe(:'s7');
select tests.act_as(:'a2');
select public.save_recipe(json_build_object('workspace_id', :'ws_a', 'id', :'r6', 'name', 'RP soup changed',
  'yield_servings', 1)::jsonb, current_setting('app.ings')::jsonb);
select (public.share_community_recipe(:'r6', :'post8')).id as s8 \gset
select public.save_recipe(json_build_object('workspace_id', :'ws_a', 'id', :'r6', 'name', 'RP soup', 'yield_servings', 1)::jsonb,
  current_setting('app.ings')::jsonb);
select throws_ok(format('select public.update_community_recipe(%L)', :'s8'), '42501', 'removed_by_coach',
  'Update cannot publish what the coach removed');
reset role;
select is((select row(s.name, p.card ->> 'name')::text from public.community_recipes s, public.community_posts p
    where s.id = :'s8' and p.id = :'post8'),
  row('RP soup changed'::text, 'RP soup changed'::text)::text, 'the share and its card are as they were');

-- ---------------------------------------------------------------------------------------------------------------
-- An answered report cannot remove a later share
-- ---------------------------------------------------------------------------------------------------------------
select tests.act_as(:'a1');
select public.save_recipe(json_build_object('workspace_id', :'ws_a', 'name', 'RP poha', 'yield_servings', 1)::jsonb,
  current_setting('app.ings')::jsonb) ->> 'recipe_id' as r7 \gset
select (public.share_community_recipe(:'r7', :'post9')).id as s9 \gset
select tests.act_as(:'a2');
select public.report_community_recipe(:'s9', 'spam') as rep9 \gset
select tests.act_as(:'coach_a');
select public.resolve_community_report(:'rep9', 'kept');
select tests.act_as(:'a1');
select public.stop_community_recipe(:'s9');
select (public.share_community_recipe(:'r7', gen_random_uuid())).id as s10 \gset
select tests.act_as(:'coach_a');
select throws_ok(format($$select public.resolve_community_report(%L, 'removed')$$, :'rep9'), '22023', 'already_resolved',
  'a report answered "kept" cannot remove anything later');
select lives_ok(format($$select public.resolve_community_report(%L, 'kept')$$, :'rep9'), 'the same answer again changes nothing');
reset role;
select is((select count(*)::int from public.community_recipes where id = :'s10' and stopped_at is null), 1,
  'the later share is still live');

-- A paused client reports nothing.
select tests.act_as(:'a1');
select public.save_recipe(json_build_object('workspace_id', :'ws_a', 'name', 'RP toast', 'yield_servings', 1)::jsonb,
  current_setting('app.ings')::jsonb) ->> 'recipe_id' as r3 \gset
select (public.share_community_recipe(:'r3', gen_random_uuid())).id as s4 \gset
reset role;
update public.app_config set billing_enforced = true, billing_lock_min_build = 30;
insert into public.paused_clients (workspace_id, user_id) values (:'ws_a', :'a2') on conflict do nothing;
select tests.act_as(:'a2');
select throws_ok(format($$select public.report_community_recipe(%L, 'spam')$$, :'s4'), '42501', 'not_allowed',
  'a paused client sees no share to report');

select * from finish();
rollback;
