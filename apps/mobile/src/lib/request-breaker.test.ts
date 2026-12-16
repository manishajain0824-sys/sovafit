/* eslint-disable @typescript-eslint/require-await -- test doubles return promises without awaiting */
import { describe, expect, it } from 'vitest';
import { buildId, createBreaker, isAuthUrl, requestKind } from './request-breaker';
import { createGuardedFetch, createLimiter, networkError } from './request-limiter';

const clock = () => {
  let t = 1_000_000;
  return { now: () => t, advance: (ms: number) => (t += ms) };
};
const res = (status: number) => ({ status }) as Response;
const deferred = <T = void>() => {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
};
// Test doubles take the url as a string; the real fetch also takes URL and Request.
const asFetch = (f: unknown) => f as typeof fetch;
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('createBreaker', () => {
  it('stays closed below 3 failures and forgets failures older than 30 s', () => {
    const c = clock();
    const b = createBreaker({ now: c.now, random: () => 0 });
    b.failure();
    b.failure();
    c.advance(31_000);
    b.failure();
    expect(b.check()).toBe('allow');
    b.failure();
    b.failure();
    expect(b.check()).toBe('hold');
  });

  it('holds 30 s, lets exactly one probe through, then holds 60 s after a failed probe, then 120 s, then stays at 120', () => {
    const c = clock();
    const b = createBreaker({ now: c.now, random: () => 0 });
    for (let i = 0; i < 3; i++) b.failure();
    expect(b.check()).toBe('hold');
    c.advance(29_999);
    expect(b.check()).toBe('hold');
    c.advance(1);
    expect(b.check()).toBe('probe');
    expect(b.check()).toBe('hold'); // only one probe at a time
    b.failure();
    c.advance(59_999);
    expect(b.check()).toBe('hold');
    c.advance(1);
    expect(b.check()).toBe('probe');
    b.failure();
    c.advance(120_000);
    expect(b.check()).toBe('probe');
    b.failure();
    c.advance(119_999);
    expect(b.check()).toBe('hold');
    c.advance(1);
    expect(b.check()).toBe('probe');
  });

  it('adds up to 25% jitter to the hold', () => {
    const c = clock();
    const b = createBreaker({ now: c.now, random: () => 1 });
    for (let i = 0; i < 3; i++) b.failure();
    c.advance(37_499);
    expect(b.check()).toBe('hold');
    c.advance(1);
    expect(b.check()).toBe('probe');
  });

  it('closes on one success and starts from 30 s again', () => {
    const c = clock();
    const b = createBreaker({ now: c.now, random: () => 0 });
    for (let i = 0; i < 3; i++) b.failure();
    c.advance(30_000);
    expect(b.check()).toBe('probe');
    b.success();
    expect(b.check()).toBe('allow');
    expect(b.isOpen()).toBe(false);
    for (let i = 0; i < 3; i++) b.failure();
    c.advance(30_000);
    expect(b.check()).toBe('probe');
  });

  it('ignores stragglers that fail while it is held', () => {
    const c = clock();
    const b = createBreaker({ now: c.now, random: () => 0 });
    for (let i = 0; i < 3; i++) b.failure();
    for (let i = 0; i < 5; i++) b.failure();
    c.advance(30_000);
    expect(b.check()).toBe('probe'); // still the first hold length
  });
});

