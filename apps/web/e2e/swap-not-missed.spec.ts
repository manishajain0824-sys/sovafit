import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { addDays } from '@caltracker/shared';
import { demoWorkspace, freshClient } from './assign-helpers';
import { seedLog, serviceClient, signInAsCoach } from './helpers';
import { SIZES } from './ui-audit-rules';

// Swap today's workout (head coach, after #168/#169): a planned workout the client swapped is never Missed on Home's
// Needs attention or the Clients list. Home's Today rows and the client Overview's Today card say "Swapped · done"
// (with View, the log done instead) or "Swapped · not done yet" (a planned_swaps row), like the Training tab. Both kinds
// of swap are covered: a completed log with replaces_workout_id, and a planned_swaps row. Screenshots (every size, light
// and dark) go to SWAP_SHOTS_DIR when it is set.

const admin = serviceClient();
const SHOTS = process.env.SWAP_SHOTS_DIR;
// The browser's today is the server's (UTC): the seeded days can't slip across midnight between the two.
test.use({ timezoneId: 'UTC' });
// One worker seeds the clients once for every size.
test.describe.configure({ mode: 'serial' });

type Seeded = { workspaceId: string; done: string; pending: string; missed: string; swapLog: string; cleanup: string[] };
let seeded: Seeded;
const today = new Date().toISOString().slice(0, 10);
const yesterday = addDays(today, -1);
const tomorrow = addDays(today, 1);

async function planned(workspaceId: string, clientId: string, scheduledOn: string, name: string): Promise<string> {
  const w = await admin.from('workouts').insert({ workspace_id: workspaceId, client_id: clientId, scheduled_on: scheduledOn, name }).select('id').single();
  if (w.error) throw w.error;
  return w.data.id;
}

/** A completed log done instead of `replaces` (what the phone's save_workout_log stores for a swap). */
async function swapLog(workspaceId: string, clientId: string, replaces: string, name: string, on: string): Promise<string> {
  const id = await seedLog(admin, { workspaceId, clientId, name, startedAt: `${on}T07:00:00Z`, finishedAt: `${on}T07:45:00Z` });
  const r = await admin.from('workout_logs').update({ replaces_workout_id: replaces, swap_kind: 'past' }).eq('id', id);
  if (r.error) throw r.error;
  return id;
}

/** A swap chosen but not done yet (set_planned_swap stores this row; the service role writes it straight in). */
async function chosenSwap(workspaceId: string, clientId: string, workoutId: string, name: string) {
  // The chosen workout: another of the client's own workouts, as set_planned_swap requires (a library-free stand-in).
  const source = await planned(workspaceId, clientId, addDays(today, 30), name);
  const r = await admin.from('planned_swaps').insert({ workout_id: workoutId, workspace_id: workspaceId, client_id: clientId, source_kind: 'coach', source_id: source, name });
  if (r.error) throw r.error;
}

test.beforeAll(async () => {
  const workspaceId = await demoWorkspace(admin);
  const done = await freshClient(admin, workspaceId, 'Cora', 'Lane');
  const pending = await freshClient(admin, workspaceId, 'Nora', 'Hale');
  const missed = await freshClient(admin, workspaceId, 'Ida', 'Brook');
  // Joined a week ago, so yesterday counts for every rule.
  const joined = `${addDays(today, -7)}T08:00:00Z`;
  for (const id of [done, pending, missed]) {
    const r = await admin.from('workspace_members').update({ created_at: joined }).eq('workspace_id', workspaceId).eq('user_id', id);
    if (r.error) throw r.error;
  }

  // Cora swapped yesterday's and today's workouts and did the swaps.
  const coraYesterday = await planned(workspaceId, done, yesterday, 'Corrective A');
  await swapLog(workspaceId, done, coraYesterday, 'Upper Body B', yesterday);
  const coraToday = await planned(workspaceId, done, today, 'Lower Body A');
  const log = await swapLog(workspaceId, done, coraToday, 'Monday Upper', today);
  // The chosen swap is kept after it is done: the log done instead must still win.
  await chosenSwap(workspaceId, done, coraToday, 'Monday Upper');
  await planned(workspaceId, done, tomorrow, 'Full Body C');

  // Nora chose swaps (yesterday's and today's) and hasn't done them.
  const noraYesterday = await planned(workspaceId, pending, yesterday, 'Corrective A');
  await chosenSwap(workspaceId, pending, noraYesterday, 'Upper Body B');
  const noraToday = await planned(workspaceId, pending, today, 'Lower Body A');
  await chosenSwap(workspaceId, pending, noraToday, 'Push Day');
  await planned(workspaceId, pending, tomorrow, 'Full Body C');

  // Ida simply missed yesterday's workout: still Missed.
  await planned(workspaceId, missed, yesterday, 'Corrective A');
  await planned(workspaceId, missed, tomorrow, 'Full Body C');

  seeded = { workspaceId, done, pending, missed, swapLog: log, cleanup: [done, pending, missed] };
});

