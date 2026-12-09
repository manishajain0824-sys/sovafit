import { mkdirSync, readFileSync } from 'node:fs';
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { demoWorkspace, seedLibraryWorkout, seedProgram, unique } from './assign-helpers';
import { COACH_STATE, WEB_URL, programCell, serviceClient, signInAsCoach } from './helpers';

// Library > Planner (board luis-dec8, coach 8 Dec): picked workouts side by side with repeats marked, an exercise
// edited in place (sets × reps, swap), and in a program week the save question every time: "Only this program" or
// "Also update the Library workout". Also the compact program calendar on a phone.
// PLANNER_SHOTS=<dir> also saves screenshots (1440 and 390, Light and Dark).
const SHOTS = process.env.PLANNER_SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const admin = serviceClient();
const created: { workouts: string[]; programs: string[] } = { workouts: [], programs: [] };

test.afterAll(async () => {
  for (const name of created.workouts) await admin.from('workouts').delete().like('name', `${name}%`).is('client_id', null);
  if (created.programs.length) await admin.from('programs').delete().in('name', created.programs);
});

async function themedPage(browser: Browser, width: number, height: number, theme: 'dark' | 'light'): Promise<Page> {
  const state = JSON.parse(readFileSync(COACH_STATE, 'utf8')) as { cookies: Parameters<BrowserContext['addCookies']>[0] };
  const context = await browser.newContext({ viewport: { width, height } });
  await context.addCookies([...state.cookies, { name: 'ct-theme', value: theme, url: WEB_URL }]);
  return context.newPage();
}

const column = (page: Page, name: string) => page.getByRole('region', { name: /Picked workouts|Week \d+/ }).getByRole('region', { name });
const dayColumn = (page: Page, workout: string, nth = 0) =>
  page.getByRole('region', { name: /Week \d+/ }).getByRole('region', { name: workout }).nth(nth);
const squat = (scope: Locator) => scope.getByRole('button', { name: /^Barbell Squat,/ });
const saveBar = (page: Page) => page.getByRole('region', { name: 'Unsaved changes' });

/** Sets × reps of one exercise, edited in place. */
async function editSetsReps(scope: Locator, sets: string, reps: string) {
  await squat(scope).click();
  const editor = scope.getByRole('group', { name: 'Edit Barbell Squat' });
  await editor.getByLabel('Sets').fill(sets);
  await editor.getByLabel('Reps').fill(reps);
  return editor;
}

async function setsOf(workoutId: string) {
  const { data, error } = await admin.from('workout_sets').select('target_reps_min, target_reps_max').eq('workout_id', workoutId);
  if (error) throw error;
  return data;
}

