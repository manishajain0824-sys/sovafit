import { expect, test, type Page } from '@playwright/test';
import { createProgram, createWorkout, programCell, serviceClient, setRow, signInAsCoach, listRow, workoutPageMenu, answerBlankExercises } from './helpers';

// Faster building (spec: docs/superpowers/specs/2026-11-06-coach-faster-building-design.md): several exercises at
// once (each starts with 1 set), duplicate a workout or program, copy a program week. (Copy set 1 / fill down gave way to
// "+ Set (copies last set)" in the editor redesign: see workout-editor.spec.ts.)
// Uses only exercises in the CI fixture.

const admin = serviceClient();
const unique = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;
const created: { workouts: string[]; programs: string[] } = { workouts: [], programs: [] };

test.afterAll(async () => {
  if (created.programs.length) await admin.from('programs').delete().in('name', created.programs);
  if (created.workouts.length) await admin.from('workouts').delete().in('name', created.workouts).is('client_id', null);
});

const saved = (page: Page) => expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeVisible();

test('add three exercises at once, each with 1 set; + Set copies it, and save', async ({ page }) => {
  const name = `Fast build ${unique()}`;
  created.workouts.push(name);
  await signInAsCoach(page);
  await page.goto('/workouts/new');
  await page.getByLabel('Workout name').fill(name);

  // One picker, three picks, in this order. No sets control: each exercise starts with one set.
  await page.getByRole('button', { name: '+ Exercise', exact: true }).click();
  const picker = page.getByRole('dialog', { name: 'Add exercises' });
  const search = picker.getByLabel('Search exercises');
  for (const exercise of ['Pushups', 'Barbell Squat', 'Pullups']) {
    await search.fill(exercise);
    await picker.getByRole('option', { name: exercise, exact: true }).click();
  }
  await expect(picker.getByRole('group', { name: 'Sets each' })).toHaveCount(0);
  await expect(picker.getByText('Each exercise is added with 1 set.', { exact: false })).toBeVisible();
  await picker.getByRole('button', { name: 'Add 3 exercises', exact: true }).click();
  await expect(picker).toBeHidden();

  // Block titles, top to bottom (each block is a <section> whose <header> holds its title).
  await expect(page.locator('section header h2')).toHaveText(['Pushups', 'Barbell Squat', 'Pullups']);
  await expect(setRow(page, 'Barbell Squat', 'set 1')).toBeVisible();
  await expect(setRow(page, 'Barbell Squat', 'set 2')).toHaveCount(0);

  const first = setRow(page, 'Barbell Squat', 'set 1');
  await first.getByLabel('Reps', { exact: true }).fill('5');
  await first.getByLabel('Weight (kg)').fill('100');
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Add a set to Barbell Squat' }).click();
  await expect(setRow(page, 'Barbell Squat', 'set 4').getByLabel('Weight (kg)')).toHaveValue('100');
  await setRow(page, 'Barbell Squat', 'set 3').getByLabel('Weight (kg)').fill('110');

  await page.getByRole('button', { name: 'Save workout' }).click();
  await answerBlankExercises(page);
  await expect(page).toHaveURL(/\/workouts\/[0-9a-f-]{36}$/);
  await expect(page.getByText('Saved')).toBeVisible();
  await page.reload();
  await expect(setRow(page, 'Barbell Squat', 'set 3').getByLabel('Weight (kg)')).toHaveValue('110');
  await expect(setRow(page, 'Barbell Squat', 'set 2').getByLabel('Reps', { exact: true })).toHaveValue('5');
  await expect(setRow(page, 'Pushups', 'set 1')).toBeVisible();
  await expect(setRow(page, 'Pushups', 'set 2')).toHaveCount(0);
});

test('the Superset switch joins two exercises, and the old superset button is gone', async ({ page }) => {
  await signInAsCoach(page);
  await page.goto('/workouts/new');
  await expect(page.getByRole('button', { name: /circuit/i })).toHaveCount(0);
  await page.getByRole('button', { name: '+ Exercise', exact: true }).click();
  const picker = page.getByRole('dialog');
  const search = picker.getByLabel('Search exercises');
  for (const exercise of ['Pushups', 'Pullups']) {
    await search.fill(exercise);
    await picker.getByRole('option', { name: exercise, exact: true }).click();
  }
  await picker.getByRole('button', { name: 'Add 2 exercises' }).click();
  const link = page.getByRole('button', { name: 'Superset Pushups with Pullups' });
  await expect(link).toHaveAttribute('aria-pressed', 'false');
  await link.click();
  await expect(link).toHaveAttribute('aria-pressed', 'true');
  // Rest starts off on a new exercise (#38): on for the round's last exercise.
  await page.getByRole('button', { name: 'Rest for Pullups', exact: true }).locator('visible=true').click();
  // A1 / A2: the first goes straight on to the second, so only the second has a rest box.
  await expect(setRow(page, 'Pushups', 'set 1').getByLabel('Rest (m:ss)')).toHaveCount(0);
  await expect(setRow(page, 'Pullups', 'set 1').getByLabel('Rest (m:ss)')).toHaveValue('1:30');
});

