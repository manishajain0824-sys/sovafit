import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { demoWorkspace, freshClient, unique } from './assign-helpers';
import { seedLoggerWorkout, serviceClient, signInAsCoach } from './helpers';
import { THEME_COOKIE } from '../src/lib/theme';

// Undo after a removal (coach web review 24 Dec, findings 1, 2, 7): the workout builder's bin / menu, a form
// question's Delete, and the live session's "Mark all". Each is removed, Undone, and the content is back; the form
// and the session also after the autosave has finished and the page has been reloaded. Pictures of each toast, per
// size and theme, go to ~/sovafit-ops/checks/coach-undo/ (outside the repo). Fictional people and own rows only.
const admin = serviceClient();
const SHOTS = process.env.UNDO_SHOTS ?? join(homedir(), 'sovafit-ops', 'checks', 'coach-undo');
const created: { workouts: string[]; exercises: string[]; forms: string[]; users: string[] } = { workouts: [], exercises: [], forms: [], users: [] };
let workspaceId: string;

test.beforeAll(async () => {
  workspaceId = await demoWorkspace(admin);
  mkdirSync(SHOTS, { recursive: true });
});
test.afterAll(async () => {
  if (created.workouts.length) {
    await admin.from('workout_logs').delete().in('workout_id', created.workouts);
    await admin.from('workouts').delete().in('id', created.workouts);
  }
  if (created.exercises.length) await admin.from('exercises').delete().in('id', created.exercises);
  if (created.forms.length) {
    await admin.from('client_forms').delete().in('template_id', created.forms);
    await admin.from('form_templates').delete().in('id', created.forms);
  }
  for (const id of created.users) await admin.auth.admin.deleteUser(id);
});

const SIZES = [
  { size: 'phone', viewport: { width: 390, height: 844 }, hasTouch: true },
  { size: 'ipad', viewport: { width: 820, height: 1180 }, hasTouch: true },
  { size: 'desktop', viewport: { width: 1280, height: 900 }, hasTouch: false },
] as const;

const setScheme = (page: Page, scheme: 'light' | 'dark') =>
  page.context().addCookies([{ name: THEME_COOKIE, value: scheme, url: test.info().project.use.baseURL ?? 'http://localhost:3000' }]);

async function shoot(page: Page, name: string) {
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
}

/** The toast must be on screen, tappable, and clear of the page's own bottom bar (phone) or its save bar. */
async function expectToastClear(page: Page, toast: Locator) {
  await expect(toast).toBeVisible();
  const undo = toast.getByRole('button', { name: 'Undo' });
  await expect(undo).toBeVisible();
  const box = (await undo.boundingBox())!;
  const vp = page.viewportSize()!;
  expect(box.y).toBeGreaterThan(0);
  expect(box.y + box.height).toBeLessThanOrEqual(vp.height);
  // The button is the topmost thing at its own centre: nothing (a bar, a sheet) sits over it.
  const topmost = await page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.closest('button')?.textContent ?? '', [box.x + box.width / 2, box.y + box.height / 2]);
  expect(topmost).toBe('Undo');
  // And it does not cover the page's bottom action bar buttons.
  for (const bar of await page.locator('[data-phone-action-bar] button, [data-embedded] button').all()) {
    if (!(await bar.isVisible()) || (await bar.innerText()).trim() === 'Undo') continue;
    const b = await bar.boundingBox();
    if (!b) continue;
    const overlap = !(b.y + b.height <= box.y || b.y >= box.y + box.height || b.x + b.width <= box.x || b.x >= box.x + box.width);
    expect(overlap, `Undo overlaps the bar button ${await bar.innerText()}`).toBe(false);
  }
}

// ---------------------------------------------------------------- C1: workout builder
async function customExercise(label: string): Promise<{ id: string; name: string }> {
  const name = `${label} ${unique()}`;
  const { data, error } = await admin.from('exercises').insert({ workspace_id: workspaceId, source: 'custom', name, tracking_type: 'weight_reps', equipment: 'cable' }).select('id').single();
  if (error) throw error;
  created.exercises.push(data.id);
  return { id: data.id, name };
}

