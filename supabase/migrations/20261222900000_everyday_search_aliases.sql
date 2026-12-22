-- Everyday search aliases (MJ-approved list, ~/sovafit-ops/reviews/everyday-search-gaps.md, 22 Dec 2026).
-- Add-only data: more names that find an EXISTING ref food. No new foods, no nutrition numbers, no schema or RLS change.
-- Each alias joins by exact ref food name; a name that is missing inserts nothing (insert..select). Existing (food, norm) pairs are kept.
-- Aliases are English; basmati is an alias of long-grain white rice only because the owner approved it.
-- Deploy order: independent of the web and phone apps.

set local lock_timeout = '5s';

insert into public.food_aliases (food_id, alias, lang)
select f.id, v.alias, 'en'
from (values
  ('Tomatoes, grape, raw', 'cherry tomatoes'),
  ('Tomatoes, grape, raw', 'cherry tomato'),
  ('Tomatoes, grape, raw', 'tomatoes cherry'),
  ('Beverages, coffee, brewed, breakfast blend', 'cold brew'),
  ('Beverages, coffee, brewed, breakfast blend', 'americano'),
  ('Coffee, Latte', 'flat white'),
  ('Water, carbonated, plain', 'sparkling water'),
  ('Egg, white, raw, fresh', 'egg whites'),
  ('Egg, white, raw, fresh', 'egg white'),
  ('Rice, white, long-grain, regular, enriched, cooked', 'basmati rice'),
  ('Rice, white, long-grain, regular, enriched, cooked', 'basmati'),
  ('Oatmeal, NFS', 'overnight oats'),
  ('Taco, NFS', 'tacos'),
  ('Soft drink, cola', 'coke'),
  ('Soft drink, cola', 'coca cola'),
  ('Soft drink, cola, diet', 'diet coke'),
  ('Cereal, corn flakes, plain', 'cornflakes'),
  ('Toaster pastries, fruit (includes apple, blueberry, cherry, strawberry)', 'pop tart'),
  ('Toaster pastries, fruit (includes apple, blueberry, cherry, strawberry)', 'pop tarts'),
  ('Doughnut, NFS', 'donut'),
  ('Doughnut, NFS', 'donuts'),
  ('Egg, whole, cooked, scrambled', 'scrambled eggs'),
  ('Egg, whole, cooked, omelet', 'omelette'),
  ('Bread, chapati or roti, plain, commercially prepared', 'chapati'),
  ('Bread, chapati or roti, plain, commercially prepared', 'chapatti'),
  ('Squash, summer, green, zucchini, includes skin, raw', 'courgette'),
  ('Eggplant, raw', 'aubergine'),
  ('Peppers, bell, green, raw', 'capsicum'),
  ('Peppers, bell, red, raw', 'capsicum')
) as v(food_name, alias)
join public.foods f on f.kind = 'ref' and f.deleted_at is null and f.name = v.food_name
on conflict (food_id, norm) do nothing;
