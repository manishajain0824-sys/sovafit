import { randomUUID } from 'node:crypto';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { demoWorkspace, seedLibraryWorkout, seedProgram, unique } from './assign-helpers';
import { programCell, serviceClient, signInAsCoach } from './helpers';

// Library > Planner (board luis-dec8, coach 8 Dec): picked workouts side by side with repeats marked, an exercise
// edited in place (sets × reps, swap), and in a program week the save question every time: "Only this program" or
// "Also update the Library workout". Also the compact program calendar on a phone.

const admin = serviceClient();
const created: { workouts: string[]; programs: string[] } = { workouts: [], programs: [] };

test.afterAll(async () => {
  for (const name of created.workouts) await admin.from('workouts').delete().like('name', `${name}%`).is('client_id', null);
  if (created.programs.length) await admin.from('programs').delete().in('name', created.programs);
});

const column = (page: Page, name: string) => page.getByRole('region', { name: /Picked workouts|Week \d+/ }).getByRole('region', { name });
const dayColumn = (page: Page, workout: string, nth = 0) =>
  page.getByRole('region', { name: /Week \d+/ }).getByRole('region', { name: workout }).nth(nth);
const squat = (scope: Locator) => scope.getByRole('button', { name: /^Barbell Squat,/ });
/** Flip one checkbox item of the toolbar Options menu, then close the menu. */
async function toggleOption(page: Page, name: string) {
  await page.getByRole('button', { name: 'Options' }).click();
  await page.getByRole('group', { name: 'Options' }).getByRole('switch', { name, exact: true }).click();
  await page.keyboard.press('Escape');
}
const saveBar = (page: Page) => page.getByRole('region', { name: 'Unsaved changes' });

/** Sets × reps of one exercise, edited in place. */
async function editSetsReps(scope: Locator, sets: string, reps: string) {
  await squat(scope).click();
  const editor = scope.getByRole('group', { name: 'Edit Barbell Squat' });
  await editor.getByLabel('Sets').fill(sets);
  await editor.getByLabel('Reps').fill(reps);
  return editor;
}

async function setsOf(workoutId: string) {
  const { data, error } = await admin.from('workout_sets').select('target_reps_min, target_reps_max').eq('workout_id', workoutId);
  if (error) throw error;
  return data;
}

