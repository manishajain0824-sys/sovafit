-- Share a recipe to the community, PR 1: share, update, stop, coach remove (plan: sovafit-ops share-recipe, 30 Dec 2026).
--
-- Sharing makes a FROZEN COPY in community_recipes, and the group reads only that copy. recipes, recipe_versions,
-- recipe_ingredients, their policies and save_recipe are not changed, so nobody sees more of an existing recipe than
-- before. The copy never has the notes. Stopping (owner, coach, or deleting the recipe) clears the copy and keeps the
-- row, which the daily cap and the "removed by coach" rule read.
--
-- Additive: one table, two columns, one trigger on recipes, five functions; can_access_recipe_photo and
-- recipe_photo_files_to_prune replaced with the same signatures; the recipe photo delete policy narrowed. Ships OFF
-- (app_config.community_recipes_min_build is null). No post is made yet: the recipe post card comes later.
-- Deploy before any web or app change that reads it.
-- Free tier ($0): a share is ~5 KB of text and reuses the recipe's photo file; no new bucket, cron or function.

set local lock_timeout = '5s';

alter table public.app_config
  add column community_recipes_min_build integer check (community_recipes_min_build > 0);
comment on column public.app_config.community_recipes_min_build is
  'First iOS build that shows shared community recipes. Sharing works once ios_min_build >= this; null = off.';

-- Set by save_community_recipe (the next migration) on a copy saved from another member; such a copy is never shared
-- again. A flag of its own, so it stays true after the share it came from is gone.
alter table public.recipes add column is_saved_copy boolean not null default false;

create table public.community_recipes (
  id uuid primary key default gen_random_uuid(),
  community_id uuid not null,
  workspace_id uuid not null references public.workspaces on delete cascade,
  author_id uuid not null,
  recipe_id uuid not null references public.recipes on delete cascade,
  -- Made on the device: a retried share returns the same row, and the recipe post (later) gets this id.
  post_id uuid not null,
  -- The frozen copy: all cleared when the share stops.
  name text,
  description text,
  how_to text,
  how_to_marks jsonb,
  categories text[],
  yield_servings numeric(5, 2),
  cooked_weight_g numeric(8, 1),
  prep_minutes smallint,
  cook_minutes smallint,
  photo_path text,
  photo_thumb_path text,
  photo_width integer,
  photo_height integer,
  -- [{food_version_id, name, brand, serving_label, quantity, grams}] in order.
  ingredients jsonb,
  -- {total_grams, grams_per_serving, unknown_nutrients, per_serving: {...}, per_100g: {...}} from the current version.
  numbers jsonb,
  -- recipes.updated_at when copied: "the group sees the earlier version" once the recipe is newer.
  source_updated_at timestamptz not null,
  -- Hash of the shared fields (never the notes), kept on stop: a recipe the coach removed can't be shared again
  -- while it still has this fingerprint.
  fingerprint text not null,
  shared_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  stopped_at timestamptz,
  stopped_by uuid references auth.users on delete set null,
  stop_reason text check (stop_reason in ('owner', 'coach', 'deleted')),
  foreign key (community_id, workspace_id) references public.communities (id, workspace_id) on delete cascade,
  -- Leaving the workspace removes the membership, and with it the share.
  foreign key (community_id, author_id) references public.community_members (community_id, user_id) on delete cascade,
  unique (author_id, post_id),
  check ((stopped_at is null) = (stop_reason is null)),
  check (stopped_at is not null
    or (name is not null and how_to is not null and how_to_marks is not null and categories is not null
      and yield_servings is not null and ingredients is not null and numbers is not null)),
  check (stopped_at is null
    or num_nonnulls(name, description, how_to, how_to_marks, categories, yield_servings, cooked_weight_g, prep_minutes,
      cook_minutes, photo_path, photo_thumb_path, photo_width, photo_height, ingredients, numbers) = 0)
);
create unique index community_recipes_live_idx on public.community_recipes (recipe_id) where stopped_at is null;
create index community_recipes_recipe_idx on public.community_recipes (recipe_id);
create index community_recipes_feed_idx on public.community_recipes (community_id, shared_at desc);
create index community_recipes_author_idx on public.community_recipes (author_id, shared_at);
create index community_recipes_workspace_idx on public.community_recipes (workspace_id);
create index community_recipes_stopped_by_idx on public.community_recipes (stopped_by);

