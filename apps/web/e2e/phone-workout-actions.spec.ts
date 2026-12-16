import { devices, expect, test, type Page } from '@playwright/test';
import { addDays, browserToday, demoWorkspace, freshClient, seedLibraryWorkout, unique } from './assign-helpers';
import { moveButton, seedLog, seedSectionedWorkout, serviceClient, showPhoneCalendar, signInAsCoach } from './helpers';

// Head coach, 5 Dec: on a phone the Training tab's Last/Next workout cards and the Overview's Today card had only
// Open / Log session; they now carry the calendar card's ⋯ menu. And a client's workout page has a Save / Done at
// the end of the bottom bar that goes back to the Training tab. Each test makes its own client.

const admin = serviceClient();
const created: string[] = [];
const libraryNames: string[] = [];
let workspaceId: string;

// eslint-disable-next-line @typescript-eslint/no-unused-vars
const { defaultBrowserType, ...iphone13 } = devices['iPhone 13'];
test.use({ ...iphone13, viewport: { width: 390, height: 844 } });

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

const blocks = [{ exercises: ['Barbell Squat'] }, { exercises: ['Barbell Squat'] }];

async function setUp(page: Page) {
  await signInAsCoach(page);
  const today = await browserToday(page);
  const tag = unique().slice(-7);
  const clientId = await freshClient(admin, workspaceId, 'Luis', `Actions${tag}`);
  created.push(clientId);
  const lastName = `Knee ${tag}`;
  const lastId = await seedSectionedWorkout(admin, { workspaceId, clientId, name: lastName, scheduledOn: addDays(today, -1), sections: [], blocks });
  await seedLog(admin, { workspaceId, clientId, name: lastName, plannedWorkoutId: lastId, startedAt: `${addDays(today, -1)}T09:00:00Z`, loggedBy: clientId });
  const nextName = `Corrective ${tag}`;
  const nextId = await seedSectionedWorkout(admin, { workspaceId, clientId, name: nextName, scheduledOn: today, sections: [], blocks });
  return { today, clientId, lastId, lastName, nextId, nextName };
}

const cards = (page: Page) => page.getByRole('region', { name: 'Last and next workout' });
const scheduledOn = async (id: string) => (await admin.from('workouts').select('scheduled_on').eq('id', id).maybeSingle()).data?.scheduled_on ?? null;

test('the Next workout card ⋯: the calendar options, Move to… moves it (saved), Delete deletes it (saved)', async ({ page }) => {
  test.slow();
  const s = await setUp(page);
  await page.goto(`/clients/${s.clientId}/training`);
  const button = cards(page).getByRole('button', { name: `Options for ${s.nextName}` });
  await expect(button).toBeVisible();
  // Keyboard: Enter opens it on the first option; Escape closes it back onto ⋯.
  await button.focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu', { name: `Options for ${s.nextName}` });
  await expect(menu.getByRole('menuitem')).toHaveText(['Log session', 'Edit', 'Move to…', 'Swap…', 'Copy to…', 'Save to Library', 'Delete']);
  await expect(menu.getByRole('menuitem', { name: 'Log session' })).toBeFocused();
  for (const item of await menu.getByRole('menuitem').all()) await expect(item).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(button).toBeFocused();

  // Move to… (the first quick day, picked to start with): saved, the card follows, focus comes back to the ⋯.
  await button.click();
  await menu.getByRole('menuitem', { name: 'Move to…' }).click();
  const dialog = page.getByRole('dialog', { name: `Move ${s.nextName}` });
  await moveButton(dialog).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(new RegExp(`^Moved ${s.nextName} to `))).toBeVisible();
  await expect.poll(() => scheduledOn(s.nextId)).not.toBe(s.today);
  await expect(cards(page).getByText('Today', { exact: true })).toBeHidden();
  await expect(cards(page).getByRole('button', { name: `Options for ${s.nextName}` })).toBeFocused();

  // Delete: gone from the database and from the card.
  await cards(page).getByRole('button', { name: `Options for ${s.nextName}` }).click();
  await page.getByRole('menu', { name: `Options for ${s.nextName}` }).getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('alertdialog', { name: `Delete ${s.nextName}?` }).getByRole('button', { name: 'Delete workout' }).click();
  await expect.poll(async () => (await admin.from('workouts').select('id').eq('id', s.nextId)).data?.length).toBe(0);
  await expect(cards(page).getByText('Nothing planned')).toBeVisible();
  // Its ⋯ is gone with it: focus goes to the other card's ⋯, never to the page.
  await expect(cards(page).getByRole('button', { name: `Options for ${s.lastName}` })).toBeFocused();
  // The done one on the Last card is untouched.
  expect(await scheduledOn(s.lastId)).toBe(addDays(s.today, -1));
});

