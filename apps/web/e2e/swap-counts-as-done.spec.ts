import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { addDays, startOfWeek } from '@caltracker/shared';
import { demoWorkspace, freshClient } from './assign-helpers';
import { seedLog, serviceClient, signInAsCoach } from './helpers';
import { SIZES } from './ui-audit-rules';

// Head coach, 3 Dec: a planned workout the client swapped and then did (a completed log with replaces_workout_id)
// counts as a completed workout in every completion figure: the Clients list's "X of Y this week" and 4-week
// completion, and the Overview's "tracked" figure (never also "+1 added by the client"). A swap only chosen (a
// planned_swaps row) is not done. Screenshots (every size, light and dark) go to SWAP_SHOTS_DIR when it is set.

const admin = serviceClient();
const SHOTS = process.env.SWAP_SHOTS_DIR;
// The browser's today is the server's (UTC): the seeded days can't slip across midnight between the two.
test.use({ timezoneId: 'UTC' });
test.describe.configure({ mode: 'serial' });

type Seeded = { did: string; chose: string; cleanup: string[] };
let seeded: Seeded;
const today = new Date().toISOString().slice(0, 10);
const yesterday = addDays(today, -1);
const tomorrow = addDays(today, 1);
const monday = startOfWeek(today);
const inWeek = (d: string) => d >= monday && d <= addDays(monday, 6);

async function planned(workspaceId: string, clientId: string, scheduledOn: string, name: string): Promise<string> {
  const w = await admin.from('workouts').insert({ workspace_id: workspaceId, client_id: clientId, scheduled_on: scheduledOn, name }).select('id').single();
  if (w.error) throw w.error;
  return w.data.id;
}

/** A completed log done instead of `replaces` (what the phone's save_workout_log stores for a swap). */
async function swapLog(workspaceId: string, clientId: string, replaces: string, name: string, on: string, kind: 'past' | 'own') {
  const id = await seedLog(admin, { workspaceId, clientId, name, startedAt: `${on}T07:00:00Z`, finishedAt: `${on}T07:45:00Z` });
  const r = await admin.from('workout_logs').update({ replaces_workout_id: replaces, swap_kind: kind }).eq('id', id);
  if (r.error) throw r.error;
}

/** A swap chosen but not done yet (set_planned_swap stores this row; the service role writes it straight in). */
async function chosenSwap(workspaceId: string, clientId: string, workoutId: string, name: string) {
  const source = await planned(workspaceId, clientId, addDays(today, 30), name);
  const r = await admin.from('planned_swaps').insert({ workout_id: workoutId, workspace_id: workspaceId, client_id: clientId, source_kind: 'coach', source_id: source, name });
  if (r.error) throw r.error;
}

test.beforeAll(async () => {
  const workspaceId = await demoWorkspace(admin);
  const did = await freshClient(admin, workspaceId, 'Tess', 'Moran');
  const chose = await freshClient(admin, workspaceId, 'Owen', 'Pike');
  const joined = `${addDays(today, -7)}T08:00:00Z`;
  for (const id of [did, chose]) {
    const r = await admin.from('workspace_members').update({ created_at: joined }).eq('workspace_id', workspaceId).eq('user_id', id);
    if (r.error) throw r.error;
  }

  // Tess swapped yesterday's and today's workouts and did both swaps (a past workout, then one she built).
  await swapLog(workspaceId, did, await planned(workspaceId, did, yesterday, 'Corrective A'), 'Upper Body B', yesterday, 'past');
  await swapLog(workspaceId, did, await planned(workspaceId, did, today, 'Lower Body A'), 'Hotel gym', today, 'own');
  await planned(workspaceId, did, tomorrow, 'Full Body C');

  // Owen chose swaps for yesterday and today and did neither.
  await chosenSwap(workspaceId, chose, await planned(workspaceId, chose, yesterday, 'Corrective A'), 'Upper Body B');
  await chosenSwap(workspaceId, chose, await planned(workspaceId, chose, today, 'Lower Body A'), 'Push Day');
  await planned(workspaceId, chose, tomorrow, 'Full Body C');

  seeded = { did, chose, cleanup: [did, chose] };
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

const thisWeek = (days: string[]) => days.filter(inWeek).length;

for (const { size, use } of SIZES) {
  test.describe(size, () => {
    test.use(use);

    test('Clients list: a swap the client did counts as done this week and in the 4-week completion', async ({ page }) => {
      await signInAsCoach(page);
      await page.goto('/clients');
      const row = (id: string) => page.locator(`[data-client-id="${id}"]`).first();
      const plannedDays = [yesterday, today, tomorrow];
      await expect(row(seeded.did)).toContainText(`${thisWeek([yesterday, today])} of ${thisWeek(plannedDays)} this week`);
      await expect(row(seeded.chose)).toContainText(`0 of ${thisWeek(plannedDays)} this week`);
      if (size !== 'phone') {
        // Yesterday and today, both done instead: 100%. Owen: yesterday was due and not done; today isn't over.
        await expect(row(seeded.did)).toContainText('100%');
        await expect(row(seeded.did)).toContainText('(2 of 2 done)');
        await expect(row(seeded.chose)).toContainText('(0 of 1 done)');
      }
      for (const mode of ['dark', 'light'] as const) {
        await theme(page, mode);
        await page.goto('/clients');
        await expect(row(seeded.did)).toBeVisible();
        await shot(page, `counts-clients-${size}-${mode}`);
      }
    });

    test('Overview: a swap the client did is tracked, and never also added by the client', async ({ page }) => {
      await signInAsCoach(page);
      await page.goto(`/clients/${seeded.did}`);
      // The Training card (labelled by its heading; on a phone it isn't exposed as a region).
      const card = page.locator('[aria-labelledby="training-heading"]');
      await expect(card).toContainText(/2 of 2\s*tracked/);
      await expect(card).not.toContainText('added by the client');

      await page.goto(`/clients/${seeded.chose}`);
      await expect(card).toContainText(/0 of 1\s*tracked/);

      for (const mode of ['dark', 'light'] as const) {
        await theme(page, mode);
        for (const [who, id] of [['did', seeded.did], ['chose', seeded.chose]] as const) {
          await page.goto(`/clients/${id}`);
          await expect(card).toContainText('tracked');
          await card.scrollIntoViewIfNeeded();
          await shot(page, `counts-overview-${who}-${size}-${mode}`);
        }
      }
    });
  });
}
