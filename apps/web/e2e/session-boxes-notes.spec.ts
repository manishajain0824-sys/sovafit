import { expect, test, type Page } from '@playwright/test';
import { demoWorkspace, freshClient } from './assign-helpers';
import { seedLoggerWorkout, serviceClient, signInAsCoach } from './helpers';

// Coach web live session (review 24 Dec, C3 and C4): tapping a set box that holds a number selects it, so typing
// replaces it; an exercise note is saved as it is typed, so Finish, closing, a reload or a second tab never loses it.
// Fictional client, own rows only.
const admin = serviceClient();
const created: { workouts: string[]; users: string[] } = { workouts: [], users: [] };
let workspaceId: string;
/** The logger saves after this long without a change (SAVE_DELAY_MS in session-logger.tsx). */
const SAVE_PAUSE_MS = 400;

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
  { size: 'phone', viewport: { width: 390, height: 844 }, hasTouch: true },
  { size: 'ipad', viewport: { width: 820, height: 1180 }, hasTouch: true },
  { size: 'desktop', viewport: { width: 1280, height: 900 }, hasTouch: false },
] as const;

async function startSession(page: Page): Promise<{ clientId: string; workoutId: string }> {
  const clientId = await freshClient(admin, workspaceId, 'Maya', 'Boxes');
  created.users.push(clientId);
  const today = await page.evaluate(() => new Intl.DateTimeFormat('en-CA').format(new Date()));
  const workoutId = await seedLoggerWorkout(admin, { workspaceId, clientId, scheduledOn: today });
  created.workouts.push(workoutId);
  await signInAsCoach(page);
  await page.goto(`/clients/${clientId}/log/${workoutId}`);
  await page.getByRole('button', { name: 'Start session' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Barbell Squat' })).toBeVisible();
  return { clientId, workoutId };
}

const savedNote = async (workoutId: string, exercise: string) => {
  const l = await admin.from('workout_logs').select('id').eq('workout_id', workoutId).maybeSingle();
  if (!l.data) return null;
  const ex = await admin.from('exercises').select('id').eq('name', exercise).is('workspace_id', null).limit(1).single();
  if (!ex.data) return null;
  const row = await admin.from('log_exercises').select('note').eq('log_id', l.data.id).eq('exercise_id', ex.data.id).maybeSingle();
  return row.data?.note ?? null;
};

const doneSets = async (workoutId: string) => {
  const l = await admin.from('workout_logs').select('id').eq('workout_id', workoutId).maybeSingle();
  if (!l.data) return 0;
  const sets = await admin.from('log_sets').select('id').eq('log_id', l.data.id).not('completed_at', 'is', null);
  return sets.data?.length ?? 0;
};

const squatNote = (page: Page) => page.getByRole('textbox', { name: 'Note on Barbell Squat' });
const deadliftNote = (page: Page) => page.getByRole('textbox', { name: 'Note on Barbell Deadlift' });

for (const s of SIZES) {
  test.describe(`session boxes and notes ${s.size}`, () => {
    test.use({ viewport: s.viewport, hasTouch: s.hasTouch });

    test(`C3: tapping a box that holds a number selects it, so typing replaces it (${s.size})`, async ({ page }) => {
      test.slow();
      await startSession(page);
      const weight = page.getByRole('textbox', { name: /^(LB|KG), Barbell Squat Set 1/i });
      await weight.click();
      await page.waitForTimeout(150);
      await page.keyboard.type('80');
      await expect(weight).toHaveValue('80');
      await page.getByRole('heading', { level: 2, name: 'Barbell Squat' }).click();
      await expect(weight).not.toBeFocused();
      // One tap, then typing replaces the number (80 -> 9, not 809).
      if (s.hasTouch) await weight.tap();
      else await weight.click();
      await page.waitForTimeout(150);
      await page.keyboard.type('9');
      await expect(weight).toHaveValue('9');
      // A second tap in the focused box places the caret as usual: typing inserts, it does not replace.
      await page.keyboard.type('5');
      await expect(weight).toHaveValue('95');
      await page.keyboard.press('Home');
      await page.keyboard.type('1');
      await expect(weight).toHaveValue('195');
      // An empty box stays empty on focus.
      const reps = page.getByRole('textbox', { name: /^REPS.*Barbell Squat Set 1/i });
      await reps.click();
      await expect(reps).toHaveValue('');
    });

    test(`C4: a note typed and not left is on the server after Finish, after a reload, and with two tabs (${s.size})`, async ({ page, context }) => {
      test.slow();
      const { clientId, workoutId } = await startSession(page);
      const url = page.url();
      void clientId;

      // Start is saved first: while a save is on its way, the next one goes as soon as its reply is in (no pause), so
      // typing on top of Start's save would count round trips, not pauses.
      await expect.poll(async () => (await admin.from('workout_logs').select('id').eq('workout_id', workoutId).maybeSingle()).data?.id ?? null).not.toBeNull();
      await expect(page.getByText('All changes saved').first()).toBeVisible({ timeout: 15_000 });

      // Typing: spaces and the cursor are left alone; few saves, not one per key.
      let saves = 0;
      page.on('request', (r) => {
        if (r.method() === 'POST' && r.headers()['next-action']) saves += 1;
      });
      await squatNote(page).click();
      // The page's clock stands still while typing, so how long the machine takes between keys can't start a save.
      // 10 s ahead: a time already past by the time the call arrives would be refused on a slow machine.
      await page.clock.pauseAt(await page.evaluate(() => Date.now() + 10_000));
      await squatNote(page).pressSequentially('Ab cd ef gh ij kl mn op', { delay: 20 });
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.type('X ');
      await expect(squatNote(page)).toHaveValue('Ab cd ef gh ij kl mn X op');
      // 25 keys, no pause: nothing sent yet. Then the pause passes: one save, with everything in it.
      await page.clock.runFor(SAVE_PAUSE_MS - 1);
      expect(saves).toBe(0);
      await page.clock.runFor(1);
      await page.clock.resume();
      await expect.poll(() => savedNote(workoutId, 'Barbell Squat'), { timeout: 15_000 }).toBe('Ab cd ef gh ij kl mn X op');
      await expect(page.getByText('All changes saved').first()).toBeVisible({ timeout: 15_000 });
      expect(saves).toBe(1);

      // Reload straight after typing, without leaving the box.
      await squatNote(page).pressSequentially('!', { delay: 0 });
      await page.reload();
      await page.getByRole('button', { name: 'Finish session' }).waitFor();
      for (let i = 0; i < 4 && !(await squatNote(page).isVisible()); i++) await page.getByRole('button', { name: '← Previous' }).click();
      await expect(squatNote(page)).toHaveValue('Ab cd ef gh ij kl mn X !op');

      // Two tabs, a different note on a different exercise each; both survive.
      const second = await context.newPage();
      await second.setViewportSize(s.viewport);
      await second.goto(url);
      await second.getByRole('button', { name: 'Finish session' }).waitFor();
      for (let i = 0; i < 4 && !(await deadliftNote(second).isVisible()); i++) await second.getByRole('button', { name: 'Next →' }).click();
      await squatNote(page).fill('Tab one squat');
      await expect.poll(() => savedNote(workoutId, 'Barbell Squat'), { timeout: 15_000 }).toBe('Tab one squat');
      await deadliftNote(second).click();
      await deadliftNote(second).pressSequentially('Tab two deadlift', { delay: 10 });
      await expect.poll(() => savedNote(workoutId, 'Barbell Deadlift'), { timeout: 20_000 }).toBe('Tab two deadlift');
      expect(await savedNote(workoutId, 'Barbell Squat')).toBe('Tab one squat');
      await second.close();

      // A note typed and not left goes with Finish (one set ticked so the session can finish).
      await page.getByRole('button', { name: /^Done: / }).first().click();
      // "All changes saved" can still be there from before the tick: ask the server. Reloading before the tick is saved
      // makes the page put it back afterwards, which takes the cursor out of the note.
      await expect.poll(() => doneSets(workoutId), { timeout: 15_000 }).toBe(1);
      await expect(page.getByText('All changes saved').first()).toBeVisible({ timeout: 15_000 });
      await page.reload();
      await page.getByRole('button', { name: 'Finish session' }).waitFor();
      for (let i = 0; i < 4 && !(await squatNote(page).isVisible()); i++) await page.getByRole('button', { name: '← Previous' }).click();
      await squatNote(page).click();
      await page.keyboard.press('ControlOrMeta+End');
      await squatNote(page).pressSequentially(' last words');
      await page.getByRole('button', { name: 'Finish session' }).click();
      // Sets are still open, so it always asks first.
      await page.getByRole('button', { name: /Finish anyway/ }).click();
      await expect(page).toHaveURL(/\/logs\//, { timeout: 20_000 });
      expect(await savedNote(workoutId, 'Barbell Squat')).toBe('Tab one squat last words');
    });
  });
}