/** A library workout: one straight exercise (with a note) and a two-exercise superset. */
async function seedBuilderWorkout(a: { id: string }, b: { id: string }, c: { id: string }): Promise<string> {
  const w = await admin.from('workouts').insert({ workspace_id: workspaceId, name: `Undo Build ${unique()}` }).select('id').single();
  if (w.error) throw w.error;
  created.workouts.push(w.data.id);
  const owner = { workout_id: w.data.id, workspace_id: workspaceId };
  const blocks: Array<{ kind: 'straight' | 'superset'; exercises: Array<{ id: string; note: string | null; kg: number }> }> = [
    { kind: 'straight', exercises: [{ id: a.id, note: 'Slow on the way down', kg: 20 }] },
    { kind: 'superset', exercises: [{ id: b.id, note: null, kg: 30 }, { id: c.id, note: null, kg: 12 }] },
  ];
  for (const [position, blk] of blocks.entries()) {
    const bl = await admin.from('workout_blocks').insert({ ...owner, position, kind: blk.kind }).select('id').single();
    if (bl.error) throw bl.error;
    for (const [k, e] of blk.exercises.entries()) {
      const we = await admin.from('workout_exercises').insert({ ...owner, block_id: bl.data.id, position: k, exercise_id: e.id, note: e.note }).select('id').single();
      if (we.error) throw we.error;
      const s = await admin.from('workout_sets').insert(
        [0, 1].map((p) => ({ ...owner, workout_exercise_id: we.data.id, position: p, target_reps_min: 10, target_reps_max: 10, target_weight_kg: e.kg + p })),
      );
      if (s.error) throw s.error;
    }
  }
  return w.data.id;
}

/** The first copy of the text that is on screen (a phone also holds the iPad cards, hidden). */
const seen = (page: Page, text: string) => page.getByText(text).locator('visible=true').first();

const wide = (size: string) => size === 'desktop';

/** The exercise's own bin, menu or editor, whichever the size has. Resolves when the removal has been asked for. */
async function removeExercise(page: Page, size: string, name: string) {
  if (size === 'phone') {
    await page.getByRole('button', { name: new RegExp(`^${name}: `) }).first().click();
    const editor = page.getByRole('dialog', { name, exact: true });
    await editor.getByRole('button', { name: `More for ${name}`, exact: true }).click();
    await page.getByRole('menuitem', { name: 'Delete exercise' }).click();
    return;
  }
  const folded = page.getByRole('button', { name: new RegExp(`^${name}: `) });
  if ((await folded.count()) > 0 && (await folded.first().isVisible()) && (await folded.first().getAttribute('aria-expanded')) === 'false') await folded.first().click();
  if (wide(size)) {
    const row = page.locator('[data-card-id]').filter({ hasText: name }).first();
    if (await row.isVisible()) await row.click();
  }
  const bin = page.getByRole('button', { name: new RegExp(`^Remove ${name}`) });
  if (await bin.count()) await bin.first().click();
  else {
    await page.getByRole('button', { name: new RegExp(`More for ${name}|${name}.*(menu|More)`, 'i') }).first().click();
    await page.getByRole('menuitem', { name: 'Delete exercise' }).click();
  }
}

/** A reloaded session opens on the first block with work left; step back to the squat. */
async function backToSquat(page: Page) {
  const squat = page.getByRole('heading', { level: 2, name: 'Barbell Squat' });
  await page.getByRole('button', { name: 'Finish session' }).waitFor();
  for (let i = 0; i < 4 && !(await squat.isVisible()); i++) await page.getByRole('button', { name: '← Previous' }).click();
  await expect(squat).toBeVisible();
}

const removedToast = (page: Page) => page.getByTestId('undo-toast').filter({ hasText: /^Removed / });