async function noSidewaysScroll(page: Page) {
  const { sw, iw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  expect(sw).toBeLessThanOrEqual(iw);
}

test('picked workouts side by side: repeats marked, sets × reps edited in place and saved to the Library', async ({ page }) => {
  const ws = await demoWorkspace(admin);
  const a = `Plan Upper ${unique()}`;
  const b = `Plan Lower ${unique()}`;
  created.workouts.push(a, b);
  const aId = await seedLibraryWorkout(admin, ws, a);
  await seedLibraryWorkout(admin, ws, b);
  await page.setViewportSize({ width: 1440, height: 900 });
  await signInAsCoach(page);
  await page.goto('/planner');
  await expect(page.getByRole('heading', { level: 1, name: 'Planner' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Library sections' }).getByRole('link', { name: 'Planner' })).toHaveAttribute('aria-current', 'page');

  for (const name of [a, b]) {
    await page.getByLabel('Add a workout').fill(name);
    await page.getByRole('list', { name: 'Workouts to add' }).getByRole('button', { name }).click();
    await expect(column(page, name)).toBeVisible();
  }
  await expect(page).toHaveURL(new RegExp(`w=${aId}%2C`));
  // Both have Barbell Squat: marked as a repeat in each column.
  await expect(squat(column(page, a))).toHaveAccessibleName(/2 × 8/);
  await expect(squat(column(page, a))).toHaveAccessibleName(/also in another column/);
  await toggleOption(page, 'Mark repeats');
  await expect(squat(column(page, a))).not.toHaveAccessibleName(/also in another column/);
  await toggleOption(page, 'Mark repeats');

  const editor = await editSetsReps(column(page, a), '0', '10');
  await editor.getByRole('button', { name: 'Done' }).click();
  await expect(editor.getByText('Sets must be 1 to 20.')).toBeVisible();
  await editor.getByLabel('Sets').fill('4');
  await editor.getByRole('button', { name: 'Done' }).click();
  await expect(squat(column(page, a))).toHaveAccessibleName(/4 × 10/);
  await expect(saveBar(page).getByText('Not saved yet')).toBeVisible();
  // Program Overview reads the draft at once: 4 + 2 sets, all on the squat's primary muscle (Quads).
  const overview = page.getByRole('region', { name: 'Program Overview' });
  await expect(overview.getByTestId('planner-scope')).toHaveText('Picked workouts');
  await expect(overview.getByTestId('ov-workouts')).toHaveText('2');
  await expect(overview.getByTestId('ov-exercises')).toHaveText('2');
  await expect(overview.getByTestId('ov-sets')).toHaveText('6');
  await expect(overview.getByTestId('vol-quads')).toContainText('6');
  // The other column is a different workout: unchanged.
  await expect(squat(column(page, b))).toHaveAccessibleName(/2 × 8/);

  // The load is edited in the same row (kg or lb, the coach's unit).
  const loadEditor = await editSetsReps(column(page, a), '4', '10');
  await loadEditor.getByLabel(/^Load/).fill('30');
  await loadEditor.getByRole('button', { name: 'Done' }).click();
  await expect(squat(column(page, a))).toHaveAccessibleName(/4 × 10, 30 (kg|lb)/);

  await saveBar(page).getByRole('button', { name: `Save ${a}` }).click();
  await expect(page.getByRole('status').filter({ hasText: `Saved “${a}” in the Library.` })).toBeVisible();
  await expect(saveBar(page)).toHaveCount(0);
  await expect.poll(async () => (await setsOf(aId)).map((s) => s.target_reps_min)).toEqual([10, 10, 10, 10]);

  await column(page, b).getByRole('button', { name: `${b} actions` }).click();
  await page.getByRole('menuitem', { name: 'Remove from view' }).click();
  await expect(column(page, b)).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`w=${aId}$`));
});

test('toolbar: Options menu holds the toggles, Jump to analytics goes to Program Overview, Save Changes saves every changed workout', async ({ page }) => {
  const ws = await demoWorkspace(admin);
  const a = `Plan Bar A ${unique()}`;
  const b = `Plan Bar B ${unique()}`;
  created.workouts.push(a, b);
  const aId = await seedLibraryWorkout(admin, ws, a);
  const bId = await seedLibraryWorkout(admin, ws, b);
  await page.setViewportSize({ width: 1440, height: 900 });
  await signInAsCoach(page);
  await page.goto(`/planner?w=${aId},${bId}`);
  await expect(column(page, a)).toBeVisible();

  // The toggles live in Options (not loose in the toolbar); Escape closes the menu and returns focus to its button.
  await expect(page.getByRole('button', { name: 'Mark repeats' })).toHaveCount(0);
  const optionsButton = page.getByRole('button', { name: 'Options' });
  await optionsButton.click();
  await expect(optionsButton).toHaveAttribute('aria-expanded', 'true');
  const optionsGroup = page.getByRole('group', { name: 'Options' });
  for (const name of ['Mark repeats', 'Show load', 'Anatomy']) await expect(optionsGroup.getByRole('switch', { name, exact: true })).toHaveAttribute('aria-checked', 'true');
  await optionsGroup.getByRole('switch', { name: 'Show load' }).click();
  await expect(optionsGroup.getByRole('switch', { name: 'Show load' })).toHaveAttribute('aria-checked', 'false');
  // The label stays put while it is flipped.
  await expect(optionsGroup.getByRole('switch', { name: 'Show load' })).toHaveText('Show load');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('group', { name: 'Options' })).toHaveCount(0);
  await expect(optionsButton).toBeFocused();
  // A tap outside closes it too.
  await optionsButton.click();
  await page.getByRole('heading', { level: 1, name: 'Planner' }).click();
  await expect(page.getByRole('group', { name: 'Options' })).toHaveCount(0);

  // Save Changes is off until something changed.
  const saveAll = page.getByRole('button', { name: 'Save Changes' });
  await expect(saveAll).toHaveAttribute('aria-disabled', 'true');

  // Analytics brings Program Overview into view.
  await page.getByRole('button', { name: 'Jump to analytics' }).click();
  await expect(page.getByRole('heading', { name: 'Program Overview' })).toBeFocused();

  // Two changed workouts, one Save Changes: both land in the Library.
  for (const [name, reps] of [[a, '10'], [b, '12']] as const) {
    const editor = await editSetsReps(column(page, name), '3', reps);
    await editor.getByRole('button', { name: 'Done' }).click();
  }
  await expect(saveBar(page).getByText('Not saved yet')).toHaveCount(2);
  await expect(saveAll).not.toHaveAttribute('aria-disabled', 'true');
  await saveAll.click();
  await expect(saveBar(page)).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'Saved 2 workouts in the Library.' })).toBeVisible();
  await expect.poll(async () => (await setsOf(aId)).map((s) => s.target_reps_min)).toEqual([10, 10, 10]);
  await expect.poll(async () => (await setsOf(bId)).map((s) => s.target_reps_min)).toEqual([12, 12, 12]);
  await expect(saveAll).toHaveAttribute('aria-disabled', 'true');
});

test('toolbar: an edit made while Save Changes is saving another workout is saved as edited (not dropped), and nothing is sent twice', async ({ page }) => {
  const ws = await demoWorkspace(admin);
  const a = `Plan Race A ${unique()}`;
  const b = `Plan Race B ${unique()}`;
  created.workouts.push(a, b);
  const aId = await seedLibraryWorkout(admin, ws, a);
  const bId = await seedLibraryWorkout(admin, ws, b);
  await page.setViewportSize({ width: 1440, height: 900 });
  await signInAsCoach(page);
  await page.goto(`/planner?w=${aId},${bId}`);
  await expect(column(page, a)).toBeVisible();
  for (const name of [a, b]) {
    const editor = await editSetsReps(column(page, name), '3', '10');
    await editor.getByRole('button', { name: 'Done' }).click();
  }
  // Hold the first save open so B can be edited while A is saving.
  let posts = 0;
  await page.route('**/planner*', async (route) => {
    if (route.request().method() === 'POST' && route.request().headers()['next-action']) {
      posts += 1;
      if (posts === 1) await new Promise((r) => setTimeout(r, 2500));
    }
    await route.continue();
  });
  await page.getByRole('button', { name: 'Save Changes' }).click();
  await expect(saveBar(page).getByText('Saving…').first()).toBeVisible();
  const editor = await editSetsReps(column(page, b), '4', '15');
  await editor.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('status').filter({ hasText: /Saved/ })).toBeVisible({ timeout: 15000 });
  // B was edited after the click: its newer content is what's saved, nothing was dropped, and each workout was sent once.
  await expect.poll(async () => (await setsOf(bId)).map((x) => x.target_reps_min)).toEqual([15, 15, 15, 15]);
  await expect.poll(async () => (await setsOf(aId)).map((x) => x.target_reps_min)).toEqual([10, 10, 10]);
  expect(posts).toBe(2);
  await expect(saveBar(page)).toHaveCount(0);
});

