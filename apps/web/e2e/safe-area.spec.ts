import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { COACH_STATE, WEB_URL } from './helpers';

// The coach site as a home-screen web app (Luis, iPad, 2026-12-04): iPadOS draws the page under its status bar, so the
// sidebar's logo and the page header sat under the clock. The root layout now sets viewport-fit=cover (so iOS reports
// the insets) and the coach frame pads by env(safe-area-inset-*). Chromium can't be a home-screen app, but DevTools can
// report safe-area insets (Emulation.setSafeAreaInsetsOverride): a 24 px status bar here, as on an iPad.

const STATUS_BAR = 24;
const HOME_INDICATOR = 20;

type Size = { width: number; height: number };
type Insets = { top: number; bottom: number; left: number; right: number };

async function coachPage(browser: Browser, size: Size, touch: boolean, insets?: Insets): Promise<Page> {
  const state = JSON.parse(readFileSync(COACH_STATE, 'utf8')) as { cookies: Parameters<BrowserContext['addCookies']>[0] };
  const context = await browser.newContext({ viewport: size, hasTouch: touch, isMobile: touch, baseURL: WEB_URL });
  await context.addCookies(state.cookies);
  const page = await context.newPage();
  if (insets) await (await context.newCDPSession(page)).send('Emulation.setSafeAreaInsetsOverride', { insets });
  return page;
}

/** The coach frame's own boxes on the page: the sidebar (rail), its logo and the page's first heading. */
async function frame(page: Page) {
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  return page.evaluate(() => {
    const nav = document.querySelector('nav[aria-label="Main"]')!;
    const sidebar = nav.parentElement!;
    const logo = [...sidebar.querySelectorAll('svg')].find((s) => s.getBoundingClientRect().height > 0)!;
    const main = document.getElementById('main-content')!;
    const h1 = main.querySelector('h1')!;
    const css = getComputedStyle(sidebar);
    return {
      sidebarTop: sidebar.getBoundingClientRect().top,
      sidebarPadTop: parseFloat(css.paddingTop),
      sidebarPadLeft: parseFloat(css.paddingLeft),
      sidebarWidth: sidebar.getBoundingClientRect().width,
      logoTop: logo.getBoundingClientRect().top,
      mainPadTop: parseFloat(getComputedStyle(main).paddingTop),
      mainPadRight: parseFloat(getComputedStyle(main).paddingRight),
      headingTop: h1.getBoundingClientRect().top,
    };
  });
}

const IPADS = [
  { device: 'iPad portrait', size: { width: 820, height: 1180 }, sidebarTop: 8, contentTop: 24 },
  { device: 'iPad landscape', size: { width: 1180, height: 820 }, sidebarTop: 8, contentTop: 28 },
] as const;

