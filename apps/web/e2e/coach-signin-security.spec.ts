import { execFileSync } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { TRUSTED_DEVICE_COOKIE } from '../src/lib/coach-security/tokens';
import { WEB_URL, popUpStill, proveEmail, serviceClient, signInReady, submitSignIn, expectHome } from './helpers';
import { shots } from './sign-out-shots';
import { standInTurnstile } from './turnstile';

// Coach sign-in security (mockups SEC1–SEC3), at iPhone (390), iPad (820) and desktop (1280) widths. Every coach here
// is new, signs in through the real form (Turnstile test keys) and goes through the real two-step screens. The rule
// itself is unit-tested in src/lib/coach-security/rule.test.ts; requireCoach and the proxy in their own unit tests.

const PASSWORD = 'security-e2e-password-1';
const SHOTS = process.env.SIGNIN_SHOTS_DIR ?? '';
const admin = serviceClient();

/** RFC 6238 code (SHA-1, 30 s, 6 digits) for a base32 secret: what an authenticator app shows. */
function totp(secret: string, at = Date.now()): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of secret.replace(/[\s=]/g, '').toUpperCase()) bits += alphabet.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 1000 / 30)));
  const h = createHmac('sha1', key).update(counter).digest();
  const o = h[h.length - 1]! & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** GoTrue refuses a code it has just accepted for this factor; wait for the next 30-second window. */
async function freshCode(secret: string, used: Set<string>): Promise<string> {
  for (;;) {
    const code = totp(secret);
    if (!used.has(code)) {
      used.add(code);
      return code;
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  const w = page.viewportSize()?.width ?? 0;
  await page.screenshot({ path: join(SHOTS, `${w}-${name}.png`), fullPage: true });
}

type Coach = { id: string; email: string; workspaceId: string };

async function newCoach(tag: string): Promise<Coach> {
  const email = `sec-${tag}-${randomUUID().slice(0, 8)}@example.test`;
  const u = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true, user_metadata: { first_name: 'Leo', last_name: 'Brand' } });
  if (u.error) throw u.error;
  const ws = await admin.from('workspaces').insert({ name: `Sec ${tag}` }).select('id').single();
  if (ws.error) throw ws.error;
  const m = await admin.from('workspace_members').insert({ workspace_id: ws.data.id, user_id: u.data.user.id, role: 'owner' });
  if (m.error) throw m.error;
  return { id: u.data.user.id, email, workspaceId: ws.data.id };
}

async function removeCoach(c: Coach) {
  await admin.from('workspaces').delete().eq('id', c.workspaceId);
  await admin.auth.admin.deleteUser(c.id);
}

async function passwordSignIn(page: Page, email: string) {
  await standInTurnstile(page);
  await page.goto('/sign-in');
  await signInReady(page);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await submitSignIn(page);
}

async function signOut(page: Page) {
  await page.request.post('/auth/sign-out', { maxRedirects: 0 });
}

/** SEC2 with the authenticator app: returns the TOTP secret and the recovery codes shown. */
async function setUpAuthenticator(page: Page, used: Set<string>, recovery = false, email?: string): Promise<{ secret: string; codes: string[] }> {
  await expect(page).toHaveURL(/\/security\/setup/);
  if (!recovery) {
    // The first set-up starts with a code to the account's email (a password alone can't set two-step up).
    await shot(page, 'sec2-email');
    await proveEmail(page, email!);
  }
  await expect(page.getByRole('heading', { name: 'Secure your account' })).toBeVisible();
  if (recovery) await expect(page.getByText('You used a recovery code. Set up a new way to sign in.')).toBeVisible();
  await shot(page, recovery ? 'sec2-pick-after-recovery' : 'sec2-pick');
  await page.getByRole('button', { name: /Authenticator app/ }).click();
  await expect(page.getByRole('heading', { name: 'Authenticator app' })).toBeVisible();
  const secret = (await page.getByTestId('totp-secret').textContent())!.replace(/\s/g, '');
  await expect(page.getByRole('img', { name: 'QR code for your authenticator app' })).toBeVisible();
  await shot(page, 'sec2-authenticator');
  await page.getByLabel('6-digit code').fill(await freshCode(secret, used));
  await page.getByRole('button', { name: 'Verify' }).click();

  await expect(page.getByRole('heading', { name: 'Recovery codes' })).toBeVisible();
  const list = page.getByRole('list', { name: 'Recovery codes' });
  await expect(list.getByRole('listitem')).toHaveCount(10);
  const codes = (await list.getByRole('listitem').allTextContents()).map((c) => c.trim());
  for (const c of codes) expect(c).toMatch(/^[a-z0-9]{4}-[a-z0-9]{4}$/);
  // "I saved them" unlocks only after Copy or Download.
  const saved = page.getByRole('button', { name: 'I saved them' });
  await expect(saved).toBeDisabled();
  await shot(page, 'sec2-codes');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download' }).click();
  expect((await download).suggestedFilename()).toBe('sovafit-recovery-codes.txt');
  await expect(saved).toBeEnabled();
  await saved.click();
  return { secret, codes };
}

async function trustedCookie(context: BrowserContext) {
  return (await context.cookies(WEB_URL)).find((c) => c.name === TRUSTED_DEVICE_COOKIE);
}

