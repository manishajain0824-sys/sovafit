import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { demoWorkspace, freshClient } from './assign-helpers';
import { serviceClient, signInAsCoach } from './helpers';

// Movement assessments, step 2 (boards AS4, AS5, AS5b): after the tests the coach reviews the findings (confirm,
// reject, change, add marks on the list and the body map), picks corrective exercises per confirmed muscle (their own
// first), makes the suggested workout, edits it in the normal builder and assigns it to the client's calendar.
// The coach's own corrective exercise is seeded here (the Corrective library screens are a separate PR).
// ASSESS_SHOTS=<dir> also saves screenshots there, to compare with the boards.

const admin = serviceClient();

// One worker runs the three sizes in turn: beforeAll / afterAll run per worker, so parallel sizes would each seed a
// DNS Star into the shared demo workspace and delete it when done. Every coach-owned corrective is picked first, so
// one size would pick another's DNS Star; once that was deleted, saving the picks failed (the exercise check in
// assessment_exercise_picks' policy, shown as "You can't assess this client").
test.describe.configure({ mode: 'default' });
const createdUsers: string[] = [];
const createdExercises: string[] = [];
let workspaceId: string;
let dnsName: string;

test.beforeAll(async () => {
  workspaceId = await demoWorkspace(admin);
  // "DNS Star", the coach's own: activate / strengthen glute medius, both sides, 2 × 5 each side.
  dnsName = `DNS Star ${crypto.randomUUID().slice(0, 8)}`;
  const ex = await admin.from('exercises').insert({ workspace_id: workspaceId, source: 'custom', name: dnsName, tracking_type: 'reps' }).select('id').single();
  if (ex.error) throw ex.error;
  createdExercises.push(ex.data.id);
  const c = await admin
    .from('corrective_exercises')
    .insert({ workspace_id: workspaceId, exercise_id: ex.data.id, direction: 'under', default_sets: 2, default_reps: 5, each_side: true })
    .select('id')
    .single();
  if (c.error) throw c.error;
  const m = await admin.from('corrective_exercise_muscles').insert([
    { corrective_id: c.data.id, workspace_id: workspaceId, muscle_id: 'glute_medius', side: 'L' },
    { corrective_id: c.data.id, workspace_id: workspaceId, muscle_id: 'glute_medius', side: 'R' },
  ]);
  if (m.error) throw m.error;
  // The real library has this stretch, the local sample does not: with it here, the "never pre-picked" check below is real.
  const neck = await admin
    .from('exercises')
    .insert({ source: 'builtin', external_id: `e2e:side-neck-stretch-${crypto.randomUUID()}`, name: 'Side Neck Stretch', tracking_type: 'time', primary_muscles: ['neck'] })
    .select('id')
    .single();
  if (neck.error) throw neck.error;
  createdExercises.push(neck.data.id);
});

test.afterAll(async () => {
  for (const id of createdUsers) await admin.auth.admin.deleteUser(id);
  // Removing the exercise takes its corrective tags with it (cascade).
  for (const id of createdExercises) await admin.from('exercises').delete().eq('id', id);
});

async function newClient(first: string): Promise<{ id: string; name: string }> {
  const last = `Find${Date.now() % 100000}`;
  const id = await freshClient(admin, workspaceId, first, last);
  createdUsers.push(id);
  return { id, name: `${first} ${last}` };
}

async function shot(page: Page, name: string) {
  const dir = process.env.ASSESS_SHOTS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: join(dir, `${name}.png`), fullPage: true, animations: 'disabled' });
}

