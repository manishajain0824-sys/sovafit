import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { demoWorkspace, unique } from './assign-helpers';
import { WEB_URL, answerBlankExercises, serviceClient, signInAsCoach } from './helpers';
import { SIZES, auditInPage } from './ui-audit-rules';

// Luis's builder feedback (approved board, 29 Nov), at phone, iPad and desktop sizes:
// - a superset's exercises share one box in its colour, with the "Superset" chip on the line between them (tap it to
//   split); between two separate exercises a small outlined "Superset" chip joins them;
// - Reorder is one list of section headings and exercises: a heading moves its whole section, an exercise stepped
//   past a heading joins that section, and a section left with no exercises goes on Done.
// Screenshots go to LUIS_SHOTS_DIR when it is set.

const admin = serviceClient();
const SHOTS = process.env.LUIS_SHOTS_DIR;
const created: string[] = [];
test.afterAll(async () => {
  if (created.length) await admin.from('workouts').delete().in('id', created);
});

const SQUAT = 'Barbell Squat';
const DEADLIFT = 'Barbell Deadlift';
const RDL = 'Dumbbell Romanian Deadlift';
const LUNGE = 'Dumbbell Walking Lunge';
const ROW = 'Kettlebell Upright Row';

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  // After pop-ups have faded in.
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished)));
  await page.waitForTimeout(300);
  // The whole page for the list; just the window while a pop-up is open (a full-page capture misplaces it).
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: (await page.locator('dialog[open]').count()) === 0 });
}

/**
 * A library workout: Squat (no section) · Warm-Up: superset Deadlift + RDL, then Lunge · Main: Upright Row. Each
 * exercise 2 × 8 @ 20 kg.
 */
async function seed(): Promise<string> {
  const workspaceId = await demoWorkspace(admin);
  const w = await admin.from('workouts').insert({ workspace_id: workspaceId, name: `Luis builder ${unique()}` }).select('id').single();
  if (w.error) throw w.error;
  created.push(w.data.id);
  const warm = { id: randomUUID(), name: 'Warm-Up' };
  const main = { id: randomUUID(), name: 'Main' };
  const blocks = [
    { kind: 'straight', section: null, exercises: [SQUAT] },
    { kind: 'superset', section: warm, exercises: [DEADLIFT, RDL] },
    { kind: 'straight', section: warm, exercises: [LUNGE] },
    { kind: 'straight', section: main, exercises: [ROW] },
  ] as const;
  for (const [position, b] of blocks.entries()) {
    const blk = await admin
      .from('workout_blocks')
      .insert({ workout_id: w.data.id, workspace_id: workspaceId, position, kind: b.kind, section_id: b.section?.id ?? null, section_name: b.section?.name ?? null })
      .select('id')
      .single();
    if (blk.error) throw blk.error;
    for (const [k, name] of b.exercises.entries()) {
      const ex = await admin.from('exercises').select('id').eq('name', name).is('workspace_id', null).limit(1).single();
      if (ex.error) throw ex.error;
      const we = await admin
        .from('workout_exercises')
        .insert({ block_id: blk.data.id, workout_id: w.data.id, workspace_id: workspaceId, position: k, exercise_id: ex.data.id })
        .select('id')
        .single();
      if (we.error) throw we.error;
      const sets = await admin.from('workout_sets').insert(
        [0, 1].map((p) => ({
          workout_exercise_id: we.data.id,
          workout_id: w.data.id,
          workspace_id: workspaceId,
          position: p,
          target_reps_min: 8,
          target_reps_max: 8,
          target_weight_kg: 20,
          rest_seconds: k === 0 && b.kind === 'superset' ? 0 : 90,
        })),
      );
      if (sets.error) throw sets.error;
    }
  }
  return w.data.id;
}

/** The saved blocks in order: their exercises and section name. */
async function saved(id: string): Promise<Array<{ section: string | null; exercises: string[] }>> {
  const { data, error } = await admin
    .from('workout_blocks')
    .select('position, section_name, workout_exercises(position, exercises(name))')
    .eq('workout_id', id)
    .order('position');
  if (error) throw error;
  return data.map((b) => ({
    section: b.section_name,
    exercises: (b.workout_exercises as unknown as { position: number; exercises: { name: string } }[])
      .sort((x, y) => x.position - y.position)
      .map((e) => e.exercises.name),
  }));
}

