begin;
select plan(11);

-- 20261222900000_everyday_search_aliases.sql: add-only aliases so everyday searches find a sensible USDA row.
-- Runs against the real loaded ref foods (no deletes). food_aliases RLS and grants are unchanged by that migration.
select tests.create_user('esa-client@t.local', 'Client') as u \gset
select tests.act_as(:'u');

select ok(exists (select 1 from public.search_ref_foods('cherry tomatoes', null, 3) where name = 'Tomatoes, grape, raw'), 'cherry tomatoes finds grape tomatoes in the top 3');
select ok(exists (select 1 from public.search_ref_foods('tomatoes cherry', null, 3) where name = 'Tomatoes, grape, raw'), 'tomatoes cherry finds grape tomatoes in the top 3');
select ok(exists (select 1 from public.search_ref_foods('cold brew', null, 3) where name = 'Beverages, coffee, brewed, breakfast blend'), 'cold brew finds brewed coffee in the top 3');
select ok(exists (select 1 from public.search_ref_foods('egg whites', null, 3) where name = 'Egg, white, raw, fresh'), 'egg whites finds egg white in the top 3');
select ok(exists (select 1 from public.search_ref_foods('cornflakes', null, 3) where name = 'Cereal, corn flakes, plain'), 'cornflakes finds plain corn flakes in the top 3');
select ok(exists (select 1 from public.search_ref_foods('donut', null, 3) where name = 'Doughnut, NFS'), 'donut finds doughnut in the top 3');
select ok(exists (select 1 from public.search_ref_foods('flat white', null, 3) where name = 'Coffee, Latte'), 'flat white finds latte in the top 3');
select ok(exists (select 1 from public.search_ref_foods('sparkling water', null, 3) where name = 'Water, carbonated, plain'), 'sparkling water finds plain carbonated water in the top 3');

select tests.act_as_anon();
select throws_ok($$select * from public.search_ref_foods('donut')$$, '42501', null, 'anon still cannot search');
reset role;

select is((select count(*)::int from public.food_aliases a where not exists (select 1 from public.foods f where f.id = a.food_id)), 0, 'no alias points at a missing food');
select is((select count(*)::int from public.food_aliases a join public.foods f on f.id = a.food_id
  where f.deleted_at is not null), 0, 'no alias points at a deleted food');

select * from finish();
rollback;
