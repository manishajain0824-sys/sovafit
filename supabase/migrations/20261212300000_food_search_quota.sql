-- N2 PR 3: request quota for the food-search Edge Function (plan: sovafit-ops/plans/nutrition/n2-plan.md).
-- The function calls this, as the service role, right before it calls USDA FoodData Central or Open Food Facts.
-- Cache hits never call it. Per user: 30 a minute and 400 a day. Globally (all users together), under the providers' own
-- limits: USDA 900 an hour (their key limit is 1,000), Open Food Facts 80 a minute (their product limit is 100).
-- Returns false when any limit is reached (the function then answers 429 food_search_busy). Deploy after
-- 20261212200000_n2_food_db.sql; the function itself ships after this migration.

create function public.take_food_search_quota(p_user_id uuid, p_upstream text) returns boolean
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
  return private.rate_take('food_global_off', interval '1 minute', 80);
end;
$$;
revoke execute on function public.take_food_search_quota(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.take_food_search_quota(uuid, text) to service_role;
