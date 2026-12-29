-- Private chat actions, part 2: delete your own message in a coach-client chat (plan §3; follows
-- 20261229220000_private_reactions.sql). Running this rewrites and deletes nothing.
--
--   delete      delete_own_message(message): the sender only, at any time, while they can read the conversation. A coach
--               can so delete their own words in a past or paused client's chat; a removed or paused client cannot.
--               The row stays (a phone's retry of the same client_msg_id cannot bring it back) with the words "This
--               message was deleted": app versions that don't know deleted_at show those as an ordinary message.
--               Its photos and reactions go. Deleting it again succeeds. Anything the caller cannot see, or did not
--               send, is a plain 42501.
--   copies      a weekly check-in that was sent as this message has its copy of the words overwritten too.
--               broadcasts.body stays: it is the coach's own record of a text sent to many.
--   kept words  none. Private chats have no reports, so nothing is kept for anyone.
--   photos      a file is trashed only when the sender uploaded it and no other message uses it, so nobody can destroy
--               somebody else's photo by naming it in a message of their own. A trashed file is unreadable to new
--               requests at once (links already issued work for up to 60 minutes) and is deleted by the next hourly prune.
--               From now on a message can only use photos its sender uploaded and no other message uses.
--   push        a notification still waiting for the message is dropped, and the app-icon badge stops counting it.
-- Release order: this migration, then the send-push function (its prune job asks for the files listed here).

set local lock_timeout = '5s';

-- "Which message uses this photo?", asked for every photo sent, deleted or pruned.
create index messages_images_idx on public.messages using gin (image_paths);

-- ---------- Photos of deleted messages ----------

-- Main file names only; a thumbnail follows its photo. Only the definer functions here read it. A name stays 90 days
-- after its file is gone: a phone that never heard its send had worked may upload the same file again much later.
create table private.message_photo_trash (
  name text primary key,
  trashed_at timestamptz not null default now()
);
revoke all on private.message_photo_trash from public, anon, authenticated, service_role;
alter table private.message_photo_trash enable row level security;

create function private.message_photo_main(p_name text) returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(p_name, '-thumb\.(webp|jpg)$', '.\1');
$$;
revoke execute on function private.message_photo_main(text) from public, anon, authenticated, service_role;

-- Same as 20261106011100_messages.sql, but a trashed photo can't be read. It can still be uploaded: a phone repeating a
-- send that had worked uploads first and only then learns that the message exists; the prune takes the file away again.
create or replace function public.can_access_message_image(p_name text, p_write boolean) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case when p_write then public.can_post_to_conversation(c.id)
      else public.can_read_conversation(c.id)
        and not exists (select 1 from private.message_photo_trash t where t.name = private.message_photo_main(p_name)) end
    from public.conversations c
    where c.id = public.message_image_conversation(p_name)
      and c.workspace_id::text = lower(split_part(p_name, '/', 1))
  ), false);
$$;

-- Same as 20261106011100_messages.sql, plus: a photo belongs to its uploader and to one message. A repeat of a send
-- that already worked (same sender and client_msg_id) skips that check, so it still ends as the duplicate (23505) the apps read as "sent".
create or replace function public.messages_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_workspace_id uuid;
  v_prefix text;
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
  return new;
end;
$$;

-- ---------- Delete my own message ----------

