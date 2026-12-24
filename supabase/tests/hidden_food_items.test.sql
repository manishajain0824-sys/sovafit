begin;
select plan(24);

-- Hidden food items (20261224040000_hidden_food_items.sql): owner-only markers; logged days never change.
select tests.create_user('hf-coach@t.local', 'Coach') as coach \gset
select tests.create_user('hf-a@t.local', 'Client A') as a \gset
select tests.create_user('hf-b@t.local', 'Client B') as b \gset
select tests.create_workspace('HF', :'coach') as ws \gset
select tests.add_client(:'ws', :'a');
select tests.add_client(:'ws', :'b');
select tests.create_user('hf-o@t.local', 'Outsider') as o \gset
select tests.create_user('hf-ocoach@t.local', 'Other coach') as ocoach \gset
select tests.create_workspace('HF2', :'ocoach') as ws2 \gset
select tests.add_client(:'ws2', :'o');
insert into public.meals (workspace_id, client_id, eaten_at, eaten_on, name, calories, protein_g, carbs_g, fat_g)
values (:'ws', :'a', '2026-12-20 12:00+00', '2026-12-20', 'HF lunch', 500, 30, 50, 15), (:'ws', :'a', '2026-12-20 12:00+00', '2026-12-20', 'HF snack', 120, 5, 10, 4);
create temp table hf_before as
  select m.eaten_on, count(*) n, sum(m.calories) kcal, sum(m.protein_g) p, sum(m.carbs_g) c, sum(m.fat_g) f, max(m.updated_at) at
  from public.meals m where m.client_id = :'a' group by 1;
create function pg_temp.hf_days(who uuid) returns setof hf_before language sql as $$
  select m.eaten_on, count(*), sum(m.calories), sum(m.protein_g), sum(m.carbs_g), sum(m.fat_g), max(m.updated_at)
  from public.meals m where m.client_id = who group by 1 $$;
grant select on hf_before to authenticated;

select ok((select relrowsecurity from pg_class where oid = 'public.hidden_food_items'::regclass), 'RLS is on');
select ok(not has_table_privilege('anon', 'public.hidden_food_items', 'select,insert,update,delete')
  and not has_table_privilege('service_role', 'public.hidden_food_items', 'select,insert,update,delete'), 'anon and service role have no access');

select tests.act_as(:'a');
select lives_ok(format($$insert into public.hidden_food_items (user_id, kind, item_key) values (%L, 'logged_meal', 'k1'), (%L, 'saved_food', 'k1')$$, :'a', :'a'), 'A hides a meal and a food');
select throws_ok(format($$insert into public.hidden_food_items (user_id, kind, item_key) values (%L, 'logged_meal', 'k1')$$, :'a'), '23505', null, 'one marker per row');
select lives_ok(format($$insert into public.hidden_food_items (user_id, kind, item_key, hidden_at) values (%L, 'logged_meal', 'k1', now())
  on conflict (user_id, kind, item_key) do update set user_id = excluded.user_id, kind = excluded.kind, item_key = excluded.item_key, hidden_at = excluded.hidden_at$$, :'a'), 'hiding it again moves the time (the app''s upsert)');
select throws_ok(format($$insert into public.hidden_food_items (user_id, kind, item_key) values (%L, 'other', 'k')$$, :'a'), '23514', null, 'an unknown list is refused');
select throws_ok(format($$insert into public.hidden_food_items (user_id, kind, item_key) values (%L, 'saved_food', '')$$, :'a'), '23514', null, 'an empty key is refused');
select throws_ok(format($$insert into public.hidden_food_items (user_id, kind, item_key) values (%L, 'saved_food', 'k')$$, :'b'), '42501', null, 'A cannot hide for B');
select throws_ok(format($$update public.hidden_food_items set user_id = %L$$, :'b'), '42501', null, 'A cannot hand a marker to B');
select is((select count(*)::int from public.hidden_food_items), 2, 'A reads both');
select results_eq(format('select * from pg_temp.hf_days(%L)', :'a'), 'select * from hf_before', 'hiding leaves A''s logged day and totals as they were');

-- Plain writes, no `returning` or `where`: those also apply the select policy, which would hide a loose update or delete
-- policy. A then reads her markers back.
reset role;
create temp table hf_marks as select * from public.hidden_food_items where user_id = :'a';
grant select on hf_marks to authenticated;
select tests.act_as(:'b');
select is((select count(*)::int from public.hidden_food_items), 0, 'B sees none of A''s');
update public.hidden_food_items set hidden_at = '2000-01-01';
select tests.act_as(:'a');
select results_eq('select * from public.hidden_food_items order by kind', 'select * from hf_marks order by kind', 'B cannot change A''s');
select tests.act_as(:'b');
delete from public.hidden_food_items;
select tests.act_as(:'a');
select results_eq('select * from public.hidden_food_items order by kind', 'select * from hf_marks order by kind', 'B cannot remove A''s');

select tests.act_as(:'o');
select is((select count(*)::int from public.hidden_food_items), 0, 'a client of another workspace sees none');
select throws_ok(format($$insert into public.hidden_food_items (user_id, kind, item_key) values (%L, 'saved_food', 'k')$$, :'a'), '42501', null, 'and cannot hide for A');

select tests.act_as(:'coach');
select is((select count(*)::int from public.hidden_food_items), 0, 'the coach sees none');
select throws_ok(format($$insert into public.hidden_food_items (user_id, kind, item_key) values (%L, 'saved_food', 'k')$$, :'a'), '42501', null, 'and cannot hide for A');
update public.hidden_food_items set hidden_at = '2000-01-01';
select tests.act_as(:'a');
select results_eq('select * from public.hidden_food_items order by kind', 'select * from hf_marks order by kind', 'the coach cannot change A''s');
select tests.act_as(:'coach');
delete from public.hidden_food_items;
select tests.act_as(:'a');
select results_eq('select * from public.hidden_food_items order by kind', 'select * from hf_marks order by kind', 'the coach cannot remove A''s');

with d as (delete from public.hidden_food_items where kind = 'logged_meal' returning 1)
select is((select count(*)::int from d), 1, 'Undo: A removes her marker');
select results_eq(format('select * from pg_temp.hf_days(%L)', :'a'), 'select * from hf_before', 'Undo leaves the logged day as it was too');

-- The cap: 1000 per person.
reset role;
insert into public.hidden_food_items (user_id, kind, item_key) select :'b', 'saved_food', 'cap-' || g from generate_series(1, 1000) g;
select tests.act_as(:'b');
select throws_ok(format($$insert into public.hidden_food_items (user_id, kind, item_key) values (%L, 'saved_food', 'one-more')$$, :'b'), '54000', null, 'the 1001st marker is refused');
select lives_ok(format($$insert into public.hidden_food_items (user_id, kind, item_key) values (%L, 'saved_food', 'cap-1')
  on conflict (user_id, kind, item_key) do update set hidden_at = excluded.hidden_at$$, :'b'), 'a hidden row can still be hidden again at the cap');

select * from finish();
rollback;
