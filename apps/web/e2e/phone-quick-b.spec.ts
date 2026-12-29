import { devices, expect, test, type Locator, type Page } from '@playwright/test';
import { formatPlainDay } from '@caltracker/shared';
import { addDays, browserToday, demoWorkspace, freshClient, seedLibraryWorkout, seedProgram, unique } from './assign-helpers';
import { clientPageSettled, openDay, serviceClient, signInAsCoach, dateField, moveButton, listRow } from './helpers';
import { slowDatabase } from './slow-db';

// iPhone quick fixes B (2026-11-13 Safari review): the calendar, its dialogs, Programs and the live view. CI runs
// Chromium with iPhone and iPad sizes, so iOS-only behaviour (a native picker popping open, Safari's wide date field,
// its heavy ‹ › glyphs) is covered by what Chromium can show: where focus lands, boxes staying inside their
// container, and unit tests (show-dialog.test.ts, menu-placement.test.ts). Each CI shard starts from an empty
// database, so every test seeds its own client, workouts and programs, and removes them afterwards.

const admin = serviceClient();
let workspaceId: string;
const created = { clients: [] as string[], workouts: [] as string[], programs: [] as string[] };

test.beforeAll(async () => {
  workspaceId = await demoWorkspace(admin);
});

test.afterAll(async () => {
  // Deleting a client takes their calendar workouts and assignments with them.
  for (const id of created.clients) await admin.auth.admin.deleteUser(id);
  if (created.programs.length) {
    await admin.from('program_assignments').delete().in('program_id', created.programs);
    await admin.from('programs').delete().in('id', created.programs);
  }
  if (created.workouts.length) await admin.from('workouts').delete().in('id', created.workouts);
});

// eslint-disable-next-line @typescript-eslint/no-unused-vars
const { defaultBrowserType, ...iphone13 } = devices['iPhone 13'];
const SE = { width: 375, height: 667 };
const shortDay = formatPlainDay;

async function newClient(): Promise<string> {
  const id = await freshClient(admin, workspaceId, 'Quinn', `QuickB${unique()}`);
  created.clients.push(id);
  return id;
}

async function libraryWorkout(name: string): Promise<string> {
  const id = await seedLibraryWorkout(admin, workspaceId, name);
  created.workouts.push(id);
  return id;
}

async function expectNoSidewaysScroll(page: Page) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }));
  expect(scrollWidth, `page is ${scrollWidth}px wide on a ${innerWidth}px screen`).toBeLessThanOrEqual(innerWidth);
}

/** The element's text fits inside its own box (nothing spills out sideways). */
async function expectTextInside(locator: Locator) {
  const { scrollWidth, clientWidth } = await locator.evaluate((el) => ({ scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }));
  expect(scrollWidth, 'text spills out of its box').toBeLessThanOrEqual(clientWidth);
}

/** `inner` lies within `outer` (to the pixel). */
async function expectWithin(inner: Locator, outer: Locator) {
  const a = (await inner.boundingBox())!;
  const b = (await outer.boundingBox())!;
  expect(a.x).toBeGreaterThanOrEqual(b.x - 0.5);
  expect(a.x + a.width).toBeLessThanOrEqual(b.x + b.width + 0.5);
}