-- Read only: every change goes through the functions below.
revoke all on table public.community_recipes from anon, authenticated, service_role;
grant select on public.community_recipes to authenticated, service_role;
alter table public.community_recipes enable row level security;

-- The live shares the caller sees as a member: of a community they can view, by an author still in it whom they have not
-- blocked. A definer, because clients can't read each other's community_members rows; it answers only about the caller.
-- One rule for the table policy and the shared photo.
create function public.my_community_recipes() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(s.id), '{}'::uuid[])
  from public.community_recipes s
  join public.community_members cm on cm.community_id = s.community_id and cm.user_id = s.author_id
    and cm.removed_at is null
  where s.stopped_at is null
    and s.community_id = any ((select public.my_viewable_communities())::uuid[])
    and s.workspace_id <> all ((select public.coach_locked_workspaces())::uuid[])
    and not public.has_blocked(s.workspace_id, s.author_id);
$$;
revoke execute on function public.my_community_recipes() from public, anon, authenticated, service_role;
grant execute on function public.my_community_recipes() to authenticated;

-- The workspace's coach reads every row. The author reads their own (to see "removed by coach"). Members: the helper.
create policy community_recipes_select on public.community_recipes for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or (author_id = (select auth.uid()) and workspace_id = any ((select public.my_client_workspaces())::uuid[]))
    or id = any ((select public.my_community_recipes())::uuid[]));
create policy coach_two_step on public.community_recipes as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));

-- A paused client changes nothing (as for every other table a client writes).
create trigger billing_client_lock before insert or update or delete on public.community_recipes
  for each row execute function private.billing_client_lock_guard();
create trigger billing_client_lock_delete before delete on public.community_recipes
  for each statement execute function private.billing_client_lock_guard();

-- ---------------------------------------------------------------------------------------------------------------
-- Private helpers (no one can call them; the functions below run as their owner).
-- ---------------------------------------------------------------------------------------------------------------

-- The copy of a recipe as it is now, in the copy columns and source_updated_at (the rest is left null). No notes.
create function private.community_recipe_snapshot(p_recipe public.recipes) returns public.community_recipes
language plpgsql stable set search_path = '' as $$
declare
  s public.community_recipes;
  v public.recipe_versions;
begin
  select * into v from public.recipe_versions where id = p_recipe.current_version_id;
  if not found then
    raise exception 'cannot_share' using errcode = '42501';
  end if;
  s.recipe_id := p_recipe.id;
  s.name := p_recipe.name;
  s.description := p_recipe.description;
  s.how_to := p_recipe.how_to;
  s.how_to_marks := p_recipe.how_to_marks;
  s.categories := p_recipe.categories;
  s.yield_servings := p_recipe.yield_servings;
  s.cooked_weight_g := p_recipe.cooked_weight_g;
  s.prep_minutes := p_recipe.prep_minutes;
  s.cook_minutes := p_recipe.cook_minutes;
  s.photo_path := p_recipe.photo_path;
  s.photo_thumb_path := p_recipe.photo_thumb_path;
  s.photo_width := p_recipe.photo_width;
  s.photo_height := p_recipe.photo_height;
  select coalesce(jsonb_agg(jsonb_build_object('food_version_id', i.food_version_id, 'name', i.name, 'brand', i.brand,
      'serving_label', i.serving_label, 'quantity', i.quantity, 'grams', i.grams) order by i.position), '[]')
    into s.ingredients
  from public.recipe_ingredients i where i.recipe_id = p_recipe.id;
  s.numbers := jsonb_build_object('total_grams', v.total_grams, 'grams_per_serving', v.grams_per_serving,
    'unknown_nutrients', v.unknown_nutrients,
    'per_serving', jsonb_build_object('kcal', v.kcal, 'protein_g', v.protein_g, 'carbs_g', v.carbs_g, 'fat_g', v.fat_g,
      'fiber_g', v.fiber_g, 'sugar_g', v.sugar_g, 'sat_fat_g', v.sat_fat_g, 'sodium_mg', v.sodium_mg, 'micros', v.micros),
    'per_100g', jsonb_build_object('kcal', v.kcal_100g, 'protein_g', v.protein_100g, 'carbs_g', v.carbs_100g,
      'fat_g', v.fat_100g, 'fiber_g', v.fiber_100g, 'sugar_g', v.sugar_100g, 'sat_fat_g', v.sat_fat_100g,
      'sodium_mg', v.sodium_100g, 'micros', v.micros_100g));
  s.source_updated_at := p_recipe.updated_at;
  -- Only what someone typed or picked: not the notes, not updated_at, not the worked-out numbers. Category order
  -- doesn't count; ingredient order does.
  s.fingerprint := encode(sha256(convert_to(jsonb_build_array(s.name, s.description, s.how_to, s.how_to_marks,
    (select jsonb_agg(c order by c) from unnest(s.categories) c), s.yield_servings, s.cooked_weight_g, s.prep_minutes,
    s.cook_minutes, s.photo_path, s.photo_thumb_path, s.photo_width, s.photo_height, s.ingredients)::text, 'UTF8')), 'hex');
  return s;
