-- Share a recipe to the community, PR 3: the recipe post card and recipe reports (plan: sovafit-ops share-recipe,
-- 30 Dec 2026).
--
-- Sharing now also makes the post, Update rewrites its card, and a share that is stopped (owner, coach, or deleting the
-- recipe) takes its posts with it, as the stop confirm says. Deleting only the post keeps the share. A member can report
-- a shared recipe to the coach; "removed" on such a report is the coach removing the recipe from the community, never
-- from the client's own recipes.
--
-- Additive: the card and report kind checks are widened (every existing row passes), one nullable column and its index,
-- one new function. build_community_card (from 20261221700000) and resolve_community_report (from 20261106013000) are
-- replaced with the same signatures and only a recipe branch added; share/update_community_recipe and
-- private.community_recipe_stop (20261230700000) get the post. One new restrictive read policy on community_posts: it
-- only narrows who sees a recipe card. Sharing is still off (app_config.community_recipes_min_build is null). Deploy
-- before any web or app change that reads it.
-- Free tier ($0): a post is one row of under 1 KB; no new bucket, cron or function.

set local lock_timeout = '5s';

alter table public.community_posts
  drop constraint community_posts_card_check,
  add constraint community_posts_card_check check (
    card is null
    or (jsonb_typeof(card) = 'object' and card ->> 'kind' in ('sticker', 'workout', 'pr', 'recipe')
      and octet_length(card::text) <= 4000)
  );

alter table public.community_reports
  add column share_id uuid references public.community_recipes on delete set null,
  drop constraint community_reports_target_kind_check,
  add constraint community_reports_target_kind_check check (target_kind in ('post', 'comment', 'recipe'));
create index community_reports_share_idx on public.community_reports (share_id);

