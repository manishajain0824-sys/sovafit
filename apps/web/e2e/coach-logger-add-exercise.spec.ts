import { expect, test, type Locator, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { addLogExercise, addStraightBlock, emptyWorkout, startLogFromWorkout, type Database, type WorkoutLogDoc } from '@caltracker/shared';
import { demoWorkspace } from './assign-helpers';
import { seedLoggerWorkout, serviceClient, signInAsCoach } from './helpers';

// + Exercise in the coach's session logger (PO option A, 2026-11-28): after Swap, it opens the picker with "For this
// session only, after <current>. The plan doesn't change.", adds the exercise right after this page, lands on it with
// focus on its heading and "Added today", and ··· → Remove exercise takes it out again. Back closes the picker and
// nothing more. The coach's Live view shows "Added today" on an exercise the client added on their phone. Fictional
// people only. CS_SHOTS=<dir> saves a screenshot per screen, in the theme CS_THEME names (light or dark).
const admin = serviceClient();
const unique = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;
const SHOTS = process.env.CS_SHOTS;
const THEME = process.env.CS_THEME;
const PASSWORD = 'ax-password-123';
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

const SIZES = [
  { size: 'iphone', viewport: { width: 390, height: 844 }, hasTouch: true },
  { size: 'ipad-portrait', viewport: { width: 820, height: 1180 }, hasTouch: true },
] as const;

async function shoot(page: Page, name: string, fullPage = false) {
  if (!SHOTS) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/ax-${name}${THEME ? `-${THEME}` : ''}.png`, fullPage });
}

async function newClient(): Promise<{ id: string; email: string }> {
  const email = `ax-client-${unique()}@example.com`;
  const u = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true, user_metadata: { first_name: 'Maya', last_name: `Sample${unique()}` } });
  if (u.error) throw u.error;
  created.users.push(u.data.user.id);
  const m = await admin.from('workspace_members').insert({ workspace_id: workspaceId, user_id: u.data.user.id, role: 'client' });
  if (m.error) throw m.error;
  return { id: u.data.user.id, email };
}

const browserToday = (page: Page) => page.evaluate(() => new Intl.DateTimeFormat('en-CA').format(new Date()));

async function useTheme(page: Page) {
  await signInAsCoach(page);
  if (THEME) await page.context().addCookies([{ name: 'ct-theme', value: THEME, url: test.info().project.use.baseURL! }]);
}

/** The log's exercise names on the server, in page order, once saved. */
async function serverNames(workoutId: string): Promise<string[]> {
  const l = await admin.from('workout_logs').select('id').eq('workout_id', workoutId).maybeSingle();
  if (!l.data) return [];
  const b = await admin.from('log_blocks').select('position, log_exercises(position, exercises!log_exercises_exercise_id_fkey(name))').eq('log_id', l.data.id).order('position');
  return (b.data ?? []).flatMap((r) =>
    [...(r.log_exercises as unknown as { position: number; exercises: { name: string } | null }[])]
      .sort((x, y) => x.position - y.position)
      .map((e) => e.exercises?.name ?? ''),
  );
}

/** A picker row by the exercise's exact name. */
const pickRow = (scope: Locator, name: string) =>
  scope
    .getByRole('listitem')
    .filter({ has: scope.page().locator('span', { hasText: new RegExp(`^${name}$`) }) })
    .getByRole('button');

for (const s of SIZES) {
  test.describe(s.size, () => {
    test.use({ viewport: s.viewport, hasTouch: s.hasTouch });

    test(`+ Exercise adds one after this page, lands on it, and Remove takes it out (${s.size})`, async ({ page }) => {
      test.slow();
      const client = await newClient();
      const workoutId = await seedLoggerWorkout(admin, { workspaceId, clientId: client.id, scheduledOn: await browserToday(page) });
      created.workouts.push(workoutId);
      await useTheme(page);
      // The client's page first, so Back from the logger has a known place to go.
      await page.goto(`/clients/${client.id}`);
      const clientUrl = page.url();
      await page.goto(`/clients/${client.id}/log/${workoutId}`);
      const loggerPath = new URL(page.url()).pathname;
      await page.getByRole('button', { name: 'Start session' }).click();
      await expect(page.getByRole('heading', { level: 2, name: 'Barbell Squat' })).toBeVisible();

      // After Swap, a 44 px pill, on the name's line even at iPhone width (tighter pills under 600 px).
      const add = page.getByRole('button', { name: 'Add an exercise after Barbell Squat' });
      const swap = page.getByRole('button', { name: 'Swap Barbell Squat' });
      const [a, w] = [await add.boundingBox(), await swap.boundingBox()];
      expect(a!.height).toBeGreaterThanOrEqual(44);
      expect(a!.y).toBe(w!.y);
      expect(a!.x).toBeGreaterThan(w!.x);
      await shoot(page, `button-${s.size}`);

      // The picker says where it goes; Back closes it and nothing more.
      await add.click();
      const picker = page.getByRole('dialog', { name: 'Add an exercise' });
      await expect(picker).toContainText("For this session only, after Barbell Squat. The plan doesn't change.");
      await shoot(page, `picker-${s.size}`);
      await page.goBack();
      await expect(picker).toHaveCount(0);
      expect(new URL(page.url()).pathname).toBe(loggerPath);
      await expect(page.getByRole('heading', { level: 2, name: 'Barbell Squat' })).toBeVisible();

      // Pick one: page 2 of 5, its heading focused, "Added today".
      await add.click();
      await picker.getByRole('searchbox').fill('pushups');
      await pickRow(picker, 'Pushups').click();
      await expect(picker).toHaveCount(0);
      const heading = page.getByRole('heading', { level: 2, name: 'Pushups' });
      await expect(heading).toBeVisible();
      await expect(heading).toBeFocused();
      await expect(page.getByRole('button', { name: /^Exercises · 2 of 5/ })).toBeVisible();
      await expect(page.getByText('Added today', { exact: true })).toBeVisible();
      // The coach never planned it: no "Coach: …" line.
      await expect(page.getByText(/^Coach:/)).toHaveCount(0);
      // Still on the logger, with the picker's Back step taken back exactly once.
      expect(new URL(page.url()).pathname).toBe(loggerPath);
      expect(new URL(page.url()).search).not.toContain('sheet=');
      await expect.poll(() => serverNames(workoutId)).toEqual([
        'Barbell Squat',
        'Pushups',
        'Barbell Deadlift',
        'Dumbbell Romanian Deadlift',
        'Cable Crossover',
        'Dumbbell Bicep Curl',
      ]);
      await shoot(page, `added-${s.size}`);

      // ··· → Remove exercise → confirm: back to the page it was added after.
      await page.getByRole('button', { name: 'More for Pushups', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Remove exercise' }).click();
      const sheet = page.getByRole('dialog', { name: 'Remove Pushups?' });
      await expect(sheet).toContainText("It is removed from this session. The plan doesn't change.");
      await shoot(page, `remove-${s.size}`);
      await sheet.getByRole('button', { name: 'Remove exercise' }).click();
      await expect(sheet).toHaveCount(0);
      await expect(page.getByRole('heading', { level: 2, name: 'Barbell Squat' })).toBeFocused();
      await expect(page.getByRole('button', { name: /^Exercises · 1 of 4/ })).toBeVisible();
      await expect.poll(() => serverNames(workoutId)).not.toContain('Pushups');
      expect(new URL(page.url()).pathname).toBe(loggerPath);

      // One Back from the logger: the client's page, one step, not two.
      await page.goBack();
      await expect(page).toHaveURL(clientUrl);
    });
  });
}

test.describe('live view', () => {
  test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true });

  test('an exercise the client added on their phone reads "Added today" in the Live view', async ({ page }) => {
    const client = await newClient();
    const phone = createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
    const signedIn = await phone.auth.signInWithPassword({ email: client.email, password: PASSWORD });
    if (signedIn.error) throw signedIn.error;
    const pick = async (name: string) => {
      const r = await admin.from('exercises').select('id, name, tracking_type').eq('name', name).is('workspace_id', null).limit(1).single();
      if (r.error) throw r.error;
      return { id: r.data.id, name: r.data.name, trackingType: r.data.tracking_type };
    };
    const uuid = () => crypto.randomUUID();
    let workout = emptyWorkout(uuid, 'Lower Body A');
    workout = addStraightBlock(workout, await pick('Barbell Squat'), uuid, 3);
    workout = addStraightBlock(workout, await pick('Cable Crossover'), uuid, 3);
    // On the calendar today (its id is all the log needs), so the log follows a plan.
    const w = await admin.from('workouts').insert({ id: workout.id, workspace_id: workspaceId, client_id: client.id, scheduled_on: await browserToday(page), name: workout.name });
    if (w.error) throw w.error;
    created.workouts.push(workout.id);
    const started = startLogFromWorkout(workout, uuid, new Date(Date.now() - 10 * 60_000).toISOString());
    let doc: WorkoutLogDoc = { ...started, revision: 1 };
    doc = addLogExercise(doc, await pick('Pushups'), uuid, new Date().toISOString(), doc.blocks[0]!.id);
    const r = await phone.rpc('save_workout_log', { p_doc: doc as never });
    if (r.error) throw r.error;

    await useTheme(page);
    await page.goto(`/clients/${client.id}/logs/${doc.id}`);
    const row = page.getByRole('listitem', { name: 'Pushups' });
    await expect(row).toContainText('Added today');
    await expect(page.getByRole('listitem', { name: 'Barbell Squat' })).not.toContainText('Added');
    await row.scrollIntoViewIfNeeded();
    await shoot(page, 'live-view');
  });
});
