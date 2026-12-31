-- Reply to a message, in coach-client chats and group chats (drawing ~/sovafit-ops/feedback/2026-12-30-chat-reply/drawing-v1).
-- Additive: one new column, two replaced trigger functions, two new read functions. Running this rewrites and deletes nothing.
--
--   write   messages.reply_to_id (new) and group_messages.reply_to_id (there since 20261214800100, forced to null until
--           now) can be set on insert. The quoted message must be in the same conversation or group, and a signed-in
--           sender must be able to see it (were it not deleted: a reply to a message deleted while it was being written
--           still goes, and shows "Message deleted"). Anything else, also an id that doesn't exist, is the same refusal
--           (23514, hint bad_reply), so nothing about other chats leaks. A repeat of a send that already worked (same
--           sender and client_msg_id) skips the check and still ends as the duplicate (23505) the apps read as "sent".
--           mentions stays forced to empty for the apps.
--   delete  the original hard-deleted (an account or a chat deleted): the link clears (on delete set null) and the
--           quote disappears. Soft-deleted: the link stays and the quote says deleted.
--   read    message_reply_quotes(ids) / group_message_reply_quotes(ids): for each given reply the caller can see, the
--           quoted message's state, sender, a one-line snippet, photo flag and first thumbnail path. Security invoker,
--           so the tables' own row level security decides both rows (removed and paused clients, two-step, blocks,
--           joined-later, coach-removed messages): a quote the caller may not see comes back as 'hidden' with nothing in
--           it. A deleted quote never carries words or photos. Edited messages quote their current words.
--   old app versions  never send reply_to_id and read named columns, so nothing changes for them.

set local lock_timeout = '5s';

-- ---------- Column ----------

alter table public.messages add column reply_to_id uuid references public.messages on delete set null;
create index messages_reply_to_idx on public.messages (reply_to_id);

grant insert (reply_to_id) on public.messages to authenticated;
grant insert (reply_to_id) on public.group_messages to authenticated;

-- ---------- Coach-client chats: the insert check ----------

-- Same as 20261229400700_private_delete.sql, plus the reply check.
create or replace function public.messages_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_workspace_id uuid;
  v_prefix text;
  v_quote public.messages%rowtype;
