import { expect, test, type Locator, type Page } from '@playwright/test';
import { demoWorkspace } from './assign-helpers';
import { seedLoggerWorkout, serviceClient, signInAsCoach } from './helpers';

// The coach's session logger (approved mockups A–I, 2026-11-25): the exercise list behind "Exercises · N of M", Swap on
// every exercise (free swap, or the coach's substitute) with Undo, and the finished log's note labels. At iPhone, iPad
// portrait, iPad landscape and desktop sizes. Fictional people only. CS_SHOTS=<dir> saves a screenshot per screen, in
// the theme CS_THEME names (light or dark; the browser's default otherwise).
const admin = serviceClient();
const unique = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;
const SHOTS = process.env.CS_SHOTS;
const THEME = process.env.CS_THEME;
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
  { size: 'ipad-landscape', viewport: { width: 1180, height: 820 }, hasTouch: true },
  { size: 'desktop', viewport: { width: 1440, height: 900 }, hasTouch: false },
] as const;

async function shoot(page: Page, name: string, fullPage = false) {
  if (!SHOTS) return;
  // Let a pop-up finish sliding or fading in.
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/cs-${name}${THEME ? `-${THEME}` : ''}.png`, fullPage });
}

async function newClient(): Promise<string> {
  const email = `cs-client-${unique()}@example.com`;
  const u = await admin.auth.admin.createUser({ email, password: 'cs-password-123', email_confirm: true, user_metadata: { first_name: 'Maya', last_name: `Sample${unique()}` } });
  if (u.error) throw u.error;
  created.users.push(u.data.user.id);
  const m = await admin.from('workspace_members').insert({ workspace_id: workspaceId, user_id: u.data.user.id, role: 'client' });
  if (m.error) throw m.error;
  return u.data.user.id;
}

async function seedWorkout(clientId: string, today: string): Promise<string> {
  const id = await seedLoggerWorkout(admin, { workspaceId, clientId, scheduledOn: today });
  created.workouts.push(id);
  return id;
}

const browserToday = (page: Page) => page.evaluate(() => new Intl.DateTimeFormat('en-CA').format(new Date()));

/** The log's exercise rows on the server, once saved. */
async function serverExercises(workoutId: string) {
  const l = await admin.from('workout_logs').select('id').eq('workout_id', workoutId).maybeSingle();
  if (!l.data) return [];
  const e = await admin.from('log_exercises').select('exercise_id, swapped_from, substitute_id, exercises!log_exercises_exercise_id_fkey(name)').eq('log_id', l.data.id).order('position');
  return (e.data ?? []).map((r) => ({ name: (r.exercises as { name: string } | null)?.name ?? '', swappedFrom: (r.swapped_from as { exerciseName?: string } | null)?.exerciseName ?? null, substitute: r.substitute_id !== null }));
}

async function startSession(page: Page): Promise<{ workoutId: string }> {
  const clientId = await newClient();
  const workoutId = await seedWorkout(clientId, await browserToday(page));
  await signInAsCoach(page);
  if (THEME) await page.context().addCookies([{ name: 'ct-theme', value: THEME, url: test.info().project.use.baseURL! }]);
  await page.goto(`/clients/${clientId}/log/${workoutId}`);
  await page.getByRole('button', { name: 'Start session' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Barbell Squat' })).toBeVisible();
  return { workoutId };
}

/** A picker row by the exercise's exact name (the button's full name also has its muscles and equipment). */
// (A search match is a <mark> inside the name, so the whole name span is matched, never a <mark> on its own.)
const pickRow = (scope: Locator, name: string) =>
  scope
    .getByRole('listitem')
    .filter({ has: scope.page().locator('span', { hasText: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) })
    .getByRole('button');

const noSidewaysScroll = async (page: Page, width: number) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

for (const s of SIZES) {
  test.describe(s.size, () => {
    test.use({ viewport: s.viewport, hasTouch: s.hasTouch });

    test(`the exercise list moves behind "Exercises · N of M" and jumps to an exercise (${s.size})`, async ({ page }) => {
      test.slow();
      await startSession(page);
      // No left column any more: the page is the current exercise, full width.
      await expect(page.getByRole('navigation', { name: 'Exercises' })).toHaveCount(0);
      await page.getByRole('button', { name: 'Done: Barbell Squat Set 1 of 3' }).click();
      await shoot(page, `main-${s.size}`);
      await noSidewaysScroll(page, s.viewport.width);

      const menu = page.getByRole('button', { name: /^Exercises · 1 of 4/ });
      await menu.click();
      const list = page.getByRole('dialog', { name: /^Exercises/ });
      await expect(list.getByRole('button', { name: /Barbell Squat/ })).toHaveAttribute('aria-current', 'step');
      await expect(list.getByRole('button', { name: /Barbell Squat/ })).toContainText('1/3');
      // A superset is one row; the substitute chip stays.
      await expect(list.getByRole('button', { name: /Barbell Deadlift \+ Dumbbell Romanian Deadlift/ })).toContainText('0/6');
      await expect(list.getByRole('button', { name: /Cable Crossover/ })).toContainText('1 sub');
      await shoot(page, `exercises-open-${s.size}`);
      await noSidewaysScroll(page, s.viewport.width);

      await list.getByRole('button', { name: /Dumbbell Bicep Curl/ }).click();
      await expect(list).toHaveCount(0);
      await expect(page.getByRole('heading', { level: 2, name: 'Dumbbell Bicep Curl' })).toBeVisible();
      await expect(page.getByRole('button', { name: /^Exercises · 4 of 4/ })).toBeVisible();

      // Back to the superset: each exercise has its own Swap.
      await page.getByRole('button', { name: /^Exercises · 4 of 4/ }).click();
      await page.getByRole('dialog', { name: /^Exercises/ }).getByRole('button', { name: /Barbell Deadlift/ }).click();
      await expect(page.getByRole('heading', { level: 2, name: 'Superset · 3 rounds' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Swap Barbell Deadlift' })).toBeVisible();
      await page.getByRole('button', { name: 'Swap Dumbbell Romanian Deadlift' }).click();
      await page.getByRole('dialog', { name: 'Swap Dumbbell Romanian Deadlift' }).getByRole('searchbox').fill('sumo sqat');
      await pickRow(page.getByRole('dialog', { name: 'Swap Dumbbell Romanian Deadlift' }), 'Kettlebell Sumo Squat').click();
      await expect(page.getByRole('heading', { level: 3, name: 'B. Kettlebell Sumo Squat' })).toBeVisible();
      await expect(page.getByRole('heading', { level: 3, name: 'A. Barbell Deadlift' })).toBeVisible();
      await shoot(page, `superset-${s.size}`, true);
      // Esc closes the list on iPad and desktop; Back closes it everywhere.
      await page.getByRole('button', { name: /^Exercises · 2 of 4/ }).click();
      await expect(page.getByRole('dialog', { name: /^Exercises/ })).toBeVisible();
      await page.goBack();
      await expect(page.getByRole('dialog', { name: /^Exercises/ })).toHaveCount(0);
      await expect(page.getByRole('heading', { level: 2, name: 'Superset · 3 rounds' })).toBeVisible();
    });

    test(`Swap any exercise keeps the ticks, and Undo puts the original back (${s.size})`, async ({ page }) => {
      test.slow();
      const { workoutId } = await startSession(page);
      await page.getByRole('button', { name: 'Done: Barbell Squat Set 1 of 3' }).click();
      await page.getByRole('button', { name: 'Done: Barbell Squat Set 2 of 3' }).click();

      await page.getByRole('button', { name: 'Swap Barbell Squat' }).click();
      const picker = page.getByRole('dialog', { name: 'Swap Barbell Squat' });
      await expect(picker).toContainText("For this session only. The plan doesn't change.");
      // Barbell Squat has no substitutes: no "Coach's substitutes" section. The current exercise isn't listed.
      await expect(picker.getByRole('heading', { name: "Coach's substitutes" })).toHaveCount(0);
      await picker.getByRole('searchbox').fill('squat');
      await expect(pickRow(picker, 'Kettlebell Sumo Squat')).toBeVisible();
      await expect(pickRow(picker, 'Barbell Squat')).toHaveCount(0);
      await shoot(page, `swap-picker-${s.size}`);
      await noSidewaysScroll(page, s.viewport.width);
      await pickRow(picker, 'Kettlebell Sumo Squat').click();
      await expect(picker).toHaveCount(0);

      await expect(page.getByRole('heading', { level: 2, name: 'Kettlebell Sumo Squat' })).toBeVisible();
      await expect(page.getByTestId('swapped-from')).toContainText('Swapped from Barbell Squat');
      await expect(page.getByRole('button', { name: 'Done: Kettlebell Sumo Squat Set 1 of 3' })).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByRole('button', { name: 'Done: Kettlebell Sumo Squat Set 2 of 3' })).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByLabel(/^KG.*, Kettlebell Sumo Squat Set 1 of 3$/)).toHaveValue('100');
      await expect.poll(() => serverExercises(workoutId), { timeout: 10_000 }).toContainEqual({ name: 'Kettlebell Sumo Squat', swappedFrom: 'Barbell Squat', substitute: false });
      await shoot(page, `after-swap-${s.size}`);

      // A set ticked after the swap stays ticked after Undo.
      await page.getByRole('button', { name: 'Done: Kettlebell Sumo Squat Set 3 of 3' }).click();
      await page.getByRole('button', { name: 'Undo swap: back to Barbell Squat' }).click();
      await expect(page.getByRole('heading', { level: 2, name: 'Barbell Squat' })).toBeVisible();
      await expect(page.getByTestId('swapped-from')).toHaveCount(0);
      for (const n of [1, 2, 3]) {
        await expect(page.getByRole('button', { name: `Done: Barbell Squat Set ${n} of 3` })).toHaveAttribute('aria-pressed', 'true');
      }
      await expect(page.getByText('Coach: 3 × 5 reps · 100 kg')).toBeVisible();
      await expect.poll(() => serverExercises(workoutId), { timeout: 10_000 }).toContainEqual({ name: 'Barbell Squat', swappedFrom: null, substitute: false });

      // The finished log: a note the coach typed reads "Note on …", the session's note "Session note".
      await page.getByLabel('Note on Barbell Squat').fill('Knees drift in on the last rep.');
      await page.getByLabel('Session note (the client sees it)').fill('Great depth on squats today.');
      await page.getByRole('button', { name: 'Finish session' }).click();
      await page.getByRole('button', { name: /^Finish anyway/ }).click();
      await expect(page).toHaveURL(/\/logs\//);
      await expect(page.getByRole('figure', { name: 'Session note' })).toContainText('Session note');
      const note = page.getByRole('figure', { name: 'Note on Barbell Squat' });
      await expect(note).toContainText('Note on Barbell Squat');
      await expect(note).toContainText('Knees drift in on the last rep.');
      await expect(page.getByText("Client's note")).toHaveCount(0);
      await shoot(page, `summary-${s.size}`);
    });

    test(`Swap lists the coach's substitutes first; picking one is Switch (${s.size})`, async ({ page }) => {
      test.slow();
      const { workoutId } = await startSession(page);
      await page.getByRole('button', { name: /^Exercises/ }).click();
      await page.getByRole('dialog', { name: /^Exercises/ }).getByRole('button', { name: /Cable Crossover/ }).click();
      await page.getByRole('button', { name: 'Swap Cable Crossover' }).click();
      const picker = page.getByRole('dialog', { name: 'Swap Cable Crossover' });
      const subs = picker.getByRole('region', { name: "Coach's substitutes" });
      await expect(pickRow(subs, 'Pushups')).toContainText('If the benches are all taken');
      // Listed once: not again under All exercises, where a tap would be a free swap without the coach's plan.
      await picker.getByRole('searchbox').fill('push');
      await expect(pickRow(subs, 'Pushups')).toBeVisible();
      await expect(pickRow(picker.getByRole('region', { name: 'All exercises' }), 'Pushups')).toHaveCount(0);
      await picker.getByRole('searchbox').fill('');
      await shoot(page, `swap-substitutes-${s.size}`);
      await pickRow(subs, 'Pushups').click();
      await expect(picker).toHaveCount(0);
      await expect(page.getByRole('heading', { level: 2, name: 'Pushups' })).toBeVisible();
      await expect(page.getByTestId('substitute-card')).toContainText('Doing the substitute (planned: Cable Crossover)');
      // A substitute is not a free swap: no Undo line, Switch goes back.
      await expect(page.getByTestId('swapped-from')).toHaveCount(0);
      await expect.poll(() => serverExercises(workoutId), { timeout: 10_000 }).toContainEqual({ name: 'Pushups', swappedFrom: null, substitute: true });

      // Once a set is ticked the substitutes no longer show in Swap (Switch is locked), but a free swap still works.
      await page.getByRole('button', { name: 'Done: Pushups Set 1 of 3' }).click();
      await page.getByRole('button', { name: 'Swap Pushups' }).click();
      const again = page.getByRole('dialog', { name: 'Swap Pushups' });
      await expect(again.getByRole('searchbox')).toBeVisible();
      await expect(again.getByRole('region', { name: "Coach's substitutes" })).toHaveCount(0);
    });
  });
}
