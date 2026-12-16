import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { demoWorkspace, freshClient, unique } from './assign-helpers';
import { pickExercise, serviceClient, signInAsCoach } from './helpers';
import { THEME_COOKIE } from '../src/lib/theme';

// Boards WB1 (auto-fill from set 1) and WB2 (on Save or Assign, no empty sets reach a client), PO-approved
// 2026-11-23, at iPhone, iPad and desktop widths in dark and light. Fictional people and custom exercises only.
// WB_SHOTS=<dir> saves a screenshot of each screen per size and scheme.
const admin = serviceClient();
const SHOTS = process.env.WB_SHOTS;
const created: { exercises: string[]; workouts: string[]; users: string[] } = { exercises: [], workouts: [], users: [] };
let workspaceId: string;

test.beforeAll(async () => {
  workspaceId = await demoWorkspace(admin);
});

test.afterAll(async () => {
  if (created.workouts.length) {
    await admin.from('workouts').delete().in('source_workout_id', created.workouts);
    await admin.from('workouts').delete().in('id', created.workouts);
  }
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
const SCHEMES = ['dark', 'light'] as const;

/** axe-core's serious and critical WCAG 2.2 AA problems (colour contrast included) inside one part of the page. */
async function axeProblems(page: Page, selector: string): Promise<string[]> {
  const r = await new AxeBuilder({ page }).include(selector).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  return r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
}

async function shoot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

async function customExercise(label: string): Promise<{ id: string; name: string }> {
  const name = `${label} ${unique()}`;
  const { data, error } = await admin.from('exercises').insert({ workspace_id: workspaceId, source: 'custom', name, tracking_type: 'weight_reps', equipment: 'cable' }).select('id').single();
  if (error) throw error;
  created.exercises.push(data.id);
  return { id: data.id, name };
}

type SeedSet = { reps: number | null; kg: number | null };

/** A library workout of straight exercises, each with the given sets (null: blank), written straight to the tables. */
async function seedLibrary(name: string, exercises: Array<{ id: string; sets: SeedSet[] }>): Promise<string> {
  const w = await admin.from('workouts').insert({ workspace_id: workspaceId, name }).select('id').single();
  if (w.error) throw w.error;
  created.workouts.push(w.data.id);
  for (const [position, ex] of exercises.entries()) {
    const b = await admin.from('workout_blocks').insert({ workout_id: w.data.id, workspace_id: workspaceId, position }).select('id').single();
    if (b.error) throw b.error;
    const e = await admin.from('workout_exercises').insert({ block_id: b.data.id, workout_id: w.data.id, workspace_id: workspaceId, position: 0, exercise_id: ex.id }).select('id').single();
    if (e.error) throw e.error;
    const s = await admin.from('workout_sets').insert(
      ex.sets.map((set, p) => ({
        workout_exercise_id: e.data.id, workout_id: w.data.id, workspace_id: workspaceId, position: p,
        target_reps_min: set.reps, target_reps_max: set.reps, target_weight_kg: set.kg,
      })),
    );
    if (s.error) throw s.error;
  }
  return w.data.id;
}

/** The exercise's editor: its own screen on an iPhone, the card elsewhere (unfolded on an iPad). */
async function openExercise(page: Page, size: string, name: string): Promise<Locator> {
  if (size === 'iphone') {
    await page.getByRole('button', { name: new RegExp(`^${name}: `) }).first().click();
    return page.getByRole('dialog', { name, exact: true });
  }
  const folded = page.getByRole('button', { name: new RegExp(`^${name}: `) });
  if ((await folded.isVisible()) && (await folded.getAttribute('aria-expanded')) === 'false') await folded.click();
  // Desktop: the list row picks the exercise for the right pane.
  const row = page.locator(`[data-card-id]`).filter({ hasText: name }).first();
  if (size === 'desktop' && (await row.isVisible())) await row.click();
  return page.getByRole('region', { name });
}

/** The coach site's Appearance (dark is its default); set per test, as the UI audit does. */
async function useScheme(page: Page, scheme: (typeof SCHEMES)[number]) {
  await page.context().addCookies([{ name: THEME_COOKIE, value: scheme, url: test.info().project.use.baseURL ?? 'http://localhost:3000' }]);
}

const setRow = (scope: Locator, name: string, n: number) => scope.getByRole('group', { name: `${name} set ${n}`, exact: true });
const removeDevBadge = (page: Page) => page.evaluate(() => document.querySelectorAll('nextjs-portal').forEach((e) => e.remove()));

for (const s of SIZES) {
  for (const scheme of SCHEMES) {
    test.describe(`${s.size} ${scheme}`, () => {
      test.use({ viewport: s.viewport, hasTouch: s.hasTouch, colorScheme: scheme });

      test(`WB1: typing set 1 fills untouched sets; a changed set keeps its own; the links survive reopening (${s.size}, ${scheme})`, async ({ page }) => {
        test.slow();
        const ex = await customExercise('Seated Cable Row');
        const name = `WB Pull ${unique()}`;
        await signInAsCoach(page);
        await useScheme(page, scheme);
        await page.goto('/workouts/new');
        await page.getByLabel('Workout name').fill(name);
        await pickExercise(page, '+ Exercise', ex.name);

        let scope = await openExercise(page, s.size, ex.name);
        for (let i = 0; i < 2; i++) await scope.getByRole('button', { name: `Add a set to ${ex.name}` }).click();
        await shoot(page, `wb1-just-added-${s.size}-${scheme}`);
        await setRow(scope, ex.name, 1).getByLabel('Reps').fill('12');
        await setRow(scope, ex.name, 1).getByLabel('Weight (kg)').fill('30');
        // Sets 2 and 3 copy set 1, shown dashed and read out as copied.
        for (const n of [2, 3]) {
          await expect(setRow(scope, ex.name, n)).toHaveAttribute('data-auto', 'true');
          await expect(setRow(scope, ex.name, n).getByLabel('Reps', { exact: true })).toHaveAccessibleDescription('Copied from set 1 until you change it');
          await expect(setRow(scope, ex.name, n).getByLabel('Reps', { exact: true })).toHaveValue('12');
          await expect(setRow(scope, ex.name, n).getByLabel('Weight (kg)')).toHaveValue('30');
        }
        await expect(scope.getByTestId('autofill-hint')).toHaveText('Sets 2–3 copy set 1 until you change them');
        // Move focus off the boxes, so the dashed (unfocused) look is what is checked and shown.
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        expect(await axeProblems(page, `[role="group"][aria-label="${ex.name} set 2"]`)).toEqual([]);
        await shoot(page, `wb1-typed-set1-${s.size}-${scheme}`);

        // Set 3 changed: it keeps its own number when set 1 changes again.
        await setRow(scope, ex.name, 3).getByLabel('Weight (kg)').fill('27.5');
        await setRow(scope, ex.name, 1).getByLabel('Weight (kg)').fill('32.5');
        await expect(setRow(scope, ex.name, 2).getByLabel('Weight (kg)')).toHaveValue('32.5');
        await expect(setRow(scope, ex.name, 3).getByLabel('Weight (kg)')).toHaveValue('27.5');
        await expect(setRow(scope, ex.name, 3)).not.toHaveAttribute('data-auto', 'true');
        await expect(scope.getByTestId('autofill-hint')).toHaveText('Set 2 copies set 1 until you change it');
        await shoot(page, `wb1-set3-changed-${s.size}-${scheme}`);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(s.viewport.width);
        if (s.size === 'iphone') await scope.getByRole('button', { name: 'Done' }).click();

        await removeDevBadge(page);
        await page.getByRole('button', { name: 'Save workout' }).click();
        await expect(page).toHaveURL(/\/workouts\/[0-9a-f-]{36}$/);
        const id = page.url().split('/').pop()!;
        created.workouts.push(id);
        const sets = await admin.from('workout_sets').select('position, auto_filled, target_weight_kg').eq('workout_id', id).order('position');
        expect(sets.data!.map((x) => [x.auto_filled, Number(x.target_weight_kg)])).toEqual([[false, 32.5], [true, 32.5], [false, 27.5]]);

        // Reopened, set 2 still follows set 1.
        await page.reload();
        scope = await openExercise(page, s.size, ex.name);
        await setRow(scope, ex.name, 1).getByLabel('Reps').fill('10');
        await expect(setRow(scope, ex.name, 2).getByLabel('Reps', { exact: true })).toHaveValue('10');
        await expect(setRow(scope, ex.name, 3).getByLabel('Reps')).toHaveValue('12');
      });

      test(`WB2: Save asks once about blank exercises, then fills blank sets with Undo (${s.size}, ${scheme})`, async ({ page }) => {
        test.slow();
        const row = await customExercise('Seated Cable Row');
        const pull = await customExercise('Wide-Grip Lat Pulldown');
        const curl = await customExercise('Cable Curl');
        const name = `WB Save ${unique()}`;
        const id = await seedLibrary(name, [
          { id: row.id, sets: [{ reps: 12, kg: 30 }, { reps: null, kg: null }, { reps: null, kg: null }] },
          { id: pull.id, sets: [{ reps: null, kg: null }, { reps: null, kg: null }, { reps: null, kg: null }] },
          // Reps with no weight: never asked about (the client picks the weight).
          { id: curl.id, sets: [{ reps: 12, kg: null }, { reps: 12, kg: null }] },
        ]);
        await signInAsCoach(page);
        await useScheme(page, scheme);
        await page.goto(`/workouts/${id}`);
        // Something to save.
        await page.getByLabel('Workout name').fill(`${name} v2`);
        await removeDevBadge(page);
        await page.getByRole('button', { name: 'Save workout' }).click();

        const ask = page.getByRole('alertdialog', { name: `${pull.name} has no reps or weight` });
        await expect(ask).toBeVisible();
        await expect(ask.getByText('All 3 sets are blank.')).toBeVisible();
        // The standard pop-up: a bottom sheet on a phone, centred on iPad and desktop, with the 44 px × .
        const close = ask.getByRole('button', { name: 'Close' });
        // Measured once the pop-up's opening animation (a small scale-up) has finished.
        await expect.poll(async () => Math.round((await close.boundingBox())!.width)).toBeGreaterThanOrEqual(44);
        const box = (await close.boundingBox())!;
        expect(Math.round(box.height)).toBeGreaterThanOrEqual(44);
        if (s.size !== 'iphone') {
          const d = (await ask.boundingBox())!;
          expect(Math.abs(d.x + d.width / 2 - s.viewport.width / 2)).toBeLessThan(4);
        }
        // Once its opening animation is done (the screenshot and the colour contrast check see the final look).
        await ask.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((x) => x.finished)));
        expect(await axeProblems(page, '[role="alertdialog"]')).toEqual([]);
        await shoot(page, `wb2-ask-${s.size}-${scheme}`);

        // × cancels: nothing saved.
        await close.click();
        await expect(ask).toBeHidden();
        expect((await admin.from('workouts').select('name').eq('id', id).single()).data!.name).toBe(name);

        // Add values: closes and puts the cursor in set 1 of that exercise.
        await page.getByRole('button', { name: 'Save workout' }).click();
        await ask.getByRole('button', { name: 'Add values' }).click();
        await expect(ask).toBeHidden();
        await expect(page.getByRole('group', { name: `${pull.name} set 1`, exact: true }).getByRole('textbox', { name: 'Reps', exact: true })).toBeFocused();
        if (s.size === 'iphone') await page.getByRole('dialog', { name: pull.name, exact: true }).getByRole('button', { name: 'Done' }).click();

        // Client picks: marks it open on purpose and saves; the blank sets under set 1 fill, with Undo.
        await removeDevBadge(page);
        await page.getByRole('button', { name: 'Save workout' }).click();
        await ask.getByRole('button', { name: 'Client picks (shows their last time)' }).click();
        await expect(page.getByText('Filled 2 empty sets from set 1')).toBeVisible();
        await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
        await shoot(page, `wb2-filled-${s.size}-${scheme}`);
        await expect.poll(async () => (await admin.from('workouts').select('name').eq('id', id).single()).data!.name).toBe(`${name} v2`);
        const ex = await admin.from('workout_exercises').select('exercise_id, client_picks, workout_sets(position, target_reps_max, target_weight_kg, auto_filled)').eq('workout_id', id);
        const byEx = new Map(ex.data!.map((e) => [e.exercise_id, e]));
        expect(byEx.get(pull.id)!.client_picks).toBe(true);
        expect(byEx.get(curl.id)!.client_picks).toBe(false);
        const rowSets = [...byEx.get(row.id)!.workout_sets].sort((a, b) => a.position - b.position);
        expect(rowSets.map((x) => [x.target_reps_max, Number(x.target_weight_kg), x.auto_filled])).toEqual([[12, 30, false], [12, 30, true], [12, 30, true]]);
        await expect(page.getByTestId('client-picks-tag').or(page.getByText(/Client picks · /)).filter({ visible: true }).first()).toBeVisible();
        await shoot(page, `wb2-client-picks-${s.size}-${scheme}`);

        // Undo puts the blanks back (unsaved again).
        await page.getByRole('button', { name: 'Undo' }).click();
        await expect(page.getByRole('button', { name: 'Save workout' }).first()).toBeVisible();

        // Saving again doesn't ask about the Client picks exercise.
        await removeDevBadge(page);
        await page.getByRole('button', { name: 'Save workout' }).click();
        await expect(page.getByText('Filled 2 empty sets from set 1')).toBeVisible();
        await expect(ask).toBeHidden();
      });

      test(`WB2: Assign asks the same question and fills blank sets (${s.size}, ${scheme})`, async ({ page }) => {
        test.slow();
        const row = await customExercise('Seated Cable Row');
        const pull = await customExercise('Wide-Grip Lat Pulldown');
        const name = `WB Assign ${unique()}`;
        const id = await seedLibrary(name, [
          { id: row.id, sets: [{ reps: 10, kg: 40 }, { reps: null, kg: null }] },
          { id: pull.id, sets: [{ reps: null, kg: null }, { reps: null, kg: null }] },
        ]);
        const last = `Assign${unique()}`;
        const clientId = await freshClient(admin, workspaceId, 'Vera', last);
        created.users.push(clientId);
        await signInAsCoach(page);
        await useScheme(page, scheme);
        await page.goto(`/workouts?q=${encodeURIComponent(name)}`);
        await page.getByRole('button', { name: `Assign ${name}`, exact: true }).click();
        const dialog = page.getByRole('dialog', { name: `Assign ${name}` });
        await dialog.getByLabel('Search clients').fill(last);
        await dialog.getByRole('checkbox', { name: `Vera ${last}`, exact: true }).click();
        await dialog.getByRole('button', { name: 'Assign', exact: true }).click();
        const panel = dialog.getByTestId('blank-exercises-panel');
        await expect(panel.getByText(`${pull.name} has no reps or weight`)).toBeVisible();
        await shoot(page, `wb2-assign-ask-${s.size}-${scheme}`);
        await panel.getByRole('button', { name: 'Client picks (shows their last time)' }).click();
        await expect(dialog).toBeHidden();
        await expect(page.getByText(`Filled empty sets in ${name} (library) · updates live-synced copies`, { exact: false })).toBeVisible();

        const copy = await admin.from('workouts').select('id').eq('source_workout_id', id).eq('client_id', clientId).single();
        const copied = await admin
          .from('workout_exercises')
          .select('exercise_id, client_picks, workout_sets(position, target_reps_max, target_weight_kg)')
          .eq('workout_id', copy.data!.id);
        const exs = new Map(copied.data!.map((e) => [e.exercise_id, e]));
        expect(exs.get(pull.id)!.client_picks).toBe(true);
        expect([...exs.get(row.id)!.workout_sets].sort((a, b) => a.position - b.position).map((x) => [x.target_reps_max, Number(x.target_weight_kg)])).toEqual([[10, 40], [10, 40]]);
      });
    });
  }
}
