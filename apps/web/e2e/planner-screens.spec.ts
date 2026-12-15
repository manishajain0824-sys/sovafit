import { mkdirSync, readFileSync } from 'node:fs';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { demoWorkspace, seedProgram } from './assign-helpers';
import { COACH_STATE, WEB_URL, serviceClient } from './helpers';

// Screenshots of Library > Planner for the owner (PLANNER_SHOTS=<dir>; skipped otherwise). A file of its own, so the
// planner tests' data is already cleaned up and the shots show only the sample workouts below.
const SHOTS = process.env.PLANNER_SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const admin = serviceClient();

async function themedPage(browser: Browser, width: number, height: number, theme: 'dark' | 'light'): Promise<Page> {
  const state = JSON.parse(readFileSync(COACH_STATE, 'utf8')) as { cookies: Parameters<BrowserContext['addCookies']>[0] };
  const context = await browser.newContext({ viewport: { width, height } });
  await context.addCookies([...state.cookies, { name: 'ct-theme', value: theme, url: WEB_URL }]);
  return context.newPage();
}

const column = (page: Page, name: string) => page.getByRole('region', { name: /Picked workouts|Week \d+/ }).getByRole('region', { name });
const dayColumn = (page: Page, workout: string, nth = 0) =>
  page.getByRole('region', { name: /Week \d+/ }).getByRole('region', { name: workout }).nth(nth);
