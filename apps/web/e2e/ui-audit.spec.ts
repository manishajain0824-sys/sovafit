import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Request, type TestInfo } from '@playwright/test';
import { demoWorkspace, freshClient, seedLibraryWorkout, seedProgram, unique } from './assign-helpers';
import type { Database } from '@caltracker/shared';
import { popUpStill, seedLog, seedLoggerWorkout, serviceClient, signInAsCoach } from './helpers';
import { AXE_ALLOW, UI_ALLOW, type AxeAllow, type Size, type UiAllow } from './ui-audit-allowlist';
import { SIZES, auditInPage, type Found } from './ui-audit-rules';
import { THEME_COOKIE } from '../src/lib/theme';

// The 3-size UI audit (docs/design/ui-audit.md). Opens every main coach page on a phone (390 x 844, touch), an iPad
// (820 x 1180, touch) and a desktop (1440 x 900), in both themes (the iPad in Dark only; Dark, the coach site's default, and Light: the
// Appearance cookie is set per run), and checks the rulebook's automatic rules:
//   hscroll  the page never scrolls sideways
//   target   every visible control is at least 44 x 44 on touch sizes, 24 x 24 on desktop (WCAG 2.5.8)
//   text     no visible text under 12 px
//   overlap  no two visible controls on top of each other
//   logo     exactly one visible logo (sidebar or header)
//   heading  the page's main heading (h1) is visible on the first screen
// plus axe-core (serious and critical WCAG 2.2 AA problems, colour contrast included) on phone and desktop.
// Known problems on screens not yet migrated are in ui-audit-allowlist.ts. Each test checks one group of pages at one
// size and reports every problem it found in one message. Read-only apart from the workout and program it seeds.

const CLIENT = '/clients/00000000-0000-4000-8000-0000000000c2';

/** `act`: what to do after the page opens and before it is checked (start the session, open a pop-up). `sizes`: only these. */
type AuditPage = { name: string; path: string; act?: (page: Page) => Promise<void>; sizes?: Size[] };
// `communityPost`: a coach post with a comment and a reaction, so Community's reaction chips and comment controls are
// checked too (an empty feed would hide them).
// `bodyMetrics`: two weight entries the coach logged, so the Body cards and a metric's page have a trend.
// `strengthLog`: two finished squat workouts for the demo client, so Metrics' Strength rows and the exercise page show.
// `assessment`: a fresh client with a finished Initial and Retest 1 (ratings, numbers, notes) and a Retest 2 draft, so the tab's
// cycle card and findings, the report, the run screen, Compare and the templates page are all checked.
// `session`: a fresh client with today's workout (a superset and a coach substitute) for the coach's session logger, and a
// finished workout the coach logged, so the logger (with its Exercises list and Swap picker open) and the finished log are checked.
// `trainingCards`: a fresh client with a workout today, so the Training tab's phone date bar and Last/Next cards are always
// checked (the demo client shows them only while another test has put a workout on its calendar).
type Group = {
  name: string;
  pages: AuditPage[];
  seed?: true;
  communityPost?: true;
  strengthLog?: true;
  bodyMetrics?: true;
  assessment?: true;
  session?: true;
  trainingCards?: true;
  signedOut?: AuditPage[];
};

/** Opens a pop-up by its button and waits until it has finished opening. */
const openPopUp = (button: RegExp | string, dialog: RegExp | string) => async (page: Page) => {
  await page.getByRole('button', { name: button }).click();
  const popUp = page.getByRole('dialog', { name: dialog });
  await popUp.waitFor({ state: 'visible' });
  await popUpStill(popUp);
};