for (const s of SIZES) {
test.describe(`workout builder ${s.size}`, () => {
    test.use({ viewport: s.viewport, hasTouch: s.hasTouch });

    test(`C1: removing an exercise, and a superset member, shows Undo that puts the same ones back (${s.size})`, async ({ page }) => {
      test.slow();
      const [a, b, c] = [await customExercise('Undo Row'), await customExercise('Undo Press'), await customExercise('Undo Curl')];
      const id = await seedBuilderWorkout(a, b, c);
      await signInAsCoach(page);
      await setScheme(page, 'light');
      await page.goto(`/workouts/${id}`);
      await expect(seen(page, a.name)).toBeVisible();

      // A straight exercise (with its note and two sets).
      await removeExercise(page, s.size, a.name);
      await expect(removedToast(page)).toContainText(`Removed ${a.name}`);
      await expectToastClear(page, removedToast(page));
      await shoot(page, `builder-${s.size}-light`);
      await removedToast(page).getByRole('button', { name: 'Undo' }).click();
      await expect(removedToast(page)).toHaveCount(0);
      await expect(seen(page, a.name)).toBeVisible();

      // Two removals in a row: one toast, the latest; Undo brings back that one.
      await removeExercise(page, s.size, a.name);
      await removeExercise(page, s.size, b.name);
      await expect(removedToast(page)).toHaveCount(1);
      await expect(removedToast(page)).toContainText(`Removed ${b.name}`);
      await removedToast(page).getByRole('button', { name: 'Undo' }).click();
      await expect(seen(page, b.name)).toBeVisible();
      // The superset is whole again (both exercises, in a superset), the first removal still stands.
      await expect(seen(page, c.name)).toBeVisible();

      // Dark picture.
      await setScheme(page, 'dark');
      await page.reload();
      await expect(seen(page, b.name)).toBeVisible();
      await removeExercise(page, s.size, b.name);
      await expect(removedToast(page)).toContainText(`Removed ${b.name}`);
      await shoot(page, `builder-${s.size}-dark`);
      await removedToast(page).getByRole('button', { name: 'Undo' }).click();
      await expect(seen(page, b.name)).toBeVisible();
    });
  });
}

// ---------------------------------------------------------------- C2: form builder
type Q = Record<string, unknown>;
const FORM_DOC = {
  v: 1,
  sections: [
    {
      id: 's1',
      title: 'Check-in',
      questions: [
        { id: 'q1', title: 'Any pain today?', type: 'yesno', required: false, flag: true },
        { id: 'q2', title: 'Where does it hurt?', type: 'text', required: false, showIf: { questionId: 'q1', equals: 'yes' } },
        { id: 'q3', title: 'Anything else to tell me?', type: 'text', required: false },
      ] as Q[],
    },
  ],
};
const serverDoc = async (id: string) => (await admin.from('form_templates').select('doc').eq('id', id).single()).data!.doc as typeof FORM_DOC;

