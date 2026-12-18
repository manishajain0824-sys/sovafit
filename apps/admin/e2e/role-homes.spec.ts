import { expect, test } from '@playwright/test';
import { createUser, signInAdmin, type AdminRole } from './helpers';

const MAIN: Record<AdminRole, string> = { owner: 'business', support: 'support', readonly: 'health' };
// A tab each role may not open (owners have all six).
const REFUSED: Partial<Record<AdminRole, string>> = { support: 'business', readonly: 'billing' };
// Pages whose tab the role lacks: the tablet rail has no sub-links, so a Home must link to them.
const FALLBACK: Partial<Record<AdminRole, Array<[home: string, link: string]>>> = {
  support: [['support', 'Overview']],
  readonly: [['business', 'Clients'], ['business', 'Coaches']],
};

for (const role of ['owner', 'support', 'readonly'] as const) {
  test(`${role}: / opens its Home, other roles' pages are refused`, async ({ page }) => {
    const admin = await createUser({ role, enrolled: true });
    await signInAdmin(page, admin);
    await page.goto('/');
    await expect(page).toHaveURL(new RegExp(`/home/${MAIN[role]}$`));

    await page.setViewportSize({ width: 1024, height: 768 });
    for (const [home, link] of FALLBACK[role] ?? []) {
      await page.goto(`/home/${home}`);
      await expect(page.getByRole('main').getByRole('link', { name: link, exact: true })).toBeVisible();
    }

    if (role !== 'owner') {
      await page.goto('/home/health');
      await expect(page.getByRole('link', { name: 'Billing log' })).toHaveCount(0);
    }
    if (role === 'readonly') {
      await page.goto('/home/business');
      await expect(page.getByRole('region', { name: 'Daily check' })).toBeVisible();
      await expect(page.getByText('Sample data')).toHaveCount(0);
    }

    const tab = REFUSED[role];
    if (tab) {
      await page.goto(`/home/${tab}`);
      await expect(page).toHaveURL(/\/not-authorised\?reason=role$/);
    }
    await page.goto('/gallery');
    if (role === 'owner') await expect(page.getByRole('heading', { level: 1, name: 'Component gallery' })).toBeVisible();
    else await expect(page).toHaveURL(/\/not-authorised\?reason=role$/);
  });
}

test('an unknown Home tab is a 404', async ({ page }) => {
  const owner = await createUser({ role: 'owner', enrolled: true });
  await signInAdmin(page, owner);
  const res = await page.goto('/home/xyz');
  expect(res?.status()).toBe(404);
});

test('Home keeps the week or month choice, and no Home shows sample data', async ({ page }) => {
  const owner = await createUser({ role: 'owner', enrolled: true });
  await signInAdmin(page, owner);
  await page.goto('/home/business');
  await page.getByRole('navigation', { name: 'Compare by' }).getByRole('link', { name: 'This month' }).click();
  await expect(page).toHaveURL(/period=month$/);
  await page.goto('/home/business');
  await expect(page.getByRole('navigation', { name: 'Compare by' }).getByRole('link', { name: 'This month' })).toHaveAttribute('aria-current', 'page');
  for (const tab of ['business', 'support', 'billing', 'content', 'health', 'growth']) {
    await page.goto(`/home/${tab}`);
    await expect(page.getByRole('main')).not.toContainText(/sample/i);
  }
});
