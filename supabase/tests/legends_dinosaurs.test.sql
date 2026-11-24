begin;
select plan(14);

-- The dinosaurs and Legends (20261124100000): granted only once every phone in use knows them
-- (app_config.ios_min_build >= new_stickers_min_build); a Legend can wait in the bonus queue like a rare find.
select tests.create_user('ld-coach@t.local', 'Coach Juniper') as coach \gset
select tests.create_user('ld-client@t.local', 'Client Rowan') as client \gset
select tests.create_user('ld-other@t.local', 'Client Ollie') as other \gset
select tests.create_workspace('LD Workspace', :'coach') as ws \gset
select tests.add_client(:'ws', :'client');
select tests.add_client(:'ws', :'other');
select tests.create_log(:'ws', :'client') as l1 \gset

-- The switch
select is((select new_stickers_min_build from public.app_config), 14, 'the new stickers wait for build 14');
select is(public.new_stickers_on(), false, 'off while older builds may still sign in (min build 0)');
update public.app_config set ios_min_build = 13;
select is(public.new_stickers_on(), false, 'off at min build 13: build 13 has no art for them');
update public.app_config set ios_min_build = 14;
select is(public.new_stickers_on(), true, 'on once every phone is build 14 or newer');
select is(public.award_inputs(:'l1') -> 'new_stickers', 'true'::jsonb, 'award_inputs tells award-workout');
update public.app_config set new_stickers_min_build = null;
select is(public.new_stickers_on(), false, 'null switches them off whatever the min build');
select is(public.award_inputs(:'l1') -> 'new_stickers', 'false'::jsonb, 'and award_inputs says so');
select throws_ok($$update public.app_config set new_stickers_min_build = 0$$, '23514', null, 'the build is a positive number');
update public.app_config set ios_min_build = 0, new_stickers_min_build = 14;

select ok(not has_function_privilege('authenticated', 'public.new_stickers_on()', 'execute')
  and not has_function_privilege('anon', 'public.new_stickers_on()', 'execute'),
  'only the award functions run new_stickers_on');

-- A Legend waits in the queue like a rare find
select lives_ok(format($$insert into public.award_bonus_queue (client_id, workspace_id, earned_log_id, kind, sticker_key, earned_at)
  values (%L, %L, %L, 'legend', 'dragon', now())$$, :'client', :'ws', :'l1'), 'a Legend can wait in the queue');
select throws_ok(format($$insert into public.award_bonus_queue (client_id, workspace_id, earned_log_id, kind, earned_at)
  values (%L, %L, %L, 'legend', now())$$, :'client', :'ws', :'l1'), '23514', null, 'a Legend carries its sticker');
select throws_ok(format($$insert into public.award_bonus_queue (client_id, workspace_id, earned_log_id, kind, sticker_key, earned_at)
  values (%L, %L, %L, 'legendary', 'dragon', now())$$, :'client', :'ws', :'l1'), '23514', null, 'an unknown kind is refused');

-- Read like the rest of the queue: the client themselves, not another client
select tests.act_as(:'client');
select is((select count(*)::int from public.award_bonus_queue where kind = 'legend'), 1, 'the client sees their waiting Legend');
reset role;
select tests.act_as(:'other');
select is((select count(*)::int from public.award_bonus_queue), 0, 'another client of the same coach sees none of it');
reset role;

select * from finish();
rollback;
