begin;
select no_plan();

-- 20261231310000_assistant_swaps_units.sql: what Sova's workout swap and units cards read, and what their three Confirm
-- presses write, as the coach. Never for another workspace, never for a client who turned Sova off, never for anyone's
-- units but the caller's own.

create temp table fns as select unnest(array[
  'public.assistant_client_swaps(uuid,uuid)', 'public.assistant_swaps_overview(uuid)', 'public.assistant_my_units(uuid)',
  'public.assistant_set_client_swaps(uuid,uuid,boolean)', 'public.assistant_swaps_on_for_all(uuid,boolean,text)',
  'public.assistant_set_my_units(uuid,text,text,text)']) as fn;
create temp table inner_fns as select unnest(array[
  'private.assistant_coach_guard(uuid)', 'private.assistant_swap_states(uuid)', 'private.assistant_swaps_mark(uuid)']) as fn;
select ok((select bool_and(has_function_privilege('authenticated', fn, 'execute') and not has_function_privilege('anon', fn, 'execute')
  and not has_function_privilege('service_role', fn, 'execute')) from fns), 'signed-in users only');
select ok((select not bool_or(has_function_privilege('authenticated', fn, 'execute') or has_function_privilege('anon', fn, 'execute')) from inner_fns),
  'the checks behind them cannot be called');
select ok((select bool_and(p.proconfig @> array['search_path=""']) from pg_proc p join (select * from fns union all select * from inner_fns) f on f.fn::regprocedure = p.oid),
  'fixed search path');
select is((select string_agg(p.proname::text, ' ' order by p.proname) from pg_proc p join fns on fns.fn::regprocedure = p.oid where p.provolatile <> 'v'),
  'assistant_client_swaps assistant_my_units assistant_swaps_overview', 'the reads cannot write');

select tests.create_user('sw-coach@t.local', 'Ann Coach') as coach_a \gset
select tests.create_user('sw-coach-b@t.local', 'Bob Coach') as coach_b \gset
select tests.create_user('sw-plain@t.local', 'Cat Coach') as coach_c \gset
select tests.create_user('sw-jo@t.local', 'Jo One') as c_1 \gset
select tests.create_user('sw-kit@t.local', 'Kit Two') as c_2 \gset
select tests.create_user('sw-lee@t.local', 'Lee Three') as c_3 \gset
select tests.create_user('sw-off@t.local', 'Fay Off') as c_off \gset
select tests.create_user('sw-pia@t.local', 'Pia Paused') as c_p \gset
select tests.create_user('sw-bea@t.local', 'Bea Other') as c_b \gset
select tests.create_user('sw-new@t.local', 'Noa New') as c_new \gset
select tests.create_workspace('SW A', :'coach_a') as ws_a \gset
select tests.create_workspace('SW B', :'coach_b') as ws_b \gset
select tests.create_workspace('SW C', :'coach_c') as ws_c \gset
select tests.add_client(:'ws_a', u::uuid) from unnest(array[:'c_1', :'c_2', :'c_3', :'c_off', :'c_p']) as u;
select tests.add_client(:'ws_b', :'c_b');
select tests.add_client(:'ws_b', :'coach_a');
insert into public.assistant_access (workspace_id, coach_id) values (:'ws_a', :'coach_a'), (:'ws_b', :'coach_b');
insert into public.paused_clients (workspace_id, user_id) values (:'ws_a', :'c_p') on conflict do nothing;
insert into public.client_settings (workspace_id, user_id, allow_workout_swap) values (:'ws_a', :'c_2', true)
  on conflict (workspace_id, user_id) do update set allow_workout_swap = true;
update public.profiles set units = 'lb', distance_unit = null where id in (:'coach_a', :'coach_b', :'c_1');

create function pg_temp.run(p_sql text) returns text language plpgsql as $$
declare v jsonb; begin execute p_sql into v; return v ->> 'status'; end;
$$;
create function pg_temp.one(p_ws uuid, p_client uuid, p_on boolean) returns text language sql immutable as $$
  select format('select public.assistant_set_client_swaps(%L, %L, %L)', p_ws, p_client, p_on);
$$;
create function pg_temp.everyone(p_ws uuid, p_new boolean, p_mark text default 'x') returns text language sql immutable as $$
  select format('select public.assistant_swaps_on_for_all(%L, %L, %L)', p_ws, p_new, p_mark);
