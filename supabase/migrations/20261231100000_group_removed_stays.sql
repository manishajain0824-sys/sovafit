-- Group chats: a message a coach or group admin removed stays in the thread as "Message removed" for its members,
-- also after the chat is read again (drawing ~/sovafit-ops/feedback/2026-12-30-group-admin/pic/4-remove-message.png).
-- Running this rewrites and deletes nothing; only two read rules change.
--
--   messages   a member now also gets the row of a message someone else removed, like the row of one its sender
--              deleted: sender and time, nothing else. Only an empty row is ever shown to members: a deleted row that
--              still holds words or photos (none should exist: every Remove and delete empties it in
--              private.group_remove_message) stays hidden, for sender deletes too. Everything else is as before:
--              members only, sent after they joined, not removed or paused, nobody they blocked; coaches see all.
--   reactions  a member reads reactions of live messages only. A Remove clears them since 20261229400600, but older
--              removed messages may still have some in the table; they stay unreadable to members. Coaches unchanged.
--   quotes     a reply to a removed message now quotes it as 'deleted' (no words, no photo) instead of 'hidden'.
--   unchanged  unread counts (group_unread_counts skips deleted rows), search and media (the apps skip deleted rows and a
--              removed row has no words or photos), photo access, blocks and membership rules.
-- Rollback: run the two policies of 20261229400500_group_delete.sql and 20261229400400_group_reactions.sql again.

set local lock_timeout = '5s';

-- Same as 20261229400500_group_delete.sql, but any deleted row a member gets is an empty one (was: sender deletes only).
alter policy group_messages_select on public.group_messages
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or ((deleted_at is null or (body = '' and image_paths = '{}'))
      and group_id = any ((select public.my_group_ids())::uuid[])
      and exists (select 1 from public.group_chat_members m
                  where m.group_id = group_messages.group_id and m.user_id = (select auth.uid())
                    and m.removed_at is null and m.joined_at <= group_messages.created_at)
      and not exists (select 1 from public.community_blocks b
                      where b.workspace_id = group_messages.workspace_id and b.blocker_id = (select auth.uid())
                        and b.blocked_id = group_messages.sender_id)));

-- Same as 20261229400400_group_reactions.sql, but for members only on a message that is not deleted.
alter policy group_message_reactions_select on public.group_message_reactions
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or (exists (select 1 from public.group_messages gm where gm.id = message_id and gm.deleted_at is null)
      and not public.has_blocked(workspace_id, user_id)));
