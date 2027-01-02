import { expect, test, type Page } from '@playwright/test';
import { formatPlainLongDay } from '@caltracker/shared';
import { demoWorkspace, freshClient } from './assign-helpers';
import { COACH_EMAIL, dateField, dayTile, moveButton, openDay, seedLog, seedSectionedWorkout, serviceClient, signInAsCoach } from './helpers';

// The client page's Training tab on an iPad (owner feedback, 4 Dec): the Personal bests card shows the 3 newest with
// "Show all N", its dates are never cut off; a busy day's tile keeps to one mark with the number of workouts, and
// the selected day lists them all. Each test seeds its own client and removes it afterwards.
const admin = serviceClient();
const unique = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;
const users: string[] = [];
const workouts: string[] = [];
const logs: string[] = [];
let workspaceId: string;

const IPAD = { width: 820, height: 1180 };
const IPAD_WIDE = { width: 1180, height: 820 };
const PHONE = { width: 390, height: 844 };

test.beforeAll(async () => {
  workspaceId = await demoWorkspace(admin);
});
test.afterAll(async () => {
  if (logs.length) await admin.from('workout_logs').delete().in('id', logs);
  if (workouts.length) await admin.from('workouts').delete().in('id', workouts);
  // Records, stats and anything left go with the client.
  for (const id of users) await admin.auth.admin.deleteUser(id);
});

const MS_DAY = 86_400_000;
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * MS_DAY).toISOString().slice(0, 10);
const browserToday = (page: Page) => page.evaluate(() => new Intl.DateTimeFormat('en-CA').format(new Date()));

async function newClient(last: string): Promise<string> {
  const id = await freshClient(admin, workspaceId, 'Pia', `${last}${unique()}`);
  users.push(id);
  return id;
}

async function seedWorkout(clientId: string, name: string, date: string): Promise<string> {
  const id = await seedSectionedWorkout(admin, { workspaceId, clientId, name, scheduledOn: date, sections: [], blocks: [{ exercises: ['Barbell Squat'] }] });
  workouts.push(id);
  return id;
}

test('Personal bests: the 3 newest first, "Show all N" by keyboard, and dates that fit on an iPad', async ({ page }) => {
  const clientId = await newClient('Bests');
  const logId = await seedLog(admin, { workspaceId, clientId, name: `PB ${unique()}`, startedAt: new Date(Date.now() - 7_200_000).toISOString(), finishedAt: new Date(Date.now() - 3_600_000).toISOString() });
  logs.push(logId);
  // 11 exercises, each best a few days older than the one before; the names (alphabetical) don't follow the dates.
  const exs = await admin.from('exercises').select('id, name').is('workspace_id', null).order('name', { ascending: false }).limit(11);
  if (exs.error) throw exs.error;
  // The oldest is from over a year ago: its date keeps the year ("5 Oct 2025").
  const at = (i: number) => new Date(Date.now() - (i === 10 ? 400 : i * 3 + 1) * MS_DAY).toISOString();
  const rows = exs.data.flatMap((e, i) => [
    // Three-figure weights × two-figure reps: the widest the Best column gets (as "135 lb × 10").
    { client_id: clientId, workspace_id: workspaceId, exercise_id: e.id, kind: 'heaviest', value_kg: 120 + i, reps: 10, log_id: logId, achieved_at: at(i) },
    { client_id: clientId, workspace_id: workspaceId, exercise_id: e.id, kind: 'e1rm', value_kg: 160 + i, reps: 10, log_id: logId, achieved_at: at(i) },
  ]);
  const pr = await admin.from('personal_records').insert(rows);
  if (pr.error) throw pr.error;
  const newest = exs.data.slice(0, 3).map((e) => e.name);

  await page.setViewportSize(IPAD);
  await signInAsCoach(page);
  await page.goto(`/clients/${clientId}/training`);
  const table = page.getByRole('table', { name: 'Personal bests' });
  const bodyRows = table.locator('tbody tr');
  await expect(bodyRows).toHaveCount(3);
  await expect(table.locator('tbody th')).toHaveText(newest);

  // Every date shows in full: the table fits its card (nothing to scroll sideways), each date stays on one line.
  const region = page.getByRole('region', { name: 'Personal bests, scrolls sideways' });
  expect(await region.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  for (const cell of await table.locator('tbody td:last-child').all()) {
    // The day and month are joined by a no-break space.
    await expect(cell).toHaveText(/^\d{1,2}\u00a0[A-Z][a-z]{2}( \d{4})?$/);
    // Not cut off, and on one line (an inline element has one box per line). Early in a year the newest bests are last
    // year's: their year may sit under the day and month, which stay together (the no-break space above).
    expect(
      await cell.evaluate((el) => {
        const time = el.querySelector('time')!;
        const lines = / \d{4}$/.test(time.textContent ?? '') ? 2 : 1;
        return el.scrollWidth <= el.clientWidth && time.getClientRects().length <= lines;
      }),
    ).toBe(true);
  }
  const fits = () => region.evaluate((el) => el.scrollWidth - el.clientWidth);

  const toggle = page.getByRole('button', { name: 'Show all 11' });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(bodyRows).toHaveCount(11);
  // All of them still fit, the year-old one too (its year may sit under the day and month).
  expect(await fits()).toBeLessThanOrEqual(1);
  await expect(table.locator('tbody td:last-child').last()).toHaveText(/^\d{1,2}\u00a0[A-Z][a-z]{2} \d{4}$/);
  const less = page.getByRole('button', { name: 'Show less' });
  await expect(less).toHaveAttribute('aria-expanded', 'true');
  // Focus stays on the same button, now "Show less".
  await expect(less).toBeFocused();
  await page.keyboard.press('Space');
  await expect(bodyRows).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'Show all 11' })).toBeFocused();
});

