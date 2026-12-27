// One open group thread. A coach removing a message sends members no Realtime event (the row just turns invisible),
// so the latest page is read again, and replaces what is shown, on focus, on return to the app and on pull-to-refresh.
// An edit, a sender's own delete and every reaction do arrive live (chat actions, display only: plan chat-actions §6).
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { mergeFresh } from '@caltracker/shared';
import {
  applyChanged,
  applyReactionRow,
  isNewLostSet,
  replaceReactions,
  replaceThread,
  toGroupMessage,
  withoutReactionsOf,
  type GroupMessage,
  type GroupMessageRow,
  type GroupReactionRow,
  type ReactionsByMessage,
} from './group-logic';
import { GROUP_PAGE_SIZE, loadGroup, loadGroupMessages, loadGroupReactions, markGroupRead, type GroupInfo } from './groups-api';
import { shouldMarkRead } from './read-rules';
import { subscribeChanges } from './realtime';
import { useGroups } from './use-groups';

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
  const [refreshing, setRefreshing] = useState(false);
  const [viewing, setViewing] = useState(false);
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  const run = useRef(0);
  const [reactions, setReactions] = useState<ReactionsByMessage>({});
  // What Realtime or a send brought while a read is on its way: new messages and changed ones; and the live reaction changes.
  const arrived = useRef<GroupMessage[]>([]);
  const changed = useRef<GroupMessage[]>([]);
  const reacted = useRef<{ n: number; row: GroupReactionRow }[]>([]);
  const reactedCount = useRef(0);

  const add = useCallback((message: GroupMessage) => {
    arrived.current.push(message);
    setMessages((prev) => mergeFresh(prev, [message]));
  }, []);

  const change = useCallback((message: GroupMessage) => {
    // Kept until the next fresh read: an earlier page that arrives later must not undo it (see loadEarlier).
    changed.current.push(message);
    setMessages((prev) => applyChanged(prev, message));
  }, []);

  const react = useCallback((row: GroupReactionRow) => {
    // Numbered, so a read applies only what arrived while it was on its way; the newest 200 are kept.
    reacted.current = [...reacted.current.slice(-199), { n: ++reactedCount.current, row }];
    setReactions((prev) => applyReactionRow(prev, row));
  }, []);

  /** Someone I just blocked: their reactions go at once, whether or not the read that follows works. */
  const dropReactionsOf = useCallback((userId: string) => {
    reacted.current = reacted.current.filter((x) => x.row.user_id !== userId);
    setReactions((prev) => withoutReactionsOf(prev, userId));
  }, []);

  /**
   * Reads the reactions of the messages just read. A failed read keeps the pills as they are. Only the live changes
   * that arrived during this read are put back on top: an earlier one must not bring back what the server no longer
   * returns (the reaction of someone I have blocked since).
   */
  const readReactions = useCallback(async (ids: string[], stillWanted: () => boolean) => {
    if (ids.length === 0) return;
    const since = reactedCount.current;
    const rows = await loadGroupReactions(ids).catch(() => null);
    if (!rows || !stillWanted()) return;
    const during = reacted.current.filter((x) => x.n > since).map((x) => x.row);
    setReactions((prev) => replaceReactions(prev, ids, rows, during));
  }, []);

  const refetch = useCallback(async () => {
    if (!me) return;
    const mine = ++run.current;
    arrived.current = [];
    changed.current = [];
    try {
      const group = await loadGroup(groupId, me);
      const rows = group ? await loadGroupMessages(groupId) : [];
      if (mine !== run.current) return;
      if (!group) {
        setMessages([]);
        setStatus('gone');
        void refreshList?.();
        return;
      }
      setInfo(group);
      setMessages(replaceThread(rows.map(toGroupMessage), arrived.current, changed.current));
      setHasMore(rows.length >= GROUP_PAGE_SIZE);
      setStatus('ready');
      void readReactions(rows.map((r) => r.id), () => mine === run.current);
    } catch {
      if (mine === run.current) setStatus((s) => (s === 'loading' ? 'offline' : s));
    }
  }, [groupId, me, refreshList, readReactions]);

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

  useEffect(() => onSent?.((id, message) => id === groupId && add(message)), [onSent, groupId, add]);

  const latestOther = messages.reduce<string | null>(
    (best, m) => (m.senderId !== me && (best === null || Date.parse(m.createdAt) > Date.parse(best)) ? m.createdAt : best),
    null,
  );
  const lastReadAt = info?.lastReadAt ?? null;
  const marking = useRef(false);
  useEffect(() => {
    if (marking.current || latestOther === null) return;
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
  }, [groupId, viewing, appActive, latestOther, lastReadAt, refreshList]);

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

  return { status, info, messages, reactions, dropReactionsOf, hasMore, refreshing, refresh, loadEarlier, lostPhotos };
}
