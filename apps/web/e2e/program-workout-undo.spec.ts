import { expect, test } from '@playwright/test';
import { createProgram, createWorkout, programCell, serviceClient, signInAsCoach } from './helpers';

// Removing a workout from a program offers Undo for 5 seconds (pic-1): the same workout comes back, same week and day.
const admin = serviceClient();
const unique = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;
const created: { workouts: string[]; programs: string[] } = { workouts: [], programs: [] };

test.afterAll(async () => {
  if (created.programs.length) await admin.from('programs').delete().in('name', created.programs);
  if (created.workouts.length) await admin.from('workouts').delete().in('name', created.workouts).is('client_id', null);
});

test('Undo puts a removed workout back with all its content, same week, day and place', async ({ page }) => {
  test.slow();
  const first = `Lower A ${unique()}`;
  const second = `Lower B ${unique()}`;
  const program = `Undo ${unique()}`;
  created.workouts.push(first, second);
  created.programs.push(program);
  await signInAsCoach(page);
  await createWorkout(page, first);
  await createWorkout(page, second);
  await createProgram(page, program, 2, [
    { week: 2, day: 3, workoutName: first },
    { week: 2, day: 3, workoutName: second },
  ]);
  const programId = /\/programs\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? '';

  const slotRows = async () => {
    const { data, error } = await admin
      .from('program_workouts')
      .select('id, program_id, week, day, position, workout_id, workouts(*)')
      .eq('program_id', programId)
      .order('position')
      .order('id');
    if (error) throw error;
    return data;
  };
  const before = await slotRows();
  expect(before).toHaveLength(2);
  expect(before[0]?.workouts).toMatchObject({ name: first });

  const cell = programCell(page, 2, 3);
  await cell.getByRole('button', { name: `Options for ${first}`, exact: true }).click();
  await cell.getByRole('menuitem', { name: 'Remove' }).click();
  const bar = page.getByRole('status').filter({ hasText: `${first} removed from Week 2, Day 3` });
  await expect(bar).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeVisible();
  expect(await slotRows()).toHaveLength(1);

  await bar.getByRole('button', { name: 'Undo' }).click();
  await expect(bar).toBeHidden();
  await expect(cell.getByRole('button', { name: first, exact: true })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeVisible();

  const after = await slotRows();
  expect(after).toHaveLength(2);
  // Every row, slot and workout, is exactly as before the removal (the old place was free, so nothing else moved).
  expect(after).toEqual(before);

  // Same after a reload: the order on the page is the saved order.
  await page.reload();
  const names = await cell.getByRole('button', { name: /^Lower [AB] / }).allTextContents();
  expect(names[0]).toContain(first);
  expect(names[1]).toContain(second);
});

test('when saving the Undo fails, the workout goes away again, a message shows, and the page matches the database', async ({ page }) => {
  test.slow();
  const name = `Lower C ${unique()}`;
  const program = `Undo fail ${unique()}`;
  created.workouts.push(name);
  created.programs.push(program);
  await signInAsCoach(page);
  await createWorkout(page, name);
  await createProgram(page, program, 1, [{ week: 1, day: 2, workoutName: name }]);
  const programId = /\/programs\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? '';
  const slotCount = async () => {
    const { data, error } = await admin.from('program_workouts').select('id').eq('program_id', programId);
    if (error) throw error;
    return data.length;
  };

  const cell = programCell(page, 1, 2);
  await cell.getByRole('button', { name: `Options for ${name}`, exact: true }).click();
  await cell.getByRole('menuitem', { name: 'Remove' }).click();
  const bar = page.getByRole('status').filter({ hasText: `${name} removed from Week 1, Day 2` });
  await expect(bar).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeVisible();
  expect(await slotCount()).toBe(0);

  // The Undo's save never reaches the server.
  await page.route('**/programs/**', (route) => (route.request().method() === 'POST' ? route.abort() : route.continue()));
  await bar.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText("Couldn't save that change, so it was undone. Please try again.")).toBeVisible();
  await expect(cell.getByRole('button', { name: name, exact: true })).toHaveCount(0);
  expect(await slotCount()).toBe(0);

  await page.unroute('**/programs/**');
  await page.reload();
  await expect(cell.getByRole('button', { name: name, exact: true })).toHaveCount(0);
  expect(await slotCount()).toBe(0);
});
