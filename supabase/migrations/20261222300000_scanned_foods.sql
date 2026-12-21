-- Scanned foods: foods a person scanned by barcode, kept for them in Saved > Foods (tagged "Scanned").
-- Additive (one new table). Deploy BEFORE the app change that reads or writes it.
--   food_id     the scanned food (any readable food); one row per person and food, a re-scan bumps created_at.
-- Owner-only: a coach never sees it. A signed-in user can only keep a food they can already read (foods RLS runs in the
-- check). Goes with the account (cascade) and with the food if it is ever hard-deleted.
create table public.scanned_foods (
  user_id uuid not null references auth.users on delete cascade,
  food_id uuid not null references public.foods on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, food_id)
);
create index scanned_foods_food_idx on public.scanned_foods (food_id);
revoke all on table public.scanned_foods from anon, authenticated, service_role;
grant select, insert, update, delete on public.scanned_foods to authenticated;
alter table public.scanned_foods enable row level security;
create policy scanned_foods_select on public.scanned_foods for select to authenticated
  using (user_id = (select auth.uid()));
create policy scanned_foods_insert on public.scanned_foods for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.foods f where f.id = scanned_foods.food_id));
create policy scanned_foods_update on public.scanned_foods for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and exists (select 1 from public.foods f where f.id = scanned_foods.food_id));
create policy scanned_foods_delete on public.scanned_foods for delete to authenticated
  using (user_id = (select auth.uid()));

-- At most 500 scanned foods per person (a new food only: scanning a kept food again still works at the cap).
create function private.scanned_foods_cap() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.scanned_foods s where s.user_id = new.user_id and s.food_id = new.food_id)
     and (select count(*) from public.scanned_foods s where s.user_id = new.user_id) >= 500 then
    raise exception 'too many scanned foods' using errcode = '54000';
  end if;
  return new;
end;
$$;
revoke execute on function private.scanned_foods_cap() from public, anon, authenticated, service_role;
create trigger scanned_foods_cap before insert on public.scanned_foods
  for each row execute function private.scanned_foods_cap();