for (const s of SIZES) {
  test.describe(`form builder ${s.size}`, () => {
    test.use({ viewport: s.viewport, hasTouch: s.hasTouch });

    test(`C2: deleting a question shows Undo; after the autosave and a reload it is back with its rules, answers untouched (${s.size})`, async ({ page }) => {
      test.slow();
      const t = await admin.from('form_templates').insert({ workspace_id: workspaceId, name: `Undo form ${unique()}`, doc: FORM_DOC } as never).select('id').single();
      if (t.error) throw t.error;
      created.forms.push(t.data.id);
      // A submitted copy with an answer to the question that gets deleted: sent forms are frozen copies.
      const client = await freshClient(admin, workspaceId, 'Ivy', 'Undo');
      created.users.push(client);
      const cf = await admin.from('client_forms').insert({ workspace_id: workspaceId, client_id: client, template_id: t.data.id } as never).select('id').single();
      if (cf.error) throw cf.error;
      const ans = await admin.from('client_form_answers').insert({ form_id: cf.data.id, question_id: 'q1', value: { yes: true } } as never);
      if (ans.error) throw ans.error;
      const sub = await admin.from('client_forms').update({ status: 'submitted' }).eq('id', cf.data.id);
      if (sub.error) throw sub.error;
      const answer = async () => (await admin.from('client_form_answers').select('question_id, value').eq('form_id', cf.data.id)).data;
      const answerBefore = await answer();

      await signInAsCoach(page);
      await setScheme(page, 'light');
      await page.goto(`/assessments/forms/${t.data.id}`);
      const row = (title: string) => page.getByTestId('builder-question').filter({ hasText: title });
      await expect(row('Any pain today?')).toBeVisible();

      const deleteQ = async (title: string) => {
        await page.getByRole('button', { name: `More for ${title}` }).click();
        await page.getByRole('menuitem', { name: 'Delete' }).click();
      };
      const toast = page.getByTestId('undo-toast').filter({ hasText: /^Deleted / });

      await deleteQ('Any pain today?');
      await expect(row('Any pain today?')).toHaveCount(0);
      await expect(toast).toContainText('Deleted “Any pain today?”');
      await expectToastClear(page, toast);
      await shoot(page, `form-${s.size}-light`);
      // The delete has autosaved (the server has no q1, and the follow-up lost its rule)...
      await expect.poll(async () => (await serverDoc(t.data.id)).sections[0]!.questions.map((q) => q.id), { timeout: 15_000 }).toEqual(['q2', 'q3']);
      // ...then Undo, within its 5 seconds: back, and saved again.
      await toast.getByRole('button', { name: 'Undo' }).click();
      await expect(row('Any pain today?')).toBeVisible();
      await expect.poll(async () => (await serverDoc(t.data.id)).sections[0]!.questions.map((q) => q.id), { timeout: 15_000 }).toEqual(['q1', 'q2', 'q3']);
      expect(await serverDoc(t.data.id)).toEqual(FORM_DOC);
      await page.reload();
      await expect(row('Any pain today?')).toBeVisible();
      await expect(row('Where does it hurt?')).toContainText('If Yes');
      // The sent copy's answer was never touched.
      expect(await answer()).toEqual(answerBefore);

      // Dark picture.
      await setScheme(page, 'dark');
      await page.reload();
      await deleteQ('Any pain today?');
      await expect(toast).toBeVisible();
      await shoot(page, `form-${s.size}-dark`);
      await toast.getByRole('button', { name: 'Undo' }).click();
      await expect.poll(async () => await serverDoc(t.data.id), { timeout: 15_000 }).toEqual(FORM_DOC);
    });
  });
}

for (const s of SIZES.filter((x) => x.size !== 'desktop')) {
  test.describe(`form builder, Undo that can't work ${s.size}`, () => {
    test.use({ viewport: s.viewport, hasTouch: s.hasTouch });
    test(`C2: the form is full again: the bar says so, and nothing changes (${s.size})`, async ({ page }) => {
      const questions = Array.from({ length: 80 }, (_, i) => ({ id: `q${i}`, title: `Question ${i}`, type: 'text', required: false }));
      const t = await admin.from('form_templates').insert({ workspace_id: workspaceId, name: `Undo full ${unique()}`, doc: { v: 1, sections: [{ id: 's1', title: 'Long', questions }] } } as never).select('id').single();
      if (t.error) throw t.error;
      created.forms.push(t.data.id);
      await signInAsCoach(page);
      await setScheme(page, 'light');
      await page.goto(`/assessments/forms/${t.data.id}`);
      const more = async (title: string, item: string) => {
        await page.getByRole('button', { name: `More for ${title}`, exact: true }).click();
        await page.getByRole('menuitem', { name: item, exact: true }).click();
      };
      await more('Question 1', 'Delete');
      await more('Question 2', 'Duplicate');
      const toast = page.getByTestId('undo-toast');
      await toast.getByRole('button', { name: 'Undo' }).click();
      const why = "Can't undo: a form holds at most 80 questions.";
      await expect(toast).toHaveText(why);
      await expect(page.getByTestId('undo-announcer')).toContainText(why);
      await shoot(page, `cannot-undo-${s.size}`);
      await expect(page.getByRole('button', { name: 'More for Question 1', exact: true })).toHaveCount(0);
    });
  });
}

