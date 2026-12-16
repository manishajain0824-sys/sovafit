-- Barcode-miss fallback (backlog: sovafit-ops/backlog/barcode-miss-fallback.md). When a scan finds nothing in Open Food
-- Facts and the person uses Create a food, the food is saved with the barcode so the next scan in the same workspace
-- finds it. Reuses the workspace custom foods (foods kind = 'custom' + immutable food_versions) instead of a new table:
-- same visibility (RLS foods_select: the coach reads every custom food of the workspace, a current client reads the coach
-- pantry and their own), same write path (save_custom_food, SECURITY DEFINER; nobody writes foods directly), same versions.
--
--  foods.barcode  8-14 ASCII digits, custom foods only. Only the digits are stored (no photos); nutrition is what the
--                 person typed, per 100 g, in food_versions as before. One live entry per (workspace, owner, barcode):
--                 per owner, not per workspace, because a client cannot see another client's foods, so a
--                 workspace-wide unique key would block them with a duplicate they cannot see (and leak that it exists).
--                 Deleting the food clears its barcode, so the next scan misses again.
--
-- Workspace only: no cross-workspace or global sharing (owner decision needed first).
-- Deploy this BEFORE the app (the app reads foods.barcode and sends barcode to save_custom_food). The old app keeps
-- working: save_custom_food without a barcode behaves exactly as before.

set local lock_timeout = '5s';

alter table public.foods add column barcode text
  constraint foods_barcode_check check (barcode is null or (kind = 'custom' and barcode ~ '^[0-9]{8,14}$'));

create unique index foods_custom_barcode_idx on public.foods (workspace_id, barcode, owner_id)
  where kind = 'custom' and barcode is not null and deleted_at is null;

-- save_custom_food: as in 20261212200000_n2_food_db.sql, plus p_food.barcode (string of 8-14 digits, or null to clear;
-- left out, an edit keeps the saved barcode). A duplicate live barcode of the same owner in the workspace is 23505.
create or replace function public.save_custom_food(p_food jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_ws uuid;
  v_id uuid;
  v_role text;
  v_food public.foods;
  v_vals jsonb;
  v_ver uuid;
  v_has_barcode boolean := false;
  v_barcode text;
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if p_food is null or jsonb_typeof(p_food) <> 'object'
     or (p_food ->> 'workspace_id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or (p_food ? 'id' and jsonb_typeof(p_food -> 'id') <> 'null'
       and (p_food ->> 'id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
    raise exception 'The food is not valid.' using errcode = '22023';
  end if;
  if p_food ? 'barcode' then
    v_has_barcode := true;
    if jsonb_typeof(p_food -> 'barcode') = 'null' then
      v_barcode := null;
    elsif jsonb_typeof(p_food -> 'barcode') = 'string' and (p_food ->> 'barcode') ~ '^[0-9]{8,14}$' then
      v_barcode := p_food ->> 'barcode';
    else
      raise exception 'The barcode is not valid.' using errcode = '22023';
    end if;
  end if;
  v_ws := (p_food ->> 'workspace_id')::uuid;
  if public.is_coach_of(v_ws) then
    v_role := 'coach';
  elsif public.is_client_in(v_ws, v_uid) then
    v_role := 'client';
  else
    raise exception 'You cannot save foods here.' using errcode = '42501';
  end if;
  if not private.rate_take('custom_food:' || v_uid::text, interval '1 minute', 60) then
    raise exception 'rate_limited' using errcode = 'PT429', hint = 'Too many food changes. Try again in a minute.';
  end if;

  if p_food ? 'id' and jsonb_typeof(p_food -> 'id') <> 'null' then
    select * into v_food from public.foods where id = (p_food ->> 'id')::uuid and kind = 'custom' for update;
    if not found or v_food.workspace_id <> v_ws or v_food.owner_role <> v_role
       or (v_role = 'client' and v_food.owner_id is distinct from v_uid) then
      raise exception 'You cannot change this food.' using errcode = '42501';
    end if;
    v_id := v_food.id;
    if p_food ->> 'delete' = 'true' then
      update public.foods set deleted_at = coalesce(deleted_at, now()), barcode = null where id = v_id;
      return v_food.current_version_id;
    end if;
  else
    if (select count(*) from public.foods where workspace_id = v_ws and owner_id = v_uid and kind = 'custom'
        and deleted_at is null) >= 1000 then
      raise exception 'You have reached the limit of 1000 custom foods.' using errcode = '54000';
    end if;
  end if;

  -- The unique index is the real guard; this gives the plain-words message first.
  if v_barcode is not null and exists (select 1 from public.foods where kind = 'custom' and workspace_id = v_ws
      and owner_id = v_uid and barcode = v_barcode and deleted_at is null and id is distinct from v_id) then
    raise exception 'You already saved a food for this barcode.' using errcode = '23505';
  end if;

  v_vals := private.food_values(p_food);
  if v_id is not null then
    if v_has_barcode and v_barcode is distinct from v_food.barcode then
      update public.foods set barcode = v_barcode where id = v_id;
    end if;
    if v_food.current_version_id is not null and private.food_version_values(v_food.current_version_id) = v_vals
       and v_food.deleted_at is null then
      return v_food.current_version_id;
    end if;
    update public.foods set deleted_at = null where id = v_id;
  else
    insert into public.foods (kind, workspace_id, owner_id, owner_role, name, brand, barcode)
    values ('custom', v_ws, v_uid, v_role, v_vals ->> 'name', v_vals ->> 'brand', v_barcode)
    returning id into v_id;
  end if;
  v_ver := private.food_add_version(v_id, v_vals, null, null, v_uid);
  return v_ver;
end;
$$;

-- create or replace keeps the grants; restated so this file alone shows who may call it.
revoke execute on function public.save_custom_food(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.save_custom_food(jsonb) to authenticated;