-- ---------------------------------------------------------------------------------------------------------------
-- The card
-- ---------------------------------------------------------------------------------------------------------------
-- As 20261221700000, plus `{kind: 'recipe', shareId}`: built from the author's own live share only.
create or replace function public.build_community_card(p_workspace_id uuid, p_author_id uuid, p_card jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_kind text;
  v_log public.workout_logs%rowtype;
  v_award jsonb;
  v_sticker public.sticker_awards%rowtype;
  v_prs jsonb;
  v_earn_id uuid;
  v_earn_award jsonb;
  v_from text;
  v_key text;
  v_first boolean;
  v_out jsonb;
  v_share public.community_recipes%rowtype;
begin
  if jsonb_typeof(p_card) is distinct from 'object' then
    raise exception 'Card must be an object' using errcode = '22023';
  end if;
  v_kind := p_card ->> 'kind';
  if v_kind = 'recipe' then
    if exists (select 1 from jsonb_object_keys(p_card) k where k not in ('kind', 'shareId'))
      or coalesce(p_card ->> 'shareId', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'A recipe card names only the shared recipe' using errcode = '22023';
    end if;
    select * into v_share from public.community_recipes s
    where s.id = (p_card ->> 'shareId')::uuid and s.author_id = p_author_id and s.workspace_id = p_workspace_id
      and s.stopped_at is null;
    if not found then
      raise exception 'You can only post a recipe you are sharing' using errcode = '42501';
    end if;
    return jsonb_build_object('kind', 'recipe', 'shareId', v_share.id, 'name', left(v_share.name, 120),
      'kcal', v_share.numbers #> '{per_serving,kcal}', 'proteinG', v_share.numbers #> '{per_serving,protein_g}',
      'prepMinutes', v_share.prep_minutes, 'cookMinutes', v_share.cook_minutes, 'servings', v_share.yield_servings,
      'thumbPath', v_share.photo_thumb_path);
  end if;
  if v_kind = 'sticker' then
    if exists (select 1 from jsonb_object_keys(p_card) k where k not in ('kind', 'stickerKey'))
      or jsonb_typeof(p_card -> 'stickerKey') is distinct from 'string' then
      raise exception 'A sticker card names only the sticker' using errcode = '22023';
    end if;
    select * into v_sticker from public.sticker_awards a
    where a.client_id = p_author_id and a.workspace_id = p_workspace_id and a.sticker_key = p_card ->> 'stickerKey';
    if not found then
      raise exception 'You can only share stickers you have' using errcode = '42501';
    end if;
    -- The newest finished workout that earned it: only the author's own, in this workspace.
    select a.log_id, a.result into v_earn_id, v_earn_award
    from public.awards a
    join public.workout_logs l on l.id = a.log_id
    where a.client_id = p_author_id and a.workspace_id = p_workspace_id
      and l.client_id = p_author_id and l.workspace_id = p_workspace_id and l.status = 'completed'
      and (a.result #>> '{ladder,key}' = v_sticker.sticker_key
        or a.result ->> 'drop' = v_sticker.sticker_key
        or (jsonb_typeof(a.result -> 'rare') = 'array' and a.result -> 'rare' ? v_sticker.sticker_key)
        or (jsonb_typeof(a.result -> 'landmarks') = 'array' and a.result -> 'landmarks' ? v_sticker.sticker_key)
        or (jsonb_typeof(a.result -> 'legends') = 'array' and a.result -> 'legends' ? v_sticker.sticker_key)
        or (jsonb_typeof(a.result -> 'specials') = 'array' and a.result -> 'specials' ? v_sticker.sticker_key))
    order by l.finished_at desc nulls last, a.created_at desc
    limit 1;
    if found then
      v_from := 'latest';
    elsif v_sticker.first_log_id is not null then
      -- No award names it: the workout that first earned it, if it is still the author's and finished.
      select l.id into v_earn_id from public.workout_logs l
      where l.id = v_sticker.first_log_id and l.client_id = p_author_id and l.workspace_id = p_workspace_id
        and l.status = 'completed';
      if found then
        v_from := 'first';
        select a.result into v_earn_award from public.awards a
        where a.log_id = v_earn_id and a.client_id = p_author_id and a.workspace_id = p_workspace_id;
      end if;
    end if;
    return jsonb_build_object('kind', 'sticker', 'stickerKey', v_sticker.sticker_key, 'shiny', v_sticker.shiny,
      'count', v_sticker.count,
      'numbersFrom', v_from,
      -- Copied from that workout's stored award; null without one, or for one stored before volumes were.
      'volumeKg', case when jsonb_typeof(v_earn_award -> 'volumeKg') = 'number' then
        case when (v_earn_award ->> 'volumeKg')::numeric >= 0 then v_earn_award -> 'volumeKg' end end,
      'setCount', case when v_earn_id is not null then
        (select count(*) from public.log_sets st join public.log_exercises e on e.id = st.log_exercise_id
          join public.log_blocks b on b.id = e.block_id where b.log_id = v_earn_id and st.completed_at is not null)
      end);
  end if;

  if v_kind not in ('workout', 'pr') or v_kind is null then
    raise exception 'Unknown card' using errcode = '22023';
  end if;
  -- `exercises: true` (the share preview's switch, off by default) asks for each exercise's best set on the card.
  -- The Share sheet's tick list: `sticker: false` leaves the animal off (sticker is on when missing, as before); the
  -- summary goes on the card only when the request says `summary: true` (missing means off, so an older app that sends
  -- just {kind, logId} never shares the summary without asking). Workout cards only: a pr card names only its log.
  if exists (select 1 from jsonb_object_keys(p_card) k where k not in ('kind', 'logId', 'exercises', 'sticker', 'summary'))
    or (v_kind = 'pr' and p_card ?| array['exercises', 'sticker', 'summary'])
    or (p_card ? 'exercises' and jsonb_typeof(p_card -> 'exercises') is distinct from 'boolean')
    or (p_card ? 'sticker' and jsonb_typeof(p_card -> 'sticker') is distinct from 'boolean')
    or (p_card ? 'summary' and jsonb_typeof(p_card -> 'summary') is distinct from 'boolean')
    or coalesce(p_card ->> 'logId', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'A workout card names only the workout' using errcode = '22023';
  end if;
  select * into v_log from public.workout_logs l
  where l.id = (p_card ->> 'logId')::uuid and l.client_id = p_author_id and l.workspace_id = p_workspace_id
    and l.status = 'completed';
  if not found then
    raise exception 'You can only share your own finished workouts' using errcode = '42501';
  end if;
  select a.result into v_award from public.awards a where a.log_id = v_log.id and a.client_id = p_author_id;

  if v_kind = 'workout' then
    v_key := coalesce(v_award #>> '{ladder,key}',
      case when coalesce(v_award -> 'oneSticker' = 'true'::jsonb, false) then public.award_bonus_sticker_key(v_award) end);
    if v_key is not null then
      select * into v_sticker from public.sticker_awards a
      where a.client_id = p_author_id and a.workspace_id = p_workspace_id and a.sticker_key = v_key;
      v_first := case
        when found and v_sticker.first_log_id = v_log.id then true
        when v_award #>> '{ladder,key}' = v_key and jsonb_typeof(v_award #> '{ladder,isNew}') = 'boolean'
          then (v_award #>> '{ladder,isNew}')::boolean
        when found then false
      end;
    end if;
    v_out := jsonb_build_object(
      'kind', 'workout',
      'logId', v_log.id,
      'workoutName', left(v_log.name, 120),
      'finishedAt', v_log.finished_at,
      'exerciseCount', (select count(*) from public.log_exercises e join public.log_blocks b on b.id = e.block_id
        where b.log_id = v_log.id),
      'setCount', (select count(*) from public.log_sets st join public.log_exercises e on e.id = st.log_exercise_id
        join public.log_blocks b on b.id = e.block_id where b.log_id = v_log.id and st.completed_at is not null),
      -- The animal; for a workout under the one-sticker rule whose bonus sticker took its place, that sticker
      -- (no multiple, so the card says what was lifted without an animal comparison).
      'stickerKey', coalesce(v_award #>> '{ladder,key}',
        case when coalesce(v_award -> 'oneSticker' = 'true'::jsonb, false) then public.award_bonus_sticker_key(v_award) end),
      'multiple', v_award #> '{ladder,multiple}',
      'shiny', coalesce((v_award #>> '{ladder,shiny}')::boolean, false),
      -- Copied from the stored award (award-workout worked it out); null for an award stored before volumes were.
      'volumeKg', case when jsonb_typeof(v_award -> 'volumeKg') = 'number' then
        case when (v_award ->> 'volumeKg')::numeric >= 0 then v_award -> 'volumeKg' end end)
      || case when v_key is not null then jsonb_build_object('firstEarn', v_first) else '{}'::jsonb end
      -- The Workout Summary the author saw (award-workout stored it in the award): the headline and the total, and, as a
      -- field of its own, each exercise's best set this time and last time, only when the request says `exercises: true`. Only whitelisted keys are copied.
      || case when p_card -> 'summary' = 'true'::jsonb and jsonb_typeof(v_award -> 'summary') = 'object' then jsonb_build_object('summary', jsonb_build_object(
          'hasPrevious', v_award #> '{summary,hasPrevious}', 'metric', v_award #> '{summary,metric}',
          'current', v_award #> '{summary,current}', 'previous', v_award #> '{summary,previous}',
          'up', v_award #> '{summary,up}', 'same', v_award #> '{summary,same}', 'total', v_award #> '{summary,total}'))
        else '{}'::jsonb end
      || case when p_card -> 'exercises' = 'true'::jsonb and p_card -> 'summary' = 'true'::jsonb
        and jsonb_typeof(v_award -> 'summaryExercises') = 'array' and jsonb_array_length(v_award -> 'summaryExercises') <= 40
        then jsonb_build_object('summaryExercises', (select coalesce(jsonb_agg(jsonb_build_object(
          'now', private.share_tally(e -> 'now'),
          'before', case when jsonb_typeof(e -> 'before') = 'object' then private.share_tally(e -> 'before') end)), '[]'::jsonb)
          from jsonb_array_elements(v_award -> 'summaryExercises') e))
        else '{}'::jsonb end;
    -- Without the sticker, no animal on the card (a card with a summary and no sticker draws as the summary alone).
    if p_card -> 'sticker' = 'false'::jsonb then
      -- The card shape stays valid for every reader (old apps, the coach web feed): the animal fields are null, not missing.
      v_out := (v_out - 'firstEarn') || jsonb_build_object('stickerKey', null, 'multiple', null, 'shiny', false);
      if not v_out ? 'summary' then
        raise exception 'Nothing to share without the sticker' using errcode = '22023';
      end if;
    elsif p_card -> 'summary' = 'false'::jsonb and v_key is null then
      raise exception 'Nothing to share without the summary' using errcode = '22023';
    end if;
    -- A stored card is capped at 4000 bytes (community_posts.card): drop the last exercises until it fits, so a long
    -- workout still posts (the headline and total always stay).
    while octet_length(v_out::text) > 3800 and jsonb_array_length(coalesce(v_out -> 'summaryExercises', '[]'::jsonb)) > 0 loop
      v_out := jsonb_set(v_out, '{summaryExercises}', (v_out -> 'summaryExercises') - (jsonb_array_length(v_out -> 'summaryExercises') - 1));
    end loop;
    return v_out;
  end if;

  select jsonb_agg(jsonb_build_object(
      'exerciseName', coalesce(left(x.name, 120), 'Exercise'),
      'prKind', pr ->> 'kind',
      'valueKg', pr -> 'valueKg',
      'reps', pr -> 'reps') order by ord)
    into v_prs
  from jsonb_array_elements(coalesce(v_award -> 'prs', '[]'::jsonb)) with ordinality as t(pr, ord)
  left join public.exercises x on x.id = case
    when pr ->> 'exerciseId' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then (pr ->> 'exerciseId')::uuid
  end
  where ord <= 5;
  if v_prs is null then
    raise exception 'This workout set no personal bests' using errcode = '22023';
  end if;
  return jsonb_build_object('kind', 'pr', 'logId', v_log.id, 'workoutName', left(v_log.name, 120),
    'finishedAt', v_log.finished_at, 'prs', v_prs);
end;
$$;

revoke execute on function public.build_community_card(uuid, uuid, jsonb) from public, anon, authenticated;

-- A recipe card is read only while its share is live and the reader may see the share (community_recipes' own policy:
-- the author still in the community and not blocked). The coach also keeps the post, to be able to delete it.
create policy community_recipe_post_live on public.community_posts as restrictive for select to authenticated
  using (card ->> 'kind' is distinct from 'recipe'
    or workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or exists (select 1 from public.community_recipes s
      where s.id = (community_posts.card ->> 'shareId')::uuid and s.stopped_at is null));

-- Writing a recipe post waits for a stop or update of its share that is in progress (the share's row lock), then reads
-- the card again: no card is left behind for a stopped share, and none carries the words from before an update.
create function private.community_recipe_post_card() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.community_recipes s where s.id = (new.card ->> 'shareId')::uuid for share;
  new.card := public.build_community_card(new.workspace_id, new.author_id,
    jsonb_build_object('kind', 'recipe', 'shareId', new.card ->> 'shareId'));
  return new;
end;
$$;
revoke execute on function private.community_recipe_post_card() from public, anon, authenticated, service_role;
create trigger community_recipe_post_card before insert on public.community_posts
  for each row when (new.card ->> 'kind' = 'recipe') execute function private.community_recipe_post_card();

-- ---------------------------------------------------------------------------------------------------------------
-- Share, update, stop
-- ---------------------------------------------------------------------------------------------------------------
-- As 20261230700000, plus: the share's posts are deleted with it.
create or replace function private.community_recipe_stop(p_id uuid, p_reason text, p_by uuid) returns void
language sql security definer set search_path = '' as $$
  update public.community_recipes set
    stopped_at = coalesce(stopped_at, now()), stopped_by = p_by, stop_reason = p_reason, updated_at = now(),
    name = null, description = null, how_to = null, how_to_marks = null, categories = null, yield_servings = null,
    cooked_weight_g = null, prep_minutes = null, cook_minutes = null, photo_path = null, photo_thumb_path = null,
    photo_width = null, photo_height = null, ingredients = null, numbers = null
  where id = p_id;
  delete from public.community_posts p using public.community_recipes s
  where s.id = p_id and p.community_id = s.community_id and p.card ->> 'kind' = 'recipe'
    and p.card ->> 'shareId' = p_id::text;
$$;

-- Shares the caller's own live client recipe with their workspace's community and posts it with p_body as the post
-- p_post_id. Retrying with the same p_post_id returns the share and adds no post.
create or replace function public.share_community_recipe(p_recipe uuid, p_post_id uuid, p_body text default '')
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
  if exists (select 1 from public.community_posts p where p.id = p_post_id) then
    raise exception 'post_id_used' using errcode = '22023';
  end if;

  v_share.id := gen_random_uuid();
  v_share.community_id := v_community;
  v_share.workspace_id := v_recipe.workspace_id;
  v_share.author_id := v_uid;
  v_share.post_id := p_post_id;
  v_share.shared_at := now();
  v_share.updated_at := now();
  insert into public.community_recipes values (v_share.*);
  insert into public.community_posts (id, community_id, workspace_id, author_id, body, card)
  values (p_post_id, v_community, v_recipe.workspace_id, v_uid, btrim(coalesce(p_body, '')),
    public.build_community_card(v_recipe.workspace_id, v_uid,
      jsonb_build_object('kind', 'recipe', 'shareId', v_share.id)));
  return v_share;
end;
$$;

-- Copies the recipe again into the caller's live share and rewrites its post cards: the only way the group sees a change.
create or replace function public.update_community_recipe(p_id uuid) returns public.community_recipes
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
  -- What the coach removed stays removed, however the share got here.
  if exists (select 1 from public.community_recipes s where s.recipe_id = v_share.recipe_id and s.stop_reason = 'coach'
      and s.fingerprint = n.fingerprint) then
    raise exception 'removed_by_coach' using errcode = '42501';
  end if;
  update public.community_recipes set
    (name, description, how_to, how_to_marks, categories, yield_servings, cooked_weight_g, prep_minutes, cook_minutes,
     photo_path, photo_thumb_path, photo_width, photo_height, ingredients, numbers, source_updated_at, fingerprint, updated_at)
    = (n.name, n.description, n.how_to, n.how_to_marks, n.categories, n.yield_servings, n.cooked_weight_g,
       n.prep_minutes, n.cook_minutes, n.photo_path, n.photo_thumb_path, n.photo_width, n.photo_height, n.ingredients,
       n.numbers, n.source_updated_at, n.fingerprint, now())
  where id = p_id
  returning * into v_share;
  update public.community_posts p
  set card = public.build_community_card(v_share.workspace_id, v_uid,
    jsonb_build_object('kind', 'recipe', 'shareId', v_share.id))
  where p.community_id = v_share.community_id and p.author_id = v_uid and p.card ->> 'kind' = 'recipe'
    and p.card ->> 'shareId' = p_id::text;
  return v_share;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Reports
-- ---------------------------------------------------------------------------------------------------------------
-- A member reports another member's shared recipe to the coach. The name, text and photo count are copied, so the
-- report still reads after the share changes or stops. Errors: 42501 not_allowed, 22023 own_recipe.
create function public.report_community_recipe(p_share uuid, p_reason text, p_note text default '') returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := (select auth.uid());
  v_share public.community_recipes;
  v_id uuid;
begin
  select * into v_share from public.community_recipes where id = p_share;
  if not found or v_me is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_share.author_id = v_me then
    raise exception 'own_recipe' using errcode = '22023';
  end if;
  -- What they see as a member: a community they can view (two-step for coaches), author still in it and not blocked.
  if not public.can_view_community(v_share.community_id) or not v_share.id = any (public.my_community_recipes()) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;

  select r.id into v_id from public.community_reports r
  where r.reporter_id = v_me and r.resolved_at is null and r.target_kind = 'recipe' and r.share_id = p_share;
  if found then
    return v_id;
  end if;

  insert into public.community_reports (workspace_id, community_id, reporter_id, target_kind, share_id,
    target_author_id, target_body, target_image_count, reason, note)
  values (v_share.workspace_id, v_share.community_id, v_me, 'recipe', p_share, v_share.author_id,
    left(concat_ws(E'\n\n', v_share.name, nullif(btrim(v_share.description), ''), nullif(btrim(v_share.how_to), '')), 2000),
    case when v_share.photo_path is null then 0 else 1 end, p_reason, btrim(coalesce(p_note, '')))
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.report_community_recipe(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.report_community_recipe(uuid, text, text) to authenticated;

-- As 20261106013000, plus recipe reports: 'removed' is the coach removing the shared recipe (the client keeps theirs),
-- including the same recipe if it was stopped and shared again since the report. An answered recipe report does nothing
-- more: the same answer again is a no-op, a different one raises already_resolved.
create or replace function public.resolve_community_report(p_report_id uuid, p_resolution text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r public.community_reports%rowtype;
  v_shares uuid[];
  v_share uuid;
begin
  select * into r from public.community_reports x where x.id = p_report_id for update;
  if not found or not public.is_coach_of(r.workspace_id) then
    raise exception 'Only the coach can handle reports' using errcode = '42501';
  end if;
  if p_resolution is null or p_resolution not in ('removed', 'kept') then
    raise exception 'Resolution must be removed or kept' using errcode = '22023';
  end if;
  if r.target_kind = 'recipe' and r.resolved_at is not null then
    if r.resolution = p_resolution then
      return;
    end if;
    raise exception 'already_resolved' using errcode = '22023';
  end if;
  if r.target_kind = 'recipe' and r.share_id is not null then
    v_shares := array[r.share_id];
    if p_resolution = 'removed' then
      v_shares := v_shares || array(select s.id from public.community_recipes s
        join public.community_recipes reported on reported.recipe_id = s.recipe_id
        where reported.id = r.share_id and s.id <> r.share_id and s.stopped_at is null);
    end if;
  end if;

  update public.community_reports x
  set resolved_at = now(), resolved_by = (select auth.uid()), resolution = p_resolution
  where x.workspace_id = r.workspace_id and x.resolved_at is null
    and (x.id = r.id
      or (r.target_kind = 'comment' and x.target_kind = 'comment' and x.comment_id = r.comment_id)
      or (r.target_kind = 'post' and x.target_kind = 'post' and x.post_id = r.post_id)
      or (r.target_kind = 'recipe' and x.target_kind = 'recipe' and x.share_id = any (v_shares)));

  if p_resolution = 'removed' then
    if r.target_kind = 'comment' and r.comment_id is not null then
      delete from public.community_comments c where c.id = r.comment_id;
    elsif r.target_kind = 'post' and r.post_id is not null then
      delete from public.community_posts p where p.id = r.post_id;
    elsif r.target_kind = 'recipe' then
      foreach v_share in array coalesce(v_shares, '{}') loop
        perform public.remove_community_recipe(v_share);
      end loop;
    end if;
  end if;
end;
$$;