begin
  -- Signed-in callers: check access first, so a non-participant cannot learn whether a conversation exists.
  -- (The service role has no auth.uid() and is trusted.)
  if (select auth.uid()) is not null and not public.can_post_to_conversation(new.conversation_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select c.workspace_id into v_workspace_id from public.conversations c where c.id = new.conversation_id;
  if not found then
    raise exception 'Conversation not found' using errcode = '23503';
  end if;
  new.workspace_id := v_workspace_id;
  v_prefix := v_workspace_id::text || '/' || new.conversation_id::text || '/';
  if exists (
    select 1 from unnest(new.image_paths) p
    where left(p, length(v_prefix)) <> v_prefix or length(p) = length(v_prefix) or position('/' in substr(p, length(v_prefix) + 1)) > 0
  ) then
    raise exception 'Image paths must be inside this conversation''s folder' using errcode = '23514';
  end if;
  if cardinality(new.image_paths) > 0 and not exists (
    select 1 from public.messages m where m.sender_id = new.sender_id and m.client_msg_id = new.client_msg_id
  ) then
    if exists (select 1 from unnest(new.image_paths) p where p <> private.message_photo_main(p)) then
      raise exception 'A thumbnail is not a photo' using errcode = '23514';
    end if;
    -- Both sides can list the chat's folder, so without this one could take a photo the other has uploaded but not sent.
    if exists (select 1 from storage.objects o
               where o.bucket_id = 'message-images' and o.name = any (new.image_paths) and o.owner_id <> new.sender_id::text) then
      raise exception 'That photo is not yours' using errcode = '23514';
    end if;
    if exists (select 1 from private.message_photo_trash t where t.name = any (new.image_paths)) then
      raise exception 'That photo was removed' using errcode = '23514';
    end if;
    if (select count(distinct p) from unnest(new.image_paths) p) <> cardinality(new.image_paths)
      -- Not counting this same send: a retry can store it between the look above and this one, and must end as 23505.
      or exists (select 1 from public.messages m where m.image_paths && new.image_paths
                 and (m.sender_id, m.client_msg_id) is distinct from (new.sender_id, new.client_msg_id)) then
      raise exception 'That photo was already sent' using errcode = '23514';
    end if;
  end if;
  -- A reply quotes a message of this same conversation that the sender can see. One refusal for every failure.
  if new.reply_to_id is not null and not exists (
    select 1 from public.messages m where m.sender_id = new.sender_id and m.client_msg_id = new.client_msg_id
  ) then
    select * into v_quote from public.messages m where m.id = new.reply_to_id;
    if not found or v_quote.conversation_id <> new.conversation_id
       or ((select auth.uid()) is not null and not private.can_see_message(v_quote)) then
      raise exception 'You can''t reply to that message' using errcode = '23514', hint = 'bad_reply';
    end if;
  end if;
  return new;
end;
$$;

-- ---------- Group chats: the insert check ----------

-- Same as 20261214800100_group_chats.sql, but reply_to_id is kept when it passes the reply check.
create or replace function public.group_messages_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_ws uuid;
  v_prefix text;
  v_quote public.group_messages%rowtype;
begin
  -- Signed-in callers: check access first, so a non-member cannot learn whether a group exists.
  if v_uid is not null and not public.can_post_group(new.group_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select g.workspace_id into v_ws from public.group_chats g where g.id = new.group_id;
  if not found then
    raise exception 'Group not found' using errcode = '23503';
  end if;
  new.workspace_id := v_ws;
  if v_uid is not null then
    -- Mentions and moderation state are never set by an insert from the apps.
    new.mentions := '{}';
    new.deleted_at := null;
    new.deleted_by := null;
    new.images_expired_at := null;
    new.created_at := now();
  end if;
  v_prefix := v_ws::text || '/' || new.group_id::text || '/' || new.sender_id::text || '/';
  if exists (
    select 1 from unnest(new.image_paths) p
    where left(p, length(v_prefix)) <> v_prefix or not private.group_image_name_ok(p) or p ~ '-thumb\.(webp|jpg)$'
  ) then
    raise exception 'Photos must be inside your folder of this group' using errcode = '23514';
  end if;
  if exists (select 1 from private.group_photo_trash t where t.name = any (new.image_paths)) then
    raise exception 'That photo was removed' using errcode = '23514';
  end if;
  -- A photo belongs to one message: never twice in a message, never in another one (so a sender can't revive a photo
  -- or keep the prune from deleting it). A retry of the same send (same client_msg_id) is not a second use.
  if cardinality(new.image_paths) > 0 and (
    (select count(distinct p) from unnest(new.image_paths) p) <> cardinality(new.image_paths)
    or exists (select 1 from public.group_messages gm
               where gm.image_paths && new.image_paths
                 and not (gm.sender_id = new.sender_id and gm.client_msg_id = new.client_msg_id))) then
    raise exception 'That photo was already sent' using errcode = '23514';
  end if;
  -- A reply quotes a message of this same group that the sender could see were it not deleted (not sent before they
  -- joined, not from someone they blocked). One refusal for every failure; a repeat of a stored send skips it.
  if new.reply_to_id is not null and not exists (
    select 1 from public.group_messages gm where gm.sender_id = new.sender_id and gm.client_msg_id = new.client_msg_id
  ) then
    select * into v_quote from public.group_messages gm where gm.id = new.reply_to_id;
    if found then
      v_quote.deleted_at := null;
    end if;
    if not found or v_quote.group_id <> new.group_id or v_quote.workspace_id <> v_ws
       or (v_uid is not null and not private.can_see_group_message(v_quote)) then
      raise exception 'You can''t reply to that message' using errcode = '23514', hint = 'bad_reply';
    end if;
  end if;
  if v_uid is not null and not private.rate_take('group_msgs:' || new.group_id::text, interval '1 minute', 60) then
    raise exception 'rate_limited' using errcode = 'PT429',
      detail = 'This group is very busy right now. Try again in a minute.', hint = 'Wait a minute and try again.';
  end if;
  return new;
end;
$$;

-- ---------- Reading the quotes ----------

-- One line of a message's words for a quote: spaces and line breaks collapsed, at most 140 characters.
create function public.chat_quote_snippet(p_body text) returns text
language sql immutable set search_path = '' as $$
  select left(btrim(regexp_replace(coalesce(p_body, ''), '\s+', ' ', 'g')), 140);
$$;

-- The thumbnail of a stored chat photo: x.webp -> x-thumb.webp (same as thumbPathOf in packages/shared).
create function public.chat_quote_thumb(p_path text) returns text
language sql immutable set search_path = '' as $$
  select case when p_path is not null then regexp_replace(p_path, '\.(webp|jpg)$', '-thumb.\1') end;
$$;

-- state: 'shown' (words and photo), 'deleted' (sender only), 'hidden' (nothing: the caller may not see the original).
-- Only replies the caller can see and that are not deleted themselves; at most 500 ids a call.
create function public.message_reply_quotes(p_message_ids uuid[])
returns table (message_id uuid, reply_to_id uuid, state text, sender_id uuid, snippet text, has_photo boolean,
  thumb_path text)
language sql stable security invoker set search_path = '' as $$
  select r.id, r.reply_to_id,
    case when q.id is null then 'hidden' when q.deleted_at is not null then 'deleted' else 'shown' end,
    q.sender_id,
    case when q.id is not null and q.deleted_at is null then public.chat_quote_snippet(q.body) end,
    coalesce(q.deleted_at is null and cardinality(q.image_paths) > 0, false),
    case when q.deleted_at is null then public.chat_quote_thumb(q.image_paths[1]) end
  from public.messages r
  left join public.messages q on q.id = r.reply_to_id and q.conversation_id = r.conversation_id
  where r.id = any (p_message_ids[1:500]) and r.reply_to_id is not null and r.deleted_at is null;
$$;

-- Same for group chats. A photo past its 90 days is still a photo, without a thumbnail.
create function public.group_message_reply_quotes(p_message_ids uuid[])
returns table (message_id uuid, reply_to_id uuid, state text, sender_id uuid, snippet text, has_photo boolean,
  thumb_path text)
language sql stable security invoker set search_path = '' as $$
  select r.id, r.reply_to_id,
    case when q.id is null then 'hidden' when q.deleted_at is not null then 'deleted' else 'shown' end,
    q.sender_id,
    case when q.id is not null and q.deleted_at is null then public.chat_quote_snippet(q.body) end,
    coalesce(q.deleted_at is null and (cardinality(q.image_paths) > 0 or q.images_expired_at is not null), false),
    case when q.deleted_at is null and q.images_expired_at is null then public.chat_quote_thumb(q.image_paths[1]) end
  from public.group_messages r
  left join public.group_messages q on q.id = r.reply_to_id and q.group_id = r.group_id
  where r.id = any (p_message_ids[1:500]) and r.reply_to_id is not null and r.deleted_at is null;
$$;

revoke execute on function public.chat_quote_snippet(text), public.chat_quote_thumb(text),
  public.message_reply_quotes(uuid[]), public.group_message_reply_quotes(uuid[]) from public, anon;
grant execute on function public.chat_quote_snippet(text), public.chat_quote_thumb(text),
  public.message_reply_quotes(uuid[]), public.group_message_reply_quotes(uuid[]) to authenticated, service_role;
