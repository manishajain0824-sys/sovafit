import { randomUUID } from 'node:crypto';
import { formatPlainDay, formatPlainDayMonth } from '@caltracker/shared';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { clientPageSettled, openOptions, createProgram, createWorkout, seedLog, seedSectionedWorkout, serviceClient, setRow, signInAsCoach, dateField, dayTile, moveButton, openDay, openProgramSettings } from './helpers';
import { seedLibraryWorkout, seedProgram } from './assign-helpers';

/** Opens the Program button's list: every program on this client's calendar, with its dates and its ⋯. */
async function openPrograms(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: /^Program: / }).click();
  return page.getByRole('list', { name: 'Programs on the calendar' });
}

/** The server-action call that checks a library workout or program for blank exercises before assigning it (WB2). */
const isAssignCheck = (body: string | null) => /^\[\{"kind":"(workout|program)","id":/.test(body ?? '');

// Client calendar and assignment (phase 2 Task 16). Every test builds its own workouts and programs with unique
// names, and gets its own client (beforeEach): on the shared demo client, other specs running alongside log workouts,
// and every such log makes this calendar refresh itself (LiveRefresh on workout_logs) in the middle of a test, which
// can put back what the calendar showed before a move had landed.
const admin = serviceClient();
const unique = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;
const created: { workouts: string[]; programs: string[]; users: string[] } = { workouts: [], programs: [], users: [] };
let clientId: string;
let workspaceId: string;

test.beforeAll(async () => {
  const ws = await admin.from('workspaces').select('id').eq('name', 'Demo Coaching').single();
  if (ws.error) throw ws.error;
  workspaceId = ws.data.id;
});

test.beforeEach(async () => {
  clientId = await freshClient('Cal', `Own${unique()}`);
});

test.afterAll(async () => {
  // Deleting a user also deletes their workouts and past_clients row.
  for (const id of created.users) await admin.auth.admin.deleteUser(id);
  if (created.workouts.length) {
    // Client copies first (they keep the library name), then assignments, programs and library workouts.
    await admin.from('workouts').delete().in('name', created.workouts).not('client_id', 'is', null);
  }
  if (created.programs.length) {
    await admin.from('program_assignments').delete().in('program_name', created.programs);
    await admin.from('programs').delete().in('name', created.programs);
  }
  if (created.workouts.length) await admin.from('workouts').delete().in('name', created.workouts).is('client_id', null);
});

/* ---------- Plain YYYY-MM-DD maths (UTC only, never local time) ---------- */
const MS_DAY = 86_400_000;
const toMs = (d: string) => Date.parse(`${d}T00:00:00Z`);
const addDays = (d: string, n: number) => new Date(toMs(d) + n * MS_DAY).toISOString().slice(0, 10);
const weekday = (d: string) => new Date(toMs(d)).getUTCDay() || 7; // Monday 1 ... Sunday 7
const nextMonday = (today: string) => addDays(today, 8 - weekday(today));
// The app's own formatter: Node's Intl writes "Sept" where Safari and the app write "Sep".
const fmt = (d: string, weekdayToo: boolean) => (weekdayToo ? formatPlainDay(d) : formatPlainDayMonth(d));
const monthOf = (d: string) => d.slice(0, 7);
const nextMonth = (month: string) => addDays(`${month}-28`, 7).slice(0, 7);

/** Today in the browser's own time zone (what the app must use). */
const browserToday = (page: Page) => page.evaluate(() => new Intl.DateTimeFormat('en-CA').format(new Date()));

const calendarUrl = (month?: string, client = clientId) => `/clients/${client}/training${month ? `?month=${month}` : ''}`;
/** A workout that can be moved, on its day (which this opens): its name is a button, the keyboard's drag handle. */
const item = async (page: Page, date: string, name: string): Promise<Locator> =>
  (await openDay(page, date)).getByRole('button', { name, exact: true });

/** How many items called `name` are on the given days, opening each day's own month. */
async function countOnCalendar(page: Page, name: string, dates: string[], client = clientId): Promise<number> {
  let total = 0;
  for (const month of [...new Set(dates.map(monthOf))]) {
    await page.goto(calendarUrl(month, client));
    // The client page reads its data in the browser (a coach shell page): count once the month is drawn.
    const shown = dates.filter((d) => monthOf(d) === month);
    await expect(dayTile(page, shown[0]!)).toBeVisible();
    for (const date of shown) total += await (await item(page, date, name)).count();
  }
  return total;
}

/**
 * A new client of the demo workspace, for a test that assigns a program: on the shared demo client another test's
 * program could already be on those days, and the dialog would warn about it instead.
 */
async function freshClient(firstName: string, lastName: string): Promise<string> {
  const user = await admin.auth.admin.createUser({
    email: `cal-${unique()}@example.com`,
    password: 'client-password-123',
    email_confirm: true,
    user_metadata: { first_name: firstName, last_name: lastName },
  });
  if (user.error) throw user.error;
  created.users.push(user.data.user.id);
  const member = await admin.from('workspace_members').insert({ workspace_id: workspaceId, user_id: user.data.user.id, role: 'client' });
  if (member.error) throw member.error;
  return user.data.user.id;
}

async function openAssign(page: Page, program: string) {
  await page.getByRole('button', { name: 'Assign program' }).click();
  const dialog = page.getByRole('dialog', { name: 'Assign a program' });
  await dialog.getByRole('radio', { name: program, exact: true }).check();
  return dialog;
}

async function assignFromNextMonday(page: Page, program: string, client: string): Promise<string> {
  await page.goto(calendarUrl(undefined, client));
  const monday = nextMonday(await browserToday(page));
  const dialog = await openAssign(page, program);
  await expect((await dateField(dialog, 'Start date'))).toHaveValue(monday);
  await dialog.getByRole('button', { name: 'Assign', exact: true }).click();
  await expect(dialog).toBeHidden();
  return monday;
}

test('assign a program from next Monday; a double click still copies it once', async ({ page }) => {
  const lastName = `Assign${unique()}`;
  const me = await freshClient('Asa', lastName);
  const meName = `Asa ${lastName}`;
  // Builds a workout and a program through the UI first: about 25-30 s on the CI runner, right at the 30 s limit.
  test.slow();
  const workout = `Full body ${unique()}`;
  const program = `Strength 2wk ${unique()}`;
  created.workouts.push(workout);
  created.programs.push(program);
  await signInAsCoach(page);
  await createWorkout(page, workout);
  await createProgram(page, program, 2, [
    { week: 1, day: 1, workoutName: workout },
    { week: 2, day: 3, workoutName: workout },
  ]);

  // The client's name on the Clients list opens their page (Overview); the Training tab has the calendar.
  await page.goto('/clients');
  // The rows grow when their workouts and plans arrive, so a tap at that moment can miss the name: tap until it opens.
  const mine = page.getByRole('list', { name: 'Clients', exact: true }).getByRole('link', { name: new RegExp(`^${meName}`) });
  await expect(async () => {
    if (await mine.isVisible()) await mine.click({ timeout: 2000 });
    await expect(page).toHaveURL(new RegExp(`/clients/${me}$`), { timeout: 5000 });
  }).toPass({ timeout: 30_000 });
  await expect(page.getByRole('heading', { level: 1, name: meName })).toBeVisible();
  await page.getByRole('navigation', { name: 'Client sections' }).getByRole('link', { name: 'Training' }).click();
  await expect(page).toHaveURL(new RegExp(`/clients/${me}/training$`));

  const monday = nextMonday(await browserToday(page));
  const end = addDays(monday, 13);
  const dialog = await openAssign(page, program);
  await expect((await dateField(dialog, 'Start date'))).toHaveValue(monday);
  await expect(dialog.getByText(`2 workouts from ${fmt(monday, true)} to ${fmt(end, true)}`)).toBeVisible();

  await dialog.getByRole('button', { name: 'Assign', exact: true }).dblclick();
  await expect(dialog).toBeHidden();

  // The Program button names it; its list has each program with its dates, and opens it.
  const row = (await openPrograms(page)).getByRole('link', { name: `${program} · ${fmt(monday, false)} – ${fmt(end, false)}` });
  await expect(row).toHaveAttribute('href', /\/programs\//);

  await page.goto(calendarUrl(monthOf(monday), me));
  await expect(await item(page, monday, workout)).toHaveCount(1);
  await page.goto(calendarUrl(monthOf(addDays(monday, 9)), me));
  await expect(await item(page, addDays(monday, 9), workout)).toHaveCount(1);
  expect(await countOnCalendar(page, workout, [monday, addDays(monday, 9)], me)).toBe(2);

  const { count } = await admin.from('program_assignments').select('id', { count: 'exact' }).limit(1).eq('program_name', program);
  expect(count).toBe(1);
  const copies = await admin.from('workouts').select('id', { count: 'exact' }).limit(1).eq('name', workout).eq('client_id', me);
  expect(copies.count).toBe(2);
});

test('a lost response, then a different date, then the same date again still copies the program once', async ({ page }) => {
  // Builds a workout and a program through the UI, then assigns three times: about 28 s on the CI runner.
  test.slow();
  const lastName = `Retry${unique()}`;
  const me = await freshClient('Rory', lastName);
  const workout = `Retry ${unique()}`;
  const program = `Retry prog ${unique()}`;
  created.workouts.push(workout);
  created.programs.push(program);
  await signInAsCoach(page);
  await createWorkout(page, workout);
  await createProgram(page, program, 1, [
    { week: 1, day: 1, workoutName: workout },
    { week: 1, day: 4, workoutName: workout },
  ]);
  await page.goto(calendarUrl(undefined, me));
  const monday = nextMonday(await browserToday(page));

  // The first Assign reaches the server (which assigns), but the browser gets an error back.
  const pageUrl = new RegExp(`/clients/${me}/training(\\?.*)?$`);
  let lost = false;
  await page.route(pageUrl, async (route) => {
    // The blank-exercise check before an assign (board WB2) always goes through: only the add itself is lost.
    if (isAssignCheck(route.request().postData())) return route.continue();
    if (route.request().method() !== 'POST' || lost) return route.continue();
    lost = true;
    await route.fetch();
    await route.fulfill({ status: 500, body: 'lost' });
  });
  const dialog = await openAssign(page, program);
  await expect((await dateField(dialog, 'Start date'))).toHaveValue(monday);
  await dialog.getByRole('button', { name: 'Assign', exact: true }).click();
  await expect(dialog.getByText("Couldn't assign. Check your connection and try again.")).toBeVisible();
  await page.unroute(pageUrl);

  // A different date with the same dialog is refused, not copied a second time.
  await (await dateField(dialog, 'Start date')).fill(addDays(monday, 7));
  await dialog.getByRole('button', { name: 'Assign', exact: true }).click();
  await expect(dialog.getByText('Assign was already sent with a different program or start date.', { exact: false })).toBeVisible();

  // Back to the first date: the retry finds the assignment already made.
  await (await dateField(dialog, 'Start date')).fill(monday);
  await dialog.getByRole('button', { name: 'Assign', exact: true }).click();
  await expect(dialog).toBeHidden();

  const assignments = await admin.from('program_assignments').select('id, start_date').eq('program_name', program);
  expect(assignments.data).toEqual([{ id: expect.any(String), start_date: monday }]);
  const { count } = await admin.from('workouts').select('id', { count: 'exact' }).limit(1).eq('name', workout).eq('client_id', me);
  expect(count).toBe(2);
});

test("editing the library workout leaves the client's copy alone, and the other way round", async ({ page }) => {
  const lastName = `Copy${unique()}`;
  const me = await freshClient('Cora', lastName);
  const meName = `Cora ${lastName}`;
  // Builds a workout and a program through the UI first: about 25-30 s on the CI runner, right at the 30 s limit.
  test.slow();
  const workout = `Upper ${unique()}`;
  const program = `Copy check ${unique()}`;
  created.workouts.push(workout);
  created.programs.push(program);
  await signInAsCoach(page);
  await createWorkout(page, workout);
  await createProgram(page, program, 1, [{ week: 1, day: 1, workoutName: workout }]);
  // New programs have Live Sync on (live-sync.spec covers that); with it off, copies are independent of the library.
  await openProgramSettings(page);
  await page.getByRole('switch', { name: 'Live Sync' }).click();
  await expect(page.getByRole('switch', { name: 'Live Sync' })).toHaveAttribute('aria-checked', 'false');
  const monday = await assignFromNextMonday(page, program, me);

  const { data: library } = await admin.from('workouts').select('id').eq('name', workout).is('client_id', null).single();
  const weight = (p: Page) => setRow(p, 'Barbell Squat', 'set 1').getByLabel(/^Weight/);

  // The library template goes to 100.
  await page.goto(`/workouts/${library!.id}`);
  await weight(page).fill('100');
  await page.getByRole('button', { name: 'Save workout' }).click();
  await expect(page.getByText('Saved')).toBeVisible();

  // The client's copy still says 60.
  await page.goto(calendarUrl(monthOf(monday), me));
  await openOptions((await openDay(page, monday)).getByRole('button', { name: `Options for ${workout}`, exact: true }));
  await (await openDay(page, monday)).getByRole('menuitem', { name: 'Edit' }).click();
  await expect(page).toHaveURL(new RegExp(`/clients/${me}/workouts/[0-9a-f-]{36}$`));
  await expect(page.getByText(`${meName}'s workout for`, { exact: false })).toBeVisible();
  await expect(weight(page)).toHaveValue('60');

  // Editing the copy to 70 leaves the library at 100.
  await weight(page).fill('70');
  await page.getByRole('button', { name: 'Save workout' }).click();
  await expect(page.getByText('Saved')).toBeVisible();
  await page.reload();
  await expect(weight(page)).toHaveValue('70');
  await page.goto(`/workouts/${library!.id}`);
  await expect(weight(page)).toHaveValue('100');

  // The back link returns to the calendar, around the workout's day.
  await page.goBack();
  await page.getByRole('link', { name: `${meName}'s calendar` }).click();
  await expect(page).toHaveURL(new RegExp(`/clients/${me}/training\\?from=${monday}$`));
});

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

async function addFromLibrary(page: Page, date: string, workout: string) {
  await clientPageSettled(page);
  await (await openDay(page, date)).getByRole('button', { name: `Add workout to ${fmt(date, true)}`, exact: true }).click();
  const picker = page.getByRole('dialog', { name: `Add a workout to ${fmt(date, true)}` });
  await picker.getByLabel('Search workouts').fill(workout);
  await picker.getByRole('button', { name: workout, exact: true }).click();
  await expect(picker).toBeHidden();
  await expect(await item(page, date, workout)).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeVisible();
}

test('"+" on a day adds one library workout', async ({ page }) => {
  const workout = `Single ${unique()}`;
  created.workouts.push(workout);
  await signInAsCoach(page);
  await createWorkout(page, workout);
  const month = nextMonth(monthOf(await browserToday(page)));
  const date = `${month}-11`;

  await page.goto(calendarUrl(month));
  await addFromLibrary(page, date, workout);
  await page.reload();
  await expect(await item(page, date, workout)).toHaveCount(1);

  const { data } = await admin.from('workouts').select('assignment_id, source_workout_id, scheduled_on').eq('name', workout).eq('client_id', clientId);
  expect(data).toHaveLength(1);
  expect(data![0]!.assignment_id).toBeNull();
  expect(data![0]!.source_workout_id).not.toBeNull();
  expect(data![0]!.scheduled_on).toBe(date);
});

test('move one item with "Move to…", drag another, then delete one', async ({ page }) => {
  test.slow();
  const first = `Mover ${unique()}`;
  const second = `Dragger ${unique()}`;
  created.workouts.push(first, second);
  await signInAsCoach(page);
  await createWorkout(page, first);
  await createWorkout(page, second);
  const month = nextMonth(monthOf(await browserToday(page)));
  const d = (n: number) => `${month}-${String(n).padStart(2, '0')}`;

  await page.goto(calendarUrl(month));
  await addFromLibrary(page, d(10), first);
  await addFromLibrary(page, d(12), second);

  // Move to… (the keyboard path).
  await openOptions((await openDay(page, d(10))).getByRole('button', { name: `Options for ${first}`, exact: true }));
  await (await openDay(page, d(10))).getByRole('menuitem', { name: 'Move to…' }).click();
  const move = page.getByRole('dialog', { name: `Move ${first}` });
  // Single workouts go on today or later.
  await (await dateField(move)).fill(addDays(await browserToday(page), -1));
  await expect(move.getByText('Pick today or a later date.')).toBeVisible();
  await expect(moveButton(move)).toBeDisabled();
  await (await dateField(move)).fill(d(15));
  await expect(move.getByText('Pick today or a later date.')).toHaveCount(0);
  await moveButton(move).click();
  await expect(move).toBeHidden();
  await expect(await item(page, d(15), first)).toBeVisible();
  await expect(await item(page, d(10), first)).toHaveCount(0);

  // Drag. A tall window keeps both days on screen, so dnd-kit doesn't auto-scroll mid-drag.
  await page.setViewportSize({ width: 1280, height: 1600 });
  await drag(page, await item(page, d(12), second), dayTile(page, d(20)));
  await expect(await item(page, d(20), second)).toBeVisible();
  await expect(await item(page, d(12), second)).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeVisible();

  await page.reload();
  await expect(await item(page, d(15), first)).toBeVisible();
  await expect(await item(page, d(20), second)).toBeVisible();
  await expect(await item(page, d(10), first)).toHaveCount(0);
  await expect(await item(page, d(12), second)).toHaveCount(0);

  // Delete (asks first).
  await openOptions((await openDay(page, d(15))).getByRole('button', { name: `Options for ${first}`, exact: true }));
  await (await openDay(page, d(15))).getByRole('menuitem', { name: 'Delete' }).click();
  const confirm = page.getByRole('alertdialog', { name: `Delete ${first}?` });
  await confirm.getByRole('button', { name: 'Delete workout' }).click();
  await expect(confirm).toBeHidden();
  await expect(await item(page, d(15), first)).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeVisible();
  await page.reload();
  await expect(await item(page, d(15), first)).toHaveCount(0);
  await expect(await item(page, d(20), second)).toBeVisible();
});

test('remove a program from the calendar from today on', async ({ page }) => {
  const lastName = `Remove${unique()}`;
  const me = await freshClient('Remy', lastName);
  // Builds a workout and a program through the UI first: about 25-30 s on the CI runner, right at the 30 s limit.
  test.slow();
  const workout = `Legs ${unique()}`;
  const program = `Remove me ${unique()}`;
  created.workouts.push(workout);
  created.programs.push(program);
  await signInAsCoach(page);
  await createWorkout(page, workout);
  await createProgram(page, program, 1, [
    { week: 1, day: 1, workoutName: workout },
    { week: 1, day: 3, workoutName: workout },
  ]);
  const monday = await assignFromNextMonday(page, program, me);
  const today = await browserToday(page);

  // A workout of this assignment from three days ago (as if the program had started earlier).
  const assignment = await admin.from('program_assignments').select('id').eq('program_name', program).single();
  if (assignment.error) throw assignment.error;
  const pastDate = addDays(today, -3);
  const seeded = await admin.from('workouts').insert({
    workspace_id: workspaceId,
    client_id: me,
    scheduled_on: pastDate,
    assignment_id: assignment.data.id,
    name: workout,
  });
  if (seeded.error) throw seeded.error;
  await page.reload();

  // Remove from calendar is in the program's ⋯, in the Program button's list.
  const panel = await openPrograms(page);
  await openOptions(panel.getByRole('button', { name: `Options for ${program}`, exact: true }));
  await panel.getByRole('menuitem', { name: 'Remove from calendar' }).click();
  const confirm = page.getByRole('dialog', { name: `Remove ${program} from the calendar?` });
  await expect(confirm.getByText(`Removes 2 upcoming workouts from ${fmt(today, true)}. Past workouts stay.`)).toBeVisible();
  await confirm.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(confirm).toBeHidden();
  await expect(page.getByText('Removed 2 workouts.')).toBeVisible();
  // The program is gone from the programs list. Not a text search of the whole page: the past workout that stays
  // shows its program's name on its calendar item whenever that day is on screen (which depends on today's weekday).
  await expect(page.getByRole('button', { name: `Options for ${program}`, exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: `Program: ${program}`, exact: true })).toHaveCount(0);

  expect(await countOnCalendar(page, workout, [monday, addDays(monday, 2)], me)).toBe(0);
  // The past workout stays, and the assignment records when it was stopped.
  await page.goto(calendarUrl(monthOf(pastDate), me));
  await expect((await openDay(page, pastDate)).getByText(workout, { exact: true })).toHaveCount(1);
  // A past day's workout can't be dragged: its name is plain text.
  await expect(await item(page, pastDate, workout)).toHaveCount(0);
  const left = await admin.from('workouts').select('scheduled_on').eq('name', workout).eq('client_id', me);
  expect(left.data).toEqual([{ scheduled_on: pastDate }]);
  const after = await admin.from('program_assignments').select('cancelled_on').eq('id', assignment.data.id).single();
  expect(after.data?.cancelled_on).toBe(today);
});

/** Opens November 2026 with the browser clock pinned to `instant`, in `timezoneId`; returns the date marked today. */
async function todayCellAt(browser: Browser, timezoneId: string, instant: string): Promise<Locator> {
  const context = await browser.newContext({ timezoneId });
  const page = await context.newPage();
  await signInAsCoach(page);
  await page.clock.setFixedTime(new Date(instant));
  await page.goto(calendarUrl('2026-11'));
  const today = page.locator('[aria-current="date"]');
  await expect(today).toHaveCount(1);
  return today;
}

test('"today" is the browser\'s own date: Auckland is already tomorrow', async ({ browser }) => {
  // 11:30 UTC on 4 Nov is 00:30 on 5 Nov in Auckland (NZDT, UTC+13).
  const today = await todayCellAt(browser, 'Pacific/Auckland', '2026-11-04T11:30:00Z');
  await expect(today).toHaveAttribute('data-date', '2026-11-05');
  await today.page().context().close();
});

test('"today" is the browser\'s own date: Los Angeles at 9 pm is still yesterday', async ({ browser }) => {
  // 05:00 UTC on 5 Nov is 21:00 on 4 Nov in Los Angeles (PST, UTC-8).
  const today = await todayCellAt(browser, 'America/Los_Angeles', '2026-11-05T05:00:00Z');
  await expect(today).toHaveAttribute('data-date', '2026-11-04');
  await today.page().context().close();
});

test('a past client opens read-only from Past clients; their workout editor is a 404', async ({ page }) => {
  const workout = `History ${unique()}`;
  const email = `past-${unique()}@example.com`;
  const user = await admin.auth.admin.createUser({
    email,
    password: 'client-password-123',
    email_confirm: true,
    user_metadata: { first_name: 'Pat', last_name: `Past${unique()}` },
  });
  if (user.error) throw user.error;
  const pastId = user.data.user.id;
  created.users.push(pastId);
  const lastName = user.data.user.user_metadata.last_name as string;
  const member = await admin.from('workspace_members').insert({ workspace_id: workspaceId, user_id: pastId, role: 'client' });
  if (member.error) throw member.error;
  const month = '2026-11';
  const date = `${month}-11`;
  const copy = await admin
    .from('workouts')
    .insert({ workspace_id: workspaceId, client_id: pastId, scheduled_on: date, name: workout })
    .select('id')
    .single();
  if (copy.error) throw copy.error;
  // Removed, as remove_client does it: a past_clients row and no membership.
  const past = await admin
    .from('past_clients')
    .insert({ workspace_id: workspaceId, user_id: pastId, email, first_name: 'Pat', last_name: lastName });
  if (past.error) throw past.error;
  const gone = await admin.from('workspace_members').delete().eq('workspace_id', workspaceId).eq('user_id', pastId);
  if (gone.error) throw gone.error;

  await signInAsCoach(page);
  // The section moves down when the rows above it fill in, so a tap at that moment can miss it: tap until it is open.
  const pastSection = page.getByRole('heading', { name: /Past clients \(\d+\)/ }).getByRole('button');
  await expect(async () => {
    if ((await pastSection.getAttribute('aria-expanded', { timeout: 5000 })) !== 'true') await pastSection.click({ timeout: 2000 });
    await expect(pastSection).toHaveAttribute('aria-expanded', 'true', { timeout: 1000 });
  }).toPass({ timeout: 20_000 });
  await page.getByRole('list', { name: 'Past clients' }).getByRole('link', { name: new RegExp(`^Pat ${lastName}`) }).click();
  await expect(page).toHaveURL(new RegExp(`/clients/${pastId}$`));
  await expect(page.getByText('Past client', { exact: true })).toBeVisible();

  await page.goto(`/clients/${pastId}?month=${month}`);
  await expect(page).toHaveURL(new RegExp(`/clients/${pastId}/training\\?month=${month}$`));
  await expect(page.getByText(/^Past client · removed /)).toBeVisible();
  // The day opens to read; its workout (not done, so no log to view) has no buttons.
  const shown = await openDay(page, date);
  await expect(shown.getByText(workout, { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Assign program' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Add workout to / })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '+ Add workout' })).toHaveCount(0);
  await expect(page.getByText('Assign a program to plan weeks at once', { exact: false })).toHaveCount(0);
  await expect(page.getByText(/^Nothing on .*'s calendar yet$/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: `Options for ${workout}` })).toHaveCount(0);
  await expect(shown.getByRole('button')).toHaveCount(0);
  await expect(shown.getByRole('link')).toHaveCount(0);

  const res = await page.goto(`/clients/${pastId}/workouts/${copy.data.id}`);
  expect(res?.status()).toBe(404);
});

test('a coach gets a 404 for someone who is not their client', async ({ page }) => {
  await signInAsCoach(page);
  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 });
  const coachId = data.users.find((u) => u.email === 'coach@demo.local')!.id;
  // A uuid address is the client page's prebuilt shell (always 200, the same for everyone): it reads the client in
  // the browser, finds none and says so, without a single row of anyone's data.
  for (const id of [randomUUID(), coachId]) {
    await page.goto(`/clients/${id}`);
    await expect(page.getByText('This page could not be found'), id).toBeVisible();
    await expect(page).toHaveTitle(/not (be )?found/i);
    await expect(page.getByRole('navigation', { name: 'Client sections' })).toHaveCount(0);
  }
  expect((await page.goto('/clients/not-a-uuid'))?.status()).toBe(404);
  const res = await page.goto(`/clients/${clientId}/workouts/${randomUUID()}`);
  expect(res?.status()).toBe(404);
});

/* ---------- Clarity update: header actions, empty state, day "+", date rules ---------- */

const SAVE_UNDONE = "Couldn't save that change, so it was undone. Please try again.";

async function openAddWorkout(page: Page) {
  await page.getByRole('button', { name: '+ Add workout', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a workout' });
  await expect(dialog).toBeVisible();
  return dialog;
}

test('the header has Assign program and + Add workout, with a hint', async ({ page }) => {
  await signInAsCoach(page);
  await page.goto(calendarUrl());
  await expect(page.getByRole('button', { name: 'Assign program', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '+ Add workout', exact: true })).toBeVisible();
  await expect(page.getByText('Assign a program to plan weeks at once, or add a single workout to any day.')).toBeVisible();
});

test('+ Add workout is the copper button until a workout is planned, then an outline', async ({ page }) => {
  const freshId = await freshClient('Copper', `Button${unique()}`);
  try {
    await signInAsCoach(page);
    await page.goto(calendarUrl(undefined, freshId));
    const today = await browserToday(page);
    const colour = (name: string) => page.getByRole('button', { name, exact: true }).evaluate((el) => getComputedStyle(el).backgroundColor);
    await expect(page.getByRole('button', { name: '+ Add workout', exact: true })).toBeVisible();
    expect(await colour('+ Add workout')).not.toBe(await colour('Assign program'));
    const planned = await admin.from('workouts').insert({ workspace_id: workspaceId, client_id: freshId, scheduled_on: addDays(today, 1), name: `Next ${unique()}` });
    if (planned.error) throw planned.error;
    await page.reload();
    await expect(page.getByRole('button', { name: '+ Add workout', exact: true })).toBeVisible();
    await expect.poll(async () => (await colour('+ Add workout')) === (await colour('Assign program'))).toBe(true);
  } finally {
    await admin.auth.admin.deleteUser(freshId);
  }
});

test('+ Add workout: set the date, then one tap on a workout adds it (no confirm step)', async ({ page }) => {
  const workout = `Header add ${unique()}`;
  created.workouts.push(workout);
  await signInAsCoach(page);
  await createWorkout(page, workout);
  await page.goto(calendarUrl());
  const today = await browserToday(page);
  const date = `${nextMonth(monthOf(today))}-12`;

  const dialog = await openAddWorkout(page);
  await expect((await dateField(dialog))).toHaveValue(today);
  await expect((await dateField(dialog))).toHaveAttribute('min', today);
  // There is no separate Add button any more.
  await expect(dialog.getByRole('button', { name: 'Add', exact: true })).toHaveCount(0);

  // Yesterday is refused, and the workouts can't be picked meanwhile.
  await (await dateField(dialog)).fill(addDays(today, -1));
  await expect(dialog.getByText('Pick today or a later date.')).toBeVisible();
  await dialog.getByLabel('Search workouts').fill(workout);
  await expect(dialog.getByRole('button', { name: workout, exact: true })).toBeDisabled();

  await (await dateField(dialog)).fill(date);
  await expect(dialog.getByText('Pick today or a later date.')).toHaveCount(0);
  await dialog.getByRole('button', { name: workout, exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(`Added ${workout} to ${fmt(date, true)}.`)).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeVisible();

  await page.goto(calendarUrl(monthOf(date)));
  await expect(await item(page, date, workout)).toHaveCount(1);
  const { data } = await admin.from('workouts').select('scheduled_on, assignment_id').eq('name', workout).eq('client_id', clientId);
  expect(data).toEqual([{ scheduled_on: date, assignment_id: null }]);
});

test('a client with nothing scheduled sees the two choice tiles, and each opens its dialog', async ({ page }) => {
  const lastName = `Fresh${unique()}`;
  const user = await admin.auth.admin.createUser({
    email: `fresh-${unique()}@example.com`,
    password: 'client-password-123',
    email_confirm: true,
    user_metadata: { first_name: 'Robin', last_name: lastName },
  });
  if (user.error) throw user.error;
  const freshId = user.data.user.id;
  created.users.push(freshId);
  const member = await admin.from('workspace_members').insert({ workspace_id: workspaceId, user_id: freshId, role: 'client' });
  if (member.error) throw member.error;

  await signInAsCoach(page);
  await page.goto(`/clients/${freshId}/training`);
  const empty = page.getByRole('region', { name: "Nothing on Robin's calendar yet" });
  await expect(empty).toBeVisible();
  // Each tile is named by its words, title first (so the name matches what is shown).
  const assignTile = empty.getByRole('button', { name: 'Assign a program Fill several weeks at once.', exact: true });
  const addTile = empty.getByRole('button', { name: 'Add a single workout Pick a day and a workout.', exact: true });

  await assignTile.click();
  const assign = page.getByRole('dialog', { name: 'Assign a program' });
  await expect(assign).toBeVisible();
  await assign.getByRole('button', { name: 'Cancel' }).click();
  await expect(assign).toBeHidden();

  await addTile.click();
  const add = page.getByRole('dialog', { name: 'Add a workout' });
  await expect(add).toBeVisible();
  await add.getByRole('button', { name: 'Cancel' }).click();
  await expect(add).toBeHidden();

  // Once something is on this month, the empty state goes.
  const today = await browserToday(page);
  const seeded = await admin
    .from('workouts')
    .insert({ workspace_id: workspaceId, client_id: freshId, scheduled_on: today, name: `First ${unique()}` });
  if (seeded.error) throw seeded.error;
  await page.goto(`/clients/${freshId}?month=${monthOf(today)}`);
  await expect(page.getByRole('heading', { level: 1, name: `Robin ${lastName}` })).toBeVisible();
  await expect(page.getByText(/^Nothing on .*'s calendar yet$/)).toHaveCount(0);
});

test('the selected day\'s "+" says which day it adds to; a past day has none', async ({ page }) => {
  await signInAsCoach(page);
  await page.goto(calendarUrl());
  const today = await browserToday(page);
  const yesterday = addDays(today, -1);
  const tomorrow = addDays(today, 1);

  // The same "+" in the card's corner with or without a workout on the day, and it names its day.
  await page.goto(calendarUrl(monthOf(today)));
  const add = (await openDay(page, today)).getByRole('button', { name: `Add workout to ${fmt(today, true)}`, exact: true });
  await expect(add).toHaveText('');
  const name = `Plus ${unique()}`;
  created.workouts.push(name);
  const w = await admin.from('workouts').insert({ workspace_id: workspaceId, client_id: clientId, scheduled_on: today, name });
  if (w.error) throw w.error;
  await page.reload();
  await expect(await item(page, today, name)).toBeVisible();
  await expect(add).toHaveAttribute('title', `Add workout to ${fmt(today, true)}`);
  await expect(add).toHaveText('');
  const box = (await add.boundingBox())!;
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);

  // From the keyboard it has the same name and opens that day's picker.
  await add.focus();
  await page.keyboard.press('Enter');
  const picker = page.getByRole('dialog', { name: fmt(today, true) });
  await expect(picker).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(picker).toBeHidden();
  await expect(add).toBeFocused();

  await page.goto(calendarUrl(monthOf(tomorrow)));
  await expect((await openDay(page, tomorrow)).getByRole('button', { name: `Add workout to ${fmt(tomorrow, true)}`, exact: true })).toHaveCount(1);

  await page.goto(calendarUrl(monthOf(yesterday)));
  await expect((await openDay(page, yesterday)).getByRole('button', { name: /^Add workout to / })).toHaveCount(0);
});

test('a program can start up to 7 days ago: 8 days is refused, 3 days is assigned with a note', async ({ page }) => {
  const lastName = `Late${unique()}`;
  const me = await freshClient('Lena', lastName);
  const workout = `Late start ${unique()}`;
  const program = `Late start prog ${unique()}`;
  created.workouts.push(workout);
  created.programs.push(program);
  // Seeded, not built in the editors: this test is about the start date. Building both through the UI took most of
  // the 30 s on a slow CI runner (23 s of it on a green run), and the assign itself then ran out of time.
  const workoutId = await seedLibraryWorkout(admin, workspaceId, workout);
  await seedProgram(admin, workspaceId, program, 1, [{ week: 1, day: 1, workoutId }]);
  await signInAsCoach(page);
  await page.goto(calendarUrl(undefined, me));
  const today = await browserToday(page);

  const dialog = await openAssign(page, program);
  await expect((await dateField(dialog, 'Start date'))).toHaveAttribute('min', addDays(today, -7));
  await (await dateField(dialog, 'Start date')).fill(addDays(today, -8));
  await expect(dialog.getByText('Programs can start up to 7 days ago.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Assign', exact: true })).toBeDisabled();

  await (await dateField(dialog, 'Start date')).fill(addDays(today, -3));
  await expect(dialog.getByText('Programs can start up to 7 days ago.')).toHaveCount(0);
  await expect(dialog.getByText('This start date is in the past. Workouts before today will show as missed later.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Assign', exact: true }).click();
  await expect(dialog).toBeHidden();

  const { data } = await admin.from('program_assignments').select('start_date').eq('program_name', program);
  expect(data).toEqual([{ start_date: addDays(today, -3) }]);
});

test('a missed past workout can be edited, moved to another day or deleted, but not dragged', async ({ page }) => {
  const workout = `Missed ${unique()}`;
  created.workouts.push(workout);
  await signInAsCoach(page);
  await page.goto(calendarUrl());
  const pastDate = addDays(await browserToday(page), -2);
  const seeded = await admin
    .from('workouts')
    .insert({ workspace_id: workspaceId, client_id: clientId, scheduled_on: pastDate, name: workout })
    .select('id')
    .single();
  if (seeded.error) throw seeded.error;

  await page.goto(calendarUrl(monthOf(pastDate)));
  const cell = await openDay(page, pastDate);
  await expect(cell.getByText(workout, { exact: true })).toBeVisible();
  await expect(await item(page, pastDate, workout)).toHaveCount(0);
  await openOptions(cell.getByRole('button', { name: `Options for ${workout}`, exact: true }));
  const menu = cell.getByRole('menu', { name: `Options for ${workout}` });
  // A missed workout can still be logged with the client (coach session logging), or edited.
  await expect(menu.getByRole('menuitem')).toHaveText(['Log session', 'Edit', 'Move to another day', 'Swap…', 'Copy to…', 'Save to Library', 'Delete']);
  await expect(menu.getByRole('menuitem', { name: 'View log' })).toHaveCount(0);
  await expect(menu.getByRole('menuitem', { name: 'Log session' })).toBeFocused();

  await menu.getByRole('menuitem', { name: 'Delete' }).click();
  const confirm = page.getByRole('alertdialog', { name: `Delete ${workout}?` });
  await confirm.getByRole('button', { name: 'Delete workout' }).click();
  await expect(confirm).toBeHidden();
  await expect(cell.getByText(workout, { exact: true })).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeVisible();

  await page.reload();
  await expect((await openDay(page, pastDate)).getByText(workout, { exact: true })).toHaveCount(0);
  const left = await admin.from('workouts').select('id').eq('id', seeded.data.id);
  expect(left.data).toEqual([]);
});

test('+ Add workout: a failed save is undone on the calendar with a message', async ({ page }) => {
  const workout = `Unclear ${unique()}`;
  created.workouts.push(workout);
  await signInAsCoach(page);
  await createWorkout(page, workout);
  const today = await browserToday(page);
  await page.goto(calendarUrl(monthOf(today)));

  // The save never reaches the server.
  const pageUrl = new RegExp(`/clients/${clientId}/training(\\?.*)?$`);
  await page.route(pageUrl, async (route) => {
    // The blank-exercise check before an assign (board WB2) always goes through: only the add itself is lost.
    if (isAssignCheck(route.request().postData())) return route.continue();
    if (route.request().method() !== 'POST') return route.continue();
    await route.fulfill({ status: 500, body: 'lost' });
  });
  const dialog = await openAddWorkout(page);
  await dialog.getByLabel('Search workouts').fill(workout);
  await dialog.getByRole('button', { name: workout, exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Couldn't save that change, so it was undone. Please try again.")).toBeVisible();
  await expect(await item(page, today, workout)).toHaveCount(0);
  await page.unroute(pageUrl);
  const { data } = await admin.from('workouts').select('id').eq('name', workout).eq('client_id', clientId);
  expect(data).toEqual([]);
});

test('+ Add workout: a save whose answer is lost but that landed is kept, not undone or added twice', async ({ page }) => {
  const workout = `Landed ${unique()}`;
  created.workouts.push(workout);
  await signInAsCoach(page);
  await createWorkout(page, workout);
  const today = await browserToday(page);
  await page.goto(calendarUrl(monthOf(today)));

  // The add reaches the server (which adds it), but the browser gets an error back.
  const pageUrl = new RegExp(`/clients/${clientId}/training(\\?.*)?$`);
  let lost = false;
  let answerLost!: () => void;
  const addLanded = new Promise<void>((resolve) => (answerLost = resolve));
  await page.route(pageUrl, async (route) => {
    // The blank-exercise check before an assign (board WB2) always goes through: only the add itself is lost.
    if (isAssignCheck(route.request().postData())) return route.continue();
    if (route.request().method() !== 'POST' || lost) return route.continue();
    lost = true;
    await route.fetch();
    await route.fulfill({ status: 500, body: 'lost' });
    answerLost();
  });
  const dialog = await openAddWorkout(page);
  await dialog.getByLabel('Search workouts').fill(workout);
  await dialog.getByRole('button', { name: workout, exact: true }).click();
  // The blank-exercise check, the add and the follow-up check are three server calls one after another: wait for the
  // add to land (and its answer to be lost) first, so the 5 s below is for the follow-up check alone.
  await addLanded;
  // The calendar asks the server, finds it, and keeps it.
  await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeVisible();
  await expect(page.getByText(SAVE_UNDONE)).toHaveCount(0);
  await expect(await item(page, today, workout)).toHaveCount(1);
  await page.unroute(pageUrl);
  const { data } = await admin.from('workouts').select('id').eq('name', workout).eq('client_id', clientId);
  expect(data).toHaveLength(1);
});

test('+ Add workout: when even the check fails, picking the same again reuses the id, so it is added once', async ({ page }) => {
  const workout = `Twice ${unique()}`;
  created.workouts.push(workout);
  await seedLibraryWorkout(admin, workspaceId, workout);
  await signInAsCoach(page);
  const today = await browserToday(page);
  await page.goto(calendarUrl(monthOf(today)));

  // The add lands but its answer is lost, and the follow-up check fails too.
  const pageUrl = new RegExp(`/clients/${clientId}/training(\\?.*)?$`);
  let posts = 0;
  let checkLost!: () => void;
  const bothLost = new Promise<void>((resolve) => (checkLost = resolve));
  await page.route(pageUrl, async (route) => {
    // The blank-exercise check before an assign (board WB2) always goes through: only the add itself is lost.
    if (isAssignCheck(route.request().postData())) return route.continue();
    if (route.request().method() !== 'POST' || posts >= 2) return route.continue();
    posts += 1;
    if (posts === 1) await route.fetch();
    await route.fulfill({ status: 500, body: 'lost' });
    if (posts === 2) checkLost();
  });
  let dialog = await openAddWorkout(page);
  await dialog.getByLabel('Search workouts').fill(workout);
  await dialog.getByRole('button', { name: workout, exact: true }).click();
  // The blank-exercise check, the add and the follow-up check are three server calls one after another (on a slow CI
  // runner over 5 s together): wait until the follow-up check's answer is lost too, so the 5 s below is for the
  // message alone.
  await bothLost;
  await expect(page.getByText(SAVE_UNDONE)).toBeVisible();
  await page.unroute(pageUrl);

  // The coach tries again: same workout, same day.
  dialog = await openAddWorkout(page);
  await dialog.getByLabel('Search workouts').fill(workout);
  await dialog.getByRole('button', { name: workout, exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeVisible();
  await page.reload();
  await expect(await item(page, today, workout)).toHaveCount(1);
  const { data } = await admin.from('workouts').select('id').eq('name', workout).eq('client_id', clientId);
  expect(data).toHaveLength(1);
});

test('Undo after moving the added workout: if the delete fails, it stays on the day it was moved to', async ({ page }) => {
  test.slow(); // Several full page loads: close to 30 s on a shared CI runner.
  const workout = `Undo moved ${unique()}`;
  created.workouts.push(workout);
  await signInAsCoach(page);
  await createWorkout(page, workout);
  const month = nextMonth(monthOf(await browserToday(page)));
  const first = `${month}-10`;
  const second = `${month}-12`;
  await page.goto(calendarUrl(month));
  await addFromLibrary(page, first, workout);
  await openOptions((await openDay(page, first)).getByRole('button', { name: `Options for ${workout}`, exact: true }));
  await (await openDay(page, first)).getByRole('menuitem', { name: 'Move to…' }).click();
  const move = page.getByRole('dialog', { name: `Move ${workout}` });
  await (await dateField(move)).fill(second);
  await moveButton(move).click();
  await expect(await item(page, second, workout)).toBeVisible();
  // The pop-up's history step is gone and the move has landed, so nothing still in flight can answer after Undo.
  await expect(page).not.toHaveURL(/[?&]sheet=/);
  await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeVisible();
  await expect.poll(async () => (await admin.from('workouts').select('scheduled_on').eq('name', workout).eq('client_id', clientId).single()).data?.scheduled_on).toBe(second);

  // Undo's delete fails.
  const pageUrl = new RegExp(`/clients/${clientId}/training(\\?.*)?$`);
  await page.route(pageUrl, async (route) =>
    route.request().method() === 'POST' ? route.fulfill({ status: 500, body: 'lost' }) : route.continue(),
  );
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.getByText(SAVE_UNDONE)).toBeVisible();
  await expect(await item(page, second, workout)).toBeVisible();
  await expect(await item(page, first, workout)).toHaveCount(0);
  await page.unroute(pageUrl);
});

const seededIds: string[] = [];
test.afterAll(async () => {
  if (seededIds.length) await admin.from('workouts').delete().in('id', seededIds);
});

test('a sectioned workout opened from the calendar shows its section headings', async ({ page }) => {
  const name = `Sectioned ${unique()}`;
  const sections = ['Warm-Up', 'Main', 'Finisher'].map((n) => ({ id: randomUUID(), name: n }));
  const [warm, main, fin] = sections.map((x) => x.id) as [string, string, string];
  await signInAsCoach(page);
  const today = await browserToday(page);
  const id = await seedSectionedWorkout(admin, {
    workspaceId, clientId, name, scheduledOn: today, sections,
    blocks: [
      { sectionId: warm, exercises: ['Barbell Deadlift'] },
      { sectionId: main, exercises: ['Barbell Squat'] },
      { sectionId: fin, choice: true, exercises: ['Cable Crossover', 'Barbell Squat'] },
    ],
  });
  seededIds.push(id);
  await page.goto(calendarUrl(monthOf(today)));
  await openOptions((await openDay(page, today)).getByRole('button', { name: `Options for ${name}`, exact: true }));
  await (await openDay(page, today)).getByRole('menuitem', { name: 'Edit' }).click();
  await expect(page).toHaveURL(new RegExp(`/clients/${clientId}/workouts/${id}$`));
  // In the builder each section heading is its name box.
  const boxes = page.getByRole('textbox', { name: 'Section name', exact: true });
  await expect(boxes).toHaveCount(3);
  expect(await boxes.evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value))).toEqual(['Warm-Up', 'Main', 'Finisher']);
});

test('assigning over days that already have workouts warns first, lists the days, and adds alongside only when asked', async ({ page }) => {
  // Its own client, so no other test's workouts are on these days.
  const user = await admin.auth.admin.createUser({
    email: `clash-${unique()}@example.com`,
    password: 'client-password-123',
    email_confirm: true,
    user_metadata: { first_name: 'Cleo', last_name: `Clash${unique()}` },
  });
  if (user.error) throw user.error;
  const cleo = user.data.user.id;
  created.users.push(cleo);
  const member = await admin.from('workspace_members').insert({ workspace_id: workspaceId, user_id: cleo, role: 'client' });
  if (member.error) throw member.error;

  // A 1-week program on days 1 and 3, built straight in the tables.
  const workout = `Clash lift ${unique()}`;
  const program = `Clash plan ${unique()}`;
  created.workouts.push(workout);
  created.programs.push(program);
  const lib = await admin.from('workouts').insert({ workspace_id: workspaceId, name: workout }).select('id').single();
  if (lib.error) throw lib.error;
  const prog = await admin.from('programs').insert({ workspace_id: workspaceId, name: program, weeks: 1 }).select('id').single();
  if (prog.error) throw prog.error;
  const slots = await admin.from('program_workouts').insert([1, 3].map((d) => ({ workspace_id: workspaceId, program_id: prog.data.id, workout_id: lib.data.id, week: 1, day: d })));
  if (slots.error) throw slots.error;

  await signInAsCoach(page);
  await page.goto(`/clients/${cleo}/training`);
  const monday = nextMonday(await browserToday(page));
  // Already on Cleo's calendar: something on the Wednesday (program day 3), nothing on the Monday.
  const taken = `Already there ${unique()}`;
  created.workouts.push(taken);
  const w = await admin.from('workouts').insert({ workspace_id: workspaceId, client_id: cleo, scheduled_on: addDays(monday, 2), name: taken });
  if (w.error) throw w.error;
  await page.reload();

  const dialog = await openAssign(page, program);
  const warning = dialog.getByRole('status').filter({ hasText: 'already has a workout' });
  await expect(warning).toContainText('1 day already has a workout for Cleo');
  await expect(warning.getByRole('listitem')).toHaveText([`${fmt(addDays(monday, 2), true)}: ${taken}`]);
  await expect(dialog.getByRole('button', { name: 'Assign', exact: true })).toHaveCount(0);

  // "Pick another date" puts the coach in the date box; a start that misses the Wednesday clears the warning.
  await dialog.getByRole('button', { name: 'Pick another date' }).click();
  await expect((await dateField(dialog, 'Start date'))).toBeFocused();
  await (await dateField(dialog, 'Start date')).fill(addDays(monday, 3));
  await expect(warning).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Assign', exact: true })).toBeVisible();

  // Back to Monday, and choose to add alongside: both workouts are on the Wednesday.
  await (await dateField(dialog, 'Start date')).fill(monday);
  await expect(warning).toBeVisible();
  await dialog.getByRole('button', { name: 'Add alongside' }).click();
  await expect(dialog).toBeHidden();
  const wed = await admin.from('workouts').select('name').eq('client_id', cleo).eq('scheduled_on', addDays(monday, 2)).order('name');
  expect(wed.data?.map((x) => x.name).sort()).toEqual([taken, workout].sort());

  // Cancel leaves the calendar alone.
  const before = await admin.from('workouts').select('id', { count: 'exact' }).limit(1).eq('client_id', cleo);
  const again = await openAssign(page, program);
  await expect(again.getByRole('status').filter({ hasText: 'already have a workout' })).toContainText('2 days already have a workout for Cleo');
  await again.getByRole('button', { name: 'Cancel' }).click();
  await expect(again).toBeHidden();
  const after = await admin.from('workouts').select('id', { count: 'exact' }).limit(1).eq('client_id', cleo);
  expect(after.count).toBe(before.count);
});

test('a missed workout is rescheduled with "Move to another day"; a done one offers View log and Delete', async ({ page }) => {
  test.slow(); // Several full page loads: close to 30 s on a shared CI runner.
  const missed = `Resched ${unique()}`;
  const done = `Finished ${unique()}`;
  created.workouts.push(missed, done);
  await signInAsCoach(page);
  await page.goto(calendarUrl());
  const today = await browserToday(page);
  const pastDate = addDays(today, -2);
  const target = addDays(today, 1);
  const rows = await admin
    .from('workouts')
    .insert([missed, done].map((name) => ({ workspace_id: workspaceId, client_id: clientId, scheduled_on: pastDate, name })))
    .select('id, name');
  if (rows.error) throw rows.error;
  const doneId = rows.data.find((r) => r.name === done)!.id;
  const logId = await seedLog(admin, {
    workspaceId, clientId, name: done, plannedWorkoutId: doneId, startedAt: `${pastDate}T12:00:00Z`, finishedAt: `${pastDate}T12:40:00Z`,
  });

  try {
    await page.goto(calendarUrl(monthOf(pastDate)));
    await clientPageSettled(page);
    const cell = await openDay(page, pastDate);
    await expect(cell.getByRole('listitem').filter({ hasText: missed }).getByText('Missed')).toBeVisible();
    await expect(cell.getByRole('listitem').filter({ hasText: done }).getByText('Missed')).toHaveCount(0);
    await openOptions(cell.getByRole('button', { name: `Options for ${missed}`, exact: true }));
    await cell.getByRole('menuitem', { name: 'Move to another day' }).click();
    const dialog = page.getByRole('dialog', { name: `Move ${missed}` });
    await expect((await dateField(dialog))).toHaveAttribute('min', today);
    // Its own (past) day can't be picked, so the dialog starts on today.
    await expect((await dateField(dialog))).toHaveValue(today);
    await expect(moveButton(dialog)).toBeEnabled();
    await (await dateField(dialog)).fill(target);
    await moveButton(dialog).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeVisible();
    const moved = await admin.from('workouts').select('scheduled_on').eq('name', missed).single();
    expect(moved.data?.scheduled_on).toBe(target);
    await page.goto(calendarUrl(monthOf(target)));
    await expect(await item(page, target, missed)).toBeVisible();
    await expect((await openDay(page, target)).getByRole('listitem').filter({ hasText: missed }).getByText('Missed')).toHaveCount(0);

    // The done one: View log, Edit results (its logged numbers), Delete; no move, and no editing its plan.
    await page.goto(calendarUrl(monthOf(pastDate)));
    await openOptions((await openDay(page, pastDate)).getByRole('button', { name: `Options for ${done}`, exact: true }));
    const menu = (await openDay(page, pastDate)).getByRole('menu', { name: `Options for ${done}` });
    await expect(menu.getByRole('menuitem')).toHaveText(['View log', 'Edit results', 'Copy to…', 'Save plan to Library', 'Save as done to Library', 'Delete']);
    await menu.getByRole('menuitem', { name: 'View log' }).click();
    await expect(page).toHaveURL(new RegExp(`/clients/${clientId}/logs/${logId}$`));
  } finally {
    await admin.from('workout_logs').delete().eq('id', logId);
  }
});

test('a done workout on today or later has no Move and is not draggable; the server refuses to move it too', async ({ page }) => {
  const lastName = `Done${unique()}`;
  const me = await freshClient('Dana', lastName);
  const name = `Done today ${unique()}`;
  await signInAsCoach(page);
  await page.goto(calendarUrl(undefined, me));
  const today = await browserToday(page);
  const w = await admin.from('workouts').insert({ workspace_id: workspaceId, client_id: me, scheduled_on: today, name }).select('id').single();
  if (w.error) throw w.error;
  const logId = await seedLog(admin, { workspaceId, clientId: me, name, plannedWorkoutId: w.data.id, startedAt: new Date(Date.now() - 3_600_000).toISOString(), finishedAt: new Date().toISOString() });
  try {
    await page.goto(calendarUrl(monthOf(today), me));
    await clientPageSettled(page);
    const cell = await openDay(page, today);
    await expect(cell.getByRole('link', { name: `View: ${name}`, exact: true })).toBeVisible();
    // The name is plain text (nothing to drag), and the menu offers View log, Edit results and Delete: no Move, and
    // its plan isn't edited (the log was done against it).
    await expect(await item(page, today, name)).toHaveCount(0);
    await openOptions(cell.getByRole('button', { name: `Options for ${name}`, exact: true }));
    await expect(cell.getByRole('menu', { name: `Options for ${name}` }).getByRole('menuitem')).toHaveText(['View log', 'Edit results', 'Copy to…', 'Save plan to Library', 'Save as done to Library', 'Delete']);
  } finally {
    await admin.from('workout_logs').delete().eq('id', logId);
  }
});

test('a month with only workouts the client added is not shown as an empty calendar', async ({ page }) => {
  const lastName = `Solo${unique()}`;
  const me = await freshClient('Sam', lastName);
  const name = `Own run ${unique()}`;
  await signInAsCoach(page);
  await page.goto(calendarUrl(undefined, me));
  const today = await browserToday(page);
  // Noon today in the browser's time zone: a fixed 11:00 UTC is already tomorrow east of UTC+13 (Kiritimati), and the
  // log would land on the next month's first day.
  const [startedAt, finishedAt] = await page.evaluate(() => {
    const noon = new Date();
    noon.setHours(12, 0, 0, 0);
    return [noon.toISOString(), new Date(noon.getTime() + 3_600_000).toISOString()];
  });
  const logId = await seedLog(admin, { workspaceId, clientId: me, name, startedAt, finishedAt });
  try {
    await page.goto(calendarUrl(monthOf(today), me));
    const own = (await openDay(page, today)).getByRole('listitem').filter({ hasText: name });
    await expect(own.getByText('Added by client', { exact: true })).toBeVisible();
    await expect(own.getByRole('link', { name: `View: ${name}`, exact: true })).toHaveAttribute('href', `/clients/${me}/logs/${logId}`);
    // It was never planned, so the week's numbers leave it out.
    await expect(page.getByTestId('week-summary')).toContainText('Nothing planned this week');
    await expect(page.getByRole('region', { name: "Nothing on Sam's calendar yet" })).toHaveCount(0);
  } finally {
    await admin.from('workout_logs').delete().eq('id', logId);
  }
});

test('clicking anywhere on a workout of the selected day opens it; dragging it does not', async ({ page }) => {
  const workout = `Clickable ${unique()}`;
  created.workouts.push(workout);
  await signInAsCoach(page);
  const month = nextMonth(monthOf(await browserToday(page)));
  const date = `${month}-12`;
  // Put on the day straight in the table: adding it is covered above ("+" on a day). Building a library workout and
  // adding it through the UI took most of the 30 s on a slow CI runner, before the click this test is about.
  await seedSectionedWorkout(admin, { workspaceId, clientId, name: workout, scheduledOn: date, sections: [], blocks: [{ exercises: ['Barbell Squat'] }] });
  await page.goto(calendarUrl(month));
  await expect(await item(page, date, workout)).toHaveCount(1);
  const card = (await openDay(page, date)).getByRole('listitem').filter({ hasText: workout });
  // The mouse clicks at a point on the screen: on a 720 px window the selected day can sit below the fold.
  await card.scrollIntoViewIfNeeded();
  // Click the card's bottom edge, under its buttons.
  const box = (await card.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height - 4);
  await expect(page).toHaveURL(new RegExp(`/clients/${clientId}/workouts/[0-9a-f-]{36}$`));
});

test('from the month view a workout can be dragged by its card body, not just its name', async ({ page }) => {
  const program = `Card drag plan ${unique()}`;
  const name = `Card drag ${unique()}`;
  created.programs.push(program);
  created.workouts.push(name);
  await signInAsCoach(page);
  const month = nextMonth(monthOf(await browserToday(page)));
  const d = (n: number) => `${month}-${String(n).padStart(2, '0')}`;
  const a = await admin.from('program_assignments').insert({ workspace_id: workspaceId, client_id: clientId, program_name: program, weeks: 3, start_date: d(5) }).select('id').single();
  if (a.error) throw a.error;
  const w = await admin.from('workouts').insert({ workspace_id: workspaceId, client_id: clientId, scheduled_on: d(10), name, assignment_id: a.data.id }).select('id').single();
  if (w.error) throw w.error;

  // A tall window keeps both days on screen, so dnd-kit doesn't auto-scroll mid-drag.
  await page.setViewportSize({ width: 1280, height: 1600 });
  await page.goto(calendarUrl(month));
  await expect(await item(page, d(10), name)).toBeVisible();
  // Grab the card by its program line, below the name button.
  const body = (await openDay(page, d(10))).getByRole('listitem').filter({ hasText: name }).getByText(program);
  await drag(page, body, dayTile(page, d(13)));
  await expect(await item(page, d(13), name)).toBeVisible();
  await expect(await item(page, d(10), name)).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeVisible();
  // It didn't open the workout either.
  await expect(page).toHaveURL(new RegExp(`/clients/${clientId}/training`));

  await page.reload();
  await expect(await item(page, d(13), name)).toBeVisible();
  const moved = await admin.from('workouts').select('scheduled_on').eq('id', w.data.id).single();
  expect(moved.data?.scheduled_on).toBe(d(13));
});
