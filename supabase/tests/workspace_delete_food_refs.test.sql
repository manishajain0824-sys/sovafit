begin;
select plan(11);

-- Deleting a workspace removes its own recipes and custom foods (and their versions) and, on other cascade paths, the
-- meal plan items, logged meal items and recipe ingredients that point at those versions. The NO ACTION keys from those
-- rows to recipe_versions / food_versions must not stop the delete just because the cascades run in the wrong order
-- (found in #719: a meal plan that uses the workspace's own recipe). Fixtures are inserted directly (as postgres), one
-- workspace per path, so a failure names the path.
select tests.create_user('wdr-coach@t.local', 'Coach') as coach \gset
select tests.create_user('wdr-client@t.local', 'Client') as client \gset

create function pg_temp.recipe_version(p_ws uuid, p_owner uuid) returns uuid language plpgsql as $$
declare v_recipe uuid := gen_random_uuid(); v_ver uuid := gen_random_uuid();
begin
  insert into public.recipes (id, workspace_id, owner_id, owner_role, name, yield_servings)
    values (v_recipe, p_ws, p_owner, 'coach', 'Oats', 2);
  insert into public.recipe_versions (id, recipe_id, name, yield_servings, total_grams, grams_per_serving, kcal, protein_g,
      carbs_g, fat_g, fiber_g, sugar_g, sat_fat_g, sodium_mg, kcal_100g, protein_100g, carbs_100g, fat_100g, fiber_100g,
      sugar_100g, sat_fat_100g, sodium_100g, created_by)
    values (v_ver, v_recipe, 'Oats', 2, 400, 200, 600, 20, 100, 10, 8, 5, 2, 100, 150, 5, 25, 2.5, 2, 1.25, 0.5, 25, p_owner);
  update public.recipes set current_version_id = v_ver where id = v_recipe;
  return v_ver;
end $$;

create function pg_temp.food_version(p_ws uuid, p_owner uuid) returns uuid language plpgsql as $$
declare v_food uuid := gen_random_uuid(); v_ver uuid := gen_random_uuid();
begin
  insert into public.foods (id, kind, workspace_id, owner_id, owner_role, name) values (v_food, 'custom', p_ws, p_owner, 'coach', 'Shake');
  insert into public.food_versions (id, food_id, name, kcal, protein_g, carbs_g, fat_g, created_by)
    values (v_ver, v_food, 'Shake', 100, 10, 10, 2, p_owner);
  update public.foods set current_version_id = v_ver where id = v_food;
  return v_ver;
end $$;

create function pg_temp.plan_item(p_ws uuid, p_kind text, p_ver uuid) returns void language plpgsql as $$
declare v_plan uuid := gen_random_uuid(); v_pv uuid := gen_random_uuid();
begin
  insert into public.meal_plans (id, workspace_id, name, cycle_weeks) values (v_plan, p_ws, 'Plan', 1);
  insert into public.meal_plan_versions (id, plan_id, workspace_id, cycle_weeks) values (v_pv, v_plan, p_ws, 1);
  update public.meal_plans set current_version_id = v_pv where id = v_plan;
  insert into public.meal_plan_items (version_id, workspace_id, week, day, slot, position, kind, food_version_id,
      recipe_version_id, serving_label, quantity, grams, name, kcal, protein_g, carbs_g, fat_g)
    values (v_pv, p_ws, 1, 1, 'Breakfast', 0, p_kind, case p_kind when 'food' then p_ver end,
      case p_kind when 'recipe' then p_ver end, '1 serving', 1, 200, 'Item', 300, 10, 50, 5);
end $$;

create function pg_temp.meal_item(p_ws uuid, p_client uuid, p_food uuid, p_recipe uuid) returns void language plpgsql as $$
declare v_meal uuid := gen_random_uuid();
begin
  insert into public.meals (id, workspace_id, client_id, eaten_at, eaten_on, calories)
    values (v_meal, p_ws, p_client, now(), (now() at time zone 'utc')::date, 300);
  insert into public.meal_items (meal_id, workspace_id, client_id, food_version_id, recipe_version_id, name, serving_label,
      quantity, grams, kcal, protein_g, carbs_g, fat_g, fiber_g)
    values (v_meal, p_ws, p_client, p_food, p_recipe, 'Item', '1 serving', 1, 200, 300, 10, 50, 5, 2);
end $$;

-- The delete, then the plan items' deferred keys checked right away (as at commit) and deferred again.
\set del 'delete from public.workspaces where id = %L; set constraints public.meal_plan_items_recipe_version_id_fkey, public.meal_plan_items_food_version_id_fkey immediate; set constraints public.meal_plan_items_recipe_version_id_fkey, public.meal_plan_items_food_version_id_fkey deferred'

-- 1. Meal plan item -> the workspace's own recipe (the reported bug).
select tests.create_workspace('WDR plan recipe', :'coach') as ws1 \gset
select pg_temp.plan_item(:'ws1', 'recipe', pg_temp.recipe_version(:'ws1', :'coach'));
select lives_ok(format(:'del', :'ws1'),
  'a workspace whose meal plan uses its own recipe can be deleted');
select is((select count(*)::int from public.recipes where workspace_id = :'ws1'), 0, '... and its recipes are gone');

-- 2. Meal plan item -> the workspace's own custom food.
select tests.create_workspace('WDR plan food', :'coach') as ws2 \gset
select pg_temp.plan_item(:'ws2', 'food', pg_temp.food_version(:'ws2', :'coach'));
select lives_ok(format(:'del', :'ws2'),
  'a workspace whose meal plan uses its own custom food can be deleted');
select is((select count(*)::int from public.foods where workspace_id = :'ws2'), 0, '... and its foods are gone');

-- 3. Recipe ingredient -> the workspace's own custom food.
select tests.create_workspace('WDR ingredient', :'coach') as ws3 \gset
select pg_temp.recipe_version(:'ws3', :'coach') as r3, pg_temp.food_version(:'ws3', :'coach') as f3 \gset
insert into public.recipe_ingredients (recipe_id, position, food_version_id, name, serving_label, quantity, grams)
  select recipe_id, 0, :'f3', 'Shake', '1 scoop', 1, 30 from public.recipe_versions where id = :'r3';
select lives_ok(format(:'del', :'ws3'),
  'a workspace whose recipe uses its own custom food can be deleted');

-- 4. Logged meal items -> the workspace's own recipe and custom food.
select tests.create_workspace('WDR logged', :'coach') as ws4 \gset
select tests.add_client(:'ws4', :'client');
select pg_temp.meal_item(:'ws4', :'client', null, pg_temp.recipe_version(:'ws4', :'coach'));
select pg_temp.meal_item(:'ws4', :'client', pg_temp.food_version(:'ws4', :'coach'), null);
select lives_ok(format(:'del', :'ws4'),
  'a workspace whose clients logged its own recipe and custom food can be deleted');

-- 5. All at once, in one workspace.
select tests.create_workspace('WDR all', :'coach') as ws5 \gset
select tests.add_client(:'ws5', :'client');
select pg_temp.recipe_version(:'ws5', :'coach') as r5, pg_temp.food_version(:'ws5', :'coach') as f5 \gset
select pg_temp.plan_item(:'ws5', 'recipe', :'r5');
select pg_temp.plan_item(:'ws5', 'food', :'f5');
select pg_temp.meal_item(:'ws5', :'client', null, :'r5');
select pg_temp.meal_item(:'ws5', :'client', :'f5', null);
insert into public.recipe_ingredients (recipe_id, position, food_version_id, name, serving_label, quantity, grams)
  select recipe_id, 0, :'f5', 'Shake', '1 scoop', 1, 30 from public.recipe_versions where id = :'r5';
select lives_ok(format(:'del', :'ws5'),
  'a workspace using its own recipes and foods everywhere can be deleted');
select is((select count(*)::int from public.recipe_versions v where v.id = :'r5')
  + (select count(*)::int from public.food_versions v where v.id = :'f5'), 0, '... and the versions are gone');

-- The keys still guard: a version that a row outside the cascade still points at cannot be removed. Workspace 6's
-- recipe and food are used by workspace 7's plan (not possible through the app, only to prove the key still checks).
select tests.create_workspace('WDR keep 6', :'coach') as ws6 \gset
select tests.create_workspace('WDR keep 7', :'coach') as ws7 \gset
select pg_temp.recipe_version(:'ws6', :'coach') as r6, pg_temp.food_version(:'ws6', :'coach') as f6 \gset
select pg_temp.plan_item(:'ws7', 'recipe', :'r6');
select pg_temp.plan_item(:'ws7', 'food', :'f6');
select throws_ok(format(:'del', :'ws6'),
  '23503', null, 'a version still used by another workspace''s plan item blocks the delete');
select is((select count(*)::int from public.recipe_versions where id = :'r6'), 1, '... and the recipe version stays');
select is((select count(*)::int from public.meal_plan_items where recipe_version_id = :'r6' or food_version_id = :'f6'), 2,
  '... and the plan items still point at it');

select * from finish();
rollback;
