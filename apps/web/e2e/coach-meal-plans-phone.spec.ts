import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { signInAsCoach } from './helpers';

// The meal plan builder on a phone (mockup 3, "Phone width 390"): one day per screen with a Mon to Sun picker, the week
// tabs on one line, a day target that reads as optional, Copy day with a visible reason while there is nothing to copy,
// and the day total clear of the bottom action bar. MEAL_PLAN_SHOTS=<folder> also saves Light and Dark screenshots.
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

const shots = process.env.MEAL_PLAN_SHOTS;

async function shoot(page: Page, name: string) {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  for (const theme of ['dark', 'light'] as const) {
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
    await page.screenshot({ path: join(shots, `${name}-390-${theme}.png`) });
    await page.screenshot({ path: join(shots, `${name}-390-${theme}-full.png`), fullPage: true });
  }
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
}

const box = async (l: Locator) => {
  const b = await l.boundingBox();
  if (!b) throw new Error('not on screen');
  return b;
};

async function addQuickLine(page: Page, cell: string, dialogName: RegExp, name: string, kcal: string) {
  await page.getByTestId(cell).click();
  const add = page.getByRole('dialog', { name: dialogName });
  await add.getByRole('tab', { name: 'Quick line' }).click();
  await add.getByTestId('line-name').fill(name);
  await add.getByTestId('line-kcal').fill(kcal);
  await add.getByTestId('line-add').click();
  await add.getByTestId('add-done').click();
  await expect(add).toBeHidden();
}

test('the meal plan builder fits a phone: one day per screen, nothing wraps, clips or hides', async ({ page }) => {
  await signInAsCoach(page);
  await page.goto('/nutrition/plans/new');
  await page.getByTestId('plan-name').fill('Steady week');
  await page.getByTestId('plan-cycle').selectOption('4');

  // The day target says it is optional and shows its unit; it is not a placeholder posing as a label.
  const target = page.getByLabel('Day target in kcal');
  await expect(target).not.toHaveAttribute('placeholder', 'Day target (kcal)');
  await expect(page.getByTestId('plan-target-field')).toContainText('optional');
  await expect(page.getByTestId('plan-target-field')).toContainText('kcal');

  // Four week tabs: one line, each a 44 px target, none wrapped.
  const weeks = page.getByRole('tablist', { name: 'Week of the cycle' }).getByRole('tab');
  await expect(weeks).toHaveCount(4);
  const weekBoxes = await Promise.all([0, 1, 2, 3].map((i) => box(weeks.nth(i))));
  for (const b of weekBoxes) {
    expect(Math.round(b.y)).toBe(Math.round(weekBoxes[0]!.y));
    expect(b.height).toBeGreaterThanOrEqual(44);
    expect(b.height).toBeLessThan(52);
    expect(b.x + b.width).toBeLessThanOrEqual(390);
  }

  // All seven days are in reach at once: a day picker, every day a 44 px target inside the screen.
  const days = page.getByRole('tablist', { name: 'Day of the week' }).getByRole('tab');
  await expect(days).toHaveText(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
  for (let i = 0; i < 7; i++) {
    const b = await box(days.nth(i));
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(390);
    expect(b.height).toBeGreaterThanOrEqual(44);
  }
  await expect(days.nth(0)).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('cell-1-Lunch')).toBeVisible();
  await expect(page.getByTestId('cell-2-Lunch')).toBeHidden();

  // Nothing to copy yet: Copy day is off and says why, in words on the screen.
  await expect(page.getByTestId('copy-open')).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByTestId('copy-reason')).toHaveText('Add a meal first, then you can copy the day.');
  await shoot(page, '01-empty');

  // Pick Wednesday: only Wednesday's meals and total show.
  await days.nth(2).click();
  await expect(page.getByTestId('cell-3-Lunch')).toBeVisible();
  await expect(page.getByTestId('cell-1-Lunch')).toBeHidden();
  await addQuickLine(page, 'cell-3-Breakfast', /Add to Wed breakfast/, 'Egg on toast', '410');
  await addQuickLine(page, 'cell-3-Lunch', /Add to Wed lunch/, 'Lentil soup', '430');
  await addQuickLine(page, 'cell-3-Dinner', /Add to Wed dinner/, 'Veg stir fry', '540');
  await target.fill('1800');
  await expect(page.getByTestId('total-3')).toContainText('1,380');
  await expect(page.getByTestId('total-1')).toBeHidden();
  await expect(page.getByTestId('copy-open')).not.toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByTestId('copy-reason')).toHaveCount(0);

  // The day total sits above the bottom action bar, and the bar's buttons all fit the screen on one line.
  await page.getByTestId('total-3').scrollIntoViewIfNeeded();
  const bar = await box(page.locator('[data-phone-action-bar]'));
  const total = await box(page.getByTestId('total-3'));
  expect(total.y + total.height).toBeLessThanOrEqual(bar.y);
  expect(bar.height).toBeLessThanOrEqual(120);
  const barButtons = page.locator('[data-phone-action-bar] button:visible');
  await expect(barButtons).toHaveText(['Discard changes', 'Save plan']);
  for (const b of await barButtons.all()) {
    const r = await box(b);
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.x + r.width).toBeLessThanOrEqual(390);
    expect(r.height).toBeGreaterThanOrEqual(44);
    expect(r.height).toBeLessThan(60);
  }

  // Save and assign moved out of the bar to the end of the page: still one tap, still 44 px.
  const saveAssign = page.getByRole('button', { name: 'Save and assign' }).and(page.locator(':visible'));
  await expect(saveAssign).toHaveCount(1);
  expect((await box(saveAssign)).height).toBeGreaterThanOrEqual(44);

  // The page itself never scrolls sideways.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.evaluate(() => window.scrollTo(0, 0));
  await shoot(page, '02-wednesday');
  await page.getByTestId('total-3').scrollIntoViewIfNeeded();
  await shoot(page, '03-day-total');

  // Copy Wednesday to Thursday, then see it on Thursday.
  await page.getByTestId('copy-open').click();
  const copy = page.getByRole('dialog', { name: 'Copy' });
  await copy.getByLabel('From day').selectOption('3');
  await copy.getByLabel('To day').selectOption('4');
  await shoot(page, '04-copy-day');
  await copy.getByTestId('copy-confirm').click();
  await days.nth(3).click();
  await expect(page.getByTestId('cell-4-Dinner')).toContainText('Veg stir fry');
  await expect(page.getByTestId('total-4')).toContainText('1,380');
});

test.describe('on a desktop', () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });

  test('the Mon to Sun day picker stays a phone-only control', async ({ page }) => {
    await signInAsCoach(page);
    await page.goto('/nutrition/plans/new');
    await expect(page.getByTestId('plan-name')).toBeVisible();
    await expect(page.getByRole('tablist', { name: 'Day of the week' })).toBeHidden();
    await expect(page.getByRole('grid', { name: /Meal plan/ })).toBeVisible();
    if (shots) {
      mkdirSync(shots, { recursive: true });
      await page.setViewportSize({ width: 1440, height: 900 });
      for (const theme of ['light', 'dark'] as const) {
        await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
        await page.screenshot({ path: join(shots, `06-desktop-1440-${theme}.png`) });
      }
    }
  });
});
