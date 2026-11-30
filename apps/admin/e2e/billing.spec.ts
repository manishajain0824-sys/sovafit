import { expect, test } from '@playwright/test';
import { auditActions, createUser, lit, seedClient, seedCoach, signInAdmin, sql, tag, type Coach } from './helpers';

// Coach billing in the admin site (billing spec section 9, before payments go live): Coaches list plan, seats and flags,
// the coach page's Billing panel, the Billing log with its CSV download, and the Overview billing panels.

/** A coach on a trial ending in 2 days, custom limit 5, with 5 clients of whom 1 is paused: 4 of 5 seats in use. */
async function seedNearLimitCoach(t: string): Promise<{ coach: Coach; pausedName: string }> {
  const coach = await seedCoach('Nora', `Near${t}`, `Near Gym ${t}`);
  const clients = [];
  for (const n of ['One', 'Two', 'Three', 'Four', 'Five']) clients.push(await seedClient(coach.workspaceId, n, `C${t}`));
  sql(`insert into public.paused_clients (workspace_id, user_id) values (${lit(coach.workspaceId)}, ${lit(clients[4]!.id)})`);
  sql(`update public.workspace_billing set client_limit_override = 5, market = 'inr',
         trial_ends_at = now() + interval '2 days 1 hour' where workspace_id = ${lit(coach.workspaceId)}`);
  return { coach, pausedName: `Five C${t}` };
}

test('coaches list shows plan, seats and flags, and filters by flag', async ({ page }) => {
  const t = tag();
  const { coach } = await seedNearLimitCoach(t);
  const calm = await seedCoach('Cal', `Calm${t}`, `Calm Gym ${t}`);
  const admin = await createUser({ role: 'readonly', enrolled: true });
  await signInAdmin(page, admin);
  await page.goto('/coaches');

  const row = page.getByRole('row', { name: new RegExp(`Nora Near${t}`) });
  await expect(row).toContainText('Trial');
  await expect(row).toContainText('India (INR)');
  await expect(row).toContainText('4 / 5');
  await expect(row).toContainText('1 paused');
  await expect(row).toContainText('Near limit');
  await expect(row).toContainText('Trial ends in 2 days');
  await expect(page.getByRole('row', { name: new RegExp(`Cal Calm${t}`) })).toContainText('0 / 15');

  await page.getByRole('link', { name: 'Near limit', exact: true }).click();
  await expect(page).toHaveURL(/flag=near_limit/);
  await expect(page.getByRole('row', { name: new RegExp(`Nora Near${t}`) })).toBeVisible();
  await expect(page.getByRole('row', { name: new RegExp(`Cal Calm${t}`) })).toHaveCount(0);
  await page.goto('/coaches?flag=over_limit');
  await expect(page.getByRole('row', { name: new RegExp(`Nora Near${t}`) })).toHaveCount(0);
  expect(coach.id && calm.id).toBeTruthy();
});

test('coach page shows the Billing panel with paused clients', async ({ page }) => {
  const t = tag();
  const { coach, pausedName } = await seedNearLimitCoach(t);
  const admin = await createUser({ role: 'readonly', enrolled: true });
  await signInAdmin(page, admin);
  await page.goto(`/coaches/${coach.id}`);

  const billing = page.getByRole('region', { name: `Billing · Near Gym ${t}` });
  await expect(billing).toContainText('Trial');
  await expect(billing).toContainText('India (INR)');
  await expect(billing).toContainText('5 (custom)');
  await expect(billing).toContainText('4 of 5');
  await expect(billing).toContainText('Near limit');
  await expect(billing.getByRole('link', { name: pausedName })).toBeVisible();
  await expect(billing).toContainText('Not comped');
  await expect(billing).toContainText('No payments yet');
});

