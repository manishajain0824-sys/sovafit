import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { demoWorkspace, seedLibraryWorkout, seedProgram, unique } from './assign-helpers';
import { serviceClient, signInAsCoach } from './helpers';

// Planner whole-day swap (plan §4, frames 8-9): the Swap pill beside DAY N opens "Swap Day N workout"; a pick waits in
// the Save bar (no scope question) and only Save writes it. Trade two days (swap_program_days) or put a program copy
// of a Library workout on a day (saveSlotCopy). Discard and Cancel leave the program as it was.

const admin = serviceClient();
const created: { workouts: string[]; programs: string[] } = { workouts: [], programs: [] };

test.afterAll(async () => {
  for (const name of created.workouts) await admin.from('workouts').delete().like('name', `${name}%`).is('client_id', null);
  if (created.programs.length) await admin.from('programs').delete().in('name', created.programs);
});

const week = (page: Page) => page.getByRole('region', { name: /Week \d+/ });
const saveBar = (page: Page) => page.getByRole('region', { name: 'Unsaved changes' });
const daysOf = async (programId: string) => {
  const { data, error } = await admin.from('program_workouts').select('day, workout_id').eq('program_id', programId).order('day');
  if (error) throw error;
  return data;
};

async function setup(tag: string) {
  const ws = await demoWorkspace(admin);
  const a = `Swap ${tag} Upper ${unique()}`;
  const b = `Swap ${tag} Lower ${unique()}`;
  const c = `Swap ${tag} Full ${unique()}`;
  const p = `Swap ${tag} Block ${unique()}`;
  created.workouts.push(a, b, c);
  created.programs.push(p);
  const aId = await seedLibraryWorkout(admin, ws, a);
  const bId = await seedLibraryWorkout(admin, ws, b);
  const cId = await seedLibraryWorkout(admin, ws, c);
  const pId = await seedProgram(admin, ws, p, 1, [
    { week: 1, day: 2, workoutId: aId },
    { week: 1, day: 4, workoutId: bId },
  ]);
  return { a, b, c, aId, bId, cId, pId };
}

