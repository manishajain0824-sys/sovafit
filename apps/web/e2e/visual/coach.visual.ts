import type { Locator, Page } from '@playwright/test';
import { ALL_VIEWPORTS, VIEWPORTS, expect, snap, test, useVisualCoach, visualIds, type ViewportName, type VisualIds } from './visual-fixtures';

// The coach site, signed in as the made-up coaches seeded by visual.setup.ts. Screens that change data when opened
// (the live logger starts a session, a thread is marked read) use the separate studio, so they never show up on the
// main workspace's screens.

type Screen = {
  name: string;
  coach?: 'main' | 'logger';
  path: (ids: VisualIds, viewport: ViewportName) => string;
  /** Visible once the page has its data and its final layout. */
  ready: (page: Page, viewport: ViewportName) => Locator;
  /** After the page is ready, before the picture. */
  act?: (page: Page) => Promise<void>;
  viewports: readonly ViewportName[];
};

const text = (t: string | RegExp) => (page: Page) => page.getByText(t).filter({ visible: true }).first();

// The local Supabase gateway in CI now and then answers one server read with "An invalid response was received from
// the upstream server" (a 502). Those reads are RPCs, i.e. POSTs: when Kong's reused upstream connection was just
// closed, nginx retries a GET by itself but never a POST, so the 502 reaches the page (flakes.log 15-19 Dec: "Could not
// load groups", "two-step state", "Could not open the conversation"). Its error panel then shows instead of the screen.
// Messages hits it most because it renders on the server two or three times per open: the first render, then once
// more when the inbox's realtime channel joins (inbox.tsx onReady) and again ~200 ms after the coach's own read marker
// lands (conversation_reads). Those later renders come AFTER the ready text is on screen, so checking for the panel at
// that point (PR #662) missed them (#671: thread shown, then replaced by "Couldn't load messages" before the shot).
// So: count the page's own requests from before it opens, wait until they have been quiet for a second (the late
// renders included), and only then look for an error panel; reload once if one shows (what Try again does), settle
// again, then the ready check and the picture are as strict as before.
const QUIET_MS = 1_000;

function watchRequests(page: Page) {
  let inFlight = 0;
  let last = Date.now();
  const started = () => {
    inFlight += 1;
    last = Date.now();
  };
  const ended = () => {
    inFlight = Math.max(0, inFlight - 1);
    last = Date.now();
  };
  page.on('request', started);
  page.on('requestfinished', ended);
  page.on('requestfailed', ended);
  return {
    quiet: () => expect.poll(() => inFlight === 0 && Date.now() - last >= QUIET_MS, { timeout: 20_000, intervals: [100] }).toBe(true),
    stop: () => {
      page.off('request', started);
      page.off('requestfinished', ended);
      page.off('requestfailed', ended);
    },
  };
}

async function openReady(page: Page, path: string, ready: Locator) {
  const failed = page.getByRole('heading', { name: /^(This page hit a problem|Couldn't load messages)$/ });
  const requests = watchRequests(page);
  try {
    await page.goto(path);
    await expect(ready.or(failed)).toBeVisible();
    await requests.quiet();
    if (await failed.isVisible()) {
      test.info().annotations.push({ type: 'reloaded', description: 'server error panel (upstream 502), reloaded once' });
      await page.reload();
      await expect(ready.or(failed)).toBeVisible();
      await requests.quiet();
    }
  } finally {
    requests.stop();
  }
  await expect(ready).toBeVisible();
}

const SCREENS: Screen[] = [
  { name: 'home', path: () => '/home', ready: (p) => p.getByRole('heading', { level: 1, name: /Maya/ }), viewports: ALL_VIEWPORTS },
  { name: 'clients', path: () => '/clients', ready: text('Ana Silva'), viewports: ALL_VIEWPORTS },
  { name: 'client-overview', path: (ids) => `/clients/${ids.clients.ana}`, ready: text('Ana Silva'), viewports: ALL_VIEWPORTS },
  { name: 'program-progression', coach: 'logger', path: (ids, viewport) => `/clients/${ids.loggers[viewport].clientId}/progression`, ready: text('Program Timeline'), viewports: ALL_VIEWPORTS },
  {
    name: 'calendar-month',
    path: (ids) => `/clients/${ids.clients.ana}/training?view=month&from=2025-11-01`,
    // A narrow calendar switches to dots after hydration (it measures its width), so wait for the layout the picture
    // shows: the phone's dot button, or the workout card in the cell.
    ready: (p, viewport) =>
      viewport === 'iphone'
        ? p.locator('[data-date="2025-11-28"]').getByRole('button', { name: /: 1 workout$/ })
        : p.locator('[data-date="2025-11-28"]').filter({ hasText: 'Lower Body Strength' }),
    viewports: ALL_VIEWPORTS,
  },
  { name: 'logger-start', path: (ids) => `/clients/${ids.clients.ana}/log/${ids.loggerWorkoutId}`, ready: (p) => p.getByRole('button', { name: 'Start session' }), viewports: ['iphone', 'ipad-portrait'] },
  {
    name: 'logger',
    coach: 'logger',
    path: (ids, viewport) => `/clients/${ids.loggers[viewport].clientId}/log/${ids.loggers[viewport].workoutId}`,
    ready: (p) => p.getByRole('button', { name: 'Start session' }),
    act: async (page) => {
      await page.getByRole('button', { name: 'Start session' }).click();
      await expect(page.getByRole('button', { name: 'Start session' })).toBeHidden();
      await expect(page.getByRole('status').filter({ hasText: 'All changes saved' }).first()).toBeVisible({ timeout: 15_000 });
    },
    viewports: ALL_VIEWPORTS,
  },
  { name: 'workout-builder', path: (ids) => `/workouts/${ids.libraryWorkoutId}`, ready: text(/Barbell Deadlift/), viewports: ['iphone', 'ipad-portrait', 'desktop'] },
  { name: 'program-builder', path: (ids) => `/programs/${ids.programId}`, ready: text('4-Week Foundations'), viewports: ['iphone', 'ipad-portrait', 'desktop'] },
  {
    name: 'messages',
    coach: 'logger',
    path: (ids) => `/messages/${ids.loggers.iphone.clientId}`,
    ready: (p) => p.getByRole('log').getByText('See you at 8.'),
    viewports: ALL_VIEWPORTS,
  },
  { name: 'profile', path: () => '/profile', ready: text('Share anonymous usage statistics'), viewports: ['iphone', 'ipad-portrait', 'desktop'] },
];

for (const screen of SCREENS) {
  for (const viewport of screen.viewports) {
    test(`${screen.name} · ${viewport}`, async ({ page }) => {
      await page.setViewportSize(VIEWPORTS[viewport]);
      await useVisualCoach(page.context(), screen.coach ?? 'main');
      await openReady(page, screen.path(visualIds(), viewport), screen.ready(page, viewport));
      if (screen.act) await screen.act(page);
      // The logger has no header bell: on iPad the rail's steps in (after a short wait), so the shot waits for it.
      if (screen.name.startsWith('logger') && viewport.startsWith('ipad')) {
        await expect(page.locator('[data-notification-bell="rail"]')).toBeVisible();
      }
      await snap(page, screen.name, viewport);
    });
  }
}
