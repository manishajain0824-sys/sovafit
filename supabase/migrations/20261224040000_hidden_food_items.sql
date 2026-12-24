-- Hidden food items: a row a client swiped away ("Remove") from one of the Food lists. It hides the row from that list
-- only: no meal, meal item, food or day total is changed or deleted. Undo removes the marker.
-- Additive (one new table). Deploy BEFORE the app change that reads or writes it.
--   kind       the list: logged_meal (Saved > Logged meals), saved_food (Saved > Foods), recent_food (Recent & frequent
--              foods), past_meal (Meals you logged).
--   item_key   the row's key in that list, made by the app (packages/shared/src/food/hidden-items.ts): a food id or a
--              hash. Never a food or meal name.
--   hidden_at  the row comes back when it is logged, scanned or created again after this.
-- Owner-only: a coach never sees it. Goes with the account (cascade).
create table public.hidden_food_items (
  user_id uuid not null references auth.users on delete cascade,
  kind text not null check (kind in ('logged_meal', 'saved_food', 'recent_food', 'past_meal')),
  item_key text not null check (char_length(item_key) between 1 and 100),
  hidden_at timestamptz not null default now(),
  primary key (user_id, kind, item_key)
);
revoke all on table public.hidden_food_items from anon, authenticated, service_role;
grant select, insert, delete on public.hidden_food_items to authenticated;
-- Removing a row that came back moves hidden_at. (An upsert names every column it sends, so all are granted; the
-- policies below keep the row the person's own.)
grant update on public.hidden_food_items to authenticated;
alter table public.hidden_food_items enable row level security;
create policy hidden_food_items_select on public.hidden_food_items for select to authenticated
  using (user_id = (select auth.uid()));
create policy hidden_food_items_insert on public.hidden_food_items for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy hidden_food_items_update on public.hidden_food_items for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy hidden_food_items_delete on public.hidden_food_items for delete to authenticated
  using (user_id = (select auth.uid()));

-- At most 1000 markers per person (a new marker only: hiding a marked row again still works at the cap).
create function private.hidden_food_items_cap() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.hidden_food_items h where h.user_id = new.user_id and h.kind = new.kind and h.item_key = new.item_key)
     and (select count(*) from public.hidden_food_items h where h.user_id = new.user_id) >= 1000 then
    raise exception 'too many hidden food items' using errcode = '54000';
  end if;
  return new;
end;
$$;
revoke execute on function private.hidden_food_items_cap() from public, anon, authenticated, service_role;
create trigger hidden_food_items_cap before insert on public.hidden_food_items
  for each row execute function private.hidden_food_items_cap();
