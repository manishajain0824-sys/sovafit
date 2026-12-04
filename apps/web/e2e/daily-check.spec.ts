import { expect, test, type Page } from '@playwright/test';
import { seedLog, serviceClient, fillSignIn, expectHome } from './helpers';

// The coach's daily check: Home's Needs attention (a reason and actions on every row) and the Clients list (status,
// last workout, this week, program; search, filter, sort). Each test gets its own coach and workspace, so the groups
// and counts are exact and nothing else running alongside can change them. Dates are the machine's local dates, which
// is what the browser uses too.
const admin = serviceClient();
const unique = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;
const MS_DAY = 86_400_000;
const isoDay = (d: Date) => new Intl.DateTimeFormat('en-CA').format(d);
const dayOffset = (n: number) => isoDay(new Date(Date.now() + n * MS_DAY));
const PASSWORD = 'coach-password-123';

type Coach = { email: string; workspaceId: string; userIds: string[] };
const coaches: Coach[] = [];

test.afterAll(async () => {
  for (const c of coaches) {
    await admin.from('workout_logs').delete().eq('workspace_id', c.workspaceId);
    await admin.from('workouts').delete().eq('workspace_id', c.workspaceId);
    await admin.from('program_assignments').delete().eq('workspace_id', c.workspaceId);
    await admin.from('client_invites').delete().eq('workspace_id', c.workspaceId);
    await admin.from('workspace_members').delete().eq('workspace_id', c.workspaceId);
    await admin.from('workspaces').delete().eq('id', c.workspaceId);
    for (const id of c.userIds) await admin.auth.admin.deleteUser(id);
  }
});

async function newUser(email: string, firstName: string, lastName: string): Promise<string> {
  const u = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true, user_metadata: { first_name: firstName, last_name: lastName } });
  if (u.error) throw u.error;
  return u.data.user.id;
}

async function newCoach(): Promise<Coach> {
  const email = `daily-coach-${unique()}@example.com`;
  const coachId = await newUser(email, 'Daisy', 'Coach');
  const ws = await admin.from('workspaces').insert({ name: `Daily Check ${unique()}` }).select('id').single();
  if (ws.error) throw ws.error;
  const m = await admin.from('workspace_members').insert({ workspace_id: ws.data.id, user_id: coachId, role: 'owner' });
  if (m.error) throw m.error;
  const coach = { email, workspaceId: ws.data.id, userIds: [coachId] };
  coaches.push(coach);
  return coach;
}

// Joined 20 days ago by default: under 30, so "Body scans 30+ days" (covered in body-scans.spec) stays out of this list.
async function addClient(coach: Coach, firstName: string, lastName: string, joinedDaysAgo = 20): Promise<string> {
  const id = await newUser(`daily-${unique()}@example.com`, firstName, lastName);
  coach.userIds.push(id);
  const m = await admin.from('workspace_members').insert({
    workspace_id: coach.workspaceId,
    user_id: id,
    role: 'client',
    created_at: new Date(Date.now() - joinedDaysAgo * MS_DAY).toISOString(),
  });
  if (m.error) throw m.error;
  return id;
}

async function plan(coach: Coach, clientId: string, daysFromToday: number, name = 'Session'): Promise<string> {
  const r = await admin.from('workouts').insert({ workspace_id: coach.workspaceId, client_id: clientId, scheduled_on: dayOffset(daysFromToday), name }).select('id').single();
  if (r.error) throw r.error;
  return r.data.id;
}

async function finish(coach: Coach, clientId: string, workoutId: string | null, daysAgo: number, status: 'completed' | 'discarded' | 'in_progress' = 'completed') {
  const at = new Date(Date.now() - daysAgo * MS_DAY);
  return seedLog(admin, {
    workspaceId: coach.workspaceId,
    clientId,
    name: 'Session',
    plannedWorkoutId: workoutId,
    status,
    startedAt: new Date(at.getTime() - 3_600_000).toISOString(),
    finishedAt: status === 'in_progress' ? null : at.toISOString(),
  });
}

