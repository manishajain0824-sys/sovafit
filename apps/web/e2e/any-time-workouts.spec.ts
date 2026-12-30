import { expect, test, type Locator, type Page } from '@playwright/test';
import { seedLog, serviceClient, signInAsCoach, openDay } from './helpers';
import { addDays, browserToday, demoWorkspace, freshClient, seedLibraryWorkout, unique } from './assign-helpers';

// Share without a day (drawn 24 Dec 2026): the library Assign dialog's "No day", and the "Without a day" box on the
// client's Training page with Give it a day and Take back. Each test makes its own clients and library workout.
const admin = serviceClient();
const created = { users: [] as string[], workouts: [] as string[] };
let workspaceId: string;

test.beforeAll(async () => {
  workspaceId = await demoWorkspace(admin);
});

test.afterAll(async () => {
  // Their sessions and planned copies go with the clients (the workspace's rows cascade from the user).
  for (const id of created.users) {
    await admin.from('workout_logs').delete().eq('client_id', id);
    await admin.from('workouts').delete().eq('client_id', id);
  }
  for (const id of created.users) await admin.auth.admin.deleteUser(id);
  if (created.workouts.length) await admin.from('workouts').delete().in('name', created.workouts);
});

async function setup(first: string) {
  const tag = unique();
  const last = `Any${tag}`;
  const client = await freshClient(admin, workspaceId, first, last);
  created.users.push(client);
  const name = `Hip and core ${tag}`;
  created.workouts.push(name);
  const libraryId = await seedLibraryWorkout(admin, workspaceId, name);
  return { client, last, name, libraryId, full: `${first} ${last}` };
}

/** Library → Assign → "No day" → tick the clients → Share. */
async function shareFromLibrary(page: Page, name: string, last: string, clientNames: string[], button: string) {
  await page.goto(`/workouts?q=${encodeURIComponent(name)}`);
  await page.getByRole('button', { name: `Assign ${name}`, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: `Assign ${name}` });
  await dialog.getByRole('radio', { name: /^No day/ }).check();
  await expect(dialog.getByText('They start it any time. Never counts as missed.')).toBeVisible();
  await dialog.getByLabel('Search clients').fill(last);
  for (const n of clientNames) await dialog.getByRole('checkbox', { name: n, exact: true }).check();
  await dialog.getByRole('button', { name: button, exact: true }).click();
  return dialog;
}

async function boxOf(page: Page, clientId: string): Promise<Locator> {
  await page.goto(`/clients/${clientId}/training`);
  const box = page.getByTestId('without-a-day');
  await expect(box).toBeVisible({ timeout: 20_000 });
  return box;
}

/** A session of the item, linked the way the phone's is (any_time_workout_id), done or going. */
async function seedListSession(clientId: string, itemId: string, name: string, status: 'completed' | 'in_progress', startedAt: string, finishedAt?: string) {
  const id = await seedLog(admin, { workspaceId, clientId, name, status, startedAt, ...(finishedAt ? { finishedAt } : {}), loggedBy: clientId });
  const linked = await admin.from('workout_logs').update({ any_time_workout_id: itemId }).eq('id', id);
  expect(linked.error).toBeNull();
  return id;
}

async function itemOf(clientId: string) {
  const r = await admin.from('workouts').select('id, any_time, scheduled_on, taken_back_at, source_workout_id').eq('client_id', clientId).eq('any_time', true).single();
  expect(r.error).toBeNull();
  return r.data!;
}