test('trade two days: pending in the Save bar, nothing written until Save, Save persists across a reload', async ({ page }) => {
  const s = await setup('Trade');
  await page.setViewportSize({ width: 1440, height: 900 });
  await signInAsCoach(page);
  await page.goto(`/planner?program=${s.pId}&week=1`);

  const pill = week(page).getByRole('button', { name: 'Swap Day 4 workout' });
  await pill.click();
  const dialog = page.getByRole('dialog', { name: 'Swap Day 4 workout' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('searchbox', { name: 'Search workouts' })).toBeVisible();
  // Tab never reaches the page behind the dialog. After its last button a native modal hands focus to the browser itself
  // (the active element is then the body), and the next Tab comes back in. Once round, however many workouts it lists.
  const focusAt = () => dialog.evaluate((d) => {
    const el = document.activeElement;
    if (d.contains(el)) return 'dialog';
    return !el || el === document.body ? 'browser' : `behind the dialog: ${el.outerHTML.slice(0, 120)}`;
  });
  const stops = await dialog.locator('button, input, a[href]').count();
  for (let i = 0; i < stops + 2; i++) {
    await page.keyboard.press('Tab');
    expect(await focusAt()).toMatch(/^(dialog|browser)$/);
  }
  if ((await focusAt()) === 'browser') await page.keyboard.press('Tab');
  expect(await focusAt()).toBe('dialog');
  const day2 = dialog.getByRole('list', { name: 'Other days this week' }).getByRole('button', { name: new RegExp(`^Day 2 · ${s.a}`) });
  await expect(day2).toContainText('Swaps the two days around');
  const box = await day2.boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  await day2.click();
  await expect(dialog).toHaveCount(0);

  // Pending: the screen shows the trade, the database doesn't have it.
  await expect(saveBar(page)).toContainText('Day 2 and Day 4 · Not saved yet');
  await expect(page.getByRole('button', { name: 'Save Changes' })).toBeEnabled();
  expect(await daysOf(s.pId)).toEqual([{ day: 2, workout_id: s.aId }, { day: 4, workout_id: s.bId }]);
  // No scope question: Save writes it straight away. A double click saves once (twice would trade the days back).
  await saveBar(page).getByRole('button', { name: 'Save day swap, Day 2 and Day 4' }).dblclick({ force: true });
  await expect(page.getByRole('status')).toHaveText('Swapped Day 2 and Day 4.');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(saveBar(page)).toHaveCount(0);
  await expect.poll(() => daysOf(s.pId)).toEqual([{ day: 2, workout_id: s.bId }, { day: 4, workout_id: s.aId }]);

  await page.reload();
  const swapped = week(page).getByRole('region', { name: s.a });
  await expect(swapped.getByText('Day 4', { exact: true })).toBeVisible();
  await expect(week(page).getByRole('region', { name: s.b }).getByText('Day 2', { exact: true })).toBeVisible();
});

test('Cancel and Discard leave the program as it was; a pending Library pick saves as a program copy', async ({ page }) => {
  const s = await setup('Lib');
  await page.setViewportSize({ width: 1440, height: 900 });
  await signInAsCoach(page);
  await page.goto(`/planner?program=${s.pId}&week=1`);

  // Cancel in the picker: nothing pending.
  await week(page).getByRole('button', { name: 'Swap Day 2 workout' }).click();
  const dialog = page.getByRole('dialog', { name: 'Swap Day 2 workout' });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(saveBar(page)).toHaveCount(0);

  // Trade picked, then Discard: the screen goes back, the database never changed.
  await week(page).getByRole('button', { name: 'Swap Day 2 workout' }).click();
  await dialog.getByRole('list', { name: 'Other days this week' }).getByRole('button', { name: new RegExp(`^Day 4 · ${s.b}`) }).click();
  await expect(week(page).getByRole('region', { name: s.a }).getByText('Day 4', { exact: true })).toBeVisible();
  await saveBar(page).getByRole('button', { name: 'Discard day swap, Day 2 and Day 4' }).click();
  await expect(saveBar(page)).toHaveCount(0);
  await expect(week(page).getByRole('region', { name: s.a }).getByText('Day 2', { exact: true })).toBeVisible();
  expect(await daysOf(s.pId)).toEqual([{ day: 2, workout_id: s.aId }, { day: 4, workout_id: s.bId }]);

  // Library pick: search, pick, pending until Save.
  await week(page).getByRole('button', { name: 'Swap Day 2 workout' }).click();
  await dialog.getByRole('searchbox', { name: 'Search workouts' }).fill(s.c);
  await dialog.getByRole('list', { name: 'Library' }).getByRole('button', { name: s.c }).click();
  await expect(dialog).toHaveCount(0);
  await expect(saveBar(page)).toContainText(`Day 2: ${s.c} · Not saved yet`);
  await expect(week(page).getByRole('region', { name: s.c })).toBeVisible();
  expect(await daysOf(s.pId)).toEqual([{ day: 2, workout_id: s.aId }, { day: 4, workout_id: s.bId }]);
  await saveBar(page).getByRole('button', { name: `Save day swap, Day 2: ${s.c}` }).click();
  await expect(page.getByRole('status')).toContainText('a copy for this program');
  await expect(saveBar(page)).toHaveCount(0);

  // The day points at a new copy, not the Library workout; a Library edit doesn't reach it.
  const day2 = async () => (await daysOf(s.pId)).find((d) => d.day === 2)!.workout_id;
  await expect.poll(day2).not.toBe(s.aId);
  const copyId = await day2();
  expect(copyId).not.toBe(s.cId);
  const { data: copy } = await admin.from('workouts').select('name, client_id').eq('id', copyId).single();
  expect(copy!.name.startsWith(s.c)).toBe(true);
  expect(copy!.client_id).toBeNull();
  await admin.from('workouts').update({ name: `${s.c} renamed` }).eq('id', s.cId);
  expect((await admin.from('workouts').select('name').eq('id', copyId).single()).data!.name).toBe(copy!.name);

  await page.reload();
  await expect(week(page).getByRole('region', { name: copy!.name }).getByText('Day 2', { exact: true })).toBeVisible();
  await expect(saveBar(page)).toHaveCount(0);
});

test('the Swap pill waits while that card has unsaved exercise edits', async ({ page }) => {
  const s = await setup('Dirty');
  await page.setViewportSize({ width: 1440, height: 900 });
  await signInAsCoach(page);
  await page.goto(`/planner?program=${s.pId}&week=1`);
  const card = week(page).getByRole('region', { name: s.a });
  await card.getByRole('button', { name: /^Barbell Squat,/ }).click();
  const editor = card.getByRole('group', { name: 'Edit Barbell Squat' });
  await editor.getByLabel('Sets').fill('4');
  await editor.getByRole('button', { name: 'Done' }).click();
  const pill = card.getByRole('button', { name: 'Swap Day 2 workout' });
  await expect(pill).toHaveAttribute('aria-disabled', 'true');
  // Playwright won't click an aria-disabled button by itself; a coach still can, and is told why.
  await pill.click({ force: true });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('status')).toHaveText('Save or discard the changes to this workout first.');
});

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`${scheme}`, () => {
    test.use({ colorScheme: scheme });
    test(`the Swap pill and the picker pass axe (contrast, names) in ${scheme}`, async ({ page }) => {
      const s = await setup(`Axe ${scheme}`);
      await page.setViewportSize({ width: 1440, height: 900 });
      await signInAsCoach(page);
      await page.goto(`/planner?program=${s.pId}&week=1`);
      const pill = week(page).getByRole('button', { name: 'Swap Day 2 workout' });
      const box = await pill.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const b = getComputedStyle(el, '::before');
        return { w: r.width + 2 * Math.abs(parseFloat(b.left) || 0), h: r.height + 2 * Math.abs(parseFloat(b.top) || 0) };
      });
      expect(box.h).toBeGreaterThanOrEqual(44);
      const pills = await new AxeBuilder({ page }).include('[aria-label^="Swap Day"]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
      expect(pills.violations.map((v) => v.id)).toEqual([]);
      await pill.click();
      const dialog = page.getByRole('dialog', { name: 'Swap Day 2 workout' });
      await expect(dialog.getByRole('list', { name: 'Other days this week' })).toBeVisible();
      // Let the open animation finish, so axe reads the final colours.
      await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null))));
      const r = await new AxeBuilder({ page }).include('dialog[open]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
      expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => `${n.target.join(' ')} ${n.any.map((a) => a.message).join(' ')}`).join(', ')}`)).toEqual([]);
    });
  });
}
