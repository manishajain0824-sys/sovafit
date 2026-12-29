-- A coach's Remove (from the chat or from a report) also clears the message's reactions, like the sender's own delete does.
-- Nothing else changes; reactions on messages removed earlier stay in the table, and the apps draw none on a removed line.
-- Rollback: run the previous function again (20261229202000_group_delete.sql).

set local lock_timeout = '5s';

-- Same as 20261229202000_group_delete.sql, plus the last statement. The message row is locked first, and
-- set_group_reaction locks the same row before it writes, so no reaction can slip in while this runs.
create or replace function private.group_remove_message(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.group_messages gm where gm.id = p_id for update;
  if private.group_message_keeps_words(p_id) then
    insert into private.group_message_edits (message_id, workspace_id, body)
    select gm.id, gm.workspace_id, gm.body from public.group_messages gm where gm.id = p_id and gm.body ~ '\S';
  else
    delete from private.group_message_edits e where e.message_id = p_id;
  end if;
  insert into private.group_photo_trash (name)
  select unnest(gm.image_paths) from public.group_messages gm where gm.id = p_id
  on conflict (name) do nothing;
  update public.group_messages gm
  set deleted_at = coalesce(gm.deleted_at, now()), deleted_by = coalesce(gm.deleted_by, (select auth.uid())),
      body = '', image_paths = '{}'
  where gm.id = p_id;
  delete from public.group_message_reactions r where r.message_id = p_id;
end;
$$;