test('toolbar: Save Changes reports a partial failure and keeps the failed workout unsaved', async ({ page }) => {
  const ws = await demoWorkspace(admin);
  const a = `Plan Fail A ${unique()}`;
  const b = `Plan Fail B ${unique()}`;
  created.workouts.push(a, b);
  const aId = await seedLibraryWorkout(admin, ws, a);
  const bId = await seedLibraryWorkout(admin, ws, b);
  await page.setViewportSize({ width: 1440, height: 900 });
  await signInAsCoach(page);
  await page.goto(`/planner?w=${aId},${bId}`);
  for (const name of [a, b]) {
    const editor = await editSetsReps(column(page, name), '3', '10');
    await editor.getByRole('button', { name: 'Done' }).click();
  }
  let posts = 0;
  await page.route('**/planner*', async (route) => {
    if (route.request().method() === 'POST' && route.request().headers()['next-action']) {
      posts += 1;
      if (posts === 2) return route.abort();
    }
    await route.continue();
  });
  await page.getByRole('button', { name: 'Save Changes' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved 1 of 2, 1 failed.' })).toBeVisible();
  await expect(saveBar(page).getByText('Not saved yet')).toHaveCount(1);
  await expect.poll(async () => (await setsOf(aId)).map((x) => x.target_reps_min)).toEqual([10, 10, 10]);
  expect((await setsOf(bId)).map((x) => x.target_reps_min)).toEqual([8, 8]);
});

test('toolbar: Save Changes in a program week asks the program/Library question for each changed workout', async ({ page }) => {
  const ws = await demoWorkspace(admin);
  const a = `Plan SaveAll A ${unique()}`;
  const b = `Plan SaveAll B ${unique()}`;
  const p = `Plan SaveAll Block ${unique()}`;
  created.workouts.push(a, b);
  created.programs.push(p);
  const aId = await seedLibraryWorkout(admin, ws, a);
  const bId = await seedLibraryWorkout(admin, ws, b);
  const pId = await seedProgram(admin, ws, p, 1, [
    { week: 1, day: 1, workoutId: aId },
    { week: 1, day: 2, workoutId: bId },
  ]);
  await page.setViewportSize({ width: 1440, height: 900 });
  await signInAsCoach(page);
  await page.goto(`/planner?program=${pId}&week=1`);
  for (const name of [a, b]) {
    const editor = await editSetsReps(dayColumn(page, name), '3', '12');
    await editor.getByRole('button', { name: 'Done' }).click();
  }
  await expect(saveBar(page).getByText('Not saved yet')).toHaveCount(2);
  await page.getByRole('button', { name: 'Save Changes' }).click();

  // First workout: this program only.
  const askA = page.getByRole('dialog', { name: `Save changes to “${a}”?` });
  await expect(askA.getByRole('button', { name: /Only this program/ })).toBeFocused();
  await askA.getByRole('button', { name: /Only this program/ }).click();
  // Second workout: also the Library.
  const askB = page.getByRole('dialog', { name: `Save changes to “${b}”?` });
  await expect(askB.getByRole('button', { name: /Also update the Library workout/ })).toBeVisible();
  await askB.getByRole('button', { name: /Also update the Library workout/ }).click();
  await expect(saveBar(page)).toHaveCount(0);
  await expect.poll(async () => (await setsOf(bId)).map((s) => s.target_reps_min)).toEqual([12, 12, 12]);
  // A: the Library workout is untouched (the program got a copy); B: updated in place.
  expect((await setsOf(aId)).map((s) => s.target_reps_min)).toEqual([8, 8]);
  const { data: copy } = await admin.from('workouts').select('id').eq('name', `${a} (${p})`).is('client_id', null).single();
  expect((await setsOf(copy!.id)).map((s) => s.target_reps_min)).toEqual([12, 12, 12]);

  // Cancelling a question drops the rest of the queue (nothing else is saved).
  for (const name of [`${a} (${p})`, b]) {
    const editor = await editSetsReps(dayColumn(page, name), '4', '6');
    await editor.getByRole('button', { name: 'Done' }).click();
  }
  await page.getByRole('button', { name: 'Save Changes' }).click();
  await page.getByRole('dialog', { name: /Save changes to/ }).getByRole('button', { name: 'Keep editing' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(saveBar(page).getByText('Not saved yet')).toHaveCount(2);
});

test('program week: the save asks every time, "Only this program" copies for the program, "Also update" saves the Library workout', async ({ page }) => {
  const ws = await demoWorkspace(admin);
  const w = `Plan Push ${unique()}`;
  const p = `Plan Block ${unique()}`;
  const other = `Plan Other ${unique()}`;
  created.workouts.push(w);
  created.programs.push(p, other);
  const wId = await seedLibraryWorkout(admin, ws, w);
  const pId = await seedProgram(admin, ws, p, 2, [
    { week: 1, day: 1, workoutId: wId },
    { week: 1, day: 3, workoutId: wId },
  ]);
  const otherId = await seedProgram(admin, ws, other, 1, [{ week: 1, day: 2, workoutId: wId }]);
  await page.setViewportSize({ width: 1440, height: 900 });
  await signInAsCoach(page);
  await page.goto(`/programs/${pId}`);
  await page.getByRole('link', { name: 'Open week 1 in Planner' }).click();
  await expect(page).toHaveURL(new RegExp(`/planner\\?program=${pId}&week=1`));
  await expect(page.getByText('Week 1 of 2').first()).toBeVisible();
  await expect(page.getByRole('region', { name: 'Week 1' }).getByRole('region', { name: 'Rest' })).toHaveCount(5);

  // Show rest days (default on) hides and restores the slim rest cards.
  await toggleOption(page, 'Show rest days');
  await expect(page.getByRole('region', { name: 'Week 1' }).getByRole('region', { name: 'Rest' })).toHaveCount(0);
  await toggleOption(page, 'Show rest days');
  await expect(page.getByRole('region', { name: 'Week 1' }).getByRole('region', { name: 'Rest' })).toHaveCount(5);

  // The same workout on Day 1 and Day 3: one edit shows in both.
  const editor = await editSetsReps(dayColumn(page, w, 0), '3', '12');
  await editor.getByRole('button', { name: 'Done' }).click();
  await expect(squat(dayColumn(page, w, 1))).toHaveAccessibleName(/3 × 12/);
  await saveBar(page).getByRole('button', { name: `Save ${w}` }).click();
  const ask = page.getByRole('dialog', { name: `Save changes to “${w}”?` });
  await expect(ask.getByRole('button', { name: /Only this program/ })).toBeFocused();
  // The other program that uses it is named in the Library choice.
  await expect(ask.getByRole('button', { name: /Also update the Library workout/ })).toContainText('Also changes 1 other program.');
  await ask.getByRole('button', { name: /Only this program/ }).click();
  const copyName = `${w} (${p})`;
  await expect(page.getByRole('status').filter({ hasText: `Saved for this program as “${copyName}”` })).toBeVisible();

  const { data: copy } = await admin.from('workouts').select('id').eq('name', copyName).is('client_id', null).single();
  const { data: slots } = await admin.from('program_workouts').select('program_id, workout_id').in('program_id', [pId, otherId]);
  expect(slots!.filter((s) => s.program_id === pId).map((s) => s.workout_id)).toEqual([copy!.id, copy!.id]);
  expect(slots!.filter((s) => s.program_id === otherId).map((s) => s.workout_id)).toEqual([wId]);
  expect((await setsOf(wId)).map((s) => s.target_reps_min)).toEqual([8, 8]);
  expect((await setsOf(copy!.id)).map((s) => s.target_reps_min)).toEqual([12, 12, 12]);

  // Asked again on the next save; this time the Library workout (now the program's copy) is updated in place.
  await expect(dayColumn(page, copyName, 0)).toBeVisible();
  const again = await editSetsReps(dayColumn(page, copyName, 0), '5', '12');
  await again.getByRole('button', { name: 'Done' }).click();
  await saveBar(page).getByRole('button', { name: `Save ${copyName}` }).click();
  const askAgain = page.getByRole('dialog', { name: `Save changes to “${copyName}”?` });
  await expect(askAgain.getByRole('button', { name: /Also update the Library workout/ })).toContainText('No other program uses it.');
  await askAgain.getByRole('button', { name: /Also update the Library workout/ }).click();
  await expect(page.getByRole('status').filter({ hasText: `Saved “${copyName}” in the Library.` })).toBeVisible();
  await expect.poll(async () => (await setsOf(copy!.id)).length).toBe(5);
  const { count } = await admin.from('workouts').select('id', { count: 'exact' }).limit(1).like('name', `${w}%`).is('client_id', null);
  expect(count).toBe(2);

  // Swap the exercise in place: the row shows the new one until saved.
  await squat(dayColumn(page, copyName, 0)).click();
  await page.getByRole('group', { name: 'Edit Barbell Squat' }).getByRole('button', { name: 'Swap exercise' }).click();
  const picker = page.getByRole('dialog', { name: 'Swap Barbell Squat' });
  await picker.getByLabel('Search exercises').fill('Pushups');
  await picker.getByRole('option', { name: 'Pushups', exact: true }).click();
  await picker.getByRole('button', { name: 'Add to workout', exact: true }).click();
  await expect(picker).toBeHidden();
  await expect(dayColumn(page, copyName, 0).getByRole('button', { name: /^Pushups,/ })).toBeVisible();
  await saveBar(page).getByRole('button', { name: `Discard changes to ${copyName}` }).click();
  await expect(squat(dayColumn(page, copyName, 0))).toBeVisible();

  // A rest day: "+ Add workout" puts a Library workout on it.
  await page.getByRole('button', { name: 'Add a workout to Day 2' }).click();
  await page.getByLabel('Add a workout to Day 2').fill(w);
  await page.getByRole('list', { name: 'Workouts to add' }).getByRole('button', { name: w, exact: true }).click();
  await expect(page.getByRole('region', { name: 'Week 1' }).getByRole('region', { name: 'Rest' })).toHaveCount(4);
  await expect.poll(async () => (await admin.from('program_workouts').select('workout_id').eq('program_id', pId).eq('day', 2)).data).toEqual([{ workout_id: wId }]);

  await page.getByRole('button', { name: 'Next week' }).click();
  await expect(page.getByText('Week 2 of 2').first()).toBeVisible();
  await expect(page.getByRole('region', { name: 'Week 2' }).getByRole('region', { name: 'Rest' })).toHaveCount(7);
});

test('Full Program scope: the chip switches the analytics from this week to every week (average per week), and week links keep it', async ({ page }) => {
  const ws = await demoWorkspace(admin);
  const a = `Plan Scope A ${unique()}`;
  const b = `Plan Scope B ${unique()}`;
  const p = `Plan Scope Block ${unique()}`;
  created.workouts.push(a, b);
  created.programs.push(p);
  const aId = await seedLibraryWorkout(admin, ws, a);
  const bId = await seedLibraryWorkout(admin, ws, b);
  const pId = await seedProgram(admin, ws, p, 3, [
    { week: 1, day: 1, workoutId: aId },
    { week: 2, day: 1, workoutId: aId },
    { week: 2, day: 3, workoutId: bId },
    { week: 3, day: 2, workoutId: bId },
  ]);
  await page.setViewportSize({ width: 1440, height: 900 });
  await signInAsCoach(page);
  await page.goto(`/planner?program=${pId}&week=1`);
  const overview = page.getByRole('region', { name: 'Program Overview' });
  await expect(overview.getByText('Week 1 of 3')).toBeVisible();
  // The Program header card: progress is the week's share of the program.
  await expect(page.getByRole('img', { name: '33.3% complete' })).toBeVisible();
  await expect(overview.getByTestId('ov-workouts')).toHaveText('1');
  // In a program week the muscle card names the day of each workout. Glutes, not quads: the "Muscles… editor" test may be
  // running beside this one, and it moves the squat's main muscle to Chest for the whole workspace. Glutes stay in both.
  const coverage = page.getByRole('region', { name: 'Muscle Coverage' });
  await coverage.getByTestId('cov-glutes').click();
  await expect(coverage.getByTestId('cov-popover').getByRole('region', { name: `Day 1, ${a}` })).toContainText('Barbell Squat');

  await page.getByRole('group', { name: 'Analytics scope' }).getByRole('link', { name: 'Full Program' }).click();
  await expect(page).toHaveURL(/scope=full/);
  await expect(overview.getByText(/Full program, 3 weeks/)).toBeVisible();
  // The tiles total all 4 workouts of the program (volume is the per-week average); the columns still show only week 1.
  await expect(overview.getByTestId('ov-workouts')).toHaveText('4');
  await expect(overview.getByText('Weekly Volume (average per week)')).toBeVisible();
  await expect(overview.getByText('sets per week')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Week 1' }).getByRole('region', { name: a })).toBeVisible();

  // Next week keeps the scope.
  await page.getByRole('button', { name: /next week/i }).click();
  await expect(page).toHaveURL(/week=2.*scope=full|scope=full.*week=2/);
  await expect(overview.getByText(/Full program, 3 weeks/)).toBeVisible();

  await page.getByRole('group', { name: 'Analytics scope' }).getByRole('link', { name: 'This Week' }).click();
  await expect(overview.getByText('Week 2 of 3')).toBeVisible();
  await expect(overview.getByTestId('ov-workouts')).toHaveText('2');
});

test('phone: the program calendar is one compact row per day, and the Planner cards keep their width while the strip scrolls (not the page)', async ({ page }) => {
  const ws = await demoWorkspace(admin);
  const a = `Plan Phone ${unique()}`;
  const p = `Plan Phone Block ${unique()}`;
  created.workouts.push(a);
  created.programs.push(p);
  const aId = await seedLibraryWorkout(admin, ws, a);
  const pId = await seedProgram(admin, ws, p, 2, [{ week: 1, day: 2, workoutId: aId }]);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInAsCoach(page);
  await page.goto(`/programs/${pId}`);
  for (const d of [1, 2, 3, 4, 5, 6, 7]) {
    const box = (await programCell(page, 1, d).boundingBox())!;
    expect(box.height, `Day ${d} row`).toBeLessThanOrEqual(46);
  }
  // The whole week fits on one phone screen, Day 7 above the tab bar.
  const last = (await programCell(page, 1, 7).boundingBox())!;
  const tabs = (await page.getByRole('navigation', { name: 'Tabs' }).boundingBox())!;
  expect(last.y + last.height).toBeLessThanOrEqual(tabs.y);
  await noSidewaysScroll(page);

  // The Library tabs are one row that scrolls by itself, with Planner (the current page) in view.
  await page.goto('/planner');
  const libraryTabs = page.getByRole('navigation', { name: 'Library sections' }).getByRole('link');
  const ys = await Promise.all((await libraryTabs.all()).map(async (l) => (await l.boundingBox())!.y));
  expect(new Set(ys).size).toBe(1);
  await expect(libraryTabs.filter({ hasText: 'Planner' })).toBeInViewport({ ratio: 1 });
  await noSidewaysScroll(page);
  await page.goto(`/programs/${pId}`);

  await page.getByRole('link', { name: 'Open week 1 in Planner' }).click();
  const week = page.getByRole('region', { name: 'Week 1' });
  await expect(week).toBeVisible();
  await noSidewaysScroll(page);
  // Cards never shrink below the minimum width; the strip itself scrolls, with buttons for it, so the next card peeks out.
  const widths = await week.getByRole('region').filter({ hasNot: page.getByRole('button', { name: /^Add a workout to Day/ }) }).evaluateAll((els) => els.map((e) => e.getBoundingClientRect().width));
  expect(widths.length).toBe(1);
  for (const w of widths) expect(w).toBeGreaterThanOrEqual(240);
  // Rest days are slim tabs between the workout cards, not full cards.
  const rest = await week.getByRole('region', { name: 'Rest' }).evaluateAll((els) => els.map((e) => e.getBoundingClientRect().width));
  expect(rest.length).toBe(6);
  for (const w of rest) expect(w).toBeLessThanOrEqual(60);
  expect(await week.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
  await expect(page.getByRole('button', { name: 'Show next workouts' })).toBeVisible();
  const arrow = (await page.getByRole('button', { name: 'Show next workouts' }).boundingBox())!;
  expect(arrow.width).toBeGreaterThanOrEqual(44);
  expect(arrow.height).toBeGreaterThanOrEqual(44);
  await page.getByRole('button', { name: 'Show next workouts' }).click();
  await expect.poll(() => week.evaluate((e) => e.scrollLeft)).toBeGreaterThan(0);
  await noSidewaysScroll(page);
});

test('Muscle Coverage: lists, anatomy toggle, region popover, and Missing -> library adds to a workout', async ({ page }) => {
  const ws = await demoWorkspace(admin);
  const a = `Plan Cov ${unique()}`;
  created.workouts.push(a);
  const aId = await seedLibraryWorkout(admin, ws, a);
  await page.setViewportSize({ width: 1440, height: 900 });
  await signInAsCoach(page);
  await page.goto(`/planner?w=${aId}`);
  const cov = page.getByRole('region', { name: 'Muscle Coverage' });
  await expect(cov.getByTestId('planner-scope')).toHaveText('Picked workouts');
  // Barbell Squat: Quads targeted, Chest missing; each group is in exactly one list.
  await expect(cov.getByTestId('cov-targeted').getByTestId('cov-quads')).toBeVisible();
  await expect(cov.getByTestId('cov-missing').getByTestId('cov-quads')).toHaveCount(0);
  await expect(cov.getByTestId('cov-missing').getByTestId('cov-chest')).toBeVisible();
  await expect(cov.getByTestId('cov-figures')).toBeVisible();

  // A list row shows the exercises that target it.
  await cov.getByTestId('cov-quads').click();
  await expect(cov.getByTestId('cov-popover')).toContainText('Barbell Squat');

  // Hide Anatomy: figures gone, lists stay, the choice is remembered.
  await cov.getByTestId('cov-toggle').click();
  await expect(cov.getByTestId('cov-toggle')).toHaveAttribute('role', 'switch');
  await expect(cov.getByTestId('cov-toggle')).toHaveAttribute('aria-checked', 'false');
  await expect(cov.getByTestId('cov-toggle')).toHaveText('Anatomy');
  await expect(cov.getByTestId('cov-figures')).toHaveCount(0);
  await expect(cov.getByTestId('cov-missing')).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('cov-figures')).toHaveCount(0);
  await page.getByRole('button', { name: 'Options' }).click();
  await expect(page.getByRole('group', { name: 'Options' }).getByRole('switch', { name: 'Anatomy' })).toHaveAttribute('aria-checked', 'false');
  await page.keyboard.press('Escape');
  // The visible toggle and the Options entry share one state.
  await page.getByTestId('cov-toggle').click();
  await expect(page.getByTestId('cov-figures')).toBeVisible();
  await toggleOption(page, 'Anatomy');
  await expect(page.getByTestId('cov-figures')).toHaveCount(0);
  await toggleOption(page, 'Anatomy');
  await expect(page.getByTestId('cov-figures')).toBeVisible();

  // Missing -> library filtered by that muscle, then the pick lands in the (only) workout and Chest becomes targeted.
  await page.getByTestId('cov-add-chest').click();
  const picker = page.getByRole('dialog', { name: /Add an exercise for Chest/ });
  await expect(picker).toBeVisible();
  // The Chest chip is already on: any listed exercise targets Chest.
  await picker.getByRole('option').first().click();
  await picker.getByRole('button', { name: 'Add to workout', exact: true }).click();
  await expect(page.getByTestId('cov-targeted').getByTestId('cov-chest')).toBeVisible();
  await expect(page.getByTestId('cov-missing').getByTestId('cov-chest')).toHaveCount(0);
  await expect(saveBar(page).getByText('Not saved yet')).toBeVisible();
});


test('Muscles… editor: a workspace-wide edit moves Coverage at once, is saved on the override and survives a reload', async ({ page }) => {
  const ws = await demoWorkspace(admin);
  const a = `Plan Mus ${unique()}`;
  created.workouts.push(a);
  const aId = await seedLibraryWorkout(admin, ws, a);
  const sq = await admin.from('exercises').select('id').eq('name', 'Barbell Squat').is('workspace_id', null).limit(1).single();
  if (sq.error) throw sq.error;
  await admin.from('exercise_overrides').delete().eq('workspace_id', ws).eq('exercise_id', sq.data.id);
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signInAsCoach(page);
    await page.goto(`/planner?w=${aId}`);
    const cov = page.getByRole('region', { name: 'Muscle Coverage' });
    await expect(cov.getByTestId('cov-targeted').getByTestId('cov-quads')).toBeVisible();
    await expect(cov.getByTestId('cov-missing').getByTestId('cov-chest')).toBeVisible();

    await squat(column(page, a)).click();
    await column(page, a).getByRole('button', { name: 'Muscles…' }).click();
    const dialog = page.getByRole('dialog', { name: /Muscles: Barbell Squat/ });
    await expect(dialog).toContainText('Applies to every workout that uses this exercise');
    // The built-in tags are the starting point.
    await expect(dialog.getByRole('group', { name: 'Primary muscles' }).getByRole('button', { name: 'Quadriceps' })).toHaveAttribute('aria-pressed', 'true');
    // Swap Quadriceps for Chest as primary.
    await dialog.getByRole('group', { name: 'Primary muscles' }).getByRole('button', { name: 'Quadriceps' }).click();
    await dialog.getByRole('group', { name: 'Primary muscles' }).getByRole('button', { name: 'Chest' }).click();
    // A muscle is primary or secondary, not both: Chest as secondary would take it out of primary.
    await dialog.getByRole('group', { name: 'Secondary muscles' }).getByRole('button', { name: 'Chest' }).click();
    await expect(dialog.getByRole('group', { name: 'Primary muscles' }).getByRole('button', { name: 'Chest' })).toHaveAttribute('aria-pressed', 'false');
    await dialog.getByRole('group', { name: 'Primary muscles' }).getByRole('button', { name: 'Chest' }).click();
    await dialog.getByRole('button', { name: 'Save muscles' }).click();
    await expect(dialog).toHaveCount(0);

    // Coverage reads it at once (no workout save needed).
    await expect(cov.getByTestId('cov-targeted').getByTestId('cov-chest')).toBeVisible();
    await expect(cov.getByTestId('cov-missing').getByTestId('cov-quads')).toBeVisible();

    // Saved for the workspace on the override row, not on the built-in exercise.
    const row = await admin.from('exercise_overrides').select('primary_muscles, secondary_muscles').eq('workspace_id', ws).eq('exercise_id', sq.data.id).single();
    expect(row.error).toBeNull();
    expect(row.data?.primary_muscles).toEqual(['chest']);
    expect(row.data?.secondary_muscles).toContain('glutes'); // the built-in secondary tags were the starting point
    expect(row.data?.secondary_muscles).not.toContain('chest');
    const builtin = await admin.from('exercises').select('primary_muscles').eq('id', sq.data.id).single();
    expect(builtin.data?.primary_muscles).toContain('quadriceps');

    await page.reload();
    await expect(page.getByRole('region', { name: 'Muscle Coverage' }).getByTestId('cov-targeted').getByTestId('cov-chest')).toBeVisible();
  } finally {
    await admin.from('exercise_overrides').delete().eq('workspace_id', ws).eq('exercise_id', sq.data.id);
  }
});

test('card and row actions: rename, row duplicate / move / reorder / details / delete, duplicate workout, and the save still asks nothing new', async ({ page }) => {
  const ws = await demoWorkspace(admin);
  const a = `Act Upper ${unique()}`;
  const b = `Act Lower ${unique()}`;
  created.workouts.push(a, b);
  const aId = await seedLibraryWorkout(admin, ws, a);
  const bId = await seedLibraryWorkout(admin, ws, b);
  await page.setViewportSize({ width: 1440, height: 900 });
  await signInAsCoach(page);
  // The exercise sits in a named section, so the card can fold it away.
  const sectioned = await admin.from('workout_blocks').update({ section_id: randomUUID(), section_name: 'Main' }).eq('workout_id', aId);
  if (sectioned.error) throw sectioned.error;
  await page.goto(`/planner?w=${aId},${bId}`);
  await expect(column(page, a)).toBeVisible();
  const section = column(page, a).getByRole('button', { name: /^Main/ });
  await section.click();
  await expect(section).toHaveAttribute('aria-expanded', 'false');
  await expect(squat(column(page, a))).toBeHidden();
  await section.click();
  await expect(squat(column(page, a))).toBeVisible();
  const menu = (scope: Locator, label: RegExp | string) => scope.getByRole('button', { name: label });
  const item = (name: string) => page.getByRole('menuitem', { name });

  // Row details, then duplicate: the copy is a second Barbell Squat row, unsaved.
  await menu(column(page, a), /^Barbell Squat actions$/).click();
  await item('Details').click();
  await expect(column(page, a).getByText(/2 × 8/).first()).toBeVisible();
  await menu(column(page, a), /^Barbell Squat actions$/).click();
  await item('Duplicate').click();
  await expect(column(page, a).getByRole('button', { name: /^Barbell Squat,/ })).toHaveCount(2);
  await expect(saveBar(page).getByText('Not saved yet')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Program Overview' }).getByTestId('ov-exercises')).toHaveText('3');

  // Delete one copy, then move the other to the second workout.
  await menu(column(page, a), /^Barbell Squat actions$/).first().click();
  await item('Delete').click();
  await expect(column(page, a).getByRole('button', { name: /^Barbell Squat,/ })).toHaveCount(1);
  await menu(column(page, a), /^Barbell Squat actions$/).click();
  await item(`Move to ${b}`).click();
  await expect(column(page, a).getByRole('button', { name: /^Barbell Squat,/ })).toHaveCount(0);
  await expect(column(page, b).getByRole('button', { name: /^Barbell Squat,/ })).toHaveCount(2);
  await expect(saveBar(page).getByText(a)).toBeVisible();
  await expect(saveBar(page).getByText(b)).toBeVisible();

  // Rename (a draft like any edit), then Discard drops everything.
  await menu(column(page, b), `${b} actions`).click();
  await item('Rename').click();
  await page.getByLabel('Workout name').fill(`${b} X`);
  await page.getByLabel('Workout name').press('Enter');
  await expect(column(page, `${b} X`)).toBeVisible();
  await saveBar(page).getByRole('button', { name: `Discard changes to ${b} X` }).click();
  await saveBar(page).getByRole('button', { name: `Discard changes to ${a}` }).click();
  await expect(saveBar(page)).toHaveCount(0);
  await expect(column(page, b).getByRole('button', { name: /^Barbell Squat,/ })).toHaveCount(1);

  // Duplicate workout: a Library copy joins the picked workouts.
  created.workouts.push(`${a} (copy)`);
  await menu(column(page, a), `${a} actions`).click();
  await item('Duplicate workout').click();
  await expect(column(page, `${a} (copy)`)).toBeVisible();
});

test('program week: renaming a card and choosing "Only this program" names the program copy, the Library workout keeps its name', async ({ page }) => {
  const ws = await demoWorkspace(admin);
  const w = `Plan Rn ${unique()}`;
  const p = `Plan Rnb ${unique()}`;
  const renamed = `Plan Renamed ${unique()}`;
  created.workouts.push(w, renamed);
  created.programs.push(p);
  const wId = await seedLibraryWorkout(admin, ws, w);
  const pId = await seedProgram(admin, ws, p, 1, [{ week: 1, day: 1, workoutId: wId }]);
  await page.setViewportSize({ width: 1440, height: 900 });
  await signInAsCoach(page);
  await page.goto(`/planner?program=${pId}&week=1`);
  await expect(dayColumn(page, w)).toBeVisible();
  await dayColumn(page, w).getByRole('button', { name: `${w} actions` }).click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await page.getByLabel('Workout name').fill(renamed);
  await page.getByLabel('Workout name').press('Enter');
  await saveBar(page).getByRole('button', { name: `Save ${renamed}` }).click();
  await page.getByRole('dialog', { name: `Save changes to “${renamed}”?` }).getByRole('button', { name: /Only this program/ }).click();
  const copyName = `${renamed} (${p})`;
  await expect(page.getByRole('status').filter({ hasText: `Saved for this program as “${copyName}”` })).toBeVisible();
  const { data: copy } = await admin.from('workouts').select('id').eq('name', copyName).is('client_id', null).single();
  const { data: lib } = await admin.from('workouts').select('name').eq('id', wId).single();
  expect(lib!.name).toBe(w);
  const { data: slots } = await admin.from('program_workouts').select('workout_id').eq('program_id', pId);
  expect(slots!.map((s) => s.workout_id)).toEqual([copy!.id]);
});

test('a 12-exercise day scrolls inside its card (title stays in view), and the analytics stay compact below', async ({ page }) => {
  const ws = await demoWorkspace(admin);
  const name = `Plan Long ${unique()}`;
  created.workouts.push(name);
  const id = await seedLibraryWorkout(admin, ws, name);
  const { data: ex } = await admin.from('exercises').select('id').eq('name', 'Barbell Squat').is('workspace_id', null).limit(1).single();
  for (let p = 1; p < 12; p++) {
    const b = await admin.from('workout_blocks').insert({ workout_id: id, workspace_id: ws, position: p }).select('id').single();
    const e = await admin.from('workout_exercises').insert({ block_id: b.data!.id, workout_id: id, workspace_id: ws, position: 0, exercise_id: ex!.id }).select('id').single();
    await admin.from('workout_sets').insert([0, 1].map((position) => ({ workout_exercise_id: e.data!.id, workout_id: id, workspace_id: ws, position, target_reps_min: 8, target_reps_max: 8, target_weight_kg: 20 })));
  }
  await signInAsCoach(page);
  for (const vp of [{ width: 820, height: 700 }, { width: 390, height: 640 }]) {
    await page.setViewportSize(vp);
    await page.goto(`/planner?w=${id}`);
    const card = column(page, name);
    // A long day shows its first six exercises; "+6 more exercises" opens the rest in place.
    await expect(squat(card)).toHaveCount(6);
    await card.getByRole('button', { name: '+6 more exercises' }).click();
    await expect(squat(card)).toHaveCount(12);
    // Owner screenshots (PLANNER_SHOTS=<dir>): the long day, Light and Dark, with the analytics below it.
    if (process.env.PLANNER_SHOTS) {
      for (const theme of ['light', 'dark']) {
        await page.context().addCookies([{ name: 'ct-theme', value: theme, url: page.url() }]);
        await page.reload();
        await card.getByRole('button', { name: '+6 more exercises' }).click();
        await expect(squat(card)).toHaveCount(12);
        await page.screenshot({ path: `${process.env.PLANNER_SHOTS}/10-long-day-${vp.width}-${theme}.png`, fullPage: true });
      }
    }
    const box = await card.evaluate((e) => ({ scroll: e.scrollHeight, client: e.clientHeight }));
    expect(box.scroll).toBeGreaterThan(box.client);
    expect(box.client).toBeLessThanOrEqual(vp.height * 0.8);
    await squat(card).last().scrollIntoViewIfNeeded();
    await expect(squat(card).last()).toBeInViewport();
    const [head, cardBox] = await Promise.all([card.getByRole('heading', { name }).boundingBox(), card.boundingBox()]);
    expect(head!.y - cardBox!.y).toBeLessThan(60); // the title is still at the card's top after scrolling inside it
    // The anatomy toggle is on the Muscle Coverage header.
    await expect(page.getByRole('region', { name: 'Muscle Coverage' }).getByTestId('cov-toggle')).toBeVisible();
    await noSidewaysScroll(page);
  }
});
