import { devices, expect, test, type CDPSession } from '@playwright/test';
import { signInAsCoach } from './helpers';

// Copy week's question box (the confirmBox of AdaptiveDialog) on a phone, by real touch: a pull down on the scrim or on
// the box itself must neither move the question away nor close the pop-up.

// eslint-disable-next-line @typescript-eslint/no-unused-vars
const { defaultBrowserType, ...iphone13 } = devices['iPhone 13'];
test.use({ ...iphone13 });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function pull(cdp: CDPSession, x: number, y: number, dy: number) {
  const t0 = Date.now() / 1000;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }], timestamp: t0 });
  for (let i = 1; i <= 8; i++) {
    await sleep(30);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + (dy * i) / 8 }], timestamp: t0 + i * 0.03 });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [], timestamp: t0 + 0.3 });
}

test('Copy week: pulling down on the scrim or the question keeps the question and the pop-up', async ({ page }) => {
  await signInAsCoach(page);
  await page.goto('/nutrition/plans/new');
  await page.getByTestId('plan-name').fill('Copy week pull');
  await page.getByTestId('plan-cycle').selectOption('2');
  const quick = async (name: string) => {
    await page.getByTestId('cell-1-Lunch').click();
    const add = page.getByRole('region', { name: /Add to Monday lunch|Swap Monday lunch/ });
    await add.getByRole('tab', { name: 'Quick line' }).click();
    await add.getByTestId('line-name').fill(name);
    await add.getByTestId('line-kcal').fill('400');
    await add.getByTestId('line-add').click();
    await page.getByRole('dialog').getByLabel('Close').click();
  };
  const weeks = page.getByRole('group', { name: 'Week of the plan' }).getByRole('button');
  await quick('Week one soup');
  await weeks.nth(1).click();
  await quick('Week two soup');
  await weeks.nth(0).click();
  await page.getByTestId('copy-week').selectOption('2');

  const title = page.getByText('Copy week 1 to week 2?').last();
  const go = page.getByTestId('copy-confirm');
  await expect(go).toBeVisible();
  await sleep(600);
  const cdp = await page.context().newCDPSession(page);
  const before = (await go.boundingBox())!;
  const box = (await page.getByText('This replaces the meals already in week 2.').boundingBox())!;
  // On the question box, then on the empty scrim.
  for (const [x, y] of [[box.x + box.width / 2, box.y + 5], [10, 120]] as const) {
    await pull(cdp, x, y, 260);
    await sleep(500);
    await expect(go).toBeVisible();
    await expect(title).toBeVisible();
    const after = (await go.boundingBox())!;
    expect(Math.abs(after.y - before.y)).toBeLessThan(2);
  }
  // Still the Copy week question, and nothing was copied: Cancel closes it and week 2 keeps its own meal.
  await go.locator('xpath=..').getByRole('button', { name: 'Cancel' }).click();
  await expect(go).toBeHidden();
  await expect(page.getByTestId('cell-1-Lunch')).toContainText('Week one soup');
  await weeks.nth(1).click();
  await expect(page.getByTestId('cell-1-Lunch')).toContainText('Week two soup');
});
