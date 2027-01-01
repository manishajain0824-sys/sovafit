import { expect, test, type Page } from '@playwright/test';
import { serviceClient, signInAsCoach } from './helpers';

// N3 coach web: the weekly plan editor on the client's Nutrition tab (create, edit, the level, going under the recommended lowest). Each test seeds
// its own client with a daily calories of 1,500 kcal (150 P / 150 C / 45 F), so Zigzag extras can push lower days under the recommended lowest (1,200).
const admin = serviceClient();
const unique = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;
const created: string[] = [];
let workspaceId: string;

test.beforeAll(async () => {
  const ws = await admin.from('workspaces').select('id').eq('name', 'Demo Coaching').single();
  if (ws.error) throw ws.error;
  workspaceId = ws.data.id;
});

test.afterAll(async () => {
  for (const id of created) await admin.auth.admin.deleteUser(id);
});

async function newClient(): Promise<string> {
  const u = await admin.auth.admin.createUser({
    email: `weekplan-${unique()}@example.com`,
    password: 'client-password-123',
    email_confirm: true,
    user_metadata: { first_name: 'Wen', last_name: `Plan${unique()}` },
  });
  if (u.error) throw u.error;
  created.push(u.data.user.id);
  const m = await admin.from('workspace_members').insert({ workspace_id: workspaceId, user_id: u.data.user.id, role: 'client' });
  if (m.error) throw m.error;
  const t = await admin.from('nutrition_targets').insert({ workspace_id: workspaceId, client_id: u.data.user.id, calories: 1500, protein_g: 150, carbs_g: 150, fat_g: 45 });
  if (t.error) throw t.error;
  return u.data.user.id;
}

/** The three gram boxes sit behind "Type exact numbers". */
async function editGrams(page: Page) {
  await page.getByRole('button', { name: 'Type exact numbers' }).click();
}

async function shot(page: Page, name: string) {
  const dir = process.env.N3_SHOTS_DIR;
  if (!dir) return;
  const sizes = { computer: { width: 1440, height: 1000 }, ipad: { width: 820, height: 1180 }, phone: { width: 390, height: 844 } };
  for (const [size, viewport] of Object.entries(sizes)) {
    await page.setViewportSize(viewport);
    for (const scheme of ['light', 'dark'] as const) {
      await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), scheme);
      await page.locator('[data-level-card]').screenshot({ path: `${dir}/${name}-${size}-${scheme}.png` });
    }
  }
  await page.setViewportSize(sizes.computer);
}

async function open(page: Page, clientId: string) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signInAsCoach(page);
  await page.goto(`/clients/${clientId}/nutrition`);
  await expect(page.getByRole('heading', { name: 'Weekly plan' })).toBeVisible();
}