end;
$$;

-- Ends a share: clears the copy, keeps the row. Callers check who may.
create function private.community_recipe_stop(p_id uuid, p_reason text, p_by uuid) returns void
language sql security definer set search_path = '' as $$
  update public.community_recipes set
    stopped_at = coalesce(stopped_at, now()), stopped_by = p_by, stop_reason = p_reason, updated_at = now(),
    name = null, description = null, how_to = null, how_to_marks = null, categories = null, yield_servings = null,
    cooked_weight_g = null, prep_minutes = null, cook_minutes = null, photo_path = null, photo_thumb_path = null,
    photo_width = null, photo_height = null, ingredients = null, numbers = null
  where id = p_id;
$$;

-- Deleting a recipe stops its share. A trigger, so save_recipe stays as it is; not "update of deleted_at", which would
-- miss recipes_owner_gone setting it. When the owner's account is going (no owner left), the share is deleted instead:
-- the membership it hangs off is being removed in the same statement, so the row can't be rewritten.
create function private.community_recipes_recipe_deleted() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.owner_id is null then
    delete from public.community_recipes where recipe_id = new.id;
  else
    perform private.community_recipe_stop(s.id, 'deleted', null)
    from public.community_recipes s where s.recipe_id = new.id and s.stopped_at is null;
  end if;
  return null;
end;
$$;
create trigger community_recipes_recipe_deleted after update on public.recipes
  for each row when (old.deleted_at is null and new.deleted_at is not null)
  execute function private.community_recipes_recipe_deleted();

revoke execute on function private.community_recipe_snapshot(public.recipes),
  private.community_recipe_stop(uuid, text, uuid), private.community_recipes_recipe_deleted()
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- share / update / stop / remove
-- ---------------------------------------------------------------------------------------------------------------
-- Errors (the message is the code): 42501 cannot_share / sharing_off / removed_by_coach / not_allowed, 23505
-- already_shared, 22023 post_id_used / not_shared / invalid, PT429 share_limit / client_paused.

-- Shares the caller's own live client recipe with their workspace's community. p_body is the post's words: checked now,
-- used once the recipe post card exists (no post is made here yet). Retrying with the same p_post_id returns the share.
create function public.share_community_recipe(p_recipe uuid, p_post_id uuid, p_body text default '')
returns public.community_recipes
language plpgsql security definer set search_path = '' as $$
declare
  -- Shares per author in 24 hours, stopped ones included.
  c_daily_cap constant integer := 10;
  v_uid uuid := (select auth.uid());
  v_recipe public.recipes;
  v_share public.community_recipes;
  v_community uuid;
