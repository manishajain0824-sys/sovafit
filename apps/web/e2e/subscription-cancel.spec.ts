import { mkdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { COACH_PASSWORD, deleteCoach, newCoachWithClient, signInAs } from './assign-helpers';
import { serviceClient } from './helpers';

// Settings › Subscription: Cancel plan and what the page says afterwards. Razorpay is never called: the local functions have
// no key, so a press is refused before anything is asked, and the later states are written the way the server writes them.
const admin = serviceClient();
test.describe.configure({ mode: 'serial' });

// Same switch lock as billing-banner-tap.spec.ts, coach-signup.spec.ts and referral-invite-card.spec.ts.
const SWITCH_LOCK = join(tmpdir(), 'sovafit-e2e-billing-switch.lock');
const DAY = 86_400_000;
const SUB = `sub_e2e_${Date.now()}`;
let coach: Awaited<ReturnType<typeof newCoachWithClient>>;

const setSwitches = async (on: boolean) => {
  const { error } = await admin.from('app_config').update({ billing_enabled: on, billing_cancel_enabled: on }).eq('id', true);
  if (error) throw new Error(`app_config switch failed: ${error.message}`);
};

// eslint-disable-next-line no-empty-pattern -- Playwright needs the destructured fixtures argument before testInfo
test.beforeAll(async ({}, testInfo) => {
  testInfo.setTimeout(300_000);
  for (;;) {
    try {
      mkdirSync(SWITCH_LOCK);
      break;
    } catch {
      try {
        if (Date.now() - statSync(SWITCH_LOCK).mtimeMs > 5 * 60_000) rmSync(SWITCH_LOCK, { recursive: true, force: true });
      } catch {
        // Released meanwhile: try again.
      }
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  await setSwitches(true);
  coach = await newCoachWithClient(admin, 'SubCancel');
  const row = await admin.from('workspace_billing').upsert({
    workspace_id: coach.workspaceId, market: 'usd', status: 'active', tier_code: 'pro', interval: 'month', razorpay_subscription_id: SUB,
    current_period_end: new Date(Date.now() + 21 * DAY).toISOString(),
  });
  if (row.error) throw row.error;
});

test.afterAll(async () => {
  try {
    try {
      await setSwitches(false);
    } finally {
      if (coach) await deleteCoach(admin, coach);
    }
  } finally {
    rmSync(SWITCH_LOCK, { recursive: true, force: true });
  }
});

const open = async (page: Page) => {
  await signInAs(page, coach.email, COACH_PASSWORD);
  await page.goto('/subscription');
};

for (const vp of [{ name: 'desktop', width: 1440, height: 900 }, { name: 'iPhone', width: 390, height: 844 }]) {
  test(`cancel by keyboard: the question, and an honest answer when nothing could be asked (${vp.name})`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await open(page);
    const plan = page.getByTestId('plan-card');
    await expect(plan.getByRole('heading', { name: 'Pro plan' })).toBeVisible();
    await expect(plan.getByText('$39 a month')).toBeVisible();
    // The button keeps its distance from the facts above it.
    const facts = (await plan.locator('dl').boundingBox())!;
    const cancel = (await plan.getByRole('button', { name: 'Cancel plan' }).boundingBox())!;
    expect(cancel.y - (facts.y + facts.height)).toBeGreaterThanOrEqual(8);
    expect(cancel.y - (facts.y + facts.height)).toBeLessThanOrEqual(16);
    await plan.getByRole('button', { name: 'Cancel plan' }).press('Enter');
    const question = page.getByRole('alertdialog', { name: 'Cancel your Pro plan?' });
    await expect(question.getByRole('button', { name: 'Keep my plan' })).toBeFocused();
    // No empty room above the first line: only the sheet's own 16 px.
    expect(await question.getByRole('list').evaluate((ul) => ul.getBoundingClientRect().top - ul.parentElement!.getBoundingClientRect().top)).toBeLessThanOrEqual(18);
    await question.getByRole('button', { name: 'Keep my plan' }).press('Enter');
    await expect(question).toBeHidden();
    await expect(plan.getByRole('button', { name: 'Cancel plan' })).toBeFocused();

    await plan.getByRole('button', { name: 'Cancel plan' }).click();
    await question.getByRole('button', { name: 'Cancel plan' }).click();
    await expect(question.getByRole('status')).toContainText('We couldn’t cancel your plan.');
    await question.getByRole('button', { name: 'Keep my plan' }).click();
    await expect(plan.getByText('Active', { exact: true })).toBeVisible();
    const sideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(sideways).toBeLessThanOrEqual(0);
  });
}

test('the answer is lost: the plan is read again, and a second press finds what was saved: "Checking", no next payment and no button', async ({ page }) => {
  await open(page);
  const plan = page.getByTestId('plan-card');
  await expect(plan.getByText('Active', { exact: true })).toBeVisible();
  // The page says it all itself: no banner on top of it.
  await expect(page.locator('[data-billing-banner]')).toHaveCount(0);
  // How many of the page's calls lose their answer, and what the server did before.
  let lose = 0;
  let before: () => Promise<void> = () => Promise.resolve();
  await page.route('**/subscription*', async (route) => {
    if (route.request().method() !== 'POST' || !route.request().headers()['next-action'] || lose === 0) return route.fallback();
    lose -= 1;
    await before();
    await route.abort();
  });
  await plan.getByRole('button', { name: 'Cancel plan' }).click();
  const question = page.getByRole('alertdialog', { name: 'Cancel your Pro plan?' });
  const press = question.getByRole('button', { name: 'Cancel plan' });
  lose = 2;
  await press.click();
  await expect(question.getByRole('status')).toHaveText('No connection. We can’t tell yet if your plan was cancelled. Check your connection and try again.');
  lose = 1;
  await press.click();
  await expect(question.getByRole('status')).toHaveText('Couldn’t cancel. Your plan is still running. Check your connection and try again.');
  lose = 1;
  before = async () => {
    const asked = await admin.rpc('billing_cancel_open', { p_ws: coach.workspaceId, p_user: coach.coachId });
    if (asked.error) throw asked.error;
  };
  await press.click();
  await expect(question).toBeHidden();
  await expect(plan.getByText('Checking', { exact: true })).toBeVisible();
  await expect(plan.getByRole('status')).toContainText('We couldn’t confirm your cancellation yet.');
  await expect(plan.getByText('Next payment')).toHaveCount(0);
  await expect(plan.getByRole('button')).toHaveCount(0);
});

test('confirmed: the plan runs to its paid date and nothing more is charged', async ({ page }) => {
  const id = `${SUB}_cancelled`;
  const event = await admin.from('billing_events').insert({ razorpay_event_id: id, event_type: 'subscription.cancelled', payload: {} });
  if (event.error) throw event.error;
  const applied = await admin.rpc('billing_apply', {
    p_ws: coach.workspaceId, p_intent: 'cancelled', p_event_id: id, p_facts: { subscription_id: SUB, event_at: new Date().toISOString() },
  });
  if (applied.error) throw applied.error;
  await open(page);
  const plan = page.getByTestId('plan-card');
  await expect(plan.getByText(/^Ends \d+ \w+$/)).toBeVisible();
  await expect(plan.getByText('None', { exact: true })).toBeVisible();
  await expect(plan.getByText('Free plan, up to 5 clients')).toBeVisible();
  await expect(plan.getByRole('button')).toHaveCount(0);
});
