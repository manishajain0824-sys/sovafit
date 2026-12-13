-- Food search cache: the function now treats an entry as fresh for 90 days (was 7), so cleanup keeps entries untouched for
-- 180 days (was 90). Same function, same grants (create or replace keeps them), same checks; only the cleanup window changes.
create or replace function public.put_food_search_cache(p_q text, p_page int, p_response jsonb) returns void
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
    select d.q, d.page from public.food_search_cache d where d.fetched_at < now() - interval '180 days' limit 50);
end;
$$;
