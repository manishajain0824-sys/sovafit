import { expect, test, type Locator, type Page } from '@playwright/test';
import { demoWorkspace } from './assign-helpers';
import { seedLoggerWorkout, serviceClient, signInAsCoach } from './helpers';

// Coach Luca's logger changes on the coach website (approved logger board, 2026-11-28): a visible "↓ Drop set" beside
// "+ Add set" with the line saying where the drop goes, ··· on every set row and swipe left to Delete (no "Are you
// sure?", an Undo toast instead), and supersets coded by colour + number in one grid. The demo coach logs in kg.
// LG_SHOTS=<dir> saves screenshots (LG_THEME=light|dark picks the theme).
const admin = serviceClient();
const unique = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;
const SHOTS = process.env.LG_SHOTS;
const THEME = process.env.LG_THEME;
const created: { workouts: string[]; users: string[] } = { workouts: [], users: [] };
let workspaceId: string;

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

async function shoot(page: Page, name: string, fullPage = false) {
  if (!SHOTS) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/lg-${name}${THEME ? `-${THEME}` : ''}.png`, fullPage });
}

/** Starts a session on the logger workout (Barbell Squat 3 × 5 @ 100 kg; a Deadlift + Romanian Deadlift superset; …). */
async function startSession(page: Page): Promise<string> {
  const email = `lg-client-${unique()}@example.com`;
  const u = await admin.auth.admin.createUser({ email, password: 'lg-password-123', email_confirm: true, user_metadata: { first_name: 'Maya', last_name: `Sample${unique()}` } });
  if (u.error) throw u.error;
  created.users.push(u.data.user.id);
  const m = await admin.from('workspace_members').insert({ workspace_id: workspaceId, user_id: u.data.user.id, role: 'client' });
  if (m.error) throw m.error;
  const today = await page.evaluate(() => new Intl.DateTimeFormat('en-CA').format(new Date()));
  const workoutId = await seedLoggerWorkout(admin, { workspaceId, clientId: u.data.user.id, scheduledOn: today, name: 'Thursday – Upper' });
  created.workouts.push(workoutId);
  await signInAsCoach(page);
  if (THEME) await page.context().addCookies([{ name: 'ct-theme', value: THEME, url: test.info().project.use.baseURL! }]);
  await page.goto(`/clients/${u.data.user.id}/log/${workoutId}`);
  await page.getByRole('button', { name: 'Start session' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Barbell Squat' })).toBeVisible();
  return workoutId;
}

/** The Barbell Squat sets as saved on the server: id, position, set type and whether ticked, in order. */
async function savedSquat(workoutId: string) {
  const log = await admin.from('workout_logs').select('id').eq('workout_id', workoutId).maybeSingle();
  if (!log.data) return [];
  const ex = await admin.from('log_exercises').select('id, position').eq('log_id', log.data.id).order('position').limit(1).single();
  if (ex.error) throw ex.error;
  const sets = await admin.from('log_sets').select('id, position, set_type, completed_at, actual_reps').eq('log_exercise_id', ex.data.id).order('position');
  return (sets.data ?? []).map((x) => ({ id: x.id, position: x.position, type: x.set_type, done: x.completed_at !== null, reps: x.actual_reps }));
}

const saved = (page: Page) => expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeVisible({ timeout: 15_000 });

const squat = (page: Page) => page.getByRole('region', { name: 'Barbell Squat' });
const rows = (page: Page) => squat(page).locator('tbody tr');
const rowLabels = (page: Page) => squat(page).locator('tbody th');
const dropButton = (page: Page) => page.getByRole('button', { name: '↓ Drop set' });
const hint = (page: Page) => page.getByTestId('drop-hint');

/** Opens a row's ··· menu. */
async function rowMenu(page: Page, name: string): Promise<Locator> {
  await page.getByRole('button', { name: `More for ${name}`, exact: true }).click();
  return page.getByRole('menu', { name: `More for ${name}`, exact: true });
}

test.describe('single exercise (desktop)', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('↓ Drop set: disabled until a tick, then after the last ticked set at 75% rounded down, reps focused; drops cascade', async ({ page }) => {
    await startSession(page);
    await expect(dropButton(page)).toHaveAttribute('aria-disabled', 'true');
    await expect(hint(page)).toHaveText('Tick a set first: the drop goes after it.');
    // Disabled stays focusable (aria-disabled); pressing it does nothing.
    await dropButton(page).click({ force: true });
    await expect(rows(page)).toHaveCount(3);

    await page.getByRole('button', { name: 'Done: Barbell Squat Set 2 of 3' }).click();
    await expect(hint(page)).toHaveText('Drop set goes after set 2, the last set you ticked.');
    await expect(dropButton(page)).not.toHaveAttribute('aria-disabled', 'true');
    await shoot(page, 'drop-ready-desktop');
    await dropButton(page).click();
    await expect(rowLabels(page)).toHaveText(['1', '2', 'D', '3']);
    const drop = rows(page).nth(2);
    // 75% of 100 kg = 75 kg, the same 5 reps, and the reps box has focus, ready to type.
    await expect(drop.locator('input').first()).toHaveValue('75');
    await expect(drop.locator('input').nth(1)).toHaveValue('5');
    await expect(drop.locator('input').nth(1)).toBeFocused();
    // The new drop isn't ticked yet: the next one would go after it, without calling it the last set ticked.
    await expect(hint(page)).toHaveText('Drop set goes after set 2 and its drop.');

    // Tick the drop and tap again: a second drop after it, 75 → 55 kg (56.25 rounded down to 2.5 kg).
    await drop.getByRole('button', { name: /^Done: / }).click();
    await dropButton(page).click();
    await expect(rowLabels(page)).toHaveText(['1', '2', 'D', 'D', '3']);
    await expect(rows(page).nth(3).locator('input').first()).toHaveValue('55');
    await shoot(page, 'drop-cascade-desktop');
  });

  test('··· Delete set goes at once with Undo (in place, numbers and tick back, also on the server); a set takes its drops; the last set stays', async ({ page }) => {
    const workoutId = await startSession(page);
    await page.getByLabel('REPS, Barbell Squat Set 2 of 3').fill('6');
    await page.getByRole('button', { name: 'Done: Barbell Squat Set 2 of 3' }).click();
    await saved(page);
    const before = await savedSquat(workoutId);
    expect(before.map((x) => [x.position, x.done, x.reps])).toEqual([
      [0, false, null],
      [1, true, 6],
      [2, false, null],
    ]);
    // One permanent live region, empty until a delete.
    const announcer = page.getByTestId('undo-announcer');
    await expect(announcer).toHaveAttribute('role', 'status');
    await expect(announcer).toHaveText('');

    const menu = await rowMenu(page, 'Barbell Squat Set 2 of 3');
    await expect(menu.getByRole('menuitem', { name: '↓ Add drop set after this' })).toBeVisible();
    await shoot(page, 'row-menu-desktop');
    await menu.getByRole('menuitem', { name: 'Delete set' }).click();
    // No "Are you sure?": the set goes, and the toast offers Undo.
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(rows(page)).toHaveCount(2);
    const toast = page.getByTestId('undo-toast');
    await expect(toast).toContainText('Set 2 deleted · 100 kg × 6');
    await expect(announcer).toContainText('Set 2 deleted · 100 kg × 6');
    // Focus moves to the next row's ··· (what was set 3), not lost to the page.
    await expect(page.getByRole('button', { name: 'More for Barbell Squat Set 2 of 2', exact: true })).toBeFocused();
    await saved(page);
    await expect.poll(async () => (await savedSquat(workoutId)).map((x) => x.id)).toEqual([before[0]!.id, before[2]!.id]);
    await shoot(page, 'undo-toast-desktop');

    await toast.getByRole('button', { name: 'Undo' }).click();
    await expect(toast).toHaveCount(0);
    await expect(rows(page)).toHaveCount(3);
    await expect(page.getByLabel('REPS, Barbell Squat Set 2 of 3')).toHaveValue('6');
    await expect(page.getByRole('button', { name: 'Done: Barbell Squat Set 2 of 3' })).toHaveAttribute('aria-pressed', 'true');
    // Focus lands on the restored row.
    await expect(page.getByRole('button', { name: 'More for Barbell Squat Set 2 of 3', exact: true })).toBeFocused();
    // On the server: the same set ids back in the same places, with the tick.
    await saved(page);
    await expect.poll(() => savedSquat(workoutId)).toEqual(before);
    // And after a reload.
    await page.reload();
    await expect(rows(page)).toHaveCount(3);
    await expect(page.getByLabel('REPS, Barbell Squat Set 2 of 3')).toHaveValue('6');
    await expect(page.getByRole('button', { name: 'Done: Barbell Squat Set 2 of 3' })).toHaveAttribute('aria-pressed', 'true');

    // A set with a drop: both go, and the toast says so.
    await (await rowMenu(page, 'Barbell Squat Set 2 of 3')).getByRole('menuitem', { name: '↓ Add drop set after this' }).click();
    await expect(rowLabels(page)).toHaveText(['1', '2', 'D', '3']);
    await (await rowMenu(page, 'Barbell Squat Set 2 of 3')).getByRole('menuitem', { name: 'Delete set' }).click();
    await expect(rowLabels(page)).toHaveText(['1', '2']);
    await expect(page.getByTestId('undo-toast')).toContainText('Set 2 and its drop set deleted');

    // Down to one set: Delete set is disabled, with the reason.
    await (await rowMenu(page, 'Barbell Squat Set 2 of 2')).getByRole('menuitem', { name: 'Delete set' }).click();
    await expect(rows(page)).toHaveCount(1);
    const last = await rowMenu(page, 'Barbell Squat Set 1 of 1');
    const del = last.getByRole('menuitem', { name: /Delete set/ });
    await expect(del).toHaveAttribute('aria-disabled', 'true');
    await expect(del).toContainText('An exercise keeps at least 1 set.');
    await del.click({ force: true });
    await expect(rows(page)).toHaveCount(1);
    await page.keyboard.press('Escape');
    await saved(page);
    await expect.poll(async () => (await savedSquat(workoutId)).length).toBe(1);
  });
});

test.describe('touch screen (iPad)', () => {
  test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true });

  test('swipe left on a row shows the red Delete set; the last set springs back', async ({ page }) => {
    await startSession(page);
    const row = rows(page).nth(2);
    const box = await row.boundingBox();
    if (!box) throw new Error('no row');
    const y = box.y + box.height / 2;
    const swipe = async (fromX: number, toX: number) => {
      await row.locator('th').dispatchEvent('pointerdown', { pointerType: 'touch', pointerId: 7, clientX: fromX, clientY: y, isPrimary: true });
      await row.locator('th').dispatchEvent('pointermove', { pointerType: 'touch', pointerId: 7, clientX: toX, clientY: y, isPrimary: true });
      await row.locator('th').dispatchEvent('pointerup', { pointerType: 'touch', pointerId: 7, clientX: toX, clientY: y, isPrimary: true });
    };
    await swipe(box.x + box.width - 40, box.x + box.width - 160);
    const del = row.getByRole('button', { name: 'Delete set: Barbell Squat Set 3 of 3' });
    await expect(del).toBeVisible();
    await shoot(page, 'swipe-ipad');
    await del.click();
    await expect(rows(page)).toHaveCount(2);
    await expect(page.getByTestId('undo-toast')).toContainText('Set 3 deleted');
  });
});

test.describe('superset: colour + number, one grid', () => {
  for (const s of [
    { size: 'iphone', viewport: { width: 390, height: 844 } },
    { size: 'ipad', viewport: { width: 820, height: 1180 } },
    { size: 'desktop', viewport: { width: 1280, height: 800 } },
  ] as const) {
    test(`numbers instead of letters, ↓ Drop set asks which exercise, rounds delete with Undo (${s.size})`, async ({ page }) => {
      test.slow();
      await page.setViewportSize(s.viewport);
      await startSession(page);
      await page.getByRole('button', { name: /^Exercises · 1 of 4/ }).click();
      await page.getByRole('dialog', { name: /^Exercises/ }).getByRole('button', { name: /Barbell Deadlift/ }).click();
      await expect(page.getByRole('heading', { level: 2, name: 'Superset · 3 rounds' })).toBeVisible();

      // Each exercise has its number (on its colour) in its card and over its columns; no A. / B. letters anywhere.
      await expect(page.getByRole('heading', { level: 3, name: '1 Barbell Deadlift' })).toBeVisible();
      await expect(page.getByRole('heading', { level: 3, name: '2 Dumbbell Romanian Deadlift' })).toBeVisible();
      const grid = page.getByRole('region', { name: 'Sets, round by round' });
      await expect(grid.getByRole('columnheader', { name: '1 Barbell Deadlift' })).toBeVisible();
      await expect(grid.getByRole('columnheader', { name: '2 Dumbbell Romanian Deadlift' })).toBeVisible();
      await expect(page.getByText(/\b[AB]\. (Barbell|Dumbbell)/)).toHaveCount(0);
      await expect(page.getByText(/\b[AB][12] /)).toHaveCount(0);
      // The colour is a token, never pink: blue for 1 and orange for 2.
      const tone = (n: number) => page.locator('h3 [data-tone]').nth(n).evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(await tone(0)).not.toBe(await tone(1));
      await expect(page.getByRole('button', { name: '+ Add round' })).toBeVisible();
      await expect(page.getByRole('button', { name: '+ Add set' })).toHaveCount(0);

      // Nothing ticked: the drop is disabled with its reason.
      await expect(dropButton(page)).toHaveAttribute('aria-disabled', 'true');
      await expect(hint(page)).toHaveText('Tick a set first: the drop goes after it.');
      // Tick round 1 (one ✓ per round): "Both exercises" is offered.
      await grid.getByRole('button', { name: 'Done: round 1' }).click();
      await expect(hint(page)).toHaveText('Drop set goes after round 1, the last round you ticked.');
      await dropButton(page).click();
      const picker = page.getByRole('dialog', { name: 'Drop set for which exercise?' });
      await expect(picker.getByRole('button', { name: /Barbell Deadlift/ })).toContainText('Drop to 52.5 kg × 8');
      await expect(picker.getByRole('button', { name: /Both exercises/ })).toBeVisible();
      await shoot(page, `drop-picker-${s.size}`);
      await picker.getByRole('button', { name: /Both exercises/ }).click();
      await expect(picker).toHaveCount(0);
      await expect(grid.locator('tbody th')).toHaveText(['1', 'D', '2', '3']);

      // Round 2's "Add drop set after this": nothing ticked there, so it is unavailable with the reason.
      const r2 = await rowMenu(page, 'round 2');
      await expect(r2.getByRole('menuitem', { name: /Add drop set after this/ })).toHaveAttribute('aria-disabled', 'true');
      // An unticked round goes at once, with Undo.
      await r2.getByRole('menuitem', { name: 'Delete round' }).click();
      await expect(page.getByRole('alertdialog')).toHaveCount(0);
      await expect(grid.locator('tbody th')).toHaveText(['1', 'D', '2']);
      await page.getByTestId('undo-toast').getByRole('button', { name: 'Undo' }).click();
      await expect(grid.locator('tbody th')).toHaveText(['1', 'D', '2', '3']);

      // A round with ticked sets still asks first.
      await (await rowMenu(page, 'round 1')).getByRole('menuitem', { name: 'Delete round' }).click();
      const ask = page.getByRole('alertdialog', { name: 'Delete round 1?' });
      await expect(ask).toBeVisible();
      await shoot(page, `delete-round-${s.size}`);
      await ask.getByRole('button', { name: 'Delete round 1' }).click();
      await expect(grid.locator('tbody th')).toHaveText(['1', '2']);
      await expect(page.getByTestId('undo-toast')).toContainText('Round 1 deleted');
      await shoot(page, `superset-${s.size}`, true);
    });
  }
});

test('the builder: a superset holds up to 4 exercises, and Reorder shows numbers, not letters', async ({ page }) => {
  await signInAsCoach(page);
  if (THEME) await page.context().addCookies([{ name: 'ct-theme', value: THEME, url: test.info().project.use.baseURL! }]);
  await page.goto('/workouts/new');
  await page.getByRole('button', { name: '+ Exercise', exact: true }).click();
  const picker = page.getByRole('dialog', { name: 'Add exercises' });
  const names = ['Pushups', 'Pullups', 'Barbell Squat', 'Barbell Deadlift', 'Dumbbell Bicep Curl'];
  for (const exercise of names) {
    await picker.getByLabel('Search exercises').fill(exercise);
    await picker.getByRole('option', { name: exercise, exact: true }).click();
  }
  await picker.getByRole('button', { name: 'Add 5 exercises' }).click();
  for (let i = 0; i < 3; i += 1) await page.getByRole('button', { name: `Superset ${names[i]} with ${names[i + 1]}` }).click();
  // The switch that would add the 5th is off and disabled, with the reason under it and as its tooltip.
  const fifth = page.getByRole('button', { name: `Superset ${names[3]} with ${names[4]}` });
  await expect(fifth).toHaveAttribute('aria-pressed', 'false');
  await expect(fifth).toHaveAttribute('aria-disabled', 'true');
  await expect(fifth).toHaveAttribute('title', 'Supersets hold up to 4 exercises');
  await expect(fifth).toHaveAccessibleDescription('Supersets hold up to 4 exercises');
  await fifth.click({ force: true });
  await expect(fifth).toHaveAttribute('aria-pressed', 'false');
  await fifth.scrollIntoViewIfNeeded();
  await shoot(page, 'builder-limit-desktop');

  // Reorder: the superset's exercises read 1–4 on their colours, the next exercise is step 2.
  await page.getByRole('button', { name: 'Reorder', exact: true }).click();
  const reorder = page.getByRole('dialog', { name: /Reorder/ });
  await expect(reorder.locator('[data-tone]')).toHaveText(['1', '2', '3', '4']);
  await expect(reorder).not.toContainText('A1');
  await shoot(page, 'reorder-desktop');
});

test('on a phone the superset grid scrolls sideways in its own box (rows do not swipe there)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await startSession(page);
  await page.getByRole('button', { name: /^Exercises · 1 of 4/ }).click();
  await page.getByRole('dialog', { name: /^Exercises/ }).getByRole('button', { name: /Barbell Deadlift/ }).click();
  const grid = page.getByRole('region', { name: 'Sets, round by round' });
  const wrap = grid.locator('table').locator('..');
  await expect(wrap).toHaveAttribute('data-overflow', '');
  // A sideways finger belongs to the grid, not to a row swipe.
  expect(await grid.locator('tbody tr').first().evaluate((tr) => getComputedStyle(tr).touchAction)).toBe('auto');
  await grid.locator('tbody tr').first().scrollIntoViewIfNeeded();
  const box = await grid.locator('tbody tr').first().boundingBox();
  if (!box) throw new Error('no grid');
  await page.mouse.move(box.x + 60, box.y + box.height / 2);
  await page.mouse.wheel(200, 0);
  await expect.poll(() => wrap.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  // ✓ and ··· stay in view while the boxes scroll.
  await expect(grid.getByRole('button', { name: 'Done: round 1' })).toBeInViewport();
});
