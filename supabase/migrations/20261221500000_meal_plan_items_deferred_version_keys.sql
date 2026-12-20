-- Deleting a workspace failed when one of its meal plans used the workspace's own recipe or custom food
-- (found in #719). The workspace delete cascades down two paths: workspaces > recipes/foods > *_versions, and
-- workspaces > meal_plans > meal_plan_versions > meal_plan_items. The plan items' keys to recipe_versions and
-- food_versions are NO ACTION and were checked as soon as the versions were gone, one level before the cascade reached
-- the plan items, so the delete stopped with 23503.
--
-- Fix: check those two keys at the end of the transaction, after every cascade has run. They still block removing a
-- version that a plan item keeps pointing at (the transaction fails at commit instead of at the statement). Nothing
-- catches these errors (every save checks versions itself), and no rows change. ALTER CONSTRAINT only updates the
-- catalog: no table scan, a short lock on meal_plan_items.
alter table public.meal_plan_items
  alter constraint meal_plan_items_recipe_version_id_fkey deferrable initially deferred;
alter table public.meal_plan_items
  alter constraint meal_plan_items_food_version_id_fkey deferrable initially deferred;