async function assign(coach: Coach, clientId: string, programName: string, startDaysFromToday: number, weeks: number) {
  const a = await admin.from('program_assignments').insert({ workspace_id: coach.workspaceId, client_id: clientId, program_name: programName, weeks, start_date: dayOffset(startDaysFromToday) });
  if (a.error) throw a.error;
}

/** A pending invite (straight into the table: these tests never send email). */
async function invite(coach: Coach) {
  const r = await admin.from('client_invites').insert({
    workspace_id: coach.workspaceId,
    created_by: coach.userIds[0]!,
    email: `invited-${unique()}@example.com`,
    first_name: 'Ivy',
    last_name: 'Invited',
    token_hash: `test-${unique()}`,
  });
  if (r.error) throw r.error;
}

async function signIn(page: Page, coach: Coach) {
  await fillSignIn(page, coach.email, PASSWORD);
  await expectHome(page);
}

/**
 * Five clients, one per situation:
 * - Rowan Run missed the last 2 (yesterday and the day before).
 * - Olive Once missed 1 two days ago, did yesterday's, and has tomorrow planned.
 * - Enid Ending's program ends in 3 days.
 * - Nell Nothing has no plan at all.
 * - Quinn Quiet has tomorrow planned and missed nothing, but last trained 8 days ago.
 * - Sami Steady did yesterday's, has tomorrow planned, and set personal bests today.
 */
async function seedFive(coach: Coach) {
  const run = await addClient(coach, 'Rowan', 'Run');
  await plan(coach, run, -2);
  await plan(coach, run, -1);
  await plan(coach, run, 1);

  const once = await addClient(coach, 'Olive', 'Once');
  const missed = await plan(coach, once, -2);
  await finish(coach, once, missed, 2, 'discarded'); // a discarded log is not "done"
  await finish(coach, once, await plan(coach, once, -1), 1);
  await plan(coach, once, 1);

  const ending = await addClient(coach, 'Enid', 'Ending');
  await assign(coach, ending, 'Strength Block', -3, 1);
  await plan(coach, ending, 1);
  await finish(coach, ending, null, 1);

  const quiet = await addClient(coach, 'Quinn', 'Quiet');
  await finish(coach, quiet, null, 8);
  await plan(coach, quiet, 1);

  const nothing = await addClient(coach, 'Nell', 'Nothing', 2);

  const steady = await addClient(coach, 'Sami', 'Steady');
  await finish(coach, steady, await plan(coach, steady, -1), 1);
  await plan(coach, steady, 0); // today, not done yet: not missed
  await plan(coach, steady, 2);
  await assign(coach, steady, 'Hypertrophy 8', -14, 8);
  const today = await finish(coach, steady, null, 0);
  const squat = await admin.from('exercises').select('id').eq('name', 'Barbell Squat').is('workspace_id', null).limit(1).single();
  if (squat.error) throw squat.error;
  const now = new Date().toISOString();
  const award = await admin.from('awards').insert({
    log_id: today,
    client_id: steady,
    workspace_id: coach.workspaceId,
    result: { ladder: null, drop: null, rare: [], landmarks: [], milestone: null, prs: [{ exerciseId: squat.data.id, kind: 'heaviest', valueKg: 100, reps: 5, logId: today, achievedAt: now }] },
  });
  if (award.error) throw award.error;
  return { run, once, ending, nothing, quiet, steady };
}

