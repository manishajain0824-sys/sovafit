import { createHash, createHmac, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { createServerClient } from '@supabase/ssr';
import { EMAIL_LOGO_PATH } from '@caltracker/shared';
import { bare, redact } from '../src/lib/log-redact';
import { shellPathOf } from '../src/lib/static-pages';

// Smoke tests against the deployed staging site (docs/runbooks/environments.md, "Give the smoke coach two-step sign-in").
//
// The website's own password form can't be used here: Cloudflare Turnstile (managed mode) never hands a token to an
// automated browser, which is the point of it. So the smoke coach's password goes to Supabase Auth directly, as the
// iPhone app's sign-in does (Supabase's own captcha stays off on purpose), and the resulting AAL1 session is put into
// the browser as the website's cookies. From there everything is the website's real flow: the proxy and requireCoach
// must stop that session at the code step, the code is typed into /security/verify, and only then do coach pages open.
// The authenticator's secret is the GitHub secret STAGING_SMOKE_COACH_TOTP_SECRET; without it the signed-in checks
// skip and only the signed-out ones (and the password-only check) run.
//
// Never log or attach the password or the secret: the repo is public, so CI logs and artifacts are too.

const email = process.env.STAGING_SMOKE_COACH_EMAIL;
const password = process.env.STAGING_SMOKE_COACH_PASSWORD;
const totpSecret = process.env.STAGING_SMOKE_COACH_TOTP_SECRET?.replace(/[\s=]/g, '').toUpperCase() || undefined;
const supabaseUrl = process.env.STAGING_SUPABASE_URL;
// The publishable key when its secret is set, else the legacy anon key (docs/runbooks/supabase-api-keys.md).
const publicKey = process.env.STAGING_SUPABASE_PUBLISHABLE_KEY || process.env.STAGING_SUPABASE_ANON_KEY;
const hasPassword = Boolean(email && password && supabaseUrl && publicKey);
const MISSING_PASSWORD =
  'STAGING_SMOKE_COACH_EMAIL / STAGING_SMOKE_COACH_PASSWORD / STAGING_SUPABASE_URL / STAGING_SUPABASE_PUBLISHABLE_KEY (or _ANON_KEY) are not all set';

/** Email + password only (AAL1), stored as the website's Supabase cookies in this browser context. */
async function passwordOnlySession(context: BrowserContext, baseURL: string) {
  const jar: { name: string; value: string; maxAge: number | undefined }[] = [];
  const supabase = createServerClient(supabaseUrl!, publicKey!, {
    cookies: {
      getAll: () => [],
      setAll: (list) => {
        for (const c of list) jar.push({ name: c.name, value: c.value, maxAge: c.options.maxAge });
      },
    },
  });
  const { error } = await supabase.auth.signInWithPassword({ email: email!, password: password! });
  if (error) throw new Error(`Smoke coach password sign-in failed: ${error.code ?? error.status ?? 'unknown'}`);
  const now = Date.now() / 1000;
  await context.addCookies(
    jar.filter((c) => c.value).map((c) => ({
      name: c.name,
      value: c.value,
      url: new URL('/', baseURL).toString(), // host-only, like the cookies the website itself writes
      secure: true,
      sameSite: 'Lax' as const,
      expires: c.maxAge ? Math.floor(now + c.maxAge) : -1,
    })),
  );
}

test('sign-in page loads with the Cloudflare check', async ({ page }) => {
  await page.goto('/sign-in');
  await expect(page.getByLabel('Email')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in with passkey', exact: true })).toBeVisible();
  await page.getByLabel('Email').fill('nobody@example.com');
  await page.getByLabel('Password', { exact: true }).fill('not-a-real-password');
  // The Turnstile widget loads and renders, and Continue stays disabled while it has no token.
  await page.waitForFunction(() => Boolean((window as { turnstile?: unknown }).turnstile), null, { timeout: 30_000 });
  await expect.poll(() => page.locator('[data-turnstile]').evaluate((el) => el.childElementCount), { timeout: 30_000 }).toBeGreaterThan(0);
  await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeDisabled();
});

test('the email logo is public on the live site (the address every email loads it from)', async ({ request }) => {
  const res = await request.get(EMAIL_LOGO_PATH, { maxRedirects: 0 });
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toContain('image/png');
});

test('invite page with a bogus token shows the not-found copy', async ({ page }) => {
  await page.goto(`/invite/${randomBytes(32).toString('base64url')}`);
  await expect(page.getByText("This invite link isn't valid.")).toBeVisible();
});

test('a password alone stops at the two-step step', async ({ page, context, baseURL }) => {
  if (!hasPassword) {
    console.log(`SKIPPED password-only check: ${MISSING_PASSWORD}.`);
    test.skip();
    return;
  }
  await passwordOnlySession(context, baseURL!);
  // /security/verify once the smoke coach has its authenticator; /security/setup before that.
  for (const path of ['/home', '/clients', '/workouts']) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/security\/(verify|setup)(\?|$)/, { timeout: 15_000 });
  }
});