test('the Last workout card ⋯ (done): View log, Edit results, Copy, Save plan or as done to Library (plan saved), Delete', async ({ page }) => {
  test.slow();
  const s = await setUp(page);
  await page.goto(`/clients/${s.clientId}/training`);
  await cards(page).getByRole('button', { name: `Options for ${s.lastName}` }).click();
  const menu = page.getByRole('menu', { name: `Options for ${s.lastName}` });
  await expect(menu.getByRole('menuitem')).toHaveText(['View log', 'Edit results', 'Copy to…', 'Save plan to Library', 'Save as done to Library', 'Delete']);
  libraryNames.push(s.lastName);
  await menu.getByRole('menuitem', { name: 'Save plan to Library' }).click();
  await expect(page.getByText('Saved to Library')).toBeVisible();
  await expect
    .poll(async () => (await admin.from('workouts').select('id').eq('workspace_id', workspaceId).is('client_id', null).eq('name', s.lastName)).data?.length)
    .toBe(1);
});

test('the phone calendar (Show calendar) cards keep their ⋯ menu', async ({ page }) => {
  const s = await setUp(page);
  await page.goto(`/clients/${s.clientId}/training`);
  await showPhoneCalendar(page);
  const button = page.locator('[data-date]').getByRole('button', { name: `Options for ${s.nextName}` }).filter({ visible: true }).first();
  await button.click();
  await expect(page.getByRole('menu', { name: `Options for ${s.nextName}` }).getByRole('menuitem')).toHaveText([
    'Log session',
    'Edit',
    'Move to…',
    'Swap…',
    'Copy to…',
    'Save to Library',
    'Delete',
  ]);
});

test('the Overview Today card ⋯: the calendar options (no second Log session); Edit opens the workout; Delete deletes it (saved)', async ({ page }) => {
  test.slow();
  const s = await setUp(page);
  await page.goto(`/clients/${s.clientId}`);
  const todayCard = page.getByRole('region', { name: 'Today', exact: true });
  await expect(todayCard).toHaveAttribute('data-today', 'planned');
  const button = todayCard.getByRole('button', { name: `Options for ${s.nextName}` });
  await button.click();
  const menu = page.getByRole('menu', { name: `Options for ${s.nextName}` });
  // The card's own copper button is Log session: the menu doesn't repeat it.
  await expect(menu.getByRole('menuitem')).toHaveText(['Edit', 'Move to…', 'Swap…', 'Copy to…', 'Save to Library', 'Delete']);
  await expect(menu.getByRole('menuitem', { name: 'Edit' })).toHaveAttribute('href', `/clients/${s.clientId}/workouts/${s.nextId}`);

  // Cancel goes back to the ⋯ (keyboard users keep their place).
  await menu.getByRole('menuitem', { name: 'Delete' }).click();
  const confirm = page.getByRole('alertdialog', { name: `Delete ${s.nextName}?` });
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(confirm).toBeHidden();
  await expect(button).toBeFocused();
  expect(await scheduledOn(s.nextId)).toBe(s.today);

  await button.click();
  await menu.getByRole('menuitem', { name: 'Delete' }).click();
  await confirm.getByRole('button', { name: 'Delete workout' }).click();
  await expect(page.getByText(`Deleted ${s.nextName}.`)).toBeVisible();
  await expect.poll(async () => (await admin.from('workouts').select('id').eq('id', s.nextId)).data?.length).toBe(0);
  await expect(todayCard).toHaveAttribute('data-today', 'nothing');
  // Focus lands on what replaced it ("+ Add workout"), not on the page.
  await expect(todayCard.getByRole('link', { name: '+ Add workout' })).toBeFocused();
});

