'use client';

import { useSelectedLayoutSegment, useSelectedLayoutSegments } from 'next/navigation';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Button, ErrorText } from '@/components/ui';
import { NO_CHROME_DATA, loadChromeData, type ChromeData } from '@/lib/coach-gate/chrome-data';
import { InternalAccountContext } from '@/lib/coach-gate/internal-account';
import type { GateCoach } from '@/lib/coach-gate/gate';
import { CoachProvider, useCoachGate } from '@/lib/coach-gate/use-coach';
import { installShellScrollRestore } from '@/lib/shell-scroll-restore';
import { createBrowserSupabase } from '@/lib/supabase/client';
import { DARK_LOOK_COOKIE, DARK_LOOK_ON, darkLookOnFromCookie } from '@/lib/dark-refresh';
import { LOOK_COOKIE, LOOK_ON, lookOnFromCookie } from '@/lib/light-refresh';
import { THEME_COOKIE, appearanceFromCookie, browserCookie, themeChrome } from '@/lib/theme';
import { CoachChrome, SkipLink } from '../(coach)/coach-chrome';
import { ClientPageSkeleton } from './client-shell/client-skeleton';
import { HomeSkeleton } from './home/home-skeleton';
import { ListSkeleton, ShellFrame } from './shell-skeleton';
import stage from './plans/plans-stage.module.css';
import styles from './shell.module.css';

/**
 * The coach layout for shell pages, in the browser: the gate first (lib/coach-gate: signed in, a coach, a session the
 * database accepts, else away to sign-in, /not-a-coach or /security), then the same frame as every other coach page
 * (CoachChrome) with the page inside. The page itself only renders once the gate has let the coach through.
 */
// Back/Forward to a shell page land where the coach was, once its data has drawn it (lib/shell-scroll-restore.ts).
if (typeof window !== 'undefined') installShellScrollRestore();

export function ShellLayout({ children }: { children: ReactNode }) {
  useSavedAppearance();
  return (
    <>
      {/* One skip link for the checking frame and the page alike: a Tab pressed while the gate checks keeps its focus. */}
      <SkipLink />
      <GatedPage>{children}</GatedPage>
    </>
  );
}

/**
 * The built page carries the default appearance. worker.ts writes this browser's saved one (the ct-theme cookie) into
 * the HTML before it leaves, so nothing flashes; where Next.js serves the shell itself (an in-app navigation, `next
 * start`, another host) the browser applies it here instead.
 */
function useSavedAppearance() {
  useEffect(() => {
    const appearance = appearanceFromCookie(browserCookie(THEME_COOKIE), browserCookie(LOOK_COOKIE));
    // The light refresh's paint hint too (lib/light-refresh.ts); CoachChrome corrects both once the switch is known.
    if (lookOnFromCookie(browserCookie(LOOK_COOKIE))) document.documentElement.dataset.look = LOOK_ON;
    // And the dark refresh's (lib/dark-refresh.ts).
    if (darkLookOnFromCookie(browserCookie(DARK_LOOK_COOKIE))) document.documentElement.dataset.lookDark = DARK_LOOK_ON;
    if (document.documentElement.dataset.theme === appearance) return;
    // Only the page's own attributes: the <meta> tags in <head> belong to React (a later navigation updates them), so
    // replacing them here (as applyAppearance does) breaks the next navigation.
    document.documentElement.dataset.theme = appearance;
    document.documentElement.style.colorScheme = themeChrome(appearance).colorScheme;
  }, []);
}

function GatedPage({ children }: { children: ReactNode }) {
  const gate = useCoachGate();
  // The page's own placeholder while the gate checks, so it doesn't change shape when the page takes over. The route
  // segment (not the address, which the server never sees: the client page is reached through a rewrite) is the same
  // when built and in the browser.
  const segment = useSelectedLayoutSegment();
  // The presentation (/plans/present) is full screen: no sidebar or tab bar, a dark stage while the gate checks.
  const presenting = useSelectedLayoutSegments().join('/') === 'plans/present';
  if (presenting && gate.kind === 'checking') return <div className={stage.presentStage} aria-busy="true" />;
  if (presenting && gate.kind === 'ready') return <CoachProvider value={gate.coach}>{children}</CoachProvider>;
  if (gate.kind === 'checking') {
    return (
      <ShellFrame>{segment === 'client-shell' ? <ClientPageSkeleton /> : segment === 'home' ? <HomeSkeleton /> : <ListSkeleton />}</ShellFrame>
    );
  }
  if (gate.kind === 'error') {
    return (
      <ShellFrame>
        <div className={styles.problem}>
          <ErrorText code="coach_gate_unavailable" />
          <Button variant="secondary" onClick={gate.retry} phSafe>
            Try again
          </Button>
        </div>
      </ShellFrame>
    );
  }
  return (
    <CoachProvider value={gate.coach}>
      <ShellChrome coach={gate.coach}>{children}</ShellChrome>
    </CoachProvider>
  );
}

function ShellChrome({ coach, children }: { coach: GateCoach; children: ReactNode }) {
  const supabase = useMemo(() => createBrowserSupabase(), []);
  const [data, setData] = useState<ChromeData | null>(null);
  // Fixed for the page's life, like the server's render time.
  const [now] = useState(() => Date.now());
  useEffect(() => {
    let active = true;
    void loadChromeData(supabase, coach).then(
      (d) => active && setData(d),
      () => active && setData(NO_CHROME_DATA),
    );
    return () => {
      active = false;
    };
  }, [supabase, coach]);
  const shown = data ?? NO_CHROME_DATA;
  // PostHog starts only once the switch and the internal flag are known (null holds it back).
  const person = useMemo(
    () => (data ? { id: coach.userId, workspaceId: coach.workspaceId, internal: data.internal, shareUsage: data.shareUsage } : null),
    [data, coach.userId, coach.workspaceId],
  );
  const fullName = `${coach.firstName} ${coach.lastName}`.trim() || coach.email;
  return (
    <InternalAccountContext.Provider value={data ? data.internal : null}>
    <CoachChrome
      userId={coach.userId}
      workspaceId={coach.workspaceId}
      workspaceName={coach.workspaceName}
      fullName={fullName}
      avatarUrl={shown.avatarUrl}
      unread={0}
      notificationCount={shown.notificationCount}
      trial={shown.trial}
      limits={shown.limits}
      now={now}
      person={person}
      units={coach.unitPrefs}
      skipLink={false}
    >
      {children}
    </CoachChrome>
    </InternalAccountContext.Provider>
  );
}
