import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { browserToday, demoWorkspace, freshClient, unique } from './assign-helpers';
import { serviceClient, signInAsCoach } from './helpers';

// The round tick in front of each task on the client Overview's Tasks card. The owner, on an iPad: "This check as done
// button doesn't work. I have to click on the dots and mark as done." It was a picture only. Here one tap (touch on the
// iPad, a click on desktop, Space / Enter from the keyboard) marks the task done in the database with the Undo line,
// never "… is open again", and tapping the green tick on a done row opens it again. Screenshots go to TASK_TICK_SHOTS_DIR
// when it is set.

const admin = serviceClient();
const SHOTS = process.env.TASK_TICK_SHOTS_DIR;
const cleanup: (() => PromiseLike<unknown>)[] = [];
test.afterAll(async () => {
  for (const c of cleanup.reverse()) await c();
});

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.waitForTimeout(300);
  await page.getByTestId('tasks-card').screenshot({ path: join(SHOTS, `${name}.png`) });
}

async function completions(taskId: string) {
  const { data, error } = await admin.from('client_task_completions').select('task_id').eq('task_id', taskId);
  if (error) throw error;
  return data.length;
}

async function setUp(page: Page) {
  const tag = unique();
  const workspaceId = await demoWorkspace(admin);
  const client = await freshClient(admin, workspaceId, 'Tia', `Tick${tag}`);
  cleanup.push(() => admin.auth.admin.deleteUser(client));
  await signInAsCoach(page);
  const today = await browserToday(page);
  const seeded = await admin
    .from('client_tasks')
    .insert([
      { workspace_id: workspaceId, client_id: client, title: 'InBody Scan', repeat: 'none', due_on: addDays(today, -10) },
      { workspace_id: workspaceId, client_id: client, title: 'Book a physio appointment', repeat: 'none', due_on: addDays(today, 6) },
    ])
    .select('id, title');
  if (seeded.error) throw seeded.error;
  const inbody = seeded.data.find((t) => t.title === 'InBody Scan')!.id;
  await page.goto(`/clients/${client}`);
  const card = page.getByTestId('tasks-card');
  await expect(card.getByRole('heading', { name: /^Tasks · 2 open$/ })).toBeVisible();
  return { card, inbody };
}

const tickFor = (card: Locator, title: string) => card.getByRole('checkbox', { name: `Done: ${title}` });

test.describe('iPad (820, touch, dark)', () => {
  test.use({ viewport: { width: 820, height: 1180 }, isMobile: false, hasTouch: true, colorScheme: 'dark' });

  test('one tap on the circle marks the task done, with Undo, and never "open again"', async ({ page }) => {
    const { card, inbody } = await setUp(page);
    const tick = tickFor(card, 'InBody Scan');
    await expect(tick).toHaveAttribute('aria-checked', 'false');
    const box = (await tick.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    await shot(page, 'after-1-open');

    await tick.tap();
    await expect(card.getByRole('status')).toHaveText('Marked “InBody Scan” done.Undo');
    await expect.poll(() => completions(inbody)).toBe(1);
    await expect(card.getByRole('button', { name: 'Done (1)' })).toBeVisible();
    await expect(card.getByTestId('task-row')).toHaveCount(1);
    // Give any second toggle time to land: it must not.
    await page.waitForTimeout(1500);
    await expect(card.getByText(/is open again/)).toHaveCount(0);
    expect(await completions(inbody)).toBe(1);
    await shot(page, 'after-2-tapped-done');

    // The green tick on the done row opens it again, only when tapped on purpose.
    await card.getByRole('button', { name: 'Done (1)' }).tap();
    const done = tickFor(card, 'InBody Scan');
    await expect(done).toHaveAttribute('aria-checked', 'true');
    await shot(page, 'after-3-done-list');
    await done.tap();
    await expect(card.getByRole('status')).toHaveText('“InBody Scan” is open again.');
    await expect.poll(() => completions(inbody)).toBe(0);
    await expect(card.getByTestId('task-row')).toHaveCount(2);
  });

  test('Undo after a tap opens it again', async ({ page }) => {
    const { card, inbody } = await setUp(page);
    await tickFor(card, 'InBody Scan').tap();
    await expect.poll(() => completions(inbody)).toBe(1);
    await card.getByRole('button', { name: 'Undo' }).tap();
    await expect.poll(() => completions(inbody)).toBe(0);
    await expect(tickFor(card, 'InBody Scan')).toHaveAttribute('aria-checked', 'false');
  });
});

test.describe('desktop (1280, mouse)', () => {
  test.use({ viewport: { width: 1280, height: 800 }, hasTouch: false });

  test('a click marks it done; Space and Enter work from the keyboard; ⋯ Mark done matches', async ({ page }) => {
    const { card, inbody } = await setUp(page);
    await tickFor(card, 'InBody Scan').click();
    await expect(card.getByRole('status')).toHaveText('Marked “InBody Scan” done.Undo');
    await expect.poll(() => completions(inbody)).toBe(1);
    await page.waitForTimeout(1000);
    await expect(card.getByText(/is open again/)).toHaveCount(0);
    expect(await completions(inbody)).toBe(1);

    // Keyboard: Space on the done tick opens it again, Enter marks it done.
    await card.getByRole('button', { name: 'Done (1)' }).click();
    await tickFor(card, 'InBody Scan').focus();
    await page.keyboard.press('Space');
    await expect.poll(() => completions(inbody)).toBe(0);
    await expect(tickFor(card, 'InBody Scan')).toHaveAttribute('aria-checked', 'false');
    await tickFor(card, 'InBody Scan').focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => completions(inbody)).toBe(1);
    await expect(card.getByRole('status')).toHaveText('Marked “InBody Scan” done.Undo');

    // The ⋯ menu does the same thing with the same message.
    const physio = card.getByTestId('task-row').filter({ hasText: 'Book a physio appointment' });
    await physio.getByRole('button', { name: /^More for / }).click();
    await page.getByRole('menuitem', { name: 'Mark done' }).click();
    await expect(card.getByRole('status')).toHaveText('Marked “Book a physio appointment” done.Undo');
    await expect(card.getByRole('button', { name: 'Done (2)' })).toBeVisible();
  });
});