const GROUPS: Group[] = [
  {
    name: 'main pages',
    communityPost: true,
    pages: [
      { name: 'Home', path: '/home' },
      { name: 'Clients', path: '/clients' },
      { name: 'Messages', path: '/messages' },
      { name: 'Activity', path: '/activity' },
      { name: 'Community', path: '/community' },
    ],
  },
  {
    name: 'client page tabs',
    trainingCards: true,
    pages: [
      { name: 'Client overview', path: CLIENT },
      { name: 'Client training', path: `${CLIENT}/training` },
      // The date bar and the cards are the phone's compact Training tab.
      { name: 'Client training, with workouts', path: '/clients/:cardsClient/training', sizes: ['phone'] },
      { name: 'Client metrics', path: `${CLIENT}/metrics` },
      { name: 'Client food', path: `${CLIENT}/food` },
      { name: 'Client documents', path: `${CLIENT}/documents` },
      { name: 'Client forms', path: `${CLIENT}/forms` },
      { name: 'Client limitations', path: `${CLIENT}/limitations` },
      { name: 'Client settings', path: `${CLIENT}/settings` },
    ],
  },
  {
    name: 'client metrics',
    strengthLog: true,
    bodyMetrics: true,
    pages: [
      { name: 'Client metrics', path: `${CLIENT}/metrics` },
      { name: 'Body metric', path: `${CLIENT}/metrics/body/weight_kg` },
      { name: 'Exercise progress', path: `${CLIENT}/metrics/strength/:squat` },
    ],
  },
  {
    name: 'library',
    seed: true,
    pages: [
      { name: 'Workouts', path: '/workouts' },
      { name: 'Workout builder', path: '/workouts/:workout' },
      { name: 'Exercises', path: '/exercises' },
      { name: 'Exercise', path: '/exercises/:exercise' },
      { name: 'Programs', path: '/programs' },
      { name: 'Program', path: '/programs/:program' },
    ],
  },
  {
    name: 'library tools',
    pages: [
      { name: 'Calculators', path: '/calculators' },
      { name: 'Body fat calculator', path: '/calculators/body-fat' },
      { name: 'VO2 max calculator', path: '/calculators/vo2-max' },
      { name: 'Corrective exercises', path: '/assessments/corrective/exercises' },
      { name: 'Forms', path: '/assessments/forms' },
      { name: 'Meals', path: '/meals' },
    ],
  },
  {
    name: 'assessments',
    assessment: true,
    pages: [
      { name: 'Assessments tab', path: '/clients/:client/limitations' },
      { name: 'Assessment summary', path: '/clients/:client/assessments/:done' },
      { name: 'Assessment run', path: '/clients/:client/assessments/:draft' },
      { name: 'Assessment findings', path: '/clients/:client/assessments/:draft/findings' },
      { name: 'Assessment findings (done)', path: '/clients/:client/assessments/:done/findings' },
      { name: 'Assessment suggested workout', path: '/clients/:client/assessments/:done/exercises' },
      { name: 'Assessment compare', path: '/clients/:client/assessments/compare/:cycle' },
    ],
  },
  {
    // The same seeded data as the group above, so the lists in the Assessments section are as full as before.
    name: 'assessments section',
    assessment: true,
    pages: [
      { name: 'Assessment templates', path: '/assessments/corrective/templates' },
      { name: 'Assessment limitations step', path: '/clients/:client/assessments/:draft/limitations' },
      // The Assessments section (AS1–AS5).
      { name: 'Assessments', path: '/assessments' },
      { name: 'Assessments in person', path: '/assessments/in-person' },
      { name: 'In-person report', path: '/assessments/run/:inPerson' },
      { name: 'In-person suggested workout', path: '/assessments/run/:inPerson/exercises' },
      { name: 'In-person limitations step', path: '/assessments/run/:inPersonDraft/limitations' },
    ],
  },
  {
    name: 'session logger',
    session: true,
    pages: [
      {
        name: 'Session logger',
        path: '/clients/:sessionClient/log/:sessionWorkout',
        // The first visit starts the session; the pages after it open it in progress.
        act: async (page) => {
          await page.getByRole('button', { name: 'Start session' }).click();
          await page.getByRole('heading', { level: 2, name: 'Barbell Squat' }).waitFor({ state: 'visible' });
          // The logger shows straight away and saves the start in the background: opening the next page before the
          // server has it would cancel the save, and the next visit would find no session (no "Exercises ·").
          const workoutId = new URL(page.url()).pathname.split('/').at(-1)!;
          await expect
            .poll(async () => (await serviceClient().from('workout_logs').select('id').eq('workout_id', workoutId).eq('status', 'in_progress')).data?.length ?? 0, {
              message: 'the started session is saved',
            })
            .toBe(1);
        },
      },
      { name: 'Session logger, exercises open', path: '/clients/:sessionClient/log/:sessionWorkout', act: openPopUp(/^Exercises ·/, /^Exercises/) },
      { name: 'Session logger, swap open', path: '/clients/:sessionClient/log/:sessionWorkout', act: openPopUp('Swap Barbell Squat', 'Swap Barbell Squat') },
      { name: 'Finished log', path: '/clients/:sessionClient/logs/:sessionLog' },
    ],
  },
  {
    name: 'account and sign-in',
    pages: [
      { name: 'Profile', path: '/profile' },
      { name: 'Help', path: '/help' },
    ],
    signedOut: [{ name: 'Sign in', path: '/sign-in' }],
  },
];