test.afterAll(async () => {
  for (const id of seeded?.cleanup ?? []) await admin.auth.admin.deleteUser(id);
});

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });
}

async function theme(page: Page, mode: 'light' | 'dark') {
  await page.context().addCookies([{ name: 'ct-theme', value: mode, url: page.url().startsWith('http') ? page.url() : 'http://localhost' }]);
}

for (const { size, use } of SIZES) {
  test.describe(size, () => {
    test.use(use);

    test('Home: a swapped workout is never Missed, and Today says Swapped', async ({ page }) => {
      await signInAsCoach(page);
      await page.goto('/home?needs=missed');
      const attention = page.getByRole('list', { name: 'Clients who need attention' });
      await expect(attention).toBeVisible();
      const showAll = page.getByRole('button', { name: /^Show all/ });
      if (await showAll.isVisible()) await showAll.click();
      const listed = (id: string) => attention.locator(`a[href="/clients/${id}"]`);
      await expect(listed(seeded.missed)).toBeVisible();
      await expect(listed(seeded.done)).toHaveCount(0);
      await expect(listed(seeded.pending)).toHaveCount(0);
      await shot(page, `home-missed-filter-${size}-dark`);

      const cora = page.locator('[data-today-row]').filter({ hasText: 'Cora Lane' });
      await expect(cora.getByText('Client swapped to Monday Upper', { exact: true })).toBeVisible();
      await expect(cora.getByRole('link', { name: 'View: Cora Lane, Lower Body A' })).toHaveAttribute('href', `/clients/${seeded.done}/logs/${seeded.swapLog}`);
      const nora = page.locator('[data-today-row]').filter({ hasText: 'Nora Hale' });
      await expect(nora.getByText('Client swapped to Push Day', { exact: true })).toBeVisible();
      await expect(nora.getByRole('link', { name: 'Log session: Nora Hale, Lower Body A' })).toBeVisible();
      if (size !== 'phone') {
        await expect(cora.getByText('Swapped · done')).toBeVisible();
        await expect(nora.getByText('Swapped · not done yet')).toBeVisible();
      }

      for (const mode of ['dark', 'light'] as const) {
        await theme(page, mode);
        await page.goto('/home');
        await expect(page.locator('html')).toHaveAttribute('data-theme', mode);
        await page.locator('#today').scrollIntoViewIfNeeded();
        await expect(page.locator('[data-today-row]').filter({ hasText: 'Cora Lane' })).toBeVisible();
        await shot(page, `home-${size}-${mode}`);
      }
    });

    test('Clients list: a swapped workout is not counted as Missed', async ({ page }) => {
      await signInAsCoach(page);
      await page.goto('/clients');
      const row = (id: string) => page.locator(`[data-client-id="${id}"]`).first();
      await expect(row(seeded.done)).toBeVisible();
      await expect(row(seeded.done)).not.toContainText('Missed');
      await expect(row(seeded.pending)).not.toContainText('Missed');
      // Yesterday was this week unless today is Monday: Ida's plain miss still shows.
      if (new Date(`${today}T00:00:00Z`).getUTCDay() !== 1) await expect(row(seeded.missed)).toContainText('Missed 1');
      for (const mode of ['dark', 'light'] as const) {
        await theme(page, mode);
        await page.goto('/clients');
        await expect(row(seeded.done)).toBeVisible();
        await shot(page, `clients-${size}-${mode}`);
      }
    });

    test('Overview: the Today card shows the swap, with View once it is done', async ({ page }) => {
      await signInAsCoach(page);
      await page.goto(`/clients/${seeded.done}`);
      const card = page.getByRole('region', { name: 'Today' });
      await expect(card.getByText('Swapped · done')).toBeVisible();
      await expect(card.getByText('Client swapped to Monday Upper')).toBeVisible();
      await expect(card.getByRole('link', { name: 'View' })).toHaveAttribute('href', `/clients/${seeded.done}/logs/${seeded.swapLog}`);
      await expect(card.getByRole('link', { name: 'Log session' })).toHaveCount(0);

      await page.goto(`/clients/${seeded.pending}`);
      await expect(card.getByText('Swapped · not done yet')).toBeVisible();
      await expect(card.getByText('Client swapped to Push Day')).toBeVisible();
      await expect(card.getByRole('link', { name: 'Log session' })).toBeVisible();

      for (const mode of ['dark', 'light'] as const) {
        await theme(page, mode);
        for (const [who, id] of [['done', seeded.done], ['pending', seeded.pending]] as const) {
          await page.goto(`/clients/${id}`);
          await expect(card.getByText(/^Swapped · /)).toBeVisible();
          await shot(page, `overview-${who}-${size}-${mode}`);
        }
      }
    });
  });
}
