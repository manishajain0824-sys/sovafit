import { expect, test, type Locator, type Page } from '@playwright/test';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { addStraightBlock, addSubstitute, chooseSubstitute, completeSetWith, emptyWorkout, startLogFromWorkout, updateSubstitute, type Database, type WorkoutDoc, type WorkoutLogDoc } from '@caltracker/shared';
import { demoWorkspace } from './assign-helpers';
import { pickExercise, seedLoggerWorkout, seedSectionedWorkout, serviceClient, signInAsCoach } from './helpers';

// Weight per side from the equipment (board WB4; it replaced mockup LG3's checkbox) and substitutes the coach can see (LG4, LG4b), at iPhone, iPad and desktop
// widths. Fictional people and custom exercises only. WPS_SHOTS=<dir> saves a screenshot of each screen per size.
const admin = serviceClient();
const unique = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;
const SHOTS = process.env.WPS_SHOTS;
const created: { exercises: string[]; workoutNames: string[]; workouts: string[]; users: string[] } = { exercises: [], workoutNames: [], workouts: [], users: [] };
let workspaceId: string;

test.beforeAll(async () => {
  workspaceId = await demoWorkspace(admin);
});

test.afterAll(async () => {
  if (created.workouts.length) {
    await admin.from('workout_logs').delete().in('workout_id', created.workouts);
    await admin.from('workouts').delete().in('id', created.workouts);
  }
  if (created.workoutNames.length) await admin.from('workouts').delete().in('name', created.workoutNames).is('client_id', null);
  if (created.exercises.length) {
    await admin.from('exercise_prefs').delete().in('exercise_id', created.exercises);
    await admin.from('exercises').delete().in('id', created.exercises);
  }
  for (const id of created.users) await admin.auth.admin.deleteUser(id);
});

const SIZES = [
  { size: 'iphone', viewport: { width: 390, height: 844 }, hasTouch: true },
  { size: 'ipad', viewport: { width: 820, height: 1180 }, hasTouch: true },
  { size: 'desktop', viewport: { width: 1280, height: 900 }, hasTouch: false },
] as const;

async function shoot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

async function customExercise(label: string, equipment: string | null = null): Promise<{ id: string; name: string }> {
  const name = `${label} ${unique()}`;
  const { data, error } = await admin.from('exercises').insert({ workspace_id: workspaceId, source: 'custom', name, tracking_type: 'weight_reps', equipment }).select('id').single();
  if (error) throw error;
  created.exercises.push(data.id);
  return { id: data.id, name };
}

async function newClient(): Promise<{ id: string; email: string }> {
  const email = `wps-client-${unique()}@example.com`;
  const u = await admin.auth.admin.createUser({ email, password: 'wps-password-123', email_confirm: true, user_metadata: { first_name: 'Robin', last_name: `Sample${unique()}` } });
  if (u.error) throw u.error;
  created.users.push(u.data.user.id);
  const m = await admin.from('workspace_members').insert({ workspace_id: workspaceId, user_id: u.data.user.id, role: 'client' });
  if (m.error) throw m.error;
  return { id: u.data.user.id, email };
}

const browserToday = (page: Page) => page.evaluate(() => new Intl.DateTimeFormat('en-CA').format(new Date()));