for (const [label, viewport] of [
  ['iPhone', { width: 390, height: 844 }],
  ['iPad', { width: 820, height: 1180 }],
  ['desktop', { width: 1280, height: 860 }],
] as const) {
  test.describe(`coach sign-in security · ${label}`, () => {
    test.use({ viewport });
    // Some steps wait for the authenticator's next 30-second code.
    test.setTimeout(120_000);

    test('first sign-in: required set-up with the authenticator app and recovery codes; password + code next time; trust this device', async ({ page }) => {
      const coach = await newCoach('setup');
      const used = new Set<string>();
      try {
        await page.goto('/sign-in');
        await expect(page.getByRole('button', { name: 'Sign in with passkey' })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Continue' })).toBeVisible();
        await shot(page, 'sec1-sign-in');
        await passwordSignIn(page, coach.email);

        // No skip: the coach site stays locked until the set-up is done.
        await expect(page).toHaveURL(/\/security\/setup/);
        await page.goto('/clients');
        await expect(page).toHaveURL(/\/security\/setup\?next=%2Fclients$/);

        const { secret } = await setUpAuthenticator(page, used, false, coach.email);
        await expect(page).toHaveURL(/\/clients$/);
        const state = await admin.from('coach_security').select('codes_generated_at, totp_factor_id, last_signin_method').eq('user_id', coach.id).single();
        expect(state.data?.codes_generated_at).toBeTruthy();
        expect(state.data?.totp_factor_id).toBeTruthy();
        const codes = await admin.from('coach_recovery_codes').select('code_hash, used_at').eq('user_id', coach.id);
        expect(codes.data).toHaveLength(10);
        for (const c of codes.data ?? []) expect(c.code_hash).toMatch(/^[0-9a-f]{64}$/);

        // Next sign-in: password, then the code step (SEC1), with "Trust this device".
        await signOut(page);
        await passwordSignIn(page, coach.email);
        await expect(page).toHaveURL(/\/security\/verify$/);
        await expect(page.getByRole('heading', { name: 'Enter code' })).toBeVisible();
        await expect(page.getByLabel('Trust this device for 30 days')).toBeChecked();
        await shot(page, 'sec1-code');
        await page.getByLabel('6-digit code').fill('000000');
        await page.getByRole('button', { name: 'Verify' }).click();
        await expect(page.getByText("That code didn't work.")).toBeVisible();
        await page.getByLabel('6-digit code').fill(await freshCode(secret, used));
        await page.getByRole('button', { name: 'Verify' }).click();
        await expectHome(page);
        const cookie = await trustedCookie(page.context());
        expect(cookie?.httpOnly).toBe(true);
        expect(cookie?.sameSite).toBe('Lax');
        expect((cookie?.expires ?? 0) * 1000 - Date.now()).toBeGreaterThan(29 * 24 * 3600 * 1000);

        // Trusted: the password alone is enough on this browser for 30 days.
        await signOut(page);
        await passwordSignIn(page, coach.email);
        await expectHome(page);
        const last = await admin.from('coach_security').select('last_signin_method').eq('user_id', coach.id).single();
        expect(last.data?.last_signin_method).toBe('trusted_device');
      } finally {
        await removeCoach(coach);
      }
    });

    test('a recovery code signs in once, removes the lost authenticator and forces a new set-up', async ({ browser }) => {
      const coach = await newCoach('recovery');
      const used = new Set<string>();
      const context = await browser.newContext({ viewport, baseURL: WEB_URL });
      const page = await context.newPage();
      try {
        await passwordSignIn(page, coach.email);
        const first = await setUpAuthenticator(page, used, false, coach.email);
        await expectHome(page);
        // Another browser that signed in with password + code and trusted itself: the recovery code must end it.
        const other = await browser.newContext({ viewport, baseURL: WEB_URL });
        const otherPage = await other.newPage();
        await passwordSignIn(otherPage, coach.email);
        await otherPage.getByLabel('6-digit code').fill(await freshCode(first.secret, used));
        await otherPage.getByRole('button', { name: 'Verify' }).click();
        await expectHome(otherPage);
        const oldFactor = (await admin.from('coach_security').select('totp_factor_id').eq('user_id', coach.id).single()).data?.totp_factor_id;

        // "Lost my phone": a new browser (no trusted device), password, then "Use a recovery code".
        await context.clearCookies();
        await passwordSignIn(page, coach.email);
        await expect(page).toHaveURL(/\/security\/verify$/);
        await page.getByRole('link', { name: 'Use a recovery code' }).click();
        await expect(page.getByRole('heading', { name: 'Recovery code' })).toBeVisible();
        await shot(page, 'sec1-recovery');
        await page.getByLabel('Recovery code').fill('zzzz-zzzz');
        await page.getByRole('button', { name: 'Continue' }).click();
        await expect(page.getByText("That recovery code didn't work.")).toBeVisible();
        await page.getByLabel('Recovery code').fill(first.codes[3]!.toUpperCase().replace('-', ' '));
        await page.getByRole('button', { name: 'Continue' }).click();

        // Only the set-up is open now; the coach site stays locked until a new method and new codes are saved.
        await expect(page).toHaveURL(/\/security\/setup$/);
        await page.goto('/home');
        await expect(page).toHaveURL(/\/security\/setup/);
        const factors = await admin.auth.admin.mfa.listFactors({ userId: coach.id });
        expect(factors.data?.factors.filter((f) => f.factor_type === 'totp' && f.status === 'verified')).toHaveLength(0);
        // The other browser is out: its session ended and its trusted device no longer counts.
        await otherPage.goto('/home');
        await expect(otherPage).toHaveURL(/\/sign-in/);
        await other.close();

        const second = await setUpAuthenticator(page, used, true);
        await expectHome(page);
        expect(second.codes).not.toEqual(first.codes);
        const newFactor = (await admin.from('coach_security').select('totp_factor_id').eq('user_id', coach.id).single()).data?.totp_factor_id;
        expect(newFactor).toBeTruthy();
        expect(newFactor).not.toBe(oldFactor);

        // The old codes are gone: the second-from-last old code no longer works.
        await context.clearCookies();
        await passwordSignIn(page, coach.email);
        await page.getByRole('link', { name: 'Use a recovery code' }).click();
        await page.getByLabel('Recovery code').fill(first.codes[5]!);
        await page.getByRole('button', { name: 'Continue' }).click();
        await expect(page.getByText("That recovery code didn't work.")).toBeVisible();
      } finally {
        await context.close();
        await removeCoach(coach);
      }
    });

    test('five wrong codes lock code entry for 15 minutes', async ({ page }) => {
      test.skip(label !== 'desktop', 'Behaviour, not layout: once is enough.');
      const coach = await newCoach('lock');
      const used = new Set<string>();
      try {
        await passwordSignIn(page, coach.email);
        await setUpAuthenticator(page, used, false, coach.email);
        await expectHome(page);
        await page.context().clearCookies();
        await passwordSignIn(page, coach.email);
        for (let i = 0; i < 4; i++) {
          await page.getByLabel('6-digit code').fill('000000');
          await page.getByRole('button', { name: 'Verify' }).click();
          await expect(page.getByText("That code didn't work.")).toBeVisible();
        }
        await page.getByLabel('6-digit code').fill('000000');
        await page.getByRole('button', { name: 'Verify' }).click();
        await expect(page.getByText('Too many wrong codes.')).toBeVisible();
        // Even a right code (or a recovery code) is refused while locked.
        await page.getByLabel('6-digit code').fill('123456');
        await page.getByRole('button', { name: 'Verify' }).click();
        await expect(page.getByText('Too many wrong codes.')).toBeVisible();
        const events = await admin.from('coach_security_events').select('kind').eq('user_id', coach.id);
        expect(events.data?.map((e) => e.kind)).toContain('locked');
      } finally {
        await removeCoach(coach);
      }
    });

    test('a coach with only a password is stopped on every coach page and in server actions', async ({ browser }) => {
      const coach = await newCoach('blocked');
      const used = new Set<string>();
      const context = await browser.newContext({ viewport, baseURL: WEB_URL });
      const page = await context.newPage();
      try {
        await passwordSignIn(page, coach.email);
        await setUpAuthenticator(page, used, false, coach.email);
        await expectHome(page);

        // Capture a real server action (Profile › save details) from the secure session.
        await page.goto('/profile');
        const sent = page.waitForRequest((r) => r.method() === 'POST' && Boolean(r.headers()['next-action']));
        await page.getByLabel('First name').fill('Secure');
        await page.getByRole('button', { name: 'Save', exact: true }).click();
        const action = await sent;
        await expect(page.getByText('All changes saved')).toBeVisible();

        // Now a password-only session: same browser, new sign-in, no trusted device, no code.
        await context.clearCookies();
        await passwordSignIn(page, coach.email);
        await expect(page).toHaveURL(/\/security\/verify$/);
        for (const path of ['/home', '/clients', '/profile', '/messages', '/help', '/workouts', '/nutrition/recipes']) {
          await page.goto(path);
          await expect(page, path).toHaveURL(/\/security\/verify(\?next=%2F|$)/);
        }

        // Replaying the action with the password-only session does nothing: requireCoach redirects it.
        const body = action.postData()!.replace('Secure', 'Intruder');
        const res = await page.request.post(action.url(), {
          headers: { 'next-action': action.headers()['next-action']!, 'content-type': action.headers()['content-type']!, accept: 'text/x-component' },
          data: body,
          maxRedirects: 0,
        });
        expect(res.status()).toBeLessThan(500);
        expect(res.headers()['x-action-redirect'] ?? '').toMatch(/^\/security\/verify/);
        const profile = await admin.from('profiles').select('first_name').eq('id', coach.id).single();
        expect(profile.data?.first_name).toBe('Secure');
      } finally {
        await context.close();
        await removeCoach(coach);
      }
    });
  });
}

/**
 * Is passkey sign-in switched on in this Supabase (Auth v2.188+ with passkeys enabled)? The pinned CLI's older Auth has
 * none, so these tests skip in the normal run. CI's "Passkey tests" step (e2e.yml) swaps in a newer Auth and sets
 * E2E_PASSKEYS=required: there a stack without passkeys is a failure, never a skip.
 */
async function passkeysEnabled(): Promise<boolean> {
  const res = await fetch(`${process.env.SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: process.env.SUPABASE_ANON_KEY! } });
  const enabled = ((await res.json()) as { passkeys_enabled?: boolean }).passkeys_enabled === true;
  if (process.env.E2E_PASSKEYS === 'required') expect(enabled, 'this run needs a Supabase with passkeys on').toBe(true);
  return enabled;
}

/**
 * Chromium's virtual WebAuthn authenticator: the built-in one (like Face ID that always says yes), or a security key
 * standing in for a second device (Chrome allows one built-in authenticator).
 */
async function virtualAuthenticator(page: Page, transport: 'internal' | 'usb' = 'internal') {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport, hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
}

for (const [label, viewport] of [
  ['iPhone', { width: 390, height: 844 }],
  ['iPad', { width: 820, height: 1180 }],
  ['desktop', { width: 1280, height: 860 }],
] as const) {
  test.describe(`Profile › Sign-in security · ${label}`, () => {
    test.use({ viewport });
    test.setTimeout(120_000);

    test('the card shows the set-up; New codes replaces the codes; Sign out everywhere ends sessions and trusted devices', async ({ page, browser }) => {
      const coach = await newCoach('card');
      const used = new Set<string>();
      try {
        await passwordSignIn(page, coach.email);
        const first = await setUpAuthenticator(page, used, false, coach.email);
        await expectHome(page);
        // A second sign-in with "Trust this device", so there is a trusted device to forget.
        await signOut(page);
        await passwordSignIn(page, coach.email);
        await page.getByLabel('6-digit code').fill(await freshCode(first.secret, used));
        await page.getByRole('button', { name: 'Verify' }).click();
        await expectHome(page);

        await page.goto('/profile');
        const card = page.getByRole('region', { name: 'Sign-in security' });
        await expect(card).toBeVisible();
        await expect(card.getByText('10 of 10 left')).toBeVisible();
        await expect(card.getByRole('switch', { name: 'Authenticator app' })).toHaveAttribute('aria-checked', 'true');
        await expect(card.getByText('1 · for 30 days')).toBeVisible();
        await card.scrollIntoViewIfNeeded();
        await shot(page, 'sec3-card');

        // New codes: asks first, then shows ten new ones; the old ones stop working.
        await card.getByRole('button', { name: 'New codes' }).click();
        const dialog = page.getByRole('dialog', { name: 'Make new recovery codes?' });
        await dialog.getByRole('button', { name: 'Make new codes' }).click();
        const codesDialog = page.getByRole('dialog', { name: 'Recovery codes' });
        await expect(codesDialog.getByRole('listitem')).toHaveCount(10);
        await shot(page, 'sec3-new-codes');
        await codesDialog.getByRole('button', { name: 'Download' }).click();
        await codesDialog.getByRole('button', { name: 'I saved them' }).click();
        await expect(codesDialog).toBeHidden();
        const hashes = await admin.from('coach_recovery_codes').select('code_hash').eq('user_id', coach.id);
        expect(hashes.data).toHaveLength(10);

        // Sign out everywhere: this browser is signed out, and the trusted device asks for a code again. It says so first
        // when a workout isn't saved, and then removes it. Another browser of this coach was never asked. Its token is
        // refused before the site can tell that apart from a session that ran out, so there everything is kept (the
        // other case, "You were signed out", is in sign-out-question.spec).
        const keepWork = (p: Page) => p.evaluate((id) => {
          localStorage.setItem(`sovafit:workout-draft:${id}:w1`, JSON.stringify({ userId: id, savedAt: Date.now(), base: 'b', doc: { name: 'Legs' } }));
          sessionStorage.setItem(`ct-message-draft:${id}:c1`, 'See you Monday');
        }, coach.id);
        const workLeft = (p: Page) => p.evaluate((id) => [localStorage.getItem(`sovafit:workout-draft:${id}:w1`), sessionStorage.getItem(`ct-message-draft:${id}:c1`)].map(Boolean), coach.id);
        const elsewhere = await browser.newContext({ viewport, baseURL: WEB_URL, storageState: { cookies: await page.context().cookies(), origins: [] } });
        const otherPage = await elsewhere.newPage();
        await otherPage.goto('/profile');
        await expect(otherPage.getByRole('region', { name: 'Sign-in security' })).toBeVisible();
        await keepWork(otherPage);
        await keepWork(page);
        await card.getByRole('button', { name: 'Sign out everywhere' }).click();
        const confirm = page.getByRole('alertdialog', { name: 'Sign out everywhere?' });
        await expect(confirm).toContainText("Some workout changes on this device aren't saved yet. Signing out removes them.");
        await shot(page, 'sec3-sign-out-everywhere');
        await popUpStill(confirm);
        await confirm.getByRole('button', { name: 'Sign out everywhere' }).click();
        await expect(page).toHaveURL(/\/sign-in\?error=signed-out$/);
        await expect(page.getByText('You were signed out on every device.')).toBeVisible();
        await expect.poll(() => workLeft(page)).toEqual([false, false]);
        // Once per sign-out: work typed after it survives a reload of that same page.
        await keepWork(page);
        await page.reload();
        await expect(page.getByText('You were signed out on every device.')).toBeVisible();
        await signInReady(page);
        expect(await workLeft(page)).toEqual([true, true]);
        await otherPage.goto('/clients');
        await expect(otherPage).toHaveURL(/\/sign-in\?next=%2Fclients$/);
        await expect(otherPage.getByLabel('Email')).toBeVisible();
        expect(await workLeft(otherPage)).toEqual([true, true]);
        await elsewhere.close();
        expect(await trustedCookie(page.context())).toBeUndefined();
        const epoch = await admin.from('coach_security').select('device_epoch').eq('user_id', coach.id).single();
        expect(epoch.data?.device_epoch).toBe(1);
        await passwordSignIn(page, coach.email);
        await expect(page).toHaveURL(/\/security\/verify$/);
        // "Back" at the code step signs out, so it asks about that work first.
        const back = page.getByRole('button', { name: 'Back', exact: true });
        const ask = page.getByRole('dialog', { name: 'Sign out?' });
        await back.click();
        await expect(ask).toContainText("Some workout changes on this device aren't saved yet. Signing out removes them.");
        await shots(page, 'code-step', ask);
        await popUpStill(ask);
        await ask.getByRole('button', { name: 'Stay signed in' }).click();
        await expect(page).toHaveURL(/\/security\/verify$/);
        expect(await workLeft(page)).toEqual([true, true]);
        await back.click();
        await popUpStill(ask);
        await ask.getByRole('button', { name: 'Sign out', exact: true }).click();
        await expect(page).toHaveURL(/\/sign-in$/);
        expect(await workLeft(page)).toEqual([false, false]);
      } finally {
        await removeCoach(coach);
      }
    });

    test('passkeys: set up with Face ID, sign in with it, add one in Profile, authenticator off', async ({ page }) => {
      test.skip(!(await passkeysEnabled()), 'This Supabase has no passkeys; CI runs these in its "Passkey tests" step.');
      await virtualAuthenticator(page);
      const coach = await newCoach('passkey');
      try {
        // First set-up with a passkey (SEC2 "Face ID / Touch ID", recommended).
        await passwordSignIn(page, coach.email);
        await proveEmail(page, coach.email);
        await page.getByRole('button', { name: /Face ID \/ Touch ID/ }).click();
        await expect(page.getByRole('heading', { name: 'Recovery codes' })).toBeVisible();
        await page.getByRole('button', { name: 'Download' }).click();
        await page.getByRole('button', { name: 'I saved them' }).click();
        await expectHome(page);
        const approved = await admin.from('coach_passkeys').select('passkey_id, friendly_name').eq('user_id', coach.id);
        expect(approved.data).toHaveLength(1);

        // "Sign in with passkey" skips both the password and the code.
        await signOut(page);
        await page.goto('/sign-in');
        await page.getByRole('button', { name: 'Sign in with passkey' }).click();
        await expectHome(page);
        const last = await admin.from('coach_security').select('last_signin_method').eq('user_id', coach.id).single();
        expect(last.data?.last_signin_method).toBe('passkey');

        // A password-only sign-in of a passkey-only coach gets "Use your passkey", not a code box.
        await page.context().clearCookies();
        await passwordSignIn(page, coach.email);
        await expect(page.getByRole('heading', { name: 'Use your passkey' })).toBeVisible();
        await shot(page, 'sec1-use-passkey');
        await page.getByRole('button', { name: 'Sign in with passkey' }).click();
        await expectHome(page);

        // Profile: the only method can't be removed; add a second passkey, then the first can go.
        await page.goto('/profile');
        const card = page.getByRole('region', { name: 'Sign-in security' });
        await expect(card.getByRole('button', { name: /^Remove / })).toBeDisabled();
        // A second device (the browser won't make two passkeys for one account on the same authenticator).
        await virtualAuthenticator(page, 'usb');
        await card.getByRole('button', { name: '+ Add passkey' }).click();
        await expect(card.getByRole('button', { name: /^Remove / })).toHaveCount(2);
        await card.scrollIntoViewIfNeeded();
        await shot(page, 'sec3-card-passkeys');
        await card.getByRole('button', { name: /^Remove / }).first().click();
        await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click();
        await expect(card.getByRole('button', { name: /^Remove / })).toHaveCount(1);
        const left = await admin.from('coach_passkeys').select('passkey_id').eq('user_id', coach.id);
        expect(left.data).toHaveLength(1);

        // Authenticator app on (QR + first code in the pop-up), then off again (a passkey stays).
        const toggle = card.getByRole('switch', { name: 'Authenticator app' });
        await expect(toggle).toHaveAttribute('aria-checked', 'false');
        await toggle.click();
        const enrol = page.getByRole('dialog', { name: 'Authenticator app' });
        const secret = (await enrol.getByTestId('totp-secret').textContent())!.replace(/\s/g, '');
        await enrol.getByLabel('6-digit code').fill(totp(secret));
        await enrol.getByRole('button', { name: 'Verify' }).click();
        await expect(enrol).toBeHidden();
        await expect(toggle).toHaveAttribute('aria-checked', 'true');
        await toggle.click();
        await page.getByRole('alertdialog', { name: 'Turn off the authenticator app?' }).getByRole('button', { name: 'Turn off' }).click();
        await expect(toggle).toHaveAttribute('aria-checked', 'false');
        // Still signed in and secure after removing the method this session may have used.
        await page.goto('/clients');
        await expect(page).toHaveURL(/\/clients$/);
      } finally {
        await removeCoach(coach);
      }
    });
  });
}

// The code step before React takes over the page (production log: a code typed then went into the address with a plain
// GET, never reached Supabase, and the coach was stuck). Behaviour, not layout: desktop only.
test.describe('code step before the page script loads', () => {
  test.setTimeout(120_000);

  test('nothing is sent before the page is ready; a code typed then is kept and works; a code in the address goes', async ({ browser }) => {
    const coach = await newCoach('hydrate');
    const used = new Set<string>();
    const context = await browser.newContext({ baseURL: WEB_URL });
    const page = await context.newPage();
    try {
      await passwordSignIn(page, coach.email);
      const { secret } = await setUpAuthenticator(page, used, false, coach.email);
      await expectHome(page);
      await context.clearCookies();
      await passwordSignIn(page, coach.email);
      await expect(page).toHaveURL(/\/security\/verify$/);
      const session = await context.storageState();

      // No script at all: Verify is disabled, Enter does nothing, nothing goes into the address.
      const noJs = await browser.newContext({ baseURL: WEB_URL, javaScriptEnabled: false, storageState: session });
      const bare = await noJs.newPage();
      await bare.goto('/security/verify');
      const form = bare.locator('form[method="post"]').filter({ has: bare.getByLabel('6-digit code') });
      await expect(form).toBeVisible();
      await expect(form).not.toHaveAttribute('data-hydrated');
      await expect(bare.getByRole('button', { name: 'Verify' })).toBeDisabled();
      await bare.getByLabel('6-digit code').fill('123456');
      await bare.getByLabel('6-digit code').press('Enter');
      await bare.waitForTimeout(500);
      await expect(bare).toHaveURL(/\/security\/verify$/);
      // The post fallback (if a browser sent it anyway) just shows the page again: no error, no code in the address.
      const posted = await bare.request.post('/security/verify', { form: { code: '123456', trust: 'on' }, maxRedirects: 0 });
      expect(posted.status()).toBeLessThan(400);
      await noJs.close();

      // A code left in the address goes once the page is ready (the rest of the address stays).
      await page.goto('/security/verify?code=123456');
      await expect(page.locator('form[data-hydrated]')).toBeVisible();
      await expect(page).toHaveURL(/\/security\/verify$/);
      // The staging smoke watches for an error on this step with [role="alert"][data-error-code] (only ErrorText has
      // it): Next's route announcer is also role="alert", in an open shadow root that Playwright's CSS pierces.
      await expect(page.locator('[role="alert"]').first()).toBeAttached();
      await expect(page.locator('[role="alert"][data-error-code]')).toHaveCount(0);

      // The page's script held back: the code is typed (and the box unticked) before React takes over, Verify only
      // after. The typed code is what gets sent (not React's empty state), and it signs in.
      let release!: () => void;
      const held = new Promise<void>((r) => (release = r));
      await page.route('**/_next/static/chunks/**', async (route) => {
        await held;
        await route.continue();
      });
      await page.goto('/security/verify', { waitUntil: 'commit' });
      await expect(page.getByLabel('6-digit code')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Verify' })).toBeDisabled();
      await page.getByLabel('6-digit code').fill(await freshCode(secret, used));
      // force: the page is still loading (its scripts are held), so Playwright's "stable" wait never settles.
      await page.getByLabel('Trust this device for 30 days').uncheck({ force: true });
      await expect(page.getByLabel('Trust this device for 30 days')).not.toBeChecked();
      release();
      await expect(page.locator('form[data-hydrated]')).toBeVisible({ timeout: 30_000 });
      await page.unroute('**/_next/static/chunks/**');
      await expect(page.getByLabel('6-digit code')).not.toHaveValue('');
      await expect(page.getByLabel('Trust this device for 30 days')).not.toBeChecked();
      await page.getByRole('button', { name: 'Verify' }).click();
      await expectHome(page);
      expect(await trustedCookie(context), 'the box unticked before the page was ready still counts').toBeUndefined();
    } finally {
      await context.close();
      await removeCoach(coach);
    }
  });
});

test.describe('passkeys: someone with only the password', () => {
  test.setTimeout(120_000);

  test('a passkey added straight through the Supabase API (no Sovafit set-up) is removed and does not sign in', async ({ browser }) => {
    test.skip(!(await passkeysEnabled()), 'This Supabase has no passkeys; CI runs these in its "Passkey tests" step.');
    const coach = await newCoach('intruder');
    // The coach sets up a passkey on their own device.
    const own = await browser.newContext({ baseURL: WEB_URL });
    const ownPage = await own.newPage();
    await virtualAuthenticator(ownPage);
    // Someone else, with the password, on another computer.
    const other = await browser.newContext({ baseURL: WEB_URL });
    const page = await other.newPage();
    await virtualAuthenticator(page);
    try {
      await passwordSignIn(ownPage, coach.email);
      await proveEmail(ownPage, coach.email);
      await ownPage.getByRole('button', { name: /Face ID \/ Touch ID/ }).click();
      await ownPage.getByRole('button', { name: 'Download' }).click();
      await ownPage.getByRole('button', { name: 'I saved them' }).click();
      await expectHome(ownPage);

      // Supabase lets a password-only session add a passkey to an account without an authenticator app. The intruder
      // does exactly that with the public API from a page on this site (the passkey's origin must match).
      await page.goto('/sign-in');
      await page.addScriptTag({ path: require.resolve('@supabase/supabase-js/dist/umd/supabase.js') });
      const registered = await page.evaluate(
        async ({ url, key, email, password }) => {
          const sb = (window as unknown as { supabase: typeof import('@supabase/supabase-js') }).supabase.createClient(url, key, { auth: { persistSession: false } });
          const signedIn = await sb.auth.signInWithPassword({ email, password });
          if (signedIn.error) return `sign-in: ${signedIn.error.message}`;
          const r = await sb.auth.registerPasskey();
          return r.error ? `register: ${r.error.message}` : 'ok';
        },
        { url: process.env.SUPABASE_URL!, key: process.env.SUPABASE_ANON_KEY!, email: coach.email, password: PASSWORD },
      );
      expect(registered).toBe('ok');
      expect((await admin.auth.admin.passkey.listPasskeys({ userId: coach.id })).data).toHaveLength(2);

      // Their passkey signs them in to Supabase, but the coach site's method check removes it and ends the session.
      await page.goto('/sign-in');
      await page.getByRole('button', { name: 'Sign in with passkey' }).click();
      await expect(page).toHaveURL(/\/sign-in\?error=method-removed$/);
      await expect(page.getByText('added to your account outside Sovafit')).toBeVisible();
      await page.goto('/home');
      await expect(page).toHaveURL(/\/sign-in/);
      const left = (await admin.auth.admin.passkey.listPasskeys({ userId: coach.id })).data ?? [];
      const approved = (await admin.from('coach_passkeys').select('passkey_id').eq('user_id', coach.id)).data ?? [];
      expect(left.map((p) => p.id)).toEqual(approved.map((p) => p.passkey_id));

      // The coach's own passkey still works.
      await ownPage.context().clearCookies();
      await ownPage.goto('/sign-in');
      await ownPage.getByRole('button', { name: 'Sign in with passkey' }).click();
      await expectHome(ownPage);
    } finally {
      await own.close();
      await other.close();
      await removeCoach(coach);
    }
  });
});

/** SQL as postgres in this checkout's local database (the service role can't write admin_users). */
function sql(statement: string): string {
  const project = /^project_id = "(.+)"$/m.exec(readFileSync(join(__dirname, '..', '..', '..', 'supabase', 'config.toml'), 'utf8'))?.[1];
  return execFileSync('docker', ['exec', '-i', `supabase_db_${project}`, 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-tA', '-c', statement], { encoding: 'utf8' }).trim();
}

test.describe('password reset with two-step on', () => {
  test.setTimeout(120_000);

  test('a coach with the authenticator app: reset link, then the code, then the new password works', async ({ page }) => {
    const coach = await newCoach('reset');
    const used = new Set<string>();
    const NEW = 'security-e2e-reset-2';
    try {
      await passwordSignIn(page, coach.email);
      const { secret } = await setUpAuthenticator(page, used, false, coach.email);
      await expectHome(page);
      await signOut(page);
      await page.context().clearCookies();

      const link = await admin.auth.admin.generateLink({ type: 'recovery', email: coach.email });
      if (link.error) throw link.error;
      await page.goto(`/auth/confirm?token_hash=${link.data.properties.hashed_token}&type=recovery&next=/set-password`);
      await page.getByRole('button', { name: 'Continue' }).click();
      await expect(page).toHaveURL(/\/set-password$/);
      await page.getByLabel('New password', { exact: true }).fill(NEW);
      await page.getByLabel('Confirm password').fill(NEW);
      await page.getByRole('button', { name: 'Set password' }).click();
      // Supabase wants the authenticator code (AAL2) before a new password.
      await page.getByRole('link', { name: 'Enter your code' }).click();
      await expect(page).toHaveURL(/\/security\/verify/);
      await page.getByLabel('6-digit code').fill(await freshCode(secret, used));
      await page.getByRole('button', { name: 'Verify' }).click();
      await expect(page).toHaveURL(/\/set-password$/);
      await page.getByLabel('New password', { exact: true }).fill(NEW);
      await page.getByLabel('Confirm password').fill(NEW);
      await page.getByRole('button', { name: 'Set password' }).click();
      await expect(page).not.toHaveURL(/\/set-password/, { timeout: 15_000 });

      // The new password signs in (then the code step, as always).
      await signOut(page);
      await page.context().clearCookies();
      await standInTurnstile(page);
      await page.goto('/sign-in');
      await signInReady(page);
      await page.getByLabel('Email').fill(coach.email);
      await page.getByLabel('Password', { exact: true }).fill(NEW);
      await submitSignIn(page);
      await expect(page).toHaveURL(/\/security\/verify/);
    } finally {
      await removeCoach(coach);
    }
  });

  test('on a trusted device: the reset link still asks for the code (no loop back to set-password)', async ({ page }) => {
    const coach = await newCoach('resettd');
    const used = new Set<string>();
    const NEW = 'security-e2e-reset-3';
    try {
      await passwordSignIn(page, coach.email);
      const { secret } = await setUpAuthenticator(page, used, false, coach.email);
      await expectHome(page);
      // A second sign-in with "Trust this device" (ticked by default), so this browser is a trusted device.
      await signOut(page);
      await passwordSignIn(page, coach.email);
      await page.getByLabel('6-digit code').fill(await freshCode(secret, used));
      await page.getByRole('button', { name: 'Verify' }).click();
      await expectHome(page);
      await signOut(page);
      expect(await trustedCookie(page.context())).toBeTruthy();

      const link = await admin.auth.admin.generateLink({ type: 'recovery', email: coach.email });
      if (link.error) throw link.error;
      await page.goto(`/auth/confirm?token_hash=${link.data.properties.hashed_token}&type=recovery&next=/set-password`);
      await page.getByRole('button', { name: 'Continue' }).click();
      await expect(page).toHaveURL(/\/set-password$/);
      await page.getByLabel('New password', { exact: true }).fill(NEW);
      await page.getByLabel('Confirm password').fill(NEW);
      await page.getByRole('button', { name: 'Set password' }).click();
      await page.getByRole('link', { name: 'Enter your code' }).click();
      await expect(page).toHaveURL(/\/security\/verify/);
      await page.getByLabel('6-digit code').fill(await freshCode(secret, used));
      await page.getByRole('button', { name: 'Verify' }).click();
      await expect(page).toHaveURL(/\/set-password$/);
      await page.getByLabel('New password', { exact: true }).fill(NEW);
      await page.getByLabel('Confirm password').fill(NEW);
      await page.getByRole('button', { name: 'Set password' }).click();
      await expect(page).not.toHaveURL(/\/set-password/, { timeout: 15_000 });
    } finally {
      await removeCoach(coach);
    }
  });
});

test.describe('changing sign-in methods needs a fresh check', () => {
  test.setTimeout(120_000);

  test('without a code checked in the last 10 minutes, New codes asks for one first (server-checked)', async ({ page }) => {
    const coach = await newCoach('fresh');
    const used = new Set<string>();
    try {
      await passwordSignIn(page, coach.email);
      const { secret } = await setUpAuthenticator(page, used, false, coach.email);
      await expectHome(page);
      // As if the last code was more than 10 minutes ago.
      await page.context().clearCookies({ name: 'ct_fresh_proof' });
      await page.goto('/profile');
      const card = page.getByRole('region', { name: 'Sign-in security' });
      await card.getByRole('button', { name: 'New codes' }).click();
      const step = page.getByRole('dialog', { name: 'Enter your code' });
      await expect(step.getByText('To change how you sign in')).toBeVisible();
      await step.getByLabel('6-digit code').fill(await freshCode(secret, used));
      await step.getByRole('button', { name: 'Continue' }).click();
      await page.getByRole('dialog', { name: 'Make new recovery codes?' }).getByRole('button', { name: 'Make new codes' }).click();
      await expect(page.getByRole('dialog', { name: 'Recovery codes' }).getByRole('listitem')).toHaveCount(10);
    } finally {
      await removeCoach(coach);
    }
  });
});

test.describe('a Sovafit admin who also coaches', () => {
  test.setTimeout(120_000);

  test('their admin-site authenticator is not trusted until they prove it in the set-up, and is never removed', async ({ page }) => {
    const coach = await newCoach('admin');
    try {
      sql(`insert into public.admin_users (user_id, role) values ('${coach.id}', 'support')`);
      // Set up on the admin site (straight through Supabase, as its /mfa page does).
      const { createClient } = await import('@supabase/supabase-js');
      const client = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
      await client.auth.signInWithPassword({ email: coach.email, password: PASSWORD });
      const enrolled = await client.auth.mfa.enroll({ factorType: 'totp' });
      const secret = enrolled.data!.totp.secret;
      const used = new Set<string>();
      expect((await client.auth.mfa.challengeAndVerify({ factorId: enrolled.data!.id, code: await freshCode(secret, used) })).error).toBeNull();

      // The coach site doesn't count an authenticator it didn't approve: set-up, not the code step.
      await passwordSignIn(page, coach.email);
      await expect(page).toHaveURL(/\/security\/setup/);
      await proveEmail(page, coach.email);
      await page.getByRole('button', { name: /Authenticator app/ }).click();
      await expect(page.getByText('You already have an authenticator app on this account')).toBeVisible();
      await page.getByLabel('6-digit code').fill(await freshCode(secret, used));
      await page.getByRole('button', { name: 'Verify' }).click();
      await expect(page.getByRole('heading', { name: 'Recovery codes' })).toBeVisible();
      await page.getByRole('button', { name: 'Download' }).click();
      await page.getByRole('button', { name: 'I saved them' }).click();
      await expectHome(page);
      const approved = await admin.from('coach_security').select('totp_factor_id').eq('user_id', coach.id).single();
      expect(approved.data?.totp_factor_id).toBe(enrolled.data!.id);
      const factors = await admin.auth.admin.mfa.listFactors({ userId: coach.id });
      expect(factors.data?.factors.map((f) => f.id)).toEqual([enrolled.data!.id]);
    } finally {
      sql(`delete from public.admin_users where user_id = '${coach.id}'`);
      await removeCoach(coach);
    }
  });
});

test.describe('the iPhone app and invite flows are untouched', () => {
  test('a client still signs in with just a password (the phone app path), with no two-step', async () => {
    const { createClient } = await import('@supabase/supabase-js');
    const client = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
    const { data, error } = await client.auth.signInWithPassword({ email: 'client@demo.local', password: 'demo-password-123' });
    expect(error).toBeNull();
    expect(data.session?.access_token).toBeTruthy();
    // And the client's own data is readable with that aal1 session, as before.
    const me = await client.from('profiles').select('id').eq('id', data.user!.id).single();
    expect(me.error).toBeNull();
  });

  test('nobody can make their own account (public sign-up is off)', async () => {
    const { createClient } = await import('@supabase/supabase-js');
    const client = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
    const { error } = await client.auth.signUp({ email: `self-${randomUUID().slice(0, 8)}@example.test`, password: 'self-signup-123' });
    expect(error?.code ?? error?.message).toMatch(/signup_disabled|Signups not allowed/i);
  });
});

/** A finger pulling down from `from`, for the browsers whose real touches Playwright can't move (all but Chromium). */
async function pullDown(page: Page, from: { x: number; y: number }) {
  await page.evaluate(async ({ x, y }) => {
    const target = document.elementFromPoint(x, y)!;
    const send = (type: string, touches: { clientX: number; clientY: number }[]) =>
      target.dispatchEvent(Object.defineProperty(new Event(type, { bubbles: true, cancelable: true }), 'touches', { value: touches }));
    send('touchstart', [{ clientX: x, clientY: y }]);
    for (let i = 1; i <= 8; i++) {
      await new Promise((r) => setTimeout(r, 30));
      send('touchmove', [{ clientX: x, clientY: y + i * 30 }]);
    }
    send('touchend', []);
  }, from);
}

// Closing the new recovery codes by accident (pull down, ×, Esc) asks first; "I saved them" does not. 390 by touch.
const CODE_SHOTS = process.env.SHEET_PULL_SHOTS ? join(process.env.HOME ?? '', 'sovafit-ops/checks/sheet-pull-close') : '';
for (const [label, viewport, touch] of [
  ['390', { width: 390, height: 844 }, true],
  ['1280', { width: 1280, height: 860 }, false],
] as const) {
  test.describe(`New recovery codes close question · ${label}`, () => {
    test.use({ viewport, hasTouch: touch, isMobile: touch });
    test.setTimeout(150_000);

    test('a pull, the × and Esc ask first and keep the same codes; "I saved them" closes without asking', async ({ page, browserName }) => {
      const coach = await newCoach('codes-ask');
      const used = new Set<string>();
      try {
        await passwordSignIn(page, coach.email);
        const first = await setUpAuthenticator(page, used, false, coach.email);
        await expectHome(page);
        await signOut(page);
        await passwordSignIn(page, coach.email);
        await page.getByLabel('6-digit code').fill(await freshCode(first.secret, used));
        await page.getByRole('button', { name: 'Verify' }).click();
        await expectHome(page);
        await page.goto('/profile');
        const card = page.getByRole('region', { name: 'Sign-in security' });
        await card.getByRole('button', { name: 'New codes' }).click();
        await page.getByRole('dialog', { name: 'Make new recovery codes?' }).getByRole('button', { name: 'Make new codes' }).click();
        const codesDialog = page.getByRole('dialog', { name: 'Recovery codes' });
        await expect(codesDialog.getByRole('listitem')).toHaveCount(10);
        await new Promise((r) => setTimeout(r, 600));
        const codes = await codesDialog.getByRole('listitem').allTextContents();
        const question = page.getByText('Close without saving your codes?');
        const sameCodes = async () => {
          await expect(codesDialog).toBeVisible();
          expect(await codesDialog.getByRole('listitem').allTextContents()).toEqual(codes);
        };
        const keep = async () => {
          await page.getByRole('button', { name: 'Go back' }).click();
          await expect(question).toBeHidden();
          await sameCodes();
        };
        const shotQ = async (scheme: 'light' | 'dark') => {
          if (!CODE_SHOTS) return;
          mkdirSync(CODE_SHOTS, { recursive: true });
          await page.screenshot({ path: join(CODE_SHOTS, `recovery-${label}-${scheme}.png`) });
        };

        await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
        // × asks.
        await codesDialog.getByRole('button', { name: 'Close' }).click();
        await expect(question).toBeVisible();
        await expect(page.getByText("They're shown only once, and your old codes no longer work.")).toBeVisible();
        await shotQ('light');
        await keep();
        // Dark picture of the same question.
        await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
        await codesDialog.getByRole('button', { name: 'Close' }).click();
        await expect(question).toBeVisible();
        await shotQ('dark');
        await keep();
        await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
        // Esc asks.
        await page.keyboard.press('Escape');
        await expect(question).toBeVisible();
        await keep();
        // A pull down asks (phone only).
        if (touch) {
          const b = (await codesDialog.boundingBox())!;
          const from = { x: b.x + b.width / 2, y: b.y + 24 };
          if (browserName === 'chromium') {
            const cdp = await page.context().newCDPSession(page);
            const t0 = Date.now() / 1000;
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from], timestamp: t0 });
            for (let i = 1; i <= 8; i++) {
              await new Promise((r) => setTimeout(r, 30));
              await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x, y: from.y + i * 30 }], timestamp: t0 + i * 0.03 });
            }
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [], timestamp: t0 + 0.25 });
          } else {
            await pullDown(page, from);
          }
          await expect(question).toBeVisible();
          await new Promise((r) => setTimeout(r, 500)); // a click right after a pull is swallowed on purpose
          await keep();
        }
        // "I saved them" closes at once, no question.
        await codesDialog.getByRole('button', { name: 'Download' }).click();
        await codesDialog.getByRole('button', { name: 'I saved them' }).click();
        await expect(codesDialog).toBeHidden();
        await expect(question).toBeHidden();
      } finally {
        await removeCoach(coach);
      }
    });
  });
}
