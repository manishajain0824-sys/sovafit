-- Share a recipe to the community, PR 2: save a shared recipe to Mine (plan: sovafit-ops share-recipe, 30 Dec 2026).
--
-- save_community_recipe makes an ordinary client recipe for the caller from the FROZEN COPY in community_recipes,
-- through save_recipe, so every check and number is the same as for a recipe they typed themselves. The sharer's own
-- custom foods are copied into custom foods of the saver; nothing of the sharer's account is referenced. No policy or
-- existing function changes, so nobody sees more of an existing row than before.
--
-- Additive: two nullable columns on recipes, three indexes, two functions. Deploy before any app change that calls them.
-- Free tier ($0): a copy is one recipe (~3 KB of rows) plus one copy of its photo (up to ~400 KB with the thumbnail),
-- inside the existing limit of 300 recipes per client; no new bucket, cron or edge function.

set local lock_timeout = '5s';

-- Where a saved copy came from: for "save twice, get the same copy" and the source line. Both clear on their own when
-- the share or the sharer's account goes; recipes.is_saved_copy stays true.
alter table public.recipes
  add column saved_from_share_id uuid references public.community_recipes on delete set null,
  add column saved_from_user_id uuid references auth.users on delete set null;

create unique index recipes_saved_copy_idx on public.recipes (owner_id, saved_from_share_id)
  where deleted_at is null and saved_from_share_id is not null;
create index recipes_saved_from_share_idx on public.recipes (saved_from_share_id) where saved_from_share_id is not null;
create index recipes_saved_from_user_idx on public.recipes (saved_from_user_id) where saved_from_user_id is not null;

-- Saves a share the caller sees as a member (not their own) to their Mine. p_new_id is made on the device, which first
-- copies the photo in Storage to '{workspace}/{p_new_id}-{uuid}.webp' and passes {path, thumb_path} as p_photo (null
-- = no photo). Saving the same share again returns the same copy. Returns {recipe_id, version_id}, as save_recipe.
-- Errors (the message is the code): 42501 not_allowed, 22023 invalid / id_used / food_gone, 54000 food limit, and
-- whatever save_recipe raises (recipe limit, rate limit, photo).
create function public.save_community_recipe(p_share_id uuid, p_new_id uuid, p_photo jsonb default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_share public.community_recipes;
  v_copy public.recipes;
  v_source public.food_versions;
  v_food public.foods;
  v_values jsonb;
  v_version uuid;
  v_new_food uuid;
  v_label text;
  v_quantity numeric;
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
  -- my_community_recipes: live, in a community the caller can view (not removed, not paused), author still in it and
  -- not blocked. A coach has no Mine: save_recipe would make it a coach recipe.
  if not found or not coalesce(p_share_id = any (public.my_community_recipes()), false)
     or v_share.author_id = v_uid or public.is_coach_of(v_share.workspace_id)
     or not public.is_client_in(v_share.workspace_id, v_uid) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  -- save_recipe would change an existing recipe with this id.
  if exists (select 1 from public.recipes r where r.id = p_new_id) then
    raise exception 'id_used' using errcode = '22023';
  end if;

  for it in select value from jsonb_array_elements(v_share.ingredients) loop
    select * into v_source from public.food_versions where id = (it ->> 'food_version_id')::uuid;
    if not found then
      raise exception 'food_gone' using errcode = '22023';
    end if;
    select * into v_food from public.foods where id = v_source.food_id;
    v_version := v_source.id;
    -- What save_recipe would refuse the saver (the sharer's own food, or a food deleted since): the saver gets their
    -- own food with the shared version's name and numbers.
    if v_food.deleted_at is not null
       or (v_food.kind = 'custom'
         and not (v_food.workspace_id = v_share.workspace_id and v_food.owner_role = 'coach')) then
      v_values := private.food_version_values(v_source.id);
      select f.current_version_id into v_version from public.foods f
      where f.workspace_id = v_share.workspace_id and f.owner_id = v_uid and f.owner_role = 'client'
        and f.kind = 'custom' and f.deleted_at is null and f.name = v_source.name
        and private.food_version_values(f.current_version_id) = v_values
      limit 1;
      if not found then
        -- The same limit as save_custom_food.
        if (select count(*) from public.foods f where f.workspace_id = v_share.workspace_id and f.owner_id = v_uid
            and f.kind = 'custom' and f.deleted_at is null) >= 1000 then
          raise exception 'You have reached the limit of 1000 custom foods.' using errcode = '54000';
        end if;
        insert into public.foods (kind, workspace_id, owner_id, owner_role, name, brand)
        values ('custom', v_share.workspace_id, v_uid, 'client', v_source.name, v_source.brand)
        returning id into v_new_food;
        v_version := private.food_add_version(v_new_food, v_values, null, null, v_uid);
      end if;
    end if;

    -- A serving only the sharer has (user_food_servings) becomes grams, so the weight stays.
    v_label := it ->> 'serving_label';
    v_quantity := (it ->> 'quantity')::numeric;
    if lower(v_label) not in ('100 g', 'g', 'oz') and not exists (
        select 1 from jsonb_array_elements(v_source.servings) s where lower(s ->> 'label') = lower(v_label)) then
      v_label := 'g';
      v_quantity := (it ->> 'grams')::numeric;
    end if;
    v_ingredients := v_ingredients || jsonb_build_array(jsonb_build_object('food_version_id', v_version,
      'serving_label', v_label, 'quantity', v_quantity));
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

-- "Shared by <name>" on a saved copy while the sharer is still a member the caller can see and has not blocked; else
-- "From your community". Null for an ordinary recipe or one the caller can't read (the rules of recipes_select). A
-- definer for this one name, so visible_people is not widened.
create function public.recipe_source_line(p_recipe uuid) returns text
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
  where r.id = p_recipe and r.is_saved_copy
    and r.workspace_id <> all ((select public.coach_locked_workspaces())::uuid[])
    and (r.workspace_id = any ((select public.my_coach_workspaces())::uuid[])
      or (r.deleted_at is null and r.owner_id = (select auth.uid())
        and r.workspace_id = any ((select public.my_client_workspaces())::uuid[])));
$$;

revoke execute on function public.save_community_recipe(uuid, uuid, jsonb), public.recipe_source_line(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.save_community_recipe(uuid, uuid, jsonb), public.recipe_source_line(uuid)
  to authenticated;
