import { expect, test } from '@playwright/test';
import { signInAsCoach } from './helpers';

// The privacy policy and terms are public (linked from the App Store and the sign-in screens), and every surface links
// them. Help on the coach website is a page (help.spec.ts).

for (const [path, heading, other, draft] of [
  ['/privacy', 'Privacy policy', 'Terms', false],
  ['/terms', 'Terms of use', 'Privacy', true],
] as const) {
  test(`${path} loads signed out`, async ({ page }) => {
    const res = await page.goto(path);
    expect(res?.status()).toBe(200);
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    await expect(page.getByText(/Last updated /)).toBeVisible();
    await expect(page.getByText(/· Draft: under review/)).toHaveCount(draft ? 1 : 0);
    await expect(page.getByRole('link', { name: 'support@sovafit.app' }).first()).toHaveAttribute('href', 'mailto:support@sovafit.app');
    const nav = page.getByRole('navigation', { name: 'Legal' });
    await expect(nav.getByRole('link', { name: other, exact: true })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/sign-in');
    await expect(page).toHaveTitle(`${heading} · Sovafit`);
  });
}

test('the privacy policy has the short version and every section', async ({ page }) => {
  await page.goto('/privacy');
  await expect(page.getByText('The short version')).toBeVisible();
  for (const h of ['Who we are', 'What we collect', 'Who can see it', 'Apple Health and Health Connect', 'Services we use', 'Deleting your data', 'Your rights']) {
    await expect(page.getByRole('heading', { level: 2, name: h })).toBeVisible();
  }
});

test('the proxy lets only the legal pages through without a session', async ({ page }) => {
  await page.goto('/privacy-and-more');
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fprivacy-and-more$/);
  await page.goto('/terms/anything');
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fterms%2Fanything$/);
});

test('the sign-in page links both pages', async ({ page }) => {
  await page.goto('/sign-in');
  const links = page.getByRole('navigation', { name: 'Legal' });
  await expect(links.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy');
  await expect(links.getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/terms');
  await links.getByRole('link', { name: 'Privacy' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Privacy policy' })).toBeVisible();
});

test('the coach sidebar has Help (a page) and the legal footer', async ({ page }) => {
  await signInAsCoach(page);
  const sidebar = page.locator('[data-coach-sidebar]');
  await expect(sidebar.getByRole('link', { name: 'Help' })).toHaveAttribute('href', '/help');
  const footer = sidebar.getByRole('navigation', { name: 'Legal' });
  await expect(footer.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy');
  await expect(footer.getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/terms');
});
