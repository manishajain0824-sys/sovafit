-- Community reactions get a per-user limit like comments (60 adds a minute, 1,000 a day). Every add counts, so tapping
-- a reaction on and off over and over is bounded too. The whole file runs in one transaction, so now() is fixed and
-- every insert lands in the same minute and day window.
begin;
select plan(14);

select tests.create_user('rrl-coach@t.local', 'Rrl Coach') as coach \gset
select tests.create_workspace('RRL Coaching', :'coach') as ws \gset
select tests.create_user('rrl-coach2@t.local', 'Rrl Other') as coach2 \gset
select tests.create_workspace('RRL Other', :'coach2') as ws2 \gset
select tests.create_user('rrl-sam@t.local', 'Sam Lee') as sam \gset
select tests.add_client(:'ws', :'sam');
select tests.create_user('rrl-kim@t.local', 'Kim Park') as kim \gset
select tests.add_client(:'ws', :'kim');
select tests.create_user('rrl-dee@t.local', 'Dee Bee') as dee \gset
select tests.add_client(:'ws2', :'dee');
select id as comm from public.communities where workspace_id = :'ws' \gset
select to_timestamp(floor(extract(epoch from now()) / 86400) * 86400) as today \gset
select to_timestamp(floor(extract(epoch from now()) / 60) * 60) as this_minute \gset

select tests.act_as(:'coach');
select public.create_community_post(gen_random_uuid(), :'comm', 'Leg day') as post \gset
reset role;

-- ---------- Structure ----------
select ok(exists (select 1 from pg_trigger where tgname = 'rate_limit_community_reactions'
  and tgrelid = 'public.community_reactions'::regclass and not tgisinternal),
  'community reactions are rate limited');
select ok(not has_function_privilege('authenticated', 'private.rate_limit_insert()', 'execute'),
  'signed-in users cannot call the limit helper');

-- ---------- Rapid add / remove is bounded ----------
select tests.act_as(:'kim');
select lives_ok(format($q$do $x$ begin
    for i in 1..60 loop
      insert into public.community_reactions (post_id, reaction) values (%L, 'fire');
      delete from public.community_reactions where post_id = %L and reaction = 'fire';
    end loop;
  end $x$$q$, :'post', :'post'),
  'a client adds and removes a reaction 60 times in a minute');
select throws_ok(format($$insert into public.community_reactions (post_id, reaction) values (%L, 'heart')$$, :'post'),
  'PT429', 'rate_limited', 'the 61st add in the same minute is refused');
select lives_ok(format($$delete from public.community_reactions where post_id = %L$$, :'post'),
  'taking a reaction back is never refused');
reset role;
select is((select count(*)::int from public.community_notifications where recipient_id = :'coach' and actor_id = :'kim'), 0,
  'the refused add left no notification behind');

-- ---------- Each person has their own allowance ----------
select tests.act_as(:'sam');
select lives_ok(format($$insert into public.community_reactions (post_id, reaction) values (%L, 'fire')$$, :'post'),
  'another client is not affected');
reset role;
select tests.act_as(:'coach');
select lives_ok(format($$insert into public.community_reactions (post_id, reaction) values (%L, 'clap')$$, :'post'),
  'the coach''s allowance is separate from the clients''');
reset role;

-- ---------- Daily limit ----------
update private.rate_counters set hits = 1000
  where key = private.rate_counter_key('community_reactions:' || :'sam', interval '1 day') and window_start = :'today';
select tests.act_as(:'sam');
select throws_ok(format($$insert into public.community_reactions (post_id, reaction) values (%L, 'party')$$, :'post'),
  'PT429', 'rate_limited', 'over the daily limit is refused too');
reset role;
select is((select hits from private.rate_counters
  where key = private.rate_counter_key('community_reactions:' || :'sam', interval '1 minute') and window_start = :'this_minute'), 1,
  'a refused reaction gives back the minute hit it took');

-- ---------- Workspace and client isolation is unchanged ----------
select tests.act_as(:'dee');
select throws_ok(format($$insert into public.community_reactions (post_id, reaction) values (%L, 'fire')$$, :'post'),
  '42501', null, 'a client of another workspace still gets "not allowed", not a rate limit');
reset role;
select tests.act_as(:'coach2');
select throws_ok(format($$insert into public.community_reactions (post_id, reaction) values (%L, 'fire')$$, :'post'),
  '42501', null, 'a coach of another workspace still gets "not allowed"');
reset role;
select tests.act_as(:'kim');
delete from public.community_reactions where post_id = :'post' and reaction = 'fire';
reset role;
select is((select count(*)::int from public.community_reactions where post_id = :'post' and user_id = :'sam'), 1,
  'a client cannot take back another client''s reaction');

-- The service role (no signed-in user) is not limited.
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select lives_ok(format($$insert into public.community_reactions (post_id, user_id, reaction) values (%L, %L, 'muscle')$$, :'post', :'kim'),
  'inserts without a signed-in user are not limited');

select * from finish();
rollback;
