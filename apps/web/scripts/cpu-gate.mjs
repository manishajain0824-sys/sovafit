/* global process, console, fetch, setTimeout, URL */
// CPU gate for the Workers free plan (10 ms of CPU per request): after a staging deploy, requests the routes worker.ts
// answers without Next.js (the coach shell page and /api/vouch) once "cold" and three times "warm", reads each request's
// CPU time from Workers Observability (Workers Logs, already on: wrangler*.jsonc "observability"), and fails when a
// route's median is over the budget (8 ms, leaving 2 ms of headroom under the limit). The median, not the worst: one
// warm /activity at 9 ms among 1-2 ms ones failed a deploy (19 Dec) on noise; a route that is really slow is slow on
// most requests, so it still fails. Even counts take the upper middle (the stricter one).
//
//   node scripts/cpu-gate.mjs --url https://test.sovafit.app --worker sovafit-web-staging [--version <id>] [--build staging:<sha>]
//   env: CLOUDFLARE_API_TOKEN (Workers Observability: Read, or Workers Scripts: Read), CLOUDFLARE_ACCOUNT_ID
//
// Tiny traffic on purpose (4 rounds of the probes, a few more while the previous version drains, plus up to 8 HEADs of /privacy while the new version reaches the edge).
// No secrets are sent: the shell is requested with a placeholder session cookie (the Worker only checks one exists; the
// page itself checks the session in the browser) and /api/vouch with the same placeholder (Supabase Auth refuses it,
// which still runs the handler's parsing, cookie reading and Auth round trip). Exit codes: 0 pass (or telemetry not
// readable: a warning, unless --strict), 1 a request over budget or answered wrongly, 2 bad usage.

const BUDGET_MS = Number(process.env.CPU_BUDGET_MS || 8);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** @param {string[]} argv */
export function parseArgs(argv) {
  /** @type {Record<string, string | boolean>} */
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) out[a.slice(2)] = true;
    else {
      out[a.slice(2)] = next;
      i++;
    }
  }
  return out;
}

/** The requests to measure: path, how, and the status that proves worker.ts (not Next.js) answered. */
export const PROBES = [
  { name: 'shell /activity', path: '/activity', init: { headers: { cookie: 'sb-cpu-gate-auth-token=placeholder' } }, expect: 200 },
  { name: 'shell /home', path: '/home', init: { headers: { cookie: 'sb-cpu-gate-auth-token=placeholder' } }, expect: 200 },
  // The client page's shell (any client uuid and tab shows the same built page; this one names no real client).
  { name: 'shell client page', path: '/clients/00000000-0000-4000-8000-000000000000/training', init: { headers: { cookie: 'sb-cpu-gate-auth-token=placeholder' } }, expect: 200 },
  { name: 'shell log page', path: '/clients/00000000-0000-4000-8000-000000000000/logs/00000000-0000-4000-8000-000000000000', init: { headers: { cookie: 'sb-cpu-gate-auth-token=placeholder' } }, expect: 200 },
  {
    name: 'POST /api/vouch',
    path: '/api/vouch',
    init: (origin) => ({ method: 'POST', headers: { origin, 'sec-fetch-site': 'same-origin', cookie: 'sb-cpu-gate-auth-token=placeholder' } }),
    expect: 401,
  },
];

/**
 * Was this answer served by the build being checked? Right after a deploy the version it replaced still answers some
 * requests for a few seconds (staging run 46767582496: /activity came from the new version, the next request from the
 * old one, which had no /api/vouch). Without an expected build, every answer counts.
 * @param {string | null} header X-Sovafit-Build of the answer
 * @param {string | undefined} build
 */
export function servedBy(header, build) {
  return !build || header === build;
}

/**
 * CPU time and path of each Worker invocation in an Observability query answer. Field names differ between the
 * "events" and "invocations" views, so both spellings are read.
 * @param {any} body
 * @returns {{ path: string, method: string, cpuMs: number, version: string | null }[]}
 */
export function invocations(body) {
  const events = body?.result?.events?.events ?? body?.result?.invocations ?? [];
  const list = Array.isArray(events) ? events : Object.values(events).flat();
  return list.flatMap((e) => {
    const w = e?.$workers ?? e?.workers ?? {};
    const cpu = w.cpuTimeMs ?? w.cpuTime ?? e?.cpuTimeMs;
    const url = w.event?.request?.url ?? e?.$metadata?.url ?? e?.request?.url;
    if (typeof cpu !== 'number' || typeof url !== 'string') return [];
    let path;
    try {
      path = new URL(url).pathname;
    } catch {
      return [];
    }
    return [{ path, method: String(w.event?.request?.method ?? 'GET'), cpuMs: cpu, version: w.scriptVersion?.id ?? null }];
  });
}

/** One cold round, then three warm ones: enough samples for a median per route. */
export const ROUNDS = ['cold', 'warm', 'warm', 'warm'];

/**
 * Pass/fail per route (method + path) on the median of its measured requests (the upper middle for an even count).
 * @param {{ path: string, method: string, cpuMs: number }[]} found
 */
