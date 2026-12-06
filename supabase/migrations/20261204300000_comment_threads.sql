-- Comment threads: ONE level of replies under a post's comments.
--
--  parent_id        the top-level comment a reply hangs under. Always a comment of the same post that has no parent
--                   itself. Replying to a reply is allowed from the app: the trigger moves it under that reply's parent
--                   and records who was answered in mention_user_id. The words are stored as typed; the apps show
--                   "@Name" in front from the person's current name (nothing if the person is gone).
--  deleted_at       a deleted comment that still has replies stays as a stub ("Comment deleted") so the replies keep
--                   their place. Its words are replaced by '[deleted]' and its reactions and notifications are removed.
--                   A comment without replies is deleted for real, exactly as before. When the last reply of a stub goes,
--                   the stub goes too.
--
-- Replies are inserted by the same path as comments (same grants, RLS policy, trigger, rate limit), so the visibility,
-- block and rate-limit rules are shared.

alter table public.community_comments
  add column parent_id uuid references public.community_comments on delete cascade,
  add column mention_user_id uuid references public.profiles on delete set null,
  add column deleted_at timestamptz,
  add constraint community_comments_one_level check (parent_id is null or (parent_id <> id and deleted_at is null));
create index community_comments_parent_idx on public.community_comments (parent_id) where parent_id is not null;
create index community_comments_mention_idx on public.community_comments (mention_user_id) where mention_user_id is not null;

-- The app names the parent; who and where stay the database's (mention_user_id and deleted_at have no privilege).
grant insert (parent_id) on public.community_comments to authenticated;

-- 1. Insert: the old checks plus the thread rules -------------------------------------------------------------------

create or replace function public.community_comment_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  p public.community_posts%rowtype;
  par public.community_comments%rowtype;
begin
  select * into p from public.community_posts x where x.id = new.post_id;
  -- Signed-in callers: no access and no post look the same, so nothing leaks. (The service role is trusted.)
  if (select auth.uid()) is not null then
    if not found or not public.can_view_community(p.community_id) or public.has_blocked(p.workspace_id, p.author_id) then
      raise exception 'Not allowed' using errcode = '42501';
    end if;
    new.author_id := (select auth.uid());
  elsif not found then
    raise exception 'Post not found' using errcode = '23503';
  end if;
  new.community_id := p.community_id;
  new.workspace_id := p.workspace_id;
  new.body := btrim(new.body);
  new.mention_user_id := null;
  new.deleted_at := null;

  if new.parent_id is not null then
    select * into par from public.community_comments x where x.id = new.parent_id;
    -- A comment that doesn't exist, is on another post, or whose author the caller blocked: all the same answer.
    if not found or par.post_id <> new.post_id
       or ((select auth.uid()) is not null and public.has_blocked(p.workspace_id, par.author_id)) then
      raise exception 'Not allowed' using errcode = '42501';
    end if;
    if par.deleted_at is not null then
      raise exception 'Can''t reply to a deleted comment' using errcode = '22023';
    end if;
    if par.parent_id is not null then
      -- A reply to a reply goes under the same top-level comment and answers its author by name. The top-level comment's
      -- author counts too: the reply is shown under it.
      new.parent_id := par.parent_id;
      if (select auth.uid()) is not null and exists (
        select 1 from public.community_comments t where t.id = par.parent_id and public.has_blocked(p.workspace_id, t.author_id)) then
        raise exception 'Not allowed' using errcode = '42501';
      end if;
      if par.author_id <> new.author_id then
        new.mention_user_id := par.author_id;
      end if;
    end if;
  end if;
  return new;
end;
$$;

-- 2. Delete: a comment with replies stays as a stub -----------------------------------------------------------------

create function public.community_comment_before_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Not when the comment goes with its post, its community or its author's account (nothing left to hang replies on),
  -- and a reply is always deleted for real.
  if old.parent_id is null
     and exists (select 1 from public.community_posts p where p.id = old.post_id)
     and exists (select 1 from public.profiles pr where pr.id = old.author_id)
     and exists (select 1 from public.community_comments r where r.parent_id = old.id) then
    update public.community_comments c set body = '[deleted]', deleted_at = coalesce(c.deleted_at, now()), edited_at = null
    where c.id = old.id;
    delete from public.community_reactions x where x.comment_id = old.id;
    delete from public.community_notifications n where n.comment_id = old.id;
    return null; -- keep the row
  end if;
  return old;
