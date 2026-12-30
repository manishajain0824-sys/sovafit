'use client';

import { useRouter, useSelectedLayoutSegments } from 'next/navigation';
import { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { dayLabel, smartFilter } from '@caltracker/shared';
import { Button, ButtonLink, ListRow, RowList, SearchBox, SearchEmpty, useSearchQuery } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { createRefreshScheduler, type RefreshScheduler } from '@/lib/live-refresh';
import { initials } from '../clients/avatar';
import { BroadcastDialog } from './broadcast-dialog';
import { badgeText, filterInbox, type GroupRow, type InboxRow, GROUP_READ_EVENT, shownGroupUnread } from './model';
import { NewGroupDialog } from './new-group-dialog';
import { messageTime, useNow, useTimeZone } from './time';
import { useBrowserSupabase, useChanges, useOnWake } from './use-realtime';
import styles from './messages.module.css';
import groupStyles from './group.module.css';
import { NotificationBell } from '@/app/(coach)/notifications/bell';

/** Today shows the time; any other day shows its short label ("Yesterday", "Mon 2 Nov"). */
function RowTime({ iso, now }: { iso: string; now: string }) {
  const timeZone = useTimeZone();
  const label = dayLabel(iso, now, timeZone);
  return <time dateTime={iso} className={styles.rowTime}>{label === 'Today' ? messageTime(iso, timeZone) : label}</time>;
}

function Unread({ count }: { count: number }) {
  return count > 0 ? (
    <span className={styles.count}>
      {badgeText(count)}
      <span className={styles.srOnly}> unread</span>
    </span>
  ) : null;
}

/** How many conversations have unread messages, for the empty pane beside the inbox. */
export const UnreadPeopleContext = createContext(0);

/** The conversation a wide screen opens instead of an empty pane: the latest, only when none shown is unread. */
export const FirstConversationContext = createContext<string | null>(null);

/**
 * The two panes: the inbox (current clients, latest message first) and, beside it, the open conversation (the
 * route's page). On a phone only one shows at a time. The server sends the rows; Realtime events and focus ask the
 * server for fresh ones, so the list stays right while the window is open.
 */
export function MessagesShell({
  rows,
  groups,
  clients,
  openReports,
  userId,
  workspaceId,
  children,
}: {
  rows: InboxRow[];
  groups: GroupRow[];
  /** Current clients, for a new group or a broadcast. */
  clients: { id: string; name: string }[];
  openReports: number;
  userId: string;
  workspaceId: string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const segments = useSelectedLayoutSegments();
  const segment = segments[0] ?? null;
  const openGroup = segment === 'group' ? segments[1] : null;
  const [dialog, setDialog] = useState<'broadcast' | 'group' | null>(null);
  const supabase = useBrowserSupabase();
  const [unreadOnly, setUnreadOnly] = useState(false);
  // In the address (?q=), like the other searches: Back and a reload keep it.
  const { query, setQuery, debounced } = useSearchQuery({ urlParam: 'q' });
  const [now, refreshNow] = useNow();

  const refresh = useCallback(() => {
    refreshNow();
    router.refresh();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- refreshNow is recreated each render; router is stable
  }, [router]);
  // Each refresh reads the whole page again, so what comes together (the join, my own read mark, a message) is one
  // refresh, and a hidden tab waits: coming back always refreshes (useOnWake below).
  const scheduler = useRef<RefreshScheduler | null>(null);
  useEffect(() => {
    const s = createRefreshScheduler({ refresh, isVisible: () => document.visibilityState === 'visible' });
    scheduler.current = s;
    return () => {
      s.dispose();
      scheduler.current = null;
    };
  }, [refresh]);
  const soon = useCallback(() => scheduler.current?.change(), []);

  useChanges(
    supabase,
    'inbox',
    [
      { table: 'messages', filter: `workspace_id=eq.${workspaceId}` },
      { table: 'conversation_reads', filter: `user_id=eq.${userId}` },
      { table: 'group_messages', filter: `workspace_id=eq.${workspaceId}` },
    ],
    {
      onChange: soon,
      // Every join refetches, the first one too: a message sent between the server render and the join was never
      // pushed, so its row kept the old preview until the next change while the unread badge (which refetches on
      // every join) already counted it (messages.spec.ts:130). Rejoins after a drop refetch for the same reason.
      onReady: soon,
    },
  );
  useOnWake(soon);

  // Groups read since this list was read from the server: their count is stale until the next one.
  const [seen, setSeen] = useState<{ from: GroupRow[]; ids: ReadonlySet<string> }>(() => ({ from: groups, ids: new Set() }));
  if (seen.from !== groups) setSeen({ from: groups, ids: new Set() });
  useEffect(() => {
    const read = (e: Event) => setSeen((s) => ({ from: s.from, ids: new Set(s.ids).add((e as CustomEvent<string>).detail) }));
    window.addEventListener(GROUP_READ_EVENT, read);
    return () => window.removeEventListener(GROUP_READ_EVENT, read);
  }, []);
  const readGroups = useMemo(() => groups.map((g) => ({ ...g, unread: shownGroupUnread(g, openGroup, seen.ids) })), [groups, openGroup, seen]);

  const unreadCount = rows.filter((r) => r.unread > 0).length;
  const shown = useMemo(() => filterInbox(rows, { unreadOnly, query: debounced }), [rows, unreadOnly, debounced]);
  // A wide screen opens the latest conversation in the list shown (Unread filter and search applied), but only when
  // nothing there is unread: then the empty pane says how many are waiting and the coach picks.
  const shownGroups = useMemo(() => smartFilter(unreadOnly ? readGroups.filter((g) => g.unread > 0) : readGroups, debounced, (g) => g.name), [readGroups, unreadOnly, debounced]);
  const liveGroups = shownGroups.filter((g) => !g.archived);
  const archivedGroups = shownGroups.filter((g) => g.archived);
  const firstConversation = shown.some((r) => r.unread > 0) || readGroups.some((g) => g.unread > 0) ? null : (shown.find((r) => r.lastMessageAt !== null)?.clientId ?? null);

  const groupList = (label: string, list: GroupRow[]) => (
    <RowList aria-label={label} className={styles.list}>
      {list.map((g) => (
        <ListRow
          key={g.id}
          href={`/messages/group/${g.id}`}
          current={openGroup === g.id}
          emphasis={g.unread > 0}
          className={styles.row}
          leading={
            <span aria-hidden="true" className={styles.avatar}>
              {initials(g.name)}
            </span>
          }
          title={g.name}
          meta={<span className={styles.preview}>{g.preview ? `${g.lastFromMe ? 'You: ' : ''}${g.preview}` : 'No messages yet'}</span>}
          end={
            <>
              {g.lastMessageAt ? <RowTime iso={g.lastMessageAt} now={now} /> : null}
              <Unread count={g.unread} />
            </>
          }
          linkProps={{ 'data-unread': g.unread }}
        />
      ))}
    </RowList>
  );

  return (
    <div className={styles.shell} data-fills-window="" data-screen={segment ? 'thread' : 'list'}>
      <section className={cx(styles.pane, styles.inboxPane)} aria-labelledby="inbox-heading">
        <div className={styles.inboxHead}>
          <div className={styles.filters}>
            <h1 id="inbox-heading" className={styles.heading}>Messages</h1>
            <button type="button" className={styles.toggle} aria-pressed={unreadOnly} onClick={() => setUnreadOnly((v) => !v)}>
              Unread{unreadCount > 0 ? ` ${unreadCount}` : ''}
            </button>
            {/* iPhone and iPad: the bell, at the end of the title row (desktop has it in the menu). */}
            <span className={styles.bellSlot}>
              <NotificationBell placement="phone" />
            </span>
          </div>
          <SearchBox label="Search clients and groups" value={query} onChange={setQuery} />
          <div className={groupStyles.actions}>
            <Button variant="secondary" size="compact" onClick={() => setDialog('broadcast')} phSafe>
              Broadcast
            </Button>
            <Button variant="secondary" size="compact" onClick={() => setDialog('group')} phSafe>
              + New group
            </Button>
            {openReports > 0 ? (
              <ButtonLink href="/messages/reports" variant="quiet" size="compact" phSafe>
                {`Reports (${openReports})`}
              </ButtonLink>
            ) : null}
          </div>
        </div>
        <div className={groupStyles.scroll}>
        {liveGroups.length + archivedGroups.length > 0 ? (
          <div>
            <div className={groupStyles.listHead}>
              <h2 data-ph-safe="">Groups</h2>
            </div>
            {groupList('Groups', liveGroups)}
            {archivedGroups.length > 0 ? (
              <details className={groupStyles.archived}>
                <summary>{`Archived (${archivedGroups.length})`}</summary>
                {groupList('Archived groups', archivedGroups)}
              </details>
            ) : null}
            <div className={groupStyles.listHead}>
              <h2 data-ph-safe="">Clients</h2>
            </div>
          </div>
        ) : null}
        {shown.length === 0 ? (
          // With Unread on, say "Nothing unread" when the search alone would find someone.
          rows.length > 0 && debounced.trim() !== '' && (!unreadOnly || filterInbox(rows, { unreadOnly: false, query: debounced }).length === 0) ? (
            <SearchEmpty things="clients" query={debounced} onClear={() => setQuery('')} className={styles.empty} />
          ) : (
            <p className={styles.empty}>{rows.length === 0 ? 'No clients yet. Invite one from Clients.' : 'Nothing unread.'}</p>
          )
        ) : (
          <RowList aria-label="Conversations" className={styles.list}>
            {shown.map((r) => (
              <ListRow
                key={r.clientId}
                href={`/messages/${r.clientId}`}
                current={segment === r.clientId}
                emphasis={r.unread > 0}
                className={styles.row}
                leading={
                  <span aria-hidden="true" className={styles.avatar}>
                    {initials(r.name)}
                  </span>
                }
                title={r.name}
                meta={<span className={styles.preview}>{r.preview ? `${r.lastFromMe ? 'You: ' : ''}${r.preview}` : 'No messages yet'}</span>}
                end={
                  <>
                    {r.lastMessageAt ? <RowTime iso={r.lastMessageAt} now={now} /> : null}
                    <Unread count={r.unread} />
                  </>
                }
                linkProps={{ 'data-unread': r.unread }}
              />
            ))}
          </RowList>
        )}
        </div>
      </section>
      {dialog === 'broadcast' ? <BroadcastDialog clients={clients} onClose={() => setDialog(null)} /> : null}
      {dialog === 'group' ? <NewGroupDialog clients={clients} onClose={() => setDialog(null)} /> : null}
      <section className={cx(styles.pane, styles.threadPane)} aria-label="Conversation">
        <UnreadPeopleContext.Provider value={unreadCount}>
          <FirstConversationContext.Provider value={firstConversation}>{children}</FirstConversationContext.Provider>
        </UnreadPeopleContext.Provider>
      </section>
    </div>
  );
}