/** A fresh client of the demo workspace with a finished Initial and Retest 1, a Retest 2 draft and a template. Delete the user to clean up. */
async function seedAssessments(
  admin: ReturnType<typeof serviceClient>,
): Promise<{ client: string; done: string; draft: string; cycle: string; template: string; inPerson: string; inPersonDraft: string }> {
  const ws = await demoWorkspace(admin);
  const client = await freshClient(admin, ws, 'Audit', `Assess${unique().slice(-5)}`);
  const must = <R extends { data: unknown; error: unknown }>(r: R): NonNullable<R['data']> => {
    if (r.error || r.data === null) throw new Error(`Seeding the assessment failed: ${JSON.stringify(r.error)}`);
    return r.data as NonNullable<R['data']>;
  };

  const defs = must(await admin.from('assessment_test_definitions').select('id, test_key').is('workspace_id', null));
  const def = (key: string) => defs.find((d) => d.test_key === key)!.id;
  const cycle = must(await admin.from('assessment_cycles').insert({ workspace_id: ws, client_id: client, number: 1 }).select('id').single());
  const today = new Date().toISOString().slice(0, 10);
  const start = async (slot: 'initial' | 'retest_1' | 'retest_2', keys: string[]) => {
    const a = must(await admin.from('assessments').insert({ workspace_id: ws, client_id: client, cycle_id: cycle.id, slot, assessed_on: today, foot_arch_left: 'flat', foot_arch_right: 'normal' }).select('id').single());
    const tests = must(
      await admin.from('assessment_tests').insert(keys.map((k, i) => ({ workspace_id: ws, assessment_id: a.id, position: i, definition_id: def(k), test_key: k, definition_version: 1, definition: {} }))).select('id, test_key'),
    );
    return { id: a.id, test: (k: string) => tests.find((t) => t.test_key === k)!.id };
  };
  const initial = await start('initial', ['overhead_squat', 'shoulder_mobility', 'static_posture']);
  must(
    await admin.from('assessment_checkpoint_results').insert([
      { test_id: initial.test('overhead_squat'), workspace_id: ws, checkpoint_id: 'ohs.knee_valgus', side: 'L', severity: 'severe' },
      { test_id: initial.test('overhead_squat'), workspace_id: ws, checkpoint_id: 'ohs.knee_valgus', side: 'R', severity: 'slight' },
      { test_id: initial.test('overhead_squat'), workspace_id: ws, checkpoint_id: 'ohs.heel_rise', side: 'L', severity: 'slight' },
      { test_id: initial.test('overhead_squat'), workspace_id: ws, checkpoint_id: 'ohs.head_forward', side: 'none', severity: 'slight' },
      { test_id: initial.test('shoulder_mobility'), workspace_id: ws, checkpoint_id: 'shm.shoulder_hike', side: 'L', severity: 'slight' },
      { test_id: initial.test('static_posture'), workspace_id: ws, checkpoint_id: 'posture.head_forward', side: 'none', severity: 'slight' },
    ]).select('test_id'),
  );
  must(
    await admin.from('assessment_measure_results').insert([
      { test_id: initial.test('shoulder_mobility'), workspace_id: ws, measure_id: 'shm.reach_gap', side: 'L', value: 14, unit: 'cm', higher_is_better: false },
      { test_id: initial.test('shoulder_mobility'), workspace_id: ws, measure_id: 'shm.reach_gap', side: 'R', value: 11, unit: 'cm', higher_is_better: false },
    ]).select('test_id'),
  );
  must(await admin.from('assessment_tests').update({ status: 'done', note: 'Calves felt tight', follow_ups: { 'ohs.heel_lift_retest': 'better' } }).eq('assessment_id', initial.id).select('id'));
  // Step 2: the coach's confirmed findings on it (the map and the exercise groups read these).
  must(
    await admin.from('assessment_muscle_marks').insert([
      { assessment_id: initial.id, workspace_id: ws, muscle_id: 'glute_medius', side: 'L', status: 'under', review: 'confirmed', sources: ['ohs.knee_valgus'] },
      { assessment_id: initial.id, workspace_id: ws, muscle_id: 'glute_medius', side: 'R', status: 'under', review: 'confirmed', sources: ['ohs.knee_valgus'] },
      { assessment_id: initial.id, workspace_id: ws, muscle_id: 'adductors', side: 'L', status: 'over', review: 'confirmed', sources: ['ohs.knee_valgus'] },
      { assessment_id: initial.id, workspace_id: ws, muscle_id: 'tfl', side: 'R', status: 'over', review: 'rejected', sources: ['ohs.knee_valgus'] },
      { assessment_id: initial.id, workspace_id: ws, muscle_id: 'upper_traps', side: 'L', status: 'over', review: 'confirmed', sources: ['shm.shoulder_hike'] },
    ]).select('muscle_id'),
  );
  must(await admin.from('assessment_checks').insert({ assessment_id: initial.id, workspace_id: ws, check_id: 'ankle_mobility' }).select('check_id'));
  must(await admin.from('assessments').update({ status: 'done', score: 79 }).eq('id', initial.id).select('id'));
  // A finished Retest 1 (better knees, a smaller gap), so Compare has two columns and a Retest 2 draft after it.
  const retest = await start('retest_1', ['overhead_squat', 'shoulder_mobility']);
  must(
    await admin.from('assessment_checkpoint_results').insert([
      { test_id: retest.test('overhead_squat'), workspace_id: ws, checkpoint_id: 'ohs.knee_valgus', side: 'L', severity: 'slight' },
      { test_id: retest.test('overhead_squat'), workspace_id: ws, checkpoint_id: 'ohs.low_back_arch', side: 'none', severity: 'slight' },
    ]).select('test_id'),
  );
  must(
    await admin.from('assessment_measure_results').insert([
      { test_id: retest.test('shoulder_mobility'), workspace_id: ws, measure_id: 'shm.reach_gap', side: 'L', value: 10, unit: 'cm', higher_is_better: false },
      { test_id: retest.test('shoulder_mobility'), workspace_id: ws, measure_id: 'shm.reach_gap', side: 'R', value: 9, unit: 'cm', higher_is_better: false },
    ]).select('test_id'),
  );
  must(await admin.from('assessment_tests').update({ status: 'done' }).eq('assessment_id', retest.id).select('id'));
  must(await admin.from('assessments').update({ status: 'done', score: 90 }).eq('id', retest.id).select('id'));
  const draft = await start('retest_2', ['overhead_squat', 'push_up']);
  // A template, so Assessments › Corrective › Templates shows the list and the open template.
  const template = must(
    await admin.from('assessment_templates').insert({ workspace_id: ws, name: `Audit screen ${unique().slice(-5)}`, test_keys: ['overhead_squat', 'shoulder_mobility', 'push_up'] }).select('id').single(),
  );
  // In person (AS3–AS5): a finished Initial for someone not in the app yet (with a body-map flag), and one running.
  const person = `Audit Person ${unique().slice(-5)}`;
  const inPerson = async (status: 'draft' | 'done') => {
    const a = must(await admin.from('assessments').insert({ workspace_id: ws, client_id: null, cycle_id: null, slot: 'initial', person_name: person, assessed_on: today }).select('id').single());
    const tests = must(
      await admin
        .from('assessment_tests')
        .insert(['overhead_squat', 'push_up'].map((k, i) => ({ workspace_id: ws, assessment_id: a.id, position: i, definition_id: def(k), test_key: k, definition_version: 1, definition: {} })))
        .select('id, test_key'),
    );
    if (status === 'done') {
      must(await admin.from('assessment_checkpoint_results').insert({ test_id: tests[0]!.id, workspace_id: ws, checkpoint_id: 'ohs.knee_valgus', side: 'L', severity: 'severe' }).select('test_id'));
      must(await admin.from('assessment_tests').update({ status: 'done' }).eq('assessment_id', a.id).select('id'));
      must(await admin.from('client_flags').insert({ workspace_id: ws, client_id: null, assessment_id: a.id, region: 'knee', side: 'L', type: 'limitation', note: 'Old ACL repair' }).select('id'));
      must(await admin.from('assessments').update({ status: 'done', score: 62 }).eq('id', a.id).select('id'));
    }
    return a.id;
  };
  return { client, done: initial.id, draft: draft.id, cycle: cycle.id, template: template.id, inPerson: await inPerson('done'), inPersonDraft: await inPerson('draft') };
}

