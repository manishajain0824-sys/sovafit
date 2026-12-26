import { expect, test, type Locator, type Page } from '@playwright/test';
import { formatPlainDayMonth, formatPlainDayMonthYear, formatPlainMonth } from '@caltracker/shared';
import { demoWorkspace, freshClient } from './assign-helpers';
import { COACH_EMAIL, dayTile, openDay, seedLog, seedSectionedWorkout, serviceClient, setRow, signInAsCoach } from './helpers';

// The client calendar's 1, 2 and 4-week views (and the month view beside them), stepping, the remembered view,
// editing a past workout and dragging in a week view. Each test seeds its own uniquely named workouts on its own
// client (beforeEach) and removes them afterwards: on the shared demo client, other specs' logs make the calendar
// refresh itself (LiveRefresh on workout_logs) mid-drag.
const admin = serviceClient();
const unique = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;
const seeded: string[] = [];
const logs: string[] = [];
const users: string[] = [];
let clientId: string;
let coachId: string;
let workspaceId: string;

test.beforeAll(async () => {
  const { data, error } = await admin.auth.admin.listUsers({ perPage: 1000 });
  if (error) throw error;
  const coach = data.users.find((u) => u.email === COACH_EMAIL);
  if (!coach) throw new Error('Demo coach not found; run pnpm db:reset.');
  coachId = coach.id;
  workspaceId = await demoWorkspace(admin);
});

test.beforeEach(async () => {
  clientId = await freshClient(admin, workspaceId, 'Vic', `Views${unique()}`);
  users.push(clientId);
});

test.afterAll(async () => {
  if (logs.length) await admin.from('workout_logs').delete().in('id', logs);
  if (seeded.length) await admin.from('workouts').delete().in('id', seeded);
  // Deleting a client takes anything left on their calendar with them.
  for (const id of users) await admin.auth.admin.deleteUser(id);
});

/* ---------- Plain YYYY-MM-DD maths (UTC only, never local time) ---------- */
const MS_DAY = 86_400_000;
const toMs = (d: string) => Date.parse(`${d}T00:00:00Z`);
const addDays = (d: string, n: number) => new Date(toMs(d) + n * MS_DAY).toISOString().slice(0, 10);
const weekday = (d: string) => new Date(toMs(d)).getUTCDay() || 7; // Monday 1 ... Sunday 7
const mondayOf = (d: string) => addDays(d, 1 - weekday(d));
const dm = (d: string, year: boolean) => (year ? formatPlainDayMonthYear(d) : formatPlainDayMonth(d));
const monthName = (d: string) => formatPlainMonth(d.slice(0, 7));
/** The range label the app shows: "21 – 27 Dec 2026", "26 Oct – 8 Nov 2026", or both years across a new year. */
const rangeLabel = (start: string, end: string) =>
  `${start.slice(0, 7) === end.slice(0, 7) ? Number(start.slice(8)) : dm(start, start.slice(0, 4) !== end.slice(0, 4))} – ${dm(end, true)}`;

const browserToday = (page: Page) => page.evaluate(() => new Intl.DateTimeFormat('en-CA').format(new Date()));
const cells = (page: Page) => page.locator('[data-date]');
/** A workout on its day, which this opens. */
const card = async (page: Page, date: string, name: string) => (await openDay(page, date)).getByRole('listitem').filter({ hasText: name });
/** Its name, when it can be moved: the keyboard's drag handle. */
const handleOf = async (page: Page, date: string, name: string) => (await openDay(page, date)).getByRole('button', { name, exact: true });
const viewLink = (page: Page, label: string) => page.getByRole('navigation', { name: 'Calendar view' }).getByRole('link', { name: label, exact: true });

async function expectWeeks(page: Page, start: string, weeks: number) {
  await expect(cells(page)).toHaveCount(weeks * 7);
  await expect(cells(page).first()).toHaveAttribute('data-date', start);
  await expect(cells(page).last()).toHaveAttribute('data-date', addDays(start, weeks * 7 - 1));
  await expect(page.getByRole('heading', { level: 2, name: rangeLabel(start, addDays(start, weeks * 7 - 1)) })).toBeVisible();
}

