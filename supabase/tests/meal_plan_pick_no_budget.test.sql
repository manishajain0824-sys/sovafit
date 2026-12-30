begin;
select plan(8);

-- 20261230600000: a recipe-book pick has no budget (0 kcal). Workspace A: coach A, client A1. Workspace B: coach B, client B1.
select tests.create_user('pnb-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('pnb-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('pnb-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('pnb-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('PNB A', :'coach_a') as ws_a \gset
select tests.create_workspace('PNB B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_b', :'b1');
select json_build_object('workspace_id', :'ws_a', 'name', 'Picks', 'cycle_weeks', 1, 'items',
  '[{"week":1,"day":1,"slot":"Snack","position":0,"kind":"pick","kcal":0,"protein":0,"carbs":0,"fat":0}]'::jsonb)::text as doc \gset

select tests.authenticate_as(:'coach_b');
select throws_ok(format('select public.save_meal_plan(%L::jsonb)', :'doc'), '42501', null,
  'another workspace''s coach cannot save a pick plan here');
select tests.authenticate_as(:'a1');
select throws_ok(format('select public.save_meal_plan(%L::jsonb)', :'doc'), '42501', null, 'a client cannot save a plan');

select tests.authenticate_as(:'coach_a');
select lives_ok(format('select public.save_meal_plan(%L::jsonb)', :'doc'), 'a pick slot saves with no budget');
select is((select kcal::int || ':' || name from public.meal_plan_items where workspace_id = :'ws_a' and kind = 'pick'),
  '0:Pick from recipe book', 'stored with 0 kcal and the default name');
select throws_ok(format($$select public.save_meal_plan(jsonb_set(%L::jsonb, '{items,0,protein}', '-1'))$$, :'doc'), '22023', null,
  'amounts are still checked');
select tests.authenticate_as(:'coach_b');
select is((select count(*)::int from public.meal_plan_items where workspace_id = :'ws_a'), 0, 'another coach sees none of it');
select tests.authenticate_as(:'b1');
select is((select count(*)::int from public.meal_plan_items where workspace_id = :'ws_a'), 0, 'another workspace''s client sees none');
select tests.authenticate_as(:'a1');
select is((select count(*)::int from public.meal_plan_items where workspace_id = :'ws_a'), 0, 'an unassigned client sees none');
select * from finish();
rollback;