/** The visible list of exercises (the iPad cards, the wide screens' rows or the phone's rows). */
const visible = (l: Locator) => l.locator('visible=true');

/**
 * Where the list is: on desktop (two panes) the "Exercises" pane on the left. Its right pane ("Exercise details")
 * draws the same superset box around the exercises' editors, so a page-wide count would see two boxes there.
 */
const listOf = (page: Page, size: string) => (size === 'desktop' ? page.getByRole('region', { name: 'Exercises', exact: true }) : page);

async function open(page: Page, id: string, size: string) {
  await signInAsCoach(page);
  await page.goto(`/workouts/${id}`);
  await expect(visible(listOf(page, size).getByRole('group', { name: `Superset: ${DEADLIFT} and ${RDL}`, exact: true }))).toBeVisible();
  // Desktop: the server HTML has only the left pane; the right pane's editors (and its copy of the box) render once
  // React has hydrated and measured the width. Wait for them, so nothing below races hydration.
  if (size === 'desktop') await expect(page.locator('[data-pane-card]').first()).toBeVisible();
}

async function save(page: Page) {
  // dispatchEvent: in `next dev` its corner badge can sit over the phone's Save.
  await page.getByRole('button', { name: 'Save workout' }).locator('visible=true').first().dispatchEvent('click');
  await answerBlankExercises(page);
  await expect(page.getByText('Saved').first()).toBeVisible();
}

