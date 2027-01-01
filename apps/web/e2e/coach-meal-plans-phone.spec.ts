import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { signInAsCoach } from './helpers';

// The meal plan builder against Version 24 (look B). Phone width 390: one day per screen with a Mon to Sun
// strip that shows each day's target, the week pills and Daily calories on the page, the "Add to ..." panel under the day, and one row of actions at
// the end of the page (no stuck bar over the day total). Wider: the full week grid with the panel beside it, and no
// sideways scroll on a tablet. MEAL_PLAN_SHOTS=<folder> also saves Light and Dark screenshots at each width.
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

const shots = process.env.MEAL_PLAN_SHOTS;

async function shoot(page: Page, name: string, width = 390) {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  for (const theme of ['dark', 'light'] as const) {
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
    await page.screenshot({ path: join(shots, `${name}-${width}-${theme}.png`) });
    await page.screenshot({ path: join(shots, `${name}-${width}-${theme}-full.png`), fullPage: true });
  }
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
}

const box = async (l: Locator) => {
  const b = await l.boundingBox();
  if (!b) throw new Error('not on screen');
  return b;
};

/**
 * Owner rule for this screen (MJ, 19 Dec): the mockup look stays, but no visible text under 12 px and no control
 * under 44 px, on a phone and on a desktop. Text is checked as rendered (computed font size of every visible text node
 * and field); a control is a button, tab, link, select, text field or the label row of a tick box.
 */
async function auditSizes(page: Page, where: string) {
  const bad = await page.evaluate(() => {
    const root = document.querySelector('[class*="page"]') ?? document.body;
    const out: string[] = [];
    const seen = (el: Element) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return r.width > 2 && r.height > 2 && cs.visibility !== 'hidden' && cs.display !== 'none' && cs.opacity !== '0';
    };
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!el || !n.textContent?.trim() || !seen(el)) continue;
      const fs = parseFloat(getComputedStyle(el).fontSize);
      if (fs < 12) out.push(`text ${fs}px "${n.textContent.trim().slice(0, 30)}"`);
    }
    for (const el of root.querySelectorAll('input, select, textarea')) {
      const i = el as HTMLInputElement;
      if (!seen(el) || i.type === 'checkbox' || i.type === 'radio') continue;
      const fs = parseFloat(getComputedStyle(el).fontSize);
      if (fs < 12) out.push(`field text ${fs}px ${i.getAttribute('data-testid') ?? i.className}`);
    }
    const rows: Element[] = [...root.querySelectorAll('button, [role="tab"], a[href], select, textarea, input:not([type=checkbox]):not([type=radio])')];
    for (const c of root.querySelectorAll('input[type=checkbox], input[type=radio]')) rows.push(c.closest('label') ?? c);
    for (const el of rows) {
      if (!seen(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.height < 43.5 || r.width < 43.5) {
        out.push(`control ${Math.round(r.width)}x${Math.round(r.height)} ${el.getAttribute('data-testid') ?? el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 20)}`);
      }
    }
    return out;
  });
  expect(bad, where).toEqual([]);
}

