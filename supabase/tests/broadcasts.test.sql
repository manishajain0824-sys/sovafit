begin;
select plan(40);

-- Broadcasts (migration 20261214800000_broadcasts.sql): a coach sends one message to many clients at once. Each copy
-- is an ordinary private message in that client's own thread (replies stay private); the broadcast record and the
-- links are coach-only. Limits: 200 recipients, 1 a minute and 5 a day per coach, 500 deliveries a day per workspace.

-- 'ok', or '<sqlstate>:<hint>' of the error the statement raised (run as the current role).
create function tests.bc_err(p_sql text) returns text language plpgsql as $$
declare
  v_state text;
  v_hint text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint;
  return v_state || ':' || coalesce(v_hint, '');
end;
$$;
create function tests.bc_send(p_ws uuid, p_ids uuid[], p_body text, p_req uuid, p_label boolean default false)
returns text language sql as $$
  select tests.bc_err(format('select public.send_broadcast(%L, %L, %L, %L, %L)', p_ws, p_ids, p_body, p_req, p_label));
$$;
-- Clears the per-coach broadcast counters (as postgres) so the next send isn't held by the 1-a-minute limit.
create function tests.bc_reset(p_coach uuid) returns void language sql as $$
  delete from private.rate_counters where key like 'broadcast:' || p_coach::text || '%';
$$;
grant execute on function tests.bc_err(text), tests.bc_send(uuid, uuid[], text, uuid, boolean) to authenticated;

select tests.create_user('bc-coach@t.local', 'Bea Coach') as coach \gset
select tests.create_workspace('BC Coaching', :'coach') as ws \gset
select tests.create_user('bc-coach2@t.local', 'Other Coach') as coach2 \gset
select tests.create_workspace('BC Other', :'coach2') as ws2 \gset
select tests.create_user('bc-sam@t.local', 'Sam Lee') as sam \gset
select tests.create_user('bc-kim@t.local', 'Kim Park') as kim \gset
select tests.create_user('bc-ana@t.local', 'Ana Ruiz') as ana \gset
select tests.create_user('bc-lee@t.local', 'Lee Other') as lee \gset
select tests.add_client(:'ws', :'sam');
select tests.add_client(:'ws', :'kim');
select tests.add_client(:'ws', :'ana');
select tests.add_client(:'ws2', :'lee');
insert into public.conversations (workspace_id, client_id) values (:'ws', :'sam') returning id as sam_conv \gset

-- ---------- Privileges ----------
select ok(not has_table_privilege('anon', t, 'select'), 'anon cannot read ' || t)
from unnest(array['public.broadcasts', 'public.broadcast_messages']) t;
select ok(not has_table_privilege('authenticated', t, 'insert,update,delete'), 'signed-in users only read ' || t)
from unnest(array['public.broadcasts', 'public.broadcast_messages']) t;
select ok(not has_column_privilege('authenticated', 'public.messages', 'broadcast_label', 'insert'),
  'the broadcast label cannot be set on an ordinary message');
select ok(not has_function_privilege('anon', 'public.send_broadcast(uuid, uuid[], text, uuid, boolean)', 'execute'),
  'anon cannot send a broadcast');

-- ---------- Ordinary messages keep their limit (30 a minute) ----------
select tests.act_as(:'coach');
select is((select count(*)::int from generate_series(1, 30) i
           where tests.bc_err(format('insert into public.messages (conversation_id, body) values (%L, %L)', :'sam_conv', 'm' || i)) = 'ok'),
  30, 'a coach sends 30 ordinary messages in a minute');
select is(tests.bc_err(format('insert into public.messages (conversation_id, body) values (%L, %L)', :'sam_conv', 'one more')),
  'PT429:Wait a minute and try again.', 'the 31st is refused, as before');
reset role;
delete from public.messages where conversation_id = :'sam_conv';
delete from public.push_outbox where user_id = :'sam';
delete from private.rate_counters where key like 'messages:%';

