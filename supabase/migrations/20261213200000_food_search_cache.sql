-- Food search cache: the trimmed result of a USDA search, keyed by the normalized search term and page, so a repeat search
-- takes no quota and calls no upstream. Only the food-search Edge Function (service role) reads and writes it, through the
-- two functions below. No user id and no log: a row says "someone searched this", never who (food choices are health data).
-- Additive only. The function treats a missing cache as a miss, so it can ship before or after this.

create table public.food_search_cache (
  q text not null check (char_length(q) between 2 and 60 and q = lower(btrim(q))),
  page int not null check (page between 1 and 20),
  response jsonb not null check (jsonb_typeof(response) = 'object' and pg_column_size(response) <= 32768),
  fetched_at timestamptz not null default now(),
  primary key (q, page)
);
create index food_search_cache_fetched_at_idx on public.food_search_cache (fetched_at);
alter table public.food_search_cache enable row level security;
-- No policies, and no table grants for the app roles: RLS alone would also deny, this is the second wall.
revoke all on public.food_search_cache from public, anon, authenticated;

-- The cached entry for a term and page, or no row. The function decides whether it is fresh (7 days) or only good as a fallback.
create function public.get_food_search_cache(p_q text, p_page int)
returns table (response jsonb, fetched_at timestamptz)
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  return query select c.response, c.fetched_at from public.food_search_cache c where c.q = p_q and c.page = p_page;
end;
$$;
revoke execute on function public.get_food_search_cache(text, int) from public, anon, authenticated, service_role;
grant execute on function public.get_food_search_cache(text, int) to service_role;

-- Store (or refresh) an entry. The term must already be normalized (trimmed, lowercase). Entries untouched for 90 days are
-- dropped on the way (at most 50 a call), so the table does not grow forever and an unpopular term leaves no trace.
create function public.put_food_search_cache(p_q text, p_page int, p_response jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  if p_q is null or p_q is distinct from lower(btrim(p_q)) or char_length(p_q) not between 2 and 60
     or p_page is null or p_page not between 1 and 20
     or p_response is null or jsonb_typeof(p_response) <> 'object' or pg_column_size(p_response) > 32768 then
    raise exception 'The request is not valid.' using errcode = '22023';
  end if;
  insert into public.food_search_cache as c (q, page, response, fetched_at)
  values (p_q, p_page, p_response, now())
  on conflict (q, page) do update set response = excluded.response, fetched_at = excluded.fetched_at;
  delete from public.food_search_cache where (q, page) in (
    select d.q, d.page from public.food_search_cache d where d.fetched_at < now() - interval '90 days' limit 50);
end;
$$;
revoke execute on function public.put_food_search_cache(text, int, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.put_food_search_cache(text, int, jsonb) to service_role;
