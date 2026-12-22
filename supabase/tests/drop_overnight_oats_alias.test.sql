begin;
select plan(3);

-- 20261223300000_drop_overnight_oats_alias.sql
select is((select count(*)::int from public.food_aliases a join public.foods f on f.id = a.food_id
  where f.name = 'Oatmeal, NFS' and a.alias = 'overnight oats'), 0, 'no overnight oats alias on Oatmeal, NFS');

select tests.create_user('doo-client@t.local', 'Client') as u \gset
select tests.act_as(:'u');
select ok(not exists (select 1 from public.search_ref_foods('overnight oats', null, 5) where name = 'Oatmeal, NFS' and matched ilike '%overnight%'), 'overnight oats no longer returns Oatmeal, NFS as an alias hit');
reset role;
select is((select count(*)::int from public.food_aliases a join public.foods f on f.id = a.food_id
  where f.name = 'Eggplant, raw' and a.alias = 'aubergine'), 1, 'the other approved aliases stay');

select * from finish();
rollback;
