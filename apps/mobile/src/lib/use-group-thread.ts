// One open group thread. A coach removing a message sends members no Realtime event (the row just turns invisible),
// so the latest page is read again, and replaces what is shown, on focus, on return to the app and on pull-to-refresh.
// An edit, a sender's own delete and every reaction do arrive live (chat actions, display only: plan chat-actions §6).
import { useFocusEffect } from './use-focus-effect';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { mergeFresh, type QuoteChange, type ReactionKey } from '@caltracker/shared';
import { deleteOwnMessage, editMessage, setReaction } from './chat-actions';
import { applyChanged, isNewLostSet, replaceThread, toGroupMessage, type GroupMessage, type GroupMessageRow, type GroupReactionRow } from './group-logic';
import { loadAround, loadNewer as readNewer } from './chat-search-api';
import { GROUP_COLUMNS, GROUP_PAGE_SIZE, loadGroup, loadGroupMessage, loadGroupMessages, loadGroupReactions, markGroupRead, type GroupInfo } from './groups-api';
import { shouldMarkRead } from './read-rules';
import { subscribeChanges } from './realtime';
import { useGroups } from './use-groups';
import { useThreadReactions } from './use-thread-reactions';

export function useGroupThread(groupId: string) {
  const groups = useGroups();
  const me = groups?.me ?? null;
  const onSent = groups?.onSent;
  const refreshList = groups?.refresh;
  /** 'gone': I was removed, or left. */
  const [status, setStatus] = useState<'loading' | 'ready' | 'offline' | 'gone'>('loading');
  const [info, setInfo] = useState<GroupInfo | null>(null);
  const [messages, setMessages] = useState<GroupMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  // Opened at one message (search, "Show in chat"): the messages around it, not the latest. `anchor` is that message
  // while newer ones are still to come ("Show newer messages"); every fresh read then reads around it again.
  const [hasNewer, setHasNewer] = useState(false);
  const anchor = useRef<string | null>(null);
  /** Where the last jump landed: the screen scrolls there, or says the message is gone. */
  const [landed, setLanded] = useState<{ id: string; found: boolean; n: number } | null>(null);
  const landing = useRef<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [viewing, setViewing] = useState(false);
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  const run = useRef(0);
  const { reactions, react, reactMine, dropReactionsOf, readReactions } = useThreadReactions(loadGroupReactions);
  // What Realtime or a send brought while a read is on its way: new messages and changed ones.
  const arrived = useRef<GroupMessage[]>([]);
  const changed = useRef<GroupMessage[]>([]);

  const add = useCallback((message: GroupMessage) => {
    arrived.current.push(message);
    // Away from the latest: a new message would sit below a gap. It waits for the last page of "Show newer messages".
    if (anchor.current !== null) return;
    setMessages((prev) => mergeFresh(prev, [message]));
  }, []);

  // The messages held, readable outside a render (my own edit or delete needs the one it changed).
  const heldNow = useRef<GroupMessage[]>([]);
  useEffect(() => {
    heldNow.current = messages;
  });

  // Edits and deletes of messages not held: a quote of one must be read again.
  const [offPage, setOffPage] = useState(0);
  const [quoteChanges, setQuoteChanges] = useState<QuoteChange[]>([]);
  const staleQuote = useCallback((change: QuoteChange) => {
    setOffPage((n) => n + 1);
    setQuoteChanges((prev) => [...prev, change]);
  }, []);

  const change = useCallback((message: GroupMessage) => {
    if (!heldNow.current.some((m) => m.id === message.id)) staleQuote({ id: message.id, deleted: message.removed === true });
    // Kept until the next fresh read: an earlier page that arrives later must not undo it (see loadEarlier).
    changed.current.push(message);
    setMessages((prev) => applyChanged(prev, message));
  }, [staleQuote]);

  /** After I block someone: their messages, photos and quotes go at once, whether or not the next read works. */
  const dropMessagesOf = useCallback(
    (senderId: string) => {
      const others = (m: GroupMessage) => m.senderId !== senderId;
      arrived.current = arrived.current.filter(others);
      changed.current = changed.current.filter(others);
      setMessages((prev) => prev.filter(others));
      staleQuote({ senderId });
    },
    [staleQuote],
  );

  const refetch = useCallback(async () => {
    if (!me) return;
    const mine = ++run.current;
    arrived.current = [];
    changed.current = [];
    try {
      const group = await loadGroup(groupId, me);
      const at = anchor.current;
      const around = group && at !== null ? await loadAround<GroupMessageRow>({ kind: 'group', id: groupId }, at, GROUP_COLUMNS) : null;
      const rows = !group ? [] : around ? around.rows : await loadGroupMessages(groupId);
      if (mine !== run.current) return;
      // Deleted, or out of reach since: back to the latest.
      if (!around || !around.newerMore) anchor.current = null;
      setHasNewer(around?.newerMore ?? false);
      // Said by whichever read finishes for the jump: a focus read started just after it replaces it.
      if (landing.current !== null && landing.current === at) {
        landing.current = null;
        setLanded((prev) => ({ id: at, found: around !== null, n: (prev?.n ?? 0) + 1 }));
      }
      if (!group) {
        setMessages([]);
        setStatus('gone');
        void refreshList?.();
        return;
      }
      setInfo(group);
      // Still below a gap: of what arrived, only the messages just read are put back.
      const read = new Set(rows.map((r) => r.id));
      const back = around?.newerMore ? arrived.current.filter((m) => read.has(m.id)) : arrived.current;
      setMessages(replaceThread(rows.map(toGroupMessage), back, changed.current));
      setHasMore(around ? around.olderMore : rows.length >= GROUP_PAGE_SIZE);
      setStatus('ready');
      void readReactions(rows.map((r) => r.id), () => mine === run.current);
    } catch {
      if (mine === run.current) setStatus((s) => (s === 'loading' ? 'offline' : s));
    }
  }, [groupId, me, refreshList, readReactions]);

  /** Opens the thread at one message: the messages around it (it is read even when held, so the place is exact). */
  const jumpTo = useCallback(
    (messageId: string) => {
      anchor.current = messageId;
      landing.current = messageId;
      return refetch();
    },
    [refetch],
  );

  useFocusEffect(
    useCallback(() => {
      setViewing(true);
      void refetch();
      return () => setViewing(false);
    }, [refetch]),
  );

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      setAppActive(s === 'active');
      if (s === 'active') void refetch();
    });
    return () => sub.remove();
  }, [refetch]);

  // Live messages, their edits and deletes, and reactions, only while the thread is on screen.
  useEffect(() => {
    if (!viewing) return;
    const filter = `group_id=eq.${groupId}`;
    return subscribeChanges(
      `group-${groupId}`,
      [
        { table: 'group_messages', filter, events: ['INSERT', 'UPDATE'] },
        { table: 'group_message_reactions', filter, events: ['INSERT', 'UPDATE'] },
      ],
      {
        onChange: (table, row, event) => {
          if (table === 'group_message_reactions') {
            if (typeof row.message_id === 'string' && typeof row.user_id === 'string') react(row as unknown as GroupReactionRow);
          } else if (typeof row.id === 'string') {
            const message = toGroupMessage(row as unknown as GroupMessageRow);
            if (event === 'UPDATE') change(message);
            else add(message);
          }
        },
        onReady: () => void refetch(),
      },
    );
  }, [groupId, viewing, add, change, react, refetch]);

  useEffect(
    () =>
      onSent?.((id, message) => {
        if (id !== groupId) return;
        // My own message, sent while away from the latest: go back to the latest, where it is.
        if (anchor.current !== null) {
          anchor.current = null;
          void refetch();
        } else add(message);
      }),
    [onSent, groupId, add, refetch],
  );

  const latestOther = messages.reduce<string | null>(
    (best, m) => (m.senderId !== me && (best === null || Date.parse(m.createdAt) > Date.parse(best)) ? m.createdAt : best),
    null,
  );
  const lastReadAt = info?.lastReadAt ?? null;
  const marking = useRef(false);
  useEffect(() => {
    // Not while a jump loads or newer messages are still to come: the server marks everything up to now as read.
    if (marking.current || latestOther === null || anchor.current !== null) return;
    if (!shouldMarkRead({ viewing, appActive, conversationId: groupId, latestFromCoach: latestOther, myReadAt: lastReadAt })) return;
    marking.current = true;
    markGroupRead(groupId)
      .then(() => {
        setInfo((prev) => (prev ? { ...prev, lastReadAt: latestOther } : prev));
        void refreshList?.();
      })
      .catch(() => undefined)
      .finally(() => {
        marking.current = false;
      });
  }, [groupId, viewing, appActive, latestOther, lastReadAt, hasNewer, landed, refreshList]);

  const refresh = useCallback(() => {
    setRefreshing(true);
    void refetch().finally(() => setRefreshing(false));
  }, [refetch]);

  const loadEarlier = useCallback(async () => {
    const oldest = messages[0];
    if (!oldest) return;
    const mine = run.current;
    const rows = await loadGroupMessages(groupId, oldest.createdAt);
    // The thread was read again meanwhile (I blocked someone, or was removed from the group): this page was asked
    // for before that, so it may hold what must no longer be shown. Dropped whole; "Show earlier" asks again.
    if (mine !== run.current) return;
    // A page is as old as its request: an edit or delete that arrived live meanwhile, for a message that was not on
    // screen yet, is put back on top so the page cannot undo it.
    setMessages((prev) => changed.current.reduce(applyChanged, mergeFresh(prev, rows.map(toGroupMessage))));
    if (rows.length < GROUP_PAGE_SIZE) setHasMore(false);
    void readReactions(rows.map((r) => r.id), () => mine === run.current);
  }, [groupId, messages, readReactions]);

  /** "Show newer messages": the next page after the newest held; the last page ends the away state. */
  const loadNewer = useCallback(async () => {
    const newest = messages[messages.length - 1];
    if (!newest || anchor.current === null) return;
    const mine = run.current;
    const before = new Set(arrived.current);
    const page = await readNewer<GroupMessageRow>({ kind: 'group', id: groupId }, newest.createdAt, GROUP_COLUMNS);
    if (mine !== run.current) return;
    // What arrived while the last page was on its way is newer than the page.
    const late = page.more ? [] : arrived.current.filter((m) => !before.has(m));
    setMessages((prev) => changed.current.reduce(applyChanged, mergeFresh(prev, [...page.rows.map(toGroupMessage), ...late])));
    if (!page.more) {
      anchor.current = null;
      setHasNewer(false);
    }
    void readReactions(page.rows.map((r) => r.id), () => mine === run.current);
  }, [groupId, messages, readReactions]);

  /**
   * A photo that can't be signed: its message may have been removed, so read again (that drops it). Once per set of
   * paths: a file that is simply missing comes back with the same paths, and its message keeps its text.
   */
  const seenLost = useRef(new Set<string>());
  const lostPhotos = useCallback(
    (paths: string[]) => {
      if (isNewLostSet(seenLost.current, paths)) void refetch();
    },
    [refetch],
  );

  // My own actions from the press and hold menu (chat actions PR 9). Nothing is kept to send later.
  const reactTo = useCallback(
    (messageId: string, reaction: ReactionKey | null) => (me ? reactMine(messageId, me, reaction, () => setReaction('group', messageId, reaction)) : Promise.resolve()),
    [me, reactMine],
  );
  /** After my edit or delete worked: the stored row, or the same change made here when it can't be read just now. */
  const showStored = useCallback(
    async (messageId: string, here: (m: GroupMessage) => GroupMessage) => {
      const stored = await loadGroupMessage(messageId).catch(() => null);
      if (stored) return change(toGroupMessage(stored));
      const held = heldNow.current.find((m) => m.id === messageId);
      if (held) change(here(held));
    },
    [change],
  );
  const editOwn = useCallback(
    async (messageId: string, body: string) => {
      await editMessage('group', messageId, body);
      const at = new Date().toISOString();
      await showStored(messageId, (m) => ({ ...m, body: body.trim(), editedAt: at }));
    },
    [showStored],
  );
  const deleteOwn = useCallback(
    async (messageId: string) => {
      await deleteOwnMessage('group', messageId);
      const at = new Date().toISOString();
      await showStored(messageId, (m) => ({ ...m, body: '', imagePaths: [], removed: true, deletedAt: at, deleted: 'sender' }));
    },
    [showStored],
  );
  /** After an admin removed someone else's message: it reads "Message removed" (as for a coach). */
  const markRemoved = useCallback(
    (messageId: string) => {
      const at = new Date().toISOString();
      return showStored(messageId, (m) => ({ ...m, body: '', imagePaths: [], removed: true, deletedAt: at, deleted: 'coach' }));
    },
    [showStored],
  );

  return { status, info, messages, offPage, quoteChanges, reactions, dropReactionsOf, dropMessagesOf, hasMore, hasNewer, landed, jumpTo, loadNewer, refreshing, refresh, loadEarlier, lostPhotos, reactTo, editOwn, deleteOwn, markRemoved };
}
