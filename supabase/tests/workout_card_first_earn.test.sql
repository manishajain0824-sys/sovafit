begin;
select plan(8);

-- A workout card with a sticker says whether this workout first earned it (20261205950000): firstEarn true / false /
-- null, only on cards with a sticker, read from the author's own zoo book and award.
select tests.create_user('wfe-coach@t.local', 'Coach A') as coach_a \gset
select tests.create_user('wfe-a1@t.local', 'Luis Ortega') as a1 \gset
select tests.create_workspace('WFE Workspace', :'coach_a') as ws \gset
select tests.add_client(:'ws', :'a1');
select tests.create_log(:'ws', :'a1') as l_first \gset
select tests.create_log(:'ws', :'a1') as l_again \gset
select tests.create_log(:'ws', :'a1') as l_none \gset
select tests.create_log(:'ws', :'a1') as l_unknown \gset

insert into public.awards (log_id, client_id, workspace_id, result, log_revision) values
  (:'l_first', :'a1', :'ws', '{"ladder": {"key": "cat", "multiple": 2.5, "isNew": true, "count": 1, "shiny": false}, "prs": [], "volumeKg": 100}', 1),
  (:'l_again', :'a1', :'ws', '{"ladder": {"key": "cat", "multiple": 3, "isNew": false, "count": 2, "shiny": false}, "prs": [], "volumeKg": 120}', 1),
  (:'l_none', :'a1', :'ws', '{"ladder": null, "prs": [], "volumeKg": 50}', 1),
  (:'l_unknown', :'a1', :'ws', '{"ladder": {"key": "goat", "multiple": 1, "shiny": false}, "prs": [], "volumeKg": 60}', 1);
insert into public.sticker_awards (client_id, workspace_id, sticker_key, count, first_log_id) values
  (:'a1', :'ws', 'cat', 2, :'l_first');

create function pg_temp.card(l uuid) returns jsonb language sql as $$
  select public.build_community_card(
    (select workspace_id from public.workout_logs where id = l), (select client_id from public.workout_logs where id = l),
    jsonb_build_object('kind', 'workout', 'logId', l)) $$;

select is(pg_temp.card(:'l_first') -> 'firstEarn', 'true'::jsonb, 'the workout that first earned the sticker says so');
select is(pg_temp.card(:'l_again') -> 'firstEarn', 'false'::jsonb, 'a repeat says it is not the first');
select ok(not (pg_temp.card(:'l_none') ? 'firstEarn'), 'a workout without a sticker has no firstEarn');
select is(pg_temp.card(:'l_none') -> 'stickerKey', 'null'::jsonb, '... and no sticker');
select is(pg_temp.card(:'l_unknown') -> 'firstEarn', 'null'::jsonb, 'no zoo-book row and no isNew: unknown (null)');
select is(pg_temp.card(:'l_first') ->> 'volumeKg', '100', 'the card keeps its volume');
select is(public.build_community_card(:'ws', :'a1', jsonb_build_object('kind', 'sticker', 'stickerKey', 'cat')) ? 'firstEarn', false,
  'a sticker card is unchanged');
select throws_ok(format($$select public.build_community_card(%L, %L, %L::jsonb)$$, :'ws', :'a1',
  jsonb_build_object('kind', 'workout', 'logId', :'l_first', 'firstEarn', true)), '22023', null, 'a forged firstEarn is refused');

select * from finish();
rollback;
