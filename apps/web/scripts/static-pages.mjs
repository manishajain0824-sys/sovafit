/* global process, console */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Runs at the end of `cf:build`: copies the build-time HTML of the public legal pages (Next.js prerenders them:
// `force-static` in app/(legal)/layout.tsx) into the Worker's static files, with the headers next.config.ts sends on
// every page (security headers, X-Sovafit-Build), for worker.ts to serve without loading Next.js
// (src/lib/static-pages.ts). Fails the build if a page or the headers are missing, so a deploy never ships half of it.

/** Keep in step with STATIC_PAGES in src/lib/static-pages.ts (a test checks). */
export const STATIC_PAGES = ['/privacy', '/terms'];
const OUT_DIR = 'cdn-cgi/_sovafit_static';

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

function main(appDir) {
  const next = resolve(appDir, '.next');
  const headers = everyPageHeaders(JSON.parse(readFileSync(resolve(next, 'routes-manifest.json'), 'utf8')));
  for (const path of STATIC_PAGES) {
    const html = readFileSync(resolve(next, 'server/app', `${path.slice(1)}.html`), 'utf8');
    if (!html.startsWith('<!DOCTYPE html>')) throw new Error(`${path}: not a built HTML page`);
    const out = resolve(appDir, '.open-next/assets', OUT_DIR, `${path.slice(1)}.json`);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, JSON.stringify({ html, headers }));
    console.log(`static page ${path}: ${html.length} bytes -> .open-next/assets/${OUT_DIR}${path}.json`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(resolve(dirname(fileURLToPath(import.meta.url)), '..'));
}