const DAY_NAMES =['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** Picks the meal, then adds a quick line from the panel on the page (optionally as a choice). */
async function addQuickLine(page: Page, day: number, slot: string, name: string, kcal: string, asChoice = false) {
  await page.getByTestId(`cell-${day}-${slot}`).click();
  // A filled cell opens on the meal; Offer a choice (under "Let the client choose") adds the next option to it.
  const add = page.getByRole('region', { name: asChoice ? `${DAY_NAMES[day - 1]} ${slot.toLowerCase()}` : `Add ${slot.toLowerCase()}`, exact: true });
  if (asChoice) {
    await add.getByTestId('let-choose').click();
    await add.getByTestId('offer-choice').check();
  }
  await add.getByRole('tab', { name: 'Quick line' }).click();
  await add.getByTestId('line-name').fill(name);
  await add.getByTestId('line-kcal').fill(kcal);
  await add.getByTestId('line-add').click();
  await expect(page.getByTestId(`cell-${day}-${slot}`)).toContainText(name);
  await page.getByRole('dialog').getByLabel('Close').click();
}

test('the meal plan builder fits a phone: one day per screen, nothing wraps, clips or hides', async ({ page }) => {
  await signInAsCoach(page);
  await page.goto('/nutrition/plans/new');
  await page.getByTestId('plan-name').fill('Steady week');
  await page.getByTestId('plan-cycle').selectOption('4');

  // The builder starts at "All meal plans": no Nutrition title or tabs above it, and no stuck action bar.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('New meal plan');
  await expect(page.getByRole('link', { name: 'Recipes', exact: true })).toHaveCount(0);
  await expect(page.locator('[data-phone-action-bar]')).toHaveCount(0);

  // A template (no client in For) has Daily calories in the Weekly plan header.
  const target = page.getByTestId('plan-daily');
  await expect(target).toBeVisible();
  expect((await box(target)).height).toBeGreaterThanOrEqual(36);

  // Four week tabs: one line, none wrapped (36 px drawn as in the mockup; the tap area is 44 px).
  const weeks = page.getByRole('group', { name: 'Week of the plan' }).getByRole('button');
  await expect(weeks).toHaveCount(4);
  const weekBoxes = await Promise.all([0, 1, 2, 3].map((i) => box(weeks.nth(i))));
  for (const b of weekBoxes) {
    expect(Math.round(b.y)).toBe(Math.round(weekBoxes[0]!.y));
    expect(b.height).toBeGreaterThanOrEqual(36);
    expect(b.x + b.width).toBeLessThanOrEqual(390);
  }
  await expect(page.getByTestId('plan-cycle')).toHaveValue('4');

  // All seven days are in reach at once: a day picker across the card, every day inside the screen.
  const days = page.getByRole('tablist', { name: 'Day of the week' }).getByRole('tab');
  await expect(days).toHaveText([/^Mon/, /^Tue/, /^Wed/, /^Thu/, /^Fri/, /^Sat/, /^Sun/]);
  for (let i = 0; i < 7; i++) {
    const b = await box(days.nth(i));
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(390);
    expect(b.height).toBeGreaterThanOrEqual(36);
    expect(b.width).toBeGreaterThanOrEqual(40);
  }
  await expect(days.nth(0)).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('cell-1-Lunch')).toBeVisible();
  await expect(page.getByTestId('cell-2-Lunch')).toBeHidden();

  // Copy day is a quiet pill under the week table.
  await expect(page.getByTestId('copy-day')).toBeVisible();
  await auditSizes(page, 'phone, empty plan');
  await shoot(page, '01-empty');

  // Pick Wednesday: only Wednesday's meals and total show, and the panel on the page adds to the meal picked.
  await days.nth(2).click();
  await expect(page.getByTestId('cell-3-Lunch')).toBeVisible();
  await expect(page.getByTestId('cell-1-Lunch')).toBeHidden();
  await addQuickLine(page, 3, 'Breakfast', 'Egg on toast', '410');
  await addQuickLine(page, 3, 'Lunch', 'Lentil soup', '430');
  await addQuickLine(page, 3, 'Dinner', 'Veg stir fry', '540');
  await target.fill('1800');
  await expect(page.getByTestId('total-3')).toContainText('1,380 kcal');
  await expect(page.getByTestId('total-1')).toBeHidden();

  // Nothing sits under the day card until a meal is tapped; then the add panel is a full-screen sheet with its four sources.
  await expect(page.getByTestId('add-panel')).toHaveCount(0);
  await page.getByTestId('cell-3-Snack').click();
  const panel = page.getByTestId('add-panel');
  const sources = panel.getByRole('tab');
  await expect(sources).toHaveText(['Recipes', 'Foods', 'Coach meals', 'Quick line']);
  await page.getByRole('dialog').getByLabel('Close').click();

  // The actions are one group at the end of the page, under the panel: every button fits the screen at 44 px.
  const acts = page.getByRole('group', { name: 'Meal plan actions' });
  await expect(acts.getByRole('button')).toHaveText(['Save plan']);
  for (const b of await acts.getByRole('button').all()) {
    const r = await box(b);
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.x + r.width).toBeLessThanOrEqual(390);
    expect(r.height).toBeGreaterThanOrEqual(44);
  }

  // The page itself never scrolls sideways.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.evaluate(() => window.scrollTo(0, 0));
  await auditSizes(page, 'phone, Wednesday filled');
  await shoot(page, '02-wednesday');

  // Copy Wednesday to Thursday, then see it on Thursday.
  await page.getByTestId('copy-day').click();
  const copy = page.getByRole('dialog', { name: 'Copy' });
  await copy.getByLabel('From day').selectOption('3');
  await copy.getByLabel('To day').selectOption('4');
  await copy.getByTestId('copy-confirm').click();
  await days.nth(3).click();
  await expect(page.getByTestId('cell-4-Dinner')).toContainText('Veg stir fry');
  await expect(page.getByTestId('total-4')).toContainText('1,380');
});

