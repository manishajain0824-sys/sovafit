begin;
select plan(19);

-- 20261223500000_meal_type_plan_rows_and_stale_guard.sql: the stored meal type follows a moved time only when the
-- app did not send the type (decided by the UPDATE's column list, not by comparing values).
-- c1's own zone is Asia/Kolkata (+05:30): 10:40 there is "Breakfast" by the clock. c2's profile is still the default 'UTC'.
select tests.create_user('mt-coach@t.local', 'Coach') as coach \gset
select tests.create_user('mt-c1@t.local', 'Client 1') as c1 \gset
select tests.create_user('mt-c2@t.local', 'Client 2') as c2 \gset
select tests.create_workspace('MT', :'coach') as ws \gset
select tests.add_client(:'ws', :'c1');
select tests.add_client(:'ws', :'c2');
update public.profiles set time_zone = 'Asia/Kolkata' where id in (:'c1', :'coach');
update public.profiles set time_zone = 'UTC' where id = :'c2';

select ok((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) from pg_proc p
  where p.oid in ('private.meals_type_sent()'::regprocedure, 'private.meals_type_rederive()'::regprocedure)), 'trigger functions are security definer, empty search_path');
select ok(not has_function_privilege('authenticated', 'private.meals_type_sent()', 'execute')
  and not has_function_privilege('authenticated', 'private.meals_type_rederive()', 'execute'), 'clients cannot call them');

-- a1: a Lunch eaten early (10:40 IST). a2: an ordinary lunch. a3: no stored type. a4: 10:40:23 Lunch. d1: a client on the default UTC.
insert into public.meals (id, workspace_id, client_id, eaten_at, eaten_on, name, calories, meal_type)
values ('00000000-0000-4000-8000-0000000000a1', :'ws', :'c1', '2026-12-20 10:40+05:30', '2026-12-20', null, 0, 'lunch'),
       ('00000000-0000-4000-8000-0000000000a2', :'ws', :'c1', '2026-12-20 12:30+05:30', '2026-12-20', null, 0, 'lunch'),
       ('00000000-0000-4000-8000-0000000000a3', :'ws', :'c1', '2026-12-20 12:30+05:30', '2026-12-20', null, 0, null),
       ('00000000-0000-4000-8000-0000000000a4', :'ws', :'c1', '2026-12-20 10:40:23+05:30', '2026-12-20', null, 0, 'lunch'),
       ('00000000-0000-4000-8000-0000000000a5', :'ws', :'c2', '2026-12-20 12:30+00', '2026-12-20', null, 0, 'lunch');
select tests.act_as(:'c1');

-- (a) old app (non-UTC client): moves the time, sends no meal_type -> re-derived on the client's own clock
update public.meals set eaten_at = '2026-12-20 08:00+05:30' where id = '00000000-0000-4000-8000-0000000000a2';
select is((select meal_type from public.meals where id = '00000000-0000-4000-8000-0000000000a2'), 'breakfast', 'old app moves the time: the type is re-derived (client''s zone)');

-- (b) new app: moves the time and sends Lunch again -> stays Lunch
update public.meals set eaten_at = '2026-12-20 10:40+05:30', meal_type = 'lunch' where id = '00000000-0000-4000-8000-0000000000a2';
select is((select meal_type from public.meals where id = '00000000-0000-4000-8000-0000000000a2'), 'lunch', 'new app moves the time to 10:40 and sends lunch: stays lunch');

-- (b2) the mark does not leak into the next update
update public.meals set eaten_at = '2026-12-20 19:00+05:30' where id = '00000000-0000-4000-8000-0000000000a2';
select is((select meal_type from public.meals where id = '00000000-0000-4000-8000-0000000000a2'), 'dinner', 'the "type sent" mark does not leak into the next update');

-- (c) time unchanged: the type never changes
update public.meals set note = 'x' where id = '00000000-0000-4000-8000-0000000000a1';
select is((select meal_type from public.meals where id = '00000000-0000-4000-8000-0000000000a1'), 'lunch', 'an edit that leaves the time alone keeps the stored type (lunch at 10:40)');
update public.meals set eaten_at = eaten_at where id = '00000000-0000-4000-8000-0000000000a1';
select is((select meal_type from public.meals where id = '00000000-0000-4000-8000-0000000000a1'), 'lunch', 'a write of the same time keeps it too');

