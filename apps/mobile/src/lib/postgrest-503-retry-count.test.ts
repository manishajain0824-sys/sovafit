// Deterministic proof of how many network attempts a GET makes when the server answers 503 / 520, through the real
// createClient + postgrest-js fetchWithRetry (1 s, 2 s, 4 s backoff, up to 3 retries) and our real guarded fetch.
// Fake clock, fake network. No product code is changed.
import { createClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGuardedFetch } from './request-limiter';

const BASE = 'https://x.supabase.co';
const MAX = 5;
const TIMEOUT = 20_000;

/** Fake network answering every request with `status`; records attempts, retry headers and concurrency. */
function statusNet(status: number) {
  let active = 0;
  let peak = 0;
  const attempts: Array<{ url: string; method: string; retry: string | null; at: number }> = [];
  const f = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    attempts.push({ url, method: init?.method ?? 'GET', retry: new Headers(init?.headers).get('X-Retry-Count'), at: Date.now() });
    active++;
    peak = Math.max(peak, active);
    return new Promise<Response>((resolve) => {
      setTimeout(() => {
        active--;
        resolve(new Response('{"message":"busy"}', { status, headers: { 'content-type': 'application/json' } }));
      }, 100);
    });
  }) as typeof fetch;
  return { fetch: f, attempts, inFlight: () => active, peak: () => peak };
}

const make = (g: ReturnType<typeof createGuardedFetch>) =>
  createClient(BASE, 'sb_publishable_test', { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: g.fetch } });

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe.each([503, 520])('postgrest-js retry of a real %i response', (status) => {
  it('with the breaker out of the way: 1 + 3 attempts at 1, 2, 4 s backoff, each re-entering the limiter', async () => {
    const net = statusNet(status);
    const g = createGuardedFetch(net.fetch, { max: MAX, timeoutMs: TIMEOUT, breaker: { threshold: 1000 } });
    const client = make(g);
    const done = Promise.resolve(client.from('messages').select('*'));
    // Between attempts (during the backoff sleep) the slot must be free again.
    await vi.advanceTimersByTimeAsync(101);
    expect(net.attempts).toHaveLength(1);
    expect(net.inFlight()).toBe(0);
    await vi.advanceTimersByTimeAsync(60_000);
    const r = await done;
    expect(net.attempts).toHaveLength(4);
    expect(net.attempts.map((a) => a.retry)).toEqual([null, '1', '2', '3']);
    // gaps: 100 ms response + 1 s, 2 s, 4 s sleeps
    expect(net.attempts.map((a) => a.at - net.attempts[0].at)).toEqual([0, 1_100, 3_200, 7_300]);
    expect(net.peak()).toBeLessThanOrEqual(MAX);
    expect(net.inFlight()).toBe(0);
    expect(r.error).toBeTruthy();
    expect(r.status).toBe(status);
  });

  it('with the real breaker: the 3rd 503 in 30 s opens it, so the 4th attempt is held and never reaches the network', async () => {
    const net = statusNet(status);
    const g = createGuardedFetch(net.fetch, { max: MAX, timeoutMs: TIMEOUT });
    const client = make(g);
    const done = Promise.resolve(client.from('messages').select('*'));
    await vi.advanceTimersByTimeAsync(8_000); // the 4th attempt would run at 7.3 s; the hold lasts at least 30 s from 3.2 s
    const r = await done;
    expect(net.attempts).toHaveLength(3);
    expect(g.breakerOpen()).toBe(true);
    expect(r.error).toBeTruthy(); // held read fails like offline (ABORT_ERR: not retried again)
    expect(net.inFlight()).toBe(0);
    // held reads now make 0 network attempts, even through postgrest-js
    const before = net.attempts.length;
    const held = Promise.resolve(client.from('messages').select('*'));
    await vi.advanceTimersByTimeAsync(10_000);
    expect((await held).error).toBeTruthy();
    expect(net.attempts).toHaveLength(before);
  });
});

describe('postgrest-js retry only applies to GET', () => {
  it('a POST answered 503 is attempted exactly once', async () => {
    const net = statusNet(503);
    const g = createGuardedFetch(net.fetch, { max: MAX, timeoutMs: TIMEOUT });
    const r = Promise.resolve(make(g).from('messages').insert({ body: 'hi' }));
    await vi.advanceTimersByTimeAsync(60_000);
    await r;
    expect(net.attempts).toHaveLength(1);
  });
});

describe('many concurrent 503 GETs', () => {
  it('stay within 5 in flight across all retry rounds', async () => {
    const net = statusNet(503);
    const g = createGuardedFetch(net.fetch, { max: MAX, timeoutMs: TIMEOUT, maxQueue: 500, breaker: { threshold: 100_000 } });
    const client = make(g);
    const all = Array.from({ length: 30 }, (_, i) => Promise.resolve(client.from(`t${i}`).select('*')));
    await vi.advanceTimersByTimeAsync(120_000);
    await Promise.all(all);
    expect(net.attempts).toHaveLength(30 * 4);
    expect(net.peak()).toBe(MAX);
    expect(net.inFlight()).toBe(0);
  });
});