/**
 * Scroll a day to the middle of the screen before a drag. Mouse events only reach what is on screen, and a drag held
 * near the top or bottom edge makes dnd-kit scroll the page, which slides the day out from under the pointer (on a
 * slow CI runner the drop then lands below the calendar and the card is put back).
 */
const centre = (el: Locator) => el.evaluate((node) => node.scrollIntoView({ block: 'center' }));

/** Drag with real pointer events: press, move in 10 steps (past the 4 px activation distance), release. */
async function drag(page: Page, from: Locator, to: Locator) {
  const a = await from.boundingBox();
  const b = await to.boundingBox();
  if (!a || !b) throw new Error('Drag source or target is not visible');
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 10 });
  await page.mouse.up();
}

async function seedWorkout(name: string, date: string, exercises: string[] = ['Barbell Squat']): Promise<string> {
  const id = await seedSectionedWorkout(admin, {
    workspaceId,
    clientId,
    name,
    scheduledOn: date,
    sections: [],
    blocks: exercises.map((e) => ({ exercises: [e] })),
  });
  seeded.push(id);
  return id;
}

test('1 week by default, on today; ‹ › step by the view; Today comes back; the picked view is remembered and in the address', async ({ page }) => {
  // It walks every view and reloads several times: about 30 s on a busy CI shard, so it gets triple time.
  test.slow();
  await signInAsCoach(page);
  await page.goto(`/clients/${clientId}/training`);
  const today = await browserToday(page);
  const monday = mondayOf(today);

  await expect(viewLink(page, '1 week')).toHaveAttribute('aria-current', 'page');
  await expectWeeks(page, monday, 1);
  await expect(page.locator('[aria-current="date"]')).toHaveAttribute('data-date', today);
  await expect(dayTile(page, today)).toHaveAttribute('aria-pressed', 'true');

  await viewLink(page, '2 weeks').click();
  await expectWeeks(page, monday, 2);

  await page.getByRole('link', { name: 'Next 2 weeks' }).click();
  await expect(page).toHaveURL(new RegExp(`\\?view=2w&from=${addDays(monday, 14)}$`));
  await expectWeeks(page, addDays(monday, 14), 2);
  await page.getByRole('link', { name: 'Previous 2 weeks' }).click();
  // Wait for each step to land: the link's address is worked out from the days on screen.
  await expectWeeks(page, monday, 2);
  await page.getByRole('link', { name: 'Previous 2 weeks' }).click();
  await expectWeeks(page, addDays(monday, -14), 2);
  await page.getByRole('link', { name: 'Today', exact: true }).click();
  await expectWeeks(page, monday, 2);

  // 4 weeks: kept on reload, and remembered when the calendar is opened again without ?view=.
  await viewLink(page, '4 weeks').click();
  await expect(page).toHaveURL(new RegExp(`\\?view=4w&from=${today}$`));
  await expect(viewLink(page, '4 weeks')).toHaveAttribute('aria-current', 'page');
  await expectWeeks(page, monday, 4);
  await page.getByRole('link', { name: 'Next 4 weeks' }).click();
  await expectWeeks(page, addDays(monday, 28), 4);
  await page.reload();
  await expectWeeks(page, addDays(monday, 28), 4);
  await page.goto(`/clients/${clientId}/training`);
  await expect(viewLink(page, '4 weeks')).toHaveAttribute('aria-current', 'page');
  await expectWeeks(page, monday, 4);
  // The remembered view is the first one drawn (no flash of 1 week first): the page reads the cookie before it draws
  // the calendar (the client page is a prebuilt shell, filled in the browser), so the first days on screen are 4 weeks.
  await page.reload();
  await expect(cells(page).first()).toBeAttached();
  expect(await cells(page).count()).toBe(28);

  // 1 week.
  await viewLink(page, '1 week').click();
  await expectWeeks(page, monday, 1);
  await page.getByRole('link', { name: 'Previous week' }).click();
  await expectWeeks(page, addDays(monday, -7), 1);

  // Month: the whole month, and ‹ › move a month. An older ?month= link still opens the month.
  await page.getByRole('link', { name: 'Today', exact: true }).click();
  await expectWeeks(page, monday, 1);
  await viewLink(page, 'Month').click();
  await expect(page.getByRole('group', { name: monthName(today) })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: monthName(today) })).toBeVisible();
  await page.getByRole('link', { name: 'Next month' }).click();
  const nextMonth = addDays(`${today.slice(0, 7)}-28`, 7).slice(0, 7);
  await expect(page.getByRole('group', { name: monthName(`${nextMonth}-01`) })).toBeVisible();
  await page.goto(`/clients/${clientId}/training?month=${today.slice(0, 7)}`);
  await expect(page.getByRole('group', { name: monthName(today) })).toBeVisible();
  await expect(viewLink(page, 'Month')).toHaveAttribute('aria-current', 'page');
});

