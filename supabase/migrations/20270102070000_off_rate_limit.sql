-- Open Food Facts allows 15 product reads a minute per IP address (openfoodfacts.github.io/openfoodfacts-server/api/),
-- and every user's lookup leaves from the server's address: 80 a minute (20261212300000_food_search_quota.sql) was too high.
-- Now 2 per 10 s for all users together. Windows are fixed, so any 60 s touches at most 7 of them: at most 14 calls.
-- One user may take only 4 of those a minute, so one account cannot hold the shared allowance.
-- Only the 'off' branch changes; grants carry over.

create or replace function public.take_food_search_quota(p_user_id uuid, p_upstream text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  if p_user_id is null or p_upstream is null or p_upstream not in ('fdc', 'off') then
    raise exception 'The request is not valid.' using errcode = '22023';
  end if;
  -- The user's own limits first, so a user who is over does not use up everyone's shared allowance.
  if not private.rate_take('food_user_min:' || p_user_id::text, interval '1 minute', 30)
     or not private.rate_take('food_user_day:' || p_user_id::text, interval '1 day', 400) then
    return false;
  end if;
  if p_upstream = 'fdc' then
    return private.rate_take('food_global_fdc', interval '1 hour', 900);
  end if;
  if not private.rate_take('food_user_off_min:' || p_user_id::text, interval '1 minute', 4) then
    return false;
  end if;
  return private.rate_take('food_global_off', interval '10 seconds', 2);
end;
$$;