begin
  if p_recipe is null or p_post_id is null or char_length(coalesce(p_body, '')) > 2000 then
    raise exception 'invalid' using errcode = '22023';
  end if;
  -- Locked, so a delete at the same moment waits and then stops this share.
  select * into v_recipe from public.recipes where id = p_recipe for update;
  if not found or v_uid is null or v_recipe.owner_role <> 'client' or v_recipe.owner_id is distinct from v_uid
     or not public.is_client_in(v_recipe.workspace_id, v_uid) then
    raise exception 'cannot_share' using errcode = '42501';
  end if;
  -- One share at a time per author, so two at once can't pass the cap.
  perform pg_advisory_xact_lock(hashtextextended('community_recipe_share:' || v_uid::text, 0));

  select * into v_share from public.community_recipes where author_id = v_uid and post_id = p_post_id;
  if found then
    if v_share.recipe_id = p_recipe and v_share.stopped_at is null then
      return v_share;
    end if;
    raise exception 'post_id_used' using errcode = '22023';
  end if;

  if v_recipe.deleted_at is not null or v_recipe.is_saved_copy then
    raise exception 'cannot_share' using errcode = '42501';
  end if;
  if not coalesce((select c.community_recipes_min_build is not null and c.ios_min_build >= c.community_recipes_min_build
      from public.app_config c limit 1), false) then
    raise exception 'sharing_off' using errcode = '42501';
  end if;
  select cm.community_id into v_community
  from public.community_members cm join public.communities c on c.id = cm.community_id
  where c.workspace_id = v_recipe.workspace_id and c.is_default and cm.user_id = v_uid and cm.removed_at is null;
  if v_community is null then
    raise exception 'cannot_share' using errcode = '42501';
  end if;
  if exists (select 1 from public.community_recipes s where s.recipe_id = p_recipe and s.stopped_at is null) then
    raise exception 'already_shared' using errcode = '23505';
  end if;
  v_share := private.community_recipe_snapshot(v_recipe);
  if exists (select 1 from public.community_recipes s where s.recipe_id = p_recipe and s.stop_reason = 'coach'
      and s.fingerprint = v_share.fingerprint) then
    raise exception 'removed_by_coach' using errcode = '42501';
  end if;
  if (select count(*) from public.community_recipes s
      where s.author_id = v_uid and s.shared_at > now() - interval '24 hours') >= c_daily_cap then
    raise exception 'share_limit' using errcode = 'PT429', hint = 'You can share 10 recipes a day.';
  end if;

  v_share.id := gen_random_uuid();
  v_share.community_id := v_community;
  v_share.workspace_id := v_recipe.workspace_id;
  v_share.author_id := v_uid;
  v_share.post_id := p_post_id;
  v_share.shared_at := now();
  v_share.updated_at := now();
  insert into public.community_recipes values (v_share.*);
  return v_share;
end;
$$;

-- Copies the recipe again into the caller's live share: the only way the group sees a change.
create function public.update_community_recipe(p_id uuid) returns public.community_recipes
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_share public.community_recipes;
  v_recipe public.recipes;
  n public.community_recipes;
begin
  select * into v_share from public.community_recipes where id = p_id;
  if not found or v_uid is null or v_share.author_id <> v_uid
     or not public.is_client_in(v_share.workspace_id, v_uid) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  -- Same lock order as deleting the recipe: the recipe, then its share.
  select * into v_recipe from public.recipes where id = v_share.recipe_id for update;
  select * into v_share from public.community_recipes where id = p_id for update;
  if v_share.stopped_at is not null then
    raise exception 'not_shared' using errcode = '22023';
  end if;
  if v_recipe.owner_id is distinct from v_uid or v_recipe.deleted_at is not null
     or not exists (select 1 from public.community_members cm
       where cm.community_id = v_share.community_id and cm.user_id = v_uid and cm.removed_at is null) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  n := private.community_recipe_snapshot(v_recipe);
  update public.community_recipes set
    (name, description, how_to, how_to_marks, categories, yield_servings, cooked_weight_g, prep_minutes, cook_minutes,
     photo_path, photo_thumb_path, photo_width, photo_height, ingredients, numbers, source_updated_at, fingerprint, updated_at)
    = (n.name, n.description, n.how_to, n.how_to_marks, n.categories, n.yield_servings, n.cooked_weight_g,
       n.prep_minutes, n.cook_minutes, n.photo_path, n.photo_thumb_path, n.photo_width, n.photo_height, n.ingredients,
       n.numbers, n.source_updated_at, n.fingerprint, now())
  where id = p_id
  returning * into v_share;
  return v_share;
end;
$$;