describe('requestKind / isAuthUrl / buildId', () => {
  it('treats GET and HEAD as reads, known read rpcs as reads, everything else as writes', () => {
    expect(requestKind(undefined, 'https://x/rest/v1/foods')).toBe('read');
    expect(requestKind('HEAD', 'https://x/rest/v1/foods')).toBe('read');
    expect(requestKind('POST', 'https://x/rest/v1/rpc/get_my_coach')).toBe('read');
    expect(requestKind('POST', 'https://x/rest/v1/rpc/group_unread_counts')).toBe('read');
    expect(requestKind('POST', 'https://x/rest/v1/rpc/get_or_create_conversation')).toBe('write');
    expect(requestKind('POST', 'https://x/rest/v1/rpc/save_workout_log')).toBe('write');
    expect(requestKind('POST', 'https://x/rest/v1/rpc/some_new_thing')).toBe('write');
    expect(requestKind('POST', 'https://x/rest/v1/messages')).toBe('write');
    expect(requestKind('PATCH', 'https://x/rest/v1/messages?id=eq.1')).toBe('write');
    expect(requestKind('DELETE', 'https://x/rest/v1/messages?id=eq.1')).toBe('write');
  });
  it('spots auth urls', () => {
    expect(isAuthUrl('https://x/auth/v1/token?grant_type=refresh_token')).toBe(true);
    expect(isAuthUrl('https://x/rest/v1/auth_things')).toBe(false);
  });
  it('uses the OTA id, else the app version', () => {
    expect(buildId({ updateId: 'abc-123', appVersion: '1.2.0' })).toBe('caltracker-ota/abc-123');
    expect(buildId({ updateId: null, appVersion: '1.2.0', buildNumber: '19' })).toBe('caltracker-app/1.2.0+19');
    expect(buildId({})).toBe('caltracker-app/unknown');
  });
});

describe('createLimiter priority, cap and drop', () => {
  it('starts queued writes before queued reads', async () => {
    const l = createLimiter(1);
    const gate = deferred();
    const order: string[] = [];
    const p0 = l.run(() => gate.promise);
    const mk = (name: string, kind: 'read' | 'write') =>
      l.run(async () => void order.push(name), null, { kind });
    const ps = [mk('r1', 'read'), mk('r2', 'read'), mk('w1', 'write'), mk('w2', 'write')];
    gate.resolve();
    await Promise.all([p0, ...ps]);
    expect(order).toEqual(['w1', 'w2', 'r1', 'r2']);
  });

  it('caps the queue by dropping the oldest queued read', async () => {
    const l = createLimiter(1, { maxQueue: 2 });
    const gate = deferred();
    const p0 = l.run(() => gate.promise);
    const a = l.run(async () => 'a');
    const b = l.run(async () => 'b');
    const c = l.run(async () => 'c');
    await expect(a).rejects.toThrow('Network request failed');
    expect(l.queued()).toBe(2);
    gate.resolve();
    await p0;
    await expect(Promise.all([b, c])).resolves.toEqual(['b', 'c']);
  });

  it('never drops a write to make room', async () => {
    const l = createLimiter(1, { maxQueue: 1 });
    const gate = deferred();
    const p0 = l.run(() => gate.promise);
    const w = l.run(async () => 'w', null, { kind: 'write' });
    const r = l.run(async () => 'r');
    gate.resolve();
    await p0;
    await expect(Promise.all([w, r])).resolves.toEqual(['w', 'r']);
  });

  it('dropQueuedReads rejects waiting reads only', async () => {
    const l = createLimiter(1);
    const gate = deferred();
    const p0 = l.run(() => gate.promise);
    const r = l.run(async () => 'r');
    const w = l.run(async () => 'w', null, { kind: 'write' });
    expect(l.dropQueuedReads()).toBe(1);
    await expect(r).rejects.toThrow('Network request failed');
    gate.resolve();
    await p0;
    await expect(w).resolves.toBe('w');
  });
});

