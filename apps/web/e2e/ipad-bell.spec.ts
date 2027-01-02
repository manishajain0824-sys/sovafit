import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { demoWorkspace, seedMeal } from './assign-helpers';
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
  '/calculators', '/calculators/body-fat', '/calculators/vo2-max',
  '/assessments', '/assessments/in-person', '/assessments/corrective/templates', '/assessments/corrective/exercises', '/assessments/forms',
];

const admin = serviceClient();
const made = { programs: [] as string[], workouts: [] as string[] };
const BELL = /^Notifications(, \d+ unread)?$/;
// The rail's bell steps in 400 ms after a page shows no header bell (bell.tsx); proving it stays away needs that long.
const RAIL_DECIDES_MS = 500;

/** The demo workspace's id. */
async function workspaceId(): Promise<string> {
  const ws = await admin.from('workspaces').select('id').eq('name', 'Demo Coaching').single();
  if (ws.error) throw ws.error;
  return ws.data.id;
}

/** The detail pages the coach works in: a client's Training tab, and a saved workout's and a program's builders. */
const DETAIL: Record<string, (page: Page) => Promise<string>> = {
  'client page': async (page) => {
    await page.goto('/clients');
    const href = await page.getByRole('link', { name: /Demo Rivera/ }).first().getAttribute('href');
    return `/clients/${href!.split('/')[2]}/training`;
  },
  'workout builder': async () => {
    const w = await admin.from('workouts').insert({ workspace_id: await workspaceId(), name: 'Bell check workout' }).select('id').single();
    if (w.error) throw w.error;
    made.workouts.push(w.data.id);
    return `/workouts/${w.data.id}`;
  },
  'program builder': async () => {
    const p = await admin.from('programs').insert({ workspace_id: await workspaceId(), name: 'Bell check program' }).select('id').single();
    if (p.error) throw p.error;
    made.programs.push(p.data.id);
    return `/programs/${p.data.id}`;
  },
};

test.afterAll(async () => {
  if (made.workouts.length) await admin.from('workouts').delete().in('id', made.workouts);
  if (made.programs.length) await admin.from('programs').delete().in('id', made.programs);
});

/**
 * A signed-in page at a size. It records, from the first byte, whether the rail's bell was ever in the page
 * (window.railSeen), so "the rail's bell stays away" also catches a bell that showed for a moment.
 */
async function sizedPage(browser: Browser, size: { width: number; height: number }, touch = true, mobile = false): Promise<Page> {
  const state = JSON.parse(readFileSync(COACH_STATE, 'utf8')) as { cookies: Parameters<BrowserContext['addCookies']>[0] };
  const context = await browser.newContext({ viewport: size, hasTouch: touch, isMobile: mobile, baseURL: WEB_URL });
  await context.addCookies(state.cookies);
  await context.addInitScript(() => {
    const w = window as unknown as { railSeen: boolean };
    w.railSeen = false;
    const look = () => {
      if (document.querySelector('[data-notification-bell="rail"]')) w.railSeen = true;
    };
    new MutationObserver(look).observe(document, { subtree: true, childList: true });
  });
  return context.newPage();
}

/** One bell, in the page header (never the rail's, not even for a moment), and the owl alone and whole in the rail. */
async function expectHeaderBell(page: Page, path: string) {
  const bell = page.getByRole('button', { name: BELL });
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  await expect(bell, path).toHaveCount(1);
  await expect(bell, path).toBeInViewport();
  await page.waitForTimeout(RAIL_DECIDES_MS);
  expect(await page.evaluate(() => (window as unknown as { railSeen: boolean }).railSeen), `${path}: the rail's bell never showed`).toBe(false);
  await expect(bell, path).toHaveCount(1);
  expect((await bell.boundingBox())!.x, `${path}: the bell is right of the rail`).toBeGreaterThanOrEqual(76);
  const owl = await page.locator('[data-coach-sidebar] [data-logo="mark"]').evaluate((el) => {
    const r = el.getBoundingClientRect();
    const rail = el.closest('[data-coach-sidebar]')!.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return { inside: r.left >= rail.left && r.right <= rail.right, centred: Math.abs(r.left + r.width / 2 - (rail.left + rail.right) / 2) <= 2, onTop: !!hit && el.contains(hit) };
  });
  expect(owl, path).toEqual({ inside: true, centred: true, onTop: true });
}