/** axe runs on these sizes only (the tablet adds little and costs time). */
const AXE_SIZES: Size[] = ['phone', 'desktop'];

const applies = (e: { pages: string[] | '*'; sizes?: Size[] }, page: string, size: Size) =>
  (e.pages === '*' || e.pages.includes(page)) && (!e.sizes || e.sizes.includes(size));

const entryId = (e: UiAllow | AxeAllow) => `${e.rule} | ${e.pages === '*' ? '*' : e.pages.join(', ')} | ${e.selector ?? '(page)'}`;

/** The page's own requests (reads and actions) still waiting for an answer; Next's prefetches of other pages don't count. */
const waiting = new WeakMap<Page, Set<Request>>();
function watchRequests(page: Page) {
  const open = new Set<Request>();
  waiting.set(page, open);
  page.on('request', (r) => {
    if (['fetch', 'xhr'].includes(r.resourceType()) && !('next-router-prefetch' in r.headers())) open.add(r);
  });
  // A new document has arrived: reads of the page just left may never be reported as finished or failed.
  page.on('response', (r) => {
    if (r.request().isNavigationRequest() && r.frame() === page.mainFrame()) open.clear();
  });
  page.on('requestfinished', (r) => void open.delete(r));
  page.on('requestfailed', (r) => void open.delete(r));
}