-- The author stops sharing (also after being removed from the community). Stopping twice does nothing.
create function public.stop_community_recipe(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_share public.community_recipes;
begin
  select * into v_share from public.community_recipes where id = p_id for update;
  if not found or v_uid is null or v_share.author_id <> v_uid
     or not public.is_client_in(v_share.workspace_id, v_uid) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_share.stopped_at is null then
    perform private.community_recipe_stop(p_id, 'owner', v_uid);
  end if;
end;
$$;

-- The coach removes a shared recipe and the posts that show it. The client's own recipe is never touched. A share the
-- owner had already stopped is marked too, so it can't be shared again unchanged.
create function public.remove_community_recipe(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_share public.community_recipes;
begin
  select * into v_share from public.community_recipes where id = p_id for update;
  if not found or not public.is_coach_of(v_share.workspace_id) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_share.stop_reason is distinct from 'coach' then
    perform private.community_recipe_stop(p_id, 'coach', (select auth.uid()));
  end if;
  delete from public.community_posts p
  where p.community_id = v_share.community_id and p.card ->> 'kind' = 'recipe' and p.card ->> 'shareId' = p_id::text;
end;
$$;

-- For the owner's recipe page: true while the recipe is still what the coach removed, so sharing it would be refused.
-- False for anyone else's recipe.
create function public.community_recipe_reshare_blocked(p_recipe uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.recipes r
    join public.community_recipes s on s.recipe_id = r.id and s.stop_reason = 'coach'
    where r.id = p_recipe and r.owner_id = (select auth.uid()) and r.owner_role = 'client'
      and public.is_client_in(r.workspace_id, r.owner_id)
      and s.fingerprint = (private.community_recipe_snapshot(r)).fingerprint);
$$;

revoke execute on function public.share_community_recipe(uuid, uuid, text), public.update_community_recipe(uuid),
  public.stop_community_recipe(uuid), public.remove_community_recipe(uuid),
  public.community_recipe_reshare_blocked(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.share_community_recipe(uuid, uuid, text), public.update_community_recipe(uuid),
  public.stop_community_recipe(uuid), public.remove_community_recipe(uuid),
  public.community_recipe_reshare_blocked(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- Photos
-- ---------------------------------------------------------------------------------------------------------------
-- As 20261218450000, plus: reading is also allowed for the photo of a live share the caller sees as a member.
create or replace function public.can_access_recipe_photo(p_name text, p_write boolean) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_ws uuid;
  v_recipe public.recipes;
begin
  if v_uid is null or p_name is null or p_name !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(-thumb)?\.(webp|jpg)$' then
    return false;
  end if;
  v_ws := split_part(p_name, '/', 1)::uuid;
  select * into v_recipe from public.recipes where id = substr(split_part(p_name, '/', 2), 1, 36)::uuid;
  if not found then
    if p_write then
      return public.is_coach_of(v_ws) or public.is_client_in(v_ws, v_uid);
    end if;
    return public.is_coach_of(v_ws);
  end if;
  if v_recipe.workspace_id <> v_ws then
    return false;
  end if;
  if p_write then
    return (v_recipe.owner_role = 'coach' and public.is_coach_of(v_ws))
      or (v_recipe.owner_role = 'client' and v_recipe.owner_id = v_uid and public.is_client_in(v_ws, v_uid));
  end if;
  return public.is_coach_of(v_ws)
    or (public.is_client_in(v_ws, v_uid) and private.recipe_usable_by(v_recipe, v_ws, v_uid))
    or exists (select 1 from public.community_recipes s
      where s.recipe_id = v_recipe.id and p_name in (s.photo_path, s.photo_thumb_path)
        and s.id = any (public.my_community_recipes()));
end;
$$;

-- The app deletes a recipe's old photo when it changes. A file the group is still shown stays until Update or Stop;
-- the nightly prune then collects it. (Only the author can write a client recipe photo, and they read their shares.)
alter policy recipe_photos_delete on storage.objects
  using (bucket_id = 'recipe-photos' and public.can_access_recipe_photo(name, true)
    and not exists (select 1 from public.community_recipes s
      where objects.name in (s.photo_path, s.photo_thumb_path)));

-- As 20261218680000, plus: a file a live share points at is kept.
create or replace function public.recipe_photo_files_to_prune(p_limit integer default 100) returns setof text
language sql stable security definer set search_path = '' as $$
  select o.name from storage.objects o
  cross join lateral (select regexp_replace(o.name, '-thumb\.(webp|jpg)$', '.\1') as main) f
  where o.bucket_id = 'recipe-photos'
    and o.created_at < now() - interval '1 day'
    and not exists (select 1 from public.recipes r where r.photo_path = f.main)
    and not exists (select 1 from public.community_recipes s where s.photo_path = f.main)
  order by o.created_at, o.name
  limit least(greatest(coalesce(p_limit, 100), 0), 1000);
$$;
