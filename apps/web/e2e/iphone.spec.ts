import { devices, expect, test, type Locator, type Page } from '@playwright/test';
import { browserToday, demoWorkspace, freshClient, seedMeal } from './assign-helpers';
import { serviceClient, signInAsCoach } from './helpers';

// The coach website on an iPhone (393 x 659, touch). Three things that make a phone feel broken:
// - the page scrolls sideways (something is wider than the screen);
// - Safari zooms in when a field under 16 px gets focus;
// - a control is shorter than 44 px, Apple's smallest comfortable tap target.
// It only opens pages and dialogs, never saves (the loading bar test makes, and removes, its own client).
// iPhone 15 sizes and touch, on Chromium like the rest of the suite (the browser can't be chosen per spec).
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const { defaultBrowserType, ...iphone } = devices['iPhone 15'];
test.use({ ...iphone, viewport: { width: 393, height: 659 } });

// The seeded demo client (supabase/seed.sql).
const CLIENT = '/clients/00000000-0000-4000-8000-0000000000c2';

const ROUTES = [
  '/home',
  '/clients',
  CLIENT,
  `${CLIENT}/training`,
  `${CLIENT}/metrics`,
  `${CLIENT}/food`,
  `${CLIENT}/documents`,
  `${CLIENT}/settings`,
  '/workouts',
  '/workouts/new',
  '/programs',
  '/programs/new',
  '/exercises',
  '/exercises/new',
  '/nutrition/recipes',
  '/messages',
  '/messages/00000000-0000-4000-8000-0000000000c2',
  '/activity',
  '/community',
  '/community/reports',
  '/profile',
];

/** Visible text fields under 16 px (Safari zooms in on focus), as "label 15px". */
async function smallFields(page: Page, within?: Locator): Promise<string[]> {
  const scope = within ?? page.locator('body');
  return scope.evaluate((root) =>
    [...root.querySelectorAll<HTMLElement>(
      'input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]):not([type=range]),select,textarea',
    )]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && s.visibility !== 'hidden';
      })
      .map((el) => [el, parseFloat(getComputedStyle(el).fontSize)] as const)
      .filter(([, size]) => size < 16)
      .map(([el, size]) => `${el.getAttribute('aria-label') ?? el.getAttribute('placeholder') ?? el.getAttribute('name') ?? el.tagName} ${size}px`),
  );
}

async function expectNoSidewaysScroll(page: Page) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth, `page is ${scrollWidth}px wide on a ${innerWidth}px screen`).toBeLessThanOrEqual(innerWidth);
}

/** Every matching visible control is at least 44 px tall (and, with `wide`, 44 px wide). */
async function expectTappable(controls: Locator, { wide = false } = {}) {
  for (const control of await controls.all()) {
    if (!(await control.isVisible())) continue;
    // Inline links report one box per line; the tap area is the line box, padding included.
    const box = await control.evaluate((el) => {
      const rects = [...el.getClientRects()];
      return { w: Math.max(...rects.map((r) => r.width)), h: Math.max(...rects.map((r) => r.height)) };
    });
    const name = (await control.getAttribute('aria-label')) ?? (await control.innerText()).trim();
    expect(box.h, `"${name}" is ${Math.round(box.h)}px tall`).toBeGreaterThanOrEqual(44);
    if (wide) expect(box.w, `"${name}" is ${Math.round(box.w)}px wide`).toBeGreaterThanOrEqual(44);
  }
}

test.beforeEach(async ({ page }) => {
  await signInAsCoach(page);
});

