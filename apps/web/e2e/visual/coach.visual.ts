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
      await page.goto(screen.path(visualIds(), viewport));
      await expect(screen.ready(page, viewport)).toBeVisible();
      if (screen.act) await screen.act(page);
      // The logger has no header bell: on iPad the rail's steps in (after a short wait), so the shot waits for it.
      if (screen.name.startsWith('logger') && viewport.startsWith('ipad')) {
        await expect(page.locator('[data-notification-bell="rail"]')).toBeVisible();
      }
      await snap(page, screen.name, viewport);
    });
  }
}