/**
 * Waits until the page has stopped changing: nothing says it is loading (aria-busy), no read is on its way, no animation with an
 * end is running, and nothing was added, removed or resized for 100 ms (450 ms on an iPad, whose rail shows its bell only after a
 * page has been still for 400 ms: bell.tsx). Gives up after 5 s and says so in the report.
 */
async function settled(page: Page, testInfo: TestInfo, name: string, size: Size) {
  const reads = waiting.get(page)!;
  const until = Date.now() + 5000;
  for (;;) {
    const still = await page.evaluate(
      (quiet) =>
        new Promise<boolean>((done) => {
          let changed = false;
          const saw = () => (changed = true);
          const nodes = new MutationObserver(saw);
          nodes.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
          const height = document.documentElement.scrollHeight;
          setTimeout(() => {
            nodes.disconnect();
            // The loading shapes' own wrapper has no box (display: contents), so what is inside it counts too.
            const busy = [...document.querySelectorAll('[aria-busy="true"], [aria-busy="true"] *')].some((el) => el.checkVisibility());
            const moving = document.getAnimations().some((a) => a.playState === 'running' && a.effect?.getComputedTiming().endTime !== Infinity);
            done(!changed && !busy && !moving && height === document.documentElement.scrollHeight);
          }, quiet);
        }),
      size === 'tablet' ? 450 : 100,
    );
    if (still && reads.size === 0) return;
    if (Date.now() > until) {
      testInfo.annotations.push({ type: 'page never settled', description: `${name}: ${[...reads].map((r) => new URL(r.url()).pathname).join(', ') || 'it kept changing'}` });
      return;
    }
  }
}