test('a client workout page: Done goes back to Training; a change shows Save at the end, which saves and goes back', async ({ page }) => {
  test.slow();
  const s = await setUp(page);
  await page.goto(`/clients/${s.clientId}/training`);
  await cards(page).getByRole('link', { name: `View ${s.nextName}` }).click();
  await expect(page).toHaveURL(new RegExp(`/clients/${s.clientId}/workouts/${s.nextId}`));
  const bar = page.getByRole('group', { name: 'Workout actions' });
  const done = bar.getByRole('button', { name: 'Done', exact: true });
  await expect(done).toBeVisible();
  await expect(done).toBeInViewport({ ratio: 1 });

  // The dev server's badge sits on the bar's right end (local runs only).
  const noBadge = () => page.evaluate(() => document.querySelectorAll('nextjs-portal').forEach((e) => e.remove()));
  await noBadge();
  // Nothing changed: Done goes straight back.
  await done.click();
  await expect(page).toHaveURL(new RegExp(`/clients/${s.clientId}/training`));
  await expect(cards(page)).toBeVisible();

  // A change: the same button says Save; it saves, goes back and says so.
  await page.goto(`/clients/${s.clientId}/workouts/${s.nextId}`);
  const renamed = `${s.nextName} v2`;
  await page.getByLabel('Workout name').fill(renamed);
  const save = bar.getByRole('button', { name: 'Save workout' });
  await expect(save).toBeVisible();
  await expect(save).toBeInViewport({ ratio: 1 });
  await noBadge();
  await save.click();
  await expect(page).toHaveURL(new RegExp(`/clients/${s.clientId}/training`));
  await expect(page.getByText(`Saved ${renamed}.`)).toBeVisible();
  await expect.poll(async () => (await admin.from('workouts').select('name').eq('id', s.nextId).single()).data?.name).toBe(renamed);
  await expect(cards(page).getByText(renamed)).toBeVisible();
});

test("a client's New workout sheet has one Save, in its top bar, and the bottom bar keeps + Exercise", async ({ page }) => {
  const s = await setUp(page);
  await page.goto(`/clients/${s.clientId}/training`);
  await page.getByRole('button', { name: '+ Add workout' }).first().click();
  await page.getByRole('dialog', { name: 'Add a workout' }).getByRole('button', { name: /New workout/ }).click();
  const sheet = page.getByRole('dialog', { name: 'New workout' });
  await expect(sheet).toBeVisible();
  // Head coach, 8 Dec: never two Saves on screen. The sheet's one Save is in its top bar; the bottom bar has More
  // and + Exercise.
  const saves = sheet.getByRole('button', { name: 'Save', exact: true });
  await expect(saves).toHaveCount(1);
  await expect(saves).toBeInViewport({ ratio: 1 });
  const top = (await saves.boundingBox())!;
  const add = sheet.getByRole('button', { name: '+ Exercise' }).last();
  await expect(add).toBeVisible();
  expect((await add.boundingBox())!.y).toBeGreaterThan(top.y + 100);
});

