'use client';

import { useEffect, useRef, useState } from 'react';
import { REALTIME_SUBSCRIBE_STATES } from '@supabase/supabase-js';
import { createRefreshScheduler, rejoinDelayMs, type RefreshScheduler } from '@/lib/live-refresh';
import { historySettling } from '@/lib/history-layers';
import { createBrowserSupabase } from '@/lib/supabase/client';
import { usePageRefresh } from '@/lib/page-refresh';

/** Tables the coach's pages listen to (each must be in the supabase_realtime publication, see the migrations). */
export type LiveTable =
  | 'workout_logs'
  | 'awards'
  | 'communities'
  | 'community_posts'
  | 'community_comments'
  | 'community_reactions'
  | 'community_reports'
  | 'client_task_completions'
  | 'client_tasks'
  | 'client_forms';
export type LiveSource = { table: LiveTable; filter: string };

let channelCount = 0;

/**
 * An open dialog anywhere on the page holds refreshes back (see LiveRefresh), and so does one that has just closed
 * until its step back in history has landed (lib/history-layers.ts historySettling).
 */
const dialogOpen = () => document.querySelector('dialog[open]') !== null || historySettling();
/** How often a held-back refresh checks whether the dialog has gone (one removed without closing sends no event). */
const RESUME_CHECK_MS = 1000;

/**
 * Re-renders the current page (router.refresh, so server components load fresh data) shortly after a matching row
 * changes, e.g. `<LiveRefresh on={[{ table: 'workout_logs', filter: `workspace_id=eq.${id}` }]} renderedAt={Date.now()} />`.
 * Supabase Realtime applies the signed-in coach's RLS, so a filter only narrows what they may already see.
 *
 * - The first join always refreshes once (changes between the server render and the join were never sent), so
 *   `renderedAt` is no longer needed; it is accepted and ignored so existing callers keep compiling.
 * - `maxWaitMs`: the longest a steady stream of changes waits for a refresh (2 s by default; busy pages use more).
 *
 * While any dialog is open the refresh waits, and happens once the dialog has closed: a re-render under an open
 * dialog can close a native picker in it (iPhone) or shift what the coach is reading. It also waits for a closed
 * pop-up's step back in history: refreshed before it lands, the page would reload to the pop-up's old address.
 *
 * Renders nothing visible; `data-live` ("connecting", "live" or "offline") lets tests wait until the page is
 * listening. Runs only in the browser: on the server it is just the empty span.
 */
export function LiveRefresh({
  on,
  maxWaitMs,
  onRefresh,
}: {
  on: LiveSource[];
  /** Ignored (kept so callers compile); the first join always refreshes. */
  renderedAt?: number | undefined;
  maxWaitMs?: number | undefined;
  /** Instead of router.refresh(): a page that reads its data in the browser (a coach shell page) reloads it itself. */
  onRefresh?: (() => void) | undefined;
}) {
  // router.refresh(), or a shell page's own reload (lib/page-refresh.tsx).
  const pageRefresh = usePageRefresh();
  const [state, setState] = useState<'connecting' | 'live' | 'offline'>('connecting');
  // Bumped to build a new channel after the old one closed for good.
  const [attempt, setAttempt] = useState(0);
  const failures = useRef(0);
  const scheduler = useRef<RefreshScheduler | null>(null);
  const refreshRef = useRef(onRefresh);
  useEffect(() => {
    refreshRef.current = onRefresh;
  }, [onRefresh]);
  const key = JSON.stringify(on);

  // One scheduler for the component's life, so a rebuilt channel still knows it dropped (and refreshes on rejoin).
  useEffect(() => {
    const s = createRefreshScheduler({
      refresh: () => (refreshRef.current ? refreshRef.current() : pageRefresh()),
      isVisible: () => document.visibilityState === 'visible',
      isPaused: dialogOpen,
      maxWaitMs,
    });
    scheduler.current = s;
    const onVisibility = () => s.visibility();
    document.addEventListener('visibilitychange', onVisibility);
    // A dialog's close event doesn't bubble, so listen in the capture phase; the timer covers dialogs that are
    // removed from the page while open.
    const onDialogClose = () => s.resume();
    document.addEventListener('close', onDialogClose, true);
    const resumeCheck = setInterval(() => s.resume(), RESUME_CHECK_MS);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('close', onDialogClose, true);
      clearInterval(resumeCheck);
      s.dispose();
      scheduler.current = null;
    };
  }, [pageRefresh, maxWaitMs]);

  useEffect(() => {
    let active = true;
    let retry: ReturnType<typeof setTimeout> | null = null;
    const sources = JSON.parse(key) as LiveSource[];
    const supabase = createBrowserSupabase();
    // A unique topic each time: the browser client is shared, and a channel still leaving after a quick remount would
    // otherwise be handed back by name and then removed under us.
    channelCount += 1;
    let channel = supabase.channel(`live:${channelCount}:${Math.random().toString(36).slice(2)}`);
    const onChange = () => scheduler.current?.change();
    for (const { table, filter } of sources) {
      // No DELETE: Realtime can't filter or check DELETE events. Deletes that matter (community posts, comments,
      // reactions) bump communities.activity_at instead, which arrives as a filtered UPDATE.
      channel = channel
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table, filter }, onChange)
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table, filter }, onChange);
    }

    // Load the coach's token into Realtime before joining. Otherwise the first join can go out with only the anon key
    // (the token is fetched in the background), Realtime then checks every change as anon, RLS hides them all, and
    // nothing arrives even though the channel says it is subscribed. With no session there is nothing to listen to.
    void (async () => {
      const { data } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
      if (!active) return;
      if (!data.session) {
        setState('offline');
        return;
      }
      // No argument: keeps refreshing the token from the session afterwards.
      await supabase.realtime.setAuth().catch(() => undefined);
      if (!active) return;
      channel.subscribe((status) => {
        if (!active) return;
        scheduler.current?.status(status);
        if (status === REALTIME_SUBSCRIBE_STATES.SUBSCRIBED) {
          failures.current = 0;
          setState('live');
          return;
        }
        setState('offline');
        // Errors and timeouts rejoin by themselves; a closed channel never does, so build a new one.
        if (status === REALTIME_SUBSCRIBE_STATES.CLOSED && retry === null) {
          retry = setTimeout(() => {
            if (active) setAttempt((n) => n + 1);
          }, rejoinDelayMs(failures.current));
          failures.current += 1;
        }
      });
    })();

    return () => {
      active = false;
      if (retry !== null) clearTimeout(retry);
      void supabase.removeChannel(channel);
    };
  }, [key, attempt]);

  return <span hidden data-live={state} />;
}
