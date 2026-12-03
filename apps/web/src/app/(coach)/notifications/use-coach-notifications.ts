'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { usePageRefresh } from '@/lib/page-refresh';
import { useBrowserSupabase, useChanges, useOnWake } from '../messages/use-realtime';
import { loadNotificationCount } from '@/lib/coach-notifications';

/**
 * The coach's unread notification count, kept right like the unread messages total (useUnreadTotal): it starts from
 * the server's count, then Realtime (a new line, a line marked read, here or in another tab) and a refetch whenever the
 * window wakes up. `refetch` lets the bell ask straight after marking lines read.
 */
export function useCoachNotifications(userId: string, workspaceId: string, initial: number): { count: number; refetch: () => void } {
  const supabase = useBrowserSupabase();
  const [count, setCount] = useState(initial);
  const [seenInitial, setSeenInitial] = useState(initial);
  if (seenInitial !== initial) {
    setSeenInitial(initial);
    setCount(initial);
  }
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const refetch = useCallback(() => {
    loadNotificationCount(supabase, userId, workspaceId).then(setCount, () => {
      // Keep the last number; the next event or focus tries again.
    });
  }, [supabase, userId, workspaceId]);
  const soon = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(refetch, 150);
  }, [refetch]);
  useEffect(() => () => clearTimeout(timer.current), []);

  useChanges(supabase, 'nav-notifications', [{ table: 'coach_notifications', filter: `recipient_id=eq.${userId}` }], {
    onChange: soon,
    onReady: refetch,
  });
  useOnWake(refetch);
  return { count, refetch: soon };
}

/**
 * The bell's state, shared by every bell on the page (sidebar, rail, phone page headers); provided by
 * NotificationProvider (bell.tsx) in CoachChrome.
 */
export type NotificationState = { userId: string; workspaceId: string; count: number; refetch: () => void };
export const NotificationContext = createContext<NotificationState | null>(null);
export const useNotificationState = () => useContext(NotificationContext);

/**
 * Whether a page showing "New value" marks should read its data again: the unread count went down since it last looked
 * (Mark all read, a line opened, another tab), or the page came back from the browser's cache (Back) with marks while
 * nothing is unread any more. `previous` is null on the first look.
 */
export function marksAreStale(previous: number | null, count: number, showsMarks: boolean): boolean {
  if (!showsMarks) return false;
  return previous === null ? count === 0 : count < previous;
}

/**
 * Keeps a page's "New value" marks in step with the bell: when lines are read (the count goes down), the page's data is
 * read again at once (router.refresh() on a server-rendered page), so the marks go without a reload.
 */
export function useRefreshWhenNotificationsRead(showsMarks: boolean): void {
  const state = useNotificationState();
  const refresh = usePageRefresh();
  const count = state?.count ?? null;
  const previous = useRef<number | null>(null);
  useEffect(() => {
    if (count === null) return;
    const stale = marksAreStale(previous.current, count, showsMarks);
    previous.current = count;
    if (stale) refresh();
  }, [count, showsMarks, refresh]);
}