for (const s of SIZES) {
  test.describe(s.size, () => {
    test.use({ viewport: s.viewport, hasTouch: s.hasTouch });

    test(`dumbbells weigh "each", from the equipment, with no per-side box (${s.size})`, async ({ page }) => {
      test.slow();
      // Board WB4 (PO, 2026-11-23): dumbbell and kettlebell exercises are per dumbbell, everything else total; no choice.
      // A two-dumbbell move: one-implement names (Single-Arm Row, Goblet Squat...) weigh the one bell (audit B5).
      const ex = await customExercise('Incline Press', 'Dumbbell');
      const name = `WPS Upper ${unique()}`;
      created.workoutNames.push(name);
      await signInAsCoach(page);
      await page.goto('/workouts/new');
      await page.getByLabel('Workout name').fill(name);
      await pickExercise(page, '+ Exercise', ex.name);

      // The exercise's editor: its own screen on an iPhone, the card elsewhere (unfolded on an iPad).
      let scope: Locator;
      if (s.size === 'iphone') {
        await page.getByRole('button', { name: new RegExp(`^${ex.name}: `) }).click();
        scope = page.getByRole('dialog', { name: ex.name, exact: true });
      } else {
        scope = page.getByRole('region', { name: ex.name });
        const folded = page.getByRole('button', { name: new RegExp(`^${ex.name}: `) });
        if ((await folded.isVisible()) && (await folded.getAttribute('aria-expanded')) === 'false') await folded.click();
      }
      const set1 = scope.getByRole('group', { name: `${ex.name} set 1`, exact: true });
      await set1.getByLabel('Reps').fill('12');
      await set1.getByLabel('Weight (kg each)').fill('14');
      for (let i = 0; i < 2; i++) await scope.getByRole('button', { name: `Add a set to ${ex.name}` }).click();
      // Tempo, each side and the note are always open on the iPhone too (head coach, 8 Dec): nothing to unfold.
      // Only Each side is left; the weight column says "each".
      await expect(scope.getByRole('checkbox', { name: `Weight per side for ${ex.name}` })).toHaveCount(0);
      await expect(scope.getByText('reps per leg / arm')).toBeVisible();
      await expect(scope.getByText(/W(eigh)?t \(kg.each\)/)).toBeVisible();
      await shoot(page, `wb4-dumbbell-${s.size}`);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(s.viewport.width);
      if (s.size === 'iphone') await scope.getByRole('button', { name: 'Done' }).click();

      // `next dev`'s corner badge sits on the phone's Save bar locally (CI runs `next start`, which has none).
      await page.evaluate(() => document.querySelectorAll('nextjs-portal').forEach((e) => e.remove()));
      await page.getByRole('button', { name: 'Save workout' }).click();
      await expect(page).toHaveURL(/\/workouts\/[0-9a-f-]{36}$/);
      await expect(page.getByText('Saved')).toBeVisible();
      const id = page.url().split('/').pop()!;
      // Saved as weight_per_side, so today's client app (which reads it as "/ side") stays meaningful.
      const row = await admin.from('workout_exercises').select('weight_per_side, each_side').eq('workout_id', id).single();
      expect(row.data).toEqual({ weight_per_side: true, each_side: false });

      await page.reload();
      if (s.size === 'iphone' || s.size === 'ipad') {
        await expect(page.getByRole('button', { name: new RegExp(`^${ex.name}: 3 × 12 @ 14 kg each`) })).toBeVisible();
      } else {
        await expect(page.getByText(/Weight \(kg.each\)/)).toBeVisible();
      }
      await shoot(page, `wb4-dumbbell-saved-${s.size}`);
    });

    test(`a barbell exercise is total weight and saves weight_per_side false (${s.size})`, async ({ page }) => {
      test.slow();
      const ex = await customExercise('Back Squat', 'Barbell');
      const name = `WPS Lower ${unique()}`;
      created.workoutNames.push(name);
      await signInAsCoach(page);
      await page.goto('/workouts/new');
      await page.getByLabel('Workout name').fill(name);
      await pickExercise(page, '+ Exercise', ex.name);
      let scope: Locator;
      if (s.size === 'iphone') {
        await page.getByRole('button', { name: new RegExp(`^${ex.name}: `) }).click();
        scope = page.getByRole('dialog', { name: ex.name, exact: true });
      } else {
        scope = page.getByRole('region', { name: ex.name });
        const folded = page.getByRole('button', { name: new RegExp(`^${ex.name}: `) });
        if ((await folded.isVisible()) && (await folded.getAttribute('aria-expanded')) === 'false') await folded.click();
      }
      const set1 = scope.getByRole('group', { name: `${ex.name} set 1`, exact: true });
      await set1.getByLabel('Reps').fill('5');
      await set1.getByLabel('Weight (kg)').fill('60');
      await expect(scope.getByText(/each\)/)).toHaveCount(0);
      // The card header names the equipment (board WB4); the iPhone and iPad portrait editors have no such header.
      if (s.size === 'desktop') await expect(scope.getByText('Barbell', { exact: true })).toBeVisible();
      await shoot(page, `wb4-barbell-${s.size}`);
      if (s.size === 'iphone') await scope.getByRole('button', { name: 'Done' }).click();
      await page.evaluate(() => document.querySelectorAll('nextjs-portal').forEach((e) => e.remove()));
      await page.getByRole('button', { name: 'Save workout' }).click();
      await expect(page).toHaveURL(/\/workouts\/[0-9a-f-]{36}$/);
      const id = page.url().split('/').pop()!;
      const row = await admin.from('workout_exercises').select('weight_per_side').eq('workout_id', id).single();
      expect(row.data).toEqual({ weight_per_side: false });
    });

    test(`the coach session logger shows the substitutes and Switch works (${s.size})`, async ({ page }) => {
      test.slow();
      const client = await newClient();
      const sub = await customExercise('Dumbbell Rear Lunge');
      const today = await browserToday(page);
      const workoutId = await seedSectionedWorkout(admin, { workspaceId, clientId: client.id, name: `WPS Logs ${unique()}`, scheduledOn: today, sections: [], blocks: [{ exercises: ['Barbell Squat'] }, { exercises: ['Pushups'] }] });
      created.workouts.push(workoutId);
      const squat = await admin.from('workout_exercises').select('id, exercises(name)').eq('workout_id', workoutId);
      const squatRow = squat.data!.find((r) => (r.exercises as { name: string } | null)?.name === 'Barbell Squat')!;
      const set = () => ({ id: crypto.randomUUID(), setType: 'normal', targetRepsMin: 10, targetRepsMax: 10, targetWeightKg: 20, targetDurationS: null, targetDistanceM: null, toFailure: false, restSeconds: 90, note: null });
      const ins = await admin.from('workout_substitutes').insert({
        workout_exercise_id: squatRow.id, workout_id: workoutId, workspace_id: workspaceId, client_id: client.id, position: 0, exercise_id: sub.id,
        note: 'On wooden box (reverse box lunge)', sets: [set(), set(), set()] as never,
      } as never);
      if (ins.error) throw ins.error;

      await signInAsCoach(page);
      await page.goto(`/clients/${client.id}/log/${workoutId}`);
      await page.getByRole('button', { name: 'Start session' }).click();
      // The exercise list is behind "Exercises · 1 of 2" (a popover, or a sheet on a phone).
      await page.getByRole('button', { name: /^Exercises/ }).click();
      const nav = page.getByRole('dialog', { name: /^Exercises/ });
      await expect(nav.getByRole('button', { name: /Barbell Squat/ })).toContainText('1 sub');
      await expect(nav.getByRole('button', { name: /Pushups/ })).not.toContainText('sub');
      await page.keyboard.press('Escape');
      await expect(nav).toHaveCount(0);
      const card = page.getByTestId('substitute-card');
      await expect(card).toContainText('Machine taken? Substitute');
      await expect(card).toContainText(sub.name);
      await expect(card).toContainText('On wooden box (reverse box lunge) · 3 × 10 reps · 20 kg');
      await shoot(page, `session-logger-${s.size}`);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(s.viewport.width);

      await card.getByRole('button', { name: `Switch to ${sub.name}` }).click();
      await expect(page.getByRole('heading', { level: 2, name: sub.name })).toBeVisible();
      await expect(card).toContainText('Doing the substitute (planned: Barbell Squat)');
      await expect(card.getByRole('button', { name: 'Switch to Barbell Squat' })).toBeVisible();
      await expect(page.getByText('Coach: 3 × 10 reps · 20 kg')).toBeVisible();
      // Saved: the log on the server is doing the substitute.
      await expect.poll(async () => {
        const l = await admin.from('workout_logs').select('id').eq('workout_id', workoutId).maybeSingle();
        if (!l.data) return 0;
        const e = await admin.from('log_exercises').select('exercise_id, substitute_id').eq('log_id', l.data.id).eq('exercise_id', sub.id);
        return e.data?.length ?? 0;
      }, { timeout: 10_000 }).toBe(1);
      await shoot(page, `session-logger-switched-${s.size}`);
    });

    test(`the live view shows "Doing the substitute" with its note (${s.size})`, async ({ page }) => {
      test.slow();
      const client = await newClient();
      const today = await browserToday(page);
      const lunge = await customExercise('Dumbbell Rear Lunge');
      const pick = async (n: string) => {
        const r = await admin.from('exercises').select('id, name, tracking_type').eq('name', n).is('workspace_id', null).limit(1).single();
        if (r.error) throw r.error;
        return { id: r.data.id, name: r.data.name, trackingType: r.data.tracking_type };
      };
      const [split, press, hack] = await Promise.all([pick('Barbell Squat'), pick('Barbell Deadlift'), pick('Bodyweight Squat')]);
      const uuid = () => crypto.randomUUID();
      let doc: WorkoutDoc = emptyWorkout(uuid, `WPS Live ${unique()}`);
      doc = addStraightBlock(doc, split, uuid, 3);
      doc = addStraightBlock(doc, press, uuid, 3);
      const b0 = doc.blocks[0]!;
      doc = addSubstitute(doc, b0.id, b0.exercises[0]!.id, { id: lunge.id, name: lunge.name, trackingType: 'weight_reps' }, uuid);
      doc = updateSubstitute(doc, b0.id, b0.exercises[0]!.id, doc.blocks[0]!.exercises[0]!.substitutes[0]!.id, { note: 'On wooden box (reverse box lunge)' });
      const b1 = doc.blocks[1]!;
      doc = addSubstitute(doc, b1.id, b1.exercises[0]!.id, hack, uuid);
      const w = await admin.from('workouts').insert({ id: doc.id, workspace_id: workspaceId, client_id: client.id, scheduled_on: today, name: doc.name });
      if (w.error) throw w.error;
      created.workouts.push(doc.id);

      // The client's phone: starts the workout, swaps to the substitute and ticks a set.
      const phone: SupabaseClient<Database> = createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
      const signedIn = await phone.auth.signInWithPassword({ email: client.email, password: 'wps-password-123' });
      if (signedIn.error) throw signedIn.error;
      let log: WorkoutLogDoc = { ...startLogFromWorkout(doc, uuid, new Date(Date.now() - 10 * 60_000).toISOString()), revision: 1 };
      const ex = log.blocks[0]!.exercises[0]!;
      log = chooseSubstitute(log, ex.id, ex.substituteOptions[1]!.substituteId, uuid, new Date().toISOString());
      const first = log.blocks[0]!.exercises[0]!.sets[0]!;
      log = completeSetWith(log, first.id, { weightKg: 20, reps: 10, durationS: null, distanceM: null }, new Date().toISOString());
      const saved = await phone.rpc('save_workout_log', { p_doc: log as never });
      if (saved.error) throw saved.error;

      await signInAsCoach(page);
      await page.goto(`/clients/${client.id}/logs/${log.id}`);
      const doing = page.getByRole('listitem', { name: lunge.name });
      await expect(doing.getByTestId('substitute-status')).toHaveText('Doing the substitute (planned: Barbell Squat)');
      await expect(doing).toContainText('Note: On wooden box (reverse box lunge)');
      await expect(page.getByRole('listitem', { name: 'Barbell Deadlift' })).toContainText('Substitute if taken: Bodyweight Squat');
      await shoot(page, `live-view-${s.size}`);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(s.viewport.width);
    });
  });
}