$$;
create function pg_temp.units(p_ws uuid, p_weight text, p_distance text, p_mark text default 'x') returns text language sql immutable as $$
  select format('select public.assistant_set_my_units(%L, %L, %L, %L)', p_ws, p_weight, p_distance, p_mark);
$$;

select tests.act_as(:'c_off');
select public.set_my_assistant_choice(:'ws_a', false);

-- A lock is held until the end of the transaction, so it can be read after the call: on the clients' own Sova switch (any
-- writer of it waits), and on a client's swap setting (xmax).
create function pg_temp.switch_locked() returns boolean language sql volatile as $$
  select exists (select 1 from pg_locks where pid = pg_backend_pid() and relation = 'public.client_assistant_choices'::regclass and mode = 'ShareLock' and granted);
$$;

-- Who may not.
create function pg_temp.refused(p_ws uuid, p_client uuid, p_who text) returns setof text language plpgsql as $$
declare v_sql text;
begin
  foreach v_sql in array array[format('select public.assistant_client_swaps(%L, %L)', p_ws, p_client), format('select public.assistant_swaps_overview(%L)', p_ws),
      format('select public.assistant_my_units(%L)', p_ws), pg_temp.one(p_ws, p_client, true), pg_temp.everyone(p_ws, true), pg_temp.units(p_ws, 'kg', 'km')] loop
    return next throws_ok(v_sql, '42501', 'no_access', p_who || ': ' || split_part(split_part(v_sql, '.', 2), '(', 1));
  end loop;
end;
$$;
select tests.act_as(:'coach_a');
select pg_temp.refused(:'ws_b', :'c_b', 'a workspace where the caller is only a client');
select throws_ok(format('select public.assistant_client_swaps(%L, %L)', :'ws_a', :'c_b'), '42501', 'client_not_allowed', 'another workspace''s client: not read');
select throws_ok(pg_temp.one(:'ws_a', :'c_b', true), '42501', 'client_not_allowed', 'another workspace''s client: not changed');
select tests.act_as(:'coach_b');
select pg_temp.refused(:'ws_a', :'c_1', 'another coach');
select tests.act_as(:'c_1');
select pg_temp.refused(:'ws_a', :'c_1', 'the client');
select tests.act_as(:'c_2');
select pg_temp.refused(:'ws_a', :'c_1', 'another client');
select tests.act_as(:'coach_c');
select pg_temp.refused(:'ws_c', :'c_1', 'a coach without Sova');
select tests.act_as_session(:'coach_a', gen_random_uuid());
select pg_temp.refused(:'ws_a', :'c_1', 'a session without two-step');

reset role;
select is(pg_temp.switch_locked(), false, 'someone refused locks nothing');

-- One client.
select tests.act_as(:'coach_a');
select is(public.assistant_client_swaps(:'ws_a', :'c_1'), '{"on": false}', 'no row is off');
select is(public.assistant_client_swaps(:'ws_a', :'c_2'), '{"on": true}', 'on');
select throws_ok(format('select public.assistant_client_swaps(%L, %L)', :'ws_a', :'c_off'), '42501', 'client_not_allowed', 'never read for a client who turned Sova off');
select is(pg_temp.run(pg_temp.one(:'ws_a', :'c_off', true)), 'off', 'nor changed');
select throws_ok(pg_temp.one(:'ws_a', :'c_1', null), '22023', null, 'on or off');
select is(pg_temp.run(pg_temp.one(:'ws_a', :'c_1', true)), 'saved', 'turned on');
reset role;
select ok(pg_temp.switch_locked(), 'one client: a client switching Sova off meanwhile waits, or is seen');
select is((select xmax::text from public.client_settings where user_id = :'c_2'), '0', 'nobody else''s setting is locked');
select tests.act_as(:'coach_a');
select is(pg_temp.run(pg_temp.one(:'ws_a', :'c_1', true)), 'saved', 'sent again: still saved');
select is(public.assistant_client_swaps(:'ws_a', :'c_1'), '{"on": true}', 'and it is on');
select is(pg_temp.run(pg_temp.one(:'ws_a', :'c_1', false)), 'saved', 'turned off');
select is(public.assistant_client_swaps(:'ws_a', :'c_1'), '{"on": false}', 'and it is off');

