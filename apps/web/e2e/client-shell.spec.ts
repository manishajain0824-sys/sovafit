import { randomUUID } from 'node:crypto';
import { expect, test, type Request } from '@playwright/test';
import { demoWorkspace, freshClient } from './assign-helpers';
import { serviceClient, signInAsCoach } from './helpers';

// The client page is one prebuilt shell (app/(coach-shell)/client-shell, Workers free plan): the address says which
// client and tab, and the browser reads the data with the coach's own token. Moving between the tabs never asks the
// server for a page (no document load, no Next.js navigation request), deep links and Back work, and the bar and
// tabs never flash away while a tab loads.

const admin = serviceClient();
const created: string[] = [];

test.afterAll(async () => {
  for (const id of created) await admin.auth.admin.deleteUser(id);
});

/** Requests for a client page from the server: a full load, or Next.js's in-app navigation (RSC). */
const pageRequest = (r: Request, base: string) =>
  new URL(r.url()).pathname.startsWith(base) && (r.resourceType() === 'document' || r.headers()['rsc'] === '1' || new URL(r.url()).searchParams.has('_rsc'));

test('tabs open in place, deep links and Back work, and a refresh re-reads the data', async ({ page }) => {
  test.slow();
  const workspaceId = await demoWorkspace(admin);
  const clientId = await freshClient(admin, workspaceId, 'Shelly', `Shell${Date.now() % 100000}`);
  created.push(clientId);
  await signInAsCoach(page);
  const base = `/clients/${clientId}`;

  // A deep link straight to a tab, with the calendar's own query.
  await page.goto(`${base}/training?view=week`);
  const tabs = page.getByRole('navigation', { name: 'Client sections' });
  await expect(tabs.getByRole('link', { name: 'Training', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { level: 1, name: /Shelly/ })).toBeVisible();
  await expect(page).toHaveTitle(/^Training · Shelly .* · Clients · Sovafit$/);

  const asked: string[] = [];
  page.on('request', (r) => {
    if (pageRequest(r, base)) asked.push(`${r.method()} ${r.url()} prefetch=${r.headers()['next-router-prefetch'] ?? '-'}`);
  });
  for (const [name, path] of [
    ['Metrics', '/metrics'],
    ['Food', '/food'],
    ['Documents', '/documents'],
    ['Overview', ''],
  ] as const) {
    await tabs.getByRole('link', { name, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${base}${path}$`));
    await expect(tabs.getByRole('link', { name, exact: true })).toHaveAttribute('aria-current', 'page');
    // The bar stays while the tab loads.
    await expect(page.getByRole('heading', { level: 1, name: /Shelly/ })).toBeVisible();
  }
  await expect(page.getByRole('heading', { name: 'Documents' })).toHaveCount(0);
  expect(asked).toEqual([]);

  // Settings from the bar's ⋯, also in place.
  await page.getByRole('button', { name: 'More for this client' }).click();
  await page.getByRole('menuitem', { name: 'Client settings' }).click();
  await expect(page).toHaveURL(new RegExp(`${base}/settings$`));
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await expect(page).toHaveTitle(/^Settings · Shelly/);
  expect(asked).toEqual([]);

  // Back leaves Settings for the tab before it.
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`${base}$`));
  await expect(tabs.getByRole('link', { name: 'Overview', exact: true })).toHaveAttribute('aria-current', 'page');

  // A reload of a tab's address is the same page.
  await page.goto(`${base}/documents`);
  await expect(page.getByRole('heading', { name: 'Documents' })).toBeVisible();
  const docs = await admin
    .from('client_documents')
    .insert({ workspace_id: workspaceId, client_id: clientId, name: 'Shell test.pdf', content_type: 'application/pdf', size_bytes: 10, storage_path: `${workspaceId}/${clientId}/${randomUUID()}.pdf` })
    .select('id')
    .single();
  if (docs.error) throw docs.error;
  await page.reload();
  await expect(page.getByText('Shell test.pdf')).toBeVisible();
});

test('the remembered calendar view comes from its cookie (decoded), without the browser\'s own copy', async ({ page }) => {
  const workspaceId = await demoWorkspace(admin);
  const clientId = await freshClient(admin, workspaceId, 'Vee', `View${Date.now() % 100000}`);
  created.push(clientId);
  await signInAsCoach(page);
  await page.goto(`/clients/${clientId}/training`);
  const views = page.getByRole('navigation', { name: 'Calendar view' });
  await views.getByRole('link', { name: '4 weeks', exact: true }).click();
  await expect(views.getByRole('link', { name: '4 weeks', exact: true })).toHaveAttribute('aria-current', 'page');
  // Only the cookie is left (stored-view.ts writes it encoded: "<coach id>%3A4w").
  await page.evaluate(() => window.localStorage.clear());
  await page.goto(`/clients/${clientId}/training`);
  await expect(page.locator('[data-date]').first()).toBeAttached();
  expect(await page.locator('[data-date]').count()).toBe(28);
});

test('old client links still land on their tab', async ({ page }) => {
  const workspaceId = await demoWorkspace(admin);
  const clientId = await freshClient(admin, workspaceId, 'Olde', `Link${Date.now() % 100000}`);
  created.push(clientId);
  await signInAsCoach(page);
  await page.goto(`/clients/${clientId}?month=2026-11`);
  await expect(page).toHaveURL(new RegExp(`/clients/${clientId}/training\\?month=2026-11$`));
  await page.goto(`/clients/${clientId}/body`);
  await expect(page).toHaveURL(new RegExp(`/clients/${clientId}/metrics$`));
  await expect(page.getByRole('navigation', { name: 'Client sections' }).getByRole('link', { name: 'Metrics', exact: true })).toHaveAttribute('aria-current', 'page');
});

// Quarantined 20 Dec: flaky on unrelated PRs and main CI (3 hits 16/19/20 Dec, see ~/sovafit-ops/flakes.log). Body kept; fix the race, then restore `test`.
test.fixme('opened from Home it starts at the top, and Back returns to where Home was', async ({ page }) => {
  test.slow();
  await page.setViewportSize({ width: 390, height: 640 });
  const workspaceId = await demoWorkspace(admin);
  const last = `Top${Date.now() % 100000}`;
  const clientId = await freshClient(admin, workspaceId, 'Scrolly', last);
  created.push(clientId);
  await signInAsCoach(page);
  await page.goto('/home');
  const list = page.getByRole('list', { name: 'Clients who need attention' });
  await expect(list).toBeVisible();
  // The lowest row Home shows as it is (no "Show all": Home draws the list short again when it comes back, so a row
  // only "Show all" revealed would be gone, and so would the height to land at). The client made here keeps the list
  // from being empty; on a shared CI workspace it may sit behind "Show all".
  const row = list.getByRole('listitem').last().locator('a[href^="/clients/"]').first();
  const href = await row.getAttribute('href');
  expect(href).toMatch(/^\/clients\/[0-9a-f-]{36}$/);
  await row.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, 120));
  const homeY = await page.evaluate(() => window.scrollY);
  expect(homeY).toBeGreaterThan(0);
  await expect(row).toBeInViewport();
  // The row sits below the first screen, so seeing it again after Back means Home kept its place (not the top).
  const rowTop = await row.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
  expect(rowTop).toBeGreaterThan(640);

  await row.click();
  await expect(page).toHaveURL(new RegExp(`${href}$`));
  await expect(page.getByRole('navigation', { name: 'Client sections' })).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);

  await page.goBack();
  await expect(page).toHaveURL(/\/home$/);
  // Where Home was, by the row the coach tapped rather than exact pixels: on the shared CI workspace other tests change
  // Home's rows between the two visits, so its height (and the restored scrollY) can move by a row (flaked 16, 19 Dec).
  // Pinned to the client tapped (not "the last row", which could be a different one after Back), and not at the top.
  await expect(list.locator(`a[href="${href}"]`).first()).toBeInViewport();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
});
