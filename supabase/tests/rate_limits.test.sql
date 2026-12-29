-- Abuse limits (20261128200000_rate_limits.sql): the invite email quota send-invite takes (M1), and per-user limits on
-- messages, community posts, comments and reports (L8). The whole file runs in one transaction, so now() is fixed and
-- every insert lands in the same minute and day window.
begin;
select plan(42);

select tests.create_user('rl-coach@t.local', 'Rl Coach') as coach \gset
select tests.create_workspace('RL Coaching', :'coach') as ws \gset
select tests.create_user('rl-coach2@t.local', 'Rl Other') as coach2 \gset
select tests.create_workspace('RL Other', :'coach2') as ws2 \gset
select tests.create_user('rl-sam@t.local', 'Sam Lee') as sam \gset
select tests.add_client(:'ws', :'sam');
select tests.create_user('rl-kim@t.local', 'Kim Park') as kim \gset
select tests.add_client(:'ws', :'kim');
select id as comm from public.communities where workspace_id = :'ws' \gset
select to_timestamp(floor(extract(epoch from now()) / 86400) * 86400) as today \gset

-- ---------- Structure ----------
select ok(not has_function_privilege('anon', 'public.take_invite_quota(uuid, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.take_invite_quota(uuid, text)', 'execute'),
  'coaches and clients cannot call take_invite_quota (only send-invite, as the service role)');
select ok(has_function_privilege('service_role', 'public.take_invite_quota(uuid, text)', 'execute'),
  'the service role can');
select ok(not has_table_privilege('authenticated', 'private.rate_counters', 'select,insert,update,delete')
  and not has_table_privilege('anon', 'private.rate_counters', 'select,insert,update,delete')
  and not has_table_privilege('service_role', 'private.rate_counters', 'select,insert,update,delete'),
  'nobody reads or edits the counters directly');
select ok(not has_function_privilege('authenticated', 'private.rate_take(text, interval, integer)', 'execute')
  and not has_function_privilege('authenticated', 'private.rate_limit_insert()', 'execute'),
  'the helpers are not callable by signed-in users');
select ok(exists (select 1 from pg_trigger where tgname = 'rate_limit_messages' and tgrelid = 'public.messages'::regclass)
  and exists (select 1 from pg_trigger where tgname = 'rate_limit_community_posts' and tgrelid = 'public.community_posts'::regclass)
  and exists (select 1 from pg_trigger where tgname = 'rate_limit_community_comments' and tgrelid = 'public.community_comments'::regclass)
  and exists (select 1 from pg_trigger where tgname = 'rate_limit_community_reports' and tgrelid = 'public.community_reports'::regclass),
  'messages, posts, comments and reports are rate limited');

-- ---------- M1: invite quota ----------
-- Per address: 3 a day per workspace, whatever the letter case or spaces.
select lives_ok(format($$select public.take_invite_quota(%L, e) from unnest(array['a@x.com', 'A@X.com', ' a@x.com ']) e$$, :'ws'),
  '3 invite emails to one address in a day are allowed');
select throws_ok(format($$select public.take_invite_quota(%L, 'a@x.com')$$, :'ws'), 'PT429', 'invite_limit_address',
  'the 4th to the same address is refused');
select lives_ok(format($$select public.take_invite_quota(%L, 'a@x.com')$$, :'ws2'),
  'another workspace inviting that address has its own allowance');
select is((select hits from private.rate_counters where key = private.rate_counter_key('invite_ws:' || :'ws', interval '1 day') and window_start = :'today'), 3,
  'the refused one did not use the workspace''s quota');
select is((select count(*)::int from private.rate_counters where key like '%@%'), 0,
  'counters never store an email address (only its hash)');
-- Per workspace: 200 a day.
select lives_ok(format($$select public.take_invite_quota(%L, 'p' || g || '@x.com') from generate_series(1, 197) g$$, :'ws'),
  '200 invite emails in a day are allowed');
select throws_ok(format($$select public.take_invite_quota(%L, 'over@x.com')$$, :'ws'), 'PT429', 'invite_limit_workspace',
  'the 201st invite email of the day is refused');
select is((select count(*)::int from private.rate_counters
  where key like 'invite_addr:' || :'ws' || ':' || encode(sha256(convert_to('over@x.com', 'UTF8')), 'hex') || '%'), 0,
  'the refused invite did not use that address''s allowance either');
select throws_ok(format($$select public.take_invite_quota(%L, '  ')$$, :'ws2'), '22023', null, 'an empty email is refused');
-- give_back_invite_quota: a counted email that never went out is handed back (never below zero).
select ok(not has_function_privilege('authenticated', 'public.give_back_invite_quota(uuid, text)', 'execute')
  and has_function_privilege('service_role', 'public.give_back_invite_quota(uuid, text)', 'execute'),
  'only the service role can give quota back');
select lives_ok(format($$select public.give_back_invite_quota(%L, 'a@x.com')$$, :'ws'), 'giving back one send');
select is((select hits from private.rate_counters where key = private.rate_counter_key('invite_ws:' || :'ws', interval '1 day') and window_start = :'today'), 199,
  'the workspace has one invite email back');
select lives_ok(format($$select public.take_invite_quota(%L, 'A@x.com')$$, :'ws'),
  'and the address can be invited again (its count went from 3 to 2)');
select public.give_back_invite_quota(:'ws', 'never@x.com');
select is((select hits from private.rate_counters where key = private.rate_counter_key('invite_ws:' || :'ws', interval '1 day') and window_start = :'today'), 200,
  'giving back for an address that was never counted changes nothing');