async function open(page: Page, path: string) {
  await page.goto(path);
  // The main heading is the "page is ready" sign; a page without one is reported by the heading rule.
  await page.locator('h1').first().waitFor({ state: 'visible', timeout: 15_000 }).catch(() => {});
  await page.evaluate(() => document.fonts.ready);
}

async function axeProblems(page: Page, pageName: string, size: Size, used: Set<AxeAllow>): Promise<string[]> {
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  const allow = AXE_ALLOW.filter((e) => applies(e, pageName, size));
  const out: string[] = [];
  for (const v of result.violations) {
    if (v.impact !== 'serious' && v.impact !== 'critical') continue;
    for (const node of v.nodes) {
      const selector = node.target.map(String).join(' ');
      const hit = [];
      for (const e of allow.filter((a) => a.rule === v.id)) {
        // No selector: the rule is excused on the whole page; otherwise the flagged element must match it.
        const ok = !e.selector || (await page.locator(selector).first().evaluate((el, s) => el.matches(s) || !!el.closest(s), e.selector).catch(() => false));
        if (ok) hit.push(e);
      }
      if (hit.length) {
        hit.forEach((e) => used.add(e));
        continue;
      }
      out.push(`axe ${v.id} (${v.impact}): ${v.help}. Element: ${node.html.replace(/\s+/g, ' ').slice(0, 140)}`);
    }
  }
  return out;
}

async function auditGroup(page: Page, size: Size, pages: AuditPage[], testInfo: TestInfo, report: string[], usedUi: Set<UiAllow>, usedAxe: Set<AxeAllow>) {
  const minTarget = size === 'desktop' ? 24 : 44;
  for (const p of pages) {
    if (p.sizes && !p.sizes.includes(size)) continue;
    await open(page, p.path);
    await settled(page, testInfo, p.name, size);
    if (p.act) {
      await p.act(page);
      await settled(page, testInfo, p.name, size);
    }
    const entries = UI_ALLOW.filter((e) => applies(e, p.name, size));
    const allow = entries.map((e, i) => ({ i, rule: e.rule, ...(e.selector ? { selector: e.selector } : {}) }));
    const { found, used } = await page.evaluate(auditInPage, { minTarget, allow });
    used.forEach((i) => usedUi.add(entries[i]!));
    const lines: string[] = found.map((f: Found) => `${f.rule}: ${f.detail}`);
    if (AXE_SIZES.includes(size)) lines.push(...(await axeProblems(page, p.name, size, usedAxe)));
    if (lines.length) report.push(`## ${p.name} (${p.path}) at ${size}\n${lines.map((l) => `  - ${l}`).join('\n')}`);
  }
  // Entries that excused nothing here may be ready to delete (only a hint: seeded data varies between runs).
  const visited = pages.filter((p) => !p.sizes || p.sizes.includes(size)).map((p) => p.name);
  const stale = [
    ...UI_ALLOW.filter((e) => visited.some((n) => applies(e, n, size)) && !usedUi.has(e)),
    ...(AXE_SIZES.includes(size) ? AXE_ALLOW.filter((e) => visited.some((n) => applies(e, n, size)) && !usedAxe.has(e)) : []),
  ];
  for (const e of stale) testInfo.annotations.push({ type: 'allow-list entry not needed here', description: `${entryId(e)} at ${size}` });
}

