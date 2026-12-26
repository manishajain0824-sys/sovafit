import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { devices, expect, test, type Page } from '@playwright/test';
import { addDays, browserToday, demoWorkspace, freshClient, seedLibraryWorkout, unique } from './assign-helpers';
import { dayTile, openDay, seedLog, seedSectionedWorkout, serviceClient, signInAsCoach } from './helpers';

// Head coach, 5 Dec: "Swap…" on a planned workout's ⋯ menu (the calendar's selected day, the Overview's
// Today card) picks a library workout that replaces it on the same day, for the same client, in
// one step. Not for done, in-progress or client-added workouts. Each test makes its own client.
// SWAP_SHOTS_DIR=<folder> also saves review screenshots (Light and Dark) of the menu, the picker and the swapped card.

const admin = serviceClient();
const created: string[] = [];
const libraryNames: string[] = [];
let workspaceId: string;
const shotsDir = process.env.SWAP_SHOTS_DIR;

test.beforeAll(async () => {
  workspaceId = await demoWorkspace(admin);
});

test.afterAll(async () => {
  if (created.length > 0) {
    await admin.from('workout_logs').delete().in('client_id', created);
    await admin.from('workouts').delete().in('client_id', created);
    for (const id of created) await admin.auth.admin.deleteUser(id);
  }
  if (libraryNames.length > 0) await admin.from('workouts').delete().is('client_id', null).in('name', libraryNames);
});

/** Light and Dark screenshots of the page as it is now (only with SWAP_SHOTS_DIR). */
async function shot(page: Page, name: string) {
  if (!shotsDir) return;
  mkdirSync(shotsDir, { recursive: true });
  const width = page.viewportSize()?.width ?? 0;
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
    await page.waitForTimeout(150);
    await page.screenshot({ path: join(shotsDir, `${width}-${name}-${theme}.png`) });
  }
}

// Two blocks of Barbell Squat (3 sets each); the library workout has one exercise with 2 sets at 20 kg.
const blocks = [{ exercises: ['Barbell Squat'] }, { exercises: ['Barbell Squat'] }];

async function newClient(page: Page, label: string) {
  await signInAsCoach(page);
  const today = await browserToday(page);
  const tag = unique().slice(-7);
  const clientId = await freshClient(admin, workspaceId, 'Luis', `${label}${tag}`);
  created.push(clientId);
  const libName = `Swap in ${tag}`;
  libraryNames.push(libName);
  const libId = await seedLibraryWorkout(admin, workspaceId, libName);
  const planned = (name: string, scheduledOn: string) => seedSectionedWorkout(admin, { workspaceId, clientId, name, scheduledOn, sections: [], blocks });
  return { today, tag, clientId, libName, libId, planned };
}

/** The swapped row: the same id on the same day, now the library workout with its exercises, and no second workout. */
async function expectSwapped(o: { workoutId: string; clientId: string; date: string; libName: string; oldName: string }) {
  await expect
    .poll(async () => (await admin.from('workouts').select('name, scheduled_on').eq('id', o.workoutId).single()).data)
    .toEqual({ name: o.libName, scheduled_on: o.date });
  const day = await admin.from('workouts').select('name').eq('client_id', o.clientId).eq('scheduled_on', o.date).in('name', [o.libName, o.oldName]);
  expect(day.data).toEqual([{ name: o.libName }]);
  const sets = await admin.from('workout_sets').select('target_weight_kg').eq('workout_id', o.workoutId);
  expect(sets.data?.map((s) => s.target_weight_kg)).toEqual([20, 20]);
  const blocksLeft = await admin.from('workout_blocks').select('id').eq('workout_id', o.workoutId);
  expect(blocksLeft.data).toHaveLength(1);
}

