import { expect, test, type Page } from '@playwright/test';
import { COACH_PASSWORD, deleteCoach, newCoachWithClient, signInAs } from './assign-helpers';
import { addWords, answerActions, fakeRazorpay, lockSwitches, removeWords, setBuying, unlockSwitches } from './billing-helpers';
import { serviceClient } from './helpers';

// Settings › Subscription: choosing a plan. The renewal words are test words, in the local database only.
const admin = serviceClient();
test.describe.configure({ mode: 'serial' });
const DAY = 86_400_000;
let coach: Awaited<ReturnType<typeof newCoachWithClient>>;

async function bill(row: { status: 'free' | 'active'; signup_ip_country?: string }) {
  const { error } = await admin.from('workspace_billing').upsert({
    workspace_id: coach.workspaceId, market: 'usd', signup_ip_country: 'US', trial_ends_at: new Date(Date.now() - 4 * DAY).toISOString(),
    tier_code: row.status === 'active' ? 'pro' : 'free', interval: row.status === 'active' ? 'month' : null,
    razorpay_subscription_id: row.status === 'active' ? `sub_e2e_buy_${coach.workspaceId}` : null,
    current_period_end: row.status === 'active' ? new Date(Date.now() + 30 * DAY).toISOString() : null, ...row,
  });
  if (error) throw error;
}
async function open(page: Page) {
  await signInAs(page, coach.email, COACH_PASSWORD);
  await page.goto('/subscription');
}

// eslint-disable-next-line no-empty-pattern -- Playwright needs the destructured fixtures argument before testInfo
test.beforeAll(async ({}, testInfo) => {
  testInfo.setTimeout(300_000);
  await lockSwitches();
  removeWords();
  await setBuying(true);
  coach = await newCoachWithClient(admin, 'SubBuy');
});
test.afterAll(async () => {
  try {
    try {
      await setBuying(false);
    } finally {
      removeWords();
      if (coach) await deleteCoach(admin, coach);
    }
  } finally {
    unlockSwitches();
  }
});
test.beforeEach(() => bill({ status: 'free' }));

test('without approved renewal words nothing can be bought, and the page says so', async ({ page }) => {
  await open(page);
  await expect(page.getByText('Paid plans can’t be bought just now.')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Choose/ })).toHaveCount(0);
});

test('a country without paid plans: no list, the Free plan goes on', async ({ page }) => {
  await bill({ status: 'free', signup_ip_country: 'FR' });
  await open(page);
  await expect(page.getByText('Paid plans aren’t available in your country yet. Your Free plan keeps working, with up to 5 clients.')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Choose/ })).toHaveCount(0);
});

for (const vp of [{ name: 'desktop', width: 1440, height: 900 }, { name: 'iPhone', width: 390, height: 844 }]) {
  test(`choose, agree and pay, by keyboard (${vp.name})`, async ({ page }) => {
    // As long as real renewal words: with one short line, the smallest phone shows the whole sheet at once in Linux's font.
    addWords(`Test words: {plan}, each {period}, {price}. ${'These words stand in for the renewal terms. '.repeat(6).trim()}`);
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await fakeRazorpay(page);
    await open(page);
    // Drawn small: Monthly/Yearly is only as wide as its words, and the price is as big as the client line.
    const period = page.getByRole('tablist');
    await expect(period.getByRole('tab')).toHaveCount(2);
    expect((await period.boundingBox())!.width).toBeLessThan(220);
    const lines = page.getByRole('listitem').filter({ has: page.getByRole('button', { name: 'Choose Pro' }) }).locator('strong ~ span');
    await expect(lines).toHaveCount(2);
    expect(new Set(await lines.evaluateAll((all) => all.map((l) => getComputedStyle(l).fontSize)))).toEqual(new Set(['13px']));
    await page.getByRole('button', { name: 'Choose Pro' }).press('Enter');
    const step = page.getByRole('dialog', { name: 'Pro, monthly' });
    const box = step.getByRole('checkbox', { name: 'Test words: Pro, each month, $39.' });
    const pay = step.getByRole('button', { name: 'Continue to payment' });
    await expect(box).not.toBeChecked();
    await pay.press('Enter');
    await expect(step.getByText('Tick the box to continue.')).toBeVisible();
    await expect(box).toBeFocused();
    await box.press('Space');

    if (vp.name === 'iPhone') {
      // The smallest phone: when the button comes into view, everything the coach agrees to is in view above it.
      await page.setViewportSize({ width: 320, height: 568 });
      const note = step.getByTestId('agree-note');
      await step.evaluate((d) => { d.scrollTop = 0; });
      await expect(pay).not.toBeInViewport();
      await pay.scrollIntoViewIfNeeded();
      await expect(pay).toBeInViewport({ ratio: 1 });
      await expect(note).toBeInViewport({ ratio: 1 });
      await page.setViewportSize({ width: vp.width, height: vp.height });
    }

    // The connection drops: nothing was charged, and the tick stays.
    const drop = (route: import('@playwright/test').Route) => (route.request().method() === 'POST' ? route.abort() : route.fallback());
    await page.route('**/subscription*', drop);
    // On the smallest phone the reason would be below the edge of the sheet: it comes into view by itself.
    if (vp.name === 'iPhone') await page.setViewportSize({ width: 320, height: 568 });
    await pay.click();
    await expect(step.getByText('Couldn’t open the payment page. You haven’t been charged.')).toBeInViewport({ ratio: 1 });
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await expect(box).toBeChecked();
    await page.unroute('**/subscription*', drop);

    await answerActions(page, { ok: true, subscriptionId: 'sub_e2e_window', keyId: 'rzp_test_e2e' });
    await pay.click();
    await expect(step).toBeHidden();
    await expect.poll(() => page.evaluate(() => (window as { dialogsWhenOpened?: number }).dialogsWhenOpened)).toBe(0);
    await page.evaluate(() => (window as unknown as { paid(): void }).paid());

    const plan = page.getByTestId('plan-card');
    await expect(plan.getByText('Confirming', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Choose/ })).toHaveCount(0);
    const sideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(sideways).toBeLessThanOrEqual(0);
    // Only the server's word makes it a plan, and the page finds out by itself.
    await bill({ status: 'active' });
    await expect(plan.getByText('Active', { exact: true })).toBeVisible({ timeout: 20_000 });
  });
}
