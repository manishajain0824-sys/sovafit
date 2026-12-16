import { expect, test, type Page } from '@playwright/test';
import { pickExercise, serviceClient, setRow, signInAsCoach, answerBlankExercises } from './helpers';

// The wide workout builder (approved "Wide workout builder" mockup, head coach 8 Dec): on a 1440 px desktop the
// exercises are compact rows on the left and every exercise's editor is stacked on the right; a row scrolls the right
// pane to its exercise, and each pane scrolls on its own. Narrower screens keep the cards (the other builder specs run
// at 1280 px). Uses only exercises in the CI fixture.

test.use({ viewport: { width: 1440, height: 900 } });

const MOVE_NAME = `Wide builder move ${Date.now()}`;
test.afterAll(async () => {
  await serviceClient().from('workouts').delete().eq('name', MOVE_NAME).is('client_id', null);
});

const list = (page: Page) => page.getByRole('region', { name: 'Exercises', exact: true });
const editor = (page: Page) => page.getByRole('region', { name: 'Exercise details', exact: true });
const row = (page: Page, exercise: string) => list(page).getByRole('button', { name: new RegExp(`^${exercise}: `) });

test('two panes: pick a row to edit its sets, a new exercise is picked, the Superset switch still works', async ({ page }) => {
  await signInAsCoach(page);
  await page.goto('/workouts/new');
  await page.getByLabel('Workout name').fill('Wide builder');
  await expect(editor(page)).toContainText('Add an exercise');

  // Each exercise added is picked straight away.
  await pickExercise(page, '+ Exercise', 'Pushups');
  await expect(row(page, 'Pushups')).toHaveAttribute('aria-pressed', 'true');
  await pickExercise(page, '+ Exercise', 'Pullups');
  await expect(row(page, 'Pullups')).toHaveAttribute('aria-pressed', 'true');
  await expect(row(page, 'Pushups')).toHaveAttribute('aria-pressed', 'false');
  await expect(setRow(page, 'Pullups', 'set 1')).toBeVisible();
  // Every exercise's sets are on the right, one under the other.
  await expect(setRow(page, 'Pushups', 'set 1')).toBeVisible();
  // The cards layout is not shown alongside.
  await expect(page.getByRole('button', { name: /^Pushups: / })).toHaveCount(1);

  // Picking a row shows its editor on the right; + Set copies its last set there, and its summary follows.
  await row(page, 'Pushups').click();
  await expect(row(page, 'Pushups')).toHaveAttribute('aria-pressed', 'true');
  const pane = editor(page);
  await expect(pane.getByRole('button', { name: 'Swap exercise: Pushups', exact: true })).toBeVisible();
  await expect(pane.getByRole('group', { name: 'Measurements for Pushups' })).toBeVisible();
  await expect(pane.getByRole('button', { name: 'More for Pushups', exact: true })).toBeVisible();
  await pane.getByRole('button', { name: 'Add a set to Pushups' }).click();
  await expect(setRow(page, 'Pushups', 'set 2')).toBeVisible();
  await expect(row(page, 'Pushups')).toHaveAttribute('aria-label', /^Pushups: 2 sets/);
  await expect(pane.getByLabel('Each side for Pushups')).toBeVisible();
  await expect(pane.getByLabel('Tempo for Pushups')).toBeVisible();
  await expect(pane.getByRole('textbox', { name: 'Note for Pushups' })).toBeVisible();
  // A row brings its exercise into view in the right pane, which scrolls on its own (the page doesn't).
  await expect(pane.getByRole('button', { name: 'Swap exercise: Pushups', exact: true })).toBeInViewport();
  expect(await pane.evaluate((el) => getComputedStyle(el).overflowY)).toBe('auto');

  // The keyboard picks rows too.
  await row(page, 'Pullups').focus();
  await page.keyboard.press('Enter');
  await expect(row(page, 'Pullups')).toHaveAttribute('aria-pressed', 'true');

  // The Superset switch between the rows joins them; the picked exercise stays picked.
  const link = list(page).getByRole('button', { name: 'Superset Pushups with Pullups' });
  await expect(link).toHaveAttribute('aria-pressed', 'false');
  await link.click();
  await expect(link).toHaveAttribute('aria-pressed', 'true');
  await expect(row(page, 'Pullups')).toHaveAttribute('aria-pressed', 'true');
  // Rest starts off on a new exercise (#38).
  await pane.getByRole('button', { name: 'Rest for Pullups', exact: true }).click();
  await expect(setRow(page, 'Pullups', 'set 1').getByLabel('Rest (m:ss)')).toHaveValue('1:30');
  await row(page, 'Pushups').click();
  // A1 goes straight on to A2: no rest box.
  await expect(setRow(page, 'Pushups', 'set 1').getByLabel('Rest (m:ss)')).toHaveCount(0);

  // Deleting the picked exercise picks its neighbour.
  await link.click();
  await expect(link).toHaveAttribute('aria-pressed', 'false');
  await row(page, 'Pushups').click();
  await pane.getByRole('button', { name: 'More for Pushups', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Delete exercise' }).click();
  await expect(row(page, 'Pushups')).toHaveCount(0);
  await expect(row(page, 'Pullups')).toHaveAttribute('aria-pressed', 'true');
  await expect(setRow(page, 'Pullups', 'set 1')).toBeVisible();
  // Focus lands on the row picked in its place.
  await expect(row(page, 'Pullups')).toBeFocused();

  // No sideways scrolling, and the rows are big enough to tap.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect((await row(page, 'Pullups').boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

test('the exercise picked by default stays in the right pane after it moves', async ({ page }) => {
  await signInAsCoach(page);
  await page.goto('/workouts/new');
  await page.getByLabel('Workout name').fill(MOVE_NAME);
  await page.getByRole('button', { name: '+ Exercise', exact: true }).click();
  const picker = page.getByRole('dialog', { name: 'Add exercises' });
  for (const exercise of ['Pushups', 'Pullups', 'Plank']) {
    await picker.getByLabel('Search exercises').fill(exercise);
    await picker.getByRole('option', { name: exercise, exact: true }).click();
  }
  await picker.getByRole('button', { name: 'Add 3 exercises' }).click();
  await expect(picker).toBeHidden();
  // Reload: nothing clicked, so the first exercise is picked by default.
  await page.getByRole('button', { name: 'Save workout' }).click();
  await answerBlankExercises(page);
  await expect(page).toHaveURL(/\/workouts\/[0-9a-f-]{36}$/);
  await expect(page.getByText('Saved')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Workout name')).toHaveValue(MOVE_NAME);
  await expect(row(page, 'Pushups')).toHaveAttribute('aria-pressed', 'true');

  const pane = editor(page);
  await pane.getByRole('button', { name: 'More for Pushups', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Move to…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Move Pushups to…' });
  await dialog.getByRole('button', { name: /Plank/ }).click();
  await expect(dialog).toBeHidden();
  // Pushups is now last, and still the one shown on the right.
  await expect(list(page).getByRole('button', { name: /: / }).last()).toHaveAccessibleName(/^Pushups: /);
  await expect(row(page, 'Pushups')).toHaveAttribute('aria-pressed', 'true');
  await expect(pane.getByRole('button', { name: 'Swap exercise: Pushups', exact: true })).toBeVisible();

});
