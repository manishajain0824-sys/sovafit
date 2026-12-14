import { expect, test, type Page } from '@playwright/test';
import { serviceClient, signInAsCoach } from './helpers';

// N3 PR5 coach web: the "Message wording" card on the client's Nutrition tab (edit a line, banned word blocked, reset
// to default) and the existing per-client switches on the weekly plan (Show week hints off by default, Positive on).
const admin = serviceClient();
const unique = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;
const created: string[] = [];
let workspaceId: string;

test.beforeAll(async () => {
  const ws = await admin.from('workspaces').select('id').eq('name', 'Demo Coaching').single();
  if (ws.error) throw ws.error;
  workspaceId = ws.data.id;
});

test.afterAll(async () => {
  for (const id of created) await admin.auth.admin.deleteUser(id);
});

async function newClient(): Promise<string> {
  const u = await admin.auth.admin.createUser({
    email: `wording-${unique()}@example.com`,
    password: 'client-password-123',
    email_confirm: true,
    user_metadata: { first_name: 'Wyn', last_name: `Word${unique()}` },
  });
  if (u.error) throw u.error;
  created.push(u.data.user.id);
  const m = await admin.from('workspace_members').insert({ workspace_id: workspaceId, user_id: u.data.user.id, role: 'client' });
  if (m.error) throw m.error;
  const t = await admin.from('nutrition_targets').insert({ workspace_id: workspaceId, client_id: u.data.user.id, calories: 2000, protein_g: 150, carbs_g: 200, fat_g: 67 });
  if (t.error) throw t.error;
  return u.data.user.id;
}

async function open(page: Page, clientId: string) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signInAsCoach(page);
  await page.goto(`/clients/${clientId}/nutrition`);
  await expect(page.getByRole('heading', { name: 'Message wording' })).toBeVisible();
}

test('edit a line, see the preview, save, then reset to default', async ({ page }) => {
  const id = await newClient();
  await open(page, id);
  const row = page.locator('[data-wording-row="under_lose"]');
  await expect(row).toContainText('Under plan is fine');
  await row.getByRole('button', { name: /^Edit/ }).click();
  await row.getByLabel('Title').fill('Steady week');
  await row.getByLabel('Text').fill('About {kcal} kcal under across {days}. All good.');
  await expect(page.locator('[data-wording-preview]')).toContainText('About 217 kcal under across 3 days. All good.');
  await row.getByRole('button', { name: 'Save wording' }).click();
  await expect(row).toContainText('Steady week');
  await expect(row.locator('[data-edited]')).toBeVisible();
  const saved = await admin.from('nutrition_feedback_wording').select('lines').eq('client_id', id).single();
  expect(saved.data?.lines).toEqual({ under_lose: { title: 'Steady week', body: 'About {kcal} kcal under across {days}. All good.' } });

  await page.reload();
  await expect(row).toContainText('Steady week');
  await row.getByRole('button', { name: /^Edit/ }).click();
  await row.getByRole('button', { name: 'Reset to default' }).click();
  await expect(row).toContainText('Under plan is fine');
  expect((await admin.from('nutrition_feedback_wording').select('lines').eq('client_id', id)).data).toEqual([]);
});

test('a banned word blocks Save with the reason', async ({ page }) => {
  const id = await newClient();
  await open(page, id);
  await page.getByRole('tab', { name: 'Lose or maintain' }).click();
  const row = page.locator('[data-wording-row="over_lose"]');
  await row.getByRole('button', { name: /^Edit/ }).click();
  await row.getByLabel('Text').fill('Try to skip a snack tomorrow to balance things out.');
  await expect(row.locator('[data-wording-error]')).toContainText('"skip" is not allowed');
  const save = row.getByRole('button', { name: 'Save wording' });
  await expect(save).toHaveAttribute('aria-disabled', 'true');
  await save.click({ force: true });
  expect((await admin.from('nutrition_feedback_wording').select('lines').eq('client_id', id)).data).toEqual([]);
  await row.getByLabel('Text').fill('Try a smaller snack tomorrow.');
  await expect(row.locator('[data-wording-error]')).toHaveCount(0);
});

test('the Gain tab edits the gain lines', async ({ page }) => {
  const id = await newClient();
  await open(page, id);
  await page.getByRole('tab', { name: 'Gain' }).click();
  const row = page.locator('[data-wording-row="under_gain"]');
  await expect(row).toContainText('You have some calories left.');
  await row.getByRole('button', { name: /^Edit/ }).click();
  await row.getByLabel('Title').fill('Room to eat');
  await row.getByRole('button', { name: 'Save wording' }).click();
  await expect(row).toContainText('Room to eat');
  const saved = await admin.from('nutrition_feedback_wording').select('lines').eq('client_id', id).single();
  expect(Object.keys(saved.data?.lines as object)).toEqual(['under_gain']);
});

test('the per-client switches: hints off, positive on by default; saving with hints on stores it', async ({ page }) => {
  const id = await newClient();
  await open(page, id);
  await expect(page.getByRole('switch', { name: 'Show week hints' })).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByRole('switch', { name: 'Positive messages' })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('switch', { name: 'Show week hints' }).click();
  await page.getByRole('button', { name: 'Save plan' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible();
  const row = await admin.from('nutrition_week_plans').select('hints_on, positive_on').eq('client_id', id).single();
  expect(row.data).toEqual({ hints_on: true, positive_on: true });
});
