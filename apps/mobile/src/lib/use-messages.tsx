// The client's chat with their coach, for every screen: the Coach tab's thread and the unread badge on its icon.
//
// The server is the truth for sent messages; the on-device outbox (outbox.ts) is the truth for messages still on
// their way. Both are merged for display (mergeOutbox). Realtime pushes new messages and read marks while the app is
// open (no lock-screen push yet: that needs the paid Apple account). Whatever Realtime misses while the app was
// asleep is fetched again on joining the channel and on returning to the foreground.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { randomUUID } from 'expo-crypto';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { mergeOutbox, unreadCount, type OutboxItem, type ReactionKey, type QuoteChange } from '@caltracker/shared';
import { deleteOwnMessage, editMessage, setReaction } from './chat-actions';
import { seenCoachMessageId, type CoachMessage } from './coach-chat-logic';

export type { CoachMessage };
import type { ReactionsByMessage } from './group-logic';
import {
  loadMessage,
  markRead as serverMarkRead,
  openConversation,
  sendEntry,
  subscribeChanges,
  toMessage,
  type MessageRowLite,
} from './messages-api';
import { createOutbox, type Outbox, type OutboxEntry, type OutboxPhoto } from './outbox';
import { deletePhotoFiles, persistPhoto, photoUri } from './outbox-files';
import { shouldMarkRead } from './read-rules';
import { useSession } from './session';
import { backoffDelay, createLoadGate, isServerBusy, RELOAD_GAP_MS } from './backoff';
import { sendAsOutbox } from './send-as';
import { createCatchUp } from './shared-read';
import { useCoachReactions } from './use-coach-reactions';
import { useCoachThread } from './use-coach-thread';

export type ThreadItem = CoachMessage | OutboxItem;
export type Draft = { body: string; photos: OutboxPhoto[]; replyToId?: string | undefined };

type MessagesState = {
  /** 'offline' when the thread could not be read; messages written meanwhile still wait in the outbox. */
  status: 'loading' | 'ready' | 'offline';
  /** With status 'offline': the server answered slowly (504, timeout) rather than being out of reach. */
  busy: boolean;
  conversationId: string | null;
  me: string | null;
  items: ThreadItem[];
  /** Each message's reactions. Read and heard only while the chat is on screen. */
  reactions: ReactionsByMessage;
  /** My own actions from the press and hold menu (chat actions PR 9); each throws a ChatActionError when it fails. */
  reactTo: (messageId: string, reaction: ReactionKey | null) => Promise<void>;
  editOwn: (messageId: string, body: string) => Promise<void>;
  deleteOwn: (messageId: string) => Promise<void>;
  /** Local file URIs of the photos of messages still on their way, by client_msg_id. */
  localPhotos: Record<string, string[]>;
  failedError: Record<string, string | undefined>;
  unread: number;
  seenId: string | null;
  hasMore: boolean;
  /** Goes up when a message that isn't held changed (use-coach-thread). */
  offPage: number;
  quoteChanges: readonly QuoteChange[];
  /** Opened at one message (search, "Show in chat"): newer messages are still to come. */
  hasNewer: boolean;
  /** Opens the chat at one message; false when it is deleted or out of reach (the latest are shown then). */
  jumpTo: (messageId: string) => Promise<boolean>;
  /** "Show newer messages". Throws when it fails. */
  loadNewer: () => Promise<void>;
  send: (draft: Draft) => void;
  retry: (clientMsgId: string) => void;
  /** Deletes a failed message (it will never be sent). */
  remove: (clientMsgId: string) => void;
  reload: () => void;
  loadEarlier: () => Promise<void>;
  /** The Coach tab reports whether it is on screen; the thread is marked read only while it is. */
  setViewing: (viewing: boolean) => void;
};

const MessagesContext = createContext<MessagesState | null>(null);
const conversationKey = (userId: string) => `caltracker.conversation.${userId}`;

export function MessagesProvider({ children }: { children: ReactNode }) {
  const { session, workspace } = useSession();
  const me = session?.user.id ?? null;
  const workspaceId = workspace?.workspaceId ?? null;
  return me && workspaceId ? (
    <Loaded key={`${me}:${workspaceId}`} me={me} workspaceId={workspaceId}>
      {children}
    </Loaded>
  ) : (
    <MessagesContext.Provider value={null}>{children}</MessagesContext.Provider>
  );
}

