-- The same meal shown once: how much of it was logged the first time.
-- Read-only and additive (one new function; no table, row or policy changes). Deploy BEFORE the app change that calls it;
-- an app that gets no answer shows the row without "N servings".
--   p_meal_ids  the caller's meals on screen (at most 200).
--   returns     one entry per different exact amount of the same foods in the same units, over all time:
--               {"meal_ids": the asked meals with that amount, "first_at": when it was first logged,
--                "items": [{"food": food or recipe id, "unit": serving, "quantity": total}]}, earliest first.
--               The app works out which amounts are the same proportions (packages/shared/src/food/meal-once.ts).
-- Security definer because a client cannot read the recipe behind an old meal once it is unshared or removed, and the
-- meal would then look like a different one. It gives only the caller's own meals, in a workspace they are a current
-- client of, and only ids, units and amounts the caller logged. No user id argument: a coach gets nothing for a client's.
-- Way back: drop function public.first_meal_amounts(uuid[]);
set local lock_timeout = '5s';

create function public.first_meal_amounts(p_meal_ids uuid[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_meal_ids), 0) > 200 then
    raise exception 'too many meals' using errcode = '22023';
  end if;
  return (
    with amounts as (
      -- A food that is in a meal twice counts once, at its total.
      select i.workspace_id, i.meal_id, coalesce(v.food_id, r.recipe_id) as food, lower(btrim(i.serving_label)) as unit, sum(i.quantity) as quantity
      from public.meal_items i
      left join public.food_versions v on v.id = i.food_version_id
      left join public.recipe_versions r on r.id = i.recipe_version_id
      where i.client_id = v_uid
        and i.workspace_id = any ((select public.my_client_workspaces())::uuid[])
        and i.workspace_id <> all ((select public.coach_locked_workspaces())::uuid[])
      group by 1, 2, 3, 4
    ), held as (
      select a.workspace_id, a.meal_id,
        jsonb_agg(jsonb_build_array(a.food, a.unit) order by a.food, a.unit) as foods,
        jsonb_agg(jsonb_build_object('food', a.food, 'unit', a.unit, 'quantity', a.quantity) order by a.food, a.unit) as items
      from amounts a group by 1, 2
    ), asked as (
      select distinct h.workspace_id, h.foods from held h where h.meal_id = any (p_meal_ids)
    ), sizes as (
      select h.items, min(m.created_at) as first_at,
        coalesce(jsonb_agg(m.id order by m.created_at, m.id) filter (where m.id = any (p_meal_ids)), '[]'::jsonb) as meal_ids
      from held h
      join asked k on k.workspace_id = h.workspace_id and k.foods = h.foods
      join public.meals m on m.id = h.meal_id
      group by h.workspace_id, h.items
    ), kept as (
      -- The asked meals always; then the earliest amounts.
      select * from sizes s order by s.meal_ids = '[]'::jsonb, s.first_at limit 1000
    )
    select coalesce(jsonb_agg(jsonb_build_object('meal_ids', k.meal_ids, 'first_at', k.first_at, 'items', k.items) order by k.first_at), '[]'::jsonb)
    from kept k
  );
end $$;
revoke all on function public.first_meal_amounts(uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.first_meal_amounts(uuid[]) to authenticated;