test.describe('form builder with a keyboard, and a second tab', () => {
  test.use({ viewport: { width: 1280, height: 900 }, hasTouch: false });
  const seed = async () => {
    const t = await admin.from('form_templates').insert({ workspace_id: workspaceId, name: `Undo keys ${unique()}`, doc: FORM_DOC } as never).select('id').single();
    if (t.error) throw t.error;
    created.forms.push(t.data.id);
    return t.data.id;
  };

  test('C2: deleted from the keyboard, Undo has focus and waits; Enter puts it back and focus goes to the question', async ({ page }) => {
    const id = await seed();
    await signInAsCoach(page);
    await page.goto(`/assessments/forms/${id}`);
    await page.getByRole('button', { name: 'More for Any pain today?' }).focus();
    await page.keyboard.press('Enter');
    await page.getByRole('menuitem', { name: 'Delete' }).focus();
    await page.keyboard.press('Enter');
    const undo = page.getByTestId('undo-toast').getByRole('button', { name: 'Undo' });
    await expect(undo).toBeFocused();
    await page.waitForTimeout(6_000);
    await expect(undo).toBeFocused();
    await page.keyboard.press('Enter');
    const row = page.getByTestId('builder-question').filter({ hasText: 'Any pain today?' });
    await expect(row).toBeVisible();
    expect(await row.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  });

  const deleteByKeyboard = async (page: Page, title: string) => {
    await page.getByRole('button', { name: `More for ${title}`, exact: true }).focus();
    await page.keyboard.press('Enter');
    await page.getByRole('menuitem', { name: 'Delete', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('undo-toast').getByRole('button', { name: 'Undo' })).toBeFocused();
  };
  /** The title of the question row that has the focus, or what else has it. */
  const focusedRow = (page: Page) =>
    page.evaluate(() => document.activeElement?.closest('[data-testid="builder-question"]')?.textContent ?? document.activeElement?.tagName);

  test('C2: Escape closes the bar and leaves focus on a row, never on the page', async ({ page }) => {
    const id = await seed();
    await signInAsCoach(page);
    await page.goto(`/assessments/forms/${id}`);
    await deleteByKeyboard(page, 'Any pain today?');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('undo-toast')).toHaveCount(0);
    await expect.poll(() => focusedRow(page)).toContain('Where does it hurt?');
  });

  test("C2: an Undo that can't work leaves focus on the nearest question", async ({ page }) => {
    const questions = Array.from({ length: 80 }, (_, i) => ({ id: `q${i}`, title: `Question ${i}`, type: 'text', required: false }));
    const t = await admin.from('form_templates').insert({ workspace_id: workspaceId, name: `Undo full keys ${unique()}`, doc: { v: 1, sections: [{ id: 's1', title: 'Long', questions }] } } as never).select('id').single();
    if (t.error) throw t.error;
    created.forms.push(t.data.id);
    await signInAsCoach(page);
    await page.goto(`/assessments/forms/${t.data.id}`);
    await deleteByKeyboard(page, 'Question 5');
    // The bar waits while Undo has the focus; a pointer elsewhere fills the free place again.
    await page.getByRole('button', { name: 'Duplicate Question 0', exact: true }).dispatchEvent('click');
    await expect(page.getByTestId('builder-question')).toHaveCount(80);
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('undo-toast')).toContainText("Can't undo");
    await expect.poll(() => focusedRow(page)).toContain('Question 6');
  });

  test("C2: Undo never saves over another tab's change: the server keeps it and the page says so", async ({ page }) => {
    const id = await seed();
    await signInAsCoach(page);
    await page.goto(`/assessments/forms/${id}`);
    await page.getByRole('button', { name: 'More for Any pain today?' }).click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await expect.poll(async () => (await serverDoc(id)).sections[0]!.questions.length, { timeout: 15_000 }).toBe(2);
    // The other tab saves a new section title on top of the delete.
    const other = await serverDoc(id);
    other.sections[0]!.title = 'From the other tab';
    const w = await admin.from('form_templates').update({ doc: other } as never).eq('id', id);
    if (w.error) throw w.error;
    await page.getByTestId('undo-toast').getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByText('Changed elsewhere')).toBeVisible({ timeout: 15_000 });
    expect(await serverDoc(id)).toEqual(other);
  });
});