test.describe('wider than a phone', () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });

  test('the week grid sits beside the Add panel, a meal swaps from the drawer, and a tablet never scrolls sideways', async ({ page }) => {
    await signInAsCoach(page);
    await page.goto('/nutrition/plans/new');
    await page.getByTestId('plan-name').fill('Lean week');
    await page.getByTestId('plan-cycle').selectOption('2');
    await expect(page.getByRole('tablist', { name: 'Day of the week' })).toBeHidden();
    const grid = page.getByRole('grid', { name: /Meal plan/ });
    await expect(grid).toBeVisible();
    await expect(grid.getByRole('columnheader')).toHaveText(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);

    // Nothing sits under the table until a meal is tapped; then the panel is a right-hand drawer named after the meal.
    const panel = page.getByTestId('add-panel');
    await expect(panel).toHaveCount(0);
    await page.getByTestId('cell-1-Breakfast').click();
    await expect(page.getByRole('region', { name: 'Add breakfast' })).toBeVisible();
    await page.waitForTimeout(500);
    const drawer = await box(page.getByRole('dialog'));
    expect(Math.round(drawer.x + drawer.width)).toBe(1280);
    await page.getByRole('dialog').getByLabel('Close').click();

    await addQuickLine(page, 1, 'Breakfast', 'Greek yoghurt bowl', '380');
    await addQuickLine(page, 1, 'Lunch', 'Chicken rice bowl', '457');
    await addQuickLine(page, 1, 'Dinner', 'Paneer bowl', '520');
    await addQuickLine(page, 1, 'Dinner', 'Lentil soup', '430', true);
    await addQuickLine(page, 2, 'Lunch', 'Tuna wrap', '480');
    await page.getByTestId('plan-daily').fill('1800');
    await expect(page.getByTestId('cell-1-Dinner')).toContainText('Choose 1');
    await auditSizes(page, 'desktop, week with a choice');
    // Drawing v7: from a tablet up the Calories difference row says it, in place of the phone's "Under 25%" mark.
    await expect(page.getByTestId('diff-kcal-1')).toHaveAttribute('data-kind', 'under');
    await expect(page.getByTestId('diff-kcal-1')).toBeVisible();
    await expect(page.getByTestId('mark-1')).toBeHidden();

    // Swap: a tap on the filled cell opens the drawer in Swap; it offers the plan's other lunches with the calorie difference.
    await page.getByTestId('cell-1-Lunch').click();
    await page.getByTestId('swap-item-in-panel').click();
    const swapDrawer = page.getByRole('dialog');
    await expect(swapDrawer).toContainText('Swap Monday lunch');
    await expect(swapDrawer).toContainText('Suggestions for Chicken rice bowl');
    await expect(swapDrawer.getByTestId('swap-suggestion')).toHaveText([/Tuna wrap.*480 kcal · \+23.*Swap/]);
    await page.waitForTimeout(500); // let the drawer finish sliding in before measuring
    await auditSizes(page, 'desktop, swap drawer open');
    if (shots) {
      await page.setViewportSize({ width: 1440, height: 900 });
      await shoot(page, '03-desktop-swap', 1440);
      await page.setViewportSize({ width: 1280, height: 800 });
    }
    await swapDrawer.getByTestId('swap-suggestion').click();
    await expect(page.getByTestId('cell-1-Lunch')).toContainText('Tuna wrap');

    await expect(page.getByRole('dialog')).toHaveCount(0);

    // A tap on the cell opens the drawer in Swap for that meal (all recipes by typing); Cancel turns it into Add.
    await page.getByTestId('cell-1-Lunch').click();
    await page.getByTestId('swap-item-in-panel').click();
    await expect(page.getByRole('region', { name: 'Swap Monday lunch' })).toContainText('Pick what replaces Tuna wrap.');
    await page.getByTestId('swap-cancel').click();
    await expect(page.getByRole('region', { name: 'Monday lunch', exact: true })).toBeVisible();
    await page.getByRole('dialog').getByLabel('Close').click();

    // Fill the week out for the screenshots.
    if (shots) {
      await addQuickLine(page, 1, 'Snack', 'Apple and nuts', '210');
      for (const to of ['3', '4', '5']) {
        await page.getByTestId('copy-day').click();
        const copy = page.getByRole('dialog', { name: 'Copy' });
        await copy.getByLabel('From day').selectOption('1');
        await copy.getByLabel('To day').selectOption(to);
        await copy.getByTestId('copy-confirm').click();
      }
      await page.getByTestId('cell-2-Snack').click();
      await panel.getByTestId('let-choose').click();
      await panel.getByTestId('book-toggle').check();
      await panel.getByTestId('book-kcal').fill('250');
      await panel.getByTestId('book-add').click();
      await page.getByTestId('cell-2-Lunch').click();
      for (const width of [1440, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await shoot(page, '04-desktop', width);
      }
    }

    // Tablet (820): the whole week fits the card (Sat and Sun on screen, nothing scrolls sideways), the panel goes under
    // the grid, and the actions come after it, clear of the day total.
    await page.setViewportSize({ width: 820, height: 1180 });
    for (const id of ['cell-6-Lunch', 'cell-7-Lunch', 'total-7']) {
      const b = await box(page.getByTestId(id));
      expect(b.x + b.width).toBeLessThanOrEqual(820);
      expect(b.width).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(820);
    expect(await grid.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    const total = await box(page.getByTestId('total-1'));
    expect((await box(page.getByRole('group', { name: 'Meal plan actions' }))).y).toBeGreaterThanOrEqual(total.y + total.height);
    await expect(page.locator('[data-phone-action-bar]')).toHaveCount(0);
    await shoot(page, '05-tablet', 820);
  });
});