test('coach pages opt into the safe-area insets (viewport-fit=cover), Next.js pages and shell pages alike', async ({ browser }) => {
  const page = await coachPage(browser, { width: 820, height: 1180 }, true);
  // /home and /schedule are shell pages (app/(coach-shell), also what worker.ts serves prebuilt); the rest are Next.js's.
  for (const path of ['/home', '/schedule', '/messages', '/clients', '/exercises/new']) {
    await page.goto(path);
    await expect(page.locator('meta[name="viewport"]'), path).toHaveAttribute('content', /viewport-fit=cover/);
    // Merged into the root layout's chrome colours, not instead of them.
    await expect(page.locator('meta[name="theme-color"]').first(), path).toHaveAttribute('content', /^#/);
  }
});

test("public pages keep Safari's own notch margins (no viewport-fit=cover: they don't pad for a notch)", async ({ browser }) => {
  const context = await browser.newContext({ baseURL: WEB_URL });
  const page = await context.newPage();
  for (const path of ['/sign-in', '/privacy', '/terms']) {
    await page.goto(path);
    await expect(page.locator('meta[name="viewport"]'), path).toHaveCount(1);
    await expect(page.locator('meta[name="viewport"]'), path).not.toHaveAttribute('content', /viewport-fit/);
  }
});

for (const { device, size, sidebarTop, contentTop } of IPADS) {
  test(`${device}: with no status bar over the page, the frame is exactly as before`, async ({ browser }) => {
    const page = await coachPage(browser, size, true);
    await page.goto('/home');
    const f = await frame(page);
    expect(f.sidebarPadTop).toBe(sidebarTop);
    expect(f.sidebarPadLeft).toBe(0);
    expect(f.sidebarWidth).toBe(76);
    expect(f.mainPadTop).toBe(contentTop);
  });

  test(`${device}: as a home-screen app, the logo and the page header start well below the status bar`, async ({ browser }) => {
    const page = await coachPage(browser, size, true, { top: STATUS_BAR, bottom: HOME_INDICATOR, left: 0, right: 0 });
    await page.goto('/home');
    const f = await frame(page);
    // The logo: the rail's usual 8 px gap plus 8 more under the bar, so it is never under its blur.
    expect(f.sidebarPadTop).toBe(STATUS_BAR + 16);
    expect(f.logoTop).toBeGreaterThanOrEqual(STATUS_BAR + 16);
    // The page: its usual top gutter, under the bar.
    expect(f.mainPadTop).toBe(contentTop + STATUS_BAR);
    // The hidden "Skip to content" link stays out of sight, not peeking out under the clock.
    const skip = await page.getByRole('link', { name: 'Skip to content' }).boundingBox();
    expect(skip!.y + skip!.height).toBeLessThanOrEqual(0);
    expect(f.headingTop).toBeGreaterThanOrEqual(STATUS_BAR + contentTop);
    // The rail's last item (Terms) stays above the home indicator.
    const terms = await page.getByRole('navigation', { name: 'Main' }).locator('..').getByRole('link', { name: 'Terms' }).boundingBox();
    expect(terms!.y + terms!.height).toBeLessThanOrEqual(size.height - HOME_INDICATOR);
  });
}

test('desktop (1440): no insets, so the frame is exactly as before', async ({ browser }) => {
  const page = await coachPage(browser, { width: 1440, height: 900 }, false);
  await page.goto('/home');
  const f = await frame(page);
  expect(f.sidebarPadTop).toBe(18);
  expect(f.sidebarPadLeft).toBe(14);
  expect(f.sidebarWidth).toBe(232);
  expect(f.mainPadTop).toBe(28);
  expect(f.mainPadRight).toBe(40);
});

test('a phone on its side: the rail column grows past the notch and the page keeps clear of the right inset', async ({ browser }) => {
  const page = await coachPage(browser, { width: 844, height: 390 }, true, { top: 0, bottom: 21, left: 47, right: 47 });
  await page.goto('/home');
  const f = await frame(page);
  expect(f.sidebarWidth).toBe(76 + 47);
  expect(f.sidebarPadLeft).toBe(47);
  expect(f.mainPadRight).toBe(24 + 47);
});

test('iPhone home-screen app: the page starts below the status bar and the tab bar clears the home indicator', async ({ browser }) => {
  const page = await coachPage(browser, { width: 390, height: 844 }, true, { top: 47, bottom: 34, left: 0, right: 0 });
  await page.goto('/home');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const mainPadTop = await page.locator('#main-content').evaluate((el) => parseFloat(getComputedStyle(el).paddingTop));
  expect(mainPadTop).toBe(8 + 47);
  const tabs = page.getByRole('navigation', { name: 'Tabs' });
  const bar = await tabs.boundingBox();
  expect(bar!.y + bar!.height).toBe(844);
  // Every tab sits above the home indicator.
  for (const tab of await tabs.getByRole('link').all()) {
    const box = await tab.boundingBox();
    expect(box!.y + box!.height).toBeLessThanOrEqual(844 - 34);
  }
});