for (const { size, use } of SIZES) {
  test.describe(size, () => {
    test.use(use);

    test('a superset is one box with the chip on its divider; small chips join and split', async ({ page }) => {
      const id = await seed();
      await open(page, id, size);
      const box = visible(listOf(page, size).getByRole('group', { name: `Superset: ${DEADLIFT} and ${RDL}`, exact: true }));
      await expect(box).toHaveCount(1);
      if (size === 'desktop') {
        // The right pane reads like the list: the same one box, around both exercises' editors.
        const paneBox = page.getByRole('region', { name: 'Exercise details', exact: true }).getByRole('group', { name: `Superset: ${DEADLIFT} and ${RDL}`, exact: true });
        await expect(paneBox).toHaveCount(1);
        await expect(paneBox.locator('[data-pane-card]')).toHaveCount(2);
      }
      // Both exercises are inside the one box, with the pressed chip between them.
      await expect(box.getByRole('button', { name: new RegExp(`^${DEADLIFT}: `) })).toHaveCount(1);
      await expect(box.getByRole('button', { name: new RegExp(`^${RDL}: `) })).toHaveCount(1);
      const inside = visible(page.getByRole('button', { name: `Superset ${DEADLIFT} with ${RDL}`, exact: true }));
      await expect(box.getByRole('button', { name: `Superset ${DEADLIFT} with ${RDL}`, exact: true })).toHaveAttribute('aria-pressed', 'true');
      // The chip to the next exercise sits outside the box, outlined.
      const between = visible(page.getByRole('button', { name: `Superset ${RDL} with ${LUNGE}`, exact: true }));
      await expect(between).toHaveAttribute('aria-pressed', 'false');
      await expect(box.getByRole('button', { name: `Superset ${RDL} with ${LUNGE}`, exact: true })).toHaveCount(0);
      // No chip across a section heading.
      await expect(visible(page.getByRole('button', { name: `Superset ${SQUAT} with ${DEADLIFT}`, exact: true }))).toHaveCount(0);
      // Small: a 44 px tap area at most, and no sideways scroll, no tiny targets or overlaps in the builder.
      expect((await between.boundingBox())!.height).toBeLessThanOrEqual(46);
      // Wide screens (the list on the left, head coach 8 Dec): the chip is a slim pill on the seam between two rows; its
      // 44 px tap area is a ::after the audit can't see, reaching into the rows by design.
      const seam = '[class*="_paneList"] [class*="_supersetChip"]';
      const allow = size === 'desktop' ? [{ i: 0, rule: 'target', selector: seam }, { i: 1, rule: 'overlap', selector: seam }] : [];
      const audit = await page.evaluate(auditInPage, { minTarget: size === 'desktop' ? 24 : 44, allow, scope: '[data-workout-builder]' });
      expect(audit.found.map((f) => `${f.rule}: ${f.detail}`)).toEqual([]);
      await shot(page, `supersets-${size}`);

      // Splitting from the keyboard: the chip keeps focus as it leaves the box.
      await inside.focus();
      await page.keyboard.press('Enter');
      await expect(inside).toHaveAttribute('aria-pressed', 'false');
      await expect(inside).toBeFocused();
      await expect(visible(page.getByRole('group', { name: /^Superset: / }))).toHaveCount(0);
      // Joining the next two makes a new box.
      await between.click();
      // .first(): on wide screens the right pane shows the same box around the exercises' cards.
      await expect(visible(page.getByRole('group', { name: `Superset: ${RDL} and ${LUNGE}`, exact: true })).first()).toBeVisible();
      await save(page);
      expect(await saved(id)).toEqual([
        { section: null, exercises: [SQUAT] },
        { section: 'Warm-Up', exercises: [DEADLIFT] },
        { section: 'Warm-Up', exercises: [RDL, LUNGE] },
        { section: 'Main', exercises: [ROW] },
      ]);
    });

    test('Reorder moves whole sections and exercises across them, and drops an emptied section', async ({ page }) => {
      const id = await seed();
      await open(page, id, size);
      if (size === 'phone') {
        await page.getByRole('button', { name: 'More', exact: true }).click();
        await page.getByRole('dialog', { name: 'More' }).getByRole('button', { name: /^Reorder/ }).click();
      } else {
        await page.getByRole('button', { name: 'Reorder', exact: true }).click();
      }
      const dialog = page.getByRole('dialog', { name: 'Reorder', exact: true });
      // Two or more sections: it opens on "Whole sections", a heading carrying its exercises.
      await expect(dialog.getByText('Drag a section: its exercises move with it.')).toBeVisible();
      await expect(dialog.getByRole('radio', { name: 'Whole sections', exact: true })).toHaveAttribute('aria-checked', 'true');
      const rows = dialog.locator('li');
      await expect(rows).toHaveText([new RegExp(SQUAT), /Warm-Up/, new RegExp(`Superset.*${DEADLIFT}.*${RDL}`), new RegExp(LUNGE), /Main/, new RegExp(ROW)]);
      await shot(page, `reorder-${size}`);

      // Main (heading and Upright Row) goes above Warm-Up.
      await dialog.getByRole('button', { name: 'Move section Main and its 1 exercise up', exact: true }).click();
      await expect(rows).toHaveText([new RegExp(SQUAT), /Main/, new RegExp(ROW), /Warm-Up/, /Superset/, new RegExp(LUNGE)]);
      await expect(dialog.getByRole('button', { name: 'Move section Main and its 1 exercise up', exact: true })).toBeDisabled();
      // Single exercises from here on: past a heading an exercise joins that section.
      await dialog.getByRole('radio', { name: 'Single exercises', exact: true }).click();
      await expect(dialog.getByText('Drag an exercise: past a heading it joins that section.')).toBeVisible();
      // Upright Row steps down past the Warm-Up heading: it joins Warm-Up, and Main is left empty.
      await dialog.getByRole('button', { name: `Move ${ROW} down`, exact: true }).click();
      await expect(rows).toHaveText([new RegExp(SQUAT), /Main/, /Warm-Up/, new RegExp(ROW), /Superset/, new RegExp(LUNGE)]);
      await expect(dialog.getByRole('button', { name: `Move ${ROW} down`, exact: true })).toBeFocused();
      await expect(dialog.getByText('No exercises left: this section goes when you press Done.')).toBeVisible();
      // The superset steps up one row, both exercises as one.
      await dialog.getByRole('button', { name: `Move Superset: ${DEADLIFT}, ${RDL} up`, exact: true }).click();
      await expect(rows).toHaveText([new RegExp(SQUAT), /Main/, /Warm-Up/, /Superset/, new RegExp(ROW), new RegExp(LUNGE)]);
      await shot(page, `reorder-moved-${size}`);
      await dialog.getByRole('button', { name: 'Done', exact: true }).click();
      await expect(dialog).toBeHidden();
      await save(page);
      // Main had nothing left, so it is gone.
      expect(await saved(id)).toEqual([
        { section: null, exercises: [SQUAT] },
        { section: 'Warm-Up', exercises: [DEADLIFT, RDL] },
        { section: 'Warm-Up', exercises: [ROW] },
        { section: 'Warm-Up', exercises: [LUNGE] },
      ]);
    });
  });
}

