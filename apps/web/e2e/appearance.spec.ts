import { expect, test } from '@playwright/test';
import { signInAsCoach } from './helpers';

// Profile › Appearance (TH7): the coach site starts Dark; Match my device / Light / Dark applies at once and is kept
// for this browser in a cookie, so the server writes <html data-theme> into the first HTML (no flash on load).

const BG = { dark: 'rgb(23, 25, 27)', light: 'rgb(240, 240, 237)' };

test('the coach site is dark by default, and the server HTML already says so', async ({ page }) => {
  await signInAsCoach(page);
  const html = await (await page.request.get('/home')).text();
  expect(html).toMatch(/<html[^>]*data-theme="dark"/);
  expect(html).toContain('name="theme-color" content="#17191B"');
  await page.goto('/home');
  await expect(page.locator('body')).toHaveCSS('background-color', BG.dark);
});

test('Appearance switches at once and the choice survives a reload with no flash', async ({ page }) => {
  await signInAsCoach(page);
  await page.goto('/profile');
  const group = page.getByRole('radiogroup', { name: 'Appearance' });
  await expect(group.getByRole('radio', { name: 'Dark' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByText('Dark is the default on the coach site. Saved for this browser.')).toBeVisible();

  await group.getByRole('radio', { name: 'Light' }).click();
  // No Save: the page turns light straight away.
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.locator('body')).toHaveCSS('background-color', BG.light);

  // The server draws the next page light from its first byte (the cookie), so there is no dark flash first.
  const html = await (await page.request.get('/clients')).text();
  expect(html).toMatch(/<html[^>]*data-theme="light"/);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.getByRole('radiogroup', { name: 'Appearance' }).getByRole('radio', { name: 'Light' })).toHaveAttribute('aria-checked', 'true');

  // Match my device follows the computer's setting through CSS.
  await page.getByRole('radiogroup', { name: 'Appearance' }).getByRole('radio', { name: 'Match my device' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'system');
  // The browser bar colour follows too, at once: a light and a dark theme-color by media query.
  await expect(page.locator('meta[name="theme-color"][media]')).toHaveCount(2);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('body')).toHaveCSS('background-color', BG.dark);
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('body')).toHaveCSS('background-color', BG.light);

  // Keyboard: arrow keys move the choice (a radio group).
  await page.getByRole('radio', { name: 'Match my device' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

// Light-theme refresh (lib/light-refresh.ts): internal accounts only. The demo coach is not internal, so a planted
// ct-look paint hint must be undone as soon as the switch answers: no data-look, the hint cookie gone, Dark again.
test('light refresh is off for a coach outside the internal list, even with a stale hint cookie', async ({ page, context, baseURL }) => {
  await signInAsCoach(page);
  // Leave the signed-in page first, so its own switch check can't clear the hint before the request below.
  await page.goto('about:blank');
  // The dark refresh's own hint (lib/dark-refresh.ts) too.
  await context.addCookies([{ name: 'ct-look', value: 'refresh', url: baseURL! }, { name: 'ct-look-dark', value: 'refresh', url: baseURL! }]);
  // The server paints from the hint (Match my device, data-look)…
  const html = await (await page.request.get('/clients')).text();
  expect(html).toMatch(/<html[^>]*data-look="refresh"/);
  expect(html).toMatch(/<html[^>]*data-look-dark="refresh"/);
  // …and the page corrects itself once it knows the coach.
  await page.goto('/clients');
  await expect(page.locator('html')).not.toHaveAttribute('data-look', /./);
  await expect(page.locator('html')).not.toHaveAttribute('data-look-dark', /./);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect.poll(async () => (await context.cookies()).some((c) => c.name === 'ct-look' || c.name === 'ct-look-dark')).toBe(false);
  await expect(page.locator('body')).toHaveCSS('background-color', BG.dark);
});