// ---------------------------------------------------------------- C5: live session, Mark all
for (const s of SIZES) {
  test.describe(`live session ${s.size}`, () => {
    test.use({ viewport: s.viewport, hasTouch: s.hasTouch });

    test(`C5: Mark all shows Undo; Undo puts the sets back as they were, also after the autosave and a reload (${s.size})`, async ({ page }) => {
      test.slow();
      const clientId = await freshClient(admin, workspaceId, 'Maya', 'Undo');
      created.users.push(clientId);
      const today = await page.evaluate(() => new Intl.DateTimeFormat('en-CA').format(new Date()));
      const workoutId = await seedLoggerWorkout(admin, { workspaceId, clientId, scheduledOn: today });
      created.workouts.push(workoutId);
      await signInAsCoach(page);
      await setScheme(page, 'light');
      await page.goto(`/clients/${clientId}/log/${workoutId}`);
      await page.getByRole('button', { name: 'Start session' }).click();
      await expect(page.getByRole('heading', { level: 2, name: 'Barbell Squat' })).toBeVisible();

      const ticks = page.getByRole('button', { name: /^Done: / });
      const states = async () => Promise.all((await ticks.all()).map((t) => t.getAttribute('aria-pressed')));
      const saved = page.getByText('All changes saved').first();
      await expect(ticks).toHaveCount(3);

      // Set 1 ticked by hand first; Mark all must leave it as it was.
      await ticks.nth(0).click();
      await expect(saved).toBeVisible({ timeout: 15_000 });
      expect(await states()).toEqual(['true', 'false', 'false']);

      await page.getByRole('button', { name: 'Mark all' }).click();
      expect(await states()).toEqual(['true', 'true', 'true']);
      const toast = page.getByTestId('undo-toast');
      await expect(toast).toContainText('Marked 2 sets done');
      await expectToastClear(page, toast);
      await shoot(page, `session-${s.size}-light`);
      // Wait until the ticks are saved, then Undo (the toast stays about 8 seconds).
      await expect(saved).toBeVisible({ timeout: 15_000 });
      await toast.getByRole('button', { name: 'Undo' }).click();
      expect(await states()).toEqual(['true', 'false', 'false']);
      // "All changes saved" may still show from before the Undo: give the autosave time to start, then wait for it.
      await page.waitForTimeout(1500);
      await expect(saved).toBeVisible({ timeout: 15_000 });
      await page.reload();
      await backToSquat(page);
      expect(await states()).toEqual(['true', 'false', 'false']);

      // Dark picture.
      await setScheme(page, 'dark');
      await page.reload();
      await backToSquat(page);
      await page.getByRole('button', { name: 'Mark all' }).click();
      await expect(toast).toBeVisible();
      await shoot(page, `session-${s.size}-dark`);
      await toast.getByRole('button', { name: 'Undo' }).click();
      expect(await states()).toEqual(['true', 'false', 'false']);
    });
  });
}

// ---------------------------------------------------------------- Undo bar next to "Restored your unsaved changes."
type Box = { x: number; y: number; width: number; height: number };
const overlaps = (a: Box, b: Box) => !(a.y + a.height <= b.y || b.y + b.height <= a.y || a.x + a.width <= b.x || b.x + b.width <= a.x);

/** Removes one exercise, reloads so the unsaved removal comes back as a draft ("Restored ..."), removes another. */
async function bothBarsShowing(page: Page, size: string) {
  const [a, b, c] = [await customExercise('Both Row'), await customExercise('Both Press'), await customExercise('Both Curl')];
  const id = await seedBuilderWorkout(a, b, c);
  await signInAsCoach(page);
  await setScheme(page, 'light');
  await page.goto(`/workouts/${id}`);
  await expect(seen(page, a.name)).toBeVisible();
  await removeExercise(page, size, a.name);
  await page.waitForTimeout(800);
  await page.reload();
  const note = page.getByTestId('draft-restored');
  await expect(note).toContainText('Restored your unsaved changes.');
  await expect(seen(page, b.name)).toBeVisible();
  await removeExercise(page, size, b.name);
  const toast = removedToast(page);
  await expect(toast).toContainText(`Removed ${b.name}`);
  return { note, toast };
}

