// Cloudflare Turnstile on the coach sign-in and forgot-password forms (SEC1). The browser widget hands us a token.
//
// Two modes (SUPABASE_AUTH_CAPTCHA, a Worker var):
//   * unset (today): the server checks the token with Cloudflare (site and form too) before calling Supabase. Someone
//     calling Supabase Auth's API directly skips this, because Supabase's own CAPTCHA setting is off.
//   * "on": Supabase Auth's CAPTCHA protection (dashboard) is on and checks the token itself; the server only passes it
//     on as captchaToken. A Turnstile token works once, so the server must not spend it first. Turn the dashboard
//     setting and this var on together (docs/runbooks/coach-signin-security.md, "Supabase CAPTCHA"): either one alone
//     refuses every website sign-in.
//
// TURNSTILE_SITE_KEY (public) and TURNSTILE_SECRET_KEY (secret) are runtime env (Worker vars/secrets). Locally and in
// CI they are Cloudflare's test keys (always pass), written by apps/web/scripts/write-local-env.sh.

import 'server-only';
import { TURNSTILE_FIELD, type TurnstileAction } from './turnstile-field';

export { TURNSTILE_FIELD };

export const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
/** Cloudflare's documented always-pass test keys. */
export const TURNSTILE_TEST_SITE_KEY = '1x00000000000000000000AA';
export const TURNSTILE_TEST_SECRET_KEY = '1x0000000000000000000000000000000AA';

export type TurnstileEnv = { secret: string | undefined; production: boolean; supabaseChecks?: boolean };

export function turnstileEnv(): TurnstileEnv {
  return {
    secret: process.env.TURNSTILE_SECRET_KEY || undefined,
    production: process.env.NODE_ENV === 'production',
    supabaseChecks: process.env.SUPABASE_AUTH_CAPTCHA === 'on',
  };
}

/**
 * The site key for the widget, or null when Turnstile is not configured (development without keys). A site key is
 * public by design (every sign-in page shows it). The deploy build bakes in each target's own key
 * (NEXT_PUBLIC_TURNSTILE_SITE_KEY, .github/workflows/_deploy.yml), so the prebuilt sign-in pages carry it
 * (src/lib/static-pages.ts); the TURNSTILE_SITE_KEY Worker var is the fallback (local, CI). Verification still uses
 * TURNSTILE_SECRET_KEY on the server, unchanged.
 */
export function turnstileSiteKey(): string | null {
  return process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || process.env.TURNSTILE_SITE_KEY || null;
}

export type TurnstileExpect = {
  /** The site the visitor is on (request Host, without the port). Null skips the check. */
  hostname: string | null;
  /** The widget's action, so a token from one form can't be spent on another. */
  action: TurnstileAction;
};

/**
 * True when Cloudflare says the token is good, was made on this site and for this form. Without a secret: allowed in
 * development, refused in a production build (fail closed: a missing secret must not silently switch the check off on
 * staging or production). Cloudflare's test secret answers with a dummy hostname and action, so those two checks are
 * skipped for it (local and CI only).
 */
export async function verifyTurnstile(
  token: unknown,
  remoteIp: string | null,
  expect: TurnstileExpect,
  env: TurnstileEnv = turnstileEnv(),
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  if (!env.secret) return !env.production;
  // Cloudflare's always-pass test secret is for localhost (dev and CI) only: a production build serving a real site
  // with it would let any script through, so it fails closed there.
  if (env.secret === TURNSTILE_TEST_SECRET_KEY && env.production && !isLocalHost(expect.hostname)) return false;
  if (typeof token !== 'string' || token.length === 0 || token.length > 2048) return false;
  const body = new URLSearchParams({ secret: env.secret, response: token });
  if (remoteIp) body.set('remoteip', remoteIp);
  try {
    const res = await fetchImpl(TURNSTILE_VERIFY_URL, { method: 'POST', body, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return false;
    const data = (await res.json()) as { success?: unknown; hostname?: unknown; action?: unknown };
    if (data.success !== true) return false;
    if (env.secret === TURNSTILE_TEST_SECRET_KEY) return true;
    if (expect.hostname && data.hostname !== expect.hostname) return false;
    return data.action === expect.action;
  } catch {
    return false;
  }
}

export type HumanCheck = { ok: false } | { ok: true; captchaToken: string | undefined };

/**
 * The form's Turnstile check. `captchaToken`: pass it to Supabase Auth (signInWithPassword / resetPasswordForEmail
 * options.captchaToken); set only when Supabase checks it (SUPABASE_AUTH_CAPTCHA=on).
 */
export async function checkHuman(
  token: unknown,
  remoteIp: string | null,
  expect: TurnstileExpect,
  env: TurnstileEnv = turnstileEnv(),
  fetchImpl: typeof fetch = fetch,
): Promise<HumanCheck> {
  if (env.supabaseChecks) {
    return typeof token === 'string' && token.length > 0 && token.length <= 2048 ? { ok: true, captchaToken: token } : { ok: false };
  }
  return (await verifyTurnstile(token, remoteIp, expect, env, fetchImpl)) ? { ok: true, captchaToken: undefined } : { ok: false };
}

function isLocalHost(hostname: string | null): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1';
}

/** "coach.sovafit.app:443" → "coach.sovafit.app". */
export function hostnameOf(host: string | null): string | null {
  if (!host) return null;
  return host.replace(/:\d+$/, '').toLowerCase() || null;
}