test.describe('phone (390)', () => {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { defaultBrowserType, ...iphone13 } = devices['iPhone 13'];
  test.use({ ...iphone13, viewport: { width: 390, height: 844 } });

  test('the selected day\'s ⋯ → Swap… → a library workout replaces it on the same day; focus comes back to its ⋯', async ({ page }) => {
    test.slow();
    const s = await newClient(page, 'SwapCard');
    const doneName = `Done ${s.tag}`;
    const doneId = await s.planned(doneName, addDays(s.today, -1));
    await seedLog(admin, { workspaceId, clientId: s.clientId, name: doneName, plannedWorkoutId: doneId, startedAt: `${addDays(s.today, -1)}T09:00:00Z`, loggedBy: s.clientId });
    const nextName = `Corrective ${s.tag}`;
    const nextId = await s.planned(nextName, s.today);

    // Yesterday can be in the week before: 2 weeks from there.
    await page.goto(`/clients/${s.clientId}/training?view=2w&from=${addDays(s.today, -1)}`);
    // A done workout has no Swap.
    await (await openDay(page, addDays(s.today, -1))).getByRole('button', { name: `Options for ${doneName}` }).click();
    await expect(page.getByRole('menu', { name: `Options for ${doneName}` }).getByRole('menuitem', { name: 'Swap…' })).toHaveCount(0);
    await page.keyboard.press('Escape');

    const day = await openDay(page, s.today);
    const button = day.getByRole('button', { name: `Options for ${nextName}` });
    await button.click();
    const menu = page.getByRole('menu', { name: `Options for ${nextName}` });
    await expect(menu.getByRole('menuitem')).toHaveText(['Log session', 'Edit', 'Move to…', 'Swap…', 'Copy to…', 'Save to Library', 'Delete']);
    await shot(page, 'menu');

    // Escape closes the picker, changes nothing, and focus is back on the ⋯.
    await menu.getByRole('menuitem', { name: 'Swap…' }).click();
    const dialog = page.getByRole('dialog', { name: `Swap ${nextName}` });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(/^Luis SwapCard.* · /)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(button).toBeFocused();
    expect((await admin.from('workouts').select('name').eq('id', nextId).single()).data?.name).toBe(nextName);

    await button.click();
    await menu.getByRole('menuitem', { name: 'Swap…' }).click();
    await expect(dialog.getByRole('button', { name: s.libName }).first()).toBeVisible();
    // It says what is lost: no Undo.
    await expect(dialog.getByText(/exercises and changes are removed, and this can.t be undone/)).toBeVisible();
    await shot(page, 'picker');
    await dialog.getByRole('button', { name: s.libName }).first().click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText(`Swapped ${nextName} for ${s.libName} on `)).toBeVisible();
    await expectSwapped({ workoutId: nextId, clientId: s.clientId, date: s.today, libName: s.libName, oldName: nextName });
    // The card shows the new workout, still today, and focus is on its ⋯.
    const swapped = day.getByRole('button', { name: `Options for ${s.libName}` });
    await expect(swapped).toBeFocused();
    await shot(page, 'toast');
    await page.getByRole('button', { name: 'Dismiss' }).click();
    await shot(page, 'after-swap-card');
  });

  test('the Overview Today card ⋯ → Swap… swaps it (saved); a workout being trained has no Swap', async ({ page }) => {
    test.slow();
    const s = await newClient(page, 'SwapToday');
    const name = `Knee ${s.tag}`;
    const id = await s.planned(name, s.today);
    await page.goto(`/clients/${s.clientId}`);
    const todayCard = page.getByRole('region', { name: 'Today', exact: true });
    const button = todayCard.getByRole('button', { name: `Options for ${name}` });
    await button.click();
    const menu = page.getByRole('menu', { name: `Options for ${name}` });
    await expect(menu.getByRole('menuitem')).toHaveText(['Edit', 'Move to…', 'Swap…', 'Copy to…', 'Save to Library', 'Delete']);
    await menu.getByRole('menuitem', { name: 'Swap…' }).click();
    const dialog = page.getByRole('dialog', { name: `Swap ${name}` });
    // The Overview has no library loaded: the picker reads it.
    await dialog.getByRole('button', { name: s.libName }).first().click();
    await expect(page.getByText(`Swapped ${name} for ${s.libName} on `)).toBeVisible();
    await expectSwapped({ workoutId: id, clientId: s.clientId, date: s.today, libName: s.libName, oldName: name });
    await expect(todayCard.getByRole('heading', { name: s.libName })).toBeVisible();
    await expect(todayCard.getByRole('button', { name: `Options for ${s.libName}` })).toBeFocused();

    // Started (in progress): the menu has no Swap.
    await seedLog(admin, { workspaceId, clientId: s.clientId, name: s.libName, plannedWorkoutId: id, status: 'in_progress', startedAt: new Date(Date.now() - 600_000).toISOString(), loggedBy: s.clientId });
    await page.goto(`/clients/${s.clientId}/training?view=1w&from=${s.today}`);
    const live = (await openDay(page, s.today)).getByRole('button', { name: `Options for ${s.libName}` });
    await live.click();
    const liveMenu = page.getByRole('menu', { name: `Options for ${s.libName}` });
    await expect(liveMenu.getByRole('menuitem', { name: 'Edit' })).toBeVisible();
    await expect(liveMenu.getByRole('menuitem', { name: 'Swap…' })).toHaveCount(0);
  });
});