/** Both boxes read in one go; null once either bar has gone (the Undo bar shows for 5 seconds). */
const boxes = (page: Page) =>
  page.evaluate(() => {
    const box = (el: Element | null | undefined) => {
      const r = el?.getBoundingClientRect();
      return r && r.width > 0 ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
    };
    const undo = [...document.querySelectorAll('[data-testid="undo-toast"]')].find((el) => /^Removed /.test(el.textContent ?? '') && el.getBoundingClientRect().width > 0);
    const n = box(document.querySelector('[data-testid="draft-restored"]')?.firstElementChild);
    const t = box(undo);
    return n && t ? { n, t } : null;
  });

for (const s of SIZES) {
  test.describe(`undo bar with the restored note ${s.size}`, () => {
    test.use({ viewport: s.viewport, hasTouch: s.hasTouch });
    test(`the Undo bar and "Restored your unsaved changes." never overlap (${s.size})`, async ({ page }) => {
      test.slow();
      const { note, toast } = await bothBarsShowing(page, s.size);
      await expect(note).toBeVisible();
      await expect(toast).toBeVisible();
      await page.waitForTimeout(300);
      const { n, t } = (await boxes(page))!;
      expect(overlaps(n, t), `note ${JSON.stringify(n)} and Undo bar ${JSON.stringify(t)} overlap`).toBe(false);
      // Stacked: a gap between them. On a phone Undo is part of the bottom bar, so the note goes above the bar.
      const stacked = n.x < t.x + t.width && t.x < n.x + n.width;
      if (stacked) expect(s.size === 'phone' ? t.y - (n.y + n.height) : n.y - (t.y + t.height)).toBeGreaterThanOrEqual(8);
      for (const button of await page.locator('[data-phone-action-bar] button:visible').all()) {
        expect(overlaps(n, (await button.boundingBox())!), 'the note covers a bottom bar button').toBe(false);
      }
      await expectToastClear(page, toast);
      if (s.size !== 'desktop') await shoot(page, `both-${s.size}`);
    });
  });
}

test.describe('undo bar with the restored note, every width from a phone to a desktop', () => {
  test.use({ viewport: { width: 1280, height: 900 }, hasTouch: false });
  test('no overlap at any width; reports where the bars go from stacked to side by side', async ({ page }) => {
    test.slow();
    const { toast } = await bothBarsShowing(page, 'desktop');
    // The Undo bar leaves after 5 s unless it holds focus; 15 widths took longer than that on a loaded runner (31 Dec),
    // so the scan ended early. Focus on its button holds it (as for a keyboard user) while every width is measured.
    await toast.getByRole('button', { name: 'Undo' }).focus();
    await expect(toast.getByRole('button', { name: 'Undo' })).toBeFocused();
    const sideBySide: number[] = [];
    let narrowest = Infinity;
    for (let w = 1300; w >= 600; w -= 50) {
      await page.setViewportSize({ width: w, height: 900 });
      await page.waitForTimeout(100);
      const both = await boxes(page);
      if (!both) break;
      const { n, t } = both;
      narrowest = w;
      expect(overlaps(n, t), `at ${w}px: note ${JSON.stringify(n)} and Undo bar ${JSON.stringify(t)} overlap`).toBe(false);
      if (n.x + n.width <= t.x || t.x + t.width <= n.x) sideBySide.push(w);
    }
    expect(narrowest, 'the Undo bar left before every width was checked').toBe(600);
    test.info().annotations.push({ type: 'smallest width with the bars side by side', description: String(Math.min(...sideBySide)) });
    console.log(`SIDE-BY-SIDE down to ${Math.min(...sideBySide)}px (scanned 1300 to 600 in steps of 50)`);
    expect(sideBySide.length).toBeGreaterThan(0);
  });
});
