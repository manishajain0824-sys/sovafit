import { expect, test, type Page } from '@playwright/test';
import { signOutFromProfile, fillSignIn } from './helpers';
import { refuseTurnstile } from './turnstile';

const PASSWORD = 'demo-password-123';

async function signIn(page: Page, email: string, password: string) {
  await fillSignIn(page, email, password);
}

test('demo coach signs in and lands on /home with the workspace name', async ({ page }) => {
  await signIn(page, 'coach@demo.local', PASSWORD);
  await expect(page).toHaveURL(/\/home$/);
  // The 96 px rail has no room for the workspace name (painter G7); it stays in the sidebar markup.
  await expect(page.locator('[data-coach-sidebar]').getByText('Demo Coaching')).toBeAttached();
});

test('Continue stays disabled while the Cloudflare check has not loaded', async ({ page }) => {
  const asked = await refuseTurnstile(page);
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill('coach@demo.local');
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await expect.poll(asked).toBeGreaterThan(0);
  // Long enough for an answer to have come (the stand-in needs 50 ms): still disabled, and Enter sends nothing.
  await page.waitForTimeout(1000);
  await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeDisabled();
  await page.getByLabel('Password', { exact: true }).press('Enter');
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.locator('input[name="cf-turnstile-response"]')).toHaveValue('');
});

test('wrong password shows a generic error', async ({ page }) => {
  await signIn(page, 'coach@demo.local', 'wrong-password');
  await expect(page.getByText('Wrong email or password.')).toBeVisible();
  await expect(page).toHaveURL(/\/sign-in/);
  // Only the password clears, so the coach can just retype it.
  await expect(page.getByLabel('Email')).toHaveValue('coach@demo.local');
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue('');
});

test('unknown email shows the same error', async ({ page }) => {
  await signIn(page, 'nobody@demo.local', 'wrong-password');
  await expect(page.getByText('Wrong email or password.')).toBeVisible();
});

test('visiting /clients signed out redirects to /sign-in', async ({ page }) => {
  await page.goto('/clients');
  await expect(page).toHaveURL(/\/sign-in/);
});

test('a client account sees the coaches-only message', async ({ page }) => {
  await signIn(page, 'client@demo.local', PASSWORD);
  await expect(page.getByRole('heading', { name: /This dashboard is for coaches/ })).toBeVisible();
});

test('coach can sign out from Profile, after a check', async ({ page }) => {
  await signIn(page, 'coach@demo.local', PASSWORD);
  await expect(page).toHaveURL(/\/home$/);
  await page.goto('/profile');
  // "Stay signed in" changes nothing.
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  const check = page.getByRole('dialog', { name: 'Sign out?' });
  await expect(check).toBeVisible();
  await check.getByRole('button', { name: 'Stay signed in' }).click();
  await expect(check).toBeHidden();
  await expect(page).toHaveURL(/\/profile$/);
  await signOutFromProfile(page);
  await expect(page).toHaveURL(/\/sign-in/);
  await page.goto('/clients');
  await expect(page).toHaveURL(/\/sign-in/);
});

test('sign-out redirects with a relative address, so it never points at the server bind address (0.0.0.0)', async ({ page }) => {
  await signIn(page, 'coach@demo.local', PASSWORD);
  await expect(page).toHaveURL(/\/home$/);
  const res = await page.request.post('/auth/sign-out', { maxRedirects: 0 });
  expect(res.status()).toBe(303);
  expect(res.headers()['location']).toBe('/sign-in');
  // The light refresh's paint hint (lib/light-refresh.ts) goes too, so the next coach on this browser starts clean.
  expect(res.headers()['set-cookie']).toMatch(/(^|\n|, )ct-look=;/);
});

test('the eye button shows and hides the password', async ({ page }) => {
  await page.goto('/sign-in');
  const field = page.getByLabel('Password', { exact: true });
  await field.fill('secret-123');
  await expect(field).toHaveAttribute('type', 'password');
  const eye = page.getByRole('button', { name: 'Show password' });
  await expect(eye).toHaveAttribute('aria-pressed', 'false');
  const box = await eye.boundingBox();
  expect(box!.width).toBeGreaterThanOrEqual(44);
  expect(box!.height).toBeGreaterThanOrEqual(44);
  await eye.click();
  await expect(field).toHaveAttribute('type', 'text');
  await expect(eye).toHaveAttribute('aria-pressed', 'true');
  await eye.click();
  await expect(field).toHaveAttribute('type', 'password');
});

test("a page that can't ask whether the coach is signed in stays shut and offers to try again; it is not a sign-out", async ({ page }) => {
  await signIn(page, 'coach@demo.local', PASSWORD);
  await expect(page).toHaveURL(/\/home$/);
  await expect(page.getByRole('navigation').first()).toBeVisible();
  const problem = page.getByText("We couldn't load this. Try again.");
  for (const answer of ['dropped', '503'] as const) {
    await page.route('**/auth/v1/**', (route) => (answer === 'dropped' ? route.abort('connectionfailed') : route.fulfill({ status: 503, body: 'unavailable' })));
    // Nothing of the page may be asked for either. The page being left may still be loading: count from the new one.
    const read: string[] = [];
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) read.length = 0;
    });
    page.on('request', (r) => {
      if (r.url().includes('/rest/v1/')) read.push(r.url());
    });
    await page.goto('/activity');
    await expect(problem).toBeVisible();
    await expect(page).toHaveURL(/\/activity$/);
    await expect(page.getByRole('heading', { name: 'Activity' })).toHaveCount(0);
    expect(read).toEqual([]);
    page.removeAllListeners('request');
    page.removeAllListeners('framenavigated');
    await page.unroute('**/auth/v1/**');
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('heading', { name: 'Activity' })).toBeVisible();
    await expect(problem).toBeHidden();
  }
});

test('signed out: the page asked for opens after signing in', async ({ page }) => {
  await page.goto('/profile');
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fprofile$/);
  await fillSignIn(page, 'coach@demo.local', PASSWORD, '/profile');
  await expect(page).toHaveURL(/\/profile$/);
});
