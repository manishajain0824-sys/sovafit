import { expect, test as base, type Locator, type Page } from '@playwright/test';
import { createUser, serviceClient, signInAdmin, type TestUser } from '../helpers';
import { standInTurnstile } from '../turnstile';

// Visual (screenshot) regression tests of the admin site: docs/runbooks/visual-tests.md. The same rules as the coach
// site's (apps/web/e2e/visual/visual-fixtures.ts): the browser clock is frozen, motion reduced, anything that changes
// by itself masked. The coaches on screen are the fresh database's demo coach and the web suite's made-up
// "Harbor Strength" coach, so run it after the web visual suite on a reset database (scripts/visual-tests.sh does).

const FIXED_NOW = new Date('2025-11-19T10:00:00Z');
const VIEWPORTS = {
  iphone: { width: 390, height: 844 },
  'ipad-portrait': { width: 768, height: 1024 },
  'ipad-landscape': { width: 1024, height: 768 },
  desktop: { width: 1440, height: 900 },
} as const;
type ViewportName = keyof typeof VIEWPORTS;

const test = base.extend<{ motion: void }>({
  motion: [
    async ({ page }, use) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await use();
    },
    { auto: true },
  ],
});

/**
 * Freezes the browser clock. Only after signing in: the Cloudflare check on sign-in never passes with the browser a
 * year behind, so the sign-in screen keeps the real clock (it shows no dates).
 */
async function freeze(page: Page) {
  await page.clock.setFixedTime(FIXED_NOW);
}

async function snap(page: Page, name: string, viewport: ViewportName, mask: Locator[] = []) {
  await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(Array.from(document.images).filter((img) => !img.complete).map((img) => new Promise((r) => { img.onload = r; img.onerror = r; })));
    // Sign-up dates and "last active" come from the real clock (accounts made during the run). A mask hides them but
    // their width still moves the table's columns and line wraps: give every one the same fixed text first.
    for (const t of Array.from(document.querySelectorAll('time'))) t.textContent = '1 Jan 2025';
  });
  await expect(page).toHaveScreenshot(`${name}-${viewport}.png`, {
    fullPage: true,
    mask: [
      page.locator('iframe[src*="challenges.cloudflare.com"], .cf-turnstile, [data-turnstile]'),
      // Sign-up times, last active, and trial days left all move with the real date.
      page.locator('time'),
      page.locator('td').filter({ hasText: /\b(ago|left|days?|today|yesterday|trial ends)\b/i }),
      ...mask,
    ],
  });
}

for (const viewport of ['iphone', 'ipad-landscape', 'desktop'] as const) {
  test(`admin sign-in · ${viewport}`, async ({ page }) => {
    await page.setViewportSize(VIEWPORTS[viewport]);
    await standInTurnstile(page);
    await page.goto('/sign-in');
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeEnabled({ timeout: 30_000 });
    await snap(page, 'admin-sign-in', viewport);
  });
}

// Each test signs in its own admin: two sign-ins with one authenticator code in the same 30 seconds would clash.
async function signedIn(page: Page, path: string, run: () => Promise<void>) {
  const admin: TestUser = await createUser({ role: 'owner', enrolled: true, firstName: 'Vera', lastName: 'Lindqvist' });
  try {
    await signInAdmin(page, admin);
    await freeze(page);
    await page.goto(path);
    await run();
  } finally {
    await serviceClient().auth.admin.deleteUser(admin.id);
  }
}

for (const viewport of ['ipad-landscape', 'desktop'] as const) {
  test(`admin coaches · ${viewport}`, async ({ page }) => {
    await page.setViewportSize(VIEWPORTS[viewport]);
    await signedIn(page, '/coaches', async () => {
      await expect(page.getByRole('heading', { level: 1, name: 'Coaches' })).toBeVisible();
      await snap(page, 'admin-coaches', viewport);
    });
  });

  test(`admin billing · ${viewport}`, async ({ page }) => {
    await page.setViewportSize(VIEWPORTS[viewport]);
    await signedIn(page, '/billing', async () => {
      await expect(page.getByRole('heading', { level: 1, name: 'Billing log' })).toBeVisible();
      await snap(page, 'admin-billing', viewport);
    });
  });
}