-- (c2) seconds-only: an older app rounds 10:40:23 to 10:40:00 on a rename; same clock minute, so the type stays
update public.meals set eaten_at = '2026-12-20 10:40:00+05:30', name = 'Plan lunch' where id = '00000000-0000-4000-8000-0000000000a4';
select is((select meal_type from public.meals where id = '00000000-0000-4000-8000-0000000000a4'), 'lunch', 'a seconds-only change keeps the type');
-- (c3) day-only: the same clock time on another day keeps it too
update public.meals set eaten_at = '2026-12-19 10:40:00+05:30', eaten_on = '2026-12-19' where id = '00000000-0000-4000-8000-0000000000a4';
select is((select meal_type from public.meals where id = '00000000-0000-4000-8000-0000000000a4'), 'lunch', 'a day-only change keeps the type');

-- (d) a null type stays null when the time moves
update public.meals set eaten_at = '2026-12-20 08:00+05:30' where id = '00000000-0000-4000-8000-0000000000a3';
select is((select meal_type from public.meals where id = '00000000-0000-4000-8000-0000000000a3'), null, 'a meal with no stored type stays null');

-- (e) upsert (as the table owner: the trigger goes by the SET list whoever writes)
reset role;
insert into public.meals (id, workspace_id, client_id, eaten_at, eaten_on, name, calories)
values ('00000000-0000-4000-8000-0000000000a1', :'ws', :'c1', '2026-12-20 20:00+05:30', '2026-12-20', null, 0)
on conflict (id) do update set eaten_at = excluded.eaten_at;
select is((select meal_type from public.meals where id = '00000000-0000-4000-8000-0000000000a1'), 'dinner', 'upsert that does not list meal_type: re-derived');
insert into public.meals (id, workspace_id, client_id, eaten_at, eaten_on, name, calories, meal_type)
values ('00000000-0000-4000-8000-0000000000a1', :'ws', :'c1', '2026-12-20 10:40+05:30', '2026-12-20', null, 0, 'lunch')
on conflict (id) do update set eaten_at = excluded.eaten_at, meal_type = excluded.meal_type;
select is((select meal_type from public.meals where id = '00000000-0000-4000-8000-0000000000a1'), 'lunch', 'upsert that lists meal_type: kept');

-- (f) an update from another role without the type in the SET list is re-derived too
update public.meals set eaten_at = '2026-12-20 08:00+05:30' where id = '00000000-0000-4000-8000-0000000000a1';
select is((select meal_type from public.meals where id = '00000000-0000-4000-8000-0000000000a1'), 'breakfast', 'an update with no type in the SET list is re-derived');

-- (h) default-UTC client (zone unknown; client_zone would use the coach's): seconds-only keeps a picked type, a real minute change nulls it
update public.meals set eaten_at = '2026-12-20 12:30:40+00' where id = '00000000-0000-4000-8000-0000000000a5';
select is((select meal_type from public.meals where id = '00000000-0000-4000-8000-0000000000a5'), 'lunch', 'unknown zone, seconds-only change: the picked type is kept');
update public.meals set eaten_at = '2026-12-20 13:45+00' where id = '00000000-0000-4000-8000-0000000000a5';
select is((select meal_type from public.meals where id = '00000000-0000-4000-8000-0000000000a5'), null, 'unknown zone, minute moved: null');

-- (g) another client cannot touch the meal (RLS unchanged)
select tests.act_as(:'c2');
update public.meals set eaten_at = '2026-12-20 22:30+05:30' where id = '00000000-0000-4000-8000-0000000000a1';
reset role;
select is((select meal_type from public.meals where id = '00000000-0000-4000-8000-0000000000a1'), 'breakfast', 'another client cannot move the time or the type');
select is((select eaten_at from public.meals where id = '00000000-0000-4000-8000-0000000000a1'), '2026-12-20 08:00+05:30'::timestamptz, 'and the time is untouched');

-- (l) the one-off reset of existing rows: wrong types go back to null (the plan-row case is in n4_meal_plans)
update public.meals set meal_type = 'dinner' where id = '00000000-0000-4000-8000-0000000000a3';
select private.meal_type_reset_backfill();
select ok((select count(*) = 0 from public.meals where meal_type is not null and plan_item_id is null), 'the reset leaves no stored type on meals that were not logged from a plan');
select ok((select tgenabled = 'O' from pg_trigger where tgname = 'meals_before_write' and tgrelid = 'public.meals'::regclass), 'and meals_before_write is switched back on');

select * from finish();
rollback;
