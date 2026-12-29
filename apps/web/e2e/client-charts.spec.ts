import { mkdirSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { addDays } from '@caltracker/shared';
import { deleteCoach, newCoachWithClient, signInAs, unique } from './assign-helpers';
import { seedLog, serviceClient } from './helpers';

// The coach's client charts as approved on 29 Dec 2026 (drawing-v1): Program Timeline, Weight & Reps Progression and
// Strength, at phone, iPad and desktop widths, Light and Dark. A fresh coach (in lb) with one made-up client.
// CLIENT_CHARTS_SHOTS=<folder> saves a picture of each card for the look check.

const admin = serviceClient();
const SHOTS = process.env.CLIENT_CHARTS_SHOTS;
const LB = 0.45359237;
const SIZES = [
  { name: 'phone', width: 390 },
  { name: 'ipad', width: 820 },
  { name: 'desktop', width: 1440 },
] as const;

let c: Awaited<ReturnType<typeof newCoachWithClient>>;
const press = `Dumbbell Bench Press ${unique()}`;
const curl = `Barbell Curl ${unique()}`;
const exerciseIds: string[] = [];

test.beforeAll(async () => {
  c = await newCoachWithClient(admin, 'Charts');
  const u = await admin.from('profiles').update({ units: 'lb' }).eq('id', c.coachId);
  if (u.error) throw u.error;
  for (const name of [press, curl]) {
    const ex = await admin.from('exercises').insert({ workspace_id: c.workspaceId, source: 'custom', name, tracking_type: 'weight_reps', equipment: 'barbell' }).select('id').single();
    if (ex.error) throw ex.error;
    exerciseIds.push(ex.data.id);
  }
  const today = new Date().toISOString().slice(0, 10);
  // A 12-week program in its 4th week: 3 weeks done.
  const start = addDays(today, -22);
  const a = await admin.from('program_assignments').insert({ workspace_id: c.workspaceId, client_id: c.clientId, program_name: 'Sample Program', weeks: 12, start_date: start });
  if (a.error) throw a.error;
  // seedLog's `blocks` sets are always 20 kg x 8, so this lift's sets are rewritten to the wanted weight and reps.
  const log = async (date: string, exercise: string, lb: number, reps: number) => {
    const id = await seedLog(admin, {
      workspaceId: c.workspaceId,
      clientId: c.clientId,
      name: 'Upper Body',
      startedAt: `${date}T06:00:00Z`,
      finishedAt: `${date}T07:00:00Z`,
      blocks: [{ exercises: [exercise] }],
    });
    const sets = await admin.from('log_sets').update({ actual_weight_kg: lb * LB, actual_reps: reps }).eq('log_id', id);
    if (sets.error) throw sets.error;
  };
  for (const [week, [lb, reps]] of [[80, 5], [80, 5], [75, 6]].entries()) await log(addDays(start, week * 7 + 1), press, lb!, reps!);
  // The latest curl day is not the best, so the notes show they follow the picked day.
  for (const [ago, lb, reps] of [[22, 60, 12], [11, 80, 5], [1, 70, 9]] as const) await log(addDays(today, -ago), curl, lb, reps);
});

test.afterAll(async () => {
  await deleteCoach(admin, c);
  for (const id of exerciseIds) await admin.from('exercises').delete().eq('id', id);
});

async function shot(card: Locator, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await card.screenshot({ path: `${SHOTS}/${name}.png` });
}

async function noSidewaysScroll(page: Page) {
  const [sw, w] = await page.evaluate(() => [document.scrollingElement!.scrollWidth, innerWidth]);
  const wide = await page.evaluate(() =>
    [...document.querySelectorAll('body *')]
      .filter((e) => e.getBoundingClientRect().right > innerWidth + 1)
      .slice(0, 12)
      .map((e) => `${e.tagName} ${e.getAttribute('class')} l=${Math.round(e.getBoundingClientRect().left)} w=${Math.round(e.getBoundingClientRect().width)} ${(e.textContent ?? '').slice(0, 40)}`),
  );
  expect(sw, wide.join('\n')).toBeLessThanOrEqual(w + 1);
}

/** The card (the nearest painted box) holding a heading. */
const cardOf = (page: Page, heading: string) => page.locator('[class*="card" i]').filter({ has: page.getByRole('heading', { name: heading, exact: true }) }).last();

for (const scheme of ['light', 'dark'] as const) {
  for (const size of SIZES) {
    test(`client charts at ${size.name}, ${scheme}`, async ({ page }) => {
      await page.setViewportSize({ width: size.width, height: 1100 });
      await signInAs(page, c.email);
      // The coach site's appearance is a cookie (Profile › Appearance), not the device's colour scheme.
      await page.context().addCookies([{ name: 'ct-theme', value: scheme, url: page.url() }]);

      await page.goto(`/clients/${c.clientId}/progression`);
      await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
      const weeks = page.getByRole('listitem').filter({ hasText: /^W\d+Week \d+/ });
      await expect(weeks).toHaveCount(12);
      // Rows of 6, not touching.
      const boxes = await Promise.all([0, 1, 5, 6].map(async (i) => (await weeks.nth(i).boundingBox())!));
      expect(boxes[2]!.y).toBeCloseTo(boxes[0]!.y, 0);
      expect(boxes[3]!.y).toBeGreaterThanOrEqual(boxes[0]!.y + boxes[0]!.height);
      expect(boxes[1]!.x - boxes[0]!.x).toBeGreaterThan(34);
      await shot(cardOf(page, 'Program Timeline'), `timeline-${size.name}-${scheme}`);

      await page.getByLabel('Exercise').selectOption({ label: press });
      await expect(page.getByTestId('progression-weight')).toContainText('W3: 75 lb');
      await expect(page.getByTestId('progression-reps')).toContainText('on the heaviest set');
      await expect(page.getByTestId('progression-reps')).toContainText('W3: 6 reps');
      await page.getByTestId('progression-plot').focus();
      await page.keyboard.press('Home');
      await expect(page.getByTestId('progression-weight')).toContainText('W1: 80 lb');
      await page.keyboard.press('End');
      await expect(page.getByRole('table')).toContainText('75');
      await page.getByTestId('progression-plot').blur();
      await noSidewaysScroll(page);
      await shot(cardOf(page, 'Weight & Reps Progression'), `progression-${size.name}-${scheme}`);

      await page.goto(`/clients/${c.clientId}/training`);
      await page.getByRole('combobox', { name: /^Exercise/ }).selectOption({ label: curl });
      await expect(page.getByTestId('chart-point')).toHaveCount(3);
      await expect(page.getByTestId('strength-heaviest')).toContainText('70 lb × 9');
      await expect(page.getByTestId('strength-heaviest')).toContainText('+10 lb since');
      await expect(page.getByTestId('strength-e1rm')).toContainText('dashed line');
      await expect(page.getByTestId('strength-e1rm')).toContainText('from 70 lb × 9');
      await expect(page.getByTestId('chart-line-secondary')).toHaveCount(1);
      await page.getByTestId('line-chart').focus();
      await page.keyboard.press('Home');
      await expect(page.getByTestId('strength-heaviest')).toContainText('60 lb × 12');
      await expect(page.getByTestId('strength-heaviest')).not.toContainText('since');
      await expect(page.getByTestId('strength-e1rm')).toContainText('from 60 lb × 12');
      await page.keyboard.press('End');
      await page.getByTestId('line-chart').blur();
      await noSidewaysScroll(page);
      await shot(cardOf(page, 'Strength'), `strength-${size.name}-${scheme}`);
    });
  }
}
