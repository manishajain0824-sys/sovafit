import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { COACH_STATE, WEB_URL, serviceClient } from './helpers';

// Luis (iPad, 2026-12-04): on every page but Home the notification bell sat on the rail's owl, pushing it off the rail's
// left edge. On iPad the bell is now in each page's header (as on the redesigned Home and on an iPhone), on the main pages
// and the ones the coach works in (a client's page, the builders, Schedule), and the rail shows the owl alone, centred.

const SIZES = [
  { device: 'iPad portrait', width: 820, height: 1180 },
  { device: 'iPad landscape', width: 1180, height: 820 },
] as const;
// Main pages, plus the pages the coach works in most: a client's page, the workout and program builders and Schedule.
// Every Assessments tab has one too, so the bell never moves between header and rail along the tab row.
const PAGES = [
  '/clients', '/workouts', '/messages', '/home', '/schedule', '/workouts/new', '/programs/new',
  '/assessments', '/assessments/in-person', '/assessments/corrective/templates', '/assessments/corrective/exercises', '/assessments/forms',
];

const admin = serviceClient();
const made = { programs: [] as string[], workouts: [] as string[] };

/** A client's Training tab, and a saved workout's and a program's builders (made here, removed after). */
async function detailPages(page: Page): Promise<string[]> {
  const ws = await admin.from('workspaces').select('id').eq('name', 'Demo Coaching').single();
  if (ws.error) throw ws.error;
  const program = await admin.from('programs').insert({ workspace_id: ws.data.id, name: 'Bell check program' }).select('id').single();
  if (program.error) throw program.error;
  made.programs.push(program.data.id);
  const workout = await admin.from('workouts').insert({ workspace_id: ws.data.id, name: 'Bell check workout' }).select('id').single();
  if (workout.error) throw workout.error;
  made.workouts.push(workout.data.id);
  await page.goto('/clients');
  const client = await page.getByRole('link', { name: /Demo Rivera/ }).first().getAttribute('href');
  return [`/clients/${client!.split('/')[2]}/training`, `/workouts/${workout.data.id}`, `/programs/${program.data.id}`];
}

test.afterAll(async () => {
  if (made.workouts.length) await admin.from('workouts').delete().in('id', made.workouts);
  if (made.programs.length) await admin.from('programs').delete().in('id', made.programs);
});

async function touchPage(browser: Browser, size: { width: number; height: number }): Promise<Page> {
  const state = JSON.parse(readFileSync(COACH_STATE, 'utf8')) as { cookies: Parameters<BrowserContext['addCookies']>[0] };
  const context = await browser.newContext({ viewport: size, hasTouch: true, isMobile: false, baseURL: WEB_URL });
  await context.addCookies(state.cookies);
  return context.newPage();
}

for (const { device, width, height } of SIZES) {
  test(`${device}: one bell, in the page (not on the rail), and the owl alone and whole at the top of the rail`, async ({ browser }) => {
    const page = await touchPage(browser, { width, height });
    const bell = page.getByRole('button', { name: /^Notifications(, \d+ unread)?$/ });
    for (const path of [...PAGES, ...(await detailPages(page))]) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await expect(bell, path).toHaveCount(1);
      await expect(bell, path).toBeInViewport();
      // The page's own bell, and the rail's stays away (it waits a moment before stepping in, then not at all).
      await page.waitForTimeout(600);
      await expect(page.locator('[data-notification-bell="rail"]'), path).toHaveCount(0);
      await expect(bell, path).toHaveCount(1);
      const box = (await bell.boundingBox())!;
      expect(box.x, `${path}: the bell is right of the rail`).toBeGreaterThanOrEqual(76);
      const owl = await page.locator('[data-coach-sidebar] [data-logo="mark"]').evaluate((el) => {
        const r = el.getBoundingClientRect();
        const rail = el.closest('[data-coach-sidebar]')!.getBoundingClientRect();
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return { inside: r.left >= rail.left && r.right <= rail.right, centred: Math.abs(r.left + r.width / 2 - (rail.left + rail.right) / 2) <= 2, onTop: !!hit && el.contains(hit) };
      });
      expect(owl, path).toEqual({ inside: true, centred: true, onTop: true });
    }
    // The page header's bell opens its panel under itself, on screen (not a phone's bottom sheet).
    await page.goto('/clients');
    await bell.click();
    const panel = page.getByRole('dialog', { name: 'Notifications' });
    await expect(panel).toBeVisible();
    const p = (await panel.boundingBox())!;
    const b = (await bell.boundingBox())!;
    expect(p.y).toBeGreaterThanOrEqual(b.y + b.height);
    expect(p.x + p.width).toBeLessThanOrEqual(width);
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(bell).toBeFocused();
  });
}

