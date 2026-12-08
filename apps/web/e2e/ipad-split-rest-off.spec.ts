import { expect, test, type Page } from '@playwright/test';
import { createProgram, pickExercise, serviceClient, setRow, signInAsCoach } from './helpers';

// Head coach, 8 Dec. (1) The workout builder's two panes (list left, every exercise's editor right) on an iPad in
// landscape too: the full-page builder splits from 1000 px of builder width. An iPad in portrait keeps the cards, and
// a sheet (a program day) keeps one column at any width, desktop included. (2) #38: a new exercise starts with Rest
// off; the coach turns it on per exercise. Uses only exercises in the CI fixture.
//
// IPAD_SHOTS_DIR=/some/dir saves the screenshots for the PR (Dark, plus one Light).

const SHOTS = process.env.IPAD_SHOTS_DIR;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};
const light = (page: Page) => page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));

const admin = serviceClient();
const unique = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;
const programs: string[] = [];
test.afterAll(async () => {
  if (programs.length) await admin.from('programs').delete().in('name', programs);
});

const editor = (page: Page) => page.getByRole('region', { name: 'Exercise details', exact: true });
const restChip = (page: Page, exercise: string) => page.getByRole('button', { name: `Rest for ${exercise}`, exact: true }).locator('visible=true');

async function twoExercises(page: Page) {
  await page.goto('/workouts/new');
  await page.getByLabel('Workout name').fill('iPad split');
  await pickExercise(page, '+ Exercise', 'Pushups');
  await pickExercise(page, '+ Exercise', 'Pullups');
}

for (const { name, width, height, split } of [
  { name: 'ipad-1366-landscape', width: 1366, height: 1024, split: true },
  { name: 'ipad-1180-landscape', width: 1180, height: 820, split: true },
  { name: 'ipad-1024-portrait', width: 1024, height: 1366, split: false },
]) {
  test(`${name}: ${split ? 'two panes' : 'the cards'}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await signInAsCoach(page);
    await twoExercises(page);
    if (split) {
      await expect(editor(page)).toBeVisible();
      await expect(setRow(page, 'Pushups', 'set 1')).toBeVisible();
      await expect(setRow(page, 'Pullups', 'set 1')).toBeVisible();
      // Not in a second copy beside the panes.
      await expect(page.getByRole('group', { name: 'Pushups set 1', exact: true })).toHaveCount(1);
    } else {
      await expect(editor(page)).toBeHidden();
      await expect(setRow(page, 'Pullups', 'set 1')).toBeVisible();
    }
    await shot(page, name);
  });
}

test('a program day sheet on a 1440 desktop keeps one column', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const program = `Sheet ${unique()}`;
  programs.push(program);
  await signInAsCoach(page);
  await createProgram(page, program, 1, []);
  await page.getByRole('button', { name: 'Add a workout to week 1, day 1', exact: true }).click();
  await page.getByRole('dialog', { name: 'Add a workout to Week 1, Day 1' }).getByRole('button', { name: /New workout/ }).click();
  const sheet = page.getByRole('dialog', { name: 'New workout' });
  await sheet.getByLabel('Workout name').fill('Sheet one column');
  for (const exercise of ['Pushups', 'Pullups']) {
    await sheet.getByRole('button', { name: '+ Exercise', exact: true }).click();
    const picker = page.getByRole('dialog', { name: 'Add exercises' });
    await picker.getByLabel('Search exercises').fill(exercise);
    await picker.getByRole('option', { name: exercise, exact: true }).click();
    await picker.getByRole('button', { name: 'Add 1 exercise', exact: true }).click();
    await expect(picker).toBeHidden();
  }
  await expect(setRow(page, 'Pullups', 'set 1')).toBeVisible();
  await expect(sheet.getByRole('region', { name: 'Exercise details', exact: true })).toBeHidden();
  await shot(page, 'desktop-1440-program-day-sheet');
});

test('#38: a new exercise starts with Rest off; on gives 1:30, and + Set copies it', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 1024 });
  await signInAsCoach(page);
  await page.goto('/workouts/new');
  await page.getByLabel('Workout name').fill('Rest off');
  await pickExercise(page, '+ Exercise', 'Pushups');
  const set1 = setRow(page, 'Pushups', 'set 1');
  await expect(restChip(page, 'Pushups')).toHaveAttribute('aria-pressed', 'false');
  await expect(set1.getByLabel('Rest (m:ss)')).toHaveCount(0);
  // + Set on an exercise with Rest off adds no rest either.
  await page.getByRole('button', { name: 'Add a set to Pushups' }).locator('visible=true').click();
  await expect(setRow(page, 'Pushups', 'set 2').getByLabel('Rest (m:ss)')).toHaveCount(0);
  await shot(page, 'new-exercise-rest-off');
  await light(page);
  await shot(page, 'new-exercise-rest-off-light');
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));

  await restChip(page, 'Pushups').click();
  await expect(restChip(page, 'Pushups')).toHaveAttribute('aria-pressed', 'true');
  await expect(set1.getByLabel('Rest (m:ss)')).toHaveValue('1:30');
  await expect(setRow(page, 'Pushups', 'set 2').getByLabel('Rest (m:ss)')).toHaveValue('1:30');
});

test('#42: joining pads the shorter exercise, and the superset "+ Set" keeps the counts equal', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 1024 });
  await signInAsCoach(page);
  await page.goto('/workouts/new');
  await page.getByLabel('Workout name').fill('Even supersets');
  await pickExercise(page, '+ Exercise', 'Pushups');
  for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Add a set to Pushups' }).locator('visible=true').click();
  await pickExercise(page, '+ Exercise', 'Pullups');
  await expect(setRow(page, 'Pullups', 'set 2')).toHaveCount(0);
  // 3 sets and 1: joined, Pullups gets two copies of its set.
  await page.getByRole('button', { name: 'Superset Pushups with Pullups' }).locator('visible=true').click();
  await expect(setRow(page, 'Pullups', 'set 3')).toBeVisible();
  await expect(setRow(page, 'Pullups', 'set 4')).toHaveCount(0);
  // The superset's + Set: both to 4.
  await page.getByRole('button', { name: 'Add a set to every exercise in the superset' }).locator('visible=true').first().click();
  await expect(setRow(page, 'Pushups', 'set 4')).toBeVisible();
  await expect(setRow(page, 'Pullups', 'set 4')).toBeVisible();
  await expect(setRow(page, 'Pullups', 'set 5')).toHaveCount(0);
  await shot(page, 'superset-even-sets');
});