test('a comped coach shows unlimited and the reason', async ({ page }) => {
  const t = tag();
  const coach = await seedCoach('Pat', `Partner${t}`, `Partner Gym ${t}`);
  sql(`update public.workspace_billing set status = 'comped', comp_reason = 'Partner' where workspace_id = ${lit(coach.workspaceId)}`);
  const admin = await createUser({ role: 'readonly', enrolled: true });
  await signInAdmin(page, admin);
  await page.goto(`/coaches/${coach.id}`);
  const billing = page.getByRole('region', { name: `Billing · Partner Gym ${t}` });
  await expect(billing).toContainText('Unlimited');
  await expect(billing).toContainText('Comped · Partner · no end date');
  await expect(billing).toContainText('No paused clients');
});

test('billing log lists events newest first, filters by type and downloads an audited CSV', async ({ page }) => {
  const t = tag();
  const coach = await seedCoach('Lou', `Log${t}`, `Log Gym ${t}`);
  sql(`insert into public.billing_events (razorpay_event_id, event_type, payload, workspace_id, workspace_name, received_at, processed_at, error, attempts)
       values ('ev-${t}-1', 'e2e.${t}.activated', '{}', ${lit(coach.workspaceId)}, 'Log Gym ${t}', now() - interval '1 hour', now(), null, 1),
              ('ev-${t}-2', 'e2e.${t}.failed', '{}', ${lit(coach.workspaceId)}, 'Log Gym ${t}', now(), null, '=bad amount', 3)`);
  const admin = await createUser({ role: 'readonly', enrolled: true });
  await signInAdmin(page, admin);
  await page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name: 'Billing log' }).click();
  await expect(page).toHaveURL(/\/billing$/);

  await page.getByLabel('Coach').selectOption({ label: `Log Gym ${t}` });
  await page.getByRole('button', { name: 'Show' }).click();
  await expect(page).toHaveURL(new RegExp(`ws=${coach.workspaceId}`));
  const rows = page.getByRole('row').filter({ hasText: `e2e.${t}` });
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText(`e2e.${t}.failed`);
  await expect(rows.nth(0)).toContainText('Error');
  await expect(rows.nth(0)).toContainText('=bad amount');
  await expect(rows.nth(1)).toContainText('Processed');

  await page.getByLabel('Type').selectOption(`e2e.${t}.activated`);
  await page.getByRole('button', { name: 'Show' }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows.nth(0)).toContainText(`e2e.${t}.activated`);

  expect(auditActions({ adminId: admin.id })).toEqual([]);
  const href = await page.getByRole('link', { name: 'Download CSV' }).getAttribute('href');
  const res = await page.request.get(href!);
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toContain('text/csv');
  expect(res.headers()['content-disposition']).toMatch(/attachment; filename="billing-log-\d{4}-\d{2}-\d{2}\.csv"/);
  const lines = (await res.text()).trim().split('\r\n');
  expect(lines[0]).toBe('received_at,event_type,workspace,result,attempts,error,processed_at,razorpay_event_id');
  expect(lines).toHaveLength(2);
  expect(lines[1]).toContain(`e2e.${t}.activated`);
  expect(auditActions({ adminId: admin.id })).toEqual(['export_billing_log']);
});

test('billing log export refuses anyone signed out', async ({ request }) => {
  const res = await request.get('/billing/export', { maxRedirects: 0 });
  expect(res.status()).toBeGreaterThanOrEqual(300);
  expect(res.status()).toBeLessThan(400);
});

test('overview shows plan counts and the revenue placeholder', async ({ page }) => {
  const t = tag();
  await seedNearLimitCoach(t);
  const admin = await createUser({ role: 'readonly', enrolled: true });
  await signInAdmin(page, admin);
  const billing = page.getByRole('region', { name: 'Billing' });
  for (const label of ['Trial', 'Free', 'Solo', 'Pro', 'Studio', 'Comped']) await expect(billing.getByText(label, { exact: true })).toBeVisible();
  for (const label of ['Trials active', 'Trials ending in 3 days', 'Near limit', 'Over limit', 'Paused clients']) {
    await expect(billing.getByText(label, { exact: true })).toBeVisible();
  }
  await expect(page.getByRole('region', { name: 'Revenue · after payments go live' })).toBeVisible();
});