// Pages with no header bell of their own (forms, detail pages, settings): on iPad the rail shows its bell, on its own row
// under the owl, never beside it. Still exactly one bell. /meals/new keeps the Meals header (and its bell) beside the form
// on a wide iPad, and hides it in portrait, where the rail's bell steps in.
const NO_HEADER_BELL = ['/exercises/new', '/meals/new', '/community/reports', '/clients/choose-active'];
const headerBellAt = (path: string, width: number) => path === '/meals/new' && width >= 1180;

for (const { device, width, height } of SIZES) {
  test(`${device}: a page without a header bell gets the rail's, under the owl`, async ({ browser }) => {
    const page = await touchPage(browser, { width, height });
    const bell = page.getByRole('button', { name: /^Notifications(, \d+ unread)?$/ });
    for (const path of NO_HEADER_BELL) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(600);
      await expect(bell, path).toHaveCount(1);
      await expect(bell, path).toBeInViewport({ ratio: 1 });
      if (headerBellAt(path, width)) {
        await expect(bell, path).toHaveAttribute('data-notification-bell', 'phone');
        continue;
      }
      await expect(bell, path).toHaveAttribute('data-notification-bell', 'rail');
      const at = await page.locator('[data-coach-sidebar] [data-logo="mark"]').evaluate((owl) => {
        const o = owl.getBoundingClientRect();
        const b = document.querySelector('[data-notification-bell="rail"]')!.getBoundingClientRect();
        const rail = owl.closest('[data-coach-sidebar]')!.getBoundingClientRect();
        return { below: b.top >= o.bottom, inRail: b.left >= rail.left && b.right <= rail.right, owlWhole: o.left >= rail.left && o.right <= rail.right };
      });
      expect(at, path).toEqual({ below: true, inRail: true, owlWhole: true });
    }
    // It opens its panel beside the rail.
    await bell.click();
    const panel = page.getByRole('dialog', { name: 'Notifications' });
    await expect(panel).toBeVisible();
    expect((await panel.boundingBox())!.x).toBeGreaterThanOrEqual(76);
    await page.keyboard.press('Escape');
    await expect(bell).toBeFocused();
  });
}

for (const { device, width, height } of SIZES) {
  test(`${device}: moving between two pages without a header bell keeps the rail's bell in place`, async ({ browser }) => {
    const page = await touchPage(browser, { width, height });
    await page.goto('/exercises/new');
    const rail = page.locator('[data-notification-bell="rail"]');
    await expect(rail).toBeVisible();
    const before = (await rail.boundingBox())!;
    // Watch for the rail's bell leaving at any moment, across an in-app (client-side) move to another such page.
    await page.evaluate(() => {
      const w = window as unknown as { railLeft: boolean };
      w.railLeft = false;
      new MutationObserver(() => {
        if (!document.querySelector('[data-notification-bell="rail"]')) w.railLeft = true;
      }).observe(document.body, { subtree: true, childList: true });
    });
    await page.evaluate(() => (window as unknown as { next: { router: { push(href: string): void } } }).next.router.push('/community/reports'));
    await expect(page).toHaveURL(/\/community\/reports$/);
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(600);
    expect(await page.evaluate(() => (window as unknown as { railLeft: boolean }).railLeft)).toBe(false);
    await expect(rail).toBeVisible();
    expect((await rail.boundingBox())!.y).toBe(before.y);
  });
}

// The same pages on an iPhone (its bell is in the page header too) and on desktop (one bell, in the sidebar).
for (const { device, width, height, touch } of [
  { device: 'iPhone', width: 390, height: 844, touch: true },
  { device: 'desktop', width: 1440, height: 900, touch: false },
] as const) {
  test(`${device}: exactly one bell, on screen, on the client page, the builders and Schedule`, async ({ browser }) => {
    const state = JSON.parse(readFileSync(COACH_STATE, 'utf8')) as { cookies: Parameters<BrowserContext['addCookies']>[0] };
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, baseURL: WEB_URL });
    await context.addCookies(state.cookies);
    const page = await context.newPage();
    const bell = page.getByRole('button', { name: /^Notifications(, \d+ unread)?$/ });
    for (const path of ['/schedule', '/workouts/new', '/programs/new', ...(await detailPages(page))]) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await expect(bell, path).toHaveCount(1);
      await expect(bell, path).toBeInViewport();
      if (device === 'desktop') await expect(bell, path).toHaveAttribute('data-notification-bell', 'sidebar');
    }
  });
}
