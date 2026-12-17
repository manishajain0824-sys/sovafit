'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { PausedNotice } from '@/components/billing/paused-notice';
import { LiveRefresh, type LiveSource } from '@/components/live-refresh';
import { viewFromCookie, openFromCookie, CALENDAR_OPEN_COOKIE, CALENDAR_VIEW_COOKIE } from '@/components/calendar/view-cookie';
import { ClientHeader } from '@/app/(coach)/clients/[clientId]/client-header';
import { ClientTabs } from '@/app/(coach)/clients/[clientId]/client-tabs';
import type { ClientRef } from '@/app/(coach)/clients/[clientId]/client';
import styles from '@/app/(coach)/clients/[clientId]/client-page.module.css';
import { TIME_ZONE_COOKIE, validTimeZone } from '@/app/(coach)/clients/[clientId]/food-tab/week';
import { longDate } from '@/lib/billing-read';
import { ClientPageRefreshProvider } from '@/lib/client-page-refresh';
import { setActionSync, takeSynced } from '@/lib/client-shell-actions';
import { moveInPlace, shouldStartAtTop } from '@/lib/client-shell-nav';
import { clientShellRoute, type ClientShellRoute } from '@/lib/client-shell-paths';
import { cookieValue } from '@/lib/cookie-value';
import { useCoach } from '@/lib/coach-gate/use-coach';
import { createBrowserSupabase } from '@/lib/supabase/client';
import { ClientPageSkeleton, PanelSkeleton, swipedTabs } from './client-skeleton';
import {
  checkClient,
  loadClientFrame,
  loadDocuments,
  loadFood,
  loadNutrition,
  loadForms,
  loadClientInsights,
  loadLimitations,
  loadMetrics,
  loadOverview,
  loadSettings,
  type ClientCheck,
  type ClientFrame,
  type ShellCoach,
} from './load-tabs';
import { loadTraining, trainingQuery } from './load-training';
import { DocumentsTab, FoodTab, InsightsTab, FormsTab, LimitationsTab, MetricsTab, NutritionTab, OverviewTab, SettingsTab, TrainingTab } from './tab-views';
import { oldLinkTarget, shellTitle } from './old-links';

// The client page (/clients/<id> and its tabs) as a coach shell page: built once, the same for everyone, and filled in
// here with the coach's own token. The address says which client and tab (lib/client-shell-paths.ts). Moving between
// the client's tabs and their own links (the calendar's days, the food weeks) changes the address in place
// (history.pushState / replaceState, which Next.js's router follows): no request to the server at all.

/**
 * A plain click on a link to one of this page's own addresses opens it in place (Next.js's Link sees the click was
 * handled and leaves it). The tabs replace the history entry, as their links ask (data-shell-replace). Another tab
 * starts at the top; new days or a new week on the same tab stay where the coach is (scroll={false}).
 */
function openInPlace(e: MouseEvent<HTMLElement>) {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = (e.target as Element | null)?.closest?.('a[href]');
  if (!(a instanceof HTMLAnchorElement) || (a.target && a.target !== '_self') || a.hasAttribute('download')) return;
  if (moveInPlace(a.href, { replace: a.hasAttribute('data-shell-replace') })) e.preventDefault();
}

const cookie = (name: string) => cookieValue(document.cookie, name);

const browserZone = () => validTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone) ?? 'UTC';

/** What one tab shows: its data, read for one address (`key`). Null data: not one of the coach's clients. */
type TabLoad = {
  key: string;
  at: number;
  render: ((client: ClientRef) => ReactNode) | null;
  live: LiveSource[];
  /** The reload it answers (see `waiters`). */
  upTo: number;
};

/** The query parameters that change what a tab reads (the rest, such as ?sheet= or ?add=, only open something). */
function dataKey(route: ClientShellRoute, params: URLSearchParams): string {
  const keep = route.tab === 'training' ? ['view', 'from', 'month'] : route.tab === 'food' ? ['week'] : [];
  return [route.clientId, route.tab ?? '', route.formId ?? '', ...keep.map((k) => `${k}=${params.get(k) ?? ''}`)].join('|');
}

