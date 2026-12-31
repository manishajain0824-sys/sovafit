// The client's group chats for every screen: the list, the unread total on Today's chat bubble, and one outbox for
// messages still on their way. No Realtime here (only an open thread subscribes): the list is read again on screen
// focus, when the app returns and when a push arrives.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { randomUUID } from 'expo-crypto';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { createLoadGate, RELOAD_GAP_MS } from './backoff';
import { unreadGroupTotal } from '@caltracker/shared';
import { toGroupMessage, type GroupMessage } from './group-logic';
import { loadGroups, sendGroupEntry, type GroupSummary } from './groups-api';
import { createOutbox, type Outbox, type OutboxEntry } from './outbox';
import { deletePhotoFiles, persistPhoto } from './outbox-files';
import { onPushReceived } from './push';
import { sendAsOutbox } from './send-as';
import { useSession } from './session';
import type { Draft } from './use-messages';

type Sent = (groupId: string, message: GroupMessage) => void;

type GroupsState = {
  me: string;
  /** Null until first read. */
  groups: GroupSummary[] | null;
  failed: boolean;
  unread: number;
  refresh: () => Promise<void>;
  /** Messages still on their way, for every group (`conversationId` is the group). */
  entries: OutboxEntry[];
  send: (groupId: string, draft: Draft) => void;
  retry: (clientMsgId: string) => void;
  remove: (clientMsgId: string) => void;
  /** The open thread hears its own messages as they reach the server. */
  onSent: (listener: Sent) => () => void;
};

const GroupsContext = createContext<GroupsState | null>(null);

export function GroupsProvider({ children }: { children: ReactNode }) {
  const { session, workspace } = useSession();
  const me = session?.user.id ?? null;
  const workspaceId = workspace?.workspaceId ?? null;
  return me && workspaceId ? (
    <Loaded key={`${me}:${workspaceId}`} me={me} workspaceId={workspaceId}>
      {children}
    </Loaded>
  ) : (
    <GroupsContext.Provider value={null}>{children}</GroupsContext.Provider>
  );
}

function Loaded({ me, workspaceId, children }: { me: string; workspaceId: string; children: ReactNode }) {
  const [groups, setGroups] = useState<GroupSummary[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [entries, setEntries] = useState<OutboxEntry[]>([]);
  const boxRef = useRef<Outbox | null>(null);
  const listeners = useRef(new Set<Sent>());
  const latest = useRef(0);
  // Coming back to the app again and again must not re-read the list each time (and not at all while it is failing).
  const gate = useRef(createLoadGate({ minGapMs: RELOAD_GAP_MS })).current;

  const refresh = useCallback(async () => {
    const run = ++latest.current;
    gate.started();
    try {
      const rows = await loadGroups(workspaceId, me);
      gate.succeeded();
      if (run !== latest.current) return;
      setGroups(rows);
      setFailed(false);
    } catch {
      gate.failed();
      if (run === latest.current) setFailed(true);
    }
  }, [workspaceId, gate, me]);

  useEffect(() => {
    const box = createOutbox({
      storage: AsyncStorage,
      // Its own key under the messageOutbox prefix, so Sign out counts and forgets it like the 1:1 queue.
      userId: `${me}.groups`,
      send: sendAsOutbox(me, async (entry, writerHere) => {
        const row = await sendGroupEntry(entry, workspaceId, me, writerHere);
        for (const l of listeners.current) l(entry.conversationId, toGroupMessage(row));
      }),
      onChange: setEntries,
      onSent: (entry) => deletePhotoFiles(entry.photos),
      onRemoved: (entry) => deletePhotoFiles(entry.photos),
    });
    boxRef.current = box;
    void box.load().then(() => box.flush());
    return () => {
      box.stop();
      boxRef.current = null;
    };
  }, [me, workspaceId]);

  useEffect(() => {
    void refresh();
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      void boxRef.current?.flush();
      if (gate.allow()) void refresh();
    });
    const offPush = onPushReceived(() => void refresh());
    return () => {
      sub.remove();
      offPush();
    };
  }, [refresh, gate]);

  const send = useCallback((groupId: string, draft: Draft) => {
    const box = boxRef.current;
    if (!box) return;
    const clientMsgId = randomUUID();
    const createdAt = new Date().toISOString();
    void (async () => {
      let photos = draft.photos;
      try {
        photos = await Promise.all(draft.photos.map(persistPhoto));
      } catch {
        // keep the cache copies: better than not sending
      }
      await box.enqueue({ clientMsgId, conversationId: groupId, body: draft.body.trim(), createdAt, photos, state: 'sending', ...(draft.replyToId ? { replyToId: draft.replyToId } : null) });
      await box.flush();
    })();
  }, []);
  const retry = useCallback((id: string) => void boxRef.current?.retry(id), []);
  const remove = useCallback((id: string) => void boxRef.current?.remove(id), []);
  const onSent = useCallback((listener: Sent) => {
    listeners.current.add(listener);
    return () => {
      listeners.current.delete(listener);
    };
  }, []);

  const value = useMemo<GroupsState>(
    () => ({ me, groups, failed, unread: unreadGroupTotal(groups ?? []), refresh, entries, send, retry, remove, onSent }),
    [me, groups, failed, refresh, entries, send, retry, remove, onSent],
  );
  return <GroupsContext.Provider value={value}>{children}</GroupsContext.Provider>;
}

/** Null while there is no coach. */
export function useGroups(): GroupsState | null {
  return useContext(GroupsContext);
}

/** Unread group messages, for the chat badge (0 when unknown). */
export function useGroupUnreadCount(): number {
  return useContext(GroupsContext)?.unread ?? 0;
}