test('no coach page scrolls sideways or has a field that makes Safari zoom', async ({ page }) => {
  test.setTimeout(240_000);
  const problems: string[] = [];
  const admin = serviceClient();
  const meal = await seedMeal(admin, await demoWorkspace(admin));
  for (const route of [...ROUTES, `/meals/${meal.id}/edit`]) {
    await page.goto(route);
    // The page's own heading and content, not its loading shapes. Not a quiet network: that waits on background reads.
    // Only an open conversation has an h2 instead: on a phone the inbox, with the h1, is hidden there.
    const heading = route.startsWith('/messages/') ? 'main h2' : 'h1';
    await expect(page.locator(heading).filter({ visible: true }).first(), route).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('[data-loading-shapes]'), route).toHaveCount(0);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(300); // lists drawn in the browser settle, as in ui-audit.spec.ts
    const { scrollWidth, innerWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    if (scrollWidth > innerWidth) problems.push(`${route}: ${scrollWidth}px wide`);
    for (const f of await smallFields(page)) problems.push(`${route}: ${f}`);
  }
  expect(problems).toEqual([]);
  await meal.remove();
});

test('the rail legal links and the clients list are easy to tap', async ({ page }) => {
  await page.goto('/clients');
  await expectTappable(page.getByRole('navigation', { name: 'Legal' }).getByRole('link'), { wide: true });
  const table = page.getByRole('list', { name: 'Clients', exact: true });
  await expect(table.getByRole('link').first()).toBeVisible();
  await expectTappable(table.getByRole('link'));
});

test('client overview links, calendar controls and other small links are easy to tap', async ({ page }) => {
  await page.goto(CLIENT);
  // Each card's title row is one link (Training, Highlights, Body metrics), and + Log metric is a button-sized link.
  await expectTappable(page.getByRole('link', { name: /^(Training|Highlights All time|Body metrics)$/ }).filter({ has: page.locator('h2') }));
  await expectTappable(page.getByRole('link', { name: '+ Log metric' }));

  await page.goto(`${CLIENT}/training`);
  await expectTappable(page.getByRole('navigation', { name: 'Calendar view' }).getByRole('link'));
  await expectTappable(page.getByRole('link', { name: /^(Previous|Next) / }), { wide: true });

  await page.goto('/messages/00000000-0000-4000-8000-0000000000c2');
  await expectTappable(page.getByRole('link', { name: /’s (training calendar|client page)$/ }));

  await page.goto('/community/reports');
  await expectTappable(page.getByRole('link', { name: '← Community' }));

  await page.goto('/home');
  await expectTappable(page.getByRole('link', { name: 'Plan workouts in Programs' }));
});

test('the client tabs swipe with no arrows, and the bar and tabs fit the phone', async ({ page }) => {
  await page.goto(CLIENT);
  const tabs = page.getByRole('navigation', { name: 'Client sections' });
  await expect(page.getByTestId('client-tabs-after')).toBeHidden();
  await tabs.evaluate((el) => el.scrollTo({ left: el.scrollWidth }));
  await expect(tabs.getByRole('link', { name: 'Documents' })).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId('client-tabs-before')).toBeHidden();
  await expectNoSidewaysScroll(page);
});

test('a swipe on the client tabs made before the page has loaded its scripts is kept', async ({ page }) => {
  await page.goto('/clients');
  // Scripts held back (a slow phone, a busy CI runner): the tabs are drawn and swiped before React takes the page over.
  // Taking over used to snap the strip back to the current tab (Overview), so the swipe was lost.
  await page.route(/\/_next\/static\/chunks\/.*\.js(\?|$)/, async (route) => {
    await new Promise((r) => setTimeout(r, 3000));
    await route.continue();
  });
  await page.goto(CLIENT, { waitUntil: 'commit' });
  const tabs = page.getByRole('navigation', { name: 'Client sections' });
  // Swiped as soon as the stylesheet makes the strip scroll (the scripts are still held back then). The client page is
  // a prebuilt shell: before its scripts run, the strip is its loading placeholder's (the same tabs, drawn the same).
  const strip = page.locator('[data-tabs-strip]').first();
  await expect.poll(() => strip.evaluate((el) => (el.scrollTo({ left: el.scrollWidth }), el.scrollLeft))).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.readyState)).not.toBe('complete');
  await page.waitForLoadState('load');
  // Taken over: the arrows' state (set by an effect) now says there is more before the end.
  await expect(tabs).toHaveAttribute('data-more-before', '');
  await page.unrouteAll();
  await expect(tabs.getByRole('link', { name: 'Documents' })).toBeInViewport({ ratio: 1 });
});