test('create a Zigzag plan: preview tiles, week total, save, then it is in the plan history', async ({ page }) => {
  const id = await newClient();
  await open(page, id);
  await page.getByRole('radio', { name: 'Zigzag' }).click();
  const group = page.getByRole('group', { name: 'Higher days' });
  await expect(group.getByRole('checkbox', { checked: true })).toHaveCount(2);
  await editGrams(page);
  await page.getByLabel('Carbs extra (g)').fill('20');
  await page.getByLabel('Fat extra (g)').fill('5');
  const tiles = page.locator('[data-week-preview] [data-day-kind]');
  await expect(tiles).toHaveCount(7);
  await expect(page.locator('[data-week-preview] [data-day-kind="higher"]')).toHaveCount(2);
  await expect(page.locator('[data-floor-note]')).toContainText('met on all 7 days');
  await expect(page.getByText('= 7 x the daily calories')).toBeVisible();
  await page.getByRole('button', { name: 'Save plan' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible();
  const row = await admin.from('nutrition_week_plans').select('pattern, high_days, extra_carbs_g, extra_fat_g').eq('client_id', id).single();
  expect(row.data).toMatchObject({ pattern: 'zigzag', high_days: [6, 7], extra_carbs_g: 20, extra_fat_g: 5 });
  await expect(page.getByRole('heading', { name: 'Plan history' })).toBeVisible();
  await expect(page.getByText('Zigzag: Sat, Sun higher, +20 g carbs, +5 g fat')).toBeVisible();
});

test('edit a saved plan: change the higher days and save again', async ({ page }) => {
  const id = await newClient();
  await open(page, id);
  await page.getByRole('radio', { name: 'Zigzag' }).click();
  await editGrams(page);
  await page.getByLabel('Carbs extra (g)').fill('20');
  await page.getByRole('button', { name: 'Save plan' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible();
  await page.reload();
  const group = page.getByRole('group', { name: 'Higher days' });
  await expect(group.getByRole('checkbox', { name: /^Saturday, higher/ })).toBeVisible();
  await group.getByRole('checkbox', { name: /^Fri/ }).click();
  await group.getByRole('checkbox', { name: /^Sun/ }).click();
  await page.getByRole('button', { name: 'Save plan' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible();
  const row = await admin.from('nutrition_week_plans').select('high_days').eq('client_id', id).single();
  expect(row.data?.high_days).toEqual([5, 6]);
});

test('the level: slider, arrow keys, -10/+10 and dragging move the day numbers, and the week total stays', async ({ page }) => {
  const id = await newClient();
  await open(page, id);
  await page.getByRole('radio', { name: 'Zigzag' }).click();
  const slider = page.getByRole('slider', { name: 'Kcal on higher days' });
  const valueNow = async () => Number(await slider.getAttribute('aria-valuenow'));
  const start = await valueNow();
  await page.getByRole('button', { name: '+10 kcal' }).click();
  const up = await valueNow();
  expect(up - start).toBeGreaterThanOrEqual(6);
  expect(up - start).toBeLessThanOrEqual(14);
  await slider.press('ArrowDown');
  expect(await valueNow()).toBeLessThan(up);

  const box = (await slider.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y - 40, { steps: 5 });
  await page.mouse.up();
  expect(await valueNow()).toBeGreaterThan(up);
  await expect(slider).toHaveAttribute('aria-valuetext', /kcal on higher days, [\d,]+ above the daily calories$/);
  await expect(page.getByText('= 7 x the daily calories')).toBeVisible();
  await shot(page, 'high');

  await page.getByRole('radio', { name: /^Lower days/ }).click();
  await expect(page.getByRole('slider', { name: 'Kcal on lower days' })).toBeVisible();
});

test('under the recommended lowest: a warning, never a block; Set to 1,200; Save keeps the real numbers', async ({ page }) => {
  const id = await newClient();
  await open(page, id);
  await page.getByRole('radio', { name: 'Zigzag' }).click();
  await page.getByRole('group', { name: 'Higher days' }).getByRole('checkbox', { name: /^Fri/ }).click();
  await editGrams(page);
  await page.getByLabel('Carbs extra (g)').fill('120');
  await page.getByLabel('Fat extra (g)').fill('40');
  const warning = page.locator('[data-under-minimum]');
  await expect(warning).toContainText('recommended lowest (1,200, from the calculator)');
  await expect(warning).toContainText('You can still save it.');
  await expect(page.locator('[data-week-preview]').getByText('Under lowest').first()).toBeVisible();
  await page.getByRole('radio', { name: /^Lower days/ }).click();
  await shot(page, 'under');
  const save = page.getByRole('button', { name: 'Save plan' });
  await expect(save).not.toHaveAttribute('aria-disabled', 'true');
  await page.getByRole('button', { name: 'Set to 1,200' }).click();
  await expect(warning).toHaveCount(0);
  await expect(page.getByRole('slider')).toHaveAttribute('aria-valuenow', '1200');

  await page.getByLabel('Carbs extra (g)').fill('120');
  await page.getByLabel('Fat extra (g)').fill('40');
  await save.click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible();
  const row = await admin.from('nutrition_week_plans').select('extra_carbs_g, extra_fat_g').eq('client_id', id).single();
  expect(row.data).toMatchObject({ extra_carbs_g: 120, extra_fat_g: 40 });
});

// The level once jumped by hundreds of kcal at the recommended lowest: the "under" tag moved the chart under the finger.
for (const [size, viewport] of Object.entries({ phone: { width: 390, height: 844 }, ipad: { width: 820, height: 1180 } })) {
  for (const group of ['low', 'high'] as const) {
    test(`dragging ${group}er days slowly across the lowest and the daily calories never jumps, and the chart stays put (${size})`, async ({ page }) => {
      test.setTimeout(120_000);
      const id = await newClient();
      await open(page, id);
      await page.setViewportSize(viewport);
      await page.getByRole('radio', { name: 'Zigzag' }).click();
      await page.getByRole('radio', { name: group === 'low' ? /^Lower days/ : /^Higher days/ }).click();
      const slider = page.getByRole('slider', { name: `Kcal on ${group}er days` });
      const bars = page.locator('[data-level-bars]');
      await expect(slider).toHaveCSS('touch-action', 'none');
      await bars.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      let top = (await bars.boundingBox())!.y;
      const value = async () => Number(await slider.getAttribute('aria-valuenow'));
      const under = page.locator('[data-group="low"]').getByText(/under lowest/);

      const box = (await slider.boundingBox())!;
      const x = box.x + box.width / 2;
      // Not the middle of the handle: taking it anywhere must not move the number.
      let y = Math.round(box.y + box.height / 2) + 12;
      const first = await value();
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 3, y);
      expect(await value()).toBe(first);

      /** One pixel at a time until `done`; every step goes the same way, by a little, and the chart does not move. */
      const slide = async (dir: 1 | -1, done: (kcal: number) => boolean | Promise<boolean>) => {
        let last = await value();
        for (let i = 0; i < 260; i++) {
          if (await done(last)) return last;
          y += dir;
          await page.mouse.move(x, y);
          const now = await value();
          expect((last - now) * dir).toBeGreaterThanOrEqual(0);
          expect(Math.abs(last - now)).toBeLessThan(40);
          expect((await bars.boundingBox())!.y).toBeCloseTo(top, 1);
          last = now;
        }
        throw new Error('the level never got there');
      };
      const away = group === 'low' ? 1 : -1;
      const back = group === 'low' ? -1 : 1;
      const isUnder = async () => (await under.count()) > 0;
      const letGo = async (name: string) => {
        const kcal = await value();
        await page.mouse.up();
        await page.waitForTimeout(150);
        expect(await value()).toBe(kcal);
        const dir = process.env.N3_SHOTS_DIR;
        if (dir) {
          // Tall enough that the page's fixed bars are not over the card.
          await page.setViewportSize({ width: viewport.width, height: 1800 });
          for (const scheme of ['light', 'dark'] as const) {
            await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), scheme);
            await page.locator('[data-level-card]').screenshot({ path: `${dir}/${name}-${group}-${size}-${scheme}.png` });
          }
          await page.setViewportSize(viewport);
          await bars.evaluate((el) => el.scrollIntoView({ block: 'center' }));
          top = (await bars.boundingBox())!.y;
        }
        const at = (await slider.boundingBox())!;
        y = Math.round(at.y + at.height / 2);
        await page.mouse.move(x, y);
        await page.mouse.down();
      };

      await slide(away, isUnder);
      await letGo('just-under');
      await slide(back, async () => !(await isUnder()));
      await letGo('just-above');
      // All the way to the end, where the grams are longest, then back.
      const end = Number(await slider.getAttribute(group === 'low' ? 'aria-valuemin' : 'aria-valuemax'));
      await slide(away, (kcal) => kcal === end);
      // Through the daily calories, where "add some extra" shows, and away again.
      await slide(back, (kcal) => kcal === 1500);
      await expect(page.getByText('Add some extra to at least one macro.')).toBeVisible();
      await slide(away, (kcal) => Math.abs(kcal - 1500) > 60);
      await page.mouse.up();
    });
  }
}

// The daily calories on the same page: moved with the level or typed, saved together with the week plan (20261231200000).
/** 1,550 kcal, recommended lowest 1,333; a scan (60 kg, 1,475 kcal resting) puts the recommended highest at 2,101. */
async function dailyClient(): Promise<string> {
  const id = await newClient();
  const t = await admin.from('nutrition_targets').update({ calories: 1550, protein_g: 155, carbs_g: 138, fat_g: 42, min_calories: 1333 }).eq('client_id', id);
  if (t.error) throw t.error;
  const day = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const m = await admin.from('body_measurements').insert({ workspace_id: workspaceId, client_id: id, measured_on: day, source: 'coach' }).select('id').single();
  if (m.error) throw m.error;
  const v = await admin.from('body_measurement_values').insert([
    { measurement_id: m.data.id, metric_key: 'weight_kg', value: 60 },
    { measurement_id: m.data.id, metric_key: 'bmr_kcal', value: 1475 },
  ]);
  if (v.error) throw v.error;
  return id;
}
const goalsOf = async (id: string) => {
  const r = await admin.from('nutrition_targets').select('calories, protein_g, carbs_g, fat_g').eq('client_id', id);
  if (r.error) throw r.error;
  return r.data;
};
const dailyLevel = (page: Page) => page.getByRole('slider', { name: 'Daily calories' });

/** With DAILY_SHOTS_DIR: the weekly plan at every size, Light and Dark, and with the largest text. */
async function look(page: Page, name: string) {
  const dir = process.env.DAILY_SHOTS_DIR;
  if (!dir) return;
  const before = page.viewportSize()!;
  // Tall enough that the page's fixed bars are not over the plan.
  const sizes = { computer: { width: 1440, height: 2600 }, ipad: { width: 820, height: 3400 }, phone: { width: 390, height: 4600 } };
  for (const big of name === 'too-low' || name === 'normal' ? [false, true] : [false]) {
    for (const [size, viewport] of Object.entries(sizes)) {
      // Largest text: the browser's page zoom at 150% leaves two thirds of the width.
      await page.setViewportSize(big ? { width: Math.round(viewport.width / 1.5), height: viewport.height + 1200 } : viewport);
      for (const scheme of ['light', 'dark'] as const) {
        await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), scheme);
        await page.waitForTimeout(200);
        await page.locator('[data-week-plan]').screenshot({ path: `${dir}/${name}-${size}${big ? '-largest-text' : ''}-${scheme}.png` });
      }
    }
  }
  await page.setViewportSize(before);
}

test('daily calories: the whole week moves, alerts on both sides never block, and Save writes the goal and the plan', async ({ page }) => {
  test.setTimeout(180_000);
  const id = await dailyClient();
  await open(page, id);
  await page.getByRole('radio', { name: 'Zigzag' }).click();
  const panel = page.locator('[data-daily-calories]');
  await expect(panel).toContainText('Recommended range for Wen: 1,333 to 2,101 kcal');
  await page.getByRole('radio', { name: /^Daily calories/ }).click();
  const level = dailyLevel(page);
  const higher = page.locator('[data-group="high"]');
  const gap = async () => Number((await higher.innerText()).match(/([\d,]+)\s*kcal/)![1]!.replace(',', '')) - Number(await level.getAttribute('aria-valuenow'));
  const gapBefore = await gap();
  for (let i = 0; i < 10; i++) await page.getByRole('button', { name: '+10 kcal' }).click();
  await expect(level).toHaveAttribute('aria-valuenow', '1650');
  await expect(panel).toContainText('1,5501,650 kcal · P 155 · C 153 · F 47 g');
  expect(await gap()).toBe(gapBefore);
  await expect(page.getByText('= 7 x the daily calories')).toBeVisible();
  await expect(page.locator('[data-under-minimum], [data-over-highest]')).toHaveCount(0);
  await look(page, 'normal');

  await editGrams(page);
  await look(page, 'exact-numbers');
  await page.getByLabel('Calories (kcal)').fill('2250');
  await expect(page.locator('[data-over-highest]')).toContainText('Daily calories are 149 kcal over Wen’s recommended highest (2,101).');
  await page.getByRole('button', { name: 'Type exact numbers' }).click();
  await look(page, 'too-high');
  await editGrams(page);
  await page.getByLabel('Calories (kcal)').fill('1248');
  const low = page.locator('[data-under-minimum]');
  await expect(low).toContainText('Daily calories are 85 kcal under Wen’s recommended lowest (1,333, from the calculator).');
  await page.getByRole('button', { name: 'Type exact numbers' }).click();
  // On a phone nothing runs out of the choices or the card.
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.locator('[data-level-card] [data-group]').evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth).length)).toBe(0);
  await expect(page.locator('[data-bar]').first()).toHaveCSS('border-radius', '6px 6px 3px 3px');
  // Large text on a phone (150% zoom): one-letter days with their full name for screen readers, and the pill ends before the level.
  await page.setViewportSize({ width: 260, height: 844 });
  await expect(page.locator('[data-level-bars]').getByText('1,578').first()).toBeHidden();
  await expect(page.locator('[data-level-card] [data-day-rest]').first()).toBeHidden();
  await expect(page.locator('[data-bar]').first()).toHaveCSS('border-radius', '2px');
  await expect(page.getByRole('checkbox', { name: 'Saturday, higher day' })).toBeVisible();
  const pill = (await page.locator('[data-pill-words]').locator('..').boundingBox())!;
  expect(pill.x + pill.width).toBeLessThan((await level.boundingBox())!.x);
  await page.setViewportSize({ width: 1280, height: 720 });
  await look(page, 'too-low');
  const save = page.getByRole('button', { name: 'Save plan' });
  await expect(save).not.toHaveAttribute('aria-disabled', 'true');
  await page.getByRole('button', { name: 'Set to 1,333' }).click();
  await expect(level).toHaveAttribute('aria-valuenow', '1333');

  // Cancel puts both back, and nothing was written yet.
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(panel).toContainText('1,550 kcal · P 155 · C 138 · F 42 g');
  expect(await goalsOf(id)).toEqual([{ calories: 1550, protein_g: 155, carbs_g: 138, fat_g: 42 }]);

  await page.getByRole('radio', { name: 'Zigzag' }).click();
  await level.press('PageUp');
  await save.click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible();
  // The new numbers are now the saved ones: the change is 0 and there is nothing left to save.
  await expect(level).toHaveAttribute('aria-valuetext', '1,650 kcal daily calories, same as the saved number');
  await expect(save).toHaveAttribute('aria-disabled', 'true');
  await look(page, 'after-save');
  const goals = await goalsOf(id);
  expect(goals).toHaveLength(1);
  expect(goals[0]).toEqual({ calories: 1650, protein_g: 155, carbs_g: 153, fat_g: 47 });
  const plans = await admin.from('nutrition_week_plans').select('pattern').eq('client_id', id);
  expect(plans.data).toEqual([{ pattern: 'zigzag' }]);
  const history = async () => (await admin.from('nutrition_goal_changes').select('id').eq('client_id', id)).data?.length ?? 0;
  const past = await history();
  expect(past).toBeGreaterThan(0);

  // Only the plan changes: no new goal.
  await page.getByRole('radio', { name: /^Higher days/ }).click();
  await page.getByRole('button', { name: '+10 kcal' }).click();
  await save.click();
  await expect(save).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible();
  expect(await history()).toBe(past);
});