test('share a library workout without a day; the client then shows "Already has it"', async ({ page }) => {
  const a = await setup('Anika');
  const b = await freshClient(admin, workspaceId, 'Bea', a.last);
  created.users.push(b);
  await signInAsCoach(page);

  // Share with Anika only.
  let dialog = await shareFromLibrary(page, a.name, a.last, [a.full], 'Share');
  await expect(dialog).toBeHidden();
  await expect(page.getByText(`Shared ${a.name} with 1 client.`)).toBeVisible();
  const item = await itemOf(a.client);
  expect(item).toMatchObject({ any_time: true, scheduled_on: null, taken_back_at: null, source_workout_id: a.libraryId });

  // Again, for both: Anika has it (dimmed, cannot be ticked), Bea can still be picked.
  await page.goto(`/workouts?q=${encodeURIComponent(a.name)}`);
  await page.getByRole('button', { name: `Assign ${a.name}`, exact: true }).click();
  dialog = page.getByRole('dialog', { name: `Assign ${a.name}` });
  await dialog.getByRole('radio', { name: /^No day/ }).check();
  await dialog.getByLabel('Search clients').fill(a.last);
  await expect(dialog.getByRole('checkbox', { name: a.full, exact: true })).toBeDisabled();
  await expect(dialog.getByText('Already has it')).toBeVisible();
  await dialog.getByRole('checkbox', { name: `Bea ${a.last}`, exact: true }).check();
  await dialog.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(page.getByText(`Shared ${a.name} with 1 client.`)).toBeVisible();
  const rows = await admin.from('workouts').select('client_id').eq('any_time', true).eq('source_workout_id', a.libraryId);
  expect(rows.data!.map((r) => r.client_id).sort()).toEqual([a.client, b].sort());
});

test('already has it, refused by the server when the page was stale', async ({ page }) => {
  const a = await setup('Asha');
  await signInAsCoach(page);
  // The dialog is open and shows Asha as free to pick; meanwhile another coach shares it.
  await page.goto(`/workouts?q=${encodeURIComponent(a.name)}`);
  await page.getByRole('button', { name: `Assign ${a.name}`, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: `Assign ${a.name}` });
  await dialog.getByRole('radio', { name: /^No day/ }).check();
  await dialog.getByLabel('Search clients').fill(a.last);
  await dialog.getByRole('checkbox', { name: a.full, exact: true }).check();
  const copy = await admin.from('workouts').insert({ workspace_id: workspaceId, client_id: a.client, name: a.name, any_time: true, source_workout_id: a.libraryId }).select('id').single();
  expect(copy.error).toBeNull();
  await dialog.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(dialog.getByText('Already has it').first()).toBeVisible();
  // Counted with a GET: a HEAD count is refused by the lint rule (it gives no error text when it fails).
  const n = await admin.from('workouts').select('id', { count: 'exact' }).eq('client_id', a.client).eq('any_time', true).limit(1);
  expect(n.error).toBeNull();
  expect(n.count).toBe(1);
});

test('the box lists it; Give it a day plans a copy and the item stays; Take back removes it and keeps the planned day', async ({ page }) => {
  const a = await setup('Anika');
  await signInAsCoach(page);
  await shareFromLibrary(page, a.name, a.last, [a.full], 'Share');
  await expect(page.getByText(`Shared ${a.name} with 1 client.`)).toBeVisible();
  const item = await itemOf(a.client);

  let box = await boxOf(page, a.client);
  await expect(box.getByRole('heading', { name: 'Without a day' })).toBeVisible();
  await expect(box.getByText('Anika can start these any time, as often as they like')).toBeVisible();
  const row = box.getByTestId('without-a-day-row').filter({ hasText: a.name });
  await expect(row).toContainText(/1 exercise · Shared \d+ \w{3} · Not started/);

  // Give it a day: tomorrow is picked to start with.
  const today = await browserToday(page);
  const tomorrow = addDays(today, 1);
  await row.getByRole('button', { name: `Options for ${a.name}`, exact: true }).click();
  await page.getByRole('menuitem', { name: 'Give it a day', exact: true }).click();
  const give = page.getByRole('dialog', { name: `Give ${a.name} a day` });
  await expect(give.getByText(`Anika ${a.last} · in the “Any time” list`)).toBeVisible();
  await expect(give.getByText(/is planned for .* and stays in Anika's “Any time” list too\./)).toBeVisible();
  await expect(give.getByText("The planned one counts as missed if Anika doesn't do it.")).toBeVisible();
  // Drawn two by two on every screen, one line each.
  const chips = await give.getByRole('group', { name: 'Which day' }).locator('button:has(small)').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ left: Math.round(r.left), height: r.height })));
  expect(chips).toHaveLength(4);
  expect(new Set(chips.map((c) => c.left)).size).toBe(2);
  for (const c of chips) expect(c.height).toBeLessThan(70);
  await give.getByRole('button', { name: /^Plan for / }).click();
  await expect(give).toBeHidden();
  await expect(page.getByText(new RegExp(`^Planned ${a.name} for `))).toBeVisible();

  // The calendar goes to that day, which has it.
  const day = page.locator(`[data-selected-day="${tomorrow}"]`);
  await expect(day.getByText(a.name)).toBeVisible();

  const copies = await admin.from('workouts').select('id, scheduled_on, from_any_time_id, any_time').eq('from_any_time_id', item.id);
  expect(copies.data).toHaveLength(1);
  expect(copies.data![0]).toMatchObject({ scheduled_on: tomorrow, any_time: false });

  // The day shows it, and the item is still in the box with "Also planned for …".
  await page.goto(`/clients/${a.client}/training?view=month&from=${tomorrow}`);
  await expect((await openDay(page, tomorrow)).getByText(a.name).first()).toBeVisible();
  box = page.getByTestId('without-a-day');
  await expect(box.getByTestId('without-a-day-row').filter({ hasText: a.name })).toContainText('Also planned for');

  // Take back: it leaves the list; the planned day stays.
  await box.getByRole('button', { name: `Options for ${a.name}`, exact: true }).click();
  await page.getByRole('menuitem', { name: 'Take back', exact: true }).click();
  const confirm = page.getByRole('alertdialog', { name: `Take back ${a.name}?` });
  await expect(confirm.getByText(`It leaves Anika's “Any time” list, so Anika can't start it again.`)).toBeVisible();
  await confirm.getByRole('button', { name: 'Take back', exact: true }).click();
  await expect(confirm).toBeHidden();
  await expect(page.getByText(`Took back ${a.name}.`)).toBeVisible();
  await expect(page.getByTestId('without-a-day')).toBeHidden();
  const after = await admin.from('workouts').select('taken_back_at').eq('id', item.id).single();
  expect(after.data!.taken_back_at).not.toBeNull();
  const still = await admin.from('workouts').select('id').eq('from_any_time_id', item.id);
  expect(still.data).toHaveLength(1);
});

