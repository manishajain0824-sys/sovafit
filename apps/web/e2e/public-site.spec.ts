import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// The public site (sovafit.app) before launch: hidden behind the preview cookie. The web server treats 127.0.0.1 as
// the root domain (MARKETING_DEV_HOST, playwright.config.ts), while the coach site's tests use localhost.
const port = process.env.E2E_WEB_PORT ?? '3000';
const SITE = `http://127.0.0.1:${port}`;
// Must match MARKETING_PREVIEW_TOKEN in playwright.config.ts (override with E2E_PREVIEW_TOKEN to run against another server).
const E2E_PREVIEW_TOKEN = process.env.E2E_PREVIEW_TOKEN ?? 'e2e-preview-token-0123456789abcdef';

const PAGES: [path: string, heading: RegExp][] = [
  ['/', /Any app can log a workout/],
  ['/pricing', /Pay for the clients you coach/],
  ['/features', /What you and your clients get/],
  ['/gyms', /Gym plans are coming soon/],
  // Request access while billing is off, the trial page while it is on (coach-signup.spec.ts switches it on briefly, and may run alongside).
  ['/signup', /Start your free trial|Request access/],
  ['/contact', /Talk to us/],
  ['/about', /About Sovafit/],
  ['/terms', /^Terms of Service$/],
  ['/privacy', /Privacy/],
  ['/refund', /Refund/],
  ['/delete-account', /Delete your Sovafit account/],
];

async function preview(page: Page) {
  await page.goto(`${SITE}/?preview=${E2E_PREVIEW_TOKEN}`);
  // The token is swapped for an httpOnly cookie and dropped from the address.
  await expect(page).toHaveURL(`${SITE}/`);
}

async function seriousA11y(page: Page): Promise<string[]> {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  return r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
}

test('hidden by default: the root domain still sends visitors to the coach site', async ({ request }) => {
  const res = await request.get(`${SITE}/pricing`, { maxRedirects: 0 });
  expect(res.status()).toBe(307);
  expect(res.headers().location).toBe('https://coach.sovafit.app/pricing');
  const wrong = await request.get(`${SITE}/?preview=wrong-token-0123456789abcdef`, { maxRedirects: 0 });
  expect(wrong.status()).toBe(307);
});

test('the legal pages show their "short version" box on a desktop', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await preview(page);
  for (const path of ['/terms', '/privacy', '/refund']) {
    await page.goto(`${SITE}${path}`);
    await expect(page.getByRole('heading', { name: 'The short version' }), path).toBeVisible();
  }
});

test('with the preview link every page renders, says noindex, and fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await preview(page);
  for (const [path, heading] of PAGES) {
    const res = await page.goto(`${SITE}${path}`);
    expect(res?.status(), path).toBe(200);
    expect(res?.headers()['x-robots-tag'], path).toBe('noindex, nofollow');
    await expect(page.getByRole('heading', { level: 1, name: heading }), path).toBeVisible();
    await expect(page.locator('meta[name="robots"]'), path).toHaveAttribute('content', /noindex/);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(wide, `${path} is wider than the phone`).toBe(false);
  }
});

test('the coach site is unchanged: /pricing on localhost is not the public site', async ({ request }) => {
  const res = await request.get(`http://localhost:${port}/marketing/pricing`, { maxRedirects: 0 });
  expect(res.status()).toBe(404);
});

test('pricing calculator: plans, yearly prices and the India override', async ({ page }) => {
  await preview(page);
  await page.goto(`${SITE}/pricing`);
  const result = page.locator('[class*="res"]').first();
  await expect(result).toContainText('Pro');
  await expect(result).toContainText('$39');
  await page.getByRole('button', { name: /Yearly/ }).click();
  await expect(result).toContainText('$390');
  await page.getByRole('button', { name: /Solo/ }).click();
  await expect(result).toContainText('$290');
  await page.getByRole('button', { name: /50\+/ }).click();
  await expect(result).toContainText('Let’s talk');
  await expect(result.getByRole('link', { name: 'Contact us' })).toHaveAttribute('href', '/contact');

  await page.goto(`${SITE}/pricing?region=in`);
  await expect(page.locator('[class*="res"]').first()).toContainText('₹1,999');
  // Site links keep the override.
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Features' })).toHaveAttribute('href', '/features?region=in');
});