test('duplicate a workout from its page and from the list', async ({ page }) => {
  const name = `Dup ${unique()}`;
  created.workouts.push(name, `${name} (copy)`);
  await signInAsCoach(page);
  await createWorkout(page, name);
  const original = page.url();

  await workoutPageMenu(page, name, 'Duplicate');
  await expect(page.getByRole('heading', { level: 1, name: `${name} (copy)` })).toBeVisible();
  expect(page.url()).not.toBe(original);
  await expect(setRow(page, 'Barbell Squat', 'set 3').getByLabel('Reps', { exact: true })).toHaveValue('8');

  // From the list, the copy of the copy gets its own " (copy)".
  created.workouts.push(`${name} (copy) (copy)`);
  await page.goto(`/workouts?q=${encodeURIComponent(name)}`);
  await page.getByRole('button', { name: `More actions for ${name} (copy)`, exact: true }).click();
  await page.getByRole('menuitem', { name: 'Duplicate' }).click();
  await expect(page.getByRole('heading', { level: 1, name: `${name} (copy) (copy)` })).toBeVisible();
  await page.goto(`/workouts?q=${encodeURIComponent(name)}`);
  await expect(page.getByRole('list', { name: 'Workouts' }).getByRole('listitem')).toHaveCount(3);
});

test('duplicate a program, then copy and repeat a week', async ({ page }) => {
  // Builds a workout and a 3-week program, then duplicates, copies and reloads: about 28 s on CI, too close to 30.
  test.slow();
  const workout = `Week copy ${unique()}`;
  const program = `Copy weeks ${unique()}`;
  created.workouts.push(workout);
  created.programs.push(program, `${program} (copy)`);
  await signInAsCoach(page);
  await createWorkout(page, workout);
  await createProgram(page, program, 3, [
    { week: 1, day: 1, workoutName: workout },
    { week: 1, day: 4, workoutName: workout },
    { week: 2, day: 3, workoutName: workout },
  ]);
  const chip = (week: number, day: number) => programCell(page, week, day).getByRole('button', { name: workout, exact: true });

  // Duplicate from the list: same weeks and workouts, its own page.
  await page.goto('/programs');
  await page.getByRole('button', { name: `More for ${program}`, exact: true }).click();
  await page.getByRole('menu', { name: `More for ${program}` }).getByRole('menuitem', { name: 'Duplicate' }).click();
  await expect(page.getByRole('heading', { level: 1, name: `${program} (copy)` })).toBeVisible();
  await expect(page.getByText('Copied. Workouts are shared with the original — editing a workout changes both.')).toBeVisible();
  await expect(chip(1, 1)).toBeVisible();
  await expect(chip(1, 4)).toBeVisible();
  await expect(chip(2, 3)).toBeVisible();

  // Copy week 1 to week 2: week 2 already has a workout, so the dialog asks before replacing it.
  await page.getByRole('button', { name: 'Copy week 1', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Copy week 1' });
  // A duplicate is a new program, so Live Sync is on.
  await expect(dialog).toContainText('Live Sync is on: clients on this program get this change from today on.');
  await dialog.getByLabel('Copy to').selectOption({ label: 'Week 2' });
  await dialog.getByRole('button', { name: 'Copy', exact: true }).click();
  await expect(dialog.getByRole('status')).toHaveText("Week 2 already has 1 workout. Copying replaces it with week 1's 2 workouts.");
  await dialog.getByRole('button', { name: 'Replace week 2' }).click();
  await expect(dialog).toBeHidden();
  await expect(chip(2, 1)).toBeVisible();
  await expect(chip(2, 4)).toBeVisible();
  await expect(chip(2, 3)).toHaveCount(0);
  await saved(page);

  // Repeat week 1 for every following week: week 3 was empty, but week 2 is not, so it asks again.
  await page.getByRole('button', { name: 'Copy week 1', exact: true }).click();
  await dialog.getByLabel('Copy to').selectOption({ label: 'Weeks 2–3' });
  await dialog.getByRole('button', { name: 'Copy', exact: true }).click();
  await dialog.getByRole('button', { name: 'Replace weeks 2 to 3' }).click();
  await expect(chip(3, 1)).toBeVisible();
  await expect(chip(3, 4)).toBeVisible();
  await saved(page);

  await page.reload();
  for (const week of [1, 2, 3]) {
    await expect(chip(week, 1)).toBeVisible();
    await expect(chip(week, 4)).toBeVisible();
  }
  await expect(page.getByRole('table', { name: 'Program weeks' }).getByRole('button', { name: workout, exact: true })).toHaveCount(6);

  // The original program is untouched.
  await page.goto('/programs');
  await listRow(page.getByRole('list', { name: 'Programs' }), program).getByRole('link').click();
  await expect(chip(2, 3)).toBeVisible();
  await expect(chip(3, 1)).toHaveCount(0);
});