async function expectNoSidewaysScroll(page: Page) {
  expect(await page.evaluate(() => document.scrollingElement!.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

const rating = (page: Page, checkpoint: string, side?: 'left' | 'right') =>
  page.getByRole('group', { name: side ? `${checkpoint}, ${side}` : checkpoint, exact: true });

const region = (page: Page, key: string) => page.locator(`[data-testid="findings-map"] [data-region="${key}"]:visible`).first();

/** The step's close button can be clicked: nothing (on desktop, the fixed notification bell) lies over it. */
const closeIsClear = (page: Page) => page.getByRole('button', { name: /^Close/ }).first().click({ trial: true, timeout: 5_000 });

const SIZES = [
  { size: 'phone', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  { size: 'ipad', use: { viewport: { width: 820, height: 1180 }, isMobile: false, hasTouch: true } },
  { size: 'desktop', use: { viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false } },
] as const;

for (const { size, use } of SIZES) {
  test.describe(`assessment findings at ${size}`, () => {
    test.use(use);

    test('review findings, edit marks, pick exercises, make the suggested workout and put it on the calendar', async ({ page }) => {
      test.slow();
      const client = await newClient('Vera');
      await signInAsCoach(page);
      await page.goto(`/clients/${client.id}/limitations`);

      // A quick Initial: the overhead squat with knees caving in (L severe, R slight) and a heel lift on the left.
      await page.getByRole('button', { name: 'Start Initial' }).click();
      const pick = page.getByRole('dialog', { name: 'Initial · pick tests' });
      await pick.getByRole('checkbox', { name: 'Overhead squat', exact: true }).check();
      await pick.getByRole('button', { name: 'Start · 1 test' }).click();
      await page.getByRole('dialog', { name: 'Before the tests' }).getByRole('button', { name: 'Start tests' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Overhead squat' })).toBeVisible();
      await rating(page, 'Cave in (valgus)', 'left').getByRole('button', { name: 'Severe' }).click();
      await rating(page, 'Cave in (valgus)', 'right').getByRole('button', { name: 'Slight' }).click();
      await rating(page, 'Heels lift', 'left').getByRole('button', { name: 'Slight' }).click();
      await expect(page.getByText('Draft saved')).toBeVisible();
      // The Limitations & injuries step (AS4) comes between the last test and the findings review.
      await page.getByRole('button', { name: 'Next: Limitations & injuries' }).click();
      await expect(page.getByTestId('assessment-limitations-step')).toBeVisible();
      await page.getByRole('button', { name: 'Next: Summary' }).click();

      // ---------- Findings (AS4) ----------
      await expect(page.getByTestId('assessment-findings')).toBeVisible();
      await closeIsClear(page);
      await expect(page).toHaveURL(/\/findings$/);
      await expect(page.getByRole('list', { name: 'Observed' })).toContainText('Knees cave in');
      const gluteMed = page.getByTestId('mark-glute_medius-under');
      await expect(gluteMed).toContainText('from Knees cave in');
      await expect(page.getByTestId('mark-adductors-over')).toBeVisible();
      await expect(page.getByTestId('mark-calves-over')).toContainText('Heels lift');
      await expect(page.getByText('Ankle mobility')).toBeVisible();
      await shot(page, `${size}-AS4-findings-suggested`);

      // Confirm glute medius both sides; reject TFL on the right; change adductors to Normal.
      await gluteMed.getByRole('button', { name: 'Confirm left Glute medius' }).click();
      await gluteMed.getByRole('button', { name: 'Confirm right Glute medius' }).click();
      await expect(gluteMed.getByRole('button', { name: 'Confirm left Glute medius' })).toHaveAttribute('aria-pressed', 'true');
      await page.getByTestId('mark-tfl-over').getByRole('button', { name: 'Reject right TFL' }).click();
      await page.getByTestId('mark-adductors-over').getByRole('button', { name: 'Change Adductors' }).click();
      await page.getByRole('group', { name: 'Adductors: change to' }).getByRole('button', { name: /Normal/ }).click();
      await expect(page.getByTestId('mark-adductors-normal')).toBeVisible();
      // Tick "Also check".
      await page.getByRole('checkbox', { name: /Ankle mobility/ }).check();

      // The body map: only confirmed sides are coloured; tap a region to mark it.
      if (size === 'phone') await page.getByRole('button', { name: 'Body map', exact: true }).click();
      await expect(region(page, 'glute_medius.L')).toHaveAttribute('data-state', 'under');
      await expect(region(page, 'calves.L')).toHaveAttribute('data-state', 'unmarked');
      await page.getByRole('radio', { name: /^Left calf/ }).first().click();
      const picker = page.getByTestId('map-picker');
      await expect(picker).toContainText('Calves · L');
      await shot(page, `${size}-AS4-map-picker`);
      await picker.getByRole('button', { name: /Possibly overactive/ }).click();
      await expect(region(page, 'calves.L')).toHaveAttribute('data-state', 'over');
      await expectNoSidewaysScroll(page);
      await shot(page, `${size}-AS4-map`);
      if (size === 'phone') await page.getByRole('button', { name: 'List', exact: true }).click();

      // "+ Add muscle": upper traps on the left, possibly overactive.
      await page.getByRole('button', { name: '+ Add muscle' }).click();
      const add = page.getByRole('dialog', { name: 'Add a muscle' });
      await add.getByLabel('Muscle group').selectOption('upper_traps');
      await add.getByRole('radio', { name: 'L', exact: true }).click();
      await add.getByTestId('add-muscle-save').click();
      await expect(add).toBeHidden();
      await expect(page.getByTestId('mark-upper_traps-over')).toContainText('added by you');
      // "Draft saved" still shows from the previous autosave while this one waits out its debounce, so it can't tell
      // that the last marks have landed: wait for them in the database before the reload (or the reload drops them).
      await expect
        .poll(async () => {
          const a = await admin.from('assessments').select('id').eq('client_id', client.id).single();
          if (a.error) return [];
          const marks = await admin.from('assessment_muscle_marks').select('muscle_id, side, status').eq('assessment_id', a.data.id);
          return (marks.data ?? []).map((m) => `${m.muscle_id}.${m.side}.${m.status}`).sort();
        }, { timeout: 15_000 })
        .toEqual(expect.arrayContaining(['calves.L.over', 'upper_traps.L.over']));
      await expect(page.getByText('Draft saved')).toBeVisible();
      await shot(page, `${size}-AS4-findings-reviewed`);

      // Saved as a draft: a reload keeps every decision.
      await page.reload();
      await expect(page.getByTestId('mark-glute_medius-under').getByRole('button', { name: 'Confirm right Glute medius' })).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByTestId('mark-tfl-over').getByRole('button', { name: 'Reject right TFL' })).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByRole('checkbox', { name: /Ankle mobility/ })).toBeChecked();

      // ---------- Suggested workout (after Findings) ----------
      await page.getByTestId('pick-exercises').click();
      await expect(page.getByTestId('assessment-exercises')).toBeVisible();
      await closeIsClear(page);
      const release = page.getByTestId('workout-over');
      const strengthen = page.getByTestId('workout-under');
      const rows = page.getByTestId('workout-row');
      // The coach's own are in the workout from the start.
      const dns = strengthen.getByTestId('workout-row').filter({ hasText: dnsName });
      await expect(dns).toContainText('2 × 5 each side');
      await expect(dns).toContainText('Glute medius');
      // The safety rules do not know the calf stretches or Side Neck Stretch: offered under Add, never pre-picked (23 Dec).
      await expect(release.getByTestId('workout-row').filter({ hasText: /Stretch|SMR|Mobilization/ })).toHaveCount(0);
      await page.getByTestId('add-exercise-over').click();
      const addOver = page.getByRole('dialog', { name: /^Add · / });
      // A list longer than the screen starts at its first exercise, clear of the header (it was cut off above, out of reach).
      await page.setViewportSize({ width: use.viewport.width, height: 300 });
      await expect.poll(() => addOver.evaluate((d) => { const b = d.children[1]!; return b.scrollHeight - b.clientHeight; }), 'the list is longer than the sheet').toBeGreaterThan(20);
      await addOver.evaluate((d) => { d.children[1]!.scrollTop = 0; });
      const firstHead = (await addOver.getByRole('heading', { level: 3 }).first().boundingBox())!;
      const title = (await addOver.getByRole('heading', { level: 2 }).boundingBox())!;
      expect(firstHead.y).toBeGreaterThanOrEqual(title.y + title.height);
      await page.setViewportSize(use.viewport);
      await expect(addOver.getByTestId('ex-option').filter({ hasText: 'Side Neck Stretch' }).first()).toBeVisible();
      await expect(addOver.getByTestId('ex-option').filter({ hasText: /Calf|Calves|Ankle/ }).first()).toBeVisible();
      await addOver.getByRole('button', { name: 'Close' }).click();
      await expect(addOver).toBeHidden();
      await expectNoSidewaysScroll(page);
      await shot(page, `${size}-AS5-exercises`);
      const swap = page.getByRole('dialog', { name: /^Swap · / });
      await dns.getByTestId('swap-exercise').click();
      await expect(swap.getByRole('radio', { name: new RegExp(dnsName), checked: true })).toContainText('Yours');
      await shot(page, `${size}-AS5-swap`);
      await swap.getByRole('button', { name: 'Close' }).click();
      await expect(swap).toBeHidden();
      // Other specs may have their own corrective exercises in the demo workspace right now (and delete them when
      // done): keep only this test's own among the coach's.
      let at = 0;
      while (at < (await rows.count())) {
        const n = await rows.count();
        await rows.nth(at).getByTestId('swap-exercise').click();
        await expect(swap).toBeVisible();
        const other = swap.getByRole('radio', { checked: true }).filter({ hasText: 'Yours' }).filter({ hasNotText: dnsName });
        if ((await other.count()) > 0) {
          await swap.getByTestId('remove-from-workout').click();
          await expect(rows).toHaveCount(n - 1);
        } else {
          await swap.getByRole('button', { name: 'Close' }).click();
          at += 1;
        }
        await expect(swap).toBeHidden();
      }
      // Remove it and add it again: each change is saved by itself (only opening the screen saves nothing).
      const dnsSaved = async () => {
        const a = await admin.from('assessments').select('id, status').eq('client_id', client.id).single();
        const picks = await admin.from('assessment_exercise_picks').select('exercise_id').eq('assessment_id', a.data!.id);
        return `${a.data!.status} ${(picks.data ?? []).some((p) => p.exercise_id === createdExercises[0])}`;
      };
      await dns.getByTestId('swap-exercise').click();
      await swap.getByTestId('remove-from-workout').click();
      await expect(dns).toHaveCount(0);
      await expect(swap).toBeHidden();
      await expect.poll(dnsSaved, { timeout: 15_000 }).toBe('draft false');
      await page.getByTestId('add-exercise-under').click();
      const addSheet = page.getByRole('dialog', { name: /^Add · Strengthen/ });
      await addSheet.getByTestId('ex-option').filter({ hasText: dnsName }).click();
      await expect(addSheet).toBeHidden();
      await expect(dns).toBeVisible();
      await expect.poll(dnsSaved, { timeout: 15_000 }).toBe('draft true');

      // ---------- Share without a day (drawn 24 Dec 2026): asked first, and Cancel changes nothing ----------
      const shareButton = page.getByTestId('share-without-a-day');
      const mainButton = page.getByTestId('suggested-main');
      await expect(mainButton).toHaveAccessibleName('Choose a day for Vera');
      await expect(shareButton).toHaveAccessibleName(size === 'phone' ? 'Share with Vera without a day' : 'Share without a day');
      if (size === 'phone') {
        // One pill in two equal halves, "Choose a day" on the left (approved 24 Dec 2026); each half a full tap target.
        const [left, right] = [(await mainButton.boundingBox())!, (await shareButton.boundingBox())!];
        expect(Math.abs(left.y - right.y)).toBeLessThan(1);
        expect(Math.abs(left.x + left.width - right.x)).toBeLessThan(1);
        expect(Math.abs(left.width - right.width)).toBeLessThan(1);
        expect(Math.min(left.height, right.height)).toBeGreaterThanOrEqual(44);
        // Phones narrower than this one (320 px, and 360 px with its bigger words): still two equal halves, and every word
        // inside its own half.
        const measureHalves = () => page.evaluate(() =>
          ['suggested-main', 'share-without-a-day'].map((id) => {
            const button = document.querySelector(`[data-testid="${id}"]`)!;
            const box = button.getBoundingClientRect();
            // Only the words on screen: those just for a screen reader sit in a one-pixel box but still measure full width.
            const lefts: number[] = [];
            const rights: number[] = [];
            const tops: number[] = [];
            const bottoms: number[] = [];
            const walk = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
            for (let node = walk.nextNode(); node; node = walk.nextNode()) {
              if (!node.textContent?.trim() || node.parentElement!.getBoundingClientRect().width <= 1) continue;
              const words = document.createRange();
              words.selectNodeContents(node);
              const at = words.getBoundingClientRect();
              lefts.push(at.left);
              rights.push(at.right);
              tops.push(at.top);
              bottoms.push(at.bottom);
            }
            // How wide the words would be on one line.
            const before = (button as HTMLElement).style.whiteSpace;
            (button as HTMLElement).style.whiteSpace = 'nowrap';
            const ends: number[] = [];
            const again = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
            for (let node = again.nextNode(); node; node = again.nextNode()) {
              if (!node.textContent?.trim() || node.parentElement!.getBoundingClientRect().width <= 1) continue;
              const words = document.createRange();
              words.selectNodeContents(node);
              ends.push(words.getBoundingClientRect().left, words.getBoundingClientRect().right);
            }
            const oneLine = Math.max(...ends) - Math.min(...ends);
            (button as HTMLElement).style.whiteSpace = before;
            // The room one line of words has: the button without its edges and padding, and without the icon beside the
            // words ("Choose a day") and the gap after it.
            const style = getComputedStyle(button);
            const px = (value: string) => parseFloat(value) || 0;
            let beside = 0;
            for (const child of Array.from(button.children)) {
              if (child instanceof SVGElement && child.getBoundingClientRect().width > 1) beside += child.getBoundingClientRect().width + px(style.columnGap);
            }
            return {
              shown: lefts.length,
              // One line of words is about 1.2 times the letter size high, two lines about 2.3 times.
              lines: Math.round((Math.max(...bottoms) - Math.min(...tops)) / (parseFloat(getComputedStyle(button).fontSize) * 1.15)),
              oneLine,
              room: box.width - px(style.borderLeftWidth) - px(style.borderRightWidth) - px(style.paddingLeft) - px(style.paddingRight) - beside,
              width: box.width,
              left: Math.min(...lefts) - box.left,
              right: box.right - Math.max(...rights),
              top: Math.min(...tops) - box.top,
              bottom: box.bottom - Math.max(...bottoms),
            };
          }),
        );
        for (const width of [320, 360]) {
          await page.setViewportSize({ width, height: 640 });
          const halves = await measureHalves();
          expect(Math.abs(halves[0]!.width - halves[1]!.width)).toBeLessThan(1);
          // Both halves really show words (with none, the check below would pass on nothing).
          for (const h of halves) expect(h.shown).toBeGreaterThan(0);
          for (const h of halves) expect(Math.min(h.left, h.right)).toBeGreaterThanOrEqual(2);
          // Words that fit their half on one line take one line (never wrapped with room to spare); words that don't
          // take two. Which it is depends on the font: ours on a Mac fits both halves; on Linux the same font comes out a
          // little wider and "Share without a day" takes two (the CSS says so: suggested.module.css, "narrower than 390 px").
          expect(halves.map((h) => h.lines), JSON.stringify(halves)).toEqual(halves.map((h) => (h.oneLine <= h.room ? 1 : 2)));
          await shot(page, `phone-${width}-share-button`);
          // The same in a wider font than ours on a Mac (ours not loaded yet, a phone's own, Linux): here every letter is
          // 1.5 px wider, which is more than "Share without a day" has room for on one line. The halves stay equal and
          // the words stay inside, on two lines.
          const wider = await page.addStyleTag({ content: '[data-testid="suggested-main"], [data-testid="share-without-a-day"] { letter-spacing: 1.5px !important; }' });
          const wide = await measureHalves();
          expect(wide[1]!.oneLine).toBeGreaterThan(wide[1]!.width - 4);
          expect(wide[1]!.lines).toBe(2);
          expect(Math.abs(wide[0]!.width - wide[1]!.width)).toBeLessThan(1);
          expect(Math.abs(wide[1]!.width - halves[1]!.width)).toBeLessThan(1);
          for (const h of wide) expect(Math.min(h.left, h.right, h.top, h.bottom)).toBeGreaterThanOrEqual(2);
          await shot(page, `phone-${width}-share-button-wider-font`);
          await wider.evaluate((style) => (style as HTMLStyleElement).remove());
        }
        await page.setViewportSize(use.viewport);
      }
      // Keyboard and screen readers meet "Choose a day" first, on every size.
      expect(await mainButton.evaluate((main, share) => Boolean(main.compareDocumentPosition(share) & Node.DOCUMENT_POSITION_FOLLOWING), await shareButton.elementHandle())).toBe(true);
      const question = page.getByRole('alertdialog', { name: 'Share with Vera without a day?' });
      await expect(shareButton).toBeVisible();
      await expect(page.getByText('Saved', { exact: true })).toBeVisible();
      await shot(page, `${size}-share-button`);
      await shareButton.click();
      await expect(question.getByText("It goes to Vera's phone now. Vera can start it any time, and it never counts as missed.")).toBeVisible();
      await expect(question).toContainText(dnsName);
      await shot(page, `${size}-share-question`);
      await question.getByRole('button', { name: 'Cancel' }).click();
      await expect(question).toBeHidden();
      expect(await dnsSaved()).toBe('draft true');

      // ---------- Suggested workout in the builder (AS5b) ----------
      await page.getByTestId('suggested-main').click();
      const sheet = page.getByRole('dialog', { name: 'Suggested workout' });
      await expect(sheet).toBeVisible();
      await expect(sheet.getByText(dnsName).filter({ visible: true }).first()).toBeVisible();
      await expect(sheet.getByRole('textbox', { name: /name/i }).first()).toHaveValue('Corrective – Vera');
      await shot(page, `${size}-AS5b-builder`);
      await sheet.getByRole('button', { name: 'Assign to client' }).first().click();
      const day = page.getByRole('dialog', { name: `Assign to ${client.name}` });
      await expect(day).toBeVisible();
      await shot(page, `${size}-AS5b-assign`);
      await day.getByTestId('assign-day-confirm').click();

      // On the client's calendar, and in the database with the dose filled in.
      await expect(page).toHaveURL(new RegExp(`/clients/${client.id}/training`));
      await expect(page.getByText('Corrective – Vera').filter({ visible: true }).first()).toBeVisible();
      const saved = await admin
        .from('workouts')
        .select('id, name, workout_blocks (workout_exercises (exercise_id, each_side, workout_sets (target_reps_min, rest_seconds)))')
        .eq('client_id', client.id)
        .eq('name', 'Corrective – Vera')
        .single();
      expect(saved.error).toBeNull();
      const dnsRow = saved.data!.workout_blocks.flatMap((b) => b.workout_exercises).find((e) => e.exercise_id === createdExercises[0]);
      expect(dnsRow?.each_side).toBe(true);
      expect(dnsRow?.workout_sets.map((s) => [s.target_reps_min, s.rest_seconds])).toEqual([
        [5, 45],
        [5, 45],
      ]);
      await shot(page, `${size}-AS5b-on-calendar`);

      // The assessment is finished: the summary shows the confirmed findings, and they are locked.
      const a = await admin.from('assessments').select('id, status').eq('client_id', client.id).single();
      expect(a.data?.status).toBe('done');
      await page.goto(`/clients/${client.id}/assessments/${a.data!.id}`);
      const findings = page.getByTestId('summary-findings');
      await expect(findings.getByTestId('confirmed-findings')).toContainText('Glute medius · L R');
      await expect(findings.getByTestId('confirmed-findings')).toContainText('Upper traps · L');
      await expect(findings.getByTestId('confirmed-findings')).not.toContainText('TFL');
      await expect(page.getByTestId('report-priorities')).toContainText('Glute medius · L R');
      await expect(page.getByTestId('report-suggested').getByRole('link', { name: 'Open in builder' })).toBeVisible();
      await shot(page, `${size}-AS6-summary-findings`);
      // Shared without a day from the same assessment: once, in the client's Any time list, shown on Training.
      await page.getByTestId('report-suggested').getByRole('link', { name: 'Open in builder' }).click();
      await shareButton.click();
      await question.getByRole('button', { name: 'Share', exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`/clients/${client.id}/training$`));
      await expect(page.locator('[data-without-a-day]').filter({ visible: true }).getByText('Corrective – Vera')).toBeVisible();
      const shared = await admin.from('workouts').select('scheduled_on, workout_blocks (workout_exercises (exercise_id))').eq('client_id', client.id).eq('any_time', true);
      expect(shared.error).toBeNull();
      expect(shared.data).toHaveLength(1);
      expect(shared.data![0]!.scheduled_on).toBeNull();
      expect(shared.data![0]!.workout_blocks.flatMap((b) => b.workout_exercises.map((e) => e.exercise_id))).toContain(createdExercises[0]);
      // Sharing put nothing on a day: only the workout assigned above has one.
      const dated = await admin.from('workouts').select('id').eq('client_id', client.id).not('scheduled_on', 'is', null);
      expect(dated.data).toEqual([{ id: saved.data!.id }]);
      await shot(page, `${size}-share-on-training`);
      await page.goto(`/clients/${client.id}/assessments/${a.data!.id}`);

      await findings.getByRole('link', { name: 'Findings' }).click();
      await expect(page.getByText('This assessment is finished, so its findings are locked.')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Confirm left Glute medius' })).toHaveCount(0);
    });
  });
}