test('daily calories in Linear: only this choice, no higher days, and the plan stays Linear', async ({ page }) => {
  test.setTimeout(120_000);
  const id = await dailyClient();
  await open(page, id);
  const card = page.locator('[data-level-card]');
  await expect(card.getByRole('radio')).toHaveCount(1);
  await expect(card.getByRole('checkbox')).toHaveCount(0);
  await dailyLevel(page).press('PageUp');
  await expect(page.locator('[data-daily-calories]')).toContainText('Every day uses the daily calories.');
  // Phone: seven equal numbers would run together, so only the pill says it.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('[data-level-bars]').getByText('1,650').first()).toBeHidden();
  // Almost square bars, with the pill just above them.
  const bar = page.locator('[data-bar]').first();
  await expect(bar).toHaveCSS('border-radius', '6px 6px 3px 3px');
  const linearPill = (await page.locator('[data-pill-words]').locator('..').boundingBox())!;
  expect(linearPill.y + linearPill.height).toBeLessThan((await bar.boundingBox())!.y);
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(bar).toHaveCSS('border-radius', '12px 12px 8px 8px');
  await expect(page.locator('[data-level-bars]').getByText('1,650').first()).toBeVisible();
  await look(page, 'linear');
  await page.getByRole('button', { name: 'Save plan' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible();
  expect((await goalsOf(id))[0]?.calories).toBe(1650);
  expect((await admin.from('nutrition_week_plans').select('pattern').eq('client_id', id)).data).toEqual([{ pattern: 'linear' }]);
});

test('a save that fails changes neither, says so, and keeps what was typed', async ({ page }) => {
  test.setTimeout(120_000);
  const id = await dailyClient();
  await open(page, id);
  await page.getByRole('radio', { name: 'Zigzag' }).click();
  await page.getByRole('radio', { name: /^Daily calories/ }).click();
  await dailyLevel(page).press('PageUp');
  // The client leaves while the page is open, so the database refuses the save.
  const gone = await admin.from('workspace_members').delete().eq('workspace_id', workspaceId).eq('user_id', id);
  if (gone.error) throw gone.error;
  await page.getByRole('button', { name: 'Save plan' }).click();
  await expect(page.getByText("This client was removed, so their plan can't be changed.")).toBeVisible();
  await expect(page.getByText('The daily calories and the weekly plan are both as they were.')).toBeVisible();
  await expect(dailyLevel(page)).toHaveAttribute('aria-valuenow', '1650');
  await look(page, 'failed-save');
  expect((await goalsOf(id)).every((g) => g.calories === 1550)).toBe(true);
  expect((await admin.from('nutrition_week_plans').select('pattern').eq('client_id', id)).data).toEqual([]);
});

for (const [size, viewport] of Object.entries({ phone: { width: 390, height: 844 }, ipad: { width: 820, height: 1180 } })) {
  test(`dragging the daily calories across both limits never jumps, and the chart stays put (${size})`, async ({ page }) => {
    test.setTimeout(180_000);
    const id = await dailyClient();
    await open(page, id);
    await page.setViewportSize(viewport);
    await page.getByRole('radio', { name: 'Zigzag' }).click();
    await page.getByRole('radio', { name: /^Daily calories/ }).click();
    const level = dailyLevel(page);
    const bars = page.locator('[data-level-bars]');
    await bars.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const top = (await bars.boundingBox())!.y;
    const value = async () => Number(await level.getAttribute('aria-valuenow'));
    const ends = [Number(await level.getAttribute('aria-valuemin')), Number(await level.getAttribute('aria-valuemax'))] as const;
    const box = (await level.boundingBox())!;
    const x = box.x + box.width / 2;
    let y = Math.round(box.y + box.height / 2) + 12;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 3, y);
    expect(await value()).toBe(1550);
    const seen = { low: false, high: false };
    for (const [dir, end] of [[1, ends[0]], [-1, ends[1]]] as const) {
      let last = await value();
      for (let i = 0; i < 400 && last !== end; i++) {
        y += dir;
        await page.mouse.move(x, y);
        const now = await value();
        expect((last - now) * dir).toBeGreaterThanOrEqual(0);
        expect(Math.abs(last - now)).toBeLessThan(40);
        expect((await bars.boundingBox())!.y).toBeCloseTo(top, 1);
        if (now < 1333) seen.low ||= (await page.locator('[data-under-minimum]').count()) === 1;
        if (now > 2101) seen.high ||= (await page.locator('[data-over-highest]').count()) === 1;
        last = now;
      }
      expect(last).toBe(end);
    }
    await page.mouse.up();
    expect(seen).toEqual({ low: true, high: true });
    expect(await value()).toBe(ends[1]);
  });
}

test('phone: with wider letters nothing runs out of the choices and the chart stays put', async ({ page }) => {
  test.setTimeout(120_000);
  const id = await dailyClient();
  await open(page, id);
  await page.getByRole('radio', { name: 'Zigzag' }).click();
  await page.getByRole('radio', { name: /^Daily calories/ }).click();
  const level = dailyLevel(page);
  const wrong: string[] = [];
  // Fonts draw a little wider on some systems (Linux), so try the widths around the point where a row wraps.
  for (const width of [390, 360, 260]) {
    await page.setViewportSize({ width, height: 844 });
    for (const spacing of [0, 0.005, 0.01, 0.015, 0.02, 0.025, 0.03, 0.035, 0.04, 0.05, 0.06]) {
      await page.addStyleTag({ content: `[data-daily-calories] *, [data-level-card] * { letter-spacing: ${spacing || 'normal'}${spacing ? 'em' : ''} !important; }` });
      const tops = new Set<number>();
      // From the least to the most, so both tags come and go.
      for (const key of ['Home', 'PageUp', 'PageUp', 'PageUp', 'PageUp', 'PageUp', 'PageUp', 'PageUp', 'PageUp', 'PageUp', 'PageUp', 'PageUp', 'PageUp', 'End']) {
        await level.press(key);
        const now = await page.locator('[data-level-card]').evaluate((card) => ({
          top: Math.round((card.querySelector('[data-level-bars]')!.getBoundingClientRect().top + window.scrollY) * 10) / 10,
          tallest: Math.max(...[...card.querySelectorAll('[data-group] [data-under-row]')].map((el) => el.getBoundingClientRect().height)),
          out: [...card.querySelectorAll('[data-group]')].filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.getAttribute('data-group')),
        }));
        tops.add(now.top);
        if (width === 390 && spacing <= 0.02 && now.tallest > 24) wrong.push(`${spacing}em: a tag takes two lines`);
        if (now.out.length) wrong.push(`${width}px ${spacing}em ${await level.getAttribute('aria-valuenow')}: ${now.out.join(', ')} runs out`);
      }
      if (tops.size > 1) wrong.push(`${width}px ${spacing}em: the chart moved (${[...tops].join(', ')})`);
    }
  }
  expect(wrong).toEqual([]);
});

