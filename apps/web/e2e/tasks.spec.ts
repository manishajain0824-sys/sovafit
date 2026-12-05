import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { expect, test, type Page } from '@playwright/test';
import type { Database } from '@caltracker/shared';
import { browserToday, demoWorkspace, freshClient, unique } from './assign-helpers';
import { serviceClient, signInAsCoach } from './helpers';
import { auditInPage } from './ui-audit-rules';
import type { Size } from './ui-audit-allowlist';

// Coach-assigned tasks (boards TK1, TK2) on the client Overview at iPhone (390), iPad (820) and desktop (1280): the
// overdue task first in red with "Overdue", a daily task with its repeat line, "+ Task" to two clients at once, Edit,
// Delete (which asks first), and a task the client ticks on their phone showing under "Done (n)" and in Updates.
// Screenshots go to TASKS_SHOTS_DIR when it is set.

const admin = serviceClient();
const SHOTS = process.env.TASKS_SHOTS_DIR;
const cleanup: (() => PromiseLike<unknown>)[] = [];
test.afterAll(async () => {
  for (const c of cleanup.reverse()) await c();
});

const SIZES: { size: Size; width: number; use: { viewport: { width: number; height: number }; isMobile: boolean; hasTouch: boolean } }[] = [
  { size: 'phone', width: 390, use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  { size: 'tablet', width: 820, use: { viewport: { width: 820, height: 1180 }, isMobile: false, hasTouch: true } },
  { size: 'desktop', width: 1280, use: { viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false } },
];

async function shot(page: Page, name: string, fullPage = false) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage });
}

async function audit(page: Page, size: Size, scope?: string) {
  const allow = scope ? [] : [{ i: 0, rule: 'logo' }];
  const result = await page.evaluate(auditInPage, { minTarget: size === 'desktop' ? 24 : 44, allow, ...(scope ? { scope } : {}) });
  expect(result.found.map((f) => `${f.rule}: ${f.detail}`)).toEqual([]);
}

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