for (const { size, use } of SIZES) {
  test.describe(`${size}, light theme`, () => {
    test.use(use);

    test('screenshots only: the boxes and Reorder in the light theme', async ({ page }) => {
      test.skip(!SHOTS, 'Only takes screenshots (set LUIS_SHOTS_DIR).');
      const id = await seed();
      await open(page, id, size);
      await page.context().addCookies([{ name: 'ct-theme', value: 'light', url: WEB_URL }]);
      await page.reload();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
      await expect(visible(listOf(page, size).getByRole('group', { name: `Superset: ${DEADLIFT} and ${RDL}`, exact: true }))).toBeVisible();
      await shot(page, `supersets-${size}-light`);
      if (size === 'phone') {
        await page.getByRole('button', { name: 'More', exact: true }).click();
        await page.getByRole('dialog', { name: 'More' }).getByRole('button', { name: /^Reorder/ }).click();
      } else {
        await page.getByRole('button', { name: 'Reorder', exact: true }).click();
      }
      await expect(page.getByRole('dialog', { name: 'Reorder', exact: true })).toBeVisible();
      await shot(page, `reorder-${size}-light`);
    });
  });
}

test.describe('drag', () => {
  test.use(SIZES[2]!.use);

  test('dragging a heading moves its section; dragging an exercise past a heading moves it in; Cancel asks first', async ({ page }) => {
    const id = await seed();
    await open(page, id, 'desktop');
    await page.getByRole('button', { name: 'Reorder', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Reorder', exact: true });
    const rows = dialog.locator('li');
    const handle = (text: string | RegExp) => rows.filter({ hasText: text }).locator('[aria-hidden="true"]').first();
    const drag = async (from: Locator, to: Locator, below: boolean) => {
      // Rows still sliding from the last move are measured where they settle.
      await dialog.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((x) => x.finished)));
      const a = (await from.boundingBox())!;
      const b = (await to.boundingBox())!;
      await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
      await page.mouse.down();
      const y = below ? b.y + b.height + 4 : b.y - 4;
      await page.mouse.move(a.x + a.width / 2, y, { steps: 12 });
      await page.mouse.up();
    };
    // Main's heading dragged above Warm-Up's: the section and its exercise move together.
    await drag(handle(/^⠿Main/), rows.filter({ hasText: /^⠿Warm-Up/ }), false);
    await expect(rows).toHaveText([new RegExp(SQUAT), /Main/, new RegExp(ROW), /Warm-Up/, /Superset/, new RegExp(LUNGE)]);
    // Lunge dragged up past the Warm-Up heading joins Main (single exercises move in "Single exercises").
    await dialog.getByRole('radio', { name: 'Single exercises', exact: true }).click();
    // A heading has no handle in this mode.
    await drag(handle(new RegExp(LUNGE)), rows.filter({ hasText: /^Warm-Up/ }), false);
    await expect(rows).toHaveText([new RegExp(SQUAT), /Main/, new RegExp(ROW), new RegExp(LUNGE), /Warm-Up/, /Superset/]);

    // Cancel asks before throwing the moves away; the workout stays as it was.
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await dialog.getByRole('button', { name: 'Discard', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('status').filter({ hasText: 'Unsaved changes' })).toHaveCount(0);
  });
});
