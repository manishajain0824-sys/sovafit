-- Rate-limit windows of different length never share a counter (20261224149000_rate_limit_windows.sql).
-- The windows depend on the time of day, so this file sets the clock: it rewrites now() inside the four real counter
-- functions to a fixed time, in this transaction only (everything is rolled back).
begin;
select plan(18);

create function tests.pin_rate_clock(p_at timestamptz) returns void language plpgsql as $$
declare
  v_def text;
begin
  for v_def in
    select pg_get_functiondef(p.oid) from pg_proc p
    where p.pronamespace = 'private'::regnamespace and p.proname in ('rate_take', 'rate_take_n', 'rate_give_back', 'rate_room')
  loop
    -- now() the first time, the earlier fixed time on a later call.
    execute regexp_replace(v_def, '(now\(\)|''[^'']*''::timestamptz)', quote_literal(p_at::text) || '::timestamptz', 'g');
  end loop;
end;
$$;

select tests.create_user('rw-coach@t.local', 'Rw Coach') as coach \gset
select tests.create_workspace('RW Coaching', :'coach') as ws \gset
select tests.create_user('rw-sam@t.local', 'Sam Lee') as sam \gset
select tests.add_client(:'ws', :'sam');
select tests.create_user('rw-kim@t.local', 'Kim Park') as kim \gset
select tests.add_client(:'ws', :'kim');

select is((select count(*)::int from pg_proc p where p.pronamespace in ('private'::regnamespace, 'public'::regnamespace)
  and p.prosrc like '%private.rate_counters%' and p.prosrc not like '%window_secs%'), 0,
  'every function that touches the counters names the window length');

-- ---------- Half a minute after midnight UTC: the minute and the day start together ----------
select tests.pin_rate_clock('2026-12-26 00:00:30+00');
select tests.act_as(:'sam');
select public.get_or_create_conversation(:'sam') as conv \gset
select lives_ok(format($$insert into public.messages (conversation_id, body) select %L, 'msg ' || g from generate_series(1, 30) g$$, :'conv'),
  'at 00:00:30 UTC a client can send all 30 messages of the minute');
select throws_ok(format($$insert into public.messages (conversation_id, body) values (%L, 'one more')$$, :'conv'),
  'PT429', 'rate_limited', 'and the 31st is refused');
reset role;
select results_eq(format($$select extract(epoch from w)::int, n from (
    select interval '1 minute' w, count(*) filter (where private.rate_room('messages:' || %1$L, interval '1 minute', g)) n from generate_series(1, 40) g
    union all select interval '1 day', count(*) filter (where private.rate_room('messages:' || %1$L, interval '1 day', g)) from generate_series(1, 40) g) x order by 1$$, :'sam'),
  $$values (60, 10::bigint), (86400, 10::bigint)$$, 'both windows hold 30, not 60 (room is found from 31 up)');

select is((select count(*)::int from generate_series(1, 5) where private.rate_take('rw:three', interval '1 minute', 5)), 5, 'minute: 5 of 5');
select is((select count(*)::int from generate_series(1, 5) where private.rate_take('rw:three', interval '1 hour', 5)), 5, 'hour: 5 of 5');
select is((select count(*)::int from generate_series(1, 5) where private.rate_take('rw:three', interval '1 day', 5)), 5, 'day: 5 of 5');
select ok(private.rate_give_back('rw:three', interval '1 minute'), 'giving back a minute hit');
select ok(private.rate_room('rw:three', interval '1 minute', 5), 'makes room in the minute');
select ok(not private.rate_room('rw:three', interval '1 day', 5), 'and none in the day');
select ok(private.rate_take_n('rw:many', interval '1 day', 10, 10), 'taking 10 at once from the day');
select ok(private.rate_take_n('rw:many', interval '1 minute', 10, 10), 'leaves the minute untouched');
select ok(not private.rate_take_n('rw:many', interval '1 day', 10, 1), 'and the day is full');

-- ---------- 00:40 UTC: the hour and the day started together ----------
select tests.pin_rate_clock('2026-12-26 00:40:00+00');
select is((select count(*)::int from generate_series(1, 5) where private.rate_take('rw:hour', interval '1 hour', 5)), 5, '00:40, hour: 5 of 5');
select is((select count(*)::int from generate_series(1, 5) where private.rate_take('rw:hour', interval '1 day', 5)), 5, '00:40, day: 5 of 5');

-- ---------- An ordinary time ----------
select tests.pin_rate_clock('2026-12-26 14:20:30+00');
select tests.act_as(:'kim');
select public.get_or_create_conversation(:'kim') as kconv \gset
select lives_ok(format($$insert into public.messages (conversation_id, body) select %L, 'msg ' || g from generate_series(1, 30) g$$, :'kconv'),
  'at 14:20:30 UTC a client can send 30 messages in the minute');
select throws_ok(format($$insert into public.messages (conversation_id, body) values (%L, 'one more')$$, :'kconv'),
  'PT429', 'rate_limited', 'and the 31st is refused');
reset role;
select ok(not has_table_privilege('authenticated', 'private.rate_counters', 'select,insert,update,delete')
  and not has_table_privilege('anon', 'private.rate_counters', 'select,insert,update,delete')
  and not has_function_privilege('authenticated', 'private.rate_take(text, interval, integer)', 'execute'),
  'still closed to signed-in users');

select * from finish();
rollback;