async function loadTab(supabase: ReturnType<typeof createBrowserSupabase>, coach: ShellCoach, route: ClientShellRoute, params: URLSearchParams, check: ClientCheck) {
  const { clientId } = route;
  const client = check.then((c) => c?.client ?? null);
  const none = () => null;
  switch (route.tab) {
    case null: {
      const data = await loadOverview(supabase, coach, clientId, check);
      return data ? (c: ClientRef) => <OverviewTab client={c} coach={coach} data={data} /> : none();
    }
    case 'training': {
      const query = trainingQuery(params, viewFromCookie(cookie(CALENDAR_VIEW_COOKIE), coach.userId), openFromCookie(cookie(CALENDAR_OPEN_COOKIE), coach.userId));
      const data = await loadTraining(supabase, coach, clientId, client, query);
      return data ? (c: ClientRef) => <TrainingTab client={c} coach={coach} data={data} query={query} /> : none();
    }
    case 'metrics': {
      const data = await loadMetrics(supabase, coach, clientId, check);
      return data ? (c: ClientRef) => <MetricsTab client={c} coach={coach} data={data} openScan={params.get('scan') === '1'} /> : none();
    }
    case 'limitations': {
      const data = await loadLimitations(supabase, coach, clientId, check);
      return data ? (c: ClientRef) => <LimitationsTab client={c} data={data} autoStart={params.get('start') === '1'} /> : none();
    }
    case 'food': {
      // "This week" is the coach's own; the zone their browser saved (ct-tz) tells FoodView whether to save it again.
      const saved = validTimeZone(cookie(TIME_ZONE_COOKIE));
      const week = params.get('week');
      const data = await loadFood(supabase, coach, clientId, check, week, browserZone());
      return data ? (c: ClientRef) => <FoodTab client={c} data={data} serverZone={saved} pickedWeek={week !== null} /> : none();
    }
    case 'nutrition': {
      const data = await loadNutrition(supabase, coach, clientId, check);
      return data ? (c: ClientRef) => <NutritionTab client={c} data={data} /> : none();
    }
    case 'documents': {
      const documents = await loadDocuments(supabase, coach, clientId, check);
      return documents ? (c: ClientRef) => <DocumentsTab client={c} coach={coach} documents={documents} /> : none();
    }
    case 'forms': {
      const data = await loadForms(supabase, coach, clientId, check, route.formId);
      return data ? (c: ClientRef) => <FormsTab client={c} data={data} /> : none();
    }
    case 'insights': {
      const data = await loadClientInsights(supabase, coach, clientId, check);
      return data ? (c: ClientRef) => <InsightsTab client={c} data={data} openId={params.get('open')} category={params.get('category')} /> : none();
    }
    case 'settings': {
      const data = await loadSettings(supabase, coach, clientId, check);
      return data ? (c: ClientRef) => <SettingsTab client={c} allowSwap={data.allowSwap} /> : none();
    }
    default:
      return none();
  }
}

/** Realtime sources a tab listens to (as its server page did): its data reloads when they change. */
function liveFor(route: ClientShellRoute): LiveSource[] {
  const mine = `client_id=eq.${route.clientId}`;
  if (route.tab === null) {
    return [
      // The Today card follows a session; the Tasks card follows the client ticking tasks; a form sent shows in Updates.
      { table: 'workout_logs', filter: mine },
      { table: 'client_task_completions', filter: mine },
      // An undo deletes a completion (Realtime can't filter deletes), so it moves the task's updated_at instead.
      { table: 'client_tasks', filter: mine },
      { table: 'client_forms', filter: mine },
    ];
  }
  if (route.tab === 'training') return [{ table: 'workout_logs', filter: mine }];
  if (route.tab === 'forms') return [{ table: 'client_forms', filter: mine }];
  return [];
}

/**
 * `stamp`: a new object each time Next.js re-renders this page on the server (router.refresh(), or a server action that
 * revalidated): the page's server render can't hold the coach's data, so this re-reads it instead.
 */