const saveBar = (page: Page) => page.getByRole('region', { name: 'Unsaved changes' });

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
// Muscle tags (free-exercise-db names) for the sample exercises made here, so Overview and Coverage have something to show.
const MUSCLES: Record<string, [primary: string[], secondary: string[]]> = {
  'Band Pull-Apart': [['shoulders'], ['middle back']],
  Pushups: [['chest'], ['triceps', 'shoulders']],
  'Bench Press': [['chest'], ['triceps', 'shoulders']],
  'Incline DB Press': [['chest'], ['shoulders', 'triceps']],
  'Seated DB Shoulder Press': [['shoulders'], ['triceps']],
  'Triceps Pushdown': [['triceps'], []],
  'Lateral Raise': [['shoulders'], []],
  Pullups: [['lats'], ['biceps']],
  'Chest-Supported Row': [['middle back'], ['biceps', 'lats']],
  'Lat Pulldown': [['lats'], ['biceps']],
  'Face Pull': [['shoulders'], ['middle back']],
  'Hammer Curl': [['biceps'], ['forearms']],
  'Hanging Knee Raise': [['abdominals'], []],
  'Goblet Squat': [['quadriceps'], ['glutes']],
  'Romanian Deadlift': [['hamstrings'], ['glutes', 'lower back']],
  'Walking Lunge': [['quadriceps'], ['glutes', 'hamstrings']],
  'Leg Curl': [['hamstrings'], []],
  'Kettlebell Swing': [['glutes'], ['hamstrings', 'lower back']],
};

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
    .not('primary_muscles', 'eq', '{}')
    .limit(1);
  let hit = data?.[0] ? { id: data[0].id, tracking: data[0].tracking_type as string } : null;
  if (!hit) {
    const tracking = BODYWEIGHT.has(name) ? 'reps' : 'weight_reps';
    const made = await admin.from('exercises').insert({ workspace_id: ws, source: 'custom', name, tracking_type: tracking, primary_muscles: MUSCLES[name]?.[0] ?? [], secondary_muscles: MUSCLES[name]?.[1] ?? [] }).select('id').single();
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
    // Leftovers of earlier interrupted runs (the planner tests' "Plan …" names and these samples), so the shots are clean.
    await admin.from('programs').delete().eq('workspace_id', ws).in('name', ['Hypertrophy + Conditioning', 'Strength Base']);
    await admin.from('programs').delete().eq('workspace_id', ws).like('name', 'Plan %');
    await admin.from('workouts').delete().eq('workspace_id', ws).is('client_id', null).in('name', Object.keys(DEMO));
    await admin.from('workouts').delete().eq('workspace_id', ws).is('client_id', null).like('name', 'Plan %');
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
  for (const width of [1440, 820, 390]) {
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
      // Toolbar: Analytics, Options (open, with its three toggles) and Save Changes once something is changed.
      await editor.getByRole('button', { name: 'Done' }).click();
      await page.getByRole('button', { name: 'Options' }).click();
      await expect(page.getByRole('group', { name: 'Options' }).getByRole('switch', { name: 'Anatomy' })).toBeVisible();
      await page.evaluate(() => window.scrollTo(0, 0));
      await shot(page, `09-toolbar-options-${tagName}.png`);
      await page.keyboard.press('Escape');

      await page.goto(`/planner?program=${pId}&week=2`);
      await expect(page.getByText('Week 2 of 8').first()).toBeVisible();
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

      // Muscle detail card in a program week: exercises grouped under "Day N · workout".
      await page.goto(`/planner?program=${pId}&week=2`);
      const weekCov = page.getByRole('region', { name: 'Muscle Coverage' });
      await weekCov.getByTestId('cov-quads').click();
      await expect(weekCov.getByTestId('cov-popover')).toContainText('Day 1');
      await weekCov.getByTestId('cov-popover').screenshot({ path: `${SHOTS}/11-muscle-detail-week-${tagName}.png` });

      await page.goto(`/planner?program=${pId}&week=2&scope=full`);
      await expect(page.getByText(/Full program, 8 weeks/).first()).toBeVisible();
      await shot(page, `09-full-program-${tagName}.png`, true);

      await page.goto(`/programs/${pId}?week=2`);
      await expect(page.getByRole('heading', { level: 1, name: 'Hypertrophy + Conditioning' })).toBeVisible();
      await shot(page, `05-program-${tagName}.png`);
      // Program Overview + Muscle Coverage (anatomy on, then hidden) and the Missing -> library picker.
      await page.goto(`/planner?w=${ids.join(',')}`);
      const coverage = page.getByRole('region', { name: 'Muscle Coverage' });
      await expect(coverage).toBeVisible();
      await expect(page.getByRole('region', { name: 'Program Overview' })).toBeVisible();
      await coverage.getByTestId('cov-quads').click();
      await shot(page, `06-overview-coverage-${tagName}.png`, true);
      if (width === 1440) {
        await page.addStyleTag({ content: ':root { --cf-shade: none; }' });
        await coverage.screenshot({ path: `${SHOTS}/anatomy-art-flat-${tagName}.png` });
        await page.addStyleTag({ content: ':root { --cf-shade: block; }' });
        await coverage.screenshot({ path: `${SHOTS}/anatomy-art-shaded-${tagName}.png` });
      }
      await coverage.getByTestId('cov-popover').scrollIntoViewIfNeeded();
      await coverage.getByTestId('cov-popover').screenshot({ path: `${SHOTS}/11-muscle-detail-picked-${tagName}.png` });
      await page.getByRole('button', { name: 'Options' }).click();
      await page.getByRole('group', { name: 'Options' }).getByRole('switch', { name: 'Anatomy' }).click();
      await page.keyboard.press('Escape');
      await expect(coverage.getByTestId('cov-figures')).toHaveCount(0);
      await shot(page, `07-coverage-anatomy-hidden-${tagName}.png`, true);
      await page.getByRole('button', { name: 'Options' }).click();
      await page.getByRole('group', { name: 'Options' }).getByRole('switch', { name: 'Anatomy' }).click();
      await page.keyboard.press('Escape');
      const missing = coverage.getByTestId('cov-missing').getByRole('button', { name: /^Add an exercise for/ }).first();
      await missing.click();
      await expect(page.getByRole('dialog', { name: /Add an exercise for/ })).toBeVisible();
      await shot(page, `08-missing-to-library-${tagName}.png`);
      // Card and row actions: a row's ⋮ menu, then the card menu with its first section collapsed.
      await page.goto(`/planner?w=${ids.join(',')}`);
      const card = column(page, names[0]!);
      await card.getByRole('button', { name: /^Bench Press actions$/ }).click();
      await expect(page.getByRole('menu')).toBeVisible();
      await shot(page, `09-row-menu-${tagName}.png`);
      await page.keyboard.press('Escape');
      await card.getByRole('button', { name: /^Warm-up/i }).click();
      await expect(card.getByRole('button', { name: /^Warm-up/i })).toHaveAttribute('aria-expanded', 'false');
      await card.getByRole('button', { name: `${names[0]} actions` }).click();
      await shot(page, `10-card-menu-${tagName}.png`);
      await page.keyboard.press('Escape');
      await page.context().close();
    });
  }
}

