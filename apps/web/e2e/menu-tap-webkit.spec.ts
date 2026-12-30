import { expect, test } from '@playwright/test';
import { pickExercise, seedLoggerWorkout, serviceClient, signInAsCoach } from './helpers';
import { demoWorkspace, freshClient, unique } from './assign-helpers';

// Taps every row of the menus that close when focus leaves them, on an iPad-sized touch screen (29 Dec: the builder's
// "..." rows did nothing on iPad Safari, which focuses the <main> around a tapped button, not the button). The fault only
// shows in WebKit: run it with a webkit project as well; Chromium passes either way.
const admin = serviceClient();
const cleanup: (() => PromiseLike<unknown>)[] = [];
test.afterAll(async () => {
  for (const c of cleanup.reverse()) await c();
});
test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true });

test('builder "...": Pick one, Section and Reorder each work on a tap', async ({ page }) => {
  test.slow();
  await signInAsCoach(page);
  await page.goto('/workouts/new');
  // Reorder needs two exercises.
  await pickExercise(page, '+ Exercise', 'Barbell Squat');
  await pickExercise(page, '+ Exercise', 'Barbell Deadlift');
  const more = page.getByRole('button', { name: 'More', exact: true });
  const menu = page.getByRole('group', { name: 'More', exact: true });

  await more.tap();
  await menu.getByRole('button', { name: /^Pick one/ }).tap();
  const picker = page.getByRole('dialog');
  await expect(picker).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(picker).toBeHidden();

  await more.tap();
  await menu.getByRole('button', { name: /^Section/ }).tap();
  await page.getByRole('group', { name: 'Add a section', exact: true }).getByRole('button', { name: 'Warm-Up', exact: true }).tap();
  await expect(page.getByRole('group', { name: 'Section Warm-Up', exact: true })).toBeVisible();

  await more.tap();
  await menu.getByRole('button', { name: /^Reorder/ }).tap();
  await expect(page.getByRole('dialog', { name: /reorder/i })).toBeVisible();
});

test('filled form "…": Keep draft and Discard form each work on a tap', async ({ page }) => {
  test.slow();
  const person = `Tap Trial${unique().slice(-5)}`;
  const workspaceId = await demoWorkspace(admin);
  cleanup.push(() => admin.from('client_forms').delete().eq('workspace_id', workspaceId).eq('person_name', person));
  await signInAsCoach(page);
  await page.goto('/assessments/forms');
  await page.getByTestId('form-row').filter({ hasText: 'Initial client interview' }).first().getByRole('button', { name: /^More for/ }).tap();
  await page.getByRole('menuitem', { name: 'Fill in myself' }).tap();
  const who = page.getByRole('dialog', { name: 'Who is it for?' });
  await who.getByRole('radio', { name: /Someone else/ }).check();
  await who.getByRole('textbox', { name: 'Name' }).fill(person);
  await who.getByRole('button', { name: 'Start' }).tap();
  await expect(page).toHaveURL(/\/forms\/filled\/[0-9a-f-]{36}$/);

  await page.getByRole('button', { name: 'Form options' }).tap();
  await page.getByRole('menuitem', { name: 'Keep draft' }).tap();
  await expect(page).toHaveURL(/\/forms\?view=filled$/);

  await page.getByTestId('filled-row').filter({ hasText: person }).first().tap();
  await page.getByRole('button', { name: 'Form options' }).tap();
  await page.getByRole('menuitem', { name: 'Discard form' }).tap();
  await expect(page.getByRole('status').filter({ hasText: 'Form discarded' })).toBeVisible();
});

test('session logger: the exercise list and the Undo toast work on a tap', async ({ page }) => {
  test.slow();
  const workspaceId = await demoWorkspace(admin);
  const clientId = await freshClient(admin, workspaceId, 'Tess', `Tap${unique().slice(-5)}`);
  cleanup.push(() => admin.auth.admin.deleteUser(clientId));
  await signInAsCoach(page);
  const today = await page.evaluate(() => new Intl.DateTimeFormat('en-CA').format(new Date()));
  const workoutId = await seedLoggerWorkout(admin, { workspaceId, clientId, scheduledOn: today });
  cleanup.push(async () => {
    await admin.from('workout_logs').delete().eq('workout_id', workoutId);
    await admin.from('workouts').delete().eq('id', workoutId);
  });
  await page.goto(`/clients/${clientId}/log/${workoutId}`);
  await page.getByRole('button', { name: 'Start session' }).tap();
  await expect(page.getByRole('heading', { level: 2, name: 'Barbell Squat' })).toBeVisible();

  await page.getByRole('button', { name: 'More for Barbell Squat Set 2 of 3', exact: true }).tap();
  await page.getByRole('menuitem', { name: 'Delete set' }).tap();
  await expect(page.getByRole('button', { name: 'More for Barbell Squat Set 2 of 2', exact: true })).toBeVisible();
  await page.getByTestId('undo-toast').getByRole('button', { name: 'Undo' }).tap();
  await expect(page.getByRole('button', { name: 'More for Barbell Squat Set 2 of 3', exact: true })).toBeVisible();

  await page.getByRole('button', { name: /^Exercises · 1 of 4/ }).tap();
  await page.getByRole('dialog', { name: /^Exercises/ }).getByRole('button', { name: /Cable Crossover/ }).tap();
  await expect(page.getByRole('heading', { level: 2, name: 'Cable Crossover' })).toBeVisible();
});