describe('createGuardedFetch', () => {
  const opts = (c: ReturnType<typeof clock>, extra = {}) => ({
    max: 5,
    timeoutMs: 20_000,
    breaker: { now: c.now, random: () => 0 },
    ...extra,
  });
  const busyBase = (calls: string[]) => async (u: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? 'GET'} ${u}`);
    return res(504);
  };

  it('holds reads after 3 x 504, keeps writes going, and a successful probe closes it', async () => {
    const c = clock();
    const calls: string[] = [];
    let status = 504;
    const base = async (u: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? 'GET'} ${u}`);
      return res(status);
    };
    const g = createGuardedFetch(asFetch(base), opts(c));
    for (let i = 0; i < 3; i++) await g.fetch('https://x/rest/v1/a');
    expect(g.breakerOpen()).toBe(true);
    const before = calls.length;
    await expect(g.fetch('https://x/rest/v1/a')).rejects.toThrow('Network request failed');
    expect(calls.length).toBe(before); // nothing went out
    status = 201;
    await g.fetch('https://x/rest/v1/messages', { method: 'POST' });
    expect(calls.length).toBe(before + 1); // the write went through
    expect(g.breakerOpen()).toBe(false); // and its success closed the breaker
  });

  it('after the hold, one probe goes out; success closes, other reads wait for it', async () => {
    const c = clock();
    const gate = deferred<Response>();
    let n = 0;
    const calls: string[] = [];
    const base = async (u: string) => {
      calls.push(u);
      return n++ < 3 ? res(504) : gate.promise;
    };
    const g = createGuardedFetch(asFetch(base), opts(c));
    for (let i = 0; i < 3; i++) await g.fetch('https://x/rest/v1/a');
    c.advance(30_000);
    const probe = g.fetch('https://x/rest/v1/probe');
    await tick();
    await expect(g.fetch('https://x/rest/v1/other')).rejects.toThrow('Network request failed');
    expect(calls).toHaveLength(4);
    gate.resolve(res(200));
    await probe;
    expect(g.breakerOpen()).toBe(false);
    await expect(g.fetch('https://x/rest/v1/after')).resolves.toBeTruthy();
  });

  it('counts a 20 s abort as a failure and sends exactly one request (no library-style retry)', async () => {
    const c = clock();
    const calls: string[] = [];
    // Hermes-shaped abort: not named AbortError, as the device check will confirm or refute.
    const base = (u: string, init?: RequestInit) =>
      new Promise<Response>((_res, rej) => {
        calls.push(u);
        init?.signal?.addEventListener('abort', () => rej(Object.assign(new Error('Aborted'), { name: 'Error' })));
      });
    const g = createGuardedFetch(asFetch(base), { ...opts(c), timeoutMs: 5 });
    const err = await g.fetch('https://x/rest/v1/a').catch((e: unknown) => e as Error & { code?: string });
    expect(calls).toHaveLength(1);
    // postgrest-js fetchWithRetry rethrows without retrying when name is AbortError or code is ABORT_ERR.
    expect(err).toMatchObject({ message: 'Network request failed', code: 'ABORT_ERR' });
    for (let i = 0; i < 2; i++) await g.fetch('https://x/rest/v1/a').catch(() => 0);
    expect(g.breakerOpen()).toBe(true);
  });

  it('does not count a caller abort or a 4xx as a server failure', async () => {
    const c = clock();
    const base = async () => res(401);
    const g = createGuardedFetch(asFetch(base), opts(c));
    for (let i = 0; i < 5; i++) await g.fetch('https://x/rest/v1/a');
    expect(g.breakerOpen()).toBe(false);
  });

  it('does not let writes starve behind a read queue, and starts them first', async () => {
    const c = clock();
    const started: string[] = [];
    const gates: Array<() => void> = [];
    const base = (u: string) =>
      new Promise<Response>((r) => {
        started.push(u);
        gates.push(() => r(res(200)));
      });
    const g = createGuardedFetch(asFetch(base), opts(c));
    const reads = Array.from({ length: 20 }, (_, i) => g.fetch(`https://x/rest/v1/r${i}`));
    const w = g.fetch('https://x/rest/v1/save', { method: 'POST' });
    await tick();
    expect(started).toHaveLength(5);
    gates.splice(0).forEach((f) => f()); // first 5 finish
    await tick();
    expect(started[5]).toBe('https://x/rest/v1/save');
    while (started.length < 21) {
      gates.splice(0).forEach((f) => f());
      await tick();
    }
    gates.splice(0).forEach((f) => f());
    await Promise.all([...reads, w]);
  });

  it('never has more than 5 in flight on the main lane', async () => {
    const c = clock();
    let inFlight = 0;
    let peak = 0;
    const base = async () => {
      peak = Math.max(peak, ++inFlight);
      await tick();
      inFlight--;
      return res(200);
    };
    const g = createGuardedFetch(asFetch(base), opts(c));
    await Promise.all(Array.from({ length: 40 }, (_, i) => g.fetch(`https://x/rest/v1/r${i}`, i % 3 ? undefined : { method: 'PATCH' })));
    expect(peak).toBe(5);
  });

  it('token refresh survives a stuffed queue: auth has its own lane, even while the breaker holds reads', async () => {
    const c = clock();
    const started: string[] = [];
    const base = (u: string) =>
      new Promise<Response>(() => {
        started.push(u);
      }); // reads never finish
    const g = createGuardedFetch(asFetch(base), opts(c));
    for (let i = 0; i < 100; i++) void g.fetch(`https://x/rest/v1/r${i}`).catch(() => 0);
    void g.fetch('https://x/auth/v1/token?grant_type=refresh_token', { method: 'POST' });
    await tick();
    expect(started).toContain('https://x/auth/v1/token?grant_type=refresh_token');
    expect(started.filter((s) => s.includes('/rest/')).length).toBe(5);
  });

  it('auth is not held by an open breaker and its failures do not open it', async () => {
    const c = clock();
    const calls: string[] = [];
    const g = createGuardedFetch(asFetch(busyBase(calls)), opts(c));
    for (let i = 0; i < 5; i++) await g.fetch('https://x/auth/v1/token', { method: 'POST' });
    expect(g.breakerOpen()).toBe(false);
    for (let i = 0; i < 3; i++) await g.fetch('https://x/rest/v1/a');
    expect(g.breakerOpen()).toBe(true);
    await expect(g.fetch('https://x/auth/v1/token', { method: 'POST' })).resolves.toBeTruthy();
  });

  it('caps the queue at 60 and drops the oldest reads', async () => {
    const c = clock();
    const base = () => new Promise<Response>(() => {});
    const g = createGuardedFetch(asFetch(base), opts(c));
    const results = Array.from({ length: 70 }, (_, i) => g.fetch(`https://x/rest/v1/r${i}`).then(() => 'ok', () => 'dropped'));
    await tick();
    // 5 in flight, 60 queued, 5 dropped (the oldest queued ones: r5..r9)
    expect((await Promise.race([Promise.all(results.slice(5, 10)), tick().then(() => null)]))?.every((r) => r === 'dropped')).toBe(true);
  });

  it('drops queued reads when the app goes to the background, keeps queued writes', async () => {
    const c = clock();
    const gates: Array<() => void> = [];
    const base = () => new Promise<Response>((r) => gates.push(() => r(res(200))));
    const g = createGuardedFetch(asFetch(base), opts(c, { max: 1 }));
    const first = g.fetch('https://x/rest/v1/first');
    const read = g.fetch('https://x/rest/v1/queued').then(() => 'ok', () => 'dropped');
    const write = g.fetch('https://x/rest/v1/save', { method: 'POST' });
    await tick();
    expect(g.dropQueuedReads()).toBe(1);
    expect(await read).toBe('dropped');
    gates.splice(0).forEach((f) => f());
    await first;
    await tick();
    gates.splice(0).forEach((f) => f());
    await expect(write).resolves.toBeTruthy();
  });

  it('adds the build id to x-client-info on every request, keeping the library value, including exempt storage', async () => {
    const c = clock();
    const seen: Array<string | null> = [];
    const base = async (_u: RequestInfo | URL, init?: RequestInit) => {
      seen.push(new Headers(init?.headers).get('x-client-info'));
      return res(200);
    };
    const g = createGuardedFetch(asFetch(base), opts(c, { buildId: 'caltracker-ota/u1' }));
    await g.fetch('https://x/rest/v1/a', { headers: { 'x-client-info': 'supabase-js-react-native/2' } });
    await g.fetch('https://x/auth/v1/token', { method: 'POST' });
    await g.fetch('https://x/storage/v1/object/a', { method: 'POST' });
    expect(seen).toEqual(['supabase-js-react-native/2 caltracker-ota/u1', 'caltracker-ota/u1', 'caltracker-ota/u1']);
  });

  it.each([500, 502])('a %i probe re-opens the breaker with the next hold (60 s), never stuck probing', async (code) => {
    const c = clock();
    let status = 504;
    const g = createGuardedFetch(asFetch(async () => res(status)), opts(c));
    for (let i = 0; i < 3; i++) await g.fetch('https://x/rest/v1/a');
    c.advance(30_000);
    status = code;
    await g.fetch('https://x/rest/v1/probe');
    await expect(g.fetch('https://x/rest/v1/a')).rejects.toThrow('Network request failed');
    c.advance(59_999);
    await expect(g.fetch('https://x/rest/v1/a')).rejects.toThrow('Network request failed');
    c.advance(1);
    status = 200;
    await expect(g.fetch('https://x/rest/v1/a')).resolves.toBeTruthy(); // next probe goes out
    expect(g.breakerOpen()).toBe(false);
  });

  it('a probe that throws or is cancelled by the caller never leaves the breaker stuck', async () => {
    const c = clock();
    let mode: 'busy' | 'throw' | 'hang' | 'ok' = 'busy';
    const base = (_u: string, init?: RequestInit) => {
      if (mode === 'busy') return Promise.resolve(res(504));
      if (mode === 'throw') return Promise.reject(new TypeError('Network request failed'));
      if (mode === 'ok') return Promise.resolve(res(200));
      return new Promise<Response>((_r, rej) => init?.signal?.addEventListener('abort', () => rej(new Error('x'))));
    };
    const g = createGuardedFetch(asFetch(base), opts(c));
    for (let i = 0; i < 3; i++) await g.fetch('https://x/rest/v1/a');
    c.advance(30_000);
    mode = 'hang';
    const ctl = new AbortController();
    const p = g.fetch('https://x/rest/v1/a', { signal: ctl.signal }).catch(() => 0);
    await tick();
    ctl.abort();
    await p;
    mode = 'ok'; // cancelled probe released: the next read is the probe
    await expect(g.fetch('https://x/rest/v1/a')).resolves.toBeTruthy();
    expect(g.breakerOpen()).toBe(false);
    mode = 'busy';
    for (let i = 0; i < 3; i++) await g.fetch('https://x/rest/v1/a');
    c.advance(30_000);
    mode = 'throw';
    await g.fetch('https://x/rest/v1/a').catch(() => 0); // failed probe re-opens
    mode = 'ok';
    await expect(g.fetch('https://x/rest/v1/a')).rejects.toThrow('Network request failed');
    c.advance(60_000);
    await expect(g.fetch('https://x/rest/v1/a')).resolves.toBeTruthy();
  });

  it('reset (sign-out) drops queued reads and closes the breaker', async () => {
    const c = clock();
    let status = 504;
    const g = createGuardedFetch(asFetch(async () => res(status)), opts(c));
    for (let i = 0; i < 3; i++) await g.fetch('https://x/rest/v1/a');
    expect(g.breakerOpen()).toBe(true);
    g.reset();
    expect(g.breakerOpen()).toBe(false);
    status = 200;
    await expect(g.fetch('https://x/rest/v1/a')).resolves.toBeTruthy();
    const base = () => new Promise<Response>(() => {});
    const g2 = createGuardedFetch(asFetch(base), opts(c, { max: 1 }));
    void g2.fetch('https://x/rest/v1/first');
    const queued = g2.fetch('https://x/rest/v1/q').then(() => 'ok', () => 'dropped');
    await tick();
    g2.reset();
    expect(await queued).toBe('dropped');
  });

  it('networkError reads as an offline failure and is marked not-retryable for postgrest-js', () => {
    const e = networkError();
    expect(e).toBeInstanceOf(TypeError);
    expect(e).toMatchObject({ message: 'Network request failed', code: 'ABORT_ERR' });
  });
});