// The Muscles… editor (iPad and phone, Light and Dark): opened from an exercise's in-place edit, then saved.
for (const theme of ['light', 'dark'] as const) {
  for (const width of [820, 390]) {
    test(`muscles editor ${width} ${theme}`, async ({ browser }) => {
      test.skip(!SHOTS, 'Only with PLANNER_SHOTS');
      test.setTimeout(120_000);
      const { ids } = await seedShots();
      const names = Object.keys(DEMO);
      const page = await themedPage(browser, width, width > 600 ? 1000 : 844, theme);
      await page.goto(`/planner?w=${ids.join(',')}`);
      const first = column(page, names[0]!);
      await first.getByRole('button', { name: /^Bench Press,/ }).click();
      await shot(page, `09-muscles-menu-${width}-${theme}.png`);
      await first.getByRole('button', { name: 'Muscles…' }).click();
      const dialog = page.getByRole('dialog', { name: /Muscles: Bench Press/ });
      await expect(dialog).toBeVisible();
      await dialog.getByRole('group', { name: 'Secondary muscles' }).getByRole('button', { name: 'Forearms' }).click();
      await shot(page, `10-muscles-editor-${width}-${theme}.png`);
      await page.context().close();
    });
  }
}

// Round 2 (Anatomy and Show rest days switches, compact Coverage lists): one set of named shots per size and theme.
for (const theme of ['light', 'dark'] as const) {
  for (const width of [820, 390]) {
    test(`polish 2 shots ${width} ${theme}`, async ({ browser }) => {
      test.skip(!SHOTS, 'Only with PLANNER_SHOTS');
      test.setTimeout(120_000);
      const { ids, pId } = await seedShots();
      const page = await themedPage(browser, width, width > 600 ? 900 : 844, theme);
      const tag = `${width}-${theme}`;
      const coverage = page.getByRole('region', { name: 'Muscle Coverage' });
      const week = page.getByRole('region', { name: 'Week 1' });
      // Program week: rest days ON (thin "Day N · Rest" cards), the Options menu open with both switches, rest days OFF.
      await page.goto(`/planner?program=${pId}&week=1`);
      await expect(week.getByRole('region', { name: 'Rest' })).toHaveCount(4);
      await shot(page, `polish2-program-week-rest-days-ON-${tag}.png`);
      await page.getByRole('button', { name: 'Options' }).click();
      const options = page.getByRole('group', { name: 'Options' });
      await expect(options.getByRole('switch', { name: 'Anatomy' })).toBeVisible();
      await expect(options.getByRole('switch', { name: 'Show rest days' })).toBeVisible();
      await shot(page, `polish2-options-menu-open-anatomy-and-rest-days-${tag}.png`);
      await options.getByRole('switch', { name: 'Show rest days' }).click();
      await page.keyboard.press('Escape');
      await expect(week.getByRole('region', { name: 'Rest' })).toHaveCount(0);
      await shot(page, `polish2-program-week-rest-days-OFF-${tag}.png`);
      // Muscle Coverage: Anatomy ON (figures + compact two-column Targeted / Missing lists), then OFF.
      await page.goto(`/planner?w=${ids.join(',')}`);
      await expect(coverage.getByTestId('cov-figures')).toBeVisible();
      await coverage.scrollIntoViewIfNeeded();
      await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
      await coverage.screenshot({ path: `${SHOTS}/polish2-coverage-anatomy-ON-compact-lists-${tag}.png` });
      // The anatomy art's shading layer off (flat) for comparison, then back on.
      await page.addStyleTag({ content: ':root { --cf-shade: none; }' });
      await coverage.screenshot({ path: `${SHOTS}/anatomy-art-flat-${tag}.png` });
      await page.addStyleTag({ content: ':root { --cf-shade: block; }' });
      await coverage.screenshot({ path: `${SHOTS}/anatomy-art-shaded-${tag}.png` });
      await coverage.getByTestId('cov-toggle').click();
      await expect(coverage.getByTestId('cov-figures')).toHaveCount(0);
      await expect(coverage.getByTestId('cov-toggle')).toHaveAttribute('aria-checked', 'false');
      await coverage.screenshot({ path: `${SHOTS}/polish2-coverage-anatomy-OFF-${tag}.png` });
    });
  }
}
