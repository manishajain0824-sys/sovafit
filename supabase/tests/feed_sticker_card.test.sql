begin;
select plan(22);

-- Sticker posts in the feed use the new sticker card (20261204100000): build_community_card copies volumeKg and
-- setCount from the workout that first earned the sticker (sticker_awards.first_log_id), only from the author's own
-- log and award in the same workspace. The phone still names only the sticker; nobody else's numbers ever show.
select tests.create_user('fsc-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('fsc-a1@t.local', 'Luis Ortega') as a1 \gset
select tests.create_user('fsc-a2@t.local', 'Ana Two') as a2 \gset
select tests.create_user('fsc-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('fsc-b1@t.local', 'Dee Bee') as b1 \gset
select tests.create_workspace('FSC Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('FSC Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_b', :'b1');
select id as comm_a from public.communities where workspace_id = :'ws_a' \gset
select id as comm_b from public.communities where workspace_id = :'ws_b' \gset
-- create_log makes one finished set (and one unfinished) per log.
select tests.create_log(:'ws_a', :'a1') as log_bull \gset
select tests.create_log(:'ws_a', :'a1') as log_old \gset
select tests.create_log(:'ws_a', :'a2') as log_a2 \gset
select tests.create_log(:'ws_b', :'b1') as log_b1 \gset

insert into public.awards (log_id, client_id, workspace_id, result, log_revision) values
  (:'log_bull', :'a1', :'ws_a', '{"ladder": null, "prs": [], "volumeKg": 8541.2}', 1),
  (:'log_old', :'a1', :'ws_a', '{"ladder": {"key": "cat", "multiple": 2.5, "isNew": true, "count": 1, "shiny": false}, "prs": []}', 1),
  (:'log_a2', :'a2', :'ws_a', '{"ladder": null, "prs": [], "volumeKg": 777}', 1),
  (:'log_b1', :'b1', :'ws_b', '{"ladder": null, "prs": [], "volumeKg": 999}', 1);

-- a1's zoo book. The last two rows point at other people's workouts (never written by apply_award; a guard against
-- a bad row ever showing someone else's numbers).
insert into public.sticker_awards (client_id, workspace_id, sticker_key, count, first_log_id) values
  (:'a1', :'ws_a', 'bull', 1, :'log_bull'),
  (:'a1', :'ws_a', 'cat', 3, :'log_old'),
  (:'a1', :'ws_a', 'waterfall', 1, null),
  (:'a1', :'ws_a', 'cow', 1, :'log_a2'),
  (:'a1', :'ws_a', 'horse', 1, :'log_b1');
insert into public.sticker_awards (client_id, workspace_id, sticker_key, first_log_id) values
  (:'b1', :'ws_b', 'bull', :'log_b1');

select ok(not has_function_privilege('authenticated', 'public.build_community_card(uuid, uuid, jsonb)', 'execute'),
  'build_community_card stays private');

select tests.act_as(:'a1');
select gen_random_uuid() as p_bull \gset
select lives_ok(format($$select public.create_community_post(%L, %L, '', %L::jsonb)$$, :'p_bull', :'comm_a',
  jsonb_build_object('kind', 'sticker', 'stickerKey', 'bull')), 'a client shares a sticker');
select is((select card -> 'volumeKg' from public.community_posts where id = :'p_bull'), '8541.2'::jsonb,
  'the sticker card copies volumeKg from the award of the workout that first earned it');
select is((select card -> 'setCount' from public.community_posts where id = :'p_bull'), '1'::jsonb,
  '... and counts that workout''s finished sets');
select is((select card - 'volumeKg' - 'setCount' from public.community_posts where id = :'p_bull'),
  '{"kind": "sticker", "stickerKey": "bull", "shiny": false, "count": 1}'::jsonb, '... and keeps its other fields');

select is(public.preview_community_card(:'comm_a', '{"kind": "sticker", "stickerKey": "cat"}') -> 'volumeKg',
  'null'::jsonb, 'an award stored before volumes were gives no volume');
select is(public.preview_community_card(:'comm_a', '{"kind": "sticker", "stickerKey": "cat"}') -> 'setCount',
  '1'::jsonb, '... but still the set count');
select is(public.preview_community_card(:'comm_a', '{"kind": "sticker", "stickerKey": "waterfall"}') -> 'volumeKg',
  'null'::jsonb, 'a sticker with no earning workout has no volume');
select is(public.preview_community_card(:'comm_a', '{"kind": "sticker", "stickerKey": "waterfall"}') -> 'setCount',
  'null'::jsonb, '... and no set count');

-- Never someone else's numbers.
select is(public.preview_community_card(:'comm_a', '{"kind": "sticker", "stickerKey": "cow"}') -> 'volumeKg',
  'null'::jsonb, 'cross-client: another client''s workout volume never shows');
select is(public.preview_community_card(:'comm_a', '{"kind": "sticker", "stickerKey": "cow"}') -> 'setCount',
  'null'::jsonb, 'cross-client: ... nor its set count');
select is(public.preview_community_card(:'comm_a', '{"kind": "sticker", "stickerKey": "horse"}') -> 'volumeKg',
  'null'::jsonb, 'cross-workspace: another workspace''s workout volume never shows');
select is(public.preview_community_card(:'comm_a', '{"kind": "sticker", "stickerKey": "horse"}') -> 'setCount',
  'null'::jsonb, 'cross-workspace: ... nor its set count');

select throws_ok(format($$select public.create_community_post(%L, %L, '', %L::jsonb)$$, gen_random_uuid(), :'comm_a',
  jsonb_build_object('kind', 'sticker', 'stickerKey', 'bull', 'volumeKg', 999999)), '22023', null,
  'a forged volumeKg from the phone is refused');
select throws_ok(format($$select public.create_community_post(%L, %L, '', %L::jsonb)$$, gen_random_uuid(), :'comm_a',
  jsonb_build_object('kind', 'sticker', 'stickerKey', 'bull', 'setCount', 3)), '22023', null,
  'a forged setCount from the phone is refused');
select is(public.preview_community_card(:'comm_a', '{"kind": "sticker", "stickerKey": "bull"}'),
  (select card from public.community_posts where id = :'p_bull'), 'the preview is the card a share would post');

select tests.act_as(:'a2');
select throws_ok(format($$select public.preview_community_card(%L, %L::jsonb)$$, :'comm_a',
  '{"kind": "sticker", "stickerKey": "bull"}'), '42501', null,
  'cross-client: a client can''t share a sticker only someone else has');
select is((select card -> 'volumeKg' from public.community_posts where id = :'p_bull'), '8541.2'::jsonb,
  'a member of the same community reads the shared card');

select tests.act_as(:'b1');
select is((select count(*)::int from public.community_posts where id = :'p_bull'), 0,
  'cross-workspace: a client of another coach can''t read the post or its card');
select throws_ok(format($$select public.preview_community_card(%L, %L::jsonb)$$, :'comm_a',
  '{"kind": "sticker", "stickerKey": "bull"}'), '42501', null,
  'cross-workspace: ... nor preview in that community');
select is(public.preview_community_card(:'comm_b', '{"kind": "sticker", "stickerKey": "bull"}') -> 'volumeKg',
  '999'::jsonb, 'their own sticker in their own community gets their own workout''s volume');

select tests.act_as(:'coach_a');
select throws_ok(format($$select public.preview_community_card(%L, %L::jsonb)$$, :'comm_a',
  '{"kind": "sticker", "stickerKey": "bull"}'), '42501', null,
  'the coach can''t share a client''s sticker as their own');

select * from finish();
rollback;
