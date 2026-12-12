/* global process, console, fetch, setTimeout */
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Runs at the end of `cf:build`: copies the build-time HTML of the public legal pages (Next.js prerenders them:
// `force-static` in app/(legal)/layout.tsx) into the Worker's static files, with the headers next.config.ts sends on
// every page (security headers, X-Sovafit-Build), for worker.ts to serve without loading Next.js
// (src/lib/static-pages.ts). Fails the build if a page or the headers are missing, so a deploy never ships half of it.
// The same for the coach shell pages (SHELL_PAGES: app/(coach-shell), built empty and filled in the browser). It also
// writes .open-next/sovafit-public-env.mjs: the build's public Supabase URL and key (NEXT_PUBLIC_*, inlined into the
// pages at build time and never Worker variables), for worker.ts's own /api/vouch handler.

/** Keep in step with STATIC_PAGES in src/lib/static-pages.ts (a test checks). */
export const STATIC_PAGES = ['/privacy', '/terms'];
/** Keep in step with SNAPSHOT_PAGES in src/lib/static-pages.ts (a test checks). */
export const SNAPSHOT_PAGES = ['/sign-in', '/forgot-password'];
/** Keep in step with SHELL_PAGES in src/lib/static-pages.ts (a test checks). */
export const SHELL_PAGES = ['/activity', '/home', '/schedule', '/plans', '/plans/present', '/client-shell', '/log-shell'];
export const NONCE_PLACEHOLDER = '__SOVAFIT_CSP_NONCE__';
const OUT_DIR = 'cdn-cgi/_sovafit_static';
/** Per response, not per page: never copied into a snapshot. */
const VOLATILE = new Set(['date', 'connection', 'keep-alive', 'transfer-encoding', 'content-length', 'content-encoding', 'etag']);

/**
 * A signed-out render of a dynamic page, made reusable: its CSP nonce becomes NONCE_PLACEHOLDER everywhere (the
 * report-only policy, the tags, the Link header and the page data), and worker.ts writes a fresh one per request.
 * `next start`'s own "Vary: accept-encoding" (compression; the Worker doesn't send it) is dropped. Throws when the render isn't one that
 * may be shared: not a 200 page, sets a cookie, has no nonce, or shows no Turnstile widget for `siteKey`.
 * @param {{ status: number, headers: [string, string][], html: string }} res
 * @param {string} siteKey
 * @returns {{ html: string, headers: [string, string][] }}
 */
export function snapshotOf(res, siteKey) {
  if (res.status !== 200) throw new Error(`status ${res.status}`);
  const headers = res.headers.filter(([k]) => !VOLATILE.has(k.toLowerCase()));
  if (headers.some(([k]) => k.toLowerCase() === 'set-cookie')) throw new Error('sets a cookie');
  const csp = headers.find(([k]) => k.toLowerCase() === 'content-security-policy-report-only')?.[1] ?? '';
  const nonce = /'nonce-([^']+)'/.exec(csp)?.[1];
  if (!nonce) throw new Error('no CSP nonce');
  if (!res.html.includes(`nonce="${nonce}"`)) throw new Error('the HTML does not carry the nonce');
  if (!res.html.includes(`"siteKey":"${siteKey}"`) && !res.html.includes(`\\"siteKey\\":\\"${siteKey}\\"`)) {
    throw new Error('no Turnstile widget with this build\'s site key');
  }
  const swap = (v) => v.split(nonce).join(NONCE_PLACEHOLDER);
  const out = headers.map(([k, v]) =>
    k.toLowerCase() === 'vary' ? [k, v.split(/,\s*/).filter((x) => x.toLowerCase() !== 'accept-encoding').join(', ')] : [k, swap(v)],
  );
  return { html: swap(res.html), headers: out };
}

/**
 * NEXT_PUBLIC_* from the environment, else from the .env files `next build` read (local builds), in Next's order.
 * @param {string} appDir
 * @param {Record<string, string | undefined>} env
 */
