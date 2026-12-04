import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { COACH_STATE, WEB_URL } from './helpers';

// Luis (iPad, 2026-12-04): on every page but Home the notification bell sat on the rail's owl, pushing it off the rail's
// left edge. On iPad the bell is now in each main page's header (as on the redesigned Home and on an iPhone) and the rail
// shows the owl alone, centred.

const SIZES = [
  { device: 'iPad portrait', width: 820, height: 1180 },
  { device: 'iPad landscape', width: 1180, height: 820 },
] as const;
const PAGES = ['/clients', '/workouts', '/messages', '/home'] as const;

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
    for (const path of PAGES) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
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