-- ---------- Who can send ----------
select tests.act_as(:'sam');
select is(tests.bc_send(:'ws', null, 'Hi all', gen_random_uuid()), '42501:', 'a client cannot broadcast');
reset role;
select tests.act_as(:'coach2');
select is(tests.bc_send(:'ws', null, 'Hi all', gen_random_uuid()), '42501:', 'another coach cannot broadcast to this workspace');
reset role;
select tests.act_as_session(:'coach', gen_random_uuid());
select is(tests.bc_send(:'ws', null, 'Hi all', gen_random_uuid()), '42501:', 'a coach session without two-step cannot broadcast');
reset role;

-- ---------- Sending to everyone ----------
select tests.act_as(:'coach');
select is(tests.bc_send(:'ws', null, '   ', gen_random_uuid()), '22023:bad_body', 'a message is needed');
select is(tests.bc_send(:'ws', null, repeat('x', 4001), gen_random_uuid()), '22023:bad_body', 'at most 4000 characters');
select is(tests.bc_send(:'ws', null, 'Hi', null), '22023:', 'a request id is needed');
select gen_random_uuid() as req1 \gset
select public.send_broadcast(:'ws', null, ' Gym closed Monday ', :'req1') as r1 \gset
select is((:'r1'::jsonb) - 'broadcastId', '{"sent": 3, "skipped": 0}'::jsonb, 'all three clients get it');
select is(public.send_broadcast(:'ws', null, 'Gym closed Monday', :'req1'), :'r1'::jsonb,
  'a retry with the same request id returns the first result');
select is((select count(*)::int from public.messages where body = 'Gym closed Monday'), 3, 'and sends nothing more');
select is((select count(*)::int from public.conversations where workspace_id = :'ws'), 3,
  'threads are created for clients who had none');
select results_eq(format('select audience, show_label, recipient_count from public.broadcasts where id = %L', (:'r1'::jsonb) ->> 'broadcastId'),
  $$values ('{"all": true}'::jsonb, false, 3)$$, 'the coach sees the broadcast record (no client ids stored)');
select is((select count(*)::int from public.broadcast_messages where broadcast_id = ((:'r1'::jsonb) ->> 'broadcastId')::uuid), 3,
  'and which messages it sent');
select is((select bool_and(not broadcast_label) from public.messages where body = 'Gym closed Monday'), true,
  'without the label by default');
reset role;
select is((select count(*)::int from public.push_outbox where type = 'message' and user_id in (:'sam', :'kim', :'ana')), 3,
  'each client gets the usual new-message push');

-- What clients see: their own copy only, as an ordinary message; never the broadcast record.
select tests.act_as(:'sam');
select is((select count(*)::int from public.messages where body = 'Gym closed Monday'), 1, 'Sam sees only his own copy');
select is((select count(*)::int from public.broadcasts) + (select count(*)::int from public.broadcast_messages), 0,
  'a client never sees the broadcast record or who else got it');
select is(tests.bc_err(format('insert into public.messages (conversation_id, body) values (%L, %L)', :'sam_conv', 'Thanks!')), 'ok',
  'Sam replies in his own thread');
reset role;
select tests.act_as(:'kim');
select is((select count(*)::int from public.messages where body = 'Thanks!'), 0, 'his reply is private');
reset role;
select tests.act_as(:'coach2');
select is((select count(*)::int from public.broadcasts) + (select count(*)::int from public.broadcast_messages), 0,
  'another coach sees no broadcast');
reset role;
select tests.act_as(:'lee');
select is((select count(*)::int from public.messages where body = 'Gym closed Monday'), 0, 'another workspace''s client gets nothing');
reset role;

-- ---------- Picked clients, label on ----------
select tests.act_as(:'coach');
select is(tests.bc_send(:'ws', array[:'sam']::uuid[], 'Too soon', gen_random_uuid()), 'PT429:broadcasts_per_day',
  'one broadcast a minute');
reset role;
select tests.bc_reset(:'coach');
select tests.act_as(:'coach');
select public.send_broadcast(:'ws', array[:'sam', :'lee', gen_random_uuid()]::uuid[], 'Just you', gen_random_uuid(), true) as r2 \gset
select is((:'r2'::jsonb) - 'broadcastId', '{"sent": 1, "skipped": 2}'::jsonb,
  'only current clients of this workspace get it; the rest are skipped');