test('done sessions are counted, and Take back says they stay in the history', async ({ page }) => {
  const a = await setup('Anika');
  await signInAsCoach(page);
  await shareFromLibrary(page, a.name, a.last, [a.full], 'Share');
  await expect(page.getByText(`Shared ${a.name} with 1 client.`)).toBeVisible();
  const item = await itemOf(a.client);
  const now = Date.now();
  const iso = (ms: number) => new Date(ms).toISOString();
  await seedListSession(a.client, item.id, a.name, 'completed', iso(now - 3 * 86_400_000), iso(now - 3 * 86_400_000 + 1_800_000));
  // An hour long and finished just now: one that ended an hour ago is "yesterday" in the first hour of a day.
  const latest = await seedListSession(a.client, item.id, a.name, 'completed', iso(now - 3_600_000 - 5_000), iso(now - 5_000));

  const box = await boxOf(page, a.client);
  await expect(box.getByTestId('without-a-day-row').filter({ hasText: a.name })).toContainText('Done 2 times · Last: today');
  const card = page.locator('[data-selected-day] [data-calendar-card]').filter({ hasText: a.name });
  await expect(card.getByText('Any time', { exact: true })).toBeVisible();
  await expect(card.getByText(/^(\d+ exercises? · )?1 h$/)).toBeVisible();

  // Its ⋯ menu: only what is about the log. Correcting the results keeps it a session of the list workout.
  await card.getByRole('button', { name: `Options for ${a.name}`, exact: true }).click();
  await expect(page.getByRole('menuitem')).toHaveText(['View log', 'Edit results', 'Save as done to Library']);
  await expect(page.getByRole('menuitem', { name: 'View log' })).toHaveAttribute('href', `/clients/${a.client}/logs/${latest}`);
  await page.getByRole('menuitem', { name: 'Edit results' }).click();
  await expect(page).toHaveURL(new RegExp(`/logs/${latest}`));
  const save = page.getByRole('button', { name: 'Save corrections' });
  await expect(save).toBeVisible({ timeout: 20_000 });
  await page.getByRole('spinbutton').or(page.locator('main input[inputmode]')).first().fill('7');
  // The typed number is unsaved, so the page holds a history entry for "Discard changes?" (lib/history-layers.ts).
  const entrySeq = () => page.evaluate(() => (history.state as { ctSeq?: number } | null)?.ctSeq);
  const guardSeq = await entrySeq();
  expect(guardSeq).toBeGreaterThan(0);
  await save.click();
  await expect.poll(async () => (await admin.from('workout_logs').select('corrected_at').eq('id', latest).single()).data!.corrected_at).not.toBeNull();
  const kept = await admin.from('workout_logs').select('any_time_workout_id, status').eq('id', latest).single();
  expect(kept.data).toEqual({ any_time_workout_id: item.id, status: 'completed' });
  await expect(page.getByText('Edited by coach')).toBeVisible({ timeout: 30_000 });
  // The reload shows that before the boxes close; closing them steps back over that entry, and a page load started
  // before the step has landed is aborted (net::ERR_ABORTED).
  await expect.poll(entrySeq, { timeout: 30_000 }).not.toBe(guardSeq);
  await boxOf(page, a.client);
  await expect(box.getByTestId('without-a-day-row').filter({ hasText: a.name })).toContainText('Done 2 times · Last: today');
  await box.getByRole('button', { name: `Options for ${a.name}`, exact: true }).click();
  await page.getByRole('menuitem', { name: 'Take back', exact: true }).click();
  await expect(page.getByRole('alertdialog', { name: `Take back ${a.name}?` }).getByText(`The 2 times Anika did it stay in their history.`)).toBeVisible();
});