test('the Today card ⋯ shows "In Library" (greyed) for a copy that is still exactly a library workout', async ({ page }) => {
  await signInAsCoach(page);
  const tag = unique().slice(-7);
  const clientId = await freshClient(admin, workspaceId, 'Luis', `Library${tag}`);
  created.push(clientId);
  const name = `Library legs ${tag}`;
  libraryNames.push(name);
  await seedLibraryWorkout(admin, workspaceId, name);
  // Added from the Library for today: an untouched copy.
  await page.goto(`/clients/${clientId}/training`);
  await page.getByRole('button', { name: '+ Add workout' }).first().click();
  await page.getByRole('dialog', { name: 'Add a workout' }).getByRole('button', { name }).first().click();
  await expect(page.getByText(new RegExp(`^Added ${name} to`))).toBeVisible();
  await expect.poll(async () => (await admin.from('workouts').select('id').eq('client_id', clientId).eq('name', name)).data?.length).toBe(1);
  await page.goto(`/clients/${clientId}`);
  const todayCard = page.getByRole('region', { name: 'Today', exact: true });
  await todayCard.getByRole('button', { name: `Options for ${name}` }).click();
  const item = page.getByRole('menu', { name: `Options for ${name}` }).getByRole('menuitem', { name: /In Library/ });
  await expect(item).toBeVisible();
  await expect(item).toHaveAttribute('aria-disabled', 'true');
});

/** Blanks set 2 of the workout's first exercise, so a save fills it from set 1 ("Filled 1 empty set …"). */
async function blankSecondSet(workoutId: string) {
  const ex = await admin.from('workout_exercises').select('id').eq('workout_id', workoutId).order('position').limit(1).single();
  if (ex.error) throw ex.error;
  const up = await admin.from('workout_sets').update({ target_reps_min: null, target_reps_max: null, target_weight_kg: null }).eq('workout_exercise_id', ex.data.id).eq('position', 1);
  if (up.error) throw up.error;
}

test("the phone's Save stays on the page when it filled blank sets: the fill toast keeps its Undo, and the button says Done", async ({ page }) => {
  test.slow();
  const s = await setUp(page);
  await blankSecondSet(s.nextId);
  await page.goto(`/clients/${s.clientId}/workouts/${s.nextId}`);
  await page.evaluate(() => document.querySelectorAll('nextjs-portal').forEach((e) => e.remove()));
  await page.getByLabel('Workout name').fill(`${s.nextName} v2`);
  const bar = page.getByRole('group', { name: 'Workout actions' });
  await bar.getByRole('button', { name: 'Save workout' }).click();
  await expect(page.getByText(/^Filled 1 empty set/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
  // Saved, and still here.
  await expect.poll(async () => (await admin.from('workouts').select('name').eq('id', s.nextId).single()).data?.name).toBe(`${s.nextName} v2`);
  await expect(page).toHaveURL(new RegExp(`/clients/${s.clientId}/workouts/${s.nextId}`));
  await expect(bar.getByRole('button', { name: 'Done', exact: true })).toBeVisible();
  // Undo puts the blank back (unsaved again): the button says Save.
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(bar.getByRole('button', { name: 'Save workout' })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/clients/${s.clientId}/workouts/${s.nextId}`));
});

test("a failed save keeps the coach on the page with the change, and says so", async ({ page }) => {
  test.slow();
  const s = await setUp(page);
  await page.goto(`/clients/${s.clientId}/workouts/${s.nextId}`);
  await page.evaluate(() => document.querySelectorAll('nextjs-portal').forEach((e) => e.remove()));
  await page.getByLabel('Workout name').fill(`${s.nextName} v2`);
  // The save request never gets an answer (offline).
  await page.route(`**/clients/${s.clientId}/workouts/${s.nextId}`, (route) => (route.request().method() === 'POST' ? route.abort() : route.continue()));
  const bar = page.getByRole('group', { name: 'Workout actions' });
  await bar.getByRole('button', { name: 'Save workout' }).click();
  await expect(bar.getByRole('button', { name: /^Retry/ })).toBeVisible();
  await expect(page.getByText('Not saved')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/clients/${s.clientId}/workouts/${s.nextId}`));
  await expect(page.getByLabel('Workout name')).toHaveValue(`${s.nextName} v2`);
  expect((await admin.from('workouts').select('name').eq('id', s.nextId).single()).data?.name).toBe(s.nextName);
});
