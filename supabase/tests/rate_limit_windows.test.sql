-- Rate-limit windows of different length never share a counter (20261224149000_rate_limit_windows.sql).
-- The windows depend on the time of day, so this file sets the clock: it rewrites now() inside the four real counter
-- functions to a fixed time, in this transaction only (everything is rolled back).
begin;
select plan(24);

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
  and p.prosrc like '%private.rate_counters%' and p.prosrc not like '%private.rate_counter_key(%'), 0,
  'every function that touches the counters builds its key with rate_counter_key');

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

-- ---------- A key can't be mistaken for another key with a length ----------
select ok(private.rate_take('rw:x', interval '1 minute', 1) and not private.rate_take('rw:x', interval '1 minute', 1)
  and private.rate_take('rw:x#60', interval '1 minute', 1) and private.rate_take('rw:x#60', interval '1 day', 1)
  and private.rate_take('rw:x#', interval '1 minute', 1),
  'keys that contain the separator have counters of their own');
select is((select count(distinct private.rate_counter_key(k, w)) from unnest(array['a', 'a#60', 'a#60#60', 'a#', 'a#8640', '#', '']) k,
  unnest(array[interval '1 minute', interval '1 hour', interval '1 day', interval '0 second']) w), 28::bigint,
  'different keys and lengths never give the same stored key');

-- ---------- Rows from before (no length in the key) are not counted, and go after 2 days ----------
insert into private.rate_counters (key, window_start, hits) values
  ('rw:old', '2026-12-26 00:00+00', 5), ('rw:old', '2026-12-23 00:00+00', 5),
  (private.rate_counter_key('rw:old', interval '1 day'), '2026-12-23 00:00+00', 5);
select ok(private.rate_take('rw:old', interval '1 day', 5), 'a full counter from before the change does not block: it starts over once');
select results_eq($$select key, window_start, hits from private.rate_counters where key like 'rw:old%' order by key$$,
  $$values ('rw:old', '2026-12-26 00:00+00'::timestamptz, 5), ('rw:old#86400', '2026-12-26 00:00+00'::timestamptz, 1)$$,
  'windows older than 2 days are removed, with and without a length in the key');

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
select is((select count(*)::int from pg_proc p, unnest(array['anon', 'authenticated', 'service_role']) r
  where p.pronamespace = 'private'::regnamespace and p.proname in ('rate_take', 'rate_take_n', 'rate_give_back', 'rate_room', 'rate_counter_key')
    and has_function_privilege(r, p.oid, 'execute')), 0, 'none of the five functions can be called from outside');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'private'::regnamespace
  and p.proname in ('rate_take', 'rate_take_n', 'rate_give_back', 'rate_room', 'rate_counter_key')
  and p.proconfig @> array['search_path=""']), 5, 'all five have an empty search_path');

select * from finish();
rollback;