// ---- Signed in through two-step (needs STAGING_SMOKE_COACH_TOTP_SECRET) ----

/** RFC 6238 code (SHA-1, 30 s, 6 digits) for a base32 secret: what an authenticator app shows. */
function totp(secret: string, step: number): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of secret) {
    const i = alphabet.indexOf(c);
    if (i < 0) throw new Error('STAGING_SMOKE_COACH_TOTP_SECRET is not base32');
    bits += i.toString(2).padStart(5, '0');
  }
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const h = createHmac('sha1', key).update(counter).digest();
  const o = h[h.length - 1]! & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

// Supabase refuses a code it has already accepted for this factor (and a refused code counts towards the 15-minute
// lock-out), so never send the same 30-second window twice, not even from a retry in a new worker process. Also avoid
// the last seconds of a window, so the code is still current when it reaches the server.
const usedStepFile = join(tmpdir(), 'caltracker-staging-smoke', 'totp-step');

async function freshCode(secret: string): Promise<string> {
  let last = -1;
  try {
    last = Number(readFileSync(usedStepFile, 'utf8')) || -1;
  } catch {
    // first sign-in of this run
  }
  for (;;) {
    const now = Date.now() / 1000;
    const step = Math.floor(now / 30);
    if (step > last && now - step * 30 < 25) {
      mkdirSync(join(usedStepFile, '..'), { recursive: true });
      writeFileSync(usedStepFile, String(step));
      return totp(secret, step);
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
}

async function signInWithTwoStep(browser: Browser, baseURL: string): Promise<Awaited<ReturnType<BrowserContext['storageState']>>> {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await passwordOnlySession(context, baseURL);
    await page.goto('/home');
    await expect(page).toHaveURL(/\/security\/verify(\?|$)/, { timeout: 15_000 });
    await expect(page.getByLabel('6-digit code')).toBeVisible();
    // Only once React has taken over the form: before that the Verify button is disabled, and a code typed then could
    // be lost (verify-form.tsx).
    await expect(page.locator('form[data-hydrated]'), 'the code form never became ready (its script did not load)').toBeVisible({ timeout: 15_000 });
    // Not trusted: this session must count as secure because of the code step itself.
    await page.getByLabel('Trust this device for 30 days').uncheck();
    await page.getByLabel('6-digit code').fill(await freshCode(totpSecret!));
    await page.getByRole('button', { name: 'Verify', exact: true }).click();
    // Home, or what went wrong: an error on the code step (its code only), or a code that went into the address (a
    // plain browser submit once did that). Never the code itself in the message: CI logs are public.
    // Only the kit's ErrorText (data-error-code): Next's route announcer is also role="alert" (a 1x1 div in an open shadow
    // root, present as soon as the page hydrates), and Playwright's CSS pierces it.
    const alert = page.locator('[role="alert"][data-error-code]').first();
    const outcome = await Promise.race([
      page.waitForURL(/\/home$/, { timeout: 15_000 }).then(() => 'home'),
      alert.waitFor({ timeout: 15_000 }).then(async () => `the code step showed error ${await alert.getAttribute('data-error-code')}`),
    ]).catch(() => 'neither home nor an error after 15 s');
    expect(/[?&]code=/.test(page.url()), 'the two-step code is in the address').toBe(false);
    expect(outcome, `two-step sign-in, still at ${new URL(page.url()).pathname}`).toBe('home');
    return await context.storageState();
  } finally {
    await context.close();
  }
}

/** "<target>:<commit>" the deploy expects back as X-Sovafit-Build (TARGET and BUILD_SHA come from _deploy.yml). */
const EXPECTED_BUILD = process.env.TARGET && process.env.BUILD_SHA ? `${process.env.TARGET}:${process.env.BUILD_SHA}` : undefined;

/** A short fingerprint of a cookie or token, so a failed comparison never prints the value itself. */
const fp = (value: string) => (value ? createHash('sha256').update(value).digest('hex').slice(0, 12) : '(empty)');
/** Collects what the page reports from now on (uncaught errors, console errors, failed requests, HTTP ≥ 400), redacted. */
function watchTrouble(page: Page) {
  const lines: string[] = [];
  page.on('pageerror', (e) => lines.push(`pageerror: ${redact(e.message)}`));
  page.on('console', (m) => {
    if (m.type() === 'error') lines.push(`console.error: ${redact(m.text())}`);
  });
  page.on('requestfailed', (r) => lines.push(`request failed: ${r.method()} ${bare(r.url())} (${r.failure()?.errorText ?? 'unknown'})`));
  page.on('response', (r) => {
    if (r.status() >= 400) lines.push(`HTTP ${r.status()}: ${r.request().method()} ${bare(r.url())}`);
  });
  return { report: () => (lines.length ? lines.map((l) => `  ${l}`).join('\n') : '  (nothing)') };
}

/** A page Next.js still renders on the server (its proxy runs), and a coach shell page (worker.ts, no proxy). */
const SERVER_PAGE = '/profile';
const SHELL_PAGE = '/home';

const isAuthCookie = (name: string) => /^sb-.+-auth-token(\.\d+)?$/.test(name);

/** The Supabase session cookie's value (its chunks joined in order); fails on two cookies of one name (another domain/path). */
async function authCookie(context: BrowserContext): Promise<string> {
  const chunks = (await context.cookies()).filter((c) => isAuthCookie(c.name));
  expect(new Set(chunks.map((c) => c.name)).size, 'one Supabase session cookie of each name').toBe(chunks.length);
  return [...chunks].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })).map((c) => c.value).join('');
}

