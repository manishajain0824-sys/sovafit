-- Everyday search: "overnight oats" is a composite food (oats + milk/yoghurt), not cooked oatmeal. MJ's approved list keeps it
-- a two-food log, so the alias that sent it to "Oatmeal, NFS" (20261222900000_everyday_search_aliases.sql) is removed.
-- Delete-only, one alias, nothing else touched; no schema, RLS or grant change. Safe to run twice.
delete from public.food_aliases a
using public.foods f
where f.id = a.food_id and f.kind = 'ref' and f.name = 'Oatmeal, NFS' and a.alias = 'overnight oats';