// Legal review (29 Nov 2026): no popularity badge, no GST or payment claims until SITE_GST_REGISTERED /
// SITE_CHECKOUT_LIVE are set (unset in playwright.config.ts), and only claims the product backs up.
test('copy makes only claims that are true today', async ({ page }) => {
  await preview(page);
  const banned = [
    /Most coaches/,
    /GST/,
    /Pay by card|UPI AutoPay|processed securely|Cancel any time from Settings|Change plans from Settings|Upgrades start right away/,
    /Works offline/,
    /every feature in every plan|Everything is in every plan|no locked features/i,
    /nothing is ever deleted/i,
    /never your notes/,
  ];
  for (const path of ['/', '/pricing', '/features', '/gyms', '/signup', '/about']) {
    for (const region of ['us', 'in']) {
      await page.goto(`${SITE}${path}?region=${region}`);
      // Includes closed FAQ answers.
      const text = await page.locator('body').textContent();
      for (const re of banned) expect(text, `${path}?region=${region}`).not.toMatch(re);
    }
  }
  await page.goto(`${SITE}/pricing?region=in`);
  await expect(page.getByText(/Paid plans open soon\./).first()).toBeVisible();
  await expect(page.getByText('Nothing is deleted if you change plans')).toBeVisible();
  await page.goto(`${SITE}/refund`);
  // The sentence sits in the intro paragraph; id="delivery" is on the section heading only.
  await expect(page.getByText(/Nothing is shipped/).first()).toBeVisible();
  await expect(page.locator('#delivery')).toBeVisible();
  await page.goto(`${SITE}/`);
  await expect(page.getByText('Log without signal')).toBeVisible();
  await page.goto(`${SITE}/features`);
  await expect(page.getByText(/doesn’t diagnose or replace medical advice/)).toBeVisible();
});

test('forms: request access, contact and gym plans have labelled fields; Log in goes to the coach site', async ({ page }) => {
  await preview(page);
  await page.goto(`${SITE}/signup`);
  // Request access while billing is off, the trial form while it is on (coach-signup.spec.ts switches it on briefly and
  // may run alongside). Both forms have these labelled fields.
  const form = page.getByRole('form', { name: /Start your free trial|Request access/ });
  for (const label of ['Your name', 'Business name', 'Email']) await expect(form.getByLabel(label, { exact: true })).toBeVisible();
  await expect(form.getByRole('button', { name: /Start free trial|Request access/ })).toBeVisible();
  // While billing is off the page is "Request access" and must not promise a trial or say no card is needed.
  if (await page.getByRole('form', { name: 'Request access' }).count()) {
    await expect(page.getByText(/After 30 days/)).toHaveCount(0);
    await expect(page.getByText(/No card needed/i)).toHaveCount(0);
  }
  await page.goto(`${SITE}/contact`);
  await expect(page.getByRole('form', { name: 'Send us a message' }).getByLabel('Message')).toBeVisible();
  await page.goto(`${SITE}/gyms`);
  await expect(page.getByRole('form', { name: 'Get notified about gym plans' }).getByLabel('Email address')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Log in' }).first()).toHaveAttribute('href', 'https://coach.sovafit.app/sign-in');
});

// One test per page: an axe pass takes 4-5 s on a CI runner, so all nine pages in one test ran past its 30 s budget.
test.describe('no serious accessibility problems', () => {
  for (const [path, heading] of PAGES) {
    test(`on ${path}`, async ({ page }) => {
      await preview(page);
      await page.goto(`${SITE}${path}`);
      await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
      expect(await seriousA11y(page), path).toEqual([]);
    });
  }
});