test.describe('wide (1440)', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('in the week view, a workout\'s ⋯ → Swap… replaces it on its day; focus comes back to its ⋯', async ({ page }) => {
    test.slow();
    const s = await newClient(page, 'SwapWeek');
    const day = addDays(s.today, 2);
    const name = `Upper ${s.tag}`;
    const id = await s.planned(name, day);
    await page.goto(`/clients/${s.clientId}/training?view=1w&from=${day}`);
    const cell = await openDay(page, day);
    const button = cell.getByRole('button', { name: `Options for ${name}` });
    await button.click();
    const menu = cell.getByRole('menu', { name: `Options for ${name}` });
    await expect(menu.getByRole('menuitem')).toHaveText(['Edit', 'Move to…', 'Swap…', 'Copy to…', 'Save to Library', 'Delete']);
    await shot(page, 'menu');
    await menu.getByRole('menuitem', { name: 'Swap…' }).click();
    const dialog = page.getByRole('dialog', { name: `Swap ${name}` });
    await expect(dialog.getByRole('button', { name: s.libName }).first()).toBeVisible();
    await shot(page, 'picker');
    await dialog.getByRole('button', { name: s.libName }).first().click();
    await expect(dialog).toBeHidden();
    // Shown at once on the same day, and saved.
    await expect(cell.getByText(s.libName, { exact: true })).toBeVisible();
    await expect(cell.getByText(name, { exact: true })).toHaveCount(0);
    await expect(page.getByText(`Swapped ${name} for ${s.libName} on `)).toBeVisible();
    await shot(page, 'toast');
    await expectSwapped({ workoutId: id, clientId: s.clientId, date: day, libName: s.libName, oldName: name });
    await expect(cell.getByRole('button', { name: `Options for ${s.libName}` })).toBeFocused();
    await expect(page.getByText('All changes saved')).toBeVisible();
    // An untouched copy of the library workout now: "In Library".
    await page.reload();
    await cell.getByRole('button', { name: `Options for ${s.libName}` }).click();
    await expect(cell.getByRole('menu', { name: `Options for ${s.libName}` }).getByRole('menuitem', { name: /In Library/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await shot(page, 'after-swap-card');
  });

  test("a busy day: Swap… on the middle workout keeps the day's order", async ({ page }) => {
    test.slow();
    const s = await newClient(page, 'SwapBusy');
    const day = addDays(s.today, 1);
    const names = ['First', 'Middle', 'Last'].map((n) => `${n} ${s.tag}`);
    const ids: string[] = [];
    for (const n of names) {
      ids.push(await s.planned(n, day));
      await new Promise((r) => setTimeout(r, 20));
    }
    await page.goto(`/clients/${s.clientId}/training?view=1w&from=${day}`);
    const cell = await openDay(page, day);
    await expect(dayTile(page, day)).toHaveAccessibleName(/, 3 workouts$/);
    await cell.getByRole('button', { name: `Options for ${names[1]}` }).click();
    await page.getByRole('menu', { name: `Options for ${names[1]}` }).getByRole('menuitem', { name: 'Swap…' }).click();
    const dialog = page.getByRole('dialog', { name: `Swap ${names[1]}` });
    await dialog.getByRole('button', { name: s.libName }).first().click();
    await expect(dialog).toBeHidden();
    await expectSwapped({ workoutId: ids[1]!, clientId: s.clientId, date: day, libName: s.libName, oldName: names[1]! });
    const order = await admin.from('workouts').select('id').eq('client_id', s.clientId).eq('scheduled_on', day).order('created_at').order('id');
    expect(order.data?.map((r) => r.id)).toEqual(ids);
    // The same three, in the same order, the middle one swapped.
    await expect(cell.getByRole('listitem')).toHaveText([new RegExp(names[0]!), new RegExp(s.libName), new RegExp(names[2]!)]);
  });

  test('no Swap for a done, an in-progress or a client-added workout; month view offers it for a planned one', async ({ page }) => {
    test.slow();
    const s = await newClient(page, 'SwapNot');
    const doneName = `Done ${s.tag}`;
    const doneId = await s.planned(doneName, s.today);
    await seedLog(admin, { workspaceId, clientId: s.clientId, name: doneName, plannedWorkoutId: doneId, startedAt: new Date(Date.now() - 3_600_000).toISOString(), finishedAt: new Date().toISOString(), loggedBy: s.clientId });
    const liveName = `Live ${s.tag}`;
    const liveId = await s.planned(liveName, addDays(s.today, 1));
    await seedLog(admin, { workspaceId, clientId: s.clientId, name: liveName, plannedWorkoutId: liveId, status: 'in_progress', startedAt: new Date(Date.now() - 600_000).toISOString(), loggedBy: s.clientId });
    const ownName = `Own ${s.tag}`;
    // This one has no planned day: the calendar puts it on the day it finished. 50 minutes ago is yesterday until 00:50, so never before today began.
    const dayStart = await page.evaluate((d) => new Date(`${d}T00:00:00`).getTime(), s.today);
    const ownFinish = new Date(Math.max(Date.now() - 3_000_000, dayStart)).toISOString();
    await seedLog(admin, { workspaceId, clientId: s.clientId, name: ownName, startedAt: new Date(Date.now() - 7_200_000).toISOString(), finishedAt: ownFinish, loggedBy: s.clientId });
    const planName = `Plan ${s.tag}`;
    await s.planned(planName, addDays(s.today, 2));

    const noSwap = async (name: string, date: string) => {
      const card = await openDay(page, date);
      await expect(card.getByText(name, { exact: true })).toBeVisible();
      const button = card.getByRole('button', { name: `Options for ${name}` });
      if ((await button.count()) === 0) return; // no menu at all (nothing to swap)
      await button.click();
      const menu = page.getByRole('menu', { name: `Options for ${name}` });
      await expect(menu.getByRole('menuitem').first()).toBeVisible();
      await expect(menu.getByRole('menuitem', { name: 'Swap…' })).toHaveCount(0);
      await page.keyboard.press('Escape');
    };
    await page.goto(`/clients/${s.clientId}/training?view=2w&from=${s.today}`);
    await expect((await openDay(page, addDays(s.today, 2))).getByText(planName, { exact: true })).toBeVisible();
    await noSwap(doneName, s.today);
    await noSwap(liveName, addDays(s.today, 1));
    await noSwap(ownName, s.today);

    await page.goto(`/clients/${s.clientId}/training?view=month&from=${addDays(s.today, 2)}`);
    const cell = await openDay(page, addDays(s.today, 2));
    await cell.getByRole('button', { name: `Options for ${planName}` }).click();
    await expect(cell.getByRole('menu', { name: `Options for ${planName}` }).getByRole('menuitem', { name: 'Swap…' })).toBeVisible();
  });
});