function Loaded({ me, workspaceId, children }: { me: string; workspaceId: string; children: ReactNode }) {
  const [status, setStatus] = useState<MessagesState['status']>('loading');
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [entries, setEntries] = useState<OutboxEntry[]>([]);
  const [viewing, setViewing] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  const convRef = useRef<string | null>(null);
  const boxRef = useRef<Outbox | null>(null);
  const markingRef = useRef(false);
  // A channel join while a read is running: one catch-up read follows that read (see createCatchUp).
  const catchUp = useRef(createCatchUp()).current;
  // Back in the app again and again, or a failing server: at most one automatic catch-up per RELOAD_GAP_MS, then backoff.
  const gate = useRef(createLoadGate({ minGapMs: RELOAD_GAP_MS })).current;
  const [busy, setBusy] = useState(false);
  const busyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busyRetried = useRef(false);
  useEffect(
    () => () => {
      if (busyTimer.current) clearTimeout(busyTimer.current);
    },
    [],
  );

  // The messages held, with both read marks (use-coach-thread): a fresh read replaces them, so a missed edit or delete
  // still arrives, and of two copies of one message the newer edit or delete stays.
  const { messages, offPage, quoteChanges, hasMore, hasNewer, awayFromLatest, myReadAt, theirReadAt, live, heardRead, readAgain, loadEarlier: readEarlier, jumpTo: readAround, leaveAway, loadNewer: readNewer } = useCoachThread(me);

  // Reactions: read and heard only while the chat is on screen (use-coach-reactions).
  const { reactions, reactMine, syncReactions } = useCoachReactions(conversationId, viewing, messages);

  // My own actions from the press and hold menu. Nothing is kept to send later (rule J).
  const reactTo = useCallback(
    (messageId: string, reaction: ReactionKey | null) => reactMine(messageId, me, reaction, () => setReaction('private', messageId, reaction)),
    [me, reactMine],
  );
  const heldNow = useRef(messages);
  useEffect(() => {
    heldNow.current = messages;
  });
  /** After my edit or delete worked: the stored row, or the same change made here when it can't be read just now. */
  const showStored = useCallback(
    async (messageId: string, here: (m: CoachMessage) => CoachMessage) => {
      const stored = await loadMessage(messageId).catch(() => null);
      if (stored) return live(toMessage(stored));
      const held = heldNow.current.find((m) => m.id === messageId);
      if (held) live(here(held));
    },
    [live],
  );
  const editOwn = useCallback(
    async (messageId: string, body: string) => {
      await editMessage('private', messageId, body);
      const at = new Date().toISOString();
      await showStored(messageId, (m) => ({ ...m, body: body.trim(), editedAt: at }));
    },
    [showStored],
  );
  const deleteOwn = useCallback(
    async (messageId: string) => {
      await deleteOwnMessage('private', messageId);
      const at = new Date().toISOString();
      await showStored(messageId, (m) => ({ ...m, body: '', imagePaths: [], removed: true, deletedAt: at, deleted: 'sender' }));
    },
    [showStored],
  );

  // The outbox belongs to this user for as long as the provider lives.
  useEffect(() => {
    const box = createOutbox({
      storage: AsyncStorage,
      userId: me,
      send: sendAsOutbox(me, async (entry, writerHere) => {
        const row = await sendEntry(entry, workspaceId, writerHere);
        live(toMessage(row));
      }),
      onChange: setEntries,
      // The queued photo files go once the message is on the server or the person deleted it.
      onSent: (entry) => deletePhotoFiles(entry.photos),
      onRemoved: (entry) => deletePhotoFiles(entry.photos),
    });
    boxRef.current = box;
    void box.load().then(() => box.flush());
    return () => {
      box.stop();
      boxRef.current = null;
    };
  }, [me, workspaceId, live]);

  /** Reads the thread again (as far back as it is held) and both read marks. Never throws. */
  const refetch = useCallback(async (id: string): Promise<boolean> => {
    catchUp.started();
    gate.started();
    try {
      syncReactions(await readAgain(id));
      setStatus('ready');
      gate.succeeded();
      setBusy(false);
      busyRetried.current = false;
      // A join arrived while this ran: it asked the server before the join, so it reads once more.
      if (catchUp.ended()) void refetch(id);
      return true;
    } catch (e) {
      gate.failed();
      const slow = isServerBusy(e);
      setBusy(slow);
      if (slow && !busyRetried.current) {
        // One delayed retry (never a loop); a second failure waits for the person or the next foreground.
        busyRetried.current = true;
        if (busyTimer.current) clearTimeout(busyTimer.current);
        busyTimer.current = setTimeout(() => void refetch(id), backoffDelay(0));
      }
      // A join that arrived while this ran gets its read now, once (nothing is owed after it: no loop).
      if (catchUp.ended()) void refetch(id);
      return false;
    }
  }, [catchUp, gate, readAgain, syncReactions]);

  // Find the conversation, then the thread.
  useEffect(() => {
    let alive = true;
    void (async () => {
      let id: string | null;
      try {
        id = await openConversation();
        if (id) await AsyncStorage.setItem(conversationKey(me), id).catch(() => undefined);
      } catch {
        // No signal: use the id saved on the phone so a message can still be written.
        id = await AsyncStorage.getItem(conversationKey(me)).catch(() => null);
      }
      if (!alive) return;
      convRef.current = id;
      setConversationId(id);
      if (!id) {
        setStatus('offline');
        return;
      }
      const ok = await refetch(id);
      if (alive && !ok) setStatus('offline');
    })();
    return () => {
      alive = false;
    };
  }, [me, attempt, refetch]);

  // Live updates. A fresh topic per join (see subscribeChanges).
  useEffect(() => {
    if (!conversationId) return;
    return subscribeChanges(
      `thread-${conversationId}`,
      [
        { table: 'messages', filter: `conversation_id=eq.${conversationId}` },
        { table: 'conversation_reads', filter: `conversation_id=eq.${conversationId}` },
      ],
      {
        onChange: (table, row) => {
          if (table === 'messages' && typeof row.id === 'string') {
            live(toMessage(row as unknown as MessageRowLite));
          } else if (table === 'conversation_reads' && typeof row.last_read_at === 'string') {
            if (typeof row.user_id === 'string') heardRead(row.user_id, row.last_read_at);
          }
        },
        // Joined (or rejoined after a drop): catch up on what was missed and send what is waiting.
        onReady: () => {
          // Never skipped: a read that began before the join cannot hold what changed in between. While one is
          // running, one catch-up follows it; otherwise read now.
          if (catchUp.joined() && gate.allow({ afterFailureOnly: true })) void refetch(conversationId);
          void boxRef.current?.flush();
        },
      },
    );
  }, [conversationId, live, heardRead, refetch, gate, catchUp]);

  // Back in the app: catch up and send what is waiting.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      setAppActive(state === 'active');
      if (state !== 'active') return;
      void boxRef.current?.flush();
      if (convRef.current && gate.allow()) void refetch(convRef.current);
    });
    return () => sub.remove();
  }, [refetch, gate]);

  const latestFromCoach = useMemo(() => {
    let best: string | null = null;
    for (const m of messages) if (m.senderId !== me && (best === null || Date.parse(m.createdAt) > Date.parse(best))) best = m.createdAt;
    return best;
  }, [messages, me]);

  // Mark read only while the Coach tab is on screen AND the app is in the foreground (never from a locked phone).
  useEffect(() => {
    // Not while a jump loads or newer messages are still to come: the server marks everything up to now as read.
    if (markingRef.current || awayFromLatest) return;
    if (!shouldMarkRead({ viewing, appActive, conversationId, latestFromCoach, myReadAt }) || !conversationId || latestFromCoach === null) return;
    markingRef.current = true;
    serverMarkRead(conversationId)
      .then(() => heardRead(me, latestFromCoach))
      .catch(() => undefined)
      .finally(() => {
        markingRef.current = false;
      });
  }, [viewing, appActive, conversationId, latestFromCoach, myReadAt, me, heardRead, awayFromLatest]);

  const send = useCallback(
    (draft: Draft) => {
      const id = convRef.current;
      const box = boxRef.current;
      if (!id || !box) return;
      // Sent while away from the latest (opened at a search result): back to the latest, where it will be.
      void leaveAway(id).then(syncReactions, () => undefined);
      const clientMsgId = randomUUID();
      const createdAt = new Date().toISOString();
      void (async () => {
        // Move the photos out of the cache so they survive until there is signal.
        let queued = draft.photos;
        try {
          queued = await Promise.all(draft.photos.map(persistPhoto));
        } catch {
          // keep the cache copies: better than not sending
        }
        await box.enqueue({
          clientMsgId,
          conversationId: id,
          body: draft.body.trim(),
          createdAt,
          photos: queued,
          state: 'sending',
          ...(draft.replyToId ? { replyToId: draft.replyToId } : null),
        });
        await box.flush();
      })();
    },
    [leaveAway, syncReactions],
  );
  const retry = useCallback((clientMsgId: string) => void boxRef.current?.retry(clientMsgId), []);
  const remove = useCallback((clientMsgId: string) => void boxRef.current?.remove(clientMsgId), []);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  const loadEarlier = useCallback(async () => {
    const id = convRef.current;
    if (!id) return;
    const ids = await readEarlier(id);
    if (ids.length > 0) syncReactions(ids);
  }, [readEarlier, syncReactions]);

  const jumpTo = useCallback(
    async (messageId: string) => {
      const id = convRef.current;
      if (!id) return false;
      const read = await readAround(id, messageId);
      if (read.ids.length > 0) syncReactions(read.ids);
      return read.found;
    },
    [readAround, syncReactions],
  );
  const loadNewer = useCallback(async () => {
    const id = convRef.current;
    if (!id) return;
    const ids = await readNewer(id);
    if (ids.length > 0) syncReactions(ids);
  }, [readNewer, syncReactions]);
  // Off the chat screen the newest messages are held again: the badges count from them.
  const viewingChanged = useCallback(
    (on: boolean) => {
      setViewing(on);
      if (!on && convRef.current) void leaveAway(convRef.current).then(syncReactions, () => undefined);
    },
    [leaveAway, syncReactions],
  );

  const value = useMemo<MessagesState>(() => {
    const outbox: OutboxItem[] = entries.map((e) => ({
      clientMsgId: e.clientMsgId,
      body: e.body,
      imagePaths: e.photos.map((p) => photoUri(p.thumbUri)),
      createdAt: e.createdAt,
      state: e.state,
      ...(e.replyToId ? { replyToId: e.replyToId } : null),
    }));
    return {
      status,
      busy: status === 'offline' && busy,
      conversationId,
      me,
      items: mergeOutbox(messages, outbox),
      reactions,
      reactTo,
      editOwn,
      deleteOwn,
      localPhotos: Object.fromEntries(entries.map((e) => [e.clientMsgId, e.photos.map((p) => photoUri(p.thumbUri))])),
      failedError: Object.fromEntries(entries.map((e) => [e.clientMsgId, e.error])),
      unread: unreadCount(messages, me, myReadAt),
      // Never on a message I deleted: it moves to my last seen message that is still there.
      seenId: seenCoachMessageId(messages, me, theirReadAt),
      hasMore,
      offPage,
      quoteChanges,
      hasNewer,
      jumpTo,
      loadNewer,
      send,
      retry,
      remove,
      reload,
      loadEarlier,
      setViewing: viewingChanged,
    };
  }, [status, busy, conversationId, me, messages, reactions, reactTo, editOwn, deleteOwn, entries, myReadAt, theirReadAt, hasMore, offPage, quoteChanges, hasNewer, jumpTo, loadNewer, send, retry, remove, reload, loadEarlier, viewingChanged]);

  return <MessagesContext.Provider value={value}>{children}</MessagesContext.Provider>;
}

/** Null while there is no coach (the Coach tab does not exist then). */
export function useMessages(): MessagesState | null {
  return useContext(MessagesContext);
}

/** Unread count for the tab badge (0 when unknown). */
export function useUnreadCount(): number {
  return useContext(MessagesContext)?.unread ?? 0;
}