// One test per page and size, so each fits the 30 s limit on CI.
for (const { device, width, height } of SIZES) {
  test.describe(`${device}: the page's own bell, not the rail's`, () => {
    for (const path of PAGES) {
      test(path, async ({ browser }) => {
        const page = await sizedPage(browser, { width, height });
        await page.goto(path);
        await expectHeaderBell(page, path);
      });
    }
    for (const [kind, pathFor] of Object.entries(DETAIL)) {
      test(kind, async ({ browser }) => {
        const page = await sizedPage(browser, { width, height });
        const path = await pathFor(page);
        await page.goto(path);
        await expectHeaderBell(page, path);
      });
    }
    test('the header bell opens its panel under itself, on screen', async ({ browser }) => {
      const page = await sizedPage(browser, { width, height });
      await page.goto('/clients');
      const bell = page.getByRole('button', { name: BELL });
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
  });
}

// Pages with no header bell of their own (forms, detail pages, settings): on iPad the rail shows its bell, on its own row
// under the owl, never beside it. Still exactly one bell. A meal's edit form shows the Nutrition header with its bell beside the form
// on a wide iPad; in portrait the header has no bell, so the rail's bell steps in.
const MEAL_EDIT = '/meals/[id]/edit';
const NO_HEADER_BELL = ['/exercises/new', MEAL_EDIT, '/community/reports', '/clients/choose-active'];
const headerBellAt = (path: string, width: number) => path === MEAL_EDIT && width >= 1180;
let meal: Awaited<ReturnType<typeof seedMeal>>;
test.beforeAll(async () => {
  meal = await seedMeal(admin, await demoWorkspace(admin));
});
test.afterAll(async () => {
  await meal.remove();
});

for (const { device, width, height } of SIZES) {
  test.describe(`${device}: no header bell, so the rail's, under the owl`, () => {
    for (const path of NO_HEADER_BELL) {
      test(path, async ({ browser }) => {
        const page = await sizedPage(browser, { width, height });
        await page.goto(path === MEAL_EDIT ? `/meals/${meal.id}/edit` : path);
        if (headerBellAt(path, width)) {
          await expectHeaderBell(page, path);
          return;
        }
        const bell = page.getByRole('button', { name: BELL });
        // The rail's bell steps in once the page has settled without one of its own.
        await expect(page.locator('[data-notification-bell="rail"]'), path).toBeVisible();
        await expect(bell, path).toHaveCount(1);
        await expect(bell, path).toBeInViewport({ ratio: 1 });
        const at = await page.locator('[data-coach-sidebar] [data-logo="mark"]').evaluate((owl) => {
          const o = owl.getBoundingClientRect();
          const b = document.querySelector('[data-notification-bell="rail"]')!.getBoundingClientRect();
          const rail = owl.closest('[data-coach-sidebar]')!.getBoundingClientRect();
          return { below: b.top >= o.bottom, inRail: b.left >= rail.left && b.right <= rail.right, owlWhole: o.left >= rail.left && o.right <= rail.right };
        });
        expect(at, path).toEqual({ below: true, inRail: true, owlWhole: true });
        // It opens its panel beside the rail, and Escape puts focus back on it.
        await bell.click();
        const panel = page.getByRole('dialog', { name: 'Notifications' });
        await expect(panel).toBeVisible();
        expect((await panel.boundingBox())!.x).toBeGreaterThanOrEqual(76);
        await page.keyboard.press('Escape');
        await expect(bell).toBeFocused();
      });
    }

    test("moving between two pages without a header bell keeps the rail's bell in place", async ({ browser }) => {
      const page = await sizedPage(browser, { width, height });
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
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      // A page that shows no header bell must not hide it, then or once its own fallback check has run.
      await page.waitForTimeout(RAIL_DECIDES_MS);
      expect(await page.evaluate(() => (window as unknown as { railLeft: boolean }).railLeft)).toBe(false);
      await expect(rail).toBeVisible();
      expect((await rail.boundingBox())!.y).toBe(before.y);
    });
  });
}

// The same pages on an iPhone (its bell is in the page header too) and on desktop (one bell, top right of the page).
for (const { device, width, height, touch } of [
  { device: 'iPhone', width: 390, height: 844, touch: true },
  { device: 'desktop', width: 1440, height: 900, touch: false },
] as const) {
  test.describe(`${device}: exactly one bell, on screen`, () => {
    const pages: Record<string, (page: Page) => Promise<string>> = {
      '/schedule': () => Promise.resolve('/schedule'),
      '/workouts/new': () => Promise.resolve('/workouts/new'),
      '/programs/new': () => Promise.resolve('/programs/new'),
      ...DETAIL,
    };
    for (const [name, pathFor] of Object.entries(pages)) {
      test(name, async ({ browser }) => {
        const page = await sizedPage(browser, { width, height }, touch, touch);
        const path = await pathFor(page);
        await page.goto(path);
        const bell = page.getByRole('button', { name: BELL });
        await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
        await expect(bell, path).toHaveCount(1);
        await expect(bell, path).toBeInViewport();
        if (device === 'desktop') {
          await expect(bell, path).toHaveAttribute('data-notification-bell', 'sidebar');
          // Painter G7: top right of the page (28 px under the top, 40 px from the right), not beside the logo in the menu.
          const box = (await bell.boundingBox())!;
          expect(box.y, path).toBe(28);
          expect(1440 - (box.x + box.width), path).toBe(40);
        }
      });
    }
  });
}
