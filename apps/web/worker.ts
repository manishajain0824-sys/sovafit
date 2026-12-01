// The web Worker's entry (wrangler.jsonc / wrangler.staging.jsonc "main"): OpenNext's Worker, plus one shortcut. The
// public legal pages and the signed-out sign-in / forgot-password pages are built once (src/lib/static-pages.ts) and
// served from the Worker's static files here, without loading the Next.js server, so they fit the Workers free plan's
// 10 ms of CPU per request. (The server bundle can't be loaded up front instead: OpenNext's instrumentation hook
// needs a request to run in.) Everything else, and these
// pages whenever the shortcut doesn't apply, goes to OpenNext exactly as before. Cloudflare-only glue: the app itself
// stays portable (a Vercel move drops this file; the pages are still built and served by Next.js).

// @ts-expect-error: written by `opennextjs-cloudflare build` (untyped JavaScript).
import openNext from './.open-next/worker.js';
import { staticPageAsset, staticPageResponse, type StaticPage } from './src/lib/static-pages';

type Env = { ASSETS: { fetch(input: string): Promise<Response> } } & Record<string, unknown>;
type OpenNextWorker = { fetch(request: Request, env: Env, ctx: unknown): Promise<Response> };

async function prebuilt(request: Request, env: Env): Promise<Response | null> {
  const asset = staticPageAsset(request, env);
  if (!asset) return null;
  try {
    const res = await env.ASSETS.fetch(`https://assets.local/${asset}`);
    if (!res.ok) return null;
    return staticPageResponse((await res.json()) as StaticPage, request);
  } catch {
    // A missing or unreadable file: Next.js renders the page, as before.
    return null;
  }
}

const worker = {
  async fetch(request: Request, env: Env, ctx: unknown): Promise<Response> {
    return (await prebuilt(request, env)) ?? (openNext as OpenNextWorker).fetch(request, env, ctx);
  },
};

export default worker;
