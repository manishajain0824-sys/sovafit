import { mkdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { COACH_PASSWORD, deleteCoach, newCoachWithClient, signInAs } from './assign-helpers';
import { serviceClient } from './helpers';

// Referrals R6: the owner's "Invite a coach" card on Subscription (link with ?ref=, Copy, Share, 0/3, empty list) at
// iPhone and desktop widths without sideways scroll, and no card at all while referrals_enabled is off. Staff never
// get a code: the database refuses them (referrals_schema.test.sql), and the card hides on that refusal (load.test.ts).
const admin = serviceClient();
const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'iPhone', width: 390, height: 844 },
];

test.describe.configure({ mode: 'serial' });

// Same switch lock as billing-banner-tap.spec.ts and coach-signup.spec.ts: app_config is one row for the whole
// database, and referrals only work while billing is on too.
const SWITCH_LOCK = join(tmpdir(), 'sovafit-e2e-billing-switch.lock');
type Coach = Awaited<ReturnType<typeof newCoachWithClient>>;
let coach: Coach;

const setSwitches = async (on: boolean) => {
  const { error } = await admin.from('app_config').update({ billing_enabled: on, referrals_enabled: on }).eq('id', true);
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
  coach = await newCoachWithClient(admin, 'RefCard');
  const row = await admin.from('workspace_billing').upsert({ workspace_id: coach.workspaceId, status: 'trialing', trial_ends_at: new Date(Date.now() + 10 * 86_400_000).toISOString() });
  if (row.error) throw row.error;
});

test.afterAll(async () => {
  try {
    // Switches off first, so a failed coach delete can't leave billing or referrals on for the whole local DB.
    try {
      await setSwitches(false);
    } finally {
      if (coach) await deleteCoach(admin, coach);
    }
  } finally {
    rmSync(SWITCH_LOCK, { recursive: true, force: true });
  }
});

for (const vp of VIEWPORTS) {
  test(`owner sees Invite a coach with their link at ${vp.width}px (${vp.name})`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await signInAs(page, coach.email, COACH_PASSWORD);
    await page.goto('/subscription');
    const card = page.getByTestId('invite-coach-card');
    await expect(card.getByRole('heading', { name: 'Invite a coach' })).toBeVisible();
    await expect(card.getByTestId('invite-link')).toHaveText(/^http:\/\/127\.0\.0\.1(:\d+)?\/\?ref=[A-HJ-NP-Z2-9]{8}$/);
    await expect(card.getByTestId('months-earned')).toHaveText('0/3');
    await expect(card.getByText('No one yet.', { exact: false })).toBeVisible();
    await expect(card.getByRole('button', { name: /Copy link|Copied/ })).toBeVisible();
    // Share sheet where the browser has one, else WhatsApp.
    await expect(card.getByRole('button', { name: 'Share invite' }).or(card.getByRole('link', { name: 'Share on WhatsApp' }))).toBeVisible();
    const sideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(sideways).toBeLessThanOrEqual(0);
  });
}

test('the same code shows on every visit', async ({ page }) => {
  await signInAs(page, coach.email, COACH_PASSWORD);
  await page.goto('/subscription');
  const first = await page.getByTestId('invite-link').textContent();
  await page.reload();
  await expect(page.getByTestId('invite-link')).toHaveText(first ?? '');
});

test('no card while referrals are switched off', async ({ page }) => {
  const { error } = await admin.from('app_config').update({ referrals_enabled: false }).eq('id', true);
  if (error) throw error;
  await signInAs(page, coach.email, COACH_PASSWORD);
  await page.goto('/subscription');
  await expect(page.getByRole('heading', { name: 'Subscription' })).toBeVisible();
  await expect(page.getByTestId('invite-coach-card')).toHaveCount(0);
});
