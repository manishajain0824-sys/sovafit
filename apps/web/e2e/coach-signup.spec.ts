import { mkdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomInt, randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { MAILPIT_URL, WEB_URL, serviceClient } from './helpers';

// Coach self sign-up (billing step 2) on the public site (127.0.0.1 = the root domain, playwright.config.ts). While
// app_config.billing_enabled is false the page is today's "Start free trial" form; switched on, a coach signs up with an
// emailed code, lands on the coach site's sign-in (localhost) and goes on to the two-step set-up, then sees the trial.
// The switch is shared by the whole local database, so it is on only inside one serial test and always put back.

const port = process.env.E2E_WEB_PORT ?? '3000';
const SITE = `http://127.0.0.1:${port}`;
const E2E_PREVIEW_TOKEN = process.env.E2E_PREVIEW_TOKEN ?? 'e2e-preview-token-0123456789abcdef';

test.describe.configure({ mode: 'serial' });

// app_config.billing_enabled is one switch for the whole database: runs of this file on other workers (--repeat-each,
// retries) must not flip it under each other. A directory is created atomically, so it works as a lock across
// workers; one older than 5 minutes is left over from a killed run and is taken over.
const SWITCH_LOCK = join(tmpdir(), 'sovafit-e2e-billing-switch.lock');
// eslint-disable-next-line no-empty-pattern -- Playwright needs the destructured fixtures argument before testInfo
test.beforeAll(async ({}, testInfo) => {
  // Waiting for another run of this file can take a couple of minutes.
  testInfo.setTimeout(300_000);
  for (;;) {
    try {
      mkdirSync(SWITCH_LOCK);
      return;
    } catch {
      try {
        if (Date.now() - statSync(SWITCH_LOCK).mtimeMs > 5 * 60_000) rmSync(SWITCH_LOCK, { recursive: true, force: true });
      } catch {
        // Released meanwhile: try again.
      }
      await new Promise((r) => setTimeout(r, 250));
    }
  }
});
test.afterAll(() => rmSync(SWITCH_LOCK, { recursive: true, force: true }));

async function preview(page: Page) {
  await page.goto(`${SITE}/?preview=${E2E_PREVIEW_TOKEN}`);
  await expect(page).toHaveURL(`${SITE}/`);
}

async function setBilling(on: boolean) {
  const { error } = await serviceClient().from('app_config').update({ billing_enabled: on }).eq('id', true);
  if (error) throw error;
}

/** The newest email to this address with this subject (Mailpit), as text. */
async function mailText(to: string, subject: string, after: number): Promise<string> {
  let text = '';
  await expect
    .poll(
      async () => {
        const res = await fetch(`${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`);
        const body = (await res.json()) as { messages: { ID: string; Created: string; Subject: string }[] };
        const msg = body.messages.find((m) => m.Subject.includes(subject) && Date.parse(m.Created) >= after);
        if (!msg) return '';
        text = ((await (await fetch(`${MAILPIT_URL}/api/v1/message/${msg.ID}`)).json()) as { Text: string }).Text;
        return text;
      },
      { timeout: 20_000 },
    )
    .not.toBe('');
  return text;
}

async function fillDetails(page: Page, email: string, business: string) {
  const form = page.getByRole('form', { name: 'Start your free trial' });
  await form.getByLabel('Your name').fill('Sana Signup');
  await form.getByLabel('Business name').fill(business);
  await form.getByLabel('Email').fill(email);
  await form.getByLabel('Password').fill('a-good-long-password');
  // Age gate (8 Dec 2026): the date of birth is optional for coaches, the "18 or older" box is not.
  await form.getByLabel('Date of birth').fill('1988-06-01');
  await form.getByLabel('I’m 18 or older').check();
  // Cloudflare's test keys pass by themselves; wait for the token.
  await expect(form.locator('input[name="cf-turnstile-response"]').last()).not.toHaveValue('', { timeout: 30_000 });
  await form.getByRole('button', { name: 'Start free trial' }).click();
}

test('billing off: the sign-up page still shows the real trial form (submitting says it is not open yet)', async ({ page }) => {
  await setBilling(false);
  await preview(page);
  await page.goto(`${SITE}/signup`);
  await expect(page.getByRole('heading', { level: 1, name: /Start your free trial/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start free trial' })).toBeVisible();
  await fillDetails(page, `closed-${Date.now()}@example.com`, 'Closed Gym');
  const form = page.getByRole('form', { name: 'Start your free trial' });
  await form.getByRole('button', { name: 'Start free trial' }).click();
  await expect(page.getByText(/not open yet/)).toBeVisible();
  await expect(page.getByLabel('Code')).toHaveCount(0);
});

test('billing on: someone under 18 is stopped before any code is sent, even with the box ticked', async ({ page }) => {
  await setBilling(true);
  try {
    await preview(page);
    await page.goto(`${SITE}/signup`);
    const form = page.getByRole('form', { name: 'Start your free trial' });
    await form.getByLabel('Your name').fill('Young Person');
    await form.getByLabel('Business name').fill('Too Young Fit');
    await form.getByLabel('Email').fill(`e2e-young-${randomUUID().slice(0, 8)}@t.local`);
    await form.getByLabel('Password').fill('a-good-long-password');
    await form.getByLabel('Date of birth').fill(`${new Date().getUTCFullYear() - 15}-04-04`);
    await form.getByLabel('I’m 18 or older').check();
    await expect(form.locator('input[name="cf-turnstile-response"]').last()).not.toHaveValue('', { timeout: 30_000 });
    await form.getByRole('button', { name: 'Start free trial' }).click();
    await expect(form.getByRole('status')).toHaveText('Sovafit is for adults 18 and over.', { timeout: 20_000 });
    await expect(page.getByRole('heading', { name: 'Check your email' })).toHaveCount(0);
  } finally {
    await setBilling(false);
  }
});

test('billing on: sign up, code, sign in, two-step set-up; a second sign-up gets a notice', async ({ page }) => {
  test.setTimeout(120_000);
  // Unique per run, also for runs that start in the same millisecond on two workers.
  const stamp = `${Date.now()}-${randomUUID().slice(0, 8)}`;
  const email = `e2e-signup-${stamp}@t.local`;
  const business = `E2E Signup ${stamp}`;
  const admin = serviceClient();
  // Its own visitor (a documentation-range address; Cloudflare sets this header in real use), so repeated runs don't
  // hit the per-visitor sign-up limit (5 an hour) that a production build applies.
  // Only on requests to the site itself: Cloudflare's Turnstile requests must stay untouched.
  const visitor = `198.51.100.${randomInt(1, 255)}`;
  await page.route(`${SITE}/**`, (route) => route.continue({ headers: { ...route.request().headers(), 'cf-connecting-ip': visitor } }));
  await setBilling(true);
  try {
    await preview(page);
    await page.goto(`${SITE}/signup`);
    await expect(page.getByRole('heading', { level: 1, name: /Start your free trial/ })).toBeVisible();

    const since = Date.now() - 2000;
    await fillDetails(page, email, business);
    const codeForm = page.getByRole('form', { name: 'Enter your code' });
    await expect(codeForm.getByRole('heading', { name: 'Check your email' })).toBeVisible({ timeout: 20_000 });
    const code = /\b(\d{6})\b/.exec(await mailText(email, 'is your Sovafit code', since))![1]!;

    await codeForm.getByLabel('Code').fill('000000' === code ? '111111' : '000000');
    await expect(codeForm.locator('input[name="cf-turnstile-response"]').last()).not.toHaveValue('', { timeout: 30_000 });
    await codeForm.getByRole('button', { name: 'Create my account' }).click();
    await expect(codeForm.getByRole('status')).toHaveText(/isn’t right/);

    await codeForm.getByLabel('Code').fill(code);
    await expect(codeForm.locator('input[name="cf-turnstile-response"]').last()).not.toHaveValue('', { timeout: 30_000 });
    await codeForm.getByRole('button', { name: 'Create my account' }).click();

    // On the coach site (another host: its own cookies); the email is not in the address.
    await page.waitForURL(`${WEB_URL}/sign-in?welcome=1`, { timeout: 30_000 });
    await expect(page.getByText('Your account is ready.')).toBeVisible();
    await page.getByLabel('Email').fill(email);
    await mailText(email, 'Welcome to Sovafit', since);

    const { data: ws } = await admin.from('workspaces').select('id').eq('name', business).single();
    const { data: owner } = await admin.from('workspace_members').select('user_id').eq('workspace_id', ws!.id).eq('role', 'owner').single();
    const { data: profile } = await admin.from('profiles').select('date_of_birth').eq('id', owner!.user_id).single();
    expect(profile?.date_of_birth).toBe('1988-06-01');
    const { data: billing } = await admin.from('workspace_billing').select('status, market, trial_ends_at').eq('workspace_id', ws!.id).single();
    expect(billing).toMatchObject({ status: 'trialing', market: 'usd' });
    const days = (Date.parse(billing!.trial_ends_at!) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThanOrEqual(30);

    await page.getByLabel('Password', { exact: true }).fill('a-good-long-password');
    const signIn = page.getByRole('button', { name: 'Continue', exact: true });
    await expect(signIn).toBeEnabled({ timeout: 30_000 });
    await signIn.click();
    // The two-step set-up every coach does first.
    await expect(page.getByRole('heading', { name: 'Check it’s you' })).toBeVisible({ timeout: 20_000 });

    // A second sign-up with the same address (another spelling of the same inbox is the same person) answers the
    // same way, and the email says there is already an account instead of giving a code.
    await page.goto(`${SITE}/signup`);
    const again = Date.now() - 1000;
    await fillDetails(page, email.toUpperCase(), `${business} again`);
    await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible({ timeout: 20_000 });
    expect(await mailText(email, 'You already have a Sovafit account', again)).toContain('/sign-in');
  } finally {
    await setBilling(false);
    const { data: ws } = await admin.from('workspaces').select('id').like('name', `E2E Signup ${stamp}%`);
    for (const w of ws ?? []) await admin.from('workspaces').delete().eq('id', w.id);
    const { data: users } = await admin.auth.admin.listUsers({ perPage: 1000 });
    const user = users?.users.find((u) => u.email === email);
    if (user) await admin.auth.admin.deleteUser(user.id);
  }
});
