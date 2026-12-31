-- "Change this recipe" (approved 31 Dec 2026): a member's shared recipe or a coach recipe opens in the editor, and
-- saving it makes the caller's own copy. The original never changes, and a copy is never shared again.
--
-- community_recipe_lines gives the editor the shared ingredients; save_changed_recipe saves the changed version through
-- save_recipe, so every check and number is the same as for a recipe typed by the client. The access rule, the copy of
-- a sharer's own food and the serving rule move into private helpers, used by save_community_recipe too (its behaviour
-- does not change). No policy changes: nobody sees more of an existing row than saving a copy already gave them.
--
-- Additive: one nullable column on recipes, two indexes, four private helpers, two public functions, two replaced
-- functions. Deploy before any app change that calls them. Free tier ($0): a copy is one recipe (~3 KB of rows) plus
-- one copy of its photo, inside the existing limit of 300 recipes per client; no new bucket, cron or edge function.

set local lock_timeout = '5s';

-- The coach recipe a copy was made from: one live copy per client, and no source line for it.
alter table public.recipes
  add column saved_from_recipe_id uuid references public.recipes on delete set null;

create unique index recipes_saved_recipe_copy_idx on public.recipes (owner_id, saved_from_recipe_id)
  where deleted_at is null and saved_from_recipe_id is not null;
create index recipes_saved_from_recipe_idx on public.recipes (saved_from_recipe_id)
  where saved_from_recipe_id is not null;

-- ---------------------------------------------------------------------------------------------------------------
-- Private helpers (no one can call them; the functions below run as their owner).
-- ---------------------------------------------------------------------------------------------------------------

-- Is this another member's share the caller sees? my_community_recipes: live, in a community the caller can view (not
-- removed, not paused), author still in it and not blocked. Every caller also checks that they are a client of the
-- share's workspace, not its coach (a coach has no Mine: save_recipe would make it a coach recipe); those checks stay
-- in the public functions, where the two-step guard test looks for them.
create function private.community_recipe_savable(p_share public.community_recipes) returns boolean
language sql stable set search_path = '' as $$
  select coalesce(p_share.id = any (public.my_community_recipes())
    and p_share.author_id <> (select auth.uid()), false);
$$;

-- Would save_recipe let a client of the workspace use this food of another member? Not their own custom food, and not a
-- food deleted since.
create function private.shared_food_usable(p_food public.foods, p_ws uuid) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_food.deleted_at is null
    and (p_food.kind <> 'custom' or (p_food.workspace_id = p_ws and p_food.owner_role = 'coach')), false);
$$;

