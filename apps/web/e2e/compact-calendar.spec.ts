import { devices, expect, test, type Locator, type Page } from '@playwright/test';
import { addDays, browserToday, demoWorkspace, freshClient, seedLibraryWorkout, unique } from './assign-helpers';
import { seedLog, serviceClient, signInAsCoach } from './helpers';

// Client › Training, compact calendar (mockup client-calendar, PO 2026-11-28). On a phone the tab opens with a date
// bar ("Show calendar") over two cards, Last workout (done or missed, View) and Next workout (Open, the one copper
// button); tapping the bar shows the calendar and hides the cards, and the phone remembers it. iPads and computers
// show the cards above the always-open calendar. Each test makes its own client.

const admin = serviceClient();
const created: string[] = [];
const libraryIds: string[] = [];
let workspaceId: string;

test.beforeAll(async () => {
  workspaceId = await demoWorkspace(admin);
});

test.afterAll(async () => {
  if (created.length === 0) return;
  await admin.from('workout_logs').delete().in('client_id', created);
  await admin.from('workouts').delete().in('client_id', created);
  if (libraryIds.length) await admin.from('workouts').delete().in('id', libraryIds);
  for (const id of created) await admin.auth.admin.deleteUser(id);
});

// eslint-disable-next-line @typescript-eslint/no-unused-vars
const { defaultBrowserType, ...iphone13 } = devices['iPhone 13'];

async function newClient(first: string): Promise<{ id: string; firstName: string }> {
  const id = await freshClient(admin, workspaceId, first, `Compact${unique().slice(-6)}`);
  created.push(id);
  return { id, firstName: first };
}

async function plan(clientId: string, date: string, name: string): Promise<string> {
  const r = await admin.from('workouts').insert({ workspace_id: workspaceId, client_id: clientId, scheduled_on: date, name }).select('id').single();
  if (r.error) throw r.error;
  return r.data.id;
}

async function done(clientId: string, date: string, name: string): Promise<{ workoutId: string; logId: string }> {
  const workoutId = await plan(clientId, date, name);
  const logId = await seedLog(admin, { workspaceId, clientId, name, plannedWorkoutId: workoutId, startedAt: `${date}T09:00:00Z`, loggedBy: clientId });
  return { workoutId, logId };
}

const card = (page: Page, heading: 'Last workout' | 'Next workout') =>
  page.getByRole('region', { name: 'Last and next workout' }).locator('div').filter({ has: page.getByRole('heading', { name: heading }) });
const bar = (page: Page) => page.getByRole('button', { name: /(Show|Hide) calendar$/ });
const cards = (page: Page) => page.getByRole('region', { name: 'Last and next workout' });
const viewSwitch = (page: Page) => page.getByRole('navigation', { name: 'Calendar view' });
const addWorkout = (page: Page) => page.getByRole('button', { name: '+ Add workout', exact: true });
const background = (l: Locator) => l.evaluate((el) => getComputedStyle(el).backgroundColor);

/** Taps the bar until it has taken (a tap before the page is ready does nothing). */
async function tapBar(page: Page, expanded: 'true' | 'false') {
  await expect(async () => {
    if ((await bar(page).getAttribute('aria-expanded')) !== expanded) await bar(page).click();
    await expect(bar(page)).toHaveAttribute('aria-expanded', expanded, { timeout: 1000 });
  }).toPass();
}

