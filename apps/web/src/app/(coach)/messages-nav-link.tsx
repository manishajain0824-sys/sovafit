'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { loadUnreadTotal } from './messages/data';
import { GROUP_READ_EVENT } from './messages/model';
import { useBrowserSupabase, useChanges, useOnWake } from './messages/use-realtime';
import { NavLink } from './nav-link';

/**
 * The coach's unread message total. It starts from the server's count and stays right on its own: Realtime events for
 * new messages and for the coach's own reads, and a refetch whenever the window wakes up.
 */
export function useUnreadTotal(userId: string, workspaceId: string, initial: number): number {
  const supabase = useBrowserSupabase();
  const [count, setCount] = useState(initial);
  const [seenInitial, setSeenInitial] = useState(initial);
  if (seenInitial !== initial) {
    setSeenInitial(initial);
    setCount(initial);
  }
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const refetch = useCallback(() => {
    loadUnreadTotal(supabase, workspaceId, userId).then(setCount, () => {
      // Keep the last number; the next event or focus tries again.
    });
  }, [supabase, workspaceId, userId]);
  const soon = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(refetch, 150);
  }, [refetch]);
  useEffect(() => () => clearTimeout(timer.current), []);

  useChanges(
    supabase,
    'nav-unread',
    [
      { table: 'messages', filter: `workspace_id=eq.${workspaceId}` },
      { table: 'conversation_reads', filter: `user_id=eq.${userId}` },
    ],
    { onChange: soon, onReady: refetch },
  );
  useOnWake(refetch);
  // Reading a group chat sends no Realtime event.
  useEffect(() => {
    window.addEventListener(GROUP_READ_EVENT, soon);
    return () => window.removeEventListener(GROUP_READ_EVENT, soon);
  }, [soon]);
  return count;
}

/** The unread total, shared by the Messages item, the phone tab bar and Home's Messages icon (UnreadTotalProvider). */
export const UnreadTotalContext = createContext(0);

/** Keeps the unread total for the whole coach chrome and its page (one Realtime subscription for all of them). */
export function UnreadTotalProvider({ userId, workspaceId, initial, children }: { userId: string; workspaceId: string; initial: number; children: ReactNode }) {
  const unread = useUnreadTotal(userId, workspaceId, initial);
  return <UnreadTotalContext.Provider value={unread}>{children}</UnreadTotalContext.Provider>;
}

/** The Messages menu item with the unread total. `className` hides it from the phone's More sheet (it is a tab there). */
export function MessagesNavLink({ className }: { className?: string | undefined }) {
  const count = useContext(UnreadTotalContext);
  return <NavLink href="/messages" label="Messages" icon="messages" badge={count} className={className} />;
}
