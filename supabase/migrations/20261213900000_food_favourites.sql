-- Food favourites: foods a client pinned to the top of Add food, with the serving and amount a tap adds.
-- Additive (one new table). Deploy BEFORE the app change that reads or writes it.
--   food_id          the food (any kind: usda, off, ref or custom); one favourite per person and food.
--   serving_label    the serving the one-tap add uses (same limits as meal_items); quantity the amount.
-- Owner-only: a coach never sees it. A signed-in user can only favourite a food they can already read (foods RLS runs in the
-- check). Goes with the account (cascade) and with the food if it is ever hard-deleted.
create table public.food_favourites (
  user_id uuid not null references auth.users on delete cascade,
  food_id uuid not null references public.foods on delete cascade,
  serving_label text not null check (char_length(serving_label) between 1 and 40),
  quantity numeric(8, 2) not null check (quantity > 0 and quantity <= 10000),
  created_at timestamptz not null default now(),
  primary key (user_id, food_id)
);
create index food_favourites_food_idx on public.food_favourites (food_id);
revoke all on table public.food_favourites from anon, authenticated, service_role;
grant select, insert, update, delete on public.food_favourites to authenticated;
alter table public.food_favourites enable row level security;
create policy food_favourites_select on public.food_favourites for select to authenticated
  using (user_id = (select auth.uid()));
create policy food_favourites_insert on public.food_favourites for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.foods f where f.id = food_favourites.food_id));
create policy food_favourites_update on public.food_favourites for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and exists (select 1 from public.foods f where f.id = food_favourites.food_id));
create policy food_favourites_delete on public.food_favourites for delete to authenticated
  using (user_id = (select auth.uid()));

-- At most 500 favourites per person (a new food only: saving an existing favourite again still works at the cap).
create function private.food_favourites_cap() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.food_favourites f where f.user_id = new.user_id and f.food_id = new.food_id)
     and (select count(*) from public.food_favourites f where f.user_id = new.user_id) >= 500 then
    raise exception 'too many favourites' using errcode = '54000';
  end if;
  return new;
end;
$$;
revoke execute on function private.food_favourites_cap() from public, anon, authenticated, service_role;
create trigger food_favourites_cap before insert on public.food_favourites
  for each row execute function private.food_favourites_cap();
