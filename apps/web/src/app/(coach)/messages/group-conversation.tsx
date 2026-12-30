'use client';

import { useState } from 'react';
import { GROUP_MAX_PHOTOS, GROUP_PHOTO_MAX_BYTES, groupPhotoPaths } from '@caltracker/shared';
import { Button, ParentLink } from '@/components/ui';
import { messageDraftKey } from '@/lib/message-draft';
import { cx } from '@/components/ui/cx';
import { useConfirm } from '../community/use-confirm';
import { GroupIcon } from './group-icon';
import { PAGE_SIZE } from './data';
import { GROUP_READ_EVENT } from './model';
import { deleteOwnGroupMessage, editGroupMessage, getServerTime, markGroupRead, removeGroupMessage, sendGroupMessage, setGroupReaction } from './group-actions';
import { loadGroupMessages, loadGroupMessagesByIds, loadGroupReactions, toGroupMessage, toReactionEntry, type GroupDetail, type GroupMessageRow, type ReactionRow } from './group-data';
import { ManageGroupDialog } from './manage-group-dialog';
import { Thread, type ThreadSource } from './thread';
import { useBrowserSupabase } from './use-realtime';
import styles from './messages.module.css';

/** A group chat: the shared thread, with sender names, member management and message removal for the coach. */
export function GroupConversation({ group, workspaceId, me, myName }: { group: GroupDetail; workspaceId: string; me: string; /** The coach's own full name, for their initials. */ myName: string }) {
  const supabase = useBrowserSupabase();
  const confirm = useConfirm();
  const [managing, setManaging] = useState(false);
  const [shown, setShown] = useState(() => ({ rows: group.rows, messages: group.rows.map(toGroupMessage) }));
  if (shown.rows !== group.rows) setShown({ rows: group.rows, messages: group.rows.map(toGroupMessage) });

  const nameOf = (id: string) => group.senderNames[id] ?? 'Former member';

  const source: ThreadSource = {
    id: group.id,
    bucket: 'group-chat-images',
    // Short, so a removed member's links stop working soon.
    signedSeconds: 600,
    resignAfterMs: 8 * 60 * 1000,
    maxPhotos: GROUP_MAX_PHOTOS,
    maxPhotoBytes: GROUP_PHOTO_MAX_BYTES,
    loadMany: async (ids) => (await loadGroupMessagesByIds(supabase, group.id, ids)).map(toGroupMessage),
    load: async (before) => (await loadGroupMessages(supabase, group.id, before)).map(toGroupMessage),
    // Group reads send no Realtime event (unlike conversation_reads): tell the list and the sidebar, without a reload.
    markRead: async () => {
      const out = await markGroupRead(group.id);
      if (out.ok) window.dispatchEvent(new CustomEvent(GROUP_READ_EVENT, { detail: group.id }));
      return out;
    },
    changes: [
      { table: 'group_messages', filter: `group_id=eq.${group.id}` },
      // One listener for reactions: INSERT and UPDATE (a take-off is an UPDATE to null; DELETE is not delivered reliably).
      { table: 'group_message_reactions', filter: `group_id=eq.${group.id}`, event: 'INSERT' },
      { table: 'group_message_reactions', filter: `group_id=eq.${group.id}`, event: 'UPDATE' },
    ],
    fromChange: (table, row) => {
      if (table === 'group_message_reactions') {
        const reaction = toReactionEntry(row as unknown as ReactionRow, nameOf);
        return reaction ? { reaction } : {};
      }
      return typeof row.id === 'string' ? { message: toGroupMessage(row as unknown as GroupMessageRow) } : {};
    },
    actions: {
      archived: group.archived,
      placeholder: 'Message the group',
      deleteBody: 'It will be deleted for everyone in the group.',
      meName: myName || nameOf(me),
      nameOf,
      loadReactions: async (ids) => (await loadGroupReactions(supabase, ids)).flatMap((r) => toReactionEntry(r, nameOf) ?? []),
      react: (messageId, key) => setGroupReaction(messageId, key),
      edit: async (messageId, body) => {
        const out = await editGroupMessage(messageId, body);
        return out.ok ? { ok: true, ...(out.message ? { message: toGroupMessage(out.message) } : {}) } : out;
      },
      delete: async (messageId) => {
        const out = await deleteOwnGroupMessage(messageId);
        return out.ok ? { ok: true, ...(out.message ? { message: toGroupMessage(out.message) } : {}) } : out;
      },
      serverTime: async () => {
        const out = await getServerTime();
        return out.ok ? out.now : null;
      },
    },
    photoPaths: (photoId, ext) => groupPhotoPaths(workspaceId, group.id, me, photoId, ext),
    send: async ({ body, imagePaths, clientMsgId }) => {
      const out = await sendGroupMessage({ group_id: group.id, body, image_paths: imagePaths, client_msg_id: clientMsgId });
      return out.ok ? { ok: true, message: toGroupMessage(out.message) } : out;
    },
  };

  const count = `${group.members.length} ${group.members.length === 1 ? 'member' : 'members'}`;
  return (
    <>
      <header className={cx(styles.threadHead, styles.bellClear)}>
        <ParentLink href="/messages" label="Messages" className={styles.backRound} iconOnly />
        <GroupIcon name={group.name} iconPath={group.iconPath} />
        <div className={styles.threadWho}>
          <h2 className={styles.threadTitle}>{group.name}</h2>
          <p className={styles.threadSub}>
            <span className={styles.nowrap}>{count}</span>
            {group.archived ? <> <span className={styles.nowrap}>· Archived</span></> : null}
          </p>
        </div>
        <Button variant="quiet" size="compact" onClick={() => setManaging(true)} phSafe>
          {group.archived ? 'Members' : 'Manage'}
        </Button>
      </header>
      <Thread
        source={source}
        me={me}
        initial={shown.messages}
        pageSize={PAGE_SIZE}
        readOnly={group.archived}
        logLabel={`Group chat ${group.name}`}
        emptyText={group.archived ? 'There are no messages in this group.' : 'No messages yet. Say hello to the group.'}
        note={group.archived ? <p className={cx(styles.readOnlyNote, styles.noteAtBottom)} data-no-menu-button="">This group is archived, so you can read it but no one can post.</p> : undefined}
        draftKey={messageDraftKey(me, `group-${group.id}`)}
        senderName={nameOf}
        onRemove={(messageId, done, closed) =>
          confirm.ask({
            onClosed: closed,
            historyId: `remove-message-${messageId}`,
            title: 'Remove this message?',
            body: 'Its text and photos go for everyone in the group.',
            confirmLabel: 'Remove message',
            onConfirm: async () => {
              const r = await removeGroupMessage(messageId);
              if (r.ok) done();
              return r;
            },
          })
        }
      />
      {managing ? <ManageGroupDialog group={group} onClose={() => setManaging(false)} /> : null}
      {confirm.dialog}
    </>
  );
}