test('the selected day sums up a workout\'s exercises on one line, says Done and "Logged by coach"', async ({ page }) => {
  await signInAsCoach(page);
  const today = await browserToday(page);
  // Tomorrow: never missed, and on screen with yesterday in a 2-week view from yesterday's week.
  const date = addDays(today, 1);
  const big = `Preview ${unique()}`;
  await seedWorkout(big, date, ['Barbell Deadlift', 'Barbell Squat', 'Cable Crossover', 'Barbell Squat', 'Barbell Deadlift']);
  // Done and logged by the coach (an in-person session): the log's author is the coach, not the client.
  const coachDone = `Coach logged ${unique()}`;
  const doneDate = addDays(today, -1);
  const doneId = await seedWorkout(coachDone, doneDate);
  const log = await admin
    .from('workout_logs')
    .insert({
      workspace_id: workspaceId, client_id: clientId, workout_id: doneId, name: coachDone, status: 'completed',
      started_at: `${doneDate}T10:00:00Z`, finished_at: `${doneDate}T11:00:00Z`, last_activity_at: `${doneDate}T11:00:00Z`, logged_by: coachId,
    })
    .select('id')
    .single();
  if (log.error) throw log.error;
  logs.push(log.data.id);

  await page.goto(`/clients/${clientId}/training?view=2w&from=${doneDate}`);
  const preview = await card(page, date, big);
  // One line: how many exercises and their names, not every set (the sets are read out to screen readers).
  await expect(preview.getByText('5 exercises · Barbell Deadlift, Barbell Squat, Cable Crossover, …', { exact: true })).toBeVisible();
  await expect(preview.getByText(/Barbell Deadlift, 2 sets/)).toBeAttached();

  const done = await card(page, doneDate, coachDone);
  await expect(done.getByRole('link', { name: `View: ${coachDone}`, exact: true })).toHaveAttribute('href', `/clients/${clientId}/logs/${log.data.id}`);
  await expect(done.getByText('Done', { exact: true })).toBeVisible();
  await expect(dayTile(page, doneDate)).toHaveAccessibleName(/, Done$/);
  await expect(done.getByText('Logged by coach', { exact: true })).toBeVisible();
  await expect(done.getByText('Missed', { exact: true })).toHaveCount(0);

  // The month's own days stay compact: names only.
  await page.goto(`/clients/${clientId}/training?view=month&from=${date}`);
  await expect(dayTile(page, date).getByText(big, { exact: true })).toBeVisible();
  await expect(dayTile(page, date).getByText(/^5 exercises/)).toHaveCount(0);
});

