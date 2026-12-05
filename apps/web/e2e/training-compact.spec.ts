import { expect, test, type Page } from '@playwright/test';
import { formatPlainLongDay } from '@caltracker/shared';
import { demoWorkspace, freshClient } from './assign-helpers';
import { COACH_EMAIL, dateField, moveButton, seedLog, seedSectionedWorkout, serviceClient, showPhoneCalendar, signInAsCoach } from './helpers';

// The client page's Training tab on an iPad (owner feedback, 4 Dec): the Personal bests card shows the 3 newest with
// "Show all N", its dates are never cut off; a busy day in the week views keeps its column short, folding the other
// workouts into "+N more", which opens the day's details. Each test seeds its own client and removes it afterwards.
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
    // Not cut off, and on one line (an inline element has one box per line).
    expect(await cell.evaluate((el) => el.scrollWidth <= el.clientWidth && el.querySelector('time')!.getClientRects().length === 1)).toBe(true);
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

test('a busy day folds into "+N more" in the week views; it opens the day with every workout', async ({ page }) => {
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
  const quiet = `Quiet day ${tag}`;
  await seedWorkout(clientId, quiet, addDays(today, 1));

  await page.goto(`/clients/${clientId}/training?view=1w&from=${today}`);
  const day = page.locator(`[data-date="${today}"]`);
  // The card shown is the first that still needs doing, not the done one that comes first in the schedule.
  await expect(day.getByRole('listitem').filter({ hasText: corrective })).toBeVisible();
  await expect(day.getByRole('listitem').filter({ hasText: knee })).toBeHidden();
  await expect(day.getByRole('listitem').filter({ hasText: mobility })).toBeHidden();
  const more = day.getByRole('button', { name: /^\+2 more \(1 to do, 1 done\): show all 3 workouts on / });
  await expect(more).toBeVisible();
  await expect(more).toContainText('1 to do');
  await expect(more).toContainText('1 done');
  // The "+" stays on the day.
  await expect(day.getByRole('button', { name: /^Add workout to / })).toBeAttached();
  // The busy day's column is no taller than one card's day: the week row stays compact.
  const height = async (date: string) => (await page.locator(`[data-date="${date}"]`).boundingBox())!.height;
  expect(await height(today)).toBeLessThan(420);

  // Open it from the keyboard: every workout, each with its state; Esc closes it and focus comes back.
  await more.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: formatPlainLongDay(today) });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('listitem')).toHaveCount(3);
  await expect(dialog.getByRole('listitem').filter({ hasText: knee }).getByRole('link', { name: `Done: view the ${knee} log` })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(more).toBeFocused();

  // A card's name in the details opens the workout; Back comes back to the week.
  await more.click();
  await dialog.getByRole('link', { name: mobility }).click();
  await expect(page).toHaveURL(new RegExp(`/clients/${clientId}/workouts/${mobilityId}`));
  await page.goBack();
  await expect(page).toHaveURL(/view=1w/);
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.locator(`[data-date="${today}"]`).getByRole('button', { name: /^\+2 more/ })).toBeVisible();

  // The month view folds the same way.
  await page.goto(`/clients/${clientId}/training?view=month`);
  const monthDay = page.locator(`[data-date="${today}"]`);
  await expect(monthDay.getByText(corrective)).toBeVisible();
  await expect(monthDay.getByText(knee)).toBeHidden();
  await expect(monthDay.getByRole('button', { name: /^\+2 more/ })).toBeVisible();

  // A phone's list of days has room for them all: nothing folds.
  await page.setViewportSize(PHONE);
  await page.goto(`/clients/${clientId}/training?view=1w&from=${today}`);
  await showPhoneCalendar(page);
  const phoneDay = page.locator(`[data-date="${today}"]`);
  for (const name of [knee, corrective, mobility]) await expect(phoneDay.getByRole('listitem').filter({ hasText: name })).toBeVisible();
  await expect(phoneDay.getByRole('button', { name: /^\+2 more/ })).toBeHidden();
});

