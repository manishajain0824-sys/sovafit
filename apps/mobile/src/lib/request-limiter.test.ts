/* eslint-disable @typescript-eslint/require-await -- test doubles return promises without awaiting */
import { describe, expect, it, vi } from 'vitest';
import { createGuardedFetch, createLimitedFetch, createLimiter, mergeSignals, shouldLimit } from './request-limiter';

const deferred = <T = void>() => {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('createLimiter', () => {
  it('never runs more than the cap at once and starts queued tasks in order', async () => {
    const limiter = createLimiter(2);
    const started: number[] = [];
    let active = 0;
    let peak = 0;
    const gates = [0, 1, 2, 3, 4].map(() => deferred());
    const runs = gates.map((g, i) =>
      limiter.run(async () => {
        started.push(i);
        active++;
        peak = Math.max(peak, active);
        await g.promise;
        active--;
        return i;
      }),
    );
    await tick();
    expect(started).toEqual([0, 1]);
    gates[0].resolve();
    await tick();
    expect(started).toEqual([0, 1, 2]);
    gates[1].resolve();
    gates[2].resolve();
    await tick();
    gates[3].resolve();
    gates[4].resolve();
    expect(await Promise.all(runs)).toEqual([0, 1, 2, 3, 4]);
    expect(started).toEqual([0, 1, 2, 3, 4]);
    expect(peak).toBe(2);
  });

  it('frees the slot when a task rejects', async () => {
    const limiter = createLimiter(1);
    await expect(limiter.run(() => Promise.reject(new Error('x')))).rejects.toThrow('x');
    await expect(limiter.run(async () => 'ok')).resolves.toBe('ok');
    expect(limiter.active()).toBe(0);
  });

  it('frees the slot when a task throws synchronously', async () => {
    const limiter = createLimiter(1);
    await expect(
      limiter.run(() => {
        throw new Error('sync');
      }),
    ).rejects.toThrow('sync');
    await expect(limiter.run(async () => 1)).resolves.toBe(1);
  });

  it('drops a queued task whose signal aborts before it starts, without holding a slot', async () => {
    const limiter = createLimiter(1);
    const gate = deferred();
    const first = limiter.run(() => gate.promise);
    const ctl = new AbortController();
    let ran = false;
    const queued = limiter.run(async () => {
      ran = true;
    }, ctl.signal);
    const after = limiter.run(async () => 'after');
    ctl.abort();
    await expect(queued).rejects.toThrow(/abort/i);
    gate.resolve();
    await first;
    await expect(after).resolves.toBe('after');
    expect(ran).toBe(false);
    expect(limiter.active()).toBe(0);
    expect(limiter.queued()).toBe(0);
  });
});

describe('mergeSignals', () => {
  it('aborts when either source aborts', () => {
    const a = new AbortController();
    const b = new AbortController();
    const m = mergeSignals([a.signal, b.signal]);
    expect(m.signal.aborted).toBe(false);
    b.abort();
    expect(m.signal.aborted).toBe(true);
    m.cleanup();
  });
  it('is aborted at once when a source already is', () => {
    const a = new AbortController();
    a.abort();
    expect(mergeSignals([a.signal]).signal.aborted).toBe(true);
  });
});

describe('shouldLimit', () => {
  it('exempts storage uploads and realtime', () => {
    expect(shouldLimit('https://x.supabase.co/rest/v1/profiles?select=*')).toBe(true);
    expect(shouldLimit('https://x.supabase.co/auth/v1/token')).toBe(true);
    expect(shouldLimit('https://x.supabase.co/storage/v1/object/avatars/a.jpg')).toBe(false);
    expect(shouldLimit('https://x.supabase.co/realtime/v1/api/broadcast')).toBe(false);
  });
});

describe('createLimitedFetch', () => {
  const ok = () => new Response('{}');

  it('caps in-flight requests', async () => {
    let active = 0;
    let peak = 0;
    const gates: Array<ReturnType<typeof deferred<void>>> = [];
    const base = async () => {
      active++;
      peak = Math.max(peak, active);
      const g = deferred();
      gates.push(g);
      await g.promise;
      active--;
      return ok();
    };
    const f = createLimitedFetch(base, { max: 3, timeoutMs: 1000 });
    const all = Array.from({ length: 8 }, (_, i) => f(`https://x/rest/v1/t${i}`));
    for (let i = 0; i < 8; i++) {
      await tick();
      gates[i]?.resolve();
    }
    await Promise.all(all);
    expect(peak).toBe(3);
  });

  it('aborts on timeout, surfaces a fetch error and frees the slot', async () => {
    const base = (_u: unknown, init?: RequestInit) =>
      new Promise<Response>((_res, rej) => {
        init?.signal?.addEventListener('abort', () => rej(new Error('Network request failed')));
      });
    const f = createLimitedFetch(base, { max: 1, timeoutMs: 20 });
    await expect(f('https://x/rest/v1/a')).rejects.toThrow();
    // The slot is free again: a second request starts (and also times out) instead of waiting forever.
    await expect(f('https://x/rest/v1/b')).rejects.toThrow();
  });

  it('passes the caller signal through (abort cancels the request)', async () => {
    const base = (_u: unknown, init?: RequestInit) =>
      new Promise<Response>((_res, rej) => {
        init?.signal?.addEventListener('abort', () => rej(new Error('aborted')));
      });
    const f = createLimitedFetch(base, { max: 1, timeoutMs: 1000 });
    const ctl = new AbortController();
    const p = f('https://x/rest/v1/a', { signal: ctl.signal });
    await tick();
    ctl.abort();
    await expect(p).rejects.toThrow();
    await expect(f('https://x/rest/v1/b', { signal: AbortSignal.abort() })).rejects.toThrow();
  });

  it('frees the slot when the request fails', async () => {
    const base = async () => {
      throw new Error('Network request failed');
    };
    const f = createLimitedFetch(base, { max: 1, timeoutMs: 1000 });
    for (let i = 0; i < 3; i++) await expect(f('https://x/rest/v1/a')).rejects.toThrow('Network request failed');
  });

  it('leaves storage uploads alone: no cap, no timeout, same init', async () => {
    let seen: RequestInit | undefined;
    const base = async (_u: unknown, init?: RequestInit) => {
      seen = init;
      return ok();
    };
    const f = createLimitedFetch(base, { max: 1, timeoutMs: 1 });
    const init = { method: 'POST' };
    await f('https://x/storage/v1/object/a/b.jpg', init);
    expect(seen).toBe(init);
  });
});

describe('food-search failures and the app-wide brake', () => {
  const API = 'https://x.supabase.co';
  const fs = `${API}/functions/v1/food-search`;
  const post = { method: 'POST' };
  const sentTo = (sent: string[], part: string) => sent.some((u) => u.includes(part));

  // After the damage: the add's read and write, opening a USDA food and a barcode lookup must all still be sent.
  const expectEverythingSent = async (g: ReturnType<typeof createGuardedFetch>, sent: string[]) => {
    const before = sent.length;
    await g.fetch(`${API}/rest/v1/meals?select=*`);
    await g.fetch(`${API}/rest/v1/meal_items?select=*`);
    await g.fetch(`${API}/rest/v1/rpc/add_meal_items`, post);
    await g.fetch(fs, post); // open a USDA food
    await g.fetch(fs, post); // barcode lookup
    expect(sent.length - before).toBe(5);
    expect(sentTo(sent.slice(before), 'add_meal_items')).toBe(true);
    expect(g.breakerOpen()).toBe(false);
  };

  it('three food-search 502s do not stop the add, opening a food or the barcode lookup', async () => {
    const sent: string[] = [];
    const base = async (u: unknown) => {
      const url = u as string;
      sent.push(url);
      return new Response('{}', { status: url.includes('food-search') ? 502 : 200 });
    };
    const g = createGuardedFetch(base, { max: 4, timeoutMs: 1000 });
    for (let i = 0; i < 3; i++) await g.fetch(fs, post);
    await expectEverythingSent(g, sent);
  });

  it('food-search timeouts do not stop the add, opening a food or the barcode lookup', async () => {
    const sent: string[] = [];
    let hang = true;
    const base = (u: unknown, init?: RequestInit) => {
      const url = u as string;
      sent.push(url);
      if (!(hang && url.includes('food-search'))) return Promise.resolve(new Response('{}'));
      return new Promise<Response>((_res, rej) => init?.signal?.addEventListener('abort', () => rej(new Error('aborted'))));
    };
    const g = createGuardedFetch(base, { max: 4, timeoutMs: 20 });
    for (let i = 0; i < 4; i++) await expect(g.fetch(fs, post)).rejects.toThrow();
    hang = false;
    await expectEverythingSent(g, sent);
  });

  it('real /rest/v1 failures still trip the app-wide brake', async () => {
    let sent = 0;
    const base = async () => {
      sent++;
      return new Response('{}', { status: 502 });
    };
    const g = createGuardedFetch(base, { max: 4, timeoutMs: 1000 });
    for (let i = 0; i < 3; i++) await g.fetch(`${API}/rest/v1/meals`);
    expect(g.breakerOpen()).toBe(true);
    await expect(g.fetch(`${API}/rest/v1/meals`)).rejects.toThrow('Network request failed');
    // Each of the three was asked twice (one retry after a 502) and counts once.
    expect(sent).toBe(6);
  });

  it('a 502 counts toward the brake when the second try loses its connection or is cancelled', async () => {
    let answers: ('502' | 'drop')[] = [];
    const base = async () => {
      if (answers.shift() === '502') return new Response('{}', { status: 502 });
      throw new TypeError('Network request failed');
    };
    const g = createGuardedFetch(base, { max: 4, timeoutMs: 1000 });
    for (let i = 0; i < 3; i++) {
      expect(g.breakerOpen()).toBe(false);
      answers = ['502', 'drop'];
      await expect(g.fetch(`${API}/rest/v1/meals`)).rejects.toThrow('Network request failed');
    }
    expect(g.breakerOpen()).toBe(true);
    // A connection lost on the first try says nothing about the server, as before.
    const offline = createGuardedFetch(base, { max: 4, timeoutMs: 1000 });
    answers = [];
    for (let i = 0; i < 4; i++) await expect(offline.fetch(`${API}/rest/v1/meals`)).rejects.toThrow('Network request failed');
    expect(offline.breakerOpen()).toBe(false);
    // Cancelled while the second try is on its way: the 502 still happened.
    const second = (_u: unknown, init?: RequestInit) => new Promise<Response>((_res, rej) => init?.signal?.addEventListener('abort', () => rej(new Error('aborted'))));
    let sent = 0;
    const left = createGuardedFetch(((u: unknown, init?: RequestInit) => (++sent % 2 ? Promise.resolve(new Response('{}', { status: 502 })) : second(u, init))), { max: 4, timeoutMs: 5000 });
    for (let i = 1; i <= 3; i++) {
      const ac = new AbortController();
      const p = left.fetch(`${API}/rest/v1/meals`, { signal: ac.signal });
      const failed = expect(p).rejects.toThrow();
      await vi.waitFor(() => expect(sent).toBe(2 * i));
      ac.abort();
      await failed;
    }
    expect(left.breakerOpen()).toBe(true);
  });

  it('a read that gets a 502 is sent once more; a save, a 500 and a cancelled read are not', async () => {
    const answers = (...statuses: number[]) => {
      const calls: (string | undefined)[] = [];
      const base = async (_u: unknown, init?: RequestInit) => {
        calls.push(init?.method);
        return new Response('{}', { status: statuses.shift() ?? 200 });
      };
      return { calls, g: createGuardedFetch(base, { max: 4, timeoutMs: 1000 }) };
    };
    const read = answers(502, 200);
    expect((await read.g.fetch(`${API}/rest/v1/meals`)).status).toBe(200);
    expect(read.calls).toHaveLength(2);
    const twice = answers(502, 502, 200);
    expect((await twice.g.fetch(`${API}/rest/v1/meals`)).status).toBe(502);
    expect(twice.calls).toHaveLength(2);
    for (const method of ['POST', 'PATCH', 'PUT', 'DELETE']) {
      const save = answers(502, 200);
      expect((await save.g.fetch(`${API}/rest/v1/meals`, { method })).status).toBe(502);
      expect(save.calls).toEqual([method]);
    }
    const broken = answers(500, 200);
    expect((await broken.g.fetch(`${API}/rest/v1/meals`)).status).toBe(500);
    expect(broken.calls).toHaveLength(1);
    const cancelled = answers(502, 200);
    const ac = new AbortController();
    const p = cancelled.g.fetch(`${API}/rest/v1/meals`, { signal: ac.signal });
    await tick();
    ac.abort();
    await p;
    expect(cancelled.calls).toHaveLength(1);
  });
});
