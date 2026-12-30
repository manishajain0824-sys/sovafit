-- Coach recipe form: a reopened recipe shows the same short name and detail line as when the food was added.
-- ref_food_labels can't be read directly (20261230100000), so this read hands the coach just the two texts for the food
-- versions their recipe points at. Additive only: one function. Same text rules as search_recipe_foods.
-- Deploy order: after 20261230100000, before the web change that calls it.

set local lock_timeout = '5s';

create function public.recipe_food_names(p_workspace_id uuid, p_version_ids uuid[])
returns table (version_id uuid, short_name text, detail text)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if (select auth.uid()) is null or p_workspace_id is null or not public.is_coach_of(p_workspace_id) then
    raise exception 'Only this workspace''s coaches can read its ingredients.' using errcode = '42501';
  end if;
  -- A recipe has at most 60 ingredients.
  if p_version_ids is null or cardinality(p_version_ids) > 60 then
    raise exception 'Ask for up to 60 foods.' using errcode = '22023';
  end if;
  return query
  select v.id,
    coalesce(l.short_name, case when f.kind = 'custom' then v.name else btrim(split_part(v.name, ',', 1)) end),
    coalesce(l.detail, case when f.kind = 'custom' then v.brand else coalesce(nullif(btrim(regexp_replace(
      substr(v.name, char_length(split_part(v.name, ',', 1)) + 2),
      '\s*\(Includes foods for USDA''s Food Distribution Program\)', '', 'i')), ''), v.brand) end)
  from public.food_versions v
  join public.foods f on f.id = v.food_id
  left join public.ref_food_labels l on l.food_id = f.id
  where v.id = any (p_version_ids)
    -- Shared foods, or this workspace's coach foods: never another workspace's or a client's own food.
    and (f.kind in ('ref', 'usda', 'off')
      or (f.kind = 'custom' and f.workspace_id = p_workspace_id and f.owner_role = 'coach'));
end;
$$;
revoke execute on function public.recipe_food_names(uuid, uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.recipe_food_names(uuid, uuid[]) to authenticated;