test('Training / rest: a rest day under the recommended lowest warns and still saves', async ({ page }) => {
  const id = await newClient();
  await open(page, id);
  await page.getByRole('radio', { name: 'Training / rest' }).click();
  await page.getByLabel('Carbs (g)').nth(1).fill('10');
  await expect(page.locator('[data-under-minimum]')).toContainText('recommended lowest of 1,200');
  await page.getByRole('button', { name: 'Save plan' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible();
});

test('Training / rest with the daily calories at the recommended lowest: history shows real kcal', async ({ page }) => {
  const id = await newClient();
  const t = await admin.from('nutrition_targets').update({ calories: 1200, protein_g: 100, carbs_g: 120, fat_g: 30 }).eq('client_id', id);
  if (t.error) throw t.error;
  await open(page, id);
  await page.getByRole('radio', { name: 'Training / rest' }).click();
  await page.getByLabel('Carbs (g)').nth(1).fill('100');
  await expect(page.locator('[data-under-minimum]')).toBeVisible();
  await page.getByRole('button', { name: 'Save plan' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Plan history' })).toBeVisible();
  await expect(page.getByText(/^Training \/ rest: training [\d,]+ kcal, rest [\d,]+ kcal$/)).toBeVisible();
  const dir = process.env.N3_SHOTS_DIR;
  if (dir) {
    for (const scheme of ['light', 'dark'] as const) {
      await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), scheme);
      await page.getByRole('heading', { name: 'Plan history' }).scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${dir}/plan-history-${scheme}.png`, fullPage: true });
    }
  }
});

// E5: "Workout days" and "I pick each week" save through the same RPC (mode + dates as their own params).
test('I pick each week: choose a higher day in a later week, save, and the mode and date are stored', async ({ page }) => {
  const id = await newClient();
  await open(page, id);
  await page.getByRole('radio', { name: 'Zigzag' }).click();
  await page.getByRole('radio', { name: 'I pick each week' }).click();
  await page.getByLabel('Week to pick higher days for').selectOption({ index: 1 });
  const days = page.getByRole('group', { name: 'Higher days in the chosen week' });
  await days.getByRole('checkbox').nth(2).click();
  await expect(days.getByRole('checkbox', { checked: true })).toHaveCount(1);
  await expect(page.locator('[data-next-week-preview] [data-day-kind="higher"]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Save plan' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible();
  const row = await admin.from('nutrition_week_plans').select('pattern, high_days_from, manual_high_dates').eq('client_id', id).single();
  expect(row.data?.high_days_from).toBe('manual');
  expect(row.data?.manual_high_dates).toHaveLength(1);
});

test('Workout days saves as scheduled', async ({ page }) => {
  const id = await newClient();
  await open(page, id);
  await page.getByRole('radio', { name: 'Zigzag' }).click();
  await page.getByRole('radio', { name: 'Workout days' }).click();
  await page.getByRole('button', { name: 'Save plan' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible();
  const row = await admin.from('nutrition_week_plans').select('high_days_from, manual_high_dates').eq('client_id', id).single();
  expect(row.data).toMatchObject({ high_days_from: 'scheduled', manual_high_dates: [] });
});

// Energy loop E4: the Energy card sits above the weekly plan. A client with a goal but no weigh-in or scan has no resting
// energy yet; the coach can still save the base factor (the one write), and it is still there after a reload.
test('Energy card: estimate label, no resting energy without data, base factor saves and sticks', async ({ page }) => {
  const id = await newClient();
  await open(page, id);
  const card = page.getByTestId('energy-card');
  await expect(card.getByRole('heading', { name: 'Energy' })).toBeVisible();
  await expect(card).toContainText('Estimated, about ±30%');
  await expect(card.getByTestId('energy-source')).toContainText('No resting energy yet');
  await expect(card.getByRole('link', { name: 'Calculator' })).toBeVisible();
  await expect(card.getByRole('link', { name: 'Week plan' })).toHaveAttribute('href', '#week-plan');
  await card.getByLabel('Base factor', { exact: true }).fill('1.35');
  await card.getByRole('button', { name: 'Save' }).click();
  await expect(card.getByRole('button', { name: 'Use 1.20' })).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('energy-card').getByLabel('Base factor', { exact: true })).toHaveValue('1.35');
  await page.getByTestId('energy-card').getByLabel('Base factor', { exact: true }).fill('2');
  await expect(page.getByTestId('energy-card').getByRole('button', { name: 'Save' })).toBeDisabled();
});