/** The session's refresh token from the cookie's value. */
function refreshToken(value: string): string {
  const json = Buffer.from(value.slice('base64-'.length), 'base64url').toString('utf8');
  const token = (JSON.parse(json) as { refresh_token?: unknown }).refresh_token;
  return typeof token === 'string' ? token : '';
}

/** Whether a response sets a Supabase session cookie (Set-Cookie: sb-…-auth-token…). */
async function setsAuthCookie(res: { headersArray(): Promise<{ name: string; value: string }[]> }): Promise<boolean> {
  return (await res.headersArray()).some((h) => h.name.toLowerCase() === 'set-cookie' && /^sb-.+-auth-token(\.\d+)?=/.test(h.value));
}

/** The session's expires_at (seconds) from the cookie's value. */
function expiresAt(value: string): number {
  expect(value.startsWith('base64-')).toBe(true);
  const json = Buffer.from(value.slice('base64-'.length), 'base64url').toString('utf8');
  return Number(json.match(/"expires_at":(\d+)/)![1]);
}

/**
 * Marks the stored session as expired (expires_at in 2001) while keeping the valid refresh token, and returns the new
 * cookie value. Supabase's clients then treat the session as expired and refresh it. Deterministic, and needs no
 * change to staging's JWT expiry. The rewritten value has the same length, so the chunk layout holds.
 */
