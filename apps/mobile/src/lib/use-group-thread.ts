// One open group thread. A coach removing a message sends members no Realtime event (the row just turns invisible),
// so the latest page is read again, and replaces what is shown, on focus, on return to the app and on pull-to-refresh.
import { useFocusEffect } from './use-focus-effect';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { mergeById } from '@caltracker/shared';
import { isNewLostSet, replaceThread, toGroupMessage, type GroupMessage, type GroupMessageRow } from './group-logic';
import { GROUP_PAGE_SIZE, loadGroup, loadGroupMessages, markGroupRead, type GroupInfo } from './groups-api';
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
  const arrived = useRef<GroupMessage[]>([]);

  const add = useCallback((message: GroupMessage) => {
    arrived.current.push(message);
    setMessages((prev) => mergeById(prev, [message]));
  }, []);

  const refetch = useCallback(async () => {
    if (!me) return;
    const mine = ++run.current;
    arrived.current = [];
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
      setMessages(replaceThread(rows.map(toGroupMessage), arrived.current));
      setHasMore(rows.length >= GROUP_PAGE_SIZE);
      setStatus('ready');
    } catch {
      if (mine === run.current) setStatus((s) => (s === 'loading' ? 'offline' : s));
    }
  }, [groupId, me, refreshList]);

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

  // Live messages, only while the thread is on screen.
  useEffect(() => {
    if (!viewing) return;
    return subscribeChanges(`group-${groupId}`, [{ table: 'group_messages', filter: `group_id=eq.${groupId}`, events: ['INSERT'] }], {
      onChange: (_table, row) => {
        if (typeof row.id === 'string') add(toGroupMessage(row as unknown as GroupMessageRow));
      },
      onReady: () => void refetch(),
    });
  }, [groupId, viewing, add, refetch]);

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
    const rows = await loadGroupMessages(groupId, oldest.createdAt);
    setMessages((prev) => mergeById(prev, rows.map(toGroupMessage)));
    if (rows.length < GROUP_PAGE_SIZE) setHasMore(false);
  }, [groupId, messages]);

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

  return { status, info, messages, hasMore, refreshing, refresh, loadEarlier, lostPhotos };
}
