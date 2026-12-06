/* global process, console, Buffer, fetch, URL */
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Checks a built OpenNext Worker (run with `wrangler dev`) answers requests that carry cookies.
//
// Usage: node apps/web/scripts/check-worker-cookies.mjs http://127.0.0.1:8799 [/path ...]
//
// Why: @opennextjs/cloudflare 1.20.18 bundled the `cookie` package into the middleware without Node's interop, so
// `cookie.default` was undefined and EVERY request with a Cookie header threw inside OpenNext (Cloudflare error 1101,
// a 500), before our proxy or requireCoach ran. Signed-out pages kept working, so nothing but the signed-in smoke test
// noticed. CI's e2e runs `next start`, not the Worker, so this runs on the Worker build before a deploy.
// No dependencies, no secrets: the cookies are made up (an unsigned token), so the site must send them to /sign-in.
//
// A redirect to another host means the request never reached the app (Deploy production run 46379780193: wrangler
// dev used staging.sovafit.app, which 301s to the coach site, and every check "passed"), so it fails; so does a
// /sign-in that is not a 200 page.

/**
 * What is wrong with one response, or null when it is fine. A 5xx fails, a redirect off the base URL's host fails,
 * and /sign-in must answer 200. Same-host redirects (/ -> /sign-in) are fine.
 * @param {string} base
 * @param {string} path
 * @param {number} status
 * @param {string | null} location
 * @returns {string | null}
 */
export function problemWith(base, path, status, location) {
  if (status >= 500) return `server error ${status}`;
  if (status >= 300 && status < 400) {
    if (!location) return `redirect ${status} with no Location`;
    let to;
    try {
      to = new URL(location, new URL(path, base));
    } catch {
      return `redirect ${status} with a malformed Location (${location})`;
    }
    if (to.host !== new URL(base).host) return `redirects to another host (${to.host}): the app was not reached`;
  }
  if (path === '/sign-in' && status !== 200) return `/sign-in answered ${status}, not 200`;
  return null;
}

async function main() {
  const base = process.argv[2];
  const paths = process.argv.length > 3 ? process.argv.slice(3) : ['/', '/sign-in', '/home'];
  if (!base) {
    console.error('usage: check-worker-cookies.mjs <base-url> [/path ...]');
    process.exit(2);
  }

  const b64url = (s) => Buffer.from(s).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const token = [
    b64url(JSON.stringify({ alg: 'ES256', typ: 'JWT' })),
    b64url(JSON.stringify({ sub: '00000000-0000-0000-0000-000000000000', exp: now + 3600, aal: 'aal1' })),
    b64url('not-a-signature'),
  ].join('.');
  const session = b64url(JSON.stringify({ access_token: token, refresh_token: 'x', expires_at: now + 3600, token_type: 'bearer' }));
  const cookieHeaders = {
    'a plain cookie': 'check=1',
    'a Supabase session cookie': `sb-check-auth-token=base64-${session}; check=1`,
  };

  let failed = false;
  for (const path of paths) {
    for (const [label, cookie] of Object.entries(cookieHeaders)) {
      const res = await fetch(new URL(path, base), { headers: { cookie }, redirect: 'manual' });
      const location = res.headers.get('location');
      const problem = problemWith(base, path, res.status, location);
      if (problem) failed = true;
      console.log(`${problem ? 'FAIL' : 'ok  '} ${path} with ${label}: ${res.status}${location ? ` -> ${location}` : ''}${problem ? ` (${problem})` : ''}`);
    }
  }
  if (failed) {
    console.error('The Worker did not serve these requests itself (an error, or a redirect away from the app).');
    process.exit(1);
  }
}

// Run as a script, not when the unit test imports problemWith.
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
