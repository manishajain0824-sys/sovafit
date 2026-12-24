import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { demoWorkspace, freshClient } from './assign-helpers';
import { seedLoggerWorkout, serviceClient, signInAsCoach } from './helpers';

// The same live session open in two tabs (or two devices): whatever one tab typed while it was behind, slow or
// offline, the other tab's saved numbers and notes survive, and both show. A tab with unsaved edits is always one
// revision above the server copy it knows (session-copy.ts), so it can never outrank a save it has not seen.
// Fictional clients, own rows only.
const admin = serviceClient();
const created: { workouts: string[]; users: string[] } = { workouts: [], users: [] };
let workspaceId: string;

test.beforeAll(async () => {
  workspaceId = await demoWorkspace(admin);
});
test.afterAll(async () => {
  if (created.workouts.length) {
    await admin.from('workout_logs').delete().in('workout_id', created.workouts);
    await admin.from('workouts').delete().in('id', created.workouts);
  }
  for (const id of created.users) await admin.auth.admin.deleteUser(id);
});

test.use({ viewport: { width: 1280, height: 900 } });
test.beforeEach(() => {
  test.slow();
});

/** A started session with every save done, open in two tabs that both show it. */
async function twoTabs(page: Page, context: BrowserContext): Promise<{ a: Page; b: Page; workoutId: string }> {
  const clientId = await freshClient(admin, workspaceId, 'Maya', 'Tabs');
  created.users.push(clientId);
  const today = await page.evaluate(() => new Intl.DateTimeFormat('en-CA').format(new Date()));
  const workoutId = await seedLoggerWorkout(admin, { workspaceId, clientId, scheduledOn: today });
  created.workouts.push(workoutId);
  await signInAsCoach(page);
  await page.goto(`/clients/${clientId}/log/${workoutId}`);
  await page.getByRole('button', { name: 'Start session' }).click();
  await expect(page.getByText('All changes saved').first()).toBeVisible({ timeout: 30_000 });
  // Both tabs open the saved session, and have finished their own look at the server's copy.
  const b = await context.newPage();
  for (const p of [page, b]) {
    const looked = p.waitForResponse((r) => r.request().method() === 'POST' && !!r.request().headers()['next-action'], { timeout: 60_000 });
    await p.goto(`/clients/${clientId}/log/${workoutId}`);
    await expect(p.getByRole('heading', { level: 2, name: 'Barbell Squat' })).toBeVisible();
    await looked;
  }
  return { a: page, b, workoutId };
}

const reps = (p: Page, set: number) => p.getByRole('textbox', { name: new RegExp(`^REPS.*Barbell Squat Set ${set}`, 'i') });
const note = (p: Page, exercise: string) => p.getByRole('textbox', { name: `Note on ${exercise}`, exact: true });
const changed = (p: Page) => p.getByText(/changed somewhere else/i);
const saved = (p: Page) => expect(p.getByText('All changes saved').first()).toBeVisible({ timeout: 30_000 });
/** Types over what the box holds, key by key, and stays in it. */
async function typeIn(p: Page, box: ReturnType<typeof reps>, text: string) {
  await box.click();
  await p.keyboard.press('ControlOrMeta+a');
  await p.keyboard.type(text, { delay: 30 });
}

/** The server's reps of the squat's sets and the notes by exercise. */
async function onServer(workoutId: string) {
  const l = await admin.from('workout_logs').select('id').eq('workout_id', workoutId).single();
  if (l.error) throw l.error;
  const rows = await admin
    .from('log_exercises')
    .select('note, exercises!log_exercises_exercise_id_fkey(name), log_sets(position, actual_reps)')
    .eq('log_id', l.data.id);
  if (rows.error) throw rows.error;
  const list = rows.data as unknown as { note: string | null; exercises: { name: string }; log_sets: { position: number; actual_reps: number | null }[] }[];
  const squat = list.find((e) => e.exercises.name === 'Barbell Squat')!;
  return {
    reps: [...squat.log_sets].sort((x, y) => x.position - y.position).map((s) => s.actual_reps),
    notes: Object.fromEntries(list.filter((e) => e.note !== null).map((e) => [e.exercises.name, e.note])),
  };
}

/** Handles this page's session saves (not its other server actions) with `how`; the rest pass. */
async function onSaves(p: Page, how: (route: import('@playwright/test').Route) => Promise<void>) {
  await p.route('**/log/**', (route) => {
    const r = route.request();
    const isSave = r.method() === 'POST' && !!r.headers()['next-action'] && (r.postData() ?? '').includes('"startedAt"');
    return isSave ? how(route) : route.continue();
  });
}

