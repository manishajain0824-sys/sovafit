import type { Page } from '@playwright/test';
import { MAILPIT_URL, serviceClient, submitSignIn } from '../helpers';
import { standInTurnstile } from '../turnstile';
import { ALL_VIEWPORTS, VIEWPORTS, expect, snap, test, type ViewportName } from './visual-fixtures';

// Signed-out screens: sign-in (the photo design), forgot password, and the two-step set-up's QR step. They show no
// dates, and the Cloudflare check on sign-in needs the real clock.
test.use({ frozenClock: false });

for (const viewport of ALL_VIEWPORTS) {
  test(`sign-in · ${viewport}`, async ({ page }) => {
    await page.setViewportSize(VIEWPORTS[viewport]);
    await standInTurnstile(page);
    await page.goto('/sign-in');
    // Enabled once the Cloudflare check (test keys) has passed: the picture never catches it half-way.
    await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeEnabled({ timeout: 30_000 });
    await snap(page, 'sign-in', viewport);
  });
}

for (const viewport of ['iphone', 'ipad-portrait', 'desktop'] as const) {
  test(`forgot-password · ${viewport}`, async ({ page }) => {
    await page.setViewportSize(VIEWPORTS[viewport]);
    await standInTurnstile(page);
    await page.goto('/forgot-password');
    // Enabled once the Cloudflare check has passed (as on sign-in).
    await expect(page.getByRole('button', { name: 'Send link', exact: true })).toBeEnabled({ timeout: 30_000 });
    await snap(page, 'forgot-password', viewport);
  });
}

const QR_PASSWORD = 'visual-qr-password-123';

/**
 * The first set-up's email code, from Mailpit. Like helpers' proveEmail, but by recipient only: a shared local stack
 * may still have an older subject line loaded.
 */
async function proveEmail(page: Page, email: string) {
  await expect(page.getByRole('heading', { name: 'Check it’s you' })).toBeVisible();
  const since = Date.now() - 2000;
  await page.getByRole('button', { name: 'Email me a code' }).click();
  let code: string | undefined;
  await expect
    .poll(async () => {
      const res = await fetch(`${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`);
      const body = (await res.json()) as { messages: { ID: string; Created: string }[] };
      const msg = body.messages.find((m) => Date.parse(m.Created) >= since);
      if (!msg) return undefined;
      const full = (await (await fetch(`${MAILPIT_URL}/api/v1/message/${msg.ID}`)).json()) as { Text: string; HTML: string };
      code = /\b(\d{6,10})\b/.exec(full.Text || full.HTML.replace(/<[^>]+>/g, ' '))?.[1];
      return code;
    }, { timeout: 20_000 })
    .toBeTruthy();
  await page.getByLabel('Code from the email').fill(code!);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'Secure your account' })).toBeVisible();
}

/** A brand-new coach (fixed email per viewport) who hasn't set two-step up yet. */
async function newQrCoach(viewport: ViewportName): Promise<{ email: string; cleanup: () => Promise<void> }> {
  const admin = serviceClient();
  const email = `visual-qr-${viewport}@visual.test`;
  const name = `Visual QR ${viewport}`;
  for (const w of (await admin.from('workspaces').select('id').eq('name', name)).data ?? []) await admin.from('workspaces').delete().eq('id', w.id);
  const { data: list } = await admin.auth.admin.listUsers({ perPage: 1000 });
  const old = list?.users.find((u) => u.email === email);
  if (old) await admin.auth.admin.deleteUser(old.id);
  const u = await admin.auth.admin.createUser({ email, password: QR_PASSWORD, email_confirm: true, user_metadata: { first_name: 'Rui', last_name: 'Costa' } });
  if (u.error) throw u.error;
  const ws = await admin.from('workspaces').insert({ name }).select('id').single();
  if (ws.error) throw ws.error;
  const m = await admin.from('workspace_members').insert({ workspace_id: ws.data.id, user_id: u.data.user.id, role: 'owner' });
  if (m.error) throw m.error;
  return {
    email,
    cleanup: async () => {
      await admin.from('workspaces').delete().eq('id', ws.data.id);
      await admin.auth.admin.deleteUser(u.data.user.id);
    },
  };
}

for (const viewport of ['iphone', 'desktop'] as const) {
  test(`security-setup-qr · ${viewport}`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize(VIEWPORTS[viewport]);
    const coach = await newQrCoach(viewport);
    try {
      await standInTurnstile(page);
      await page.goto('/sign-in');
      await page.getByLabel('Email').fill(coach.email);
      await page.getByLabel('Password', { exact: true }).fill(QR_PASSWORD);
      await submitSignIn(page);
      await expect(page).toHaveURL(/\/security\/setup/, { timeout: 20_000 });
      await proveEmail(page, coach.email);
      await page.getByRole('button', { name: /Authenticator app/ }).click();
      const qr = page.getByRole('img', { name: 'QR code for your authenticator app' });
      await expect(qr).toBeVisible();
      // The QR code and the secret are new every time.
      await snap(page, 'security-setup-qr', viewport, { mask: [qr, page.getByTestId('totp-secret')] });
    } finally {
      await coach.cleanup();
    }
  });
}