select is((select audience from public.broadcasts where id = ((:'r2'::jsonb) ->> 'broadcastId')::uuid), '{"picked": 3}'::jsonb,
  'a picked audience stores only how many were picked');
reset role;
select tests.act_as(:'sam');
select is((select broadcast_label from public.messages where body = 'Just you'), true, 'with the label when the coach chose it');
reset role;
select tests.bc_reset(:'coach');
select tests.act_as(:'coach');
select is(tests.bc_send(:'ws', array[:'lee']::uuid[], 'Nobody', gen_random_uuid()), '22023:no_recipients',
  'nobody to send to is refused');
reset role;

-- ---------- Daily limits ----------
select tests.bc_reset(:'coach');
insert into private.rate_counters (key, window_start, hits)
values (private.rate_counter_key('broadcast:' || :'coach', interval '1 day'), to_timestamp(floor(extract(epoch from now()) / 86400) * 86400), 5);
select tests.act_as(:'coach');
select is(tests.bc_send(:'ws', null, 'Sixth', gen_random_uuid()), 'PT429:broadcasts_per_day', 'five broadcasts a day');
reset role;
select tests.bc_reset(:'coach');
delete from private.rate_counters where key = private.rate_counter_key('broadcast_ws:' || :'ws', interval '1 day');
insert into private.rate_counters (key, window_start, hits)
values (private.rate_counter_key('broadcast_ws:' || :'ws', interval '1 day'), to_timestamp(floor(extract(epoch from now()) / 86400) * 86400), 498);
select tests.act_as(:'coach');
select is(tests.bc_send(:'ws', null, 'Over quota', gen_random_uuid()), 'PT429:deliveries_per_day',
  '500 deliveries a day per workspace (3 more would pass it)');
select is((select count(*)::int from public.messages where body = 'Over quota'), 0, 'nothing is sent');
reset role;
delete from private.rate_counters where key = private.rate_counter_key('broadcast_ws:' || :'ws', interval '1 day');

-- ---------- Paused clients are skipped while the billing lock is on ----------
update public.app_config set billing_enforced = true, billing_lock_min_build = 1, ios_min_build = greatest(ios_min_build, 1);
insert into public.paused_clients (workspace_id, user_id) values (:'ws', :'kim');
select tests.bc_reset(:'coach');
select tests.act_as(:'coach');
select public.send_broadcast(:'ws', null, 'Not to Kim', gen_random_uuid()) as r3 \gset
select is((:'r3'::jsonb) - 'broadcastId', '{"sent": 2, "skipped": 1}'::jsonb, 'a paused client is skipped');
reset role;
select is((select count(*)::int from public.messages m join public.conversations c on c.id = m.conversation_id
           where m.body = 'Not to Kim' and c.client_id = :'kim'), 0, 'Kim gets nothing');
delete from public.paused_clients where user_id = :'kim';
update public.app_config set billing_enforced = false, billing_lock_min_build = null;

-- ---------- 200 recipients; big broadcasts are not held by the 30-a-minute message limit ----------
select tests.add_client(:'ws', tests.create_user('bc-x' || i || '@t.local', 'X ' || i)) from generate_series(1, 198) i;
select tests.bc_reset(:'coach');
select tests.act_as(:'coach');
select is(tests.bc_send(:'ws', null, 'Too many', gen_random_uuid()), '54000:too_many_recipients', 'at most 200 recipients');
reset role;
select tests.bc_reset(:'coach');
select tests.act_as(:'coach');
select is((public.send_broadcast(:'ws', (select array_agg(x.user_id) from (select m.user_id from public.workspace_members m
            where m.workspace_id = :'ws' and m.role = 'client' limit 40) x), 'Forty', gen_random_uuid()) ->> 'sent'), '40',
  'a broadcast to 40 goes out whole (its copies are outside the 30-a-minute message limit)');
reset role;

select * from finish();
rollback;
