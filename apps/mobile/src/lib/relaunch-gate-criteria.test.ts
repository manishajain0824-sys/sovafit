 
// Deterministic proof of the 4 group-chat relaunch criteria that the staging run could not measure
// (~/sovafit-ops/backlog/groupchat-relaunch-evidence.md): fake clock, fake network, real limiter/breaker/guarded fetch,
// and the real @supabase/postgrest-js retry path via createClient. No product code is changed.
import { createClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGuardedFetch } from './request-limiter';

const BASE = 'https://x.supabase.co';
const MAX = 5;
const TIMEOUT = 20_000;

interface Net {
  fetch: typeof fetch;
  inFlight: () => number;
  peak: () => number;
  calls: Array<{ url: string; method: string }>;
  /** URLs in the order they reached the network. */
  started: string[];
}

/** Fake network: every request takes `latencyMs` of fake time (or hangs when `hang(url)`), and honours abort. */
function fakeNet(latencyMs: number, hang: (url: string) => boolean = () => false): Net {
  let active = 0;
  let peak = 0;
  const calls: Net['calls'] = [];
  const started: string[] = [];
  const f = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, method: init?.method ?? 'GET' });
    started.push(url);
    active++;
    peak = Math.max(peak, active);
    return new Promise<Response>((resolve, reject) => {
      let done = false;
      const finish = () => {
        if (done) return false;
        done = true;
        active--;
        return true;
      };
      init?.signal?.addEventListener('abort', () => {
        if (finish()) reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
      });
      if (!hang(url)) {
        setTimeout(() => {
          if (finish()) resolve(new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } }));
        }, latencyMs);
      }
    });
  }) as typeof fetch;
  return { fetch: f, inFlight: () => active, peak: () => peak, calls, started };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('relaunch gate: max requests in flight <= 5', () => {
  it('10 cold-start bursts of 110 requests in 60 s of fake time never exceed 5 in flight', async () => {
    const net = fakeNet(300);
    const g = createGuardedFetch(net.fetch, { max: MAX, timeoutMs: TIMEOUT });
    const settled: Promise<unknown>[] = [];
    for (let cycle = 0; cycle < 10; cycle++) {
      for (let i = 0; i < 110; i++) {
        const method = i % 10 === 0 ? 'POST' : 'GET'; // a few writes mixed in
        settled.push(g.fetch(`${BASE}/rest/v1/t${i}`, { method }).catch(() => undefined));
      }
      expect(net.inFlight()).toBeLessThanOrEqual(MAX);
      await vi.advanceTimersByTimeAsync(6_000); // 10 cycles x 6 s = 60 s
      expect(net.peak()).toBeLessThanOrEqual(MAX);
    }
    await vi.advanceTimersByTimeAsync(60_000);
    await Promise.all(settled);
    expect(net.peak()).toBe(MAX); // the cap was actually reached, so the bound is not vacuous
    expect(net.inFlight()).toBe(0);
  });
});

describe('relaunch gate: forced timeout = exactly 1 network request', () => {
  it('a GET that hangs past the timeout through the real postgrest-js client is attempted once, not retried', async () => {
    const net = fakeNet(0, () => true);
    const g = createGuardedFetch(net.fetch, { max: MAX, timeoutMs: TIMEOUT });
    const client = createClient(BASE, 'sb_publishable_test', {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: g.fetch },
    });
    const done = Promise.resolve(client.from('messages').select('*'));
    await vi.advanceTimersByTimeAsync(TIMEOUT + 1);
    const r = await done;
    // postgrest-js retry delays are 1 s, 2 s, 4 s: run well past all of them to prove no second attempt appears.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(r.error).toBeTruthy();
    expect(net.calls.filter((c) => c.url.includes('/rest/v1/messages'))).toHaveLength(1);
  });
});

describe('relaunch gate: writes are not starved by reads', () => {
  it('a write queued behind 100 reads takes the first slot that frees, ahead of every queued read', async () => {
    const net = fakeNet(1_000);
    // maxQueue large so no read is dropped: this isolates ordering.
    const g = createGuardedFetch(net.fetch, { max: MAX, timeoutMs: TIMEOUT, maxQueue: 500 });
    const all: Promise<unknown>[] = [];
    for (let i = 0; i < 100; i++) all.push(g.fetch(`${BASE}/rest/v1/read${i}`).catch(() => undefined));
    expect(net.started).toHaveLength(MAX); // 5 reads running, 95 queued
    all.push(g.fetch(`${BASE}/rest/v1/messages`, { method: 'POST' }).catch(() => undefined));
    await vi.advanceTimersByTimeAsync(1_001); // first 5 reads finish, slots refill
    expect(net.started[MAX]).toBe(`${BASE}/rest/v1/messages`); // delayed behind 0 queued reads
    await vi.advanceTimersByTimeAsync(120_000);
    await Promise.all(all);
  });

  it('5 writes behind a full read queue all start before any queued read', async () => {
    const net = fakeNet(1_000);
    const g = createGuardedFetch(net.fetch, { max: MAX, timeoutMs: TIMEOUT, maxQueue: 500 });
    const all: Promise<unknown>[] = [];
    for (let i = 0; i < 50; i++) all.push(g.fetch(`${BASE}/rest/v1/read${i}`).catch(() => undefined));
    for (let i = 0; i < 5; i++) all.push(g.fetch(`${BASE}/rest/v1/w${i}`, { method: 'PATCH' }).catch(() => undefined));
    await vi.advanceTimersByTimeAsync(1_001);
    expect(net.started.slice(MAX, MAX * 2)).toEqual([0, 1, 2, 3, 4].map((i) => `${BASE}/rest/v1/w${i}`));
    await vi.advanceTimersByTimeAsync(120_000);
    await Promise.all(all);
  });
});

describe('relaunch gate: token refresh under a stuffed queue', () => {
  it('/auth/v1/token completes while all 5 slots hang and the queue is full', async () => {
    const net = fakeNet(100, (u) => u.includes('/rest/v1/stuck'));
    const g = createGuardedFetch(net.fetch, { max: MAX, timeoutMs: TIMEOUT, maxQueue: 60 });
    const reads: Promise<unknown>[] = [];
    for (let i = 0; i < MAX + 60; i++) reads.push(g.fetch(`${BASE}/rest/v1/stuck${i}`).catch(() => undefined));
    expect(net.inFlight()).toBe(MAX);
    let refreshed: Response | undefined;
    const refresh = g
      .fetch(`${BASE}/auth/v1/token?grant_type=refresh_token`, { method: 'POST', body: '{}' })
      .then((r) => (refreshed = r));
    await vi.advanceTimersByTimeAsync(150); // far below the 20 s timeout: the 5 slots are still stuck
    expect(refreshed?.status).toBe(200);
    await refresh;
    expect(net.inFlight()).toBe(MAX); // the refresh did not wait for the stuck reads
    await vi.advanceTimersByTimeAsync(TIMEOUT * 10);
    await Promise.all(reads);
  });
});