-- Yesterday's window does not count, and windows older than 2 days are cleaned up.
insert into private.rate_counters (key, window_start, hits) values
  (private.rate_counter_key('invite_ws:' || :'ws2', interval '1 day'), :'today'::timestamptz - interval '1 day', 200),
  (private.rate_counter_key('invite_ws:' || :'ws2', interval '1 day'), :'today'::timestamptz - interval '3 days', 200);
select lives_ok(format($$select public.take_invite_quota(%L, 'b@x.com')$$, :'ws2'), 'yesterday''s full quota does not block today');
select is((select array_agg(window_start order by window_start) from private.rate_counters where key = private.rate_counter_key('invite_ws:' || :'ws2', interval '1 day')),
  array[:'today'::timestamptz - interval '1 day', :'today'::timestamptz], 'the 3-day-old window was removed');

-- ---------- L8: messages (30 a minute, 1000 a day) ----------
select tests.act_as(:'sam');
select public.get_or_create_conversation(:'sam') as conv \gset
select lives_ok(format($$insert into public.messages (conversation_id, body) select %L, 'msg ' || g from generate_series(1, 30) g$$, :'conv'),
  'a client sends 30 messages in a minute');
select throws_ok(format($$insert into public.messages (conversation_id, body) values (%L, 'one more')$$, :'conv'),
  'PT429', 'rate_limited', 'the 31st in the same minute is refused');
reset role;
select is((select count(*)::int from public.messages where conversation_id = :'conv'), 30, '30 messages were saved');
select tests.act_as(:'kim');
select public.get_or_create_conversation(:'kim') as kconv \gset
select lives_ok(format($$insert into public.messages (conversation_id, body) values (%L, 'hi')$$, :'kconv'),
  'another client is not affected');
reset role;
update private.rate_counters set hits = 1000 where key = private.rate_counter_key('messages:' || :'kim', interval '1 day') and window_start = :'today';
select tests.act_as(:'kim');
select throws_ok(format($$insert into public.messages (conversation_id, body) values (%L, 'again')$$, :'kconv'),
  'PT429', 'rate_limited', 'over the daily limit is refused too');
reset role;
select is((select hits from private.rate_counters where key = private.rate_counter_key('messages:' || :'kim', interval '1 minute')
  and window_start = to_timestamp(floor(extract(epoch from now()) / 60) * 60)), 1,
  'a refused message gives back the minute hit it took');
select tests.act_as(:'coach');
select lives_ok(format($$insert into public.messages (conversation_id, body) values (%L, 'coach here')$$, :'conv'),
  'the coach''s own allowance is separate from the client''s');
reset role;
-- The service role (no signed-in user) is not limited.
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select lives_ok(format($$insert into public.messages (conversation_id, sender_id, body) values (%L, %L, 'server')$$, :'conv', :'sam'),
  'inserts without a signed-in user are not limited');

-- ---------- L8: community posts (10 a minute, 100 a day) ----------
select tests.act_as(:'sam');
select lives_ok(format($$select count(public.create_community_post(gen_random_uuid(), %L, 'post ' || g)) from generate_series(1, 10) g$$, :'comm'),
  'a client posts 10 times in a minute');
select throws_ok(format($$select public.create_community_post(gen_random_uuid(), %L, 'eleven')$$, :'comm'),
  'PT429', 'rate_limited', 'the 11th post is refused');
select id as sam_post from public.community_posts where author_id = :'sam' limit 1 \gset
select is(public.create_community_post(:'sam_post', :'comm', 'retry'), :'sam_post'::uuid,
  'retrying a post that was saved still returns it (no new insert, no new hit)');
reset role;
select is((select count(*)::int from public.community_posts where author_id = :'sam'), 10, '10 posts were saved');

-- ---------- L8: comments (30 a minute, 500 a day) ----------
select tests.act_as(:'kim');
select lives_ok(format($$insert into public.community_comments (post_id, body) select %L, 'c' || g from generate_series(1, 30) g$$, :'sam_post'),
  'a client comments 30 times in a minute');
select throws_ok(format($$insert into public.community_comments (post_id, body) values (%L, 'more')$$, :'sam_post'),
  'PT429', 'rate_limited', 'the 31st comment is refused');
reset role;
select is((select count(*)::int from public.community_comments where author_id = :'kim'), 30, '30 comments were saved');

-- ---------- L8: reports (10 a minute, 50 a day) ----------
select tests.act_as(:'coach');
select public.create_community_post(gen_random_uuid(), :'comm', 'Coach post') as coach_post \gset
reset role;
select tests.act_as(:'kim');
select lives_ok(format($$select count(public.report_community_content('spam', p.id)) from public.community_posts p where p.author_id = %L$$, :'sam'),
  'a client reports 10 posts in a minute');
select throws_ok(format($$select public.report_community_content('spam', %L)$$, :'coach_post'),
  'PT429', 'rate_limited', 'the 11th report is refused');
select ok(public.report_community_content('harassment', :'sam_post') is not null,
  'repeating a report already made still returns it (no new insert, so no new hit)');
reset role;
select is((select count(*)::int from public.community_reports where reporter_id = :'kim'), 10, '10 reports were saved');

-- ---------- Workspace isolation is unchanged ----------
select tests.act_as(:'sam');
select throws_ok(format($$insert into public.messages (conversation_id, body) values (%L, 'not mine')$$, :'kconv'),
  '42501', null, 'a stranger to the conversation still gets "not allowed", not a rate limit');
reset role;
select tests.act_as(:'coach2');
select throws_ok(format($$select public.create_community_post(gen_random_uuid(), %L, 'hi')$$, :'comm'),
  '42501', null, 'a coach of another workspace still cannot post');
reset role;

select * from finish();
rollback;