/** Adds `workout` with the page's "+ Add workout" on the date the dialog starts on (today). */
async function addToday(page: Page, workout: string) {
  await clientPageSettled(page);
  await page.getByRole('button', { name: '+ Add workout' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a workout' });
  await dialog.getByLabel('Search workouts').fill(workout);
  await dialog.getByRole('button', { name: workout, exact: true }).click();
  await expect(dialog).toBeHidden();
}


// The slow-db project replays some of these with late database reads (e2e/slow-db.ts).
test.beforeEach(async ({ page }, info) => {
  await slowDatabase(page, info);
});

test.describe('iPhone SE (375 x 667)', () => {
  test.use({ ...iphone13, viewport: SE });

  test('"Add a workout" opens with no keyboard and no date picker, and its date field stays inside the window', async ({ page }) => {
    const client = await newClient();
    await libraryWorkout(`Focus ${unique()}`);
    await signInAsCoach(page);
    await page.goto(`/clients/${client}/training`);
    await page.getByRole('button', { name: '+ Add workout' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add a workout' });
    // On a touch screen the window itself has focus: the search box is ready but the keyboard waits for a tap.
    await expect(dialog).toBeFocused();
    await expect(dialog.getByLabel('Search workouts')).not.toBeFocused();
    await expectWithin(await dateField(dialog), dialog);
  });

  test('the toast\'s Undo and Dismiss keep their words inside the button', async ({ page }) => {
    test.slow();
    const client = await newClient();
    const name = `A rather long workout name ${unique()}`;
    await libraryWorkout(name);
    await signInAsCoach(page);
    await page.goto(`/clients/${client}/training`);
    await addToday(page, name);
    const toast = page.getByText(`Added ${name} to`).locator('..');
    for (const label of ['Undo', 'Dismiss']) await expectTextInside(toast.getByRole('button', { name: label, exact: true }));
    await expectNoSidewaysScroll(page);
  });

  test('the assign-program list keeps every row whole: a long name wraps and its size line still shows', async ({ page }) => {
    test.slow();
    const client = await newClient();
    const tag = unique();
    // Enough programs that the list scrolls (it squashed its rows before).
    for (let i = 0; i < 8; i++) created.programs.push(await seedProgram(admin, workspaceId, `12-Week Hypertrophy Block — Phase ${i + 1} ${tag}`, 12, []));
    await signInAsCoach(page);
    await page.goto(`/clients/${client}/training`);
    await page.getByRole('button', { name: 'Assign program' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Assign a program' });
    const row = dialog.locator('label').filter({ hasText: `Phase 1 ${tag}` });
    await row.scrollIntoViewIfNeeded();
    const { scrollHeight, clientHeight } = await row.evaluate((el) => ({ scrollHeight: el.scrollHeight, clientHeight: el.clientHeight }));
    expect(scrollHeight, 'the row is squashed').toBeLessThanOrEqual(clientHeight);
    await expect(row.getByText('12 weeks')).toBeVisible();
    await expectWithin((await dateField(dialog, 'Start date')), dialog);
  });

  test('the Programs list fits: Assign and ⋯ are whole and on screen, with no sideways scroll', async ({ page }) => {
    const name = `12-Week Hypertrophy Block — Phase 1 ${unique()}`;
    created.programs.push(await seedProgram(admin, workspaceId, name, 12, []));
    await signInAsCoach(page);
    await page.goto('/programs');
    const row = listRow(page.getByRole('list', { name: 'Programs' }), name);
    for (const button of [row.getByRole('button', { name: `Assign ${name}` }), row.getByRole('button', { name: `More for ${name}` })]) {
      await button.scrollIntoViewIfNeeded();
      await expect(button).toBeInViewport({ ratio: 1 });
      await expectTextInside(button);
    }
    await expectNoSidewaysScroll(page);
  });
});

test('"Move to…" says where it went, and Undo moves it back', async ({ page }) => {
  test.slow();
  await page.setViewportSize({ width: 1280, height: 900 });
  const client = await newClient();
  const name = `Move undo ${unique()}`;
  await libraryWorkout(name);
  await signInAsCoach(page);
  await page.goto(`/clients/${client}/training?view=2w`);
  const today = await browserToday(page);
  const later = addDays(today, 2);
  await addToday(page, name);
  const day = (d: string) => openDay(page, d);
  await expect((await day(today)).getByRole('button', { name, exact: true })).toBeVisible();

  await (await day(today)).getByRole('button', { name: `Options for ${name}`, exact: true }).click();
  await (await day(today)).getByRole('menuitem', { name: 'Move to…' }).click();
  const move = page.getByRole('dialog', { name: `Move ${name}` });
  // Quick days come first; the date field (where iOS would open its picker) waits behind "Pick a date…".
  await expect(move.getByRole('button', { name: 'Pick a date…' })).toBeVisible();
  await expect(move.getByLabel('Date', { exact: true })).toHaveCount(0);
  await (await dateField(move)).fill(later);
  await moveButton(move).click();
  await expect(page.getByText(`Moved ${name} to ${shortDay(later)}.`)).toBeVisible();
  await expect((await day(later)).getByRole('button', { name, exact: true })).toBeVisible();
  const scheduledOn = async () => (await admin.from('workouts').select('scheduled_on').eq('client_id', client).eq('name', name).single()).data?.scheduled_on;
  // The move has landed (Undo would otherwise wait for it, then make its own round trip).
  await expect.poll(scheduledOn).toBe(later);

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.getByText(`Moved ${name} back to ${shortDay(today)}.`)).toBeVisible();
  await expect((await day(today)).getByRole('button', { name, exact: true })).toBeVisible();
  await expect((await day(later)).getByRole('button', { name, exact: true })).toHaveCount(0);
  await expect.poll(scheduledOn).toBe(today);
  await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeVisible();
});

test('Undo after "Move to…" only says it moved back when it could: a workout deleted since is not "moved back"', async ({ page }) => {
  test.slow();
  await page.setViewportSize({ width: 1280, height: 900 });
  const client = await newClient();
  const name = `Move gone ${unique()}`;
  await libraryWorkout(name);
  await signInAsCoach(page);
  await page.goto(`/clients/${client}/training?view=2w`);
  const today = await browserToday(page);
  const later = addDays(today, 2);
  await addToday(page, name);
  const day = (d: string) => openDay(page, d);

  await (await day(today)).getByRole('button', { name: `Options for ${name}`, exact: true }).click();
  await (await day(today)).getByRole('menuitem', { name: 'Move to…' }).click();
  const move = page.getByRole('dialog', { name: `Move ${name}` });
  await (await dateField(move)).fill(later);
  await moveButton(move).click();
  await expect(page.getByText(`Moved ${name} to ${shortDay(later)}.`)).toBeVisible();

  // Deleted while the move's toast (and its Undo) is still showing.
  await (await day(later)).getByRole('button', { name: `Options for ${name}`, exact: true }).click();
  await (await day(later)).getByRole('menuitem', { name: 'Delete' }).click();
  const confirm = page.getByRole('alertdialog', { name: `Delete ${name}?` });
  await confirm.getByRole('button', { name: 'Delete workout' }).click();
  await expect(confirm).toBeHidden();

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.getByText(`Couldn't move ${name} back to ${shortDay(today)}.`)).toBeVisible();
  await expect(page.getByText(`Moved ${name} back to`)).toHaveCount(0);
  await expect((await day(today)).getByRole('button', { name, exact: true })).toHaveCount(0);
});

// Late saves and late page reads on purpose. An address that changes during a save makes Next's router read the page
// again; a second change while that read is still on its way makes it reload the whole page.
test('picking another day while a move, then its Undo, is still saving does not reload the page', async ({ page }) => {
  test.slow();
  await page.setViewportSize({ width: 1280, height: 900 });
  const client = await newClient();
  const name = `Move held ${unique()}`;
  await libraryWorkout(name);
  await signInAsCoach(page);
  await page.goto(`/clients/${client}/training?view=2w`);
  const today = await browserToday(page);
  const later = addDays(today, 2);
  await addToday(page, name);
  await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeVisible();
  await page.route('**/training**', async (route) => {
    const request = route.request();
    const late = request.method() === 'POST' ? 400 : request.headers()['rsc'] ? 1_500 : 0;
    if (late) await new Promise((done) => setTimeout(done, late));
    await route.continue();
  });
  await page.evaluate(() => document.documentElement.setAttribute('data-same-page', ''));
  const card = await openDay(page, today);
  await card.getByRole('button', { name: `Options for ${name}`, exact: true }).click();
  await card.getByRole('menuitem', { name: 'Move to…' }).click();
  const move = page.getByRole('dialog', { name: `Move ${name}` });
  await (await dateField(move)).fill(later);
  await moveButton(move).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saving…' })).toBeVisible();
  await openDay(page, later);
  await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeVisible();
  // The address follows once the save is done, for a reload or Back.
  await expect(page).toHaveURL(new RegExp(`day=${later}`));
  await expect(page.locator(`[data-selected-day="${later}"]`).getByRole('button', { name, exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saving…' })).toBeVisible();
  await openDay(page, today);
  await expect(page.getByText(`Moved ${name} back to ${shortDay(today)}.`)).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`day=${today}`));
  // A reload would come once the late page reads are in.
  await page.waitForTimeout(4_000);
  await expect(page.locator('html[data-same-page]')).toHaveCount(1);
  await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeVisible();
});

/** A workout planned for this client only, on `date` (so its ⋯ offers "Save to Library"). */
async function plannedWorkout(client: string, name: string, date: string): Promise<string> {
  const id = await libraryWorkout(name);
  const { error } = await admin.from('workouts').update({ client_id: client, scheduled_on: date }).eq('id', id);
  if (error) throw error;
  return id;
}

/** Keeps the calendar's next save on its way until the returned function is called; page reads answer late too. */
async function holdSaves(page: Page): Promise<() => void> {
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route('**/training**', async (route) => {
    const request = route.request();
    if (request.method() === 'POST') await held;
    else if (request.headers()['rsc']) await new Promise((done) => setTimeout(done, 1_500));
    await route.continue();
  });
  await page.evaluate(() => document.documentElement.setAttribute('data-same-page', ''));
  return release;
}

/** The page was never loaded again (a reload would come once the late page reads are in). */
async function expectSamePage(page: Page) {
  await page.waitForTimeout(4_000);
  await expect(page.locator('html[data-same-page]')).toHaveCount(1);
}

const saving = (page: Page) => page.getByRole('status').filter({ hasText: 'Saving…' });
const viewLink = (page: Page, name: string) => page.getByRole('navigation', { name: 'Calendar view' }).getByRole('link', { name, exact: true });

test('Next week and a view tapped while Save to Library is saving wait for it, and its message stays', async ({ page }) => {
  test.slow();
  await page.setViewportSize({ width: 1280, height: 900 });
  const client = await newClient();
  await signInAsCoach(page);
  await page.goto(`/clients/${client}/training?view=1w`);
  const today = await browserToday(page);
  const name = `Library held ${unique()}`;
  await plannedWorkout(client, name, today);
  await page.reload();
  const card = await openDay(page, today);
  const release = await holdSaves(page);
  await card.getByRole('button', { name: `Options for ${name}`, exact: true }).click();
  await card.getByRole('menuitem', { name: 'Save to Library' }).click();
  await expect(saving(page)).toBeVisible();
  const before = page.url();
  // Two steps and a view: all of them count, none of them moves the address yet.
  await page.getByRole('link', { name: 'Next week', exact: true }).click();
  await page.getByRole('link', { name: 'Next week', exact: true }).click();
  await viewLink(page, '2 weeks').click();
  await page.waitForTimeout(500);
  expect(page.url()).toBe(before);
  release();
  const monday = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
  await expect(page).toHaveURL(new RegExp(`view=2w&from=${addDays(monday, 14)}`));
  await expect(page.getByText('Saved to Library', { exact: true })).toBeVisible();
  await expect(page.locator(`[data-date="${addDays(monday, 14)}"]`)).toBeVisible();
  await expectSamePage(page);
  const copy = await admin.from('workouts').select('id').eq('workspace_id', workspaceId).eq('name', name).is('client_id', null).single();
  if (copy.error) throw copy.error;
  created.workouts.push(copy.data.id);
});

test('the "Next:" row to another week waits for a save, and keeps its message and Undo', async ({ page }) => {
  test.slow();
  await page.setViewportSize({ width: 1280, height: 900 });
  const client = await newClient();
  await signInAsCoach(page);
  await page.goto(`/clients/${client}/training?view=1w`);
  const today = await browserToday(page);
  const moved = `Row held ${unique()}`;
  const far = `Far ${unique()}`;
  await plannedWorkout(client, moved, today);
  await plannedWorkout(client, far, addDays(today, 14));
  await page.reload();
  const card = await openDay(page, today);
  const release = await holdSaves(page);
  await card.getByRole('button', { name: `Options for ${moved}`, exact: true }).click();
  await card.getByRole('menuitem', { name: 'Move to…' }).click();
  const dialog = page.getByRole('dialog', { name: `Move ${moved}` });
  await (await dateField(dialog)).fill(addDays(today, 21));
  await moveButton(dialog).click();
  await expect(saving(page)).toBeVisible();
  await expect(page).not.toHaveURL(/[?&]sheet=/);
  const before = page.url();
  await card.getByRole('button', { name: /^Next: / }).click();
  await page.waitForTimeout(500);
  expect(page.url()).toBe(before);
  release();
  await expect(page).toHaveURL(new RegExp(`day=${addDays(today, 14)}`));
  await expect(page.locator(`[data-selected-day="${addDays(today, 14)}"]`).getByRole('button', { name: far, exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeVisible();
  await expectSamePage(page);
});

test('Today, tapped while a save is on its way, shows today at once even after picking another day', async ({ page }) => {
  test.slow();
  await page.setViewportSize({ width: 1280, height: 900 });
  const client = await newClient();
  await signInAsCoach(page);
  await page.goto(`/clients/${client}/training?view=2w`);
  const today = await browserToday(page);
  const name = `Today held ${unique()}`;
  await plannedWorkout(client, name, today);
  // Another day of the same week is in the address already, and a third is picked during the save.
  const weekday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
  await page.goto(`/clients/${client}/training?view=2w&from=${today}`);
  const card = await openDay(page, today);
  const release = await holdSaves(page);
  await card.getByRole('button', { name: `Options for ${name}`, exact: true }).click();
  await card.getByRole('menuitem', { name: 'Move to…' }).click();
  const dialog = page.getByRole('dialog', { name: `Move ${name}` });
  await (await dateField(dialog)).fill(addDays(today, 21));
  await moveButton(dialog).click();
  await expect(saving(page)).toBeVisible();
  await openDay(page, addDays(today, weekday === 0 ? 1 : -1));
  await page.getByRole('link', { name: 'Today', exact: true }).click();
  await expect(page.locator(`[data-selected-day="${today}"]`)).toBeVisible();
  release();
  await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeVisible();
  await expectSamePage(page);
  await expect(page.locator(`[data-selected-day="${today}"]`)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeVisible();
});

/** Saves a workout to the library with the answer held back, on a client whose planned workout is on `today`. */
async function heldLibrarySave(page: Page, card: Locator, name: string): Promise<() => void> {
  const release = await holdSaves(page);
  await card.getByRole('button', { name: `Options for ${name}`, exact: true }).click();
  await card.getByRole('menuitem', { name: 'Save to Library' }).click();
  await expect(saving(page)).toBeVisible();
  return release;
}

async function forgetLibraryCopy(name: string) {
  const copy = await admin.from('workouts').select('id').eq('workspace_id', workspaceId).eq('name', name).is('client_id', null).single();
  if (copy.error) throw copy.error;
  created.workouts.push(copy.data.id);
}

test('the picked day stays on the card while a tapped step waits for a save', async ({ page }) => {
  test.slow();
  await page.setViewportSize({ width: 1280, height: 900 });
  const client = await newClient();
  await signInAsCoach(page);
  const today = await browserToday(page);
  const name = `Picked held ${unique()}`;
  await plannedWorkout(client, name, today);
  await page.goto(`/clients/${client}/training?view=1w&from=${today}`);
  const card = await openDay(page, today);
  const release = await heldLibrarySave(page, card, name);
  const weekday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
  const other = addDays(today, weekday === 0 ? 1 : -1);
  await openDay(page, other);
  await page.getByRole('link', { name: 'Next week', exact: true }).click();
  await page.waitForTimeout(500);
  await expect(page.locator(`[data-selected-day="${other}"]`)).toBeVisible();
  release();
  const monday = addDays(today, -weekday);
  await expect(page).toHaveURL(new RegExp(`from=${addDays(monday, 7)}`));
  await expect(page.locator(`[data-date="${addDays(monday, 7)}"]`)).toBeVisible();
  await expect(page.locator(`[data-selected-day="${other}"]`)).toHaveCount(0);
  await expectSamePage(page);
  await forgetLibraryCopy(name);
});

test('browser Back during a save drops the step that was waiting for it', async ({ page }) => {
  test.slow();
  await page.setViewportSize({ width: 1280, height: 900 });
  const client = await newClient();
  await signInAsCoach(page);
  const today = await browserToday(page);
  const name = `Back held ${unique()}`;
  await plannedWorkout(client, name, today);
  const monday = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
  await page.goto(`/clients/${client}/training?view=1w&from=${addDays(monday, -7)}`);
  await page.getByRole('link', { name: 'Next week', exact: true }).click();
  const card = await openDay(page, today);
  const release = await heldLibrarySave(page, card, name);
  await page.getByRole('link', { name: 'Next week', exact: true }).click();
  await page.goBack();
  const before = page.locator(`[data-date="${addDays(monday, -7)}"]`);
  await expect(before).toBeVisible({ timeout: 15_000 });
  release();
  await expect.poll(async () => (await admin.from('workouts').select('id').eq('workspace_id', workspaceId).eq('name', name).is('client_id', null)).data?.length).toBe(1);
  await page.waitForTimeout(4_000);
  await expect(before).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`from=${addDays(monday, -7)}`));
  // Counted again after the wait: a late second save would show up as a second copy.
  expect((await admin.from('workouts').select('id').eq('workspace_id', workspaceId).eq('name', name).is('client_id', null)).data?.length).toBe(1);
  await forgetLibraryCopy(name);
});

test('a save that fails or never answers does not keep the coach on the same week', async ({ page }) => {
  test.slow();
  await page.setViewportSize({ width: 1280, height: 900 });
  const client = await newClient();
  await signInAsCoach(page);
  await page.goto(`/clients/${client}/training?view=1w`);
  const today = await browserToday(page);
  const name = `Stuck ${unique()}`;
  await plannedWorkout(client, name, today);
  await page.reload();
  const save = async () => {
    const card = await openDay(page, today);
    await card.getByRole('button', { name: `Options for ${name}`, exact: true }).click();
    await card.getByRole('menuitem', { name: 'Save to Library' }).click();
    await expect(saving(page)).toBeVisible();
    await page.getByRole('link', { name: 'Next week', exact: true }).click();
  };
  const monday = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
  const nextWeek = page.locator(`[data-date="${addDays(monday, 7)}"]`);

  await page.route('**/training**', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    await new Promise((done) => setTimeout(done, 1_000));
    await route.abort();
  });
  await save();
  await expect(nextWeek).toBeVisible();
  await page.unrouteAll({ behavior: 'ignoreErrors' });

  await page.getByRole('link', { name: 'Today', exact: true }).click();
  await expect(nextWeek).toHaveCount(0);
  await page.route('**/training**', async (route) => {
    // Never answered.
    if (route.request().method() !== 'POST') await route.continue();
  });
  await save();
  await expect(nextWeek).toHaveCount(0);
  await expect(nextWeek).toBeVisible({ timeout: 15_000 });
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('switching the calendar view keeps the page where it is', async ({ page }) => {
  test.slow();
  await page.setViewportSize({ width: 1280, height: 600 });
  const client = await newClient();
  const name = `Scroll ${unique()}`;
  await libraryWorkout(name);
  await signInAsCoach(page);
  await page.goto(`/clients/${client}/training?view=2w`);
  await addToday(page, name);
  // The first workout takes away what the empty calendar shows above it, so the view links move up: wait for that, or
  // the click misses them and Playwright scrolls the page itself to try again.
  await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeVisible();
  const views = page.getByRole('navigation', { name: 'Calendar view' });
  await expect(views.getByRole('link')).toHaveText(['1 week', '2 weeks', '4 weeks', 'Month']);
  await views.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, 120));
  const before = await page.evaluate(() => window.scrollY);
  expect(before).toBeGreaterThan(0);
  await views.getByRole('link', { name: '4 weeks', exact: true }).click();
  await expect(views.getByRole('link', { name: '4 weeks', exact: true })).toHaveAttribute('aria-current', 'page');
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - before)).toBeLessThanOrEqual(2);
});

test.describe('program dialogs', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('"Copy week" and a workout\'s "Copy to…" start on the window, not the Week select', async ({ page }) => {
    const workout = `Copy focus ${unique()}`;
    const workoutId = await libraryWorkout(workout);
    const program = await seedProgram(admin, workspaceId, `Copy focus ${unique()}`, 3, [{ week: 1, day: 1, workoutId }]);
    created.programs.push(program);
    await signInAsCoach(page);
    await page.goto(`/programs/${program}`);

    await page.getByRole('button', { name: 'Copy week 1' }).click();
    const copyWeek = page.getByRole('dialog', { name: 'Copy week 1' });
    await expect(copyWeek).toBeFocused();
    await expect(copyWeek.getByRole('combobox')).not.toBeFocused();
    // Keyboard users go on from the window to its first control.
    await page.keyboard.press('Tab');
    await expect(copyWeek.getByRole('combobox')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(copyWeek).toBeHidden();

    await page.getByRole('button', { name: `Options for ${workout}` }).click();
    await page.getByRole('menuitem', { name: 'Copy to…' }).click();
    const copyTo = page.getByRole('dialog', { name: `Copy ${workout}` });
    await expect(copyTo).toBeFocused();
    await expect(copyTo.getByLabel('Week')).not.toBeFocused();
  });
});

test.describe('iPad mini portrait (744 x 1133)', () => {
  test.use({ viewport: { width: 744, height: 1133 }, hasTouch: true });

  test('the program grid shows all seven days without scrolling sideways', async ({ page }) => {
    const program = await seedProgram(admin, workspaceId, `iPad mini ${unique()}`, 2, []);
    created.programs.push(program);
    await signInAsCoach(page);
    await page.goto(`/programs/${program}`);
    const grid = page.getByRole('table', { name: 'Program weeks' });
    await expect(grid.getByRole('columnheader', { name: 'Day 7' })).toBeInViewport({ ratio: 1 });
    const scroll = await grid.evaluate((el) => ({ scrollWidth: el.parentElement!.scrollWidth, clientWidth: el.parentElement!.clientWidth }));
    expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth);
    await expectNoSidewaysScroll(page);
  });
});
