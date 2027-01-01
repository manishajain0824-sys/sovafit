-- Recipes on the shopping list (plan ~/sovafit-ops/feedback/2026-12-29-shopping-everywhere, 2a).
-- Additive (one new table and one function). Deploy BEFORE the app change that reads or writes them.
-- Stores only "recipe X at N servings" on a list; the ingredient lines are worked out on the phone, like the plan list.
-- Client-only, like shopping_list_items: no workspace_id, a row is reachable only through a list the caller can see,
-- and the lists are the client's own (a coach never sees them).

create table public.shopping_list_recipes (
  list_id uuid not null references public.shopping_lists on delete cascade,
  recipe_id uuid not null references public.recipes on delete cascade,
  servings numeric(5, 2) not null check (servings between 0.5 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Adding a recipe again replaces its servings, never doubles them.
  primary key (list_id, recipe_id)
);
create index shopping_list_recipes_recipe_idx on public.shopping_list_recipes (recipe_id);

create trigger shopping_list_recipes_touch before update on public.shopping_list_recipes
  for each row execute function public.touch_updated_at();

revoke all on table public.shopping_list_recipes from anon, authenticated, service_role;
grant select, insert, update, delete on public.shopping_list_recipes to authenticated;
alter table public.shopping_list_recipes enable row level security;

-- The subqueries run the lists and recipes policies as the caller. A row stays readable and removable after its recipe
-- is unshared or deleted; adding or changing one needs a recipe the caller can read, from the list's own workspace (a
-- client of two workspaces cannot mix them). Meal prep lists (kind 'prep', a later migration) take no recipes.
create policy shopping_list_recipes_select on public.shopping_list_recipes for select to authenticated
  using (exists (select 1 from public.shopping_lists l where l.id = shopping_list_recipes.list_id));
create policy shopping_list_recipes_insert on public.shopping_list_recipes for insert to authenticated
  with check (exists (select 1 from public.shopping_lists l join public.recipes r on r.workspace_id = l.workspace_id
    where l.id = shopping_list_recipes.list_id and r.id = shopping_list_recipes.recipe_id
      and r.deleted_at is null and l.kind <> 'prep'));
create policy shopping_list_recipes_update on public.shopping_list_recipes for update to authenticated
  using (exists (select 1 from public.shopping_lists l where l.id = shopping_list_recipes.list_id))
  with check (exists (select 1 from public.shopping_lists l join public.recipes r on r.workspace_id = l.workspace_id
    where l.id = shopping_list_recipes.list_id and r.id = shopping_list_recipes.recipe_id
      and r.deleted_at is null and l.kind <> 'prep'));
create policy shopping_list_recipes_delete on public.shopping_list_recipes for delete to authenticated
  using (exists (select 1 from public.shopping_lists l where l.id = shopping_list_recipes.list_id));

-- Cap (invoker rights, like the other list caps). The row's own recipe is not counted, so replacing works when full.
create function private.shopping_list_recipes_cap() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.shopping_list_recipes s
      where s.list_id = new.list_id and s.recipe_id <> new.recipe_id) >= 50 then
    raise exception 'A list can hold up to 50 recipes.' using errcode = '54000';
  end if;
  return new;
end;
$$;
revoke execute on function private.shopping_list_recipes_cap() from public, anon, authenticated, service_role;
create trigger shopping_list_recipes_cap before insert or update of list_id, recipe_id on public.shopping_list_recipes
  for each row execute function private.shopping_list_recipes_cap();

-- Add or replace one recipe and, in the same transaction, clear the ticks of the lines it changes (their keys come from
-- the phone, which works the lines out), so a line that grew is never left ticked. Invoker rights: all the policies
-- above and the items' own apply.
create function public.set_shopping_recipe(p_list uuid, p_recipe uuid, p_servings numeric, p_untick text[])
returns void language plpgsql security invoker set search_path = '' as $$
begin
  insert into public.shopping_list_recipes (list_id, recipe_id, servings) values (p_list, p_recipe, p_servings)
  on conflict (list_id, recipe_id) do update set servings = excluded.servings;
  delete from public.shopping_list_items i
  where i.list_id = p_list and i.source = 'plan' and i.plan_key = any (coalesce(p_untick, '{}'));
end;
$$;
revoke execute on function public.set_shopping_recipe(uuid, uuid, numeric, text[]) from public, anon, service_role;
grant execute on function public.set_shopping_recipe(uuid, uuid, numeric, text[]) to authenticated;
