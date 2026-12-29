'use client';

import { useState } from 'react';
import { ButtonLink, ParentLink } from '@/components/ui';
import { photoPaths } from '@caltracker/shared';
import { initials } from '../clients/avatar';
import { markRead, sendMessage } from './actions';
import { messageDraftKey } from '@/lib/message-draft';
import { PAGE_SIZE, loadMessages, loadTheirRead, toMessage, type MessageRow } from './data';
import { Thread, type ThreadSource } from './thread';
import { useBrowserSupabase } from './use-realtime';
import styles from './messages.module.css';

type Props = {
  conversationId: string | null;
  workspaceId: string;
  me: string;
  clientId: string;
  clientName: string;
  /** Latest messages, newest first (as the database returns them). */
  rows: MessageRow[];
  theirReadAt: string | null;
  /** A past client: history only, nothing is marked read and nothing can be sent. */
  readOnly: boolean;
  /** Coach billing step 4: the client is paused (locked out), so messaging is paused too. Replaces the composer. */
  pausedNote?: string | undefined;
  /** Shown inside another page (no header, fixed height). */
  embedded?: boolean;
  /** Text to start the reply box with (e.g. "About your Lunch on Tue 3 Nov (12:15 pm): " from the Food tab). */
  initialBody?: string | undefined;
};

export function Conversation({ conversationId, workspaceId, me, clientId, clientName, rows, theirReadAt, readOnly, embedded = false, initialBody, pausedNote }: Props) {
  const supabase = useBrowserSupabase();
  // Stable between renders, so a re-render doesn't look like fresh data from the server.
  const [shown, setShown] = useState(() => ({ rows, messages: rows.map(toMessage) }));
  if (shown.rows !== rows) setShown({ rows, messages: rows.map(toMessage) });

  const source: ThreadSource = {
    id: conversationId,
    bucket: 'message-images',
    signedSeconds: 3600,
    resignAfterMs: 50 * 60 * 1000,
    load: async (before) => (conversationId ? (await loadMessages(supabase, conversationId, before)).map(toMessage) : []),
    loadReadAt: async () => (conversationId ? loadTheirRead(supabase, conversationId, clientId) : null),
    markRead: async () => (conversationId ? markRead(conversationId) : { ok: false }),
    changes: conversationId
      ? [
          { table: 'messages', filter: `conversation_id=eq.${conversationId}` },
          { table: 'conversation_reads', filter: `conversation_id=eq.${conversationId}` },
        ]
      : [],
    fromChange: (table, row) => {
      if (table === 'messages' && typeof row.id === 'string') return { message: toMessage(row as unknown as MessageRow) };
      if (table === 'conversation_reads' && row.user_id !== me && typeof row.last_read_at === 'string') return { readAt: row.last_read_at };
      return {};
    },
    photoPaths: (photoId, ext) => photoPaths(workspaceId, conversationId ?? '', photoId, ext),
    send: async ({ body, imagePaths, clientMsgId }) => {
      const out = await sendMessage({ conversation_id: conversationId ?? '', body, image_paths: imagePaths, client_msg_id: clientMsgId });
      return out.ok ? { ok: true, message: toMessage(out.message) } : out;
    },
  };

  const note =
    pausedNote && !readOnly ? (
      <p className={styles.readOnlyNote} data-paused-note="" data-ph-safe="">
        {pausedNote}
      </p>
    ) : readOnly || !conversationId ? (
      <p className={styles.readOnlyNote}>
        {readOnly ? "This client has been removed, so you can read the history but can't send new messages." : 'This conversation is not available.'}
      </p>
    ) : undefined;

  return (
    <>
      {embedded ? null : (
        <header className={styles.threadHead}>
          <ParentLink href="/messages" label="Messages" className={styles.back} />
          <span aria-hidden="true" className={styles.avatar}>{initials(clientName)}</span>
          <div className={styles.threadWho}>
            <h2 className={styles.threadTitle}>{clientName}</h2>
            {readOnly ? <p className={styles.threadSub}>Past client · read-only history</p> : null}
          </div>
          <ButtonLink
            href={readOnly ? `/clients/${clientId}` : `/clients/${clientId}/training`}
            variant="quiet"
            size="compact"
            className={styles.threadLink}
            aria-label={readOnly ? `${clientName}’s client page` : `${clientName}’s training calendar`}
            title={readOnly ? 'Client page' : 'Training calendar'}
          >
            {/* An icon, so a long name keeps the room (it never gets cut off). */}
            {readOnly ? (
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
                <circle cx="12" cy="8" r="3.5" />
                <path d="M5 20c.7-3.7 3.4-5.6 7-5.6s6.3 1.9 7 5.6" />
              </svg>
            ) : (
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
                <rect x="3.5" y="5" width="17" height="15" rx="2" />
                <path d="M3.5 10h17M8 3v4M16 3v4" />
              </svg>
            )}
          </ButtonLink>
        </header>
      )}
      <Thread
        source={source}
        me={me}
        initial={shown.messages}
        pageSize={PAGE_SIZE}
        initialReadAt={theirReadAt}
        readOnly={readOnly}
        logLabel={`Conversation with ${clientName}`}
        emptyText={readOnly ? 'There are no messages in this history.' : `No messages yet. Say hello to ${clientName.split(' ')[0]}.`}
        note={note}
        initialBody={initialBody}
        draftKey={messageDraftKey(me, clientId)}
      />
    </>
  );
}