test('a coach with only on-track clients sees "Everyone\'s on track"', async ({ page }) => {
  const coach = await newCoach();
  const c = await addClient(coach, 'Tess', 'Track');
  await finish(coach, c, await plan(coach, c, -1), 1);
  await plan(coach, c, 1);
  await signIn(page, coach);
  const attention = page.getByRole('region', { name: 'Needs attention' });
  await expect(attention.getByText("Everyone's on track.")).toBeVisible();
  await expect(attention.getByRole('listitem')).toHaveCount(0);
  // Nothing to act on: no filter chips, no View all, no fix links (the card's own collapse control stays).
  await expect(attention.getByRole('group', { name: 'Filter Needs attention' })).toHaveCount(0);
  await expect(attention.getByRole('button', { name: /^View all/ })).toHaveCount(0);
  await expect(attention.getByRole('link')).toHaveCount(0);
});

test('Home lists every client who needs something once, most urgent first, with a reason line and one fix', async ({ page }) => {
  const coach = await newCoach();
  const ids = await seedFive(coach);
  await signIn(page, coach);
  const attention = page.getByRole('region', { name: 'Needs attention' });
  await expect(attention.getByText("Everyone's on track.")).toHaveCount(0);
  await expect(attention.getByRole('heading', { name: 'Needs attention 5' })).toBeVisible();

  // One combined list: misses first, then plans running out, then quiet. New bests are a celebration, not listed.
  // The redesigned Home shows the first 4 rows; "View all 5" in the heading shows the rest.
  const rows = attention.getByRole('list', { name: 'Clients who need attention' }).getByRole('listitem');
  await expect(rows).toHaveCount(4);
  await attention.getByRole('button', { name: 'View all 5' }).click();
  await expect(rows).toHaveCount(5);
  // Each row starts with the initials avatar (TH8), then the name.
  await expect(rows).toHaveText([/^[A-Z]{2}Rowan Run/, /^[A-Z]{2}Olive Once/, /^[A-Z]{2}Enid Ending/, /^[A-Z]{2}Nell Nothing/, /^[A-Z]{2}Quinn Quiet/]);
  await expect(attention.getByText('Sami Steady')).toHaveCount(0);

  const row = (name: string) => rows.filter({ hasText: name });
  const twoDaysAgo = new Intl.DateTimeFormat('en-GB', { weekday: 'long' }).format(new Date(Date.now() - 2 * MS_DAY));
  const inThree = new Intl.DateTimeFormat('en-GB', { weekday: 'long' }).format(new Date(Date.now() + 3 * MS_DAY));
  await expect(row('Rowan Run')).toContainText('Missed 2 workouts in a row');
  await expect(row('Olive Once')).toContainText(`Missed ${twoDaysAgo}`);
  await expect(row('Enid Ending')).toContainText(`Program ends ${inThree} · nothing after`);
  await expect(row('Nell Nothing')).toContainText('Nothing planned in the next 7 days');
  await expect(row('Quinn Quiet')).toContainText('No workout in 8 days');

  // Each row has exactly one fix: Message for a miss or a quiet client, Assign when the plan runs out.
  // (The row itself is a link too: it opens the client.)
  for (const r of await rows.all()) await expect(r.getByRole('link', { name: /^(Message|Assign to|Add scan for) / })).toHaveCount(1);
  await expect(row('Rowan Run').getByRole('link', { name: 'Message Rowan Run' })).toHaveAttribute('href', `/messages/${ids.run}`);
  await expect(row('Quinn Quiet').getByRole('link', { name: 'Message Quinn Quiet' })).toHaveAttribute('href', `/messages/${ids.quiet}`);
  await expect(row('Enid Ending').getByRole('link', { name: 'Assign to Enid Ending' })).toHaveAttribute('href', `/clients/${ids.ending}/training`);

  // Filter chips are real toggle buttons; only chips with something in them show.
  const chips = attention.getByRole('group', { name: 'Filter Needs attention' }).getByRole('button');
  await expect(chips).toHaveText(['All 5', 'Missed 2', 'Plan ending 1']);
  await expect(chips.first()).toHaveAttribute('aria-pressed', 'true');
  await chips.filter({ hasText: 'Missed' }).click();
  await expect(chips.filter({ hasText: 'Missed' })).toHaveAttribute('aria-pressed', 'true');
  await expect(chips.first()).toHaveAttribute('aria-pressed', 'false');
  await expect(rows).toHaveText([/^[A-Z]{2}Rowan Run/, /^[A-Z]{2}Olive Once/]);
  await chips.filter({ hasText: 'Plan ending' }).click();
  await expect(rows).toHaveText([/^[A-Z]{2}Enid Ending/]);
  // Back to All: the first 4 again, View all for the rest.
  await chips.first().click();
  await expect(rows).toHaveCount(4);
  await attention.getByRole('button', { name: 'View all 5' }).click();
  await expect(rows).toHaveCount(5);

  // Assign opens Training, and nothing pops up by itself.
  await row('Nell Nothing').getByRole('link', { name: 'Assign to Nell Nothing' }).click();
  await expect(page).toHaveURL(new RegExp(`/clients/${ids.nothing}/training$`));
  await expect(page.getByRole('heading', { name: 'Training' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

/** Days since Monday (0 on a Monday): how many of the last few days fall in this week. */
const sinceMonday = () => (new Date().getDay() + 6) % 7;
const longWeekday = (n: number) => new Intl.DateTimeFormat('en-GB', { weekday: 'long' }).format(new Date(Date.now() + n * MS_DAY));

/** seedFive plus Tina Training, who is logging today's workout right now, and a pending invite. */
async function seedList(coach: Coach) {
  const ids = await seedFive(coach);
  const training = await addClient(coach, 'Tina', 'Training');
  await finish(coach, training, await plan(coach, training, 0), 0, 'in_progress');
  await invite(coach);
  // Misses this week: Rowan missed 2 and 1 days ago, Olive 2 days ago (only the days since Monday count).
  const rowanMissed = Math.min(2, sinceMonday());
  const oliveMissed = sinceMonday() >= 2 ? 1 : 0;
  return { ...ids, training, rowanMissed, oliveMissed };
}

test('the Clients list shows a status line, last workout, this week, 4 weeks and plan for each client, with no hydration errors', async ({ page }) => {
  const messages: string[] = [];
  page.on('console', (m) => messages.push(m.text()));
  // A production build reports hydration mismatches as minified React errors (#418, #423, #425) on pageerror.
  page.on('pageerror', (e) => messages.push(e.message));
  const coach = await newCoach();
  const ids = await seedList(coach);
  await signIn(page, coach);
  await page.goto('/clients');
  // The count is clients (7); the invite waits under its own chip.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Clients 7');
  const list = page.getByRole('list', { name: 'Clients', exact: true });
  const rowOf = (name: string) => list.getByRole('listitem').filter({ hasText: name });

  // Status: one chip per row (plus "Training now" / "Plan ends …" where they apply).
  await expect(rowOf('Tina Training')).toContainText('Training now');
  if (ids.rowanMissed > 0) await expect(rowOf('Rowan Run')).toContainText(`Missed ${ids.rowanMissed}`);
  if (ids.oliveMissed > 0) await expect(rowOf('Olive Once')).toContainText('Missed 1');
  await expect(rowOf('Enid Ending')).toContainText(`Plan ends ${longWeekday(3)}`);
  await expect(rowOf('Nell Nothing')).toContainText('Nothing planned');
  await expect(rowOf('Sami Steady')).toContainText('On track');

  // Last workout and 4 weeks (columns with headers on a laptop).
  await expect(page.getByText('4 weeks', { exact: true })).toBeVisible();
  await expect(rowOf('Sami Steady')).toContainText('Today · Session');
  await expect(rowOf('Olive Once')).toContainText('Yesterday · Session');
  await expect(rowOf('Nell Nothing')).toContainText('None yet');
  await expect(rowOf('Rowan Run')).toContainText('0%');
  await expect(rowOf('Olive Once')).toContainText('50%');
  await expect(rowOf('Sami Steady')).toContainText('100%');
  await expect(rowOf('Sami Steady')).toContainText(/\d of \d this week/);
  await expect(rowOf('Sami Steady').getByText('(1 of 1 done)')).toBeAttached();

  // Plan: the program and its end; "nothing after" when it ends this week; a quiet Assign when nothing is planned.
  await expect(rowOf('Sami Steady')).toContainText('Hypertrophy 8');
  await expect(rowOf('Sami Steady')).toContainText(/ends \d{1,2} \w{3}/);
  await expect(rowOf('Enid Ending')).toContainText('Strength Block');
  await expect(rowOf('Enid Ending')).toContainText('nothing after');
  // Assign asks Program or Workout (and the row has no ⋯ any more: both ways to start are in Assign).
  await expect(rowOf('Nell Nothing').getByRole('button', { name: /^More for/ })).toHaveCount(0);
  await rowOf('Nell Nothing').getByRole('button', { name: 'Assign to Nell Nothing' }).click();
  const assignMenu = page.getByRole('menu', { name: 'Assign to Nell Nothing' });
  await expect(assignMenu.getByRole('menuitem')).toHaveText([/^Program/, /^Workout/]);
  await assignMenu.getByRole('menuitem', { name: /^Workout/ }).click();
  await expect(page).toHaveURL(new RegExp(`/clients/${ids.nothing}/training`));
  await expect(page.getByRole('dialog', { name: 'Add a workout' })).toBeVisible();
  await page.goto('/clients');

  // The pending invite has its own short row, under Invited (the list opens on Active).
  const inviteRow = (name: string) => page.getByRole('list', { name: 'Invites', exact: true }).getByRole('listitem').filter({ hasText: name });
  await expect(page.getByRole('listitem').filter({ hasText: 'Ivy Invited' })).toHaveCount(0);
  await page.getByRole('group', { name: 'Filter clients' }).getByRole('button', { name: /^Invited/ }).click();
  const ivy = inviteRow('Ivy Invited');
  await expect(ivy).toContainText('Invited today');
  await expect(ivy).not.toContainText('Not joined yet');

  // The chip is kept in the address, so a reload stays on Invited.
  await page.reload();
  await expect(page).toHaveURL(/[?&]filter=invited/);
  await expect(inviteRow('Ivy Invited')).toContainText('Invited today');
  await page.getByRole('group', { name: 'Filter clients' }).getByRole('button', { name: /^Active/ }).click();
  await expect(page).toHaveURL(/\/clients$/);
  await expect(rowOf('Sami Steady')).toContainText('On track');
  expect(messages.filter((t) => /hydrat|#418|#423|#425/i.test(t))).toEqual([]);

  // The whole row opens the client: a tap on the last-workout column lands on it.
  await rowOf('Quinn Quiet').getByText(/Session|None yet/).locator('visible=true').first().click();
  await expect(page).toHaveURL(new RegExp(`/clients/${ids.quiet}$`));
});

test('Assign on a row with nothing planned asks Program or Workout, then opens that pop-up on their Training page', async ({ page }) => {
  const coach = await newCoach();
  const nothing = await addClient(coach, 'Nell', 'Nothing', 2);
  await signIn(page, coach);
  await page.goto('/clients');
  await page.getByRole('button', { name: 'Assign to Nell Nothing' }).click();
  await page.getByRole('menu', { name: 'Assign to Nell Nothing' }).getByRole('menuitem', { name: /^Program/ }).click();
  await expect(page).toHaveURL(new RegExp(`/clients/${nothing}/training`));
  await expect(page.getByRole('dialog', { name: 'Assign a program' })).toBeVisible();
  // Once open, the address no longer asks for it, so a reload doesn't open it again.
  await expect(page).not.toHaveURL(/add=/);
});

test('Clients search filters as you type, chips filter, and sort reorders', async ({ page }) => {
  const coach = await newCoach();
  const ids = await seedList(coach);
  await signIn(page, coach);
  await page.goto('/clients');
  const table = page.getByRole('main');
  const names = () =>
    table.locator('[data-client-id]').evaluateAll((rows) => rows.map((r) => r.querySelector('a [class*="_listRowTitle"]')?.textContent ?? ''));
  const filters = page.getByRole('group', { name: 'Filter clients' });

  // The result line is always there (a live region), and says so when nothing is filtered.
  await expect(page.getByRole('status').filter({ hasText: 'Showing all 7 active' })).toBeAttached();

  // Only chips with someone in them, each with its count. The list opens on Active (clients, not invites).
  const missed = (ids.rowanMissed > 0 ? 1 : 0) + (ids.oliveMissed > 0 ? 1 : 0);
  await expect(filters.getByRole('button')).toHaveText([
    'Active 7',
    ...(missed > 0 ? [`Missed this week ${missed}`] : []),
    'Invited 1',
    'Nothing planned 1',
    'Plan ending 1',
  ]);
  await expect(filters.getByRole('button', { name: /^Active/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(table.getByRole('listitem').filter({ hasText: 'Ivy Invited' })).toHaveCount(0);

  // Default sort: most recent workout first, never-trained last (by name).
  await expect.poll(names).toEqual(['Sami Steady', 'Enid Ending', 'Olive Once', 'Quinn Quiet', 'Nell Nothing', 'Rowan Run', 'Tina Training']);

  // Search: part of a name, any case, as you type.
  const search = page.getByRole('searchbox', { name: 'Search clients' });
  await search.pressSequentially('ste');
  await expect.poll(names).toEqual(['Sami Steady']);
  // A search looks through everyone (clients and invites), whatever chip is picked.
  await expect(page.getByRole('status').filter({ hasText: 'Showing 1 of 8' })).toBeAttached();
  // The shared smart search forgives typos and takes words in any order.
  await search.fill('steddy');
  await expect.poll(names).toEqual(['Sami Steady']);
  await search.fill('training tina');
  await expect.poll(names).toEqual(['Tina Training']);
  await search.fill('zzz');
  await expect(table.getByText('No clients match “zzz”')).toBeVisible();
  await search.fill('');

  // Chips are real toggle buttons.
  const chip = (name: RegExp) => filters.getByRole('button', { name });
  await chip(/^Plan ending/).click();
  await expect(chip(/^Plan ending/)).toHaveAttribute('aria-pressed', 'true');
  await expect(chip(/^Active/)).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(names).toEqual(['Enid Ending']);
  await expect(table.getByRole('listitem').filter({ hasText: 'Ivy Invited' })).toHaveCount(0);
  await chip(/^Nothing planned/).click();
  await expect.poll(names).toEqual(['Nell Nothing']);
  if (missed > 0) {
    await chip(/^Missed this week/).click();
    await expect.poll(async () => (await names()).length).toBe(missed);
  }
  await chip(/^Invited/).click();
  await expect.poll(names).toEqual([]);
  await expect(table.getByRole('listitem').filter({ hasText: 'Ivy Invited' })).toBeVisible();
  // The invite search also matches the email.
  await search.fill('example');
  await expect(table.getByRole('listitem').filter({ hasText: 'Ivy Invited' })).toBeVisible();
  await search.fill('');
  await chip(/^Active/).click();
  await expect(page.getByRole('status').filter({ hasText: 'Showing all 7 active' })).toBeAttached();

  // Sort: by name; lowest 4-week completion first (nothing due last); soonest plan end first (none last).
  const sort = page.getByLabel('Sort:');
  await sort.selectOption('name');
  await expect.poll(names).toEqual(['Enid Ending', 'Nell Nothing', 'Olive Once', 'Quinn Quiet', 'Rowan Run', 'Sami Steady', 'Tina Training']);
  await sort.selectOption('completion');
  await expect.poll(async () => (await names()).slice(0, 3)).toEqual(['Rowan Run', 'Olive Once', 'Sami Steady']);
  await sort.selectOption('plan_end');
  await expect.poll(async () => (await names()).slice(0, 2)).toEqual(['Enid Ending', 'Sami Steady']);
});

test('on iPad portrait the Clients list is plain rows with a meta line; wide, a table with column headers', async ({ page }, testInfo) => {
  const coach = await newCoach();
  await seedList(coach);
  await page.setViewportSize({ width: 820, height: 1180 });
  await signIn(page, coach);
  await page.goto('/clients');
  const row = page.getByRole('list', { name: 'Clients', exact: true }).getByRole('listitem').filter({ hasText: 'Sami Steady' });
  await expect(row).toBeVisible();
  // The filter chips are one row (never stacked), under the search box.
  const chips = page.getByRole('group', { name: 'Filter clients' }).getByRole('button');
  const ys = await chips.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().y)));
  expect(new Set(ys).size).toBe(1);
  await expect(page.getByText('4 weeks', { exact: true })).toBeHidden();
  const width = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(width).toBeLessThanOrEqual(0);
  // Kept in the CI report, so a reviewer can see both layouts without running the app.
  await testInfo.attach('clients-820', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });

  // Laptop / iPad landscape: column headers, still no sideways scroll.
  await page.setViewportSize({ width: 1194, height: 834 });
  await expect(page.getByText('4 weeks', { exact: true })).toBeVisible();
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(wide).toBeLessThanOrEqual(0);
  await testInfo.attach('clients-1194', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });

  // The invite window with a program picked, and the single-workout picker.
  await page.getByRole('button', { name: 'Invite client', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Invite a client' });
  await dialog.getByLabel('First name').fill('Sam');
  await dialog.getByRole('button', { name: 'Single workout', exact: true }).click();
  await testInfo.attach('invite-1194', { body: await page.screenshot(), contentType: 'image/png' });
});

test('on an iPhone each client is a plain row: avatar, full name (up to 2 lines), one chip, and Assign when nothing is planned', async ({ page }, testInfo) => {
  test.slow();
  const coach = await newCoach();
  const ids = await seedList(coach);
  const long = await addClient(coach, 'Alexandria', 'Montgomery-Wellington');
  await plan(coach, long, 1);
  await page.setViewportSize({ width: 375, height: 667 });
  await signIn(page, coach);
  await page.goto('/clients');
  const width = page.viewportSize()!.width;
  const list = page.getByRole('list', { name: 'Clients', exact: true });
  const rowOf = (name: string) => list.getByRole('listitem').filter({ hasText: name });

  // Search first, then the filter chips under it; the list opens on Active.
  const search = page.getByRole('searchbox', { name: 'Search clients' });
  const filters = page.getByRole('group', { name: 'Filter clients' });
  expect((await search.boundingBox())!.y).toBeLessThan((await filters.boundingBox())!.y);
  await expect(filters.getByRole('button', { name: /^Active/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Invite client', exact: true })).toHaveText('+ Invite', { useInnerText: true });

  // One chip each; the details stay on the client page.
  await expect(rowOf('Sami Steady').getByText('On track', { exact: true }).locator('visible=true')).toHaveCount(1);
  await expect(rowOf('Nell Nothing').getByText('Nothing planned', { exact: true }).locator('visible=true')).toHaveCount(1);
  if (ids.rowanMissed > 0) await expect(rowOf('Rowan Run').getByText(`Missed ${ids.rowanMissed}`, { exact: true }).locator('visible=true')).toHaveCount(1);
  await expect(rowOf('Sami Steady').getByText('Hypertrophy 8')).toBeHidden();

  // A long name is shown in full (two lines), not cut to a few letters; nothing runs off the screen.
  const longName = rowOf('Alexandria').getByText('Alexandria Montgomery-Wellington', { exact: true });
  expect(await longName.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
  for (const name of ['Sami Steady', 'Nell Nothing', 'Alexandria']) {
    const box = (await rowOf(name).boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(width);
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await testInfo.attach('clients-375', { body: await page.screenshot(), contentType: 'image/png' });

  // Smart search: a typo still finds them.
  await search.fill('steddy');
  await expect(list.locator('[data-client-id]')).toHaveCount(1);
  await expect(rowOf('Sami Steady')).toBeVisible();
  await search.fill('');

  // Invited: Resend on the row; Cancel invite… (red) in ⋯, and it still asks first.
  await filters.getByRole('button', { name: /^Invited/ }).click();
  const ivy = page.getByRole('list', { name: 'Invites', exact: true }).getByRole('listitem').filter({ hasText: 'Ivy Invited' });
  await expect(ivy.getByText('Invited today', { exact: true })).toBeVisible();
  await expect(ivy.getByRole('button', { name: /^Resend invite to/ })).toBeVisible();
  await ivy.getByRole('button', { name: 'More for Ivy Invited' }).click();
  const menu = page.getByRole('menu', { name: 'More for Ivy Invited' });
  await expect(menu.getByRole('menuitem')).toHaveText(['Cancel invite…']);
  await testInfo.attach('clients-invited-375', { body: await page.screenshot(), contentType: 'image/png' });
  await menu.getByRole('menuitem', { name: 'Cancel invite…' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Cancel this invite?' });
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(confirm).toBeHidden();
  await expect(ivy).toBeVisible();

  // Nothing planned: a quiet Assign; on a phone its choices are an action sheet, then the assign dialog.
  await filters.getByRole('button', { name: /^Active/ }).click();
  await rowOf('Nell Nothing').getByRole('button', { name: 'Assign to Nell Nothing' }).click();
  await page.getByRole('menu', { name: 'Assign to Nell Nothing' }).getByRole('menuitem', { name: /^Program/ }).click();
  await expect(page).toHaveURL(new RegExp(`/clients/${ids.nothing}/training`));
  await expect(page.getByRole('dialog', { name: 'Assign a program' })).toBeVisible();

  // Anywhere else on a row opens the client.
  await page.goto('/clients');
  await rowOf('Sami Steady').getByText('On track', { exact: true }).locator('visible=true').click();
  await expect(page).toHaveURL(new RegExp(`/clients/${ids.steady}$`));
});

test('on an iPhone, search finds an invited person while Active is selected', async ({ page }) => {
  test.slow();
  const coach = await newCoach();
  await seedList(coach);
  await page.setViewportSize({ width: 375, height: 667 });
  await signIn(page, coach);
  await page.goto('/clients');
  const table = page.getByRole('main');
  const ivy = table.getByRole('listitem').filter({ hasText: 'Ivy Invited' });
  const active = page.getByRole('group', { name: 'Filter clients' }).getByRole('button', { name: /^Active/ });
  await expect(active).toHaveAttribute('aria-pressed', 'true');
  await expect(ivy).toHaveCount(0);

  // Typing searches clients and invites alike (typos forgiven); the invite keeps its chip and ⋯ menu.
  const search = page.getByRole('searchbox', { name: 'Search clients' });
  await search.fill('ivvy');
  await expect(ivy).toBeVisible();
  await expect(table.locator('[data-client-id]')).toHaveCount(0);
  await expect(ivy.getByText('Invited today', { exact: true })).toBeVisible();
  await ivy.getByRole('button', { name: 'More for Ivy Invited' }).click();
  await expect(page.getByRole('menu', { name: 'More for Ivy Invited' }).getByRole('menuitem')).toHaveText(['Cancel invite…']);
  await page.keyboard.press('Escape');

  // Their email matches too.
  await search.fill('example');
  await expect(ivy).toBeVisible();

  // Clearing the box goes back to the picked chip.
  await search.fill('');
  await expect(ivy).toHaveCount(0);
  await expect(active).toHaveAttribute('aria-pressed', 'true');
  await expect(table.getByRole('listitem').filter({ hasText: 'Sami Steady' })).toBeVisible();
});