test('a missed past workout can be edited: its card opens the editor and the change is saved', async ({ page }) => {
  await signInAsCoach(page);
  const today = await browserToday(page);
  const pastDate = addDays(today, -2);
  const name = `Missed edit ${unique()}`;
  const id = await seedWorkout(name, pastDate);

  await page.goto(`/clients/${clientId}/training?view=1w&from=${pastDate}`);
  const missed = await card(page, pastDate, name);
  await expect(missed.getByText('Missed', { exact: true })).toBeVisible();
  // Past days still can't take a drop, so the name isn't a drag handle; the menu offers Edit (and Log session).
  await expect(await handleOf(page, pastDate, name)).toHaveCount(0);
  await missed.getByRole('button', { name: `Options for ${name}`, exact: true }).click();
  await expect(missed.getByRole('menu', { name: `Options for ${name}` }).getByRole('menuitem')).toHaveText([
    'Log session',
    'Edit',
    'Move to another day',
    'Swap…',
    'Copy to…',
    'Save to Library',
    'Delete',
  ]);
  await page.keyboard.press('Escape');

  // A click anywhere on the card opens the editor.
  await missed.locator('[title*=" exercise"]').click();
  await expect(page).toHaveURL(new RegExp(`/clients/${clientId}/workouts/${id}$`));
  const reps = setRow(page, 'Barbell Squat', 'set 1').getByLabel(/^Reps/).first();
  await reps.fill('11');
  await page.getByRole('button', { name: 'Save workout' }).click();
  await expect(page.getByText('Saved')).toBeVisible();
  const sets = await admin.from('workout_sets').select('position, target_reps_min').eq('workout_id', id).order('position');
  expect(sets.data?.[0]?.target_reps_min).toBe(11);

  // Back goes to the days around it, in the coach's own view.
  await page.getByRole('link', { name: /'s calendar$/ }).click();
  await expect(page).toHaveURL(new RegExp(`/clients/${clientId}/training\\?from=${pastDate}$`));
  await expect((await card(page, pastDate, name)).locator('[title*=" exercise"]')).toBeVisible();
});

test('a done workout: Edit results opens the correction form; its plan stays read-only', async ({ page }) => {
  await signInAsCoach(page);
  const today = await browserToday(page);
  const pastDate = addDays(today, -3);
  const name = `Done edit ${unique()}`;
  const id = await seedWorkout(name, pastDate);
  const logId = await seedLog(admin, {
    workspaceId, clientId, name, plannedWorkoutId: id, startedAt: `${pastDate}T12:00:00Z`, finishedAt: `${pastDate}T12:40:00Z`,
  });
  logs.push(logId);

  await page.goto(`/clients/${clientId}/training?view=1w&from=${pastDate}`);
  const done = await card(page, pastDate, name);
  await done.getByRole('button', { name: `Options for ${name}`, exact: true }).click();
  const menu = done.getByRole('menu', { name: `Options for ${name}` });
  await expect(menu.getByRole('menuitem')).toHaveText(['View log', 'Edit results', 'Copy to…', 'Save plan to Library', 'Save as done to Library', 'Delete']);
  await menu.getByRole('menuitem', { name: 'Edit results' }).click();
  await expect(page).toHaveURL(new RegExp(`/clients/${clientId}/logs/${logId}$`));
  await expect(page.getByRole('button', { name: 'Save corrections' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Correct', exact: true })).toHaveCount(0);

  // Its plan isn't edited: the editor's address opens the log instead.
  await page.goto(`/clients/${clientId}/workouts/${id}`);
  await expect(page).toHaveURL(new RegExp(`/clients/${clientId}/logs/${logId}$`));
});

test('drag a workout by its card body in the 2-week view; a done one stays put and says why', async ({ page }) => {
  await signInAsCoach(page);
  const today = await browserToday(page);
  const next = addDays(mondayOf(today), 7);
  // A tall window keeps the days and the selected day under them on screen, so nothing scrolls mid-drag.
  await page.setViewportSize({ width: 1280, height: 1400 });
  const name = `Week drag ${unique()}`;
  const id = await seedWorkout(name, next);

  await page.goto(`/clients/${clientId}/training?view=2w&from=${today}`);
  await expect(await handleOf(page, next, name)).toBeVisible();
  // Grab the card by its exercise preview, not its name.
  const body = (await card(page, next, name)).locator('[title*=" exercise"]');
  const target = dayTile(page, addDays(next, 2));
  await centre(target);
  const a = (await body.boundingBox())!;
  const b = (await target.boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 10 });
  // Mid-drag: days that take the drop are marked open, days before today locked.
  await expect(target).toHaveAttribute('data-drop', 'open');
  await expect(dayTile(page, today)).toHaveAttribute('data-drop', 'open');
  if (mondayOf(today) < today) await expect(dayTile(page, mondayOf(today))).toHaveAttribute('data-drop', 'locked');
  await page.mouse.up();
  await expect(page.locator('[data-drop]')).toHaveCount(0);
  // The day it left stays the selected one; the day it went to has it.
  await expect(dayTile(page, next)).toHaveAttribute('aria-pressed', 'true');
  await expect(await handleOf(page, addDays(next, 2), name)).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeVisible();
  const moved = await admin.from('workouts').select('scheduled_on').eq('id', id).single();
  expect(moved.data?.scheduled_on).toBe(addDays(next, 2));
  await page.reload();
  await expect(await handleOf(page, addDays(next, 2), name)).toBeVisible();

  const doneName = `Week done ${unique()}`;
  const doneId = await seedWorkout(doneName, next);
  const logId = await seedLog(admin, { workspaceId, clientId, name: doneName, plannedWorkoutId: doneId, startedAt: new Date(Date.now() - 3_600_000).toISOString(), finishedAt: new Date().toISOString() });
  logs.push(logId);
  await page.reload();
  const done = await card(page, next, doneName);
  await expect(done).toBeVisible();
  await expect(await handleOf(page, next, doneName)).toHaveCount(0);
  await expect(done).toHaveAttribute('title', 'Done workouts stay on the day they were done');
  // Trying to drag it shows why, leaves it where it is, and doesn't open its log.
  await drag(page, done.locator('[title*=" exercise"]'), dayTile(page, addDays(next, 2)));
  await expect(done.getByRole('status')).toHaveText('Done workouts stay on the day they were done');
  await expect(page).toHaveURL(/view=2w/);
  await expect(done).toBeVisible();
  const stayed = await admin.from('workouts').select('scheduled_on').eq('id', doneId).single();
  expect(stayed.data?.scheduled_on).toBe(next);
});

test('on a phone the week is one row of seven days, each a full tap target, with today picked', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signInAsCoach(page);
  const today = await browserToday(page);
  await page.goto(`/clients/${clientId}/training?view=1w&from=${today}`);
  await expect(cells(page)).toHaveCount(7);
  const boxes = await cells(page).evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((b) => ({ x: b.x, y: Math.round(b.y), right: b.right, width: b.width, height: b.height })));
  expect(new Set(boxes.map((b) => b.y)).size).toBe(1);
  boxes.slice(1).forEach((b, i) => expect(b.x).toBeGreaterThanOrEqual(boxes[i]!.right - 1));
  // Seven across 390 px are a little under 44 px wide each; they are well over it in height.
  for (const b of boxes) expect(b.height).toBeGreaterThanOrEqual(44);
  expect(boxes.at(-1)!.right).toBeLessThanOrEqual(390);
  await expect(dayTile(page, today)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator(`[data-selected-day="${today}"]`)).toBeVisible();
});

test('after dragging a card back onto its own day, the next click still opens it', async ({ page }) => {
  await signInAsCoach(page);
  const today = await browserToday(page);
  const date = addDays(today, 2);
  const name = `Drag back ${unique()}`;
  const id = await seedWorkout(name, date);

  await page.goto(`/clients/${clientId}/training?view=1w&from=${date}`);
  const handle = await handleOf(page, date, name);
  await handle.scrollIntoViewIfNeeded();
  const box = (await handle.boundingBox())!;
  // Pick it up, move well past the 4 px start distance, and put it down on its own day.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2 + 30, { steps: 5 });
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect(page).toHaveURL(/view=1w/);
  const moved = await admin.from('workouts').select('scheduled_on').eq('id', id).single();
  expect(moved.data?.scheduled_on).toBe(date);

  // A real click on the card now opens the editor. (dnd-kit ignores clicks for 50 ms after a drag ends, and a
  // person can't click that fast; before the fix, every later click was ignored too.)
  await page.waitForTimeout(300);
  await (await card(page, date, name)).locator('[title*=" exercise"]').click();
  await expect(page).toHaveURL(new RegExp(`/clients/${clientId}/workouts/${id}$`));
});

test.describe('on a touch screen (iPad, phone)', () => {
  test.use({ hasTouch: true, viewport: { width: 420, height: 640 } });

  /** Real touch input through Chrome's input pipeline, so a swipe scrolls natively. */
  async function touchInput(page: Page) {
    const cdp = await page.context().newCDPSession(page);
    const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: Math.round(x), y: Math.round(y) }] });
    return {
      async gesture(from: { x: number; y: number }, to: { x: number; y: number }, holdMs: number) {
        await send('touchStart', from.x, from.y);
        if (holdMs) await page.waitForTimeout(holdMs);
        for (let i = 1; i <= 10; i++) {
          await send('touchMove', from.x + ((to.x - from.x) * i) / 10, from.y + ((to.y - from.y) * i) / 10);
          await page.waitForTimeout(16);
        }
        await send('touchEnd', to.x, to.y);
      },
    };
  }
  const centre = (b: { x: number; y: number; width: number; height: number }) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

  test('a swipe down across a workout scrolls the page and leaves the workout where it is', async ({ page }) => {
    await signInAsCoach(page);
    const today = await browserToday(page);
    // The last day on screen: always today or later, and with the whole calendar above it to scroll back to.
    const date = addDays(mondayOf(today), 13);
    const name = `Swipe ${unique()}`;
    const id = await seedWorkout(name, date);

    await page.goto(`/clients/${clientId}/training?view=2w&from=${today}`);
    const body = (await card(page, date, name)).locator('[title*=" exercise"]');
    await expect(body).toBeVisible();
    await body.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const before = (await body.boundingBox())!;
    const touch = await touchInput(page);
    // Finger down on the card and straight down the screen, without holding: the page scrolls back up.
    await touch.gesture(centre(before), { x: centre(before).x, y: centre(before).y + 200 }, 0);
    await page.waitForTimeout(500);
    const after = (await body.boundingBox())!;
    expect(after.y - before.y).toBeGreaterThan(100);
    await expect(page.locator('[data-drop]')).toHaveCount(0);
    await expect(page).toHaveURL(/view=2w/);
    const stayed = await admin.from('workouts').select('scheduled_on').eq('id', id).single();
    expect(stayed.data?.scheduled_on).toBe(date);
  });

  test('a long press picks a card up and drops it on another day', async ({ page }) => {
    await signInAsCoach(page);
    const today = await browserToday(page);
    const date = addDays(mondayOf(today), 13);
    const target = addDays(date, -1);
    // Tall enough for the days and the selected day under them.
    await page.setViewportSize({ width: 420, height: 1100 });
    const name = `Long press ${unique()}`;
    const id = await seedWorkout(name, date);

    await page.goto(`/clients/${clientId}/training?view=2w&from=${today}`);
    const body = (await card(page, date, name)).locator('[title*=" exercise"]');
    await expect(body).toBeVisible();
    await body.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const from = centre((await body.boundingBox())!);
    const to = centre((await dayTile(page, target).boundingBox())!);
    const touch = await touchInput(page);
    // Hold past the 250 ms long press, then move onto the day before and let go. A gesture made before the page has
    // hydrated (the drag sensors aren't listening yet) does nothing: try again while the card is still on its day.
    await expect(async () => {
      if ((await body.count()) > 0) await touch.gesture(from, to, 450);
      await expect(body).toHaveCount(0, { timeout: 2_000 });
    }).toPass({ timeout: 15_000 });
    await expect(await handleOf(page, target, name)).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeVisible();
    const moved = await admin.from('workouts').select('scheduled_on').eq('id', id).single();
    expect(moved.data?.scheduled_on).toBe(target);
  });
});