create function public.delete_own_message(p_message_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  -- Also what app versions from before this migration show in its place.
  c_deleted constant text := 'This message was deleted';
  v_uid uuid := (select auth.uid());
  v_msg public.messages%rowtype;
begin
  select * into v_msg from public.messages m where m.id = p_message_id for update;
  if not found or v_uid is null or not private.can_see_message(v_msg) or v_msg.sender_id <> v_uid then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if v_msg.deleted_at is not null then
    return;
  end if;

  insert into private.message_photo_trash (name)
  select p from unnest(v_msg.image_paths) p
  where exists (select 1 from storage.objects o
                where o.bucket_id = 'message-images' and o.name = p and o.owner_id = v_uid::text)
    and not exists (select 1 from public.messages m where m.id <> v_msg.id and m.image_paths @> array[p])
  on conflict (name) do nothing;

  update public.messages m set body = c_deleted, image_paths = '{}', deleted_at = clock_timestamp() where m.id = v_msg.id;
  delete from public.message_reactions r where r.message_id = v_msg.id;
  update public.client_weekly_drafts d set message = c_deleted, updated_at = now() where d.message_id = v_msg.id;

  -- Its own waiting notification: queued by the insert's trigger, so with the same created_at. One row, not the burst.
  delete from public.push_outbox o where o.id = (
    select x.id from public.push_outbox x
    where x.type = 'message' and x.group_key = 'message:' || v_msg.conversation_id
      and x.created_at = v_msg.created_at and x.sent_at is null
    limit 1);
end;
$$;
revoke execute on function public.delete_own_message(uuid) from public, anon, authenticated, service_role;
grant execute on function public.delete_own_message(uuid) to authenticated;

-- ---------- App-icon badge ----------

-- Same as 20261109000300_push_sender.sql, without deleted messages.
create or replace function public.push_badge_count(p_user uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select (
    select count(*) from public.messages m
    join public.conversations c on c.id = m.conversation_id
    left join public.conversation_reads r on r.conversation_id = c.id and r.user_id = p_user
    where c.client_id = p_user and m.sender_id <> p_user and m.deleted_at is null
      and m.created_at > coalesce(r.last_read_at, '-infinity'::timestamptz)
      and exists (select 1 from public.workspace_members wm
                  where wm.workspace_id = c.workspace_id and wm.user_id = p_user and wm.role = 'client')
  )::integer + (
    select count(*) from public.community_notifications n
    where n.recipient_id = p_user and n.kind = 'comment' and n.read_at is null
      and exists (select 1 from public.workspace_members wm
                  where wm.workspace_id = n.workspace_id and wm.user_id = p_user and wm.role = 'client')
  )::integer;
$$;

-- ---------- Deleting the files ----------

-- Up to p_limit files (photos and their thumbnails) to delete, for send-push to remove through the Storage API. A photo
-- some message still uses is never listed, whatever the trash says. Service role only.
create function public.message_photo_files_to_prune(p_limit integer default 100) returns setof text
language sql stable security definer set search_path = '' as $$
  select o.name from storage.objects o
  join private.message_photo_trash t on t.name = private.message_photo_main(o.name)
  where o.bucket_id = 'message-images'
    and not exists (select 1 from public.messages m where m.image_paths @> array[t.name])
  order by t.trashed_at, o.name
  limit least(greatest(coalesce(p_limit, 100), 0), 1000);
$$;
revoke execute on function public.message_photo_files_to_prune(integer) from public, anon, authenticated;
grant execute on function public.message_photo_files_to_prune(integer) to service_role;

-- Hourly: forgets names whose file has been gone since 90 days, and calls send-push only while a file is waiting.
create function private.message_photo_prune_hourly() returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from private.message_photo_trash t
  where t.trashed_at < now() - interval '90 days'
    and not exists (select 1 from storage.objects o
                    where o.bucket_id = 'message-images'
                      and o.name in (t.name, regexp_replace(t.name, '\.(webp|jpg)$', '-thumb.\1')));
  if exists (select 1 from public.message_photo_files_to_prune(1)) then
    perform public.push_dispatch('group-photo-prune');
  end if;
end;
$$;
revoke execute on function private.message_photo_prune_hourly() from public, anon, authenticated, service_role;

-- Minute 56 is shared with no other job. Re-running this must not duplicate it.
select cron.unschedule(jobid) from cron.job where jobname = 'message-photo-prune-hourly';
select cron.schedule('message-photo-prune-hourly', '56 * * * *', 'select private.message_photo_prune_hourly()');