test("typing while Start's save is still on its way: nothing typed is lost, and the saves stop when typing does", async ({ page }) => {
  const clientId = await freshClient(admin, workspaceId, 'Maya', 'Starts');
  created.users.push(clientId);
  const today = await page.evaluate(() => new Intl.DateTimeFormat('en-CA').format(new Date()));
  const workoutId = await seedLoggerWorkout(admin, { workspaceId, clientId, scheduledOn: today });
  created.workouts.push(workoutId);
  await signInAsCoach(page);
  await page.goto(`/clients/${clientId}/log/${workoutId}`);
  // Start's save reaches the server, but its reply is held here until the test lets it go.
  let release = () => {};
  const gate = new Promise<void>((r) => (release = r));
  let saves = 0;
  await onSaves(page, async (route) => {
    saves += 1;
    if (saves > 1) return route.continue();
    const response = await route.fetch();
    await gate;
    await route.fulfill({ response });
  });
  await page.getByRole('button', { name: 'Start session' }).click();
  await expect.poll(async () => (await admin.from('workout_logs').select('status').eq('workout_id', workoutId).maybeSingle()).data?.status, { timeout: 30_000 }).toBe('in_progress');

  await typeIn(page, reps(page, 1), '100');
  await typeIn(page, note(page, 'Barbell Squat'), 'Knees ');
  // Longer than the pause before a save (0.4 s): the reply is still out, so nothing typed has been sent.
  await page.waitForTimeout(1000);
  expect(saves).toBe(1);
  expect(await onServer(workoutId)).toEqual({ reps: [null, null, null], notes: {} });
  release();
  await page.keyboard.type('out', { delay: 30 });

  await expect.poll(() => onServer(workoutId), { timeout: 20_000 }).toEqual({ reps: [100, null, null], notes: { 'Barbell Squat': 'Knees out' } });
  await saved(page);
  await expect(reps(page, 1)).toHaveValue('100');
  await expect(note(page, 'Barbell Squat')).toHaveValue('Knees out');
  // Typing has stopped, so the saves have too: none in 4 s, longer than the pause (0.4 s) and a retry (3 s).
  const settled = saves;
  await page.waitForTimeout(4000);
  expect(saves).toBe(settled);
  expect(await onServer(workoutId)).toEqual({ reps: [100, null, null], notes: { 'Barbell Squat': 'Knees out' } });
  await expect(changed(page)).toHaveCount(0);
});

test('one tab types "100" while behind: the other tab\'s save survives and both show', async ({ page, context }) => {
  const { a, b, workoutId } = await twoTabs(page, context);
  await typeIn(b, reps(b, 2), '6');
  await expect.poll(async () => (await onServer(workoutId)).reps[1], { timeout: 20_000 }).toBe(6);

  await typeIn(a, reps(a, 1), '100');
  await expect.poll(async () => (await onServer(workoutId)).reps.slice(0, 2), { timeout: 20_000 }).toEqual([100, 6]);
  await expect(changed(a)).toBeVisible();
  await expect(reps(a, 1)).toHaveValue('100');
  await expect(reps(a, 2)).toHaveValue('6');

  // The other tab, now behind itself, types again: it catches up and shows both too.
  await typeIn(b, reps(b, 3), '12');
  await expect.poll(async () => (await onServer(workoutId)).reps, { timeout: 20_000 }).toEqual([100, 6, 12]);
  await expect(reps(b, 1)).toHaveValue('100');
});

test('a slow save, with typing going on and the other tab saving meanwhile, loses nothing', async ({ page, context }) => {
  const { a, b, workoutId } = await twoTabs(page, context);
  let release = () => {};
  const gate = new Promise<void>((r) => (release = r));
  let held = 0;
  await onSaves(a, async (route) => {
    held += 1;
    if (held === 1) await gate; // on its way, not at the server yet
    await route.continue();
  });
  await typeIn(a, reps(a, 1), '100');
  await expect.poll(() => held, { timeout: 20_000 }).toBe(1);
  await typeIn(a, reps(a, 3), '15');
  await typeIn(b, reps(b, 2), '6');
  await expect.poll(async () => (await onServer(workoutId)).reps[1], { timeout: 20_000 }).toBe(6);
  release();
  await expect.poll(async () => (await onServer(workoutId)).reps, { timeout: 30_000 }).toEqual([100, 6, 15]);
  await saved(a);
  await expect(reps(a, 2)).toHaveValue('6');
});

test('offline for several saves, then back when the other tab has saved: numbers and notes of both stay', async ({ page, context }) => {
  const { a, b, workoutId } = await twoTabs(page, context);
  let online = false;
  let failed = 0;
  await onSaves(a, async (route) => {
    if (online) return route.continue();
    failed += 1;
    return route.abort('internetdisconnected');
  });
  await typeIn(a, reps(a, 1), '100');
  await expect.poll(() => failed, { timeout: 20_000 }).toBeGreaterThanOrEqual(1);
  await typeIn(a, note(a, 'Barbell Squat'), 'Slow down');
  await expect.poll(() => failed, { timeout: 30_000 }).toBeGreaterThanOrEqual(3);

  await typeIn(b, reps(b, 2), '6');
  await expect.poll(async () => (await onServer(workoutId)).reps[1], { timeout: 20_000 }).toBe(6);
  online = true;
  await expect.poll(() => onServer(workoutId), { timeout: 30_000 }).toEqual({ reps: [100, 6, null], notes: { 'Barbell Squat': 'Slow down' } });
  await expect(reps(a, 2)).toHaveValue('6');
});