// Not size-bound: what a swap did to a weight must survive the real save and the real read (log_exercises.swapped_from).
// Every row of the rule is in packages/shared/test/logs/swap-weight-table.test.ts.
test('swap to dumbbells, tick, reload, Undo: the converted weight stays marked in the saved log', async ({ page }) => {
  test.slow();
  const client = await newClient();
  const db = await customExercise('Dumbbell Goodmorning', 'Dumbbell');
  // Barbell Squat, 3 sets planned at 100 kg.
  const workoutId = await seedLoggerWorkout(admin, { workspaceId, clientId: client.id, scheduledOn: await browserToday(page) });
  created.workouts.push(workoutId);
  /** The first exercise as the server has it (a position counts within its block, so the block is named too). */
  const saved = async () => {
    const l = await admin.from('workout_logs').select('id').eq('workout_id', workoutId).maybeSingle();
    if (!l.data) return null;
    const e = await admin.from('log_exercises').select('weight_per_side, swapped_from, log_blocks!inner(position), log_sets(position, actual_weight_kg, completed_at)').eq('log_id', l.data.id).eq('log_blocks.position', 0).eq('position', 0).single();
    if (e.error) throw e.error;
    const snap = e.data.swapped_from as { exerciseName?: string; done?: { convertedKg?: number }[] } | null;
    return {
      each: e.data.weight_per_side,
      from: snap?.exerciseName ?? null,
      marks: (snap?.done ?? []).map((d) => d.convertedKg),
      ticked: [...e.data.log_sets].sort((a, b) => a.position - b.position).filter((x) => x.completed_at !== null).map((x) => Number(x.actual_weight_kg)),
    };
  };
  const kg = (name: string, n: number) => page.getByLabel(new RegExp(`^KG.*, ${name} Set ${n} of 3$`));
  const doneButton = (name: string, n: number) => page.getByRole('button', { name: `Done: ${name} Set ${n} of 3` });

  await signInAsCoach(page);
  await page.goto(`/clients/${client.id}/log/${workoutId}`);
  await page.getByRole('button', { name: 'Start session' }).click();
  await doneButton('Barbell Squat', 1).click();
  await page.getByRole('button', { name: 'Swap Barbell Squat' }).click();
  const picker = page.getByRole('dialog', { name: 'Swap Barbell Squat' });
  await picker.getByRole('searchbox').fill(db.name);
  await picker.getByRole('listitem').filter({ hasText: db.name }).getByRole('button').click();
  await expect(page.getByRole('heading', { level: 2, name: db.name })).toBeVisible();

  // 100 on the bar is 50 each, and it does not fill the next set (the pre-fill is the box's placeholder).
  await expect(kg(db.name, 1)).toHaveValue('50');
  await expect(kg(db.name, 2)).toHaveValue('');
  await expect(kg(db.name, 2)).toHaveAttribute('placeholder', '');
  await kg(db.name, 2).fill('30');
  await kg(db.name, 2).press('Tab');
  await doneButton(db.name, 2).click();
  await expect.poll(saved, { timeout: 10_000 }).toEqual({ each: true, from: 'Barbell Squat', marks: [50], ticked: [50, 30] });

  // Only what the server saved: no copy kept by this browser.
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.getByRole('heading', { level: 2, name: db.name })).toBeVisible();
  await expect(kg(db.name, 1)).toHaveValue('50');
  await page.getByRole('button', { name: 'Undo swap: back to Barbell Squat' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Barbell Squat' })).toBeVisible();
  await expect(kg('Barbell Squat', 1)).toHaveValue('100');
  await expect(kg('Barbell Squat', 2)).toHaveValue('60');
  await expect(kg('Barbell Squat', 3)).toHaveAttribute('placeholder', '100');
  await expect.poll(saved, { timeout: 10_000 }).toEqual({ each: false, from: 'Barbell Squat', marks: [60], ticked: [100, 60] });

  // Read back once more: still no swap to undo, and the planned 100 still wins over the converted 60.
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.getByRole('heading', { level: 2, name: 'Barbell Squat' })).toBeVisible();
  await expect(page.getByTestId('swapped-from')).toHaveCount(0);
  await expect(kg('Barbell Squat', 3)).toHaveAttribute('placeholder', '100');
});