test.describe('phone', () => {
  test.use({ ...iphone13, viewport: { width: 390, height: 844 } });

  test('opens compact; the bar shows and hides the calendar; the phone remembers it after a reload', async ({ page }) => {
    test.slow();
    await signInAsCoach(page);
    const today = await browserToday(page);
    const client = await newClient('Maya');
    const tag = unique();
    const last = await done(client.id, addDays(today, -5), `Pull ${tag}`);
    const nextId = await plan(client.id, addDays(today, 3), `Push ${tag}`);
    await page.goto(`/clients/${client.id}/training`);

    // Compact: the bar, the two cards, no calendar.
    await expect(bar(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(bar(page)).toHaveText(/Today.*Show calendar/);
    await expect(viewSwitch(page)).toBeHidden();
    const lastCard = cards(page).locator('div').filter({ has: page.getByRole('heading', { name: 'Last workout' }) });
    await expect(lastCard).toContainText(`Pull ${tag}`);
    await expect(lastCard).toContainText('✓ Done');
    await expect(cards(page).getByRole('link', { name: `View Pull ${tag}` })).toHaveAttribute('href', `/clients/${client.id}/logs/${last.logId}`);
    const open = cards(page).getByRole('link', { name: `View Push ${tag}` });
    await expect(open).toHaveAttribute('href', `/clients/${client.id}/workouts/${nextId}`);
    // View is the one copper button on a later day (no Log yet, #45); + Add workout is an outline beside it.
    const copper = await background(open);
    expect(await background(addWorkout(page))).not.toBe(copper);
    for (const target of [bar(page), open, cards(page).getByRole('link', { name: `View Pull ${tag}` })]) {
      expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    const { scrollWidth, innerWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }));
    expect(scrollWidth).toBeLessThanOrEqual(innerWidth);

    // Tap anywhere on the bar: the calendar as before, the cards hidden, + Add workout copper again.
    await tapBar(page, 'true');
    await expect(bar(page)).toHaveText(/Hide calendar/);
    await expect(viewSwitch(page)).toBeVisible();
    await expect(page.locator(`[data-date="${today}"]`)).toBeVisible();
    await expect(cards(page)).toBeHidden();
    expect(await background(addWorkout(page))).toBe(copper);

    // Remembered: still open after a reload.
    await page.reload();
    await expect(bar(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(viewSwitch(page)).toBeVisible();

    // Hide calendar closes it, and a reload stays closed (a calendar link with days in the address still opens it).
    await tapBar(page, 'false');
    await expect(viewSwitch(page)).toBeHidden();
    await expect(cards(page)).toBeVisible();
    await page.reload();
    await expect(bar(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(viewSwitch(page)).toBeHidden();
    await page.goto(`/clients/${client.id}/training?view=1w&from=${today}`);
    await expect(viewSwitch(page)).toBeVisible();
  });

  test('a missed workout counts as the last one; a workout today is next, tagged Today', async ({ page }) => {
    await signInAsCoach(page);
    const today = await browserToday(page);
    const client = await newClient('Mona');
    const tag = unique();
    await plan(client.id, addDays(today, -2), `Legs ${tag}`);
    await plan(client.id, today, `Core ${tag}`);
    await page.goto(`/clients/${client.id}/training`);
    const lastCard = cards(page).locator('div').filter({ has: page.getByRole('heading', { name: 'Last workout' }) });
    const nextCard = cards(page).locator('div').filter({ has: page.getByRole('heading', { name: 'Next workout' }) });
    await expect(lastCard).toContainText(`Legs ${tag}`);
    await expect(lastCard).toContainText('Missed');
    await expect(nextCard).toContainText(`Core ${tag}`);
    await expect(nextCard).toContainText('Today');
  });

  test('Open, then the workout page\'s back link: the phone is still compact (a bare ?from= never opens it)', async ({ page }) => {
    await signInAsCoach(page);
    const today = await browserToday(page);
    const client = await newClient('Olga');
    const tag = unique();
    const nextId = await plan(client.id, addDays(today, 1), `Arms ${tag}`);
    await page.goto(`/clients/${client.id}/training`);
    await expect(bar(page)).toHaveAttribute('aria-expanded', 'false');
    await cards(page).getByRole('link', { name: `View Arms ${tag}` }).click();
    await expect(page).toHaveURL(new RegExp(`/clients/${client.id}/workouts/${nextId}$`));
    await page.getByRole('link', { name: /'s calendar$/ }).click();
    // (A link to ?from=<its day>, or a step back in history: either way the phone stays as the coach left it.)
    await expect(page).toHaveURL(new RegExp(`/clients/${client.id}/training`));
    await expect(bar(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(viewSwitch(page)).toBeHidden();
    await expect(cards(page)).toBeVisible();
  });

  test('adding the first workout on a phone keeps the calendar open; it folds only when the bar is tapped', async ({ page }) => {
    test.slow();
    await signInAsCoach(page);
    const client = await newClient('Fay');
    const name = `First ${unique()}`;
    libraryIds.push(await seedLibraryWorkout(admin, workspaceId, name));
    await page.goto(`/clients/${client.id}/training`);
    await expect(viewSwitch(page)).toBeVisible();
    await expect(bar(page)).toHaveCount(0);
    await addWorkout(page).click();
    const dialog = page.getByRole('dialog', { name: 'Add a workout' });
    await dialog.getByLabel('Search workouts').fill(name);
    await dialog.getByRole('button', { name, exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText(`Added ${name} to`)).toBeVisible();
    // Still the calendar the coach was working in, with the bar now above it.
    await expect(bar(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(viewSwitch(page)).toBeVisible();
    await expect(cards(page)).toBeHidden();
    await tapBar(page, 'false');
    await expect(card(page, 'Next workout')).toContainText(name);
  });

  test('a workout done today is the last one; a workout the client logged themselves counts too', async ({ page }) => {
    await signInAsCoach(page);
    const today = await browserToday(page);
    const tag = unique();
    const doneToday = await newClient('Dora');
    await plan(doneToday.id, addDays(today, -3), `Earlier ${tag}`);
    await done(doneToday.id, today, `Today done ${tag}`);
    await page.goto(`/clients/${doneToday.id}/training`);
    await expect(card(page, 'Last workout')).toContainText(`Today done ${tag}`);
    await expect(card(page, 'Last workout')).toContainText('✓ Done');
    await expect(card(page, 'Next workout')).toContainText('Nothing planned');

    // The client's own workout, finished yesterday, beats a missed planned one from three days ago.
    const own = await newClient('Owen');
    await plan(own.id, addDays(today, -3), `Missed ${tag}`);
    const logId = await seedLog(admin, { workspaceId, clientId: own.id, name: `Own run ${tag}`, startedAt: `${addDays(today, -1)}T12:00:00Z`, finishedAt: `${addDays(today, -1)}T12:40:00Z`, loggedBy: own.id });
    await page.goto(`/clients/${own.id}/training`);
    await expect(card(page, 'Last workout')).toContainText(`Own run ${tag}`);
    await expect(card(page, 'Last workout')).toContainText('Added by client');
    await expect(card(page, 'Last workout')).toContainText('40 min');
    await expect(cards(page).getByRole('link', { name: `View Own run ${tag}` })).toHaveAttribute('href', `/clients/${own.id}/logs/${logId}`);
  });

  test('empty states: None yet, Nothing planned (+ Add workout copper), and no workouts at all shows the calendar', async ({ page }) => {
    test.slow();
    await signInAsCoach(page);
    const today = await browserToday(page);
    const tag = unique();

    // Only planned workouts: no history yet.
    const planned = await newClient('Nina');
    await plan(planned.id, addDays(today, 2), `Plan ${tag}`);
    await page.goto(`/clients/${planned.id}/training`);
    await expect(cards(page)).toContainText('None yet');
    await expect(cards(page).getByRole('link', { name: `View Plan ${tag}` })).toBeVisible();

    // Only history: nothing planned, and + Add workout is the copper button.
    const history = await newClient('Hana');
    await done(history.id, addDays(today, -3), `Old ${tag}`);
    await page.goto(`/clients/${history.id}/training`);
    await expect(cards(page)).toContainText('Nothing planned');
    await expect(cards(page).getByRole('link', { name: /^Log / })).toHaveCount(0);
    const assign = page.getByRole('button', { name: 'Assign program', exact: true });
    expect(await background(addWorkout(page))).not.toBe(await background(assign));

    // No workouts at all: today's empty screen and the calendar, no bar and no cards.
    const none = await newClient('Zoe');
    await page.goto(`/clients/${none.id}/training`);
    await expect(page.getByRole('heading', { name: `Nothing on ${none.firstName}'s calendar yet` })).toBeVisible();
    await expect(viewSwitch(page)).toBeVisible();
    await expect(bar(page)).toHaveCount(0);
    await expect(cards(page)).toHaveCount(0);
  });
});

test.describe('iPad', () => {
  test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true });

  test('the two cards sit above the always-open calendar, with no date bar', async ({ page }) => {
    await signInAsCoach(page);
    const today = await browserToday(page);
    const client = await newClient('Ida');
    const tag = unique();
    await done(client.id, addDays(today, -1), `Back ${tag}`);
    await plan(client.id, addDays(today, 1), `Chest ${tag}`);
    await page.goto(`/clients/${client.id}/training`);
    await expect(bar(page)).toBeHidden();
    await expect(cards(page)).toBeVisible();
    await expect(viewSwitch(page)).toBeVisible();
    expect((await cards(page).boundingBox())!.y).toBeLessThan((await viewSwitch(page).boundingBox())!.y);
    // View is the copper button on a later day (no Log yet); + Add workout is an outline.
    const open = cards(page).getByRole('link', { name: `View Chest ${tag}` });
    expect(await background(addWorkout(page))).not.toBe(await background(open));
  });
});
