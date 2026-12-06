/* global process, console, fetch, URL */
import { pathToFileURL } from 'node:url';

// Checks the BUILT web Worker (run with `wrangler dev` on the cf:build output, before a deploy) answers the routes
// worker.ts must serve itself, without Next.js: POST /api/vouch and the coach shell page. Each answer has a shape only
// worker.ts gives (Next.js's proxy would send a signed-out visitor to /sign-in with a 307 instead), so a router that
// stopped matching, a bundle whose entry isn't worker.ts, or a static-assets rule that answers first all fail here.
//
//   node apps/web/scripts/check-worker-routes.mjs http://127.0.0.1:8799 [--build <target:sha>]
//
// No secrets and no database: the session cookie is a placeholder, so /api/vouch refuses it before any Supabase call.

const PLACEHOLDER = 'sb-route-check-auth-token=placeholder';

/** The requests, and what worker.ts answers to each. */
export function checks(base) {
  const origin = new URL(base).origin;
  return [
    {
      name: 'POST /api/vouch (signed out)',
      path: '/api/vouch',
      init: { method: 'POST', headers: { origin, 'sec-fetch-site': 'same-origin', cookie: PLACEHOLDER } },
      // 401 with the Worker's secrets; without them (CI's `wrangler dev` has none) the handler refuses first with
      // 503, and an Origin the Worker sees differently (--local-upstream) with 403. Any of these is worker.ts's own
      // refusal; Next.js's proxy would answer 307 to /sign-in instead.
      status: [401, 403, 503],
      json: [{ ok: false, error: 'signed_out' }, { ok: false, error: 'forbidden' }, { ok: false, error: 'unavailable' }],
    },
    {
      name: 'POST /api/vouch from another site',
      path: '/api/vouch',
      init: { method: 'POST', headers: { origin: 'https://another.example', cookie: PLACEHOLDER } },
      status: [403],
      json: [{ ok: false, error: 'forbidden' }],
    },
    { name: 'GET /api/vouch', path: '/api/vouch', init: { method: 'GET' }, status: [405], json: [{ ok: false, error: 'method' }] },
    { name: 'shell /activity (session cookie)', path: '/activity', init: { headers: { cookie: PLACEHOLDER } }, status: [200], html: true },
    { name: 'shell /activity (no cookie)', path: '/activity', init: {}, status: [307], location: '/sign-in' },
    { name: 'shell /home (session cookie)', path: '/home', init: { headers: { cookie: PLACEHOLDER } }, status: [200], html: true },
    { name: 'shell /home (no cookie)', path: '/home', init: {}, status: [307], location: '/sign-in' },
    {
      name: 'shell client page (session cookie)',
      path: '/clients/00000000-0000-4000-8000-000000000000/training',
      init: { headers: { cookie: PLACEHOLDER } },
      status: [200],
      html: true,
    },
    { name: 'shell log page (session cookie)', path: '/clients/00000000-0000-4000-8000-000000000000/logs/00000000-0000-4000-8000-000000000000', init: { headers: { cookie: PLACEHOLDER } }, status: [200], html: true },
  ];
}

/**
 * What is wrong with one answer, or null. Every answer must carry worker.ts's own marker (X-Sovafit-Router: worker)
 * and, when given, this build's X-Sovafit-Build.
 * @param {{ status: number[], json?: unknown[], html?: boolean, location?: string }} want
 * @param {{ status: number, body: string, location: string | null, build: string | null, router: string | null }} got
 * @param {string | undefined} build
 */
export function problemWith(want, got, build) {
  if (got.router !== 'worker') return `not answered by worker.ts (${got.status}${got.location ? ` -> ${got.location}` : ''}, no X-Sovafit-Router)`;
  if (!want.status.includes(got.status)) return `answered ${got.status}, expected ${want.status.join(' or ')}${got.location ? ` (-> ${got.location})` : ''}`;
  if (want.json !== undefined) {
    let body;
    try {
      body = JSON.parse(got.body);
    } catch {
      return 'not JSON';
    }
    if (!want.json.some((j) => JSON.stringify(j) === JSON.stringify(body))) return `body ${got.body.slice(0, 80)}`;
  }
  if (want.html && !got.body.startsWith('<!DOCTYPE html>')) return 'not the built HTML page';
  if (want.location && (!got.location || new URL(got.location, 'http://x').pathname !== want.location)) return `redirects to ${got.location}`;
  if (build && got.build !== build) return `X-Sovafit-Build is ${got.build ?? 'missing'}, expected ${build}`;
  return null;
}

async function main() {
  const base = process.argv[2];
  const i = process.argv.indexOf('--build');
  const build = i > 0 ? process.argv[i + 1] : undefined;
  if (!base) {
    console.error('usage: check-worker-routes.mjs <base-url> [--build <target:sha>]');
    process.exit(2);
  }
  let failed = false;
  for (const c of checks(base)) {
    const res = await fetch(new URL(c.path, base), { ...c.init, redirect: 'manual' });
    const got = { status: res.status, body: await res.text(), location: res.headers.get('location'), build: res.headers.get('x-sovafit-build'), router: res.headers.get('x-sovafit-router') };
    const problem = problemWith(c, got, build);
    if (problem) failed = true;
    console.log(`${problem ? 'FAIL' : 'ok  '} ${c.name}: ${res.status}${problem ? ` (${problem})` : ''}`);
  }
  if (failed) {
    console.error('worker.ts did not answer these itself (they reached Next.js, or something answered before the router).');
    process.exit(1);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