test('the invite window fits, has no zooming fields and big enough choices', async ({ page }) => {
  await page.goto('/clients');
  await page.getByRole('button', { name: 'Invite client', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Invite a client' });
  await expect(dialog).toBeVisible();
  await expectNoSidewaysScroll(page);
  expect(await smallFields(page, dialog)).toEqual([]);
  await expectTappable(dialog.getByRole('tab'));
  await expectTappable(dialog.getByRole('button', { name: /^(Program|Single workout|Nothing yet)$/ }));
});

test('the Add scan window has no zooming fields', async ({ page }) => {
  await page.goto(`${CLIENT}/metrics`);
  await page.getByRole('button', { name: 'Add scan' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a scan' });
  await expect(dialog).toBeVisible();
  await expectNoSidewaysScroll(page);
  expect(await smallFields(page, dialog)).toEqual([]);
});

test('the meal editor and the message composer have no zooming fields and big enough buttons', async ({ page }) => {
  const admin = serviceClient();
  const meal = await seedMeal(admin, await demoWorkspace(admin));
  await page.goto(`/meals/${meal.id}/edit`);
  await expect(page.getByRole('button', { name: 'Add photo' })).toBeVisible();
  expect(await smallFields(page, page.locator('main'))).toEqual([]);
  await expectTappable(page.getByRole('button', { name: 'Add photo' }));
  await meal.remove();

  await page.goto('/messages/00000000-0000-4000-8000-0000000000c2');
  const composer = page.getByRole('textbox', { name: 'Message' });
  await expect(composer).toBeVisible();
  expect(await smallFields(page, page.locator('main'))).toEqual([]);
  await expectNoSidewaysScroll(page);
});

test('opening a workout from the calendar shows the loading bar straight away', async ({ page }) => {
  const admin = serviceClient();
  const workspaceId = await demoWorkspace(admin);
  const id = await freshClient(admin, workspaceId, 'Nora', 'Navbar');
  try {
    const today = await browserToday(page);
    const w = await admin.from('workouts').insert({ workspace_id: workspaceId, client_id: id, scheduled_on: today, name: 'Bar day' }).select('id').single();
    if (w.error) throw w.error;
    await page.goto(`/clients/${id}/training`);
    const card = page.locator('[data-selected-day]').getByRole('listitem').filter({ hasText: 'Bar day' });
    await expect(card).toBeVisible();
    // Hold the workout's page back so the bar has time to show.
    await page.route(new RegExp(`/workouts/${w.data.id}`), async (route) => {
      await new Promise((r) => setTimeout(r, 1500));
      await route.continue();
    });
    // The row itself, not its link: a link has always shown the bar.
    await card.click({ position: { x: 6, y: 6 } });
    await expect(page.getByTestId('nav-progress')).toBeVisible({ timeout: 1000 });
    await expect(page).toHaveURL(new RegExp(`/workouts/${w.data.id}`));
    await expect(page.getByTestId('nav-progress')).toBeHidden();
  } finally {
    await admin.from('workouts').delete().eq('client_id', id);
    await admin.auth.admin.deleteUser(id);
  }
});

test('a tap on a link shows the loading bar straight away', async ({ page }) => {
  await page.goto('/clients');
  // Hold the next page back so the bar has time to show.
  await page.route(/\/programs/, async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  // On an iPhone Programs is behind the Library tab in the bottom tab bar.
  await page.getByRole('navigation', { name: 'Tabs' }).getByRole('button', { name: 'Library' }).click();
  await page.getByRole('dialog', { name: 'Library' }).getByRole('link', { name: /^Programs/ }).click();
  await expect(page.getByTestId('nav-progress')).toBeVisible({ timeout: 1000 });
  await expect(page).toHaveURL(/\/programs$/);
  await expect(page.getByTestId('nav-progress')).toBeHidden();
  // Going back to the page the tap was made on doesn't bring the bar back.
  await page.unrouteAll();
  await page.goBack();
  await expect(page).toHaveURL(/\/clients$/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByTestId('nav-progress')).toHaveCount(0);
});