test('a card dropped by keyboard onto a busy day, where it folds, leaves focus on that day\'s "+N more"', async ({ page }) => {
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
  // Seeded first, so it stays the day's first card; the moved one folds behind "+1 more".
  const staying = `Staying ${tag}`;
  const moving = `Moving ${tag}`;
  await seedWorkout(clientId, staying, target);
  const movingId = await seedWorkout(clientId, moving, from);

  await page.goto(`/clients/${clientId}/training?view=2w&from=${today}`);
  const handle = page.locator(`[data-date="${from}"]`).getByRole('button', { name: moving, exact: true });
  await handle.focus();
  await page.keyboard.press('Space');
  // Arrow left until dnd-kit says the card is over the target day, then drop it.
  const live = page.locator('[id^="DndLiveRegion"]');
  const over = `is over ${formatPlainLongDay(target)}`;
  for (let i = 0; i < 20 && !(await live.textContent())?.includes(over); i++) await page.keyboard.press('ArrowLeft');
  await expect(live).toContainText(over);
  await page.keyboard.press('Space');

  const busy = page.locator(`[data-date="${target}"]`);
  await expect(busy.getByRole('listitem').filter({ hasText: staying })).toBeVisible();
  await expect(busy.getByRole('listitem').filter({ hasText: moving })).toBeHidden();
  await expect(busy.getByRole('button', { name: /^\+1 more/ })).toBeFocused();
  await expect.poll(async () => (await admin.from('workouts').select('scheduled_on').eq('id', movingId).single()).data?.scheduled_on).toBe(target);
});

test('a folded workout is managed from the day\'s pop-up: moved, deleted and logged, each dialog in the pop-up\'s place', async ({ page }) => {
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
  const day = page.locator(`[data-date="${today}"]`);
  const details = page.getByRole('dialog', { name: formatPlainLongDay(today) });
  const openDetails = async (more: number) => {
    await day.getByRole('button', { name: new RegExp(`^\\+${more} more`) }).click();
    await expect(details).toBeVisible();
  };
  const options = async (name: string, item: string) => {
    await details.getByRole('button', { name: `Options for ${name}`, exact: true }).click();
    await details.getByRole('menuitem', { name: item }).click();
  };

  // Move: the pop-up closes and the Move dialog opens in its place; focus lands on the moved card.
  await openDetails(3);
  await options(moving, 'Move to…');
  const move = page.getByRole('dialog', { name: `Move ${moving}` });
  await expect(move).toBeVisible();
  await expect(details).toBeHidden();
  await (await dateField(move)).fill(later);
  await moveButton(move).click();
  await expect(move).toBeHidden();
  await expect.poll(async () => (await admin.from('workouts').select('scheduled_on').eq('id', movingId).single()).data?.scheduled_on).toBe(later);
  await expect(page.locator(`[data-date="${later}"]`).getByRole('button', { name: moving, exact: true })).toBeFocused();

  // Delete: confirmed in its own dialog; focus comes back to the day's "+N more".
  await openDetails(2);
  await options(deleting, 'Delete');
  const confirm = page.getByRole('alertdialog', { name: `Delete ${deleting}?` });
  await expect(details).toBeHidden();
  await confirm.getByRole('button', { name: 'Delete workout' }).click();
  await expect(confirm).toBeHidden();
  await expect.poll(async () => (await admin.from('workouts').select('id').eq('id', deletingId).maybeSingle()).data).toBeNull();
  await expect(day.getByRole('button', { name: /^\+1 more/ })).toBeFocused();

  // Log session: a link, straight from the pop-up to the session page.
  await openDetails(1);
  await options(logging, 'Log session');
  await expect(page).toHaveURL(new RegExp(`/clients/${clientId}/log/${loggingId}$`));
  await page.getByRole('button', { name: 'Start session' }).click();
  await expect
    .poll(async () => (await admin.from('workout_logs').select('logged_by, status').eq('workout_id', loggingId).maybeSingle()).data)
    .toEqual({ logged_by: coach.id, status: 'in_progress' });
});
