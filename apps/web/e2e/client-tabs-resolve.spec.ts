import { expect, test } from '@playwright/test';
import { demoWorkspace, freshClient } from './assign-helpers';
import { serviceClient, signInAsCoach } from './helpers';

// Every tab on a client's page opens a real page, never a 404. The Forms tab once linked to
// /clients/<id>/assessments/forms, which doesn't exist; that old address now redirects to the Forms tab.
// Each CI shard starts from an empty database: the test makes its own client.

const admin = serviceClient();
const created: string[] = [];

test.afterAll(async () => {
  for (const id of created) await admin.auth.admin.deleteUser(id);
});

const TABS = [
  { name: 'Training', path: '/training' },
  { name: 'Metrics', path: '/metrics' },
  { name: 'Limitations & injuries', path: '/limitations' },
  { name: 'Food', path: '/food' },
  { name: 'Nutrition', path: '/nutrition' },
  { name: 'Documents', path: '/documents' },
  { name: 'Forms', path: '/forms' },
  { name: 'Overview', path: '' },
];

test('every client tab opens its page (no 404), and the old Forms tab address redirects', async ({ page }) => {
  test.slow();
  const workspaceId = await demoWorkspace(admin);
  const clientId = await freshClient(admin, workspaceId, 'Tabby', `Tabs${Date.now() % 100000}`);
  created.push(clientId);
  await signInAsCoach(page);
  const base = `/clients/${clientId}`;
  await page.goto(base);
  const tabs = page.getByRole('navigation', { name: 'Client sections' });
  await expect(tabs.getByRole('link')).toHaveText(['Overview', ...TABS.filter((t) => t.path).map((t) => t.name)]);

  for (const t of TABS) {
    const link = tabs.getByRole('link', { name: t.name, exact: true });
    await expect(link).toHaveAttribute('href', `${base}${t.path}`);
    await link.click();
    await expect(page).toHaveURL(new RegExp(`${base}${t.path}$`));
    await expect(link).toHaveAttribute('aria-current', 'page');
    await expect(page.getByText('This page could not be found')).toHaveCount(0);
    // The server answers the tab's address itself (a reload or a shared link), not only the in-app navigation.
    expect((await page.request.get(`${base}${t.path}`)).status(), `${t.name} tab`).toBe(200);
  }

  // Bookmarks and links from when the Forms tab pointed at the wrong address.
  const old = await page.request.get(`${base}/assessments/forms`, { maxRedirects: 0 });
  expect(old.status()).toBe(308);
  expect(old.headers()['location']).toBe(`${base}/forms`);
  await page.goto(`${base}/assessments/forms`);
  await expect(page).toHaveURL(new RegExp(`${base}/forms$`));
  await expect(tabs.getByRole('link', { name: 'Forms', exact: true })).toHaveAttribute('aria-current', 'page');
});