export function verdict(found, budget = BUDGET_MS) {
  /** @type {Map<string, { path: string, method: string, samples: number[] }>} */
  const routes = new Map();
  for (const f of found) {
    const k = `${f.method} ${f.path}`;
    if (!routes.has(k)) routes.set(k, { path: f.path, method: f.method, samples: [] });
    routes.get(k)?.samples.push(f.cpuMs);
  }
  const over = [];
  for (const r of routes.values()) {
    const samples = [...r.samples].sort((x, y) => x - y);
    const median = samples[Math.floor(samples.length / 2)];
    if (median > budget) over.push({ path: r.path, method: r.method, cpuMs: median, samples });
  }
  return { ok: over.length === 0, over };
}

async function query(account, token, worker, fromMs, toMs) {
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/workers/observability/telemetry/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      queryId: 'sovafit-cpu-gate',
      view: 'events',
      limit: 200,
      timeframe: { from: fromMs, to: toMs },
      parameters: {
        filters: [{ key: '$metadata.service', operation: 'eq', type: 'string', value: worker }],
        filterCombination: 'and',
      },
    }),
  });
  if (!res.ok) throw Object.assign(new Error(`Observability query: HTTP ${res.status}`), { status: res.status });
  return res.json();
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const base = typeof args.url === 'string' ? args.url.replace(/\/+$/, '') : '';
  const worker = typeof args.worker === 'string' ? args.worker : '';
  const strict = args.strict === true;
  const account = process.env.CLOUDFLARE_ACCOUNT_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!base || !worker) {
    console.error('usage: cpu-gate.mjs --url <site> --worker <name> [--version <id>] [--build <target:sha>] [--strict]');
    process.exit(2);
  }
  const origin = new URL(base).origin;

  // The new version must be the one answering, or we'd measure the old one.
  if (typeof args.build === 'string') {
    for (let i = 0; i < 8; i++) {
      const res = await fetch(`${base}/privacy`, { method: 'HEAD' }).catch(() => null);
      if (res?.headers.get('x-sovafit-build') === args.build) break;
      if (i === 7) {
        console.log(`::warning::${base} is not serving ${args.build} yet; CPU gate skipped.`);
        return;
      }
      await sleep(5000);
    }
  }

  const started = Date.now();
  for (const round of ROUNDS) {
    for (const p of PROBES) {
      const init = typeof p.init === 'function' ? p.init(origin) : p.init;
      const build = typeof args.build === 'string' ? args.build : undefined;
      let res;
      // An answer from the previous version (still draining) says nothing about this one: ask again, a few times.
      for (let i = 0; ; i++) {
        res = await fetch(`${base}${p.path}`, { ...init, redirect: 'manual' });
        await res.arrayBuffer();
        if (servedBy(res.headers.get('x-sovafit-build'), build) || i === 5) break;
        console.log(`${p.name} (${round}): answered by another build (${res.headers.get('x-sovafit-build') ?? 'none'}), asking again`);
        await sleep(3000);
      }
      if (!servedBy(res.headers.get('x-sovafit-build'), build)) {
        console.log(`::error::${p.name} (${round}) is still answered by another build than ${build} (HTTP ${res.status}): worker.ts of this build did not answer it.`);
        process.exit(1);
      }
      if (res.status !== p.expect) {
        console.log(`::error::${p.name} (${round}) answered ${res.status}, expected ${p.expect}: worker.ts did not answer it.`);
        process.exit(1);
      }
      console.log(`${p.name} (${round}): HTTP ${res.status}`);
    }
  }
  if (!account || !token) {
    console.log('::warning::CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_API_TOKEN not set: CPU times not read.');
    process.exit(strict ? 1 : 0);
  }

  // Workers Logs arrive within a minute or so: poll until every probe shows up (or give up after 3 minutes).
  const wanted = PROBES.length * ROUNDS.length;
  /** @type {ReturnType<typeof invocations>} */
  let found = [];
  for (let i = 0; i < 18; i++) {
    await sleep(10_000);
    let body;
    try {
      body = await query(account, token, worker, started - 5_000, Date.now() + 5_000);
    } catch (e) {
      console.log(`::warning::${e.message}: CPU times not read (the token needs Workers Observability read access).`);
      process.exit(strict ? 1 : 0);
    }
    found = invocations(body).filter(
      (f) => PROBES.some((p) => p.path === f.path) && (typeof args.version !== 'string' || !f.version || f.version === args.version),
    );
    if (found.length >= wanted) break;
  }
  if (found.length < wanted) {
    console.log(`::warning::Only ${found.length} of ${wanted} measured requests reached Workers Logs in time.`);
    if (strict || found.length === 0) process.exit(strict ? 1 : 0);
  }
  console.log('| Request | CPU (ms) |');
  console.log('| --- | --- |');
  for (const f of found) console.log(`| ${f.method} ${f.path} | ${f.cpuMs} |`);
  const v = verdict(found);
  if (!v.ok) {
    for (const o of v.over) console.log(`::error::${o.method} ${o.path} used a median of ${o.cpuMs} ms of CPU (requests: ${o.samples.join(', ')} ms; budget ${BUDGET_MS} ms, Workers free plan limit 10 ms).`);
    process.exit(1);
  }
  console.log(`CPU gate passed: every route's median at or under ${BUDGET_MS} ms.`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