-- The version a client uses for a shared ingredient: the shared one, or (when they can't use it) their own food with
-- the shared version's name and numbers, made once and reused.
create function private.shared_food_copy(p_version_id uuid, p_ws uuid, p_uid uuid) returns uuid
language plpgsql set search_path = '' as $$
declare
  v_source public.food_versions;
  v_food public.foods;
  v_values jsonb;
  v_version uuid;
  v_new_food uuid;
begin
  select * into v_source from public.food_versions where id = p_version_id;
  if not found then
    raise exception 'food_gone' using errcode = '22023';
  end if;
  select * into v_food from public.foods where id = v_source.food_id;
  if private.shared_food_usable(v_food, p_ws) then
    return v_source.id;
  end if;
  v_values := private.food_version_values(v_source.id);
  select f.current_version_id into v_version from public.foods f
  where f.workspace_id = p_ws and f.owner_id = p_uid and f.owner_role = 'client'
    and f.kind = 'custom' and f.deleted_at is null and f.name = v_source.name
    and private.food_version_values(f.current_version_id) = v_values
  limit 1;
  if found then
    return v_version;
  end if;
  -- The same limit as save_custom_food.
  if (select count(*) from public.foods f where f.workspace_id = p_ws and f.owner_id = p_uid
      and f.kind = 'custom' and f.deleted_at is null) >= 1000 then
    raise exception 'You have reached the limit of 1000 custom foods.' using errcode = '54000';
  end if;
  insert into public.foods (kind, workspace_id, owner_id, owner_role, name, brand)
  values ('custom', p_ws, p_uid, 'client', v_source.name, v_source.brand)
  returning id into v_new_food;
  return private.food_add_version(v_new_food, v_values, null, null, p_uid);
end;
$$;

-- A shared line's {serving_label, quantity}. A serving only the sharer has (user_food_servings) becomes grams, so the
-- weight stays.
create function private.shared_serving(p_line jsonb, p_servings jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case
    when lower(p_line ->> 'serving_label') in ('100 g', 'g', 'oz')
      or exists (select 1 from jsonb_array_elements(p_servings) s
        where lower(s.value ->> 'label') = lower(p_line ->> 'serving_label'))
    then jsonb_build_object('serving_label', p_line ->> 'serving_label', 'quantity', (p_line ->> 'quantity')::numeric)
    else jsonb_build_object('serving_label', 'g', 'quantity', (p_line ->> 'grams')::numeric)
  end;
$$;

revoke execute on function private.community_recipe_savable(public.community_recipes),
  private.shared_food_usable(public.foods, uuid), private.shared_food_copy(uuid, uuid, uuid),
  private.shared_serving(jsonb, jsonb) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- Save to Mine, as in 20261230700100_community_recipe_copies.sql, now through the helpers above.
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.save_community_recipe(p_share_id uuid, p_new_id uuid, p_photo jsonb default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_share public.community_recipes;
  v_copy public.recipes;
  v_source public.food_versions;
  v_version uuid;
  v_ingredients jsonb := '[]';
  v_result jsonb;
  it jsonb;
begin
  if v_uid is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_share_id is null or p_new_id is null then
    raise exception 'invalid' using errcode = '22023';
  end if;
  -- One save at a time per person, so two taps make one copy (and one copy of each food).
  perform pg_advisory_xact_lock(hashtextextended('community_recipe_save:' || v_uid::text, 0));

  -- Already saved: the caller's own copy, also when the share has stopped since (a late retry).
  select * into v_copy from public.recipes r
  where r.owner_id = v_uid and r.saved_from_share_id = p_share_id and r.deleted_at is null
    and public.is_client_in(r.workspace_id, v_uid);
  if found then
    return jsonb_build_object('recipe_id', v_copy.id, 'version_id', v_copy.current_version_id);
  end if;

  -- Locked, so a stop or removal at the same moment waits.
  select * into v_share from public.community_recipes where id = p_share_id for share;
  if not private.community_recipe_savable(v_share) or public.is_coach_of(v_share.workspace_id)
     or not public.is_client_in(v_share.workspace_id, v_uid) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  -- save_recipe would change an existing recipe with this id.
  if exists (select 1 from public.recipes r where r.id = p_new_id) then
    raise exception 'id_used' using errcode = '22023';
  end if;

  for it in select value from jsonb_array_elements(v_share.ingredients) loop
    v_version := private.shared_food_copy((it ->> 'food_version_id')::uuid, v_share.workspace_id, v_uid);
    select * into v_source from public.food_versions where id = (it ->> 'food_version_id')::uuid;
    v_ingredients := v_ingredients || jsonb_build_array(
      jsonb_build_object('food_version_id', v_version) || private.shared_serving(it, v_source.servings));
  end loop;

  -- As the caller (auth.uid() is theirs): role, limits, photo and numbers are checked there. No notes are sent.
  v_result := public.save_recipe(jsonb_build_object('workspace_id', v_share.workspace_id, 'id', p_new_id,
    'name', v_share.name, 'yield_servings', v_share.yield_servings, 'cooked_weight_g', v_share.cooked_weight_g,
    'how_to', v_share.how_to, 'how_to_marks', v_share.how_to_marks, 'description', v_share.description,
    'categories', to_jsonb(v_share.categories), 'prep_minutes', v_share.prep_minutes,
    'cook_minutes', v_share.cook_minutes,
    'photo', case when p_photo is not null and jsonb_typeof(p_photo) <> 'null' then jsonb_build_object(
      'path', p_photo -> 'path', 'thumb_path', p_photo -> 'thumb_path',
      'width', v_share.photo_width, 'height', v_share.photo_height) end), v_ingredients);

  update public.recipes set is_saved_copy = true, saved_from_share_id = v_share.id,
    saved_from_user_id = v_share.author_id
  where id = p_new_id;
  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Change this recipe
-- ---------------------------------------------------------------------------------------------------------------

-- The shared ingredients for the editor, in order: [{food_version_id, serving_label, quantity, food_kind, source_id,
-- version}], version with the columns of food_versions the app reads. For a food the caller can't use it shows what
-- their copy of it would be (a custom food, not made yet: food_id null); food_version_id stays the shared one, which
-- save_changed_recipe takes. Same access as save_community_recipe. Errors: 42501 not_allowed, 22023 food_gone.
create function public.community_recipe_lines(p_share_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_share public.community_recipes;
  v public.food_versions;
  v_food public.foods;
  v_usable boolean;
  v_lines jsonb := '[]';
  it jsonb;
begin
  select * into v_share from public.community_recipes where id = p_share_id;
  if not private.community_recipe_savable(v_share) or public.is_coach_of(v_share.workspace_id)
     or not public.is_client_in(v_share.workspace_id, (select auth.uid())) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  for it in select value from jsonb_array_elements(v_share.ingredients) loop
    select * into v from public.food_versions where id = (it ->> 'food_version_id')::uuid;
    if not found then
      raise exception 'food_gone' using errcode = '22023';
    end if;
    select * into v_food from public.foods where id = v.food_id;
    v_usable := private.shared_food_usable(v_food, v_share.workspace_id);
    v_lines := v_lines || jsonb_build_array(private.shared_serving(it, v.servings) || jsonb_build_object(
      'food_version_id', v.id,
      'food_kind', case when v_usable then v_food.kind else 'custom' end,
      'source_id', case when v_usable then v_food.source_id end,
      'version', jsonb_build_object('id', v.id, 'food_id', case when v_usable then v.food_id end, 'name', v.name,
        'brand', v.brand, 'kcal', v.kcal, 'protein_g', v.protein_g, 'carbs_g', v.carbs_g, 'fat_g', v.fat_g,
        'fiber_g', v.fiber_g, 'sugar_g', v.sugar_g, 'sat_fat_g', v.sat_fat_g, 'sodium_mg', v.sodium_mg,
        'micros', v.micros, 'servings', v.servings)));
  end loop;
  return v_lines;
end;
$$;

-- Saves the changed version as the caller's own copy of one source: a member's share (p_share_id) or a coach recipe the
-- caller can see (p_source_recipe). p_recipe is save_recipe's payload with id (made on the device) and workspace_id;
-- the same id again updates the copy, so a retry is safe. Returns {recipe_id, version_id}, as save_recipe.
-- Errors (the message is the code): 42501 not_allowed, 22023 invalid / id_used / already_saved / food_gone, 54000 food
-- limit, and whatever save_recipe raises.
create function public.save_changed_recipe(p_recipe jsonb, p_ingredients jsonb, p_share_id uuid default null,
  p_source_recipe uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  v_uid uuid := (select auth.uid());
  v_ws uuid;
  v_id uuid;
  v_share public.community_recipes;
  v_source public.recipes;
  v_existing public.recipes;
  v_ingredients jsonb := p_ingredients;
  v_result jsonb;
  it record;
begin
  if v_uid is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if (p_share_id is null) = (p_source_recipe is null)
     or jsonb_typeof(p_recipe) is distinct from 'object' or p_recipe ? 'delete'
     or jsonb_typeof(p_recipe -> 'id') is distinct from 'string' or (p_recipe ->> 'id') !~ c_uuid
     or jsonb_typeof(p_recipe -> 'workspace_id') is distinct from 'string' or (p_recipe ->> 'workspace_id') !~ c_uuid then
    raise exception 'invalid' using errcode = '22023';
  end if;
  v_ws := (p_recipe ->> 'workspace_id')::uuid;
  v_id := (p_recipe ->> 'id')::uuid;
  -- The same lock as save_community_recipe: one copy of a source, and one copy of each food.
  perform pg_advisory_xact_lock(hashtextextended('community_recipe_save:' || v_uid::text, 0));

  -- The source, locked so a stop or delete at the same moment waits.
  if p_share_id is not null then
    select * into v_share from public.community_recipes where id = p_share_id for share;
    if not private.community_recipe_savable(v_share) or v_share.workspace_id <> v_ws or public.is_coach_of(v_ws)
       or not public.is_client_in(v_ws, v_uid) then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
  else
    select * into v_source from public.recipes where id = p_source_recipe for share;
    -- A coach recipe the caller sees as a current client (the rules of recipes_select).
    if not coalesce(v_source.owner_role = 'coach' and private.recipe_usable_by(v_source, v_ws, v_uid)
        and v_ws = any (public.my_client_workspaces()) and public.is_client_in(v_ws, v_uid)
        and not public.is_coach_of(v_ws), false) then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
  end if;

  -- save_recipe would change any recipe of theirs with this id.
  select * into v_existing from public.recipes where id = v_id for update;
  if found and not coalesce(v_existing.owner_id = v_uid and v_existing.owner_role = 'client'
      and (v_existing.saved_from_share_id = p_share_id or v_existing.saved_from_recipe_id = p_source_recipe), false) then
    raise exception 'id_used' using errcode = '22023';
  end if;
  if exists (select 1 from public.recipes r where r.owner_id = v_uid and r.deleted_at is null and r.id <> v_id
      and (r.saved_from_share_id = p_share_id or r.saved_from_recipe_id = p_source_recipe)) then
    raise exception 'already_saved' using errcode = '22023';
  end if;

  -- Shared ingredients the caller can't use become their own foods. Anything else goes to save_recipe's checks as sent,
  -- and so does a list it would refuse for its size (no food is made for that).
  if p_share_id is not null
     and (case when jsonb_typeof(p_ingredients) = 'array' then jsonb_array_length(p_ingredients) between 1 and 60
       else false end) then
    v_ingredients := '[]';
    for it in select value from jsonb_array_elements(p_ingredients) loop
      if exists (select 1 from jsonb_array_elements(v_share.ingredients) s
          where s.value ->> 'food_version_id' = it.value ->> 'food_version_id') then
        it.value := it.value || jsonb_build_object('food_version_id',
          private.shared_food_copy((it.value ->> 'food_version_id')::uuid, v_ws, v_uid));
      end if;
      v_ingredients := v_ingredients || jsonb_build_array(it.value);
    end loop;
  end if;

  -- As the caller: role, limits, photo and numbers are checked there.
  v_result := public.save_recipe(p_recipe, v_ingredients);

  -- One of v_share and p_source_recipe is null.
  update public.recipes set is_saved_copy = true, saved_from_share_id = v_share.id,
    saved_from_user_id = v_share.author_id, saved_from_recipe_id = p_source_recipe
  where id = v_id;
  return v_result;
end;
$$;

-- As in 20261230700100, and nothing on a copy of a coach recipe.
create or replace function public.recipe_source_line(p_recipe uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select 'Shared by ' || nullif(btrim(p.full_name), '')
     from public.communities c
     join public.community_members cm on cm.community_id = c.id and cm.user_id = r.saved_from_user_id
       and cm.removed_at is null
     join public.profiles p on p.id = cm.user_id
     where c.workspace_id = r.workspace_id and c.is_default
       and c.id = any ((select public.my_viewable_communities())::uuid[])
       and not public.has_blocked(r.workspace_id, cm.user_id)),
    'From your community')
  from public.recipes r
  where r.id = p_recipe and r.is_saved_copy and r.saved_from_recipe_id is null
    and r.workspace_id <> all ((select public.coach_locked_workspaces())::uuid[])
    and (r.workspace_id = any ((select public.my_coach_workspaces())::uuid[])
      or (r.deleted_at is null and r.owner_id = (select auth.uid())
        and r.workspace_id = any ((select public.my_client_workspaces())::uuid[])));
$$;

revoke execute on function public.community_recipe_lines(uuid), public.save_changed_recipe(jsonb, jsonb, uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.community_recipe_lines(uuid), public.save_changed_recipe(jsonb, jsonb, uuid, uuid)
  to authenticated;