-- Everyone.
select public.assistant_swaps_overview(:'ws_a') as o \gset
select is(:'o'::jsonb - 'mark', '{"names": ["Jo One", "Lee Three", "Pia Paused"], "already": 1, "ai_off": 1}', 'who changes, who is on, and a count of who turned Sova off');
select is(pg_temp.run(pg_temp.everyone(:'ws_a', true, 'old')), 'changed', 'a card from before a change writes nothing');
select is(pg_temp.run(pg_temp.everyone(:'ws_a', true, null)), 'changed', 'nor does one without a mark');
reset role;
select isnt((select xmax::text from public.client_settings where user_id = :'c_2'), '0', 'everyone: the settings are locked before the count, also of a client who has it on');
select ok(pg_get_functiondef('public.assistant_swaps_on_for_all(uuid, boolean, text)'::regprocedure) ~* 'lock table public\.client_assistant_choices in share mode', 'and the clients'' own switch');
select tests.act_as(:'coach_a');
select is(public.assistant_swaps_overview(:'ws_a') ->> 'mark', :'o'::jsonb ->> 'mark', 'nothing was written');
select is(pg_temp.run(pg_temp.one(:'ws_a', :'c_3', true)), 'saved', 'one is switched on meanwhile');
select is(pg_temp.run(pg_temp.everyone(:'ws_a', false, :'o'::jsonb ->> 'mark')), 'changed', 'the card is counted again');
select is(pg_temp.run(pg_temp.everyone(:'ws_a', false, public.assistant_swaps_overview(:'ws_a') ->> 'mark')), 'saved', 'saved without the tick');
reset role;
select is((select new_clients_can_swap from public.workspaces where id = :'ws_a'), false, 'new clients stay as they were');
select is((select count(*)::int from public.client_settings where workspace_id = :'ws_a' and allow_workout_swap), 4, 'on for everyone Sova may touch, a paused client too');
select ok(not exists (select 1 from public.client_settings where user_id = :'c_off' and allow_workout_swap), 'never for a client who turned Sova off');
select ok(not exists (select 1 from public.client_settings where workspace_id = :'ws_b' and allow_workout_swap), 'never in another workspace');
select tests.act_as(:'coach_a');
select is(pg_temp.run(pg_temp.everyone(:'ws_a', true, :'o'::jsonb ->> 'mark')), 'saved', 'nobody left with swaps off: the mark is not checked, and the tick is saved');
select is(pg_temp.run(pg_temp.everyone(:'ws_a', true, null)), 'saved', 'nor is a missing one');
reset role;
select is((select array_agg(new_clients_can_swap order by name) from public.workspaces where id in (:'ws_a', :'ws_b')), array[true, false], 'new clients of this workspace only');
select tests.add_client(:'ws_a', :'c_new');
select tests.act_as(:'coach_a');
select is(public.assistant_client_swaps(:'ws_a', :'c_new'), '{"on": true}', 'a new client starts with it on');

-- The coach's own units.
select is(public.assistant_my_units(:'ws_a'), '{"weight": "lb", "distance": null}', 'the caller''s own, as saved');
select ok(obj_description('public.assistant_swaps_on_for_all(uuid, boolean, text)'::regprocedure) like '%mark is not checked when no client is left with swaps off%', 'and it says so');
select is(pg_temp.run(pg_temp.units(:'ws_a', 'kg', null, 'kg|')), 'changed', 'a card from before a change writes nothing');
select throws_ok(pg_temp.units(:'ws_a', null, null, 'lb|'), '22023', null, 'one of the two is needed');
select throws_ok(pg_temp.units(:'ws_a', 'stone', null, 'lb|'), '22023', null, 'only kg or lb');
select throws_ok(pg_temp.units(:'ws_a', 'kg', 'yards', 'lb|'), '22023', null, 'only km or miles');
select is(pg_temp.run(pg_temp.units(:'ws_a', 'kg', null, 'lb|')), 'saved', 'weight');
select is(public.assistant_my_units(:'ws_a'), '{"weight": "kg", "distance": null}', 'a distance never picked stays unpicked');
select is(pg_temp.run(pg_temp.units(:'ws_a', 'kg', null, 'lb|')), 'saved', 'sent again: still saved');
select is(pg_temp.run(pg_temp.units(:'ws_a', null, 'mi', 'kg|')), 'saved', 'distance only');
select is(public.assistant_my_units(:'ws_a'), '{"weight": "kg", "distance": "mi"}', 'weight stays');
reset role;
select results_eq(format('select units, distance_unit from public.profiles where id in (%L, %L)', :'coach_b', :'c_1'),
  $$values ('lb', null::text), ('lb', null)$$, 'nobody else''s units change');

select * from finish();
rollback;
