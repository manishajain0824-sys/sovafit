/* global process, console, Buffer, fetch, URL */
// Checks a built OpenNext Worker (run with `wrangler dev`) answers requests that carry cookies.
//
// Usage: node apps/web/scripts/check-worker-cookies.mjs http://127.0.0.1:8799 [/path ...]
//
// Why: @opennextjs/cloudflare 1.20.18 bundled the `cookie` package into the middleware without Node's interop, so
// `cookie.default` was undefined and EVERY request with a Cookie header threw inside OpenNext (Cloudflare error 1101,
// a 500), before our proxy or requireCoach ran. Signed-out pages kept working, so nothing but the signed-in smoke test
// noticed. CI's e2e runs `next start`, not the Worker, so this runs on the Worker build before a deploy.
// No dependencies, no secrets: the cookies are made up (an unsigned token), so the site must send them to /sign-in.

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
    const ok = res.status < 500;
    if (!ok) failed = true;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${path} with ${label}: ${res.status}${res.headers.get('location') ? ` -> ${res.headers.get('location')}` : ''}`);
  }
}
if (failed) {
  console.error('The Worker fails on requests with cookies (every signed-in visitor would get an error page).');
  process.exit(1);
}
