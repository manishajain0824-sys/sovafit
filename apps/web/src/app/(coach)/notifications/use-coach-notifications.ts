'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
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

/** Just the number (same shape as useUnreadTotal). */
export function useCoachNotificationCount(userId: string, workspaceId: string, initial: number): number {
  return useCoachNotifications(userId, workspaceId, initial).count;
}

/**
 * The bell's state, shared by every bell on the page (sidebar, rail, phone page headers); provided by
 * NotificationProvider (bell.tsx) in CoachChrome.
 */
export type NotificationState = { userId: string; workspaceId: string; count: number; refetch: () => void };
export const NotificationContext = createContext<NotificationState | null>(null);
export const useNotificationState = () => useContext(NotificationContext);