for (const { size, width, use } of SIZES) {
  test.describe(`${size} (${width})`, () => {
    test.use(use);

    test('create for two clients, edit, delete, see overdue first and a ticked task arrive', async ({ page }) => {
      test.slow();
      const tag = unique();
      const workspaceId = await demoWorkspace(admin);
      const vera = await freshClient(admin, workspaceId, 'Vera', `Task${tag}`);
      const omar = await freshClient(admin, workspaceId, 'Omar', `Task${tag}`);
      cleanup.push(async () => {
        await admin.auth.admin.deleteUser(vera);
        await admin.auth.admin.deleteUser(omar);
      });

      await signInAsCoach(page);
      const today = await browserToday(page);
      // A bulk insert sends every column for every row, so each row names them all.
      const seeded = await admin.from('client_tasks').insert([
        { workspace_id: workspaceId, client_id: vera, title: 'Book a physio appointment', repeat: 'none', due_on: addDays(today, 6) },
        { workspace_id: workspaceId, client_id: vera, title: 'Walk 8,000 steps daily', repeat: 'daily', due_on: addDays(today, -3) },
        { workspace_id: workspaceId, client_id: vera, title: 'Send me a photo of your fridge', repeat: 'none', due_on: addDays(today, -2) },
        { workspace_id: workspaceId, client_id: vera, title: 'Send a front-on progress photo', repeat: 'none', due_on: null },
      ]).select('id, title');
      if (seeded.error) throw seeded.error;

      await page.goto(`/clients/${vera}`);
      const card = page.getByTestId('tasks-card');
      await expect(card.getByRole('heading', { name: /^Tasks · 4 open$/ })).toBeVisible();
      const rows = card.getByRole('list', { name: 'Open tasks, most urgent first' }).getByTestId('task-row');
      await expect(rows).toHaveCount(4);
      // Overdue first: red, a warning icon and the word.
      await expect(rows.first()).toContainText('Send me a photo of your fridge');
      await expect(rows.first()).toHaveAttribute('data-status', 'overdue');
      const overdue = rows.first().getByText(/^Overdue · /);
      await expect(overdue).toBeVisible();
      await expect(overdue.locator('svg')).toHaveCount(1);
      expect(await overdue.evaluate((el) => getComputedStyle(el).color)).not.toBe(await rows.first().getByText('Send me a photo of your fridge').evaluate((el) => getComputedStyle(el).color));
      // The daily task, with its repeat icon.
      await expect(rows.nth(1)).toContainText('Walk 8,000 steps daily');
      await expect(rows.nth(1).getByText('Daily', { exact: true }).locator('svg')).toHaveCount(1);
      if (size === 'phone') {
        // On a phone the card sits right under Today.
        const todayBox = await page.getByRole('region', { name: 'Today', exact: true }).boundingBox();
        const tasksBox = await card.boundingBox();
        const training = await page.locator('[aria-labelledby="training-heading"]').boundingBox();
        expect(tasksBox!.y).toBeGreaterThan(todayBox!.y);
        expect(tasksBox!.y).toBeLessThan(training!.y);
      }
      await shot(page, `${size}-1-overview`, true);
      await audit(page, size);

      // + Task, to Vera and Omar at once, due tomorrow.
      await card.getByRole('button', { name: '+ Task' }).click();
      const sheet = page.getByRole('dialog', { name: 'New task' });
      await expect(sheet).toBeVisible();
      await sheet.getByLabel('Task').fill(`Fill in the intake form ${tag}`);
      await sheet.getByRole('button', { name: 'Tomorrow' }).click();
      await expect(sheet.getByRole('button', { name: 'Tomorrow' })).toHaveAttribute('aria-pressed', 'true');
      await sheet.getByRole('button', { name: '+ Client' }).click();
      const box = sheet.getByRole('combobox', { name: 'Add a client' });
      await box.fill(`Omar Task${tag}`);
      await page.getByRole('option', { name: new RegExp(`Omar Task${tag}`) }).click();
      await expect(sheet.getByRole('list', { name: 'Assign to' })).toContainText(`Omar Task${tag}`);
      await shot(page, `${size}-2-new-task`);
      await audit(page, size, 'dialog[open] form');
      await sheet.getByRole('button', { name: 'Assign task' }).click();
      await expect(sheet).toBeHidden();
      await expect(card.getByRole('status')).toHaveText('Sent to 2 clients.');
      const both = await admin.from('client_tasks').select('client_id, due_on, repeat').eq('title', `Fill in the intake form ${tag}`).order('client_id');
      expect(both.data).toEqual(
        [vera, omar].sort().map((client_id) => ({ client_id, due_on: addDays(today, 1), repeat: 'none' })),
      );
      await expect(rows).toHaveCount(5);

      // Edit: ⋯ › Edit, new title and a weekly repeat.
      const newRow = rows.filter({ hasText: `Fill in the intake form ${tag}` });
      await newRow.getByRole('button', { name: /^More for / }).click();
      await page.getByRole('menuitem', { name: 'Edit' }).click();
      const edit = page.getByRole('dialog', { name: 'Edit task' });
      await edit.getByLabel('Task').fill(`Fill in the intake form v2 ${tag}`);
      await edit.getByRole('radio', { name: 'Weekly' }).check();
      await shot(page, `${size}-3-edit-task`);
      await edit.getByRole('button', { name: 'Save' }).click();
      await expect(edit).toBeHidden();
      await expect(card.getByRole('status')).toHaveText('Task saved.');
      await expect(rows.filter({ hasText: `Fill in the intake form v2 ${tag}` })).toContainText(/Starts .* · weekly/);

      // Delete asks first.
      await rows.filter({ hasText: `Fill in the intake form v2 ${tag}` }).getByRole('button', { name: /^More for / }).click();
      await page.getByRole('menuitem', { name: 'Delete…' }).click();
      const confirm = page.getByRole('alertdialog', { name: 'Delete this task?' });
      await expect(confirm).toBeVisible();
      await shot(page, `${size}-4-delete-confirm`);
      await confirm.getByRole('button', { name: 'Delete task' }).click();
      await expect(confirm).toBeHidden();
      await expect(rows).toHaveCount(4);
      const gone = await admin.from('client_tasks').select('client_id').like('title', `Fill in the intake form%${tag}`);
      expect(gone.data).toEqual([{ client_id: omar }]);

      // Vera ticks the fridge photo on her phone (as the app does): it shows under Done and in Updates.
      const phone = createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
      const email = (await admin.auth.admin.getUserById(vera)).data.user!.email!;
      const signIn = await phone.auth.signInWithPassword({ email, password: 'client-password-123' });
      if (signIn.error) throw signIn.error;
      const fridge = seeded.data.find((t) => t.title === 'Send me a photo of your fridge')!;
      const tick = await phone.from('client_task_completions').insert({ task_id: fridge.id } as Database['public']['Tables']['client_task_completions']['Insert']);
      if (tick.error) throw tick.error;

      // The Overview follows it live; a reload is the fallback if the live channel is slow to join.
      await expect(card.getByRole('button', { name: 'Done (1)' })).toBeVisible({ timeout: 15_000 }).catch(async () => {
        await page.reload();
        await expect(card.getByRole('button', { name: 'Done (1)' })).toBeVisible();
      });
      await expect(rows).toHaveCount(3);
      await card.getByRole('button', { name: 'Done (1)' }).click();
      const doneRow = card.getByTestId('task-done-row');
      await expect(doneRow).toContainText('Send me a photo of your fridge');
      await expect(doneRow).toContainText(/Done today, \d{1,2}:\d{2} (am|pm)/);
      await expect(page.getByText('Vera did: Send me a photo of your fridge')).toBeVisible();
      await shot(page, `${size}-5-done`, true);

      // She undoes it on her phone: the coach's open page follows that too (no reload).
      await expect(page.locator('[data-live]').first()).toHaveAttribute('data-live', 'live');
      const undo = await phone.from('client_task_completions').delete().eq('task_id', fridge.id);
      if (undo.error) throw undo.error;
      await phone.auth.signOut();
      await expect(card.getByRole('button', { name: /^Done \(/ })).toHaveCount(0, { timeout: 15_000 });
      await expect(rows).toHaveCount(4);
      await expect(rows.first()).toContainText('Send me a photo of your fridge');

      // Mark done from the menu, then Undo.
      await rows.filter({ hasText: 'Book a physio appointment' }).getByRole('button', { name: /^More for / }).click();
      await page.getByRole('menuitem', { name: 'Mark done' }).click();
      await expect(card.getByRole('status')).toContainText('Marked “Book a physio appointment” done.');
      await expect(card.getByRole('button', { name: 'Done (1)' })).toBeVisible();
      await card.getByRole('button', { name: 'Undo' }).click();
      await expect(card.getByRole('button', { name: /^Done \(/ })).toHaveCount(0);
    });
  });
}

test('an InBody scan task: Type › InBody scan fills the title and saves the kind', async ({ page }) => {
  const tag = unique();
  const workspaceId = await demoWorkspace(admin);
  const ines = await freshClient(admin, workspaceId, 'Ines', `Scan${tag}`);
  cleanup.push(() => admin.auth.admin.deleteUser(ines));
  await signInAsCoach(page);
  await page.goto(`/clients/${ines}`);
  const card = page.getByTestId('tasks-card');
  await card.getByRole('button', { name: '+ Task' }).click();
  const sheet = page.getByRole('dialog', { name: 'New task' });
  const type = sheet.getByRole('radiogroup', { name: 'Type' });
  await expect(type.getByRole('radio', { name: 'To-do' })).toBeChecked();
  await type.getByRole('radio', { name: 'InBody scan' }).check();
  await expect(sheet.getByLabel('Task')).toHaveValue('InBody scan');
  await expect(sheet.getByText('Ines taps it to open the InBody scan form. Saving the scan marks it done.')).toBeVisible();
  await shot(page, 'desktop-inbody-task');
  await sheet.getByRole('button', { name: 'Assign task' }).click();
  await expect(sheet).toBeHidden();
  const row = await admin.from('client_tasks').select('title, kind').eq('client_id', ines).single();
  expect(row.data).toEqual({ title: 'InBody scan', kind: 'inbody_scan' });
});
