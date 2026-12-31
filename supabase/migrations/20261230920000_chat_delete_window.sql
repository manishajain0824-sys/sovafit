-- Delete your own chat message only within 2 days of sending it, in a group and in a private (1:1) chat. Running this
-- rewrites and deletes nothing.
--
--   window      delete_own_group_message and delete_own_message refuse a message stamped by the server 2 days ago or
--               more: 22023 with hint delete_too_late. The same clock as the 15 minutes to edit (clock_timestamp()
--               against created_at, which no app can set). App versions that don't know the hint show their ordinary
--               "Couldn't delete the message" line, and the message stays.
--   unchanged   a message already deleted by its sender: deleting it again still succeeds, at any age. A coach's Remove,
--               a report closed as removed, and the 15 minutes to edit keep their own rules.
--   other paths none: apps cannot update messages or group_messages (select and insert only, 20261106011100 and
--               20261214800100), so these two functions are the only way to delete your own message.
-- Release order: this migration, then the web and phone changes that hide Delete after 2 days.

set local lock_timeout = '5s';

-- Same as 20261229400500_group_delete.sql, plus the 2 days.
create or replace function public.delete_own_group_message(p_message_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_msg public.group_messages%rowtype;
begin
  v_msg := private.group_message_locked(p_message_id);
  if v_msg.sender_id <> v_uid then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if v_msg.deleted_at is not null then
    if v_msg.deleted_by = v_uid then
      return;
    end if;
    raise exception 'That message was deleted' using errcode = '22023', hint = 'message_gone';
  end if;
  if v_msg.created_at <= clock_timestamp() - interval '2 days' then
    raise exception 'The 2 days to delete are over' using errcode = '22023', hint = 'delete_too_late';
  end if;
  perform private.group_remove_message(v_msg.id);
  delete from public.group_message_reactions r where r.message_id = v_msg.id;
end;
$$;
revoke execute on function public.delete_own_group_message(uuid) from public, anon, authenticated, service_role;
grant execute on function public.delete_own_group_message(uuid) to authenticated;

-- Same as 20261229400700_private_delete.sql, plus the 2 days.
create or replace function public.delete_own_message(p_message_id uuid) returns void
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
  if v_msg.created_at <= clock_timestamp() - interval '2 days' then
    raise exception 'The 2 days to delete are over' using errcode = '22023', hint = 'delete_too_late';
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