test('in progress: chip, Watch live, Take back greyed; a take back that races a start is refused plainly', async ({ page }) => {
  const a = await setup('Anika');
  await signInAsCoach(page);
  await shareFromLibrary(page, a.name, a.last, [a.full], 'Share');
  await expect(page.getByText(`Shared ${a.name} with 1 client.`)).toBeVisible();
  const item = await itemOf(a.client);

  // The page is open and shows nothing going; the client starts it, then the coach takes it back: the server refuses.
  const box = await boxOf(page, a.client);
  await box.getByRole('button', { name: `Options for ${a.name}`, exact: true }).click();
  await page.getByRole('menuitem', { name: 'Take back', exact: true }).click();
  const confirm = page.getByRole('alertdialog', { name: `Take back ${a.name}?` });
  const logId = await seedListSession(a.client, item.id, a.name, 'in_progress', new Date().toISOString());
  await confirm.getByRole('button', { name: 'Take back', exact: true }).click();
  await expect(page.getByText(/The client is doing this workout now/)).toBeVisible();
  const kept = await admin.from('workouts').select('taken_back_at').eq('id', item.id).single();
  expect(kept.data!.taken_back_at).toBeNull();

  // After a reload: the live row.
  const live = await boxOf(page, a.client);
  const row = live.getByTestId('without-a-day-row').filter({ hasText: a.name });
  await expect(row.getByText('In progress', { exact: true })).toBeVisible();
  await expect(row).toContainText(/1 exercise · Started \d{1,2}:\d{2} today/);
  await expect(row.getByRole('link', { name: `Watch live: ${a.name}` })).toHaveAttribute('href', `/clients/${a.client}/logs/${logId}`);
  await row.getByRole('button', { name: `Options for ${a.name}`, exact: true }).click();
  const take = page.getByRole('menuitem', { name: /^Take back/ });
  await expect(take).toHaveAttribute('aria-disabled', 'true');
  await expect(take).toContainText('When Anika has finished');
  // One line: the menu is as wide as its longest words.
  expect((await take.getByText('When Anika has finished').boundingBox())!.height).toBeLessThanOrEqual(20);
  await expect(page.getByRole('menuitem', { name: 'Watch live', exact: true })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Edit', exact: true })).toHaveCount(0);
  await expect(page.getByRole('menuitem', { name: 'Give it a day', exact: true })).toHaveCount(0);
  await take.click({ force: true });
  await expect(page.getByRole('alertdialog')).toHaveCount(0);

  // Watching it, the coach can take it over (the client's phone died), and then logs it in place.
  await page.goto(`/clients/${a.client}/logs/${logId}`);
  await page.getByRole('button', { name: 'Take over', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Finish session' })).toBeVisible({ timeout: 20_000 });
  const taken = await admin.from('workout_logs').select('logged_by, any_time_workout_id, status').eq('id', logId).single();
  expect(taken.data).toMatchObject({ any_time_workout_id: item.id, status: 'in_progress' });
  expect(taken.data!.logged_by).not.toBe(a.client);
});

test('Give it a day again after a lost answer plans it once', async ({ page }) => {
  const a = await setup('Anika');
  await signInAsCoach(page);
  await shareFromLibrary(page, a.name, a.last, [a.full], 'Share');
  await expect(page.getByText(`Shared ${a.name} with 1 client.`)).toBeVisible();
  const item = await itemOf(a.client);
  const box = await boxOf(page, a.client);
  const give = async () => {
    await box.getByRole('button', { name: `Options for ${a.name}`, exact: true }).click();
    await page.getByRole('menuitem', { name: 'Give it a day', exact: true }).click();
    await page.getByRole('dialog', { name: `Give ${a.name} a day` }).getByRole('button', { name: /^Plan for / }).click();
  };
  const copies = async () => (await admin.from('workouts').select('id').eq('from_any_time_id', item.id)).data!.length;

  // The save reaches the server, but its answer (and the check whether it landed) never comes back.
  let lost = 0;
  await page.route('**/*', async (route) => {
    if (route.request().method() !== 'POST' || !route.request().headers()['next-action']) return route.fallback();
    if (lost++ === 0) await route.fetch();
    return route.abort();
  });
  await give();
  await expect.poll(copies).toBe(1);
  await expect.poll(() => lost).toBeGreaterThanOrEqual(2);
  await page.unroute('**/*');

  await give();
  await expect(page.getByText(new RegExp(`^Planned ${a.name} for `))).toBeVisible();
  expect(await copies()).toBe(1);
});

test('Edit, Copy, Save to Library and Log session work on a workout without a day', async ({ page }) => {
  // A long one: about twenty page loads and waits of one to three seconds each (30 s was not enough on GitHub).
  test.slow();
  const a = await setup('Anika');
  await signInAsCoach(page);
  await shareFromLibrary(page, a.name, a.last, [a.full], 'Share');
  await expect(page.getByText(`Shared ${a.name} with 1 client.`)).toBeVisible();
  const item = await itemOf(a.client);
  let box = await boxOf(page, a.client);
  const menu = (b: Locator) => b.getByRole('button', { name: `Options for ${a.name}`, exact: true });

  // Save to Library (its name is taken, so it asks for another).
  await menu(box).click();
  await page.getByRole('menuitem', { name: 'Save to Library', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Save to Library' })).toBeVisible();
  await page.keyboard.press('Escape');

  // Copy: onto a day for this client; the item is not changed.
  box = await boxOf(page, a.client);
  await menu(box).click();
  await page.getByRole('menuitem', { name: 'Copy', exact: true }).click();
  const copy = page.getByRole('dialog', { name: `Copy ${a.name} to…` });
  await expect(copy).toBeVisible();
  await copy.getByRole('button', { name: 'Copy', exact: true }).click();
  await expect(page.getByText(`Copied ${a.name} to 1 client.`)).toBeVisible();
  const copies = await admin.from('workouts').select('id, any_time, scheduled_on').eq('client_id', a.client).neq('id', item.id);
  expect(copies.data).toHaveLength(1);
  expect(copies.data![0]!.any_time).toBe(false);
  expect(copies.data![0]!.scheduled_on).not.toBeNull();

  // Edit and Log session open the item's own pages.
  box = await boxOf(page, a.client);
  await menu(box).click();
  await expect(page.getByRole('menuitem', { name: 'Edit', exact: true })).toHaveAttribute('href', `/clients/${a.client}/workouts/${item.id}`);
  await expect(page.getByRole('menuitem', { name: 'Log session', exact: true })).toHaveAttribute('href', `/clients/${a.client}/log/${item.id}`);
  await page.keyboard.press('Escape');
  await page.goto(`/clients/${a.client}/workouts/${item.id}`);
  await expect(page.getByText(/“Any time” workout\./)).toBeVisible({ timeout: 20_000 });
  await expect(page.locator(`input[value="${a.name}"]`).first()).toBeVisible();
  expect(await page.getByText(/not found|something went wrong/i).count()).toBe(0);
  box = await boxOf(page, a.client);
  await menu(box).click();
  await page.getByRole('menuitem', { name: 'Log session', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/clients/${a.client}/log/${item.id}`));
  await expect(page.getByRole('button', { name: /Start session/ })).toBeVisible({ timeout: 20_000 });
});