export function publicEnv(appDir, env = process.env) {
  /** @type {Record<string, string>} */
  const files = {};
  for (const name of ['.env', '.env.production', '.env.local', '.env.production.local']) {
    let text;
    try {
      text = readFileSync(resolve(appDir, name), 'utf8');
    } catch {
      continue;
    }
    for (const line of text.split('\n')) {
      const m = line.match(/^\s*(NEXT_PUBLIC_SUPABASE_[A-Z_]+)\s*=\s*(.*?)\s*$/);
      if (m) files[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
    }
  }
  const pick = (/** @type {string} */ name) => env[name] || files[name] || '';
  const supabaseUrl = pick('NEXT_PUBLIC_SUPABASE_URL');
  const supabasePublicKey = pick('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY') || pick('NEXT_PUBLIC_SUPABASE_ANON_KEY');
  if (!/^https?:\/\//.test(supabaseUrl)) throw new Error('NEXT_PUBLIC_SUPABASE_URL is not set for the build');
  if (!supabasePublicKey) throw new Error('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (or _ANON_KEY) is not set for the build');
  if (/^sb_secret_/.test(supabasePublicKey)) throw new Error('A secret key was given as the public Supabase key');
  return { supabaseUrl, supabasePublicKey };
}

/**
 * The headers next.config.ts sends on every path, read from the build's routes manifest (already evaluated, so
 * X-Sovafit-Build carries this build's value).
 * @param {{ headers?: Array<{ source: string, headers: Array<{ key: string, value: string }> }> }} manifest
 * @returns {[string, string][]}
 */
export function everyPageHeaders(manifest) {
  const rule = manifest.headers?.find((h) => h.source === '/:path*');
  if (!rule) throw new Error('routes-manifest.json has no headers for /:path* (next.config.ts headers())');
  return rule.headers.map((h) => [h.key, h.value]);
}

function freePort() {
  return new Promise((ok, fail) => {
    const srv = createServer().listen(0, '127.0.0.1', () => {
      const { port } = /** @type {import('node:net').AddressInfo} */ (srv.address());
      srv.close(() => ok(port));
    });
    srv.on('error', fail);
  });
}

/**
 * Renders SNAPSHOT_PAGES once with the built app (`next start`, no cookies, no query) and writes them next to the
 * legal pages. Needs NEXT_PUBLIC_TURNSTILE_SITE_KEY (set per target by the deploy workflow): without it nothing is
 * written and those pages stay rendered by Next.js, as before.
 */
async function snapshots(appDir) {
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  if (!siteKey) {
    console.log('snapshots skipped: NEXT_PUBLIC_TURNSTILE_SITE_KEY is not set (sign-in pages stay rendered by Next.js)');
    return;
  }
  const port = await freePort();
  const next = resolve(appDir, 'node_modules/next/dist/bin/next');
  const server = spawn(process.execPath, [next, 'start', '-p', String(port), '-H', '127.0.0.1'], {
    cwd: appDir,
    env: { ...process.env, TURNSTILE_SITE_KEY: siteKey, NODE_ENV: 'production' },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  try {
    const base = `http://127.0.0.1:${port}`;
    for (let i = 0; ; i++) {
      try { await fetch(`${base}/icon.svg`); break; } catch (e) {
        if (i > 120) throw new Error(`next start did not come up: ${String(e)}`, { cause: e });
        await new Promise((r) => setTimeout(r, 500));
      }
    }
    for (const path of SNAPSHOT_PAGES) {
      const res = await fetch(base + path, { redirect: 'manual' });
      const page = snapshotOf({ status: res.status, headers: [...res.headers], html: await res.text() }, siteKey);
      const out = resolve(appDir, '.open-next/assets', OUT_DIR, `${path.slice(1)}.json`);
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, JSON.stringify(page));
      console.log(`snapshot ${path}: ${page.html.length} bytes -> .open-next/assets/${OUT_DIR}${path}.json`);
    }
  } finally {
    server.kill('SIGTERM');
  }
}

async function main(appDir) {
  const next = resolve(appDir, '.next');
  const headers = everyPageHeaders(JSON.parse(readFileSync(resolve(next, 'routes-manifest.json'), 'utf8')));
  for (const path of [...STATIC_PAGES, ...SHELL_PAGES]) {
    const html = readFileSync(resolve(next, 'server/app', `${path.slice(1)}.html`), 'utf8');
    if (!html.startsWith('<!DOCTYPE html>')) throw new Error(`${path}: not a built HTML page`);
    const out = resolve(appDir, '.open-next/assets', OUT_DIR, `${path.slice(1)}.json`);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, JSON.stringify({ html, headers }));
    console.log(`static page ${path}: ${html.length} bytes -> .open-next/assets/${OUT_DIR}${path}.json`);
  }
  const envOut = resolve(appDir, '.open-next/sovafit-public-env.mjs');
  // build: <target>:<commit> (SOVAFIT_BUILD, as next.config.ts sends it): worker.ts's own answers carry it too.
  writeFileSync(envOut, `export default ${JSON.stringify({ ...publicEnv(appDir), build: process.env.SOVAFIT_BUILD ?? '' })};\n`);
  console.log('public env -> .open-next/sovafit-public-env.mjs');
  await snapshots(appDir);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(resolve(dirname(fileURLToPath(import.meta.url)), '..')).catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