export function ClientShell({ stamp }: { stamp: object }) {
  const gateCoach = useCoach();
  const coach = useMemo<ShellCoach>(() => ({ workspaceId: gateCoach.workspaceId, userId: gateCoach.userId, units: gateCoach.units, unitPrefs: gateCoach.unitPrefs }), [gateCoach]);
  const pathname = usePathname();
  const params = useSearchParams();
  const route = useMemo(() => clientShellRoute(pathname), [pathname]);
  const supabase = useMemo(() => createBrowserSupabase(), []);

  // Every reload (a server refresh, a live change) reads the client and the tab again, keeping what shows meanwhile.
  const [reloads, setReloads] = useState(0);
  const reloadSeq = useRef(0);
  // Reloads someone waits for (a save's answer, lib/client-shell-actions.ts): resolved once the tab shows its data.
  const waiters = useRef<{ n: number; done: () => void }[]>([]);
  const reload = useCallback(() => {
    reloadSeq.current += 1;
    setReloads(reloadSeq.current);
  }, []);
  const reloadAndWait = useCallback(
    () =>
      new Promise<void>((done) => {
        reloadSeq.current += 1;
        waiters.current.push({ n: reloadSeq.current, done });
        setReloads(reloadSeq.current);
      }),
    [],
  );
  const settle = useCallback((upTo: number) => {
    const ready = waiters.current.filter((w) => w.n <= upTo);
    waiters.current = waiters.current.filter((w) => w.n > upTo);
    for (const w of ready) w.done();
  }, []);
  // A save that revalidated re-reads here before its answer reaches the page, as a server page's answer carried its
  // fresh data: nothing lands after the coach's next tap.
  useEffect(() => setActionSync(reloadAndWait), [reloadAndWait]);
  const firstStamp = useRef(stamp);
  useEffect(() => {
    if (stamp === firstStamp.current) return;
    // Already re-read for the save that caused this re-render (takeSynced); any other refresh reads now.
    if (!takeSynced()) reload();
  }, [stamp, reload]);

  // Old links (before the tabs) still land where they meant to; the address is fixed before anything loads.
  const redirect = route ? oldLinkTarget(route, params) : null;
  useEffect(() => {
    if (redirect) window.history.replaceState(null, '', redirect);
  }, [redirect]);

  const clientId = redirect ? null : (route?.clientId ?? null);
  const check = useMemo(
    () => (clientId ? checkClient(supabase, coach, clientId) : null),
    // `reloads`: a fresh check each time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [supabase, coach, clientId, reloads],
  );

  // Opened from another page of the site (Home, Activity): start at the top, as a new page did. The router itself never
  // scrolls this page (page.tsx); a page load, Back/Forward and #headings are left alone (shouldStartAtTop).
  useEffect(() => {
    if (shouldStartAtTop()) window.scrollTo(0, 0);
  }, []);
  // Another client opened in this page (an in-app link from elsewhere on it) starts at the top too.
  const shownClient = useRef(clientId);
  useEffect(() => {
    if (!clientId || shownClient.current === clientId) return;
    const first = shownClient.current === null;
    shownClient.current = clientId;
    if (!first && !window.location.hash) window.scrollTo(0, 0);
  }, [clientId]);

  const [frame, setFrame] = useState<{ clientId: string; client: ClientRef | null; frame: ClientFrame | null } | null>(null);
  const [tab, setTab] = useState<TabLoad | null>(null);
  const [failed, setFailed] = useState<Error | null>(null);

  useEffect(() => {
    if (!check || !clientId) return;
    let active = true;
    check
      .then(async (found) => {
        const f = found ? await loadClientFrame(supabase, coach, found.client) : null;
        if (active) setFrame({ clientId, client: found?.client ?? null, frame: f });
      })
      .catch((e: unknown) => active && setFailed(e instanceof Error ? e : new Error(String(e))));
    return () => {
      active = false;
    };
  }, [check, clientId, supabase, coach]);

  const key = route && !redirect ? dataKey(route, params) : null;
  // The latest params without making every ?sheet= change reload the tab.
  const paramsRef = useRef(params);
  useEffect(() => {
    paramsRef.current = params;
  }, [params]);
  useEffect(() => {
    if (!check || !route || !key) return;
    let active = true;
    const at = Date.now();
    const upTo = reloads;
    loadTab(supabase, coach, route, new URLSearchParams(paramsRef.current.toString()), check).then(
      (render) => {
        if (!active) return;
        setFailed(null);
        setTab({ key, at, render, live: liveFor(route), upTo });
      },
      (e: unknown) => {
        settle(upTo);
        if (active) setFailed(e instanceof Error ? e : new Error(String(e)));
      },
    );
    return () => {
      active = false;
    };
    // `route` follows `key` (the address); `check` (and `reloads`) change with every reload.
  }, [check, key]); // eslint-disable-line react-hooks/exhaustive-deps

  // Once the new data is on screen (committed), not merely loaded: then a waiting save may resolve.
  useEffect(() => {
    if (tab) settle(tab.upTo);
  }, [tab, settle]);

  const client = frame && frame.clientId === clientId ? frame.client : undefined;
  const title = shellTitle(route?.tab ?? null, client);
  useEffect(() => {
    if (title) document.title = title;
  }, [title]);

  // Opening a tab at a #heading (Overview's "See bests and stickers", a past client's "Message history"): once its
  // data is on screen, as the server page had it on arrival.
  const shownKey = tab?.key ?? null;
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (!shownKey || !id) return;
    const frameId = requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }));
    return () => cancelAnimationFrame(frameId);
  }, [shownKey]);

  // As on the server page: a load that fails shows the coach site's error page (app/(coach-shell)/error.tsx).
  if (failed) throw failed;
  if (!route) return <NotFound />;
  // The first load shows the bar and the tab together (a ?sheet= in the address is claimed by whichever opens it).
  if (redirect || client === undefined || (!tab && client !== null)) return <ClientPageSkeleton tab={route.tab} />;
  if (client === null || (tab && tab.key === key && tab.render === null)) return <NotFound />;

  const current = client.removedAt === null;
  const billing = frame?.frame?.billing ?? null;
  // The same tab with other days or another week (the calendar's own links) keeps showing until the new ones land, as
  // a server page did; another tab shows its placeholder.
  const showTab = tab && tab.render && (tab.key === key || sameTab(tab.key, key));
  return (
    <div className={styles.page} onClickCapture={openInPlace}>
      {/* data-overlay-edge: while stuck on a phone, open ⋯ menus keep below it (menu-placement.ts). */}
      <div className={styles.sticky} data-testid="client-sticky" data-overlay-edge="top">
        <ClientHeader
          key={client.id}
          client={{ id: client.id, name: client.name, firstName: client.firstName, removedAt: client.removedAt, avatarUrl: frame?.frame?.avatarUrl ?? null, notificationsOff: frame?.frame?.notificationsOff ?? false }}
        />
        <ClientTabs clientId={client.id} segment={route.tab === 'body' ? 'metrics' : route.tab} swiped={swipedTabs} />
      </div>
      {/* data-reloads: how many reloads the tab on screen has had (0 = its first load); tests wait for the first live
          join's reload (LiveRefresh always refreshes once) before opening a menu, which that reload would close. */}
      <div className={styles.panel} data-reloads={showTab ? tab.upTo : undefined}>
        {frame?.frame?.paused && billing ? (
          <PausedNotice
            firstName={client.firstName}
            nextChoiceOn={!billing.choiceFree && billing.nextChoiceAt ? longDate(billing.nextChoiceAt) : null}
            lockedOut={billing.clientsLockedOut}
          />
        ) : null}
        {showTab ? (
          <>
            {current && tab.live.length > 0 ? <LiveRefresh key={tab.key} on={tab.live} renderedAt={tab.at} onRefresh={reload} /> : null}
            {/* Keyed by client and tab: a new tab starts fresh, as a new server page did. */}
            {/* A save on the tab re-reads here (useClientPageRefresh), not through the server. */}
            <ClientPageRefreshProvider value={reload}>
              <TabBody key={`${route.clientId}|${route.tab ?? ''}|${route.formId ?? ''}`}>{tab.render!(client)}</TabBody>
            </ClientPageRefreshProvider>
          </>
        ) : (
          <PanelSkeleton />
        )}
      </div>
    </div>
  );
}

/** The client, tab and form of a data key (dataKey), without the query. */
const sameTab = (a: string, b: string | null) => b !== null && a.split('|').slice(0, 3).join('|') === b.split('|').slice(0, 3).join('|');

function TabBody({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

/** Not one of the coach's clients (or not a client address): as Next.js's own "not found" page says it. */
function NotFound() {
  useEffect(() => {
    document.title = 'Not found · Sovafit';
  }, []);
  return (
    <div className={styles.page}>
      <h1 className={styles.heading}>404</h1>
      <p className={styles.body}>This page could not be found.</p>
    </div>
  );
}
