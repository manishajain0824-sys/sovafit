begin;
select plan(13);

-- 20261223500000_meal_type_plan_rows_and_stale_guard.sql: the stored meal type follows a moved time only when the
-- app did not send the type (decided by the UPDATE's column list, not by comparing values).
select tests.create_user('mt-coach@t.local', 'Coach') as coach \gset
select tests.create_user('mt-c1@t.local', 'Client 1') as c1 \gset
select tests.create_user('mt-c2@t.local', 'Client 2') as c2 \gset
select tests.create_workspace('MT', :'coach') as ws \gset
select tests.add_client(:'ws', :'c1');
select tests.add_client(:'ws', :'c2');
update public.profiles set time_zone = 'Etc/UTC' where id in (:'c1', :'c2');

select ok((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) from pg_proc p
  where p.oid in ('private.meals_type_sent()'::regprocedure, 'private.meals_type_rederive()'::regprocedure)), 'trigger functions are security definer, empty search_path');
select ok(not has_function_privilege('authenticated', 'private.meals_type_sent()', 'execute')
  and not has_function_privilege('authenticated', 'private.meals_type_rederive()', 'execute'), 'clients cannot call them');

-- A Lunch meal at 10:40 (a plan Lunch eaten early), and one ordinary lunch.
insert into public.meals (id, workspace_id, client_id, eaten_at, eaten_on, name, calories, meal_type)
values ('00000000-0000-4000-8000-0000000000a1', :'ws', :'c1', '2026-12-20 10:40+00', '2026-12-20', null, 0, 'lunch'),
       ('00000000-0000-4000-8000-0000000000a2', :'ws', :'c1', '2026-12-20 12:30+00', '2026-12-20', null, 0, 'lunch'),
       ('00000000-0000-4000-8000-0000000000a3', :'ws', :'c1', '2026-12-20 12:30+00', '2026-12-20', null, 0, null);
select tests.act_as(:'c1');

-- (a) old app: moves the time, sends no meal_type -> re-derived from the new time
update public.meals set eaten_at = '2026-12-20 08:00+00' where id = '00000000-0000-4000-8000-0000000000a2';
select is((select meal_type from public.meals where id = '00000000-0000-4000-8000-0000000000a2'), 'breakfast', 'old app moves the time: the type is re-derived');

-- (b) new app: moves the time and sends Lunch again -> stays Lunch
update public.meals set eaten_at = '2026-12-20 10:40+00', meal_type = 'lunch' where id = '00000000-0000-4000-8000-0000000000a2';
select is((select meal_type from public.meals where id = '00000000-0000-4000-8000-0000000000a2'), 'lunch', 'new app moves the time to 10:40 and sends lunch: stays lunch');

-- (b2) the mark does not leak: the next update of the same meal without the type is re-derived again
update public.meals set eaten_at = '2026-12-20 19:00+00' where id = '00000000-0000-4000-8000-0000000000a2';
select is((select meal_type from public.meals where id = '00000000-0000-4000-8000-0000000000a2'), 'dinner', 'the "type sent" mark does not leak into the next update');

-- (c) time unchanged: the type never changes (a note edit, a sent-or-not type)
update public.meals set note = 'x' where id = '00000000-0000-4000-8000-0000000000a1';
select is((select meal_type from public.meals where id = '00000000-0000-4000-8000-0000000000a1'), 'lunch', 'an edit that leaves the time alone keeps the stored type (lunch at 10:40)');
update public.meals set eaten_at = eaten_at where id = '00000000-0000-4000-8000-0000000000a1';
select is((select meal_type from public.meals where id = '00000000-0000-4000-8000-0000000000a1'), 'lunch', 'a write of the same time keeps it too');

-- (d) a null type stays null when the time moves (no new backfill)
update public.meals set eaten_at = '2026-12-20 08:00+00' where id = '00000000-0000-4000-8000-0000000000a3';
select is((select meal_type from public.meals where id = '00000000-0000-4000-8000-0000000000a3'), null, 'a meal with no stored type stays null');

-- (e) upsert (as the table owner: the trigger goes by the SET list whoever writes): without the column in the payload -> re-derived; with it -> kept
reset role;
insert into public.meals (id, workspace_id, client_id, eaten_at, eaten_on, name, calories)
values ('00000000-0000-4000-8000-0000000000a1', :'ws', :'c1', '2026-12-20 20:00+00', '2026-12-20', null, 0)
on conflict (id) do update set eaten_at = excluded.eaten_at;
select is((select meal_type from public.meals where id = '00000000-0000-4000-8000-0000000000a1'), 'dinner', 'upsert that does not list meal_type: re-derived');
insert into public.meals (id, workspace_id, client_id, eaten_at, eaten_on, name, calories, meal_type)
values ('00000000-0000-4000-8000-0000000000a1', :'ws', :'c1', '2026-12-20 10:40+00', '2026-12-20', null, 0, 'lunch')
on conflict (id) do update set eaten_at = excluded.eaten_at, meal_type = excluded.meal_type;
select is((select meal_type from public.meals where id = '00000000-0000-4000-8000-0000000000a1'), 'lunch', 'upsert that lists meal_type: kept');

-- (f) an RPC that updates meals (log_planned_item path is covered in n4_meal_plans.test.sql; here a direct security-
-- definer update by service role leaves a moved time with a type stale-safe too)
reset role;
update public.meals set eaten_at = '2026-12-20 08:00+00' where id = '00000000-0000-4000-8000-0000000000a1';
select is((select meal_type from public.meals where id = '00000000-0000-4000-8000-0000000000a1'), 'breakfast', 'an update from another role (no type in the SET list) is re-derived too');

-- (g) another client cannot touch the meal (RLS unchanged), so the trigger cannot be used across clients
select tests.act_as(:'c2');
update public.meals set eaten_at = '2026-12-20 22:30+00' where id = '00000000-0000-4000-8000-0000000000a1';
reset role;
select is((select meal_type from public.meals where id = '00000000-0000-4000-8000-0000000000a1'), 'breakfast', 'another client cannot move the time or the type');
select is((select eaten_at from public.meals where id = '00000000-0000-4000-8000-0000000000a1'), '2026-12-20 08:00+00'::timestamptz, 'and the time is untouched');

select * from finish();
rollback;