test('a busy day keeps to one mark with the number; the selected day lists every workout with its state', async ({ page }) => {
  const clientId = await newClient('Busy');
  await page.setViewportSize(IPAD_WIDE);
  await signInAsCoach(page);
  await page.goto('/clients');
  const today = await browserToday(page);
  const tag = unique();
  const knee = `Knee strengthening ${tag}`;
  const corrective = `Corrective ${tag}`;
  const mobility = `Mobility ${tag}`;
  const kneeId = await seedWorkout(clientId, knee, today);
  logs.push(await seedLog(admin, { workspaceId, clientId, name: knee, plannedWorkoutId: kneeId, startedAt: new Date(Date.now() - 3_600_000).toISOString(), finishedAt: new Date().toISOString() }));
  await seedWorkout(clientId, corrective, today);
  const mobilityId = await seedWorkout(clientId, mobility, today);

  const day = page.locator(`[data-selected-day="${today}"]`);
  const listsAll = async () => {
    await expect(dayTile(page, today)).toHaveAccessibleName(/, 3 workouts$/);
    await expect(dayTile(page, today).locator('[data-mark]')).toHaveText('3');
    await expect(day.getByRole('listitem')).toHaveCount(3);
    for (const name of [knee, corrective, mobility]) await expect(day.getByRole('listitem').filter({ hasText: name })).toBeVisible();
    await expect(day.getByRole('link', { name: `View: ${knee}`, exact: true })).toBeVisible();
    await expect(day.getByRole('link', { name: `Open: ${corrective}`, exact: true })).toBeVisible();
    await expect(day.getByRole('button', { name: /^Add workout to / })).toBeVisible();
  };
  await page.goto(`/clients/${clientId}/training?view=1w&from=${today}`);
  await listsAll();

  // Open goes to the workout; Back comes back to the week and the day.
  await day.getByRole('link', { name: `Open: ${mobility}`, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/clients/${clientId}/workouts/${mobilityId}`));
  await page.goBack();
  await expect(page).toHaveURL(/view=1w/);
  await listsAll();

  // The month view and a phone say the same.
  await page.goto(`/clients/${clientId}/training?view=month`);
  await openDay(page, today);
  await listsAll();
  await page.setViewportSize(PHONE);
  await page.goto(`/clients/${clientId}/training?view=1w&from=${today}`);
  await listsAll();
});

test('a workout dropped by keyboard onto a busy day leaves focus on that day, which now lists both', async ({ page }) => {
  const clientId = await newClient('KeyDrop');
  await page.setViewportSize(IPAD_WIDE);
  await signInAsCoach(page);
  const today = await browserToday(page);
  // Both days in next week's row of the 2-week view (always shown, always in the future), side by side.
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay() || 7;
  const nextMonday = addDays(today, 8 - weekday);
  const target = addDays(nextMonday, 1);
  const from = addDays(nextMonday, 3);
  const tag = unique();
  const staying = `Staying ${tag}`;
  const moving = `Moving ${tag}`;
  await seedWorkout(clientId, staying, target);
  const movingId = await seedWorkout(clientId, moving, from);

  await page.goto(`/clients/${clientId}/training?view=2w&from=${today}`);
  const handle = (await openDay(page, from)).getByRole('button', { name: moving, exact: true });
  await handle.focus();
  await page.keyboard.press('Space');
  // Arrow left (the first one lands on its own day) until dnd-kit says the workout is over the target day, then drop it.
  const live = page.locator('[id^="DndLiveRegion"]');
  const over = `is over ${formatPlainLongDay(target)}`;
  await expect(live).toContainText('Picked up');
  // dnd-kit starts listening for arrows, and measures the days, a moment after it says "Picked up", so the first arrow
  // can get lost. Pressing it again is safe: until the workout is over a day, every arrow lands on its own day.
  await expect(async () => {
    if ((await live.textContent())?.includes('Picked up')) await page.keyboard.press('ArrowLeft');
    await expect(live).toContainText('is over', { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  // One press at a time: on a slow page the words come later than the next press, and the loop ran past the target day.
  for (let i = 0; i < 20; i++) {
    const said = (await live.textContent()) ?? '';
    if (said.includes(over)) break;
    await page.keyboard.press('ArrowLeft');
    await expect(live, 'the next day is announced').not.toHaveText(said);
  }
  await expect(live).toContainText(over);
  await page.keyboard.press('Space');

  await expect(dayTile(page, target)).toBeFocused();
  await expect(dayTile(page, target)).toHaveAccessibleName(/, 2 workouts$/);
  await page.keyboard.press('Enter');
  const busy = page.locator(`[data-selected-day="${target}"]`);
  for (const name of [staying, moving]) await expect(busy.getByRole('listitem').filter({ hasText: name })).toBeVisible();
  await expect.poll(async () => (await admin.from('workouts').select('scheduled_on').eq('id', movingId).single()).data?.scheduled_on).toBe(target);
});

test('a busy day\'s workouts are managed from the selected day: moved, deleted and logged', async ({ page }) => {
  // Three round trips through dialogs and the session page: more than the default 30 s on a busy runner.
  test.slow();
  const clientId = await newClient('Manage');
  const coach = (await admin.auth.admin.listUsers({ perPage: 1000 })).data.users.find((u) => u.email === COACH_EMAIL)!;
  await page.setViewportSize(IPAD_WIDE);
  await signInAsCoach(page);
  const today = await browserToday(page);
  const later = addDays(today, 2);
  const tag = unique();
  const lead = `Lead ${tag}`;
  const moving = `Moving ${tag}`;
  const deleting = `Deleting ${tag}`;
  const logging = `Logging ${tag}`;
  await seedWorkout(clientId, lead, today);
  const movingId = await seedWorkout(clientId, moving, today);
  const deletingId = await seedWorkout(clientId, deleting, today);
  const loggingId = await seedWorkout(clientId, logging, today);

  // Two weeks on screen, so the day the workout moves to (two days on) is always shown.
  await page.goto(`/clients/${clientId}/training?view=2w&from=${today}`);
  const day = await openDay(page, today);
  const options = async (name: string, item: string) => {
    await day.getByRole('button', { name: `Options for ${name}`, exact: true }).click();
    await day.getByRole('menuitem', { name: item }).click();
  };
  // Its own ⋯ has gone with it: focus goes to the first ⋯ still on the day.
  const firstOptions = day.getByRole('button', { name: `Options for ${lead}`, exact: true });

  await options(moving, 'Move to…');
  const move = page.getByRole('dialog', { name: `Move ${moving}` });
  await expect(move).toBeVisible();
  await (await dateField(move)).fill(later);
  await moveButton(move).click();
  await expect(move).toBeHidden();
  await expect.poll(async () => (await admin.from('workouts').select('scheduled_on').eq('id', movingId).single()).data?.scheduled_on).toBe(later);
  await expect(day.getByRole('listitem')).toHaveCount(3);
  await expect(firstOptions).toBeFocused();
  await expect(dayTile(page, later)).toHaveAccessibleName(/, Planned$/);

  await options(deleting, 'Delete');
  const confirm = page.getByRole('alertdialog', { name: `Delete ${deleting}?` });
  await confirm.getByRole('button', { name: 'Delete workout' }).click();
  await expect(confirm).toBeHidden();
  await expect.poll(async () => (await admin.from('workouts').select('id').eq('id', deletingId).maybeSingle()).data).toBeNull();
  await expect(day.getByRole('listitem')).toHaveCount(2);
  await expect(firstOptions).toBeFocused();

  // Log session: a link, straight to the session page.
  await options(logging, 'Log session');
  await expect(page).toHaveURL(new RegExp(`/clients/${clientId}/log/${loggingId}$`));
  await page.getByRole('button', { name: 'Start session' }).click();
  await expect
    .poll(async () => (await admin.from('workout_logs').select('logged_by, status').eq('workout_id', loggingId).maybeSingle()).data)
    .toEqual({ logged_by: coach.id, status: 'in_progress' });
});