async function expireSession(context: BrowserContext): Promise<string> {
  const before = (await context.cookies()).filter((c) => isAuthCookie(c.name));
  expect(before.length).toBeGreaterThan(0);
  const sorted = [...before].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const joined = sorted.map((c) => c.value).join('');
  expect(joined.startsWith('base64-')).toBe(true);
  const json = Buffer.from(joined.slice('base64-'.length), 'base64url').toString('utf8');
  expect(json).toMatch(/"expires_at":\d{10}/);
  const expired = 'base64-' + Buffer.from(json.replace(/"expires_at":\d{10}/, '"expires_at":1000000000')).toString('base64url');
  expect(expired.length).toBe(joined.length);
  let offset = 0;
  await context.addCookies(
    sorted.map((c) => {
      const value = expired.slice(offset, offset + c.value.length);
      offset += c.value.length;
      return { name: c.name, value, domain: c.domain, path: c.path, secure: c.secure, httpOnly: c.httpOnly, sameSite: c.sameSite, expires: c.expires };
    }),
  );
  return expired;
}

test.describe('signed-in coach', () => {
  // One two-step sign-in for the group (a code works once), shared through the cookies.
  test.describe.configure({ mode: 'serial' });
  let signedIn: Awaited<ReturnType<BrowserContext['storageState']>>;

  test.beforeAll(async ({ browser, baseURL }) => {
    test.setTimeout(120_000); // may wait up to ~35 s for a fresh code window
    if (!hasPassword || !totpSecret) return;
    signedIn = await signInWithTwoStep(browser, baseURL!);
  });

  test.beforeEach(() => {
    if (!hasPassword || !totpSecret) {
      console.log(`SKIPPED signed-in checks: ${hasPassword ? 'STAGING_SMOKE_COACH_TOTP_SECRET is not set' : MISSING_PASSWORD} (see docs/runbooks/environments.md, "Give the smoke coach two-step sign-in").`);
      test.skip();
    }
  });

  test('can open the workouts and programs pages', async ({ browser }) => {
    const context = await browser.newContext({ storageState: signedIn });
    const page = await context.newPage();
    await page.goto('/workouts');
    await expect(page.getByRole('heading', { name: 'Workouts' })).toBeVisible();
    await page.goto('/programs');
    await expect(page.getByRole('heading', { name: 'Programs' })).toBeVisible();
    await context.close();
  });

  test('can open the activity page', async ({ browser }) => {
    const context = await browser.newContext({ storageState: signedIn });
    const page = await context.newPage();
    await page.goto('/activity');
    // A shell page: the heading shows once the browser has read the feed from staging Supabase, which can take more than
    // the 5 s default (19 Dec deploy). On failure, say what the page was doing. Only non-personal facts: this smoke also
    // runs on prod deploys and Actions logs are public, so no page text beyond the h1 (no names, emails or links).
    try {
      await expect(page.getByRole('heading', { name: 'Activity' })).toBeVisible({ timeout: 15_000 });
    } catch (e) {
      const state = await page
        .evaluate(() => ({
          h1: (document.querySelector('h1')?.textContent ?? '').trim().slice(0, 60) || '(none)',
          errorCodes: [...document.querySelectorAll('[data-error-code]')].map((el) => el.getAttribute('data-error-code')).slice(0, 5),
          busy: document.querySelector('[aria-busy="true"]') !== null,
        }))
        .catch(() => null);
      console.log(`/activity at failure: path ${new URL(page.url()).pathname}; ${state ? `h1 "${state.h1}"; error codes [${state.errorCodes.join(', ')}]; aria-busy ${state.busy}` : 'page state unreadable'}`);
      throw e;
    }
    await context.close();
  });

  // The two expired-session checks run last, because each refresh rotates the session's refresh token. A server page
  // first: the OpenNext proxy refreshes the session and rewrites the cookies. It must be a page Next.js still renders
  // (not a coach shell page served by worker.ts, where the proxy never runs): the check below fails loudly if it
  // becomes one, so it can move to another server page.
  test('proxy refreshes an expired session and rewrites the cookies (a server-rendered page)', async ({ browser }) => {
    expect(shellPathOf(SERVER_PAGE), `${SERVER_PAGE} is now a shell page: point this check at a server-rendered page`).toBeNull();
    const context = await browser.newContext({ storageState: signedIn });
    const page = await context.newPage();
    await page.goto(SERVER_PAGE);
    await expect(page).toHaveURL(new RegExp(`${SERVER_PAGE}$`));
    const expired = await expireSession(context);

    const res = await page.reload();
    await expect(page).toHaveURL(new RegExp(`${SERVER_PAGE}$`)); // still signed in (and still past two-step), not bounced
    expect(res && (await setsAuthCookie(res)), 'the page\'s own response rewrites the session cookie (the proxy)').toBe(true);
    const after = await authCookie(context);
    expect(fp(after), 'the session cookie changed').not.toBe(fp(expired));
    expect(expiresAt(after)).toBeGreaterThan(Date.now() / 1000);
    // The refresh rotated the refresh token: the next check starts from this session, not the used-up one.
    signedIn = await context.storageState();
    await context.close();
  });

  // A coach shell page (worker.ts serves it without Next.js, so no proxy): the browser's Supabase client refreshes the
  // expired session itself and rewrites the cookies, and the page stays signed in (the gate does not bounce to
  // /sign-in). The refresh happens after the page has loaded, so wait for it rather than checking straight away.
  test('a shell page refreshes an expired session in the browser and stays signed in', async ({ browser, baseURL }) => {
    expect(shellPathOf(SHELL_PAGE)).toBe(SHELL_PAGE);
    const context = await browser.newContext({ storageState: signedIn });
    const page = await context.newPage();
    await page.goto(SHELL_PAGE);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 15_000 });
    // Leave the page before expiring its session. While it is open it can still be loading, and it then refreshes the
    // expired session itself a moment before the reload: the new page has nothing left to refresh and the wait below
    // runs out (two live deploys, 25 Dec 2026).
    await page.goto('about:blank');
    const expired = await expireSession(context);

    // From here: every answer from the site itself, to prove none of them wrote the session cookie (no proxy).
    const site = new URL(baseURL!).origin;
    const fromSite: Promise<boolean>[] = [];
    page.on('response', (r) => {
      if (new URL(r.url()).origin === site) fromSite.push(setsAuthCookie(r));
    });
    // The browser's own Supabase client asks Supabase Auth for a new session.
    const browserRefresh = page.waitForRequest((r) => r.url().includes('/auth/v1/token') && r.url().includes('grant_type=refresh_token'), { timeout: 15_000 });
    const trouble = watchTrouble(page);

    try {
      const res = await page.goto(SHELL_PAGE);
      // The Worker served it (not Next.js), and it is this deploy's build.
      expect(res?.headers()['x-sovafit-router'], 'the shell page came from the Worker').toBe('worker');
      const build = res?.headers()['x-sovafit-build'];
      if (EXPECTED_BUILD) expect(build, 'the shell page is this deploy\'s build').toBe(EXPECTED_BUILD);
      else expect(build, 'the shell page names its build').toBeTruthy();
      await browserRefresh;
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 15_000 }); // the gate let the coach in
      await expect(page).toHaveURL(new RegExp(`${SHELL_PAGE}$`));
      await expect.poll(async () => fp(await authCookie(context)), { timeout: 15_000, message: 'the session cookie changed' }).not.toBe(fp(expired));
      const after = await authCookie(context);
      expect(expiresAt(after)).toBeGreaterThan(Date.now() / 1000);
      expect(fp(refreshToken(expired)), 'the expired session has a refresh token').not.toBe('(empty)');
      expect(fp(refreshToken(after)), 'the browser stored the rotated refresh token').not.toBe(fp(refreshToken(expired)));
      expect(await Promise.all(fromSite), 'no answer from the site wrote the session cookie (the browser did)').not.toContain(true);
      await expect(page).toHaveURL(new RegExp(`${SHELL_PAGE}$`)); // and still not bounced once the refresh landed
    } catch (e) {
      console.log(`Shell page refresh failed. What the page reported:\n${trouble.report()}`);
      throw e;
    } finally {
      await context.close();
    }
  });
});
