begin;
select plan(31);

-- Sticker posts in the feed use the new sticker card (20261204100000): build_community_card copies volumeKg and
-- setCount from the newest finished workout whose award names the sticker (else sticker_awards.first_log_id, if
-- finished), only from the author's own log and award in the same workspace. The phone still names only the sticker;
-- nobody else's numbers ever show, and an unfinished workout never gives numbers.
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
select tests.create_log(:'ws_a', :'a1') as log_cat2 \gset
select tests.create_log(:'ws_a', :'a1') as log_fox \gset
select tests.create_log(:'ws_a', :'a1', null, 'in_progress') as log_open \gset
-- In one transaction now() never moves: give the finished workouts their own order.
update public.workout_logs set finished_at = now() - interval '3 days' where id = :'log_old';
update public.workout_logs set finished_at = now() - interval '1 day' where id = :'log_cat2';
select tests.create_log(:'ws_a', :'a2') as log_a2 \gset
select tests.create_log(:'ws_b', :'b1') as log_b1 \gset

insert into public.awards (log_id, client_id, workspace_id, result, log_revision) values
  (:'log_bull', :'a1', :'ws_a', '{"ladder": null, "specials": ["bull"], "prs": [], "volumeKg": 8541.2}', 1),
  -- The cat, earned three times: first before volumes were stored, then with one; the newest workout to name it
  -- was reopened (in progress), so it doesn't count.
  (:'log_old', :'a1', :'ws_a', '{"ladder": {"key": "cat", "multiple": 2.5, "isNew": true, "count": 1, "shiny": false}, "prs": []}', 1),
  (:'log_cat2', :'a1', :'ws_a', '{"ladder": {"key": "cat", "multiple": 3, "isNew": false, "count": 2, "shiny": false}, "prs": [], "volumeKg": 12.5}', 1),
  (:'log_open', :'a1', :'ws_a', '{"ladder": {"key": "cat", "multiple": 9, "isNew": false, "count": 3, "shiny": false}, "prs": [], "volumeKg": 9999}', 1),
  -- A milestone award doesn't name its sticker's key: the fox falls back to first_log_id.
  (:'log_fox', :'a1', :'ws_a', '{"ladder": null, "milestone": 5, "prs": [], "volumeKg": 640}', 1),
  (:'log_a2', :'a2', :'ws_a', '{"ladder": {"key": "cow", "multiple": 1, "isNew": true, "count": 1, "shiny": false}, "prs": [], "volumeKg": 777}', 1),
  (:'log_b1', :'b1', :'ws_b', '{"ladder": {"key": "horse", "multiple": 1, "isNew": true, "count": 1, "shiny": false}, "specials": ["bull"], "prs": [], "volumeKg": 999}', 1);

-- a1's zoo book. The last two rows point at other people's workouts (never written by apply_award; a guard against
-- a bad row ever showing someone else's numbers).
insert into public.sticker_awards (client_id, workspace_id, sticker_key, count, first_log_id) values
  (:'a1', :'ws_a', 'bull', 1, :'log_bull'),
  (:'a1', :'ws_a', 'cat', 3, :'log_old'),
  (:'a1', :'ws_a', 'waterfall', 1, null),
  (:'a1', :'ws_a', 'red-fox', 1, :'log_fox'),
  (:'a1', :'ws_a', 'koala', 1, :'log_open'),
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
  '{"kind": "sticker", "stickerKey": "bull", "shiny": false, "count": 1, "numbersFrom": "latest"}'::jsonb,
  '... and keeps its other fields, saying the numbers are the latest earning''s');

-- A repeat: the newest finished earning, so "AGAIN! ×3" and the numbers agree.
select is(public.preview_community_card(:'comm_a', '{"kind": "sticker", "stickerKey": "cat"}') -> 'volumeKg',
  '12.5'::jsonb, 'a repeat takes the newest finished workout that earned it, not the first');
select is(public.preview_community_card(:'comm_a', '{"kind": "sticker", "stickerKey": "cat"}') ->> 'numbersFrom',
  'latest', '... marked latest');
select is(public.preview_community_card(:'comm_a', '{"kind": "sticker", "stickerKey": "cat"}') -> 'count',
  '3'::jsonb, '... with the count for the badge');
reset role;
update public.awards set result = result - 'volumeKg' where log_id = :'log_cat2';
select tests.act_as(:'a1');
select is(public.preview_community_card(:'comm_a', '{"kind": "sticker", "stickerKey": "cat"}') -> 'volumeKg',
  'null'::jsonb, 'an award stored before volumes were gives no volume');
select is(public.preview_community_card(:'comm_a', '{"kind": "sticker", "stickerKey": "cat"}') -> 'setCount',
  '1'::jsonb, '... but still the set count');

-- No award names it: the first earning, marked so the apps never call it the latest.
select is(public.preview_community_card(:'comm_a', '{"kind": "sticker", "stickerKey": "red-fox"}') -> 'volumeKg',
  '640'::jsonb, 'without an award naming the sticker, the workout that first earned it');
select is(public.preview_community_card(:'comm_a', '{"kind": "sticker", "stickerKey": "red-fox"}') ->> 'numbersFrom',
  'first', '... marked first');

-- Unfinished workouts never give numbers.
select is(public.preview_community_card(:'comm_a', '{"kind": "sticker", "stickerKey": "koala"}') -> 'volumeKg',
  'null'::jsonb, 'a first earning that is no longer finished gives no volume');
select is(public.preview_community_card(:'comm_a', '{"kind": "sticker", "stickerKey": "koala"}') -> 'setCount',
  'null'::jsonb, '... nor a set count');
select is(public.preview_community_card(:'comm_a', '{"kind": "sticker", "stickerKey": "koala"}') -> 'numbersFrom',
  'null'::jsonb, '... nor a source');
select is(public.preview_community_card(:'comm_a', '{"kind": "sticker", "stickerKey": "waterfall"}') -> 'volumeKg',
  'null'::jsonb, 'a sticker with no earning workout has no volume');
select is(public.preview_community_card(:'comm_a', '{"kind": "sticker", "stickerKey": "waterfall"}') -> 'setCount',
  'null'::jsonb, '... and no set count');

-- Never someone else's numbers.
select is(public.preview_community_card(:'comm_a', '{"kind": "sticker", "stickerKey": "cow"}') -> 'volumeKg',
  'null'::jsonb, 'cross-client: another client''s workout volume never shows');
select is(public.preview_community_card(:'comm_a', '{"kind": "sticker", "stickerKey": "cow"}') -> 'setCount',
  'null'::jsonb, 'cross-client: ... nor its set count, even though that client''s award names the same sticker');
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
select throws_ok(format($$select public.create_community_post(%L, %L, '', %L::jsonb)$$, gen_random_uuid(), :'comm_a',
  jsonb_build_object('kind', 'sticker', 'stickerKey', 'bull', 'numbersFrom', 'latest')), '22023', null,
  'a forged numbersFrom from the phone is refused');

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
