import { mkdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { COACH_PASSWORD, deleteCoach, newCoachWithClient, signInAs } from './assign-helpers';
import { serviceClient } from './helpers';

// The trial banner's "Subscription" link is a full 44px tap target, and the notification bell (fixed top right on
// desktop) never covers it, at desktop (1440) and iPhone (390) widths.
const admin = serviceClient();
const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'iPhone', width: 390, height: 844 },
];

test.describe.configure({ mode: 'serial' });

// Same switch (and lock) as coach-signup.spec.ts: app_config.billing_enabled is one flag for the whole database.
const SWITCH_LOCK = join(tmpdir(), 'sovafit-e2e-billing-switch.lock');
type Coach = Awaited<ReturnType<typeof newCoachWithClient>>;
let coach: Coach;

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
  const on = await admin.from('app_config').update({ billing_enabled: true }).eq('id', true);
  if (on.error) throw on.error;
  coach = await newCoachWithClient(admin, 'BillTap');
  const row = await admin.from('workspace_billing').upsert({ workspace_id: coach.workspaceId, status: 'trialing', trial_ends_at: new Date(Date.now() + 10 * 86_400_000).toISOString() });
  if (row.error) throw row.error;
});

test.afterAll(async () => {
  try {
    // Turn the global switch off first, so a failed coach delete can't leave billing on for the whole local DB.
    try {
      const { error } = await admin.from('app_config').update({ billing_enabled: false }).eq('id', true);
      if (error) throw new Error(`billing_enabled restore failed: ${error.message}`);
    } finally {
      if (coach) await deleteCoach(admin, coach);
    }
  } finally {
    rmSync(SWITCH_LOCK, { recursive: true, force: true });
  }
});

for (const vp of VIEWPORTS) {
  test(`Subscription link is 44px and clear of the bell at ${vp.width}px (${vp.name})`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await signInAs(page, coach.email, COACH_PASSWORD);
    await page.goto('/home');
    const link = page.getByRole('link', { name: 'Subscription', exact: true }).first();
    await expect(link).toBeVisible();
    const box = (await link.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);

    // Whichever bell this width shows (sidebar, rail or page header) must not cross the link.
    const bells = page.getByRole('button', { name: /^Notifications/ });
    for (let i = 0; i < (await bells.count()); i++) {
      const b = await bells.nth(i).boundingBox();
      if (!b) continue;
      const apart = b.x + b.width <= box.x || box.x + box.width <= b.x || b.y + b.height <= box.y || box.y + box.height <= b.y;
      expect(apart, `bell ${JSON.stringify(b)} vs link ${JSON.stringify(box)}`).toBe(true);
    }
  });
}
