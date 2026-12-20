-- Shopping lists (nutrition screen 6; plan docs/superpowers/plans/2026-12-20-shopping-list.md).
-- Additive (two new tables). Deploy BEFORE the app change that reads or writes them.
-- Client-only, like user_food_servings: the client reads and writes their own rows directly under RLS; a coach never
-- sees them. The plan list itself is built on the phone and never stored; only its ticks are (source 'plan', plan_key).
--   shopping_lists       one row per own list, and one per week for the plan list once the client ticks or adds on it.
--   shopping_list_items  own items, and the tick state of plan lines.
-- Leaving the workspace hides them; deleting the account or the workspace removes them (cascade).

create table public.shopping_lists (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces on delete cascade,
  client_id uuid not null references auth.users on delete cascade,
  kind text not null check (kind in ('plan', 'own')),
  name text check (name = btrim(name) and char_length(name) between 1 and 40),
  week_start date check (extract(isodow from week_start) = 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint shopping_lists_plan_has_week check ((kind = 'plan') = (week_start is not null)),
  constraint shopping_lists_own_has_name check ((kind = 'own') = (name is not null))
);
create unique index shopping_lists_plan_week_key on public.shopping_lists (client_id, workspace_id, week_start)
  where kind = 'plan';
create index shopping_lists_client_idx on public.shopping_lists (client_id, workspace_id);
create index shopping_lists_workspace_idx on public.shopping_lists (workspace_id);

create table public.shopping_list_items (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.shopping_lists on delete cascade,
  source text not null check (source in ('own', 'plan')),
  name text not null check (name = btrim(name) and char_length(name) between 1 and 80),
  amount text check (char_length(amount) <= 20),
  plan_key text check (char_length(plan_key) between 1 and 140),
  checked boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint shopping_list_items_plan_has_key check ((source = 'plan') = (plan_key is not null)),
  constraint shopping_list_items_own_amount check (source = 'own' or amount is null)
);
create unique index shopping_list_items_plan_key on public.shopping_list_items (list_id, plan_key) where plan_key is not null;
create index shopping_list_items_list_idx on public.shopping_list_items (list_id);

create trigger shopping_lists_touch before update on public.shopping_lists
  for each row execute function public.touch_updated_at();
create trigger shopping_list_items_touch before update on public.shopping_list_items
  for each row execute function public.touch_updated_at();

revoke all on table public.shopping_lists, public.shopping_list_items from anon, authenticated, service_role;
grant select, insert, update, delete on public.shopping_lists, public.shopping_list_items to authenticated;
alter table public.shopping_lists enable row level security;
alter table public.shopping_list_items enable row level security;

-- Lists: only the client's own, in a workspace where they are a client now. The with-check on update stops a list
-- being moved to another person or workspace.
create policy shopping_lists_select on public.shopping_lists for select to authenticated
  using (client_id = (select auth.uid()) and workspace_id = any ((select public.my_client_workspaces())::uuid[]));
create policy shopping_lists_insert on public.shopping_lists for insert to authenticated
  with check (client_id = (select auth.uid()) and workspace_id = any ((select public.my_client_workspaces())::uuid[]));
create policy shopping_lists_update on public.shopping_lists for update to authenticated
  using (client_id = (select auth.uid()) and workspace_id = any ((select public.my_client_workspaces())::uuid[]))
  with check (client_id = (select auth.uid()) and workspace_id = any ((select public.my_client_workspaces())::uuid[]));
create policy shopping_lists_delete on public.shopping_lists for delete to authenticated
  using (client_id = (select auth.uid()) and workspace_id = any ((select public.my_client_workspaces())::uuid[]));
-- Coaches match no rows above; the catalog rule (coach_db_enforcement.test.sql) still wants the two-step layer on every
-- table with a workspace_id and a policy. It never limits a client.
create policy coach_two_step on public.shopping_lists as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));

-- Items: only in a list the caller can see (runs the lists policies as the caller), so an item cannot be added to or
-- moved into someone else's list.
create policy shopping_list_items_select on public.shopping_list_items for select to authenticated
  using (exists (select 1 from public.shopping_lists l where l.id = shopping_list_items.list_id));
create policy shopping_list_items_insert on public.shopping_list_items for insert to authenticated
  with check (exists (select 1 from public.shopping_lists l where l.id = shopping_list_items.list_id));
create policy shopping_list_items_update on public.shopping_list_items for update to authenticated
  using (exists (select 1 from public.shopping_lists l where l.id = shopping_list_items.list_id))
  with check (exists (select 1 from public.shopping_lists l where l.id = shopping_list_items.list_id));
create policy shopping_list_items_delete on public.shopping_list_items for delete to authenticated
  using (exists (select 1 from public.shopping_lists l where l.id = shopping_list_items.list_id));

-- Caps (invoker rights: the counts run under the caller's RLS, which shows exactly their own rows). Volatile, so rows
-- added earlier in the same multi-row insert count too ("Add N items" is one insert). Also on update, so turning a plan
-- list into an own list or moving items between lists cannot get past them.
create function private.shopping_lists_cap() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.kind = 'own' and (select count(*) from public.shopping_lists l
      where l.client_id = new.client_id and l.workspace_id = new.workspace_id and l.kind = 'own' and l.id <> new.id) >= 20 then
    raise exception 'You can have up to 20 lists.' using errcode = '54000';
  end if;
  return new;
end;
$$;
revoke execute on function private.shopping_lists_cap() from public, anon, authenticated, service_role;
create trigger shopping_lists_cap before insert or update of kind, client_id, workspace_id on public.shopping_lists
  for each row execute function private.shopping_lists_cap();

create function private.shopping_list_items_cap() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.shopping_list_items i where i.list_id = new.list_id and i.id <> new.id) >= 200 then
    raise exception 'A list can hold up to 200 items.' using errcode = '54000';
  end if;
  return new;
end;
$$;
revoke execute on function private.shopping_list_items_cap() from public, anon, authenticated, service_role;
create trigger shopping_list_items_cap before insert or update of list_id on public.shopping_list_items
  for each row execute function private.shopping_list_items_cap();