async function noSidewaysScroll(page: Page) {
  const { sw, iw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  expect(sw).toBeLessThanOrEqual(iw);
}

test('picked workouts side by side: repeats marked, sets × reps edited in place and saved to the Library', async ({ page }) => {
  const ws = await demoWorkspace(admin);
  const a = `Plan Upper ${unique()}`;
  const b = `Plan Lower ${unique()}`;
  created.workouts.push(a, b);
  const aId = await seedLibraryWorkout(admin, ws, a);
  await seedLibraryWorkout(admin, ws, b);
  await page.setViewportSize({ width: 1440, height: 900 });
  await signInAsCoach(page);
  await page.goto('/planner');
  await expect(page.getByRole('heading', { level: 1, name: 'Planner' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Library sections' }).getByRole('link', { name: 'Planner' })).toHaveAttribute('aria-current', 'page');

  for (const name of [a, b]) {
    await page.getByLabel('Add a workout').fill(name);
    await page.getByRole('list', { name: 'Workouts to add' }).getByRole('button', { name }).click();
    await expect(column(page, name)).toBeVisible();
  }
  await expect(page).toHaveURL(new RegExp(`w=${aId}%2C`));
  // Both have Barbell Squat: marked as a repeat in each column.
  await expect(squat(column(page, a))).toHaveAccessibleName(/2 × 8/);
  await expect(squat(column(page, a))).toHaveAccessibleName(/also in another column/);
  await page.getByRole('button', { name: 'Mark repeats' }).click();
  await expect(squat(column(page, a))).not.toHaveAccessibleName(/also in another column/);
  await page.getByRole('button', { name: 'Mark repeats' }).click();

  const editor = await editSetsReps(column(page, a), '0', '10');
  await editor.getByRole('button', { name: 'Done' }).click();
  await expect(editor.getByText('Sets must be 1 to 20.')).toBeVisible();
  await editor.getByLabel('Sets').fill('4');
  await editor.getByRole('button', { name: 'Done' }).click();
  await expect(squat(column(page, a))).toHaveAccessibleName(/4 × 10/);
  await expect(saveBar(page).getByText('Not saved yet')).toBeVisible();
  // The other column is a different workout: unchanged.
  await expect(squat(column(page, b))).toHaveAccessibleName(/2 × 8/);

  // The load is edited in the same row (kg or lb, the coach's unit).
  const loadEditor = await editSetsReps(column(page, a), '4', '10');
  await loadEditor.getByLabel(/^Load/).fill('30');
  await loadEditor.getByRole('button', { name: 'Done' }).click();
  await expect(squat(column(page, a))).toHaveAccessibleName(/4 × 10, 30 (kg|lb)/);

  await saveBar(page).getByRole('button', { name: `Save ${a}` }).click();
  await expect(page.getByRole('status').filter({ hasText: `Saved “${a}” in the Library.` })).toBeVisible();
  await expect(saveBar(page)).toHaveCount(0);
  await expect.poll(async () => (await setsOf(aId)).map((s) => s.target_reps_min)).toEqual([10, 10, 10, 10]);

  await column(page, b).getByRole('button', { name: `Remove ${b}` }).click();
  await expect(column(page, b)).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`w=${aId}$`));
});

test('program week: the save asks every time, "Only this program" copies for the program, "Also update" saves the Library workout', async ({ page }) => {
  const ws = await demoWorkspace(admin);
  const w = `Plan Push ${unique()}`;
  const p = `Plan Block ${unique()}`;
  const other = `Plan Other ${unique()}`;
  created.workouts.push(w);
  created.programs.push(p, other);
  const wId = await seedLibraryWorkout(admin, ws, w);
  const pId = await seedProgram(admin, ws, p, 2, [
    { week: 1, day: 1, workoutId: wId },
    { week: 1, day: 3, workoutId: wId },
  ]);
  const otherId = await seedProgram(admin, ws, other, 1, [{ week: 1, day: 2, workoutId: wId }]);
  await page.setViewportSize({ width: 1440, height: 900 });
  await signInAsCoach(page);
  await page.goto(`/programs/${pId}`);
  await page.getByRole('link', { name: 'Open week 1 in Planner' }).click();
  await expect(page).toHaveURL(new RegExp(`/planner\\?program=${pId}&week=1`));
  await expect(page.getByText('Week 1 of 2')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Week 1' }).getByRole('region', { name: 'Rest' })).toHaveCount(5);

  // The same workout on Day 1 and Day 3: one edit shows in both.
  const editor = await editSetsReps(dayColumn(page, w, 0), '3', '12');
  await editor.getByRole('button', { name: 'Done' }).click();
  await expect(squat(dayColumn(page, w, 1))).toHaveAccessibleName(/3 × 12/);
  await saveBar(page).getByRole('button', { name: `Save ${w}` }).click();
  const ask = page.getByRole('dialog', { name: `Save changes to “${w}”?` });
  await expect(ask.getByRole('button', { name: /Only this program/ })).toBeFocused();
  // The other program that uses it is named in the Library choice.
  await expect(ask.getByRole('button', { name: /Also update the Library workout/ })).toContainText('Also changes 1 other program.');
  await ask.getByRole('button', { name: /Only this program/ }).click();
  const copyName = `${w} (${p})`;
  await expect(page.getByRole('status').filter({ hasText: `Saved for this program as “${copyName}”` })).toBeVisible();

  const { data: copy } = await admin.from('workouts').select('id').eq('name', copyName).is('client_id', null).single();
  const { data: slots } = await admin.from('program_workouts').select('program_id, workout_id').in('program_id', [pId, otherId]);
  expect(slots!.filter((s) => s.program_id === pId).map((s) => s.workout_id)).toEqual([copy!.id, copy!.id]);
  expect(slots!.filter((s) => s.program_id === otherId).map((s) => s.workout_id)).toEqual([wId]);
  expect((await setsOf(wId)).map((s) => s.target_reps_min)).toEqual([8, 8]);
  expect((await setsOf(copy!.id)).map((s) => s.target_reps_min)).toEqual([12, 12, 12]);

  // Asked again on the next save; this time the Library workout (now the program's copy) is updated in place.
  await expect(dayColumn(page, copyName, 0)).toBeVisible();
  const again = await editSetsReps(dayColumn(page, copyName, 0), '5', '12');
  await again.getByRole('button', { name: 'Done' }).click();
  await saveBar(page).getByRole('button', { name: `Save ${copyName}` }).click();
  const askAgain = page.getByRole('dialog', { name: `Save changes to “${copyName}”?` });
  await expect(askAgain.getByRole('button', { name: /Also update the Library workout/ })).toContainText('No other program uses it.');
  await askAgain.getByRole('button', { name: /Also update the Library workout/ }).click();
  await expect(page.getByRole('status').filter({ hasText: `Saved “${copyName}” in the Library.` })).toBeVisible();
  await expect.poll(async () => (await setsOf(copy!.id)).length).toBe(5);
  const { count } = await admin.from('workouts').select('id', { count: 'exact', head: true }).like('name', `${w}%`).is('client_id', null);
  expect(count).toBe(2);

  // Swap the exercise in place: the row shows the new one until saved.
  await squat(dayColumn(page, copyName, 0)).click();
  await page.getByRole('group', { name: 'Edit Barbell Squat' }).getByRole('button', { name: 'Swap exercise' }).click();
  const picker = page.getByRole('dialog', { name: 'Swap Barbell Squat' });
  await picker.getByLabel('Search exercises').fill('Pushups');
  await picker.getByRole('option', { name: 'Pushups', exact: true }).click();
  await picker.getByRole('button', { name: 'Add to workout', exact: true }).click();
  await expect(picker).toBeHidden();
  await expect(dayColumn(page, copyName, 0).getByRole('button', { name: /^Pushups,/ })).toBeVisible();
  await saveBar(page).getByRole('button', { name: `Discard changes to ${copyName}` }).click();
  await expect(squat(dayColumn(page, copyName, 0))).toBeVisible();

  // A rest day: "+ Add workout" puts a Library workout on it.
  await page.getByRole('button', { name: 'Add a workout to Day 2' }).click();
  await page.getByLabel('Add a workout to Day 2').fill(w);
  await page.getByRole('list', { name: 'Workouts to add' }).getByRole('button', { name: w, exact: true }).click();
  await expect(page.getByRole('region', { name: 'Week 1' }).getByRole('region', { name: 'Rest' })).toHaveCount(4);
  await expect.poll(async () => (await admin.from('program_workouts').select('workout_id').eq('program_id', pId).eq('day', 2)).data).toEqual([{ workout_id: wId }]);

  await page.getByRole('button', { name: 'Next week' }).click();
  await expect(page.getByText('Week 2 of 2')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Week 2' }).getByRole('region', { name: 'Rest' })).toHaveCount(7);
});

test('phone: the program calendar is one compact row per day, and the Planner shows two columns without sideways scroll', async ({ page }) => {
  const ws = await demoWorkspace(admin);
  const a = `Plan Phone ${unique()}`;
  const p = `Plan Phone Block ${unique()}`;
  created.workouts.push(a);
  created.programs.push(p);
  const aId = await seedLibraryWorkout(admin, ws, a);
  const pId = await seedProgram(admin, ws, p, 2, [{ week: 1, day: 2, workoutId: aId }]);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInAsCoach(page);
  await page.goto(`/programs/${pId}`);
  for (const d of [1, 2, 3, 4, 5, 6, 7]) {
    const box = (await programCell(page, 1, d).boundingBox())!;
    expect(box.height, `Day ${d} row`).toBeLessThanOrEqual(46);
  }
  // The whole week fits on one phone screen, Day 7 above the tab bar.
  const last = (await programCell(page, 1, 7).boundingBox())!;
  const tabs = (await page.getByRole('navigation', { name: 'Tabs' }).boundingBox())!;
  expect(last.y + last.height).toBeLessThanOrEqual(tabs.y);
  await noSidewaysScroll(page);

  // The Library tabs are one row that scrolls by itself, with Planner (the current page) in view.
  await page.goto('/planner');
  const libraryTabs = page.getByRole('navigation', { name: 'Library sections' }).getByRole('link');
  const ys = await Promise.all((await libraryTabs.all()).map(async (l) => (await l.boundingBox())!.y));
  expect(new Set(ys).size).toBe(1);
  await expect(libraryTabs.filter({ hasText: 'Planner' })).toBeInViewport({ ratio: 1 });
  await noSidewaysScroll(page);
  await page.goto(`/programs/${pId}`);

  await page.getByRole('link', { name: 'Open week 1 in Planner' }).click();
  await expect(page.getByRole('region', { name: 'Week 1' })).toBeVisible();
  await noSidewaysScroll(page);
});

// Real screenshots for the owner: 1440 and 390, Light and Dark: picked workouts, an in-place edit, a program week, the
// save question and the compact program calendar. Realistic demo workouts (no real names), removed afterwards by id.
const shotIds: { workouts: string[]; programs: string[] } = { workouts: [], programs: [] };
test.afterAll(async () => {
  if (shotIds.programs.length) await admin.from('programs').delete().in('id', shotIds.programs);
  if (shotIds.workouts.length) await admin.from('workouts').delete().in('id', shotIds.workouts);
  if (shotExercises.length) await admin.from('exercises').delete().in('id', shotExercises);
});

type ShotEx = [name: string, sets: number, reps: number, kg: number | null];
const DEMO: Record<string, { sections: [string, ShotEx[]][] }> = {
  'Upper A – Push': {
    sections: [
      ['Warm-Up', [['Band Pull-Apart', 2, 15, null], ['Pushups', 2, 10, null]]],
      ['Main', [['Bench Press', 4, 6, 85], ['Incline DB Press', 3, 10, 27.5], ['Seated DB Shoulder Press', 3, 10, 20], ['Triceps Pushdown', 3, 12, 35], ['Lateral Raise', 3, 15, 9]]],
    ],
  },
  'Upper B – Pull': {
    sections: [
      ['Warm-Up', [['Band Pull-Apart', 2, 15, null]]],
      ['Main', [['Pullups', 4, 6, null], ['Chest-Supported Row', 3, 10, 40], ['Lat Pulldown', 3, 10, 60], ['Face Pull', 3, 15, 18], ['Hammer Curl', 3, 12, 14], ['Hanging Knee Raise', 3, 12, null]]],
    ],
  },
  'Lower – Squat': {
    sections: [
      ['Warm-Up', [['Goblet Squat', 2, 10, 16]]],
      ['Main', [['Barbell Squat', 4, 5, 110], ['Romanian Deadlift', 3, 8, 85], ['Walking Lunge', 3, 10, 18], ['Leg Curl', 3, 12, 40], ['Hanging Knee Raise', 3, 12, null]]],
    ],
  },
  'Full Body – Conditioning': {
    sections: [['Main', [['Kettlebell Swing', 4, 15, 24], ['Pushups', 3, 12, null], ['Goblet Squat', 3, 12, 20], ['Face Pull', 3, 15, 18]]]],
  },
};
const BODYWEIGHT = new Set(['Band Pull-Apart', 'Pushups', 'Pullups', 'Hanging Knee Raise']);

/** The library exercise with this name, or a custom one made for the screenshots (removed afterwards). */
const exerciseCache = new Map<string, { id: string; tracking: string }>();
const shotExercises: string[] = [];
async function findExercise(ws: string, name: string): Promise<{ id: string; tracking: string }> {
  const cached = exerciseCache.get(name);
  if (cached) return cached;
  const { data } = await admin
    .from('exercises')
    .select('id, tracking_type')
    .eq('name', name)
    .or(`workspace_id.is.null,workspace_id.eq.${ws}`)
    .in('tracking_type', ['weight_reps', 'reps'])
    .limit(1);
  let hit = data?.[0] ? { id: data[0].id, tracking: data[0].tracking_type as string } : null;
  if (!hit) {
    const tracking = BODYWEIGHT.has(name) ? 'reps' : 'weight_reps';
    const made = await admin.from('exercises').insert({ workspace_id: ws, source: 'custom', name, tracking_type: tracking }).select('id').single();
    if (made.error) throw made.error;
    shotExercises.push(made.data.id);
    hit = { id: made.data.id, tracking };
  }
  exerciseCache.set(name, hit);
  return hit;
}

async function seedDemoWorkout(ws: string, name: string): Promise<string> {
  const w = await admin.from('workouts').insert({ workspace_id: ws, name }).select('id').single();
  if (w.error) throw w.error;
  shotIds.workouts.push(w.data.id);
  let position = 0;
  for (const [sectionName, exercises] of DEMO[name]!.sections) {
    const sectionId = crypto.randomUUID();
    for (const [exName, sets, reps, kg] of exercises) {
      const ex = await findExercise(ws, exName);
      const b = await admin
        .from('workout_blocks')
        .insert({ workout_id: w.data.id, workspace_id: ws, position: position++, kind: 'straight', section_id: sectionId, section_name: sectionName })
        .select('id')
        .single();
      if (b.error) throw b.error;
      const e = await admin.from('workout_exercises').insert({ block_id: b.data.id, workout_id: w.data.id, workspace_id: ws, position: 0, exercise_id: ex.id }).select('id').single();
      if (e.error) throw e.error;
      const rows = Array.from({ length: sets }, (_, p) => ({
        workout_exercise_id: e.data.id,
        workout_id: w.data.id,
        workspace_id: ws,
        position: p,
        target_reps_min: reps,
        target_reps_max: reps,
        target_weight_kg: ex.tracking === 'weight_reps' ? kg : null,
      }));
      const s = await admin.from('workout_sets').insert(rows);
      if (s.error) throw s.error;
    }
  }
  return w.data.id;
}

/** Hides the dev-server badge and waits for the page to settle, then saves the shot. */
async function shot(page: Page, file: string, fullPage = false) {
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}/${file}`, fullPage, caret: 'initial' });
}

/** The screenshot data, made once and shared by every size and theme, so Light and Dark show the same thing. */
let shotData: Promise<{ ids: string[]; pId: string }> | null = null;
function seedShots() {
  shotData ??= (async () => {
    const ws = await demoWorkspace(admin);
    const ids: string[] = [];
    for (const n of Object.keys(DEMO)) ids.push(await seedDemoWorkout(ws, n));
    const pId = await seedProgram(admin, ws, 'Hypertrophy + Conditioning', 8, [
      { week: 2, day: 1, workoutId: ids[3]! },
      { week: 2, day: 3, workoutId: ids[0]! },
      { week: 2, day: 5, workoutId: ids[2]! },
      { week: 2, day: 6, workoutId: ids[1]! },
      { week: 1, day: 1, workoutId: ids[0]! },
      { week: 1, day: 3, workoutId: ids[1]! },
      { week: 1, day: 5, workoutId: ids[2]! },
    ]);
    // A second program with Upper A, so the save question says what "Also update" changes.
    const other = await seedProgram(admin, ws, 'Strength Base', 4, [{ week: 1, day: 1, workoutId: ids[0]! }]);
    shotIds.programs.push(pId, other);
    return { ids, pId };
  })();
  return shotData;
}

for (const theme of ['light', 'dark'] as const) {
  for (const width of [1440, 390]) {
    test(`screenshots ${width} ${theme}`, async ({ browser }) => {
      test.skip(!SHOTS, 'Only with PLANNER_SHOTS');
      test.setTimeout(120_000);
      const { ids, pId } = await seedShots();
      const names = Object.keys(DEMO);
      const page = await themedPage(browser, width, width > 600 ? 900 : 844, theme);
      const tagName = `${width}-${theme}`;
      await page.goto(`/planner?w=${ids.join(',')}`);
      await expect(page.getByRole('heading', { level: 1, name: 'Planner' })).toBeVisible();
      await shot(page, `01-picked-${tagName}.png`);
      const first = column(page, names[0]!);
      await first.getByRole('button', { name: /^Bench Press,/ }).click();
      const editor = first.getByRole('group', { name: 'Edit Bench Press' });
      await editor.getByLabel('Sets').fill('5');
      await editor.getByLabel('Reps').fill('5');
      await editor.getByLabel(/^Load/).fill('90');
      await shot(page, `02-edit-in-place-${tagName}.png`);

      await page.goto(`/planner?program=${pId}&week=2`);
      await expect(page.getByText('Week 2 of 8')).toBeVisible();
      const day = dayColumn(page, names[0]!);
      await day.getByRole('button', { name: /^Bench Press,/ }).click();
      const ed = day.getByRole('group', { name: 'Edit Bench Press' });
      await ed.getByLabel('Sets').fill('5');
      await ed.getByLabel('Reps').fill('5');
      await ed.getByRole('button', { name: 'Done' }).click();
      await expect(saveBar(page)).toBeVisible();
      await shot(page, `03-week-${tagName}.png`);
      await saveBar(page).getByRole('button', { name: `Save ${names[0]}` }).click();
      await expect(page.getByRole('dialog', { name: /Save changes to/ })).toBeVisible();
      await shot(page, `04-save-prompt-${tagName}.png`);
      await page.getByRole('dialog', { name: /Save changes to/ }).getByRole('button', { name: 'Keep editing' }).click();

      await page.goto(`/programs/${pId}?week=2`);
      await expect(page.getByRole('heading', { level: 1, name: 'Hypertrophy + Conditioning' })).toBeVisible();
      await shot(page, `05-program-${tagName}.png`);
      await page.context().close();
    });
  }
}
