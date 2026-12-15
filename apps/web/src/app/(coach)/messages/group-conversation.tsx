'use client';

import { useState } from 'react';
import { GROUP_MAX_PHOTOS, GROUP_PHOTO_MAX_BYTES, groupPhotoPaths } from '@caltracker/shared';
import { Button, ParentLink } from '@/components/ui';
import { messageDraftKey } from '@/lib/message-draft';
import { useConfirm } from '../community/use-confirm';
import { initials } from '../clients/avatar';
import { PAGE_SIZE } from './data';
import { GROUP_READ_EVENT } from './model';
import { markGroupRead, removeGroupMessage, sendGroupMessage } from './group-actions';
import { loadGroupMessages, toGroupMessage, type GroupDetail, type GroupMessageRow } from './group-data';
import { ManageGroupDialog } from './manage-group-dialog';
import { Thread, type ThreadSource } from './thread';
import { useBrowserSupabase } from './use-realtime';
import styles from './messages.module.css';

/** A group chat: the shared thread, with sender names, member management and message removal for the coach. */
export function GroupConversation({ group, workspaceId, me }: { group: GroupDetail; workspaceId: string; me: string }) {
  const supabase = useBrowserSupabase();
  const confirm = useConfirm();
  const [managing, setManaging] = useState(false);
  const [shown, setShown] = useState(() => ({ rows: group.rows, messages: group.rows.map(toGroupMessage) }));
  if (shown.rows !== group.rows) setShown({ rows: group.rows, messages: group.rows.map(toGroupMessage) });

  const source: ThreadSource = {
    id: group.id,
    bucket: 'group-chat-images',
    // Short, so a removed member's links stop working soon.
    signedSeconds: 600,
    resignAfterMs: 8 * 60 * 1000,
    maxPhotos: GROUP_MAX_PHOTOS,
    maxPhotoBytes: GROUP_PHOTO_MAX_BYTES,
    load: async (before) => (await loadGroupMessages(supabase, group.id, before)).map(toGroupMessage),
    // Group reads send no Realtime event (unlike conversation_reads): tell the list and the sidebar, without a reload.
    markRead: async () => {
      const out = await markGroupRead(group.id);
      if (out.ok) window.dispatchEvent(new CustomEvent(GROUP_READ_EVENT, { detail: group.id }));
      return out;
    },
    changes: [{ table: 'group_messages', filter: `group_id=eq.${group.id}` }],
    fromChange: (_table, row) => (typeof row.id === 'string' ? { message: toGroupMessage(row as unknown as GroupMessageRow) } : {}),
    photoPaths: (photoId, ext) => groupPhotoPaths(workspaceId, group.id, me, photoId, ext),
    send: async ({ body, imagePaths, clientMsgId }) => {
      const out = await sendGroupMessage({ group_id: group.id, body, image_paths: imagePaths, client_msg_id: clientMsgId });
      return out.ok ? { ok: true, message: toGroupMessage(out.message) } : out;
    },
  };

  const members = `${group.members.length} ${group.members.length === 1 ? 'member' : 'members'}`;
  return (
    <>
      <header className={styles.threadHead}>
        <ParentLink href="/messages" label="Messages" className={styles.back} />
        <span aria-hidden="true" className={styles.avatar}>{initials(group.name)}</span>
        <div className={styles.threadWho}>
          <h2 className={styles.threadTitle}>{group.name}</h2>
          <p className={styles.threadSub}>{group.archived ? `${members} · Archived` : members}</p>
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
        note={group.archived ? <p className={styles.readOnlyNote}>This group is archived, so you can read it but no one can post.</p> : undefined}
        draftKey={messageDraftKey(me, `group-${group.id}`)}
        senderName={(id) => group.senderNames[id] ?? 'Former member'}
        onRemove={(messageId, done) =>
          confirm.ask({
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