test('a save whose reply is lost, then more typing: the newer number is saved, with no "changed somewhere else"', async ({ page, context }) => {
  const { a, workoutId } = await twoTabs(page, context);
  let lost = 0;
  await onSaves(a, async (route) => {
    if (lost > 0) return route.continue();
    lost += 1;
    await route.fetch(); // the server saves it
    return route.abort('connectionreset'); // the page never hears back
  });
  await typeIn(a, reps(a, 1), '10');
  await expect.poll(() => lost, { timeout: 20_000 }).toBe(1);
  await expect.poll(async () => (await onServer(workoutId)).reps[0], { timeout: 20_000 }).toBe(10);
  await a.keyboard.type('0');
  await expect.poll(async () => (await onServer(workoutId)).reps[0], { timeout: 30_000 }).toBe(100);
  await saved(a);
  await expect(changed(a)).toHaveCount(0);
  await expect(reps(a, 1)).toBeFocused();
});

test('catching up in the middle of typing keeps the box, its text and the cursor', async ({ page, context }) => {
  const { a, b, workoutId } = await twoTabs(page, context);
  await typeIn(b, reps(b, 2), '6');
  await expect.poll(async () => (await onServer(workoutId)).reps[1], { timeout: 20_000 }).toBe(6);

  // A note, with the cursor in the middle of it.
  await typeIn(a, note(a, 'Barbell Squat'), 'Keep up');
  await a.keyboard.press('ArrowLeft');
  await a.keyboard.press('ArrowLeft');
  await expect(changed(a)).toBeVisible({ timeout: 20_000 });
  await expect(reps(a, 2)).toHaveValue('6');
  await a.keyboard.type('chest ');
  await expect(note(a, 'Barbell Squat')).toHaveValue('Keep chest up');
  await expect.poll(async () => (await onServer(workoutId)).notes, { timeout: 20_000 }).toEqual({ 'Barbell Squat': 'Keep chest up' });

  // A number, half typed.
  await typeIn(b, reps(b, 3), '1');
  await expect(changed(b)).toBeVisible({ timeout: 20_000 });
  await expect(note(b, 'Barbell Squat')).toHaveValue('Keep chest up');
  await b.keyboard.type('2');
  await expect(reps(b, 3)).toHaveValue('12');
  await expect.poll(async () => (await onServer(workoutId)).reps, { timeout: 20_000 }).toEqual([null, 6, 12]);
});

test('clearing a note while behind clears it, and keeps the other tab\'s number', async ({ page, context }) => {
  const { a, b, workoutId } = await twoTabs(page, context);
  await typeIn(a, note(a, 'Barbell Squat'), 'Old');
  await expect.poll(async () => (await onServer(workoutId)).notes, { timeout: 20_000 }).toEqual({ 'Barbell Squat': 'Old' });
  await typeIn(b, reps(b, 2), '6');
  await expect.poll(async () => (await onServer(workoutId)).reps[1], { timeout: 20_000 }).toBe(6);
  await expect(note(b, 'Barbell Squat')).toHaveValue('Old');

  await note(a, 'Barbell Squat').click();
  await a.keyboard.press('End');
  for (let i = 0; i < 3; i++) await a.keyboard.press('Backspace');
  await expect.poll(() => onServer(workoutId), { timeout: 20_000 }).toEqual({ reps: [null, 6, null], notes: {} });
  await expect(note(a, 'Barbell Squat')).toHaveValue('');
});

test('the superset note box: typed offline while the other tab saves a note on the other exercise, both stay', async ({ page, context }) => {
  const { a, b, workoutId } = await twoTabs(page, context);
  for (const p of [a, b]) await p.getByRole('button', { name: 'Next →' }).click();
  let online = false;
  let failed = 0;
  await onSaves(a, async (route) => {
    if (online) return route.continue();
    failed += 1;
    return route.abort('internetdisconnected');
  });
  // Typed in two goes with a failed save between: on the old rule each failed save raised the revision.
  await typeIn(a, note(a, 'Barbell Deadlift'), 'Flat');
  await expect.poll(() => failed, { timeout: 20_000 }).toBeGreaterThanOrEqual(1);
  await a.keyboard.type(' back');
  await expect.poll(() => failed, { timeout: 20_000 }).toBeGreaterThanOrEqual(2);
  await typeIn(b, note(b, 'Dumbbell Romanian Deadlift'), 'Soft knees');
  await expect.poll(async () => (await onServer(workoutId)).notes, { timeout: 20_000 }).toEqual({ 'Dumbbell Romanian Deadlift': 'Soft knees' });
  online = true;
  await expect
    .poll(async () => (await onServer(workoutId)).notes, { timeout: 30_000 })
    .toEqual({ 'Barbell Deadlift': 'Flat back', 'Dumbbell Romanian Deadlift': 'Soft knees' });
  await expect(note(a, 'Dumbbell Romanian Deadlift')).toHaveValue('Soft knees');
  await expect(note(a, 'Barbell Deadlift')).toHaveValue('Flat back');
});