end;
$$;
create trigger community_comments_before_delete before delete on public.community_comments
  for each row execute function public.community_comment_before_delete();

-- When the last reply of a stub is deleted, the stub goes with it.
create function public.community_comment_after_delete_reply() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Lock the stub first: two last replies deleted together can't both see "the other one is still there".
  perform 1 from public.community_comments c where c.id = old.parent_id and c.deleted_at is not null for update;
  delete from public.community_comments c
  where c.id = old.parent_id and c.deleted_at is not null
    and not exists (select 1 from public.community_comments r where r.parent_id = c.id);
  return old;
end;
$$;
create trigger community_comments_after_delete_reply after delete on public.community_comments
  for each row when (old.parent_id is not null) execute function public.community_comment_after_delete_reply();

revoke execute on function public.community_comment_before_delete(), public.community_comment_after_delete_reply()
  from public, anon, authenticated;

-- A stub can't be edited.
create or replace function public.edit_community_comment(p_comment_id uuid, p_body text) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := (select auth.uid());
  c public.community_comments%rowtype;
  v_post_author uuid;
  v_body text := btrim(coalesce(p_body, ''));
  v_at timestamptz;
begin
  if v_me is null then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select * into c from public.community_comments x where x.id = p_comment_id for update;
  if not found or c.author_id <> v_me or c.deleted_at is not null or not public.can_view_community(c.community_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select p.author_id into v_post_author from public.community_posts p where p.id = c.post_id;
  if not found or public.has_blocked(c.workspace_id, v_post_author) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if v_body = c.body then
    return c.edited_at;
  end if;
  update public.community_comments set body = v_body, edited_at = now() where id = c.id returning edited_at into v_at;
  return v_at;
end;
$$;

-- 3. Notifications: a reply tells the people it answers ---------------------------------------------------------------
-- kind 'reply': to the author of the top-level comment, and (replying to a reply) to the person named. Never the
-- replier; not someone who left the community or who blocked the replier. The post's author is told once: if they are
-- one of those people they get the reply notice, otherwise the usual "commented on your post".

alter table public.community_notifications drop constraint community_notifications_kind_check;
alter table public.community_notifications add constraint community_notifications_kind_check
  check (kind in ('comment', 'reaction', 'coach_post', 'report', 'reply'));

create or replace function public.community_notify_comment() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.parent_id is not null then
    insert into public.community_notifications (workspace_id, community_id, recipient_id, kind, post_id, comment_id, actor_id)
    select new.workspace_id, new.community_id, r.uid, 'reply', new.post_id, new.id, new.author_id
    from (
      select c.author_id as uid from public.community_comments c where c.id = new.parent_id
      union
      select new.mention_user_id where new.mention_user_id is not null
    ) r
    where r.uid <> new.author_id
      and exists (select 1 from public.community_members cm
                  where cm.community_id = new.community_id and cm.user_id = r.uid and cm.removed_at is null)
      and not exists (select 1 from public.community_blocks b
                      where b.workspace_id = new.workspace_id and b.blocker_id = r.uid and b.blocked_id = new.author_id);
  end if;

  insert into public.community_notifications (workspace_id, community_id, recipient_id, kind, post_id, comment_id, actor_id)
  select new.workspace_id, new.community_id, p.author_id, 'comment', new.post_id, new.id, new.author_id
  from public.community_posts p
  where p.id = new.post_id and p.author_id <> new.author_id
    and not exists (select 1 from public.community_notifications n where n.comment_id = new.id and n.recipient_id = p.author_id)
    and not exists (select 1 from public.community_blocks b
                    where b.workspace_id = new.workspace_id and b.blocker_id = p.author_id and b.blocked_id = new.author_id);
  return new;
end;
$$;

-- Push: the same grouped "activity" notice (respects the person's notification settings like every community push).
create or replace function private.push_on_community_notification() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.actor_id is null or new.actor_id = new.recipient_id or new.post_id is null then
    return null;
  end if;
  if new.kind = 'coach_post' then
    if not private.push_is_coach(new.workspace_id, new.actor_id) then
      return null;
    end if;
    perform private.push_enqueue(new.recipient_id, new.workspace_id, 'community_coach_post',
      'community_coach_post:' || new.post_id,
      jsonb_build_object('actorName', private.push_first_name(new.actor_id), 'postId', new.post_id,
        'communityName', (select w.name from public.workspaces w where w.id = new.workspace_id)));
  elsif new.kind in ('comment', 'reply') or (new.kind = 'reaction' and new.comment_id is null) then
    if not exists (select 1 from public.workspace_members m
                   where m.workspace_id = new.workspace_id and m.user_id = new.actor_id) then
      return null;
    end if;
    perform private.push_enqueue(new.recipient_id, new.workspace_id, 'community_activity',
      'community_activity:' || new.kind || ':' || new.post_id,
      jsonb_build_object('actorId', new.actor_id, 'actorName', private.push_first_name(new.actor_id),
        'postId', new.post_id, 'activity', new.kind, 'notificationId', new.id),
      interval '5 minutes');
  end if;
  return null;
end;
$$;

-- 4. A deleted-comment stub can't be reacted to or reported ------------------------------------------------------------

create or replace function public.community_reaction_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  p public.community_posts%rowtype;
  v_post uuid;
  v_comment_author uuid;
  v_deleted timestamptz;
begin
  if new.comment_id is not null then
    -- A comment reaction belongs to the comment's own post, whatever the insert said (none: treated as not found).
    select c.post_id, c.author_id, c.deleted_at into v_post, v_comment_author, v_deleted from public.community_comments c where c.id = new.comment_id;
    new.post_id := v_post;
  end if;
  select * into p from public.community_posts x where x.id = new.post_id;
  -- Signed-in callers: no access and no target look the same, so nothing leaks. (The service role is trusted.)
  if (select auth.uid()) is not null then
    if not found
      or v_deleted is not null
      or not public.can_view_community(p.community_id)
      or public.has_blocked(p.workspace_id, p.author_id)
      or (v_comment_author is not null and public.has_blocked(p.workspace_id, v_comment_author)) then
      raise exception 'Not allowed' using errcode = '42501';
    end if;
    new.user_id := (select auth.uid());
  elsif not found then
    raise exception 'Post not found' using errcode = '23503';
  end if;
  new.community_id := p.community_id;
  new.workspace_id := p.workspace_id;
  return new;
end;
$$;

create or replace function public.report_community_content(
  p_reason text, p_post_id uuid default null, p_comment_id uuid default null, p_note text default ''
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := (select auth.uid());
  v_kind text;
  v_community uuid;
  v_ws uuid;
  v_author uuid;
  v_body text;
  v_post uuid;
  v_images smallint := 0;
  v_id uuid;
begin
  if (p_post_id is null) = (p_comment_id is null) then
    raise exception 'Report a post or a comment' using errcode = '22023';
  end if;
  if p_comment_id is not null then
    v_kind := 'comment';
    select c.community_id, c.workspace_id, c.author_id, c.body, c.post_id
      into v_community, v_ws, v_author, v_body, v_post
    from public.community_comments c where c.id = p_comment_id;
  else
    v_kind := 'post';
    select p.community_id, p.workspace_id, p.author_id, p.body, p.id, p.image_count
      into v_community, v_ws, v_author, v_body, v_post, v_images
    from public.community_posts p where p.id = p_post_id;
  end if;
  if p_comment_id is not null and exists (select 1 from public.community_comments c where c.id = p_comment_id and c.deleted_at is not null) then
    raise exception 'Not allowed' using errcode = '42501'; -- a deleted-comment stub has nothing to report
  end if;
  if v_me is null or v_community is null or not public.can_view_community(v_community) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if v_author = v_me then
    raise exception 'You can''t report your own post' using errcode = '22023';
  end if;

  select r.id into v_id from public.community_reports r
  where r.reporter_id = v_me and r.resolved_at is null and r.target_kind = v_kind
    and r.post_id = v_post and r.comment_id is not distinct from p_comment_id;
  if found then
    return v_id;
  end if;

  insert into public.community_reports (workspace_id, community_id, reporter_id, target_kind, post_id, comment_id,
    target_author_id, target_body, target_image_count, reason, note)
  values (v_ws, v_community, v_me, v_kind, v_post, p_comment_id, v_author, coalesce(v_body, ''), coalesce(v_images, 0),
    p_reason, btrim(coalesce(p_note, '')))
  returning id into v_id;
  return v_id;
end;
$$;
