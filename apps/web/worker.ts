// The web Worker's entry (wrangler.jsonc / wrangler.staging.jsonc "main"): a small router in front of OpenNext. The
// Workers free plan allows 10 ms of CPU per request; loading and running the Next.js server costs 20 ms to over 100 ms,
// so the requests below are answered here without ever loading it:
//   * the public legal pages and the signed-out sign-in / forgot-password pages, built once (src/lib/static-pages.ts
//     STATIC_PAGES, SNAPSHOT_PAGES);
//   * the coach shell pages (SHELL_PAGES, app/(coach-shell)): the same empty page for everyone, filled in the browser
//     with the coach's own token (lib/coach-gate), so the database's row-level security guards the data;
//   * POST /api/vouch (src/worker/vouch.ts): the coach-site sign-in rule, then the database vouch, for those pages.
// Everything else, and these whenever the shortcut doesn't apply, goes to OpenNext exactly as before. OpenNext is
// imported lazily (on the first request that needs it: its instrumentation hook needs a request to run in anyway), so a
// request answered here never evaluates the Next.js bundle. Cloudflare-only glue: the app itself stays portable (a
// Vercel move drops this file; the pages are still built and served by Next.js, and /api/vouch has a Next.js route
// running the same handler).

// @ts-expect-error: written by scripts/static-pages.mjs at the end of `cf:build` ({ supabaseUrl, supabasePublicKey }).
import builtPublicEnv from './.open-next/sovafit-public-env.mjs';
import { shellPageAsset, staticPageAsset, staticPageResponse, type StaticPage } from './src/lib/static-pages';
import { hasSupabaseSessionCookie } from './src/worker/cookies';
import { handleVouch } from './src/worker/vouch';
import { vouchConfig } from './src/worker/vouch-config';

type Env = { ASSETS: { fetch(input: string): Promise<Response> } } & Record<string, unknown>;
type OpenNextWorker = { fetch(request: Request, env: Env, ctx: unknown): Promise<Response> };

const publicEnv = builtPublicEnv as { supabaseUrl: string; supabasePublicKey: string; build?: string };

let openNext: Promise<OpenNextWorker> | null = null;
/** OpenNext's Worker, evaluated on the first request that needs it (then kept for this isolate's life). */
function loadOpenNext(): Promise<OpenNextWorker> {
  // @ts-expect-error: written by `opennextjs-cloudflare build` (untyped JavaScript).
  openNext ??= import('./.open-next/worker.js').then((m: { default: OpenNextWorker }) => m.default);
  return openNext;
}

async function builtPage(asset: string, request: Request, env: Env): Promise<Response | null> {
  try {
    const res = await env.ASSETS.fetch(`https://assets.local/${asset}`);
    if (!res.ok) return null;
    return staticPageResponse((await res.json()) as StaticPage, request);
  } catch {
    // A missing or unreadable file: Next.js renders the page, as before.
    return null;
  }
}

async function fast(request: Request, env: Env): Promise<Response | null> {
  const path = new URL(request.url).pathname;
  if (path === '/api/vouch') return handleVouch(request, vouchConfig(env, publicEnv));
  const prebuilt = staticPageAsset(request, env);
  if (prebuilt) return builtPage(prebuilt, request, env);
  const shell = shellPageAsset(request, env, hasSupabaseSessionCookie(request.headers.get('cookie')));
  if (!shell) return null;
  if ('redirect' in shell) return new Response(null, { status: 307, headers: { Location: shell.redirect, 'Cache-Control': 'no-store' } });
  return builtPage(shell.asset, request, env);
}

const worker = {
  async fetch(request: Request, env: Env, ctx: unknown): Promise<Response> {
    const answer = await fast(request, env);
    if (!answer) return (await loadOpenNext()).fetch(request, env, ctx);
    // Every answer from here names its build, like Next.js's pages (next.config.ts): a check after a deploy can tell
    // this version from the one it replaced, which still serves some requests for a few seconds.
    if (publicEnv.build && !answer.headers.has('x-sovafit-build')) answer.headers.set('X-Sovafit-Build', publicEnv.build);
    // Marks an answer as worker.ts's own (never Next.js's, whose /api/vouch route answers the same JSON): the pre-deploy
    // route check (scripts/check-worker-routes.mjs) needs to tell them apart. Not secret: says only which layer answered.
    answer.headers.set('X-Sovafit-Router', 'worker');
    return answer;
  },
};

export default worker;
