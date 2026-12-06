'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { scrubUrl, slowFirstLoad } from '@caltracker/shared';
import {
  buildingProgramId,
  getTaskTracker,
  identifyPerson,
  initAnalytics,
  reportClientError,
  resetAnalytics,
  setUsageSharing,
  track,
  type AnalyticsPerson,
} from './client';
import { watchAlerts } from './alert-code';
import { buildProgramLeft, navTarget, slowNavMs } from './nav-rules';

/** Starts analytics for a signed-in coach and feeds taps, back presses, screens and tab visibility to the task tracker. */
export function AnalyticsProvider({ person, children }: { person: AnalyticsPerson | null; children: React.ReactNode }) {
  const pathname = usePathname();
  const navStartedAt = useRef<{ path: string; at: number } | null>(null);

  useEffect(() => {
    // Null while a shell page (app/(coach-shell)) is still reading who is signed in: nothing starts until it knows.
    if (!person) return;
    // Before init: a coach who switched usage statistics off never starts PostHog.
    setUsageSharing(person.shareUsage);
    initAnalytics();
    identifyPerson(person);
  }, [person]);

  useEffect(() => {
    const screen = scrubUrl(pathname);
    getTaskTracker().screen(screen);
    const started = navStartedAt.current;
    if (started && started.path === pathname) {
      navStartedAt.current = null;
      const ms = slowNavMs(started.at, performance.now());
      if (ms !== null) track('slow_screen', { screen, ms });
    }
    if (getTaskTracker().isOpen('build_program') && buildProgramLeft(pathname, buildingProgramId())) getTaskTracker().abandon('build_program');
  }, [pathname]);

  // First page load, with where the time went (server, network or the device). Numbers only.
  useEffect(() => {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    const slow = slowFirstLoad(nav);
    if (slow) track('slow_screen', { screen: scrubUrl(window.location.pathname), ...slow });
  }, []);

  // Error messages on screen (role="alert", e.g. ErrorText): count them without reading their text. An alert whose
  // code changes in place (one error replacing another) counts again.
  useEffect(() => {
    return watchAlerts(document.body, (code) => {
      getTaskTracker().error();
      track('error_shown', { code, screen: scrubUrl(window.location.pathname) });
    });
  }, []);

  // Uncaught errors and promise rejections anywhere on the page (React render errors reach error.tsx instead).
  useEffect(() => {
    const onError = (e: ErrorEvent) => reportClientError(e.error, 'page:global');
    const onRejection = (e: PromiseRejectionEvent) => reportClientError(e.reason, 'page:rejection');
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, []);

  useEffect(() => {
    const tracker = getTaskTracker();
    const onClick = (e: MouseEvent) => {
      tracker.tap();
      const link = e.target instanceof Element ? e.target.closest('a[href^="/"]') : null;
      if (!link) return;
      const path = navTarget(link.getAttribute('href') ?? '', link.getAttribute('target') ?? '', e, window.location.origin, window.location.pathname);
      if (path) navStartedAt.current = { path, at: performance.now() };
    };
    const onBack = () => tracker.back();
    const onVisibility = () => (document.visibilityState === 'hidden' ? tracker.backgrounded() : tracker.foregrounded());
    const onSubmit = (e: SubmitEvent) => {
      const form = e.target;
      if (form instanceof HTMLFormElement && form.getAttribute('action') === '/auth/sign-out') resetAnalytics();
    };
    document.addEventListener('click', onClick, true);
    document.addEventListener('submit', onSubmit, true);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('popstate', onBack);
    return () => {
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('submit', onSubmit, true);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('popstate', onBack);
    };
  }, []);

  return <>{children}</>;
}