/** Both themes (UI rules §12.0). The server draws the page from this cookie, the same one Profile › Appearance sets. */
const THEMES = ['dark', 'light'] as const;
async function useTheme(page: Page, theme: (typeof THEMES)[number]) {
  const url = page.url().startsWith('http') ? page.url() : `${test.info().project.use.baseURL ?? 'http://localhost:3000'}/`;
  await page.context().addCookies([{ name: THEME_COOKIE, value: theme, url }]);
}

for (const theme of THEMES)
for (const { size, use } of SIZES) {
  // Not the iPad in Light: its layout is checked in Dark, and Light's colours on the phone and the desktop (axe skips the iPad).
  if (size === 'tablet' && theme === 'light') continue;
  test.describe(`UI audit at ${size} (${use.viewport.width}x${use.viewport.height}), ${theme}`, () => {
    test.use(use);

    for (const group of GROUPS) {
      test(`${group.name} follow the UI rules`, async ({ page }, testInfo) => {
        testInfo.setTimeout(120_000);
        await page.emulateMedia({ reducedMotion: 'reduce' });
        watchRequests(page);
        const admin = serviceClient();
        const ids: Record<string, string> = {};
        const cleanup: (() => PromiseLike<unknown>)[] = [];
        if (group.seed) {
          const ws = await demoWorkspace(admin);
          const tag = `uia-${unique()}`;
          ids.workout = await seedLibraryWorkout(admin, ws, `${tag} Workout`);
          ids.program = await seedProgram(admin, ws, `${tag} Program`, 1, [{ week: 1, day: 1, workoutId: ids.workout }]);
          const ex = await admin.from('exercises').select('id').eq('name', 'Barbell Squat').is('workspace_id', null).limit(1).single();
          if (ex.error) throw ex.error;
          ids.exercise = ex.data.id;
          cleanup.push(() => admin.from('programs').delete().eq('id', ids.program!), () => admin.from('workouts').delete().eq('id', ids.workout!));
        }
        if (group.strengthLog) {
          const ws = await demoWorkspace(admin);
          const ex = await admin.from('exercises').select('id').eq('name', 'Barbell Squat').is('workspace_id', null).limit(1).single();
          if (ex.error) throw ex.error;
          ids.squat = ex.data.id;
          const clientId = CLIENT.split('/').at(-1)!;
          const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
          for (const [ago, weightKg] of [[20, 60], [5, 65]] as const) {
            const logId = await seedLog(admin, { workspaceId: ws, clientId, name: `UI audit ${unique()}`, startedAt: day(ago), sets: 2, weightKg });
            cleanup.push(() => admin.from('workout_logs').delete().eq('id', logId));
          }
        }
        if (group.bodyMetrics) {
          const ws = await demoWorkspace(admin);
          const clientId = CLIENT.split('/').at(-1)!;
          const isoDay = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
          const rows = await admin
            .from('body_metrics')
            .insert([30, 2].map((ago, i) => ({ workspace_id: ws, client_id: clientId, metric_key: 'weight_kg', value: 72 - i, measured_on: isoDay(ago), source: 'manual', entered_by_role: 'coach' })))
            .select('id');
          if (rows.error) throw rows.error;
          for (const r of rows.data) cleanup.push(() => admin.from('body_metrics').delete().eq('id', r.id));
        }
        if (group.assessment) {
          Object.assign(ids, await seedAssessments(admin));
          cleanup.push(() => admin.auth.admin.deleteUser(ids.client!));
          cleanup.push(() => admin.from('assessment_templates').delete().eq('id', ids.template!));
          cleanup.push(() => admin.from('assessments').delete().in('id', [ids.inPerson!, ids.inPersonDraft!]));
        }
        if (group.session) {
          const ws = await demoWorkspace(admin);
          ids.sessionClient = await freshClient(admin, ws, 'Audit', `Session${unique().slice(-5)}`);
          const today = await page.evaluate(() => new Intl.DateTimeFormat('en-CA').format(new Date()));
          ids.sessionWorkout = await seedLoggerWorkout(admin, { workspaceId: ws, clientId: ids.sessionClient, scheduledOn: today });
          const coach = await admin.from('workspace_members').select('user_id').eq('workspace_id', ws).eq('role', 'owner').limit(1).single();
          if (coach.error) throw coach.error;
          const yesterday = new Date(Date.now() - 86_400_000).toISOString();
          ids.sessionLog = await seedLog(admin, { workspaceId: ws, clientId: ids.sessionClient, name: 'Lower Body A', startedAt: yesterday, sets: 3, weightKg: 100, loggedBy: coach.data.user_id });
          cleanup.push(
            () => admin.from('workout_logs').delete().eq('client_id', ids.sessionClient!),
            () => admin.from('workouts').delete().eq('id', ids.sessionWorkout!),
            () => admin.auth.admin.deleteUser(ids.sessionClient!),
          );
        }
        if (group.trainingCards && size === 'phone') {
          const ws = await demoWorkspace(admin);
          ids.cardsClient = await freshClient(admin, ws, 'Audit', `Cards${unique().slice(-5)}`);
          const today = await page.evaluate(() => new Intl.DateTimeFormat('en-CA').format(new Date()));
          await seedLoggerWorkout(admin, { workspaceId: ws, clientId: ids.cardsClient, scheduledOn: today });
          // Deleting the client takes their workouts with them.
          cleanup.push(() => admin.auth.admin.deleteUser(ids.cardsClient!));
        }
        if (group.communityPost) {
          const ws = await demoWorkspace(admin);
          const community = await admin.from('communities').select('id').eq('workspace_id', ws).eq('is_default', true).single();
          if (community.error) throw community.error;
          const owner = await admin.from('workspace_members').select('user_id').eq('workspace_id', ws).eq('role', 'owner').limit(1).single();
          if (owner.error) throw owner.error;
          const posted = await admin
            .from('community_posts')
            .insert({ community_id: community.data.id, workspace_id: ws, author_id: owner.data.user_id, body: `UI audit post ${unique()}` })
            .select('id')
            .single();
          if (posted.error) throw posted.error;
          const postId = posted.data.id;
          cleanup.push(() => admin.from('community_posts').delete().eq('id', postId));
          // The trigger fills in the community and workspace from the post.
          const reacted = await admin
            .from('community_reactions')
            .insert({ post_id: postId, user_id: owner.data.user_id, reaction: 'fire' } as Database['public']['Tables']['community_reactions']['Insert']);
          if (reacted.error) throw reacted.error;
        }
        const fill = (p: AuditPage) => ({ ...p, path: p.path.replace(/:(\w+)/g, (_, k: string) => ids[k]!) });
        const report: string[] = [];
        const usedUi = new Set<UiAllow>();
        const usedAxe = new Set<AxeAllow>();
        try {
          await signInAsCoach(page);
          await useTheme(page, theme);
          await auditGroup(page, size, group.pages.map(fill), testInfo, report, usedUi, usedAxe);
          if (group.signedOut) {
            await page.context().clearCookies();
            await useTheme(page, theme);
            await auditGroup(page, size, group.signedOut, testInfo, report, usedUi, usedAxe);
          }
        } finally {
          for (const c of cleanup) await c();
        }
        const message = `UI audit found ${report.length} page(s) breaking the rules at ${size} (${theme}). Fix the screen, or (only for a screen not yet migrated) see docs/design/ui-audit.md.\n\n${report.join('\n\n')}`;
        expect(report, message).toEqual([]);
      });
    }
  });
}
