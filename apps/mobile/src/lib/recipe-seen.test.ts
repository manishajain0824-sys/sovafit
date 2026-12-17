import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => ({ seen: null as string | null, written: [] as string[], times: [] as string[] }));
vi.mock('./recipe-local', () => ({
  readSeenAt: () => Promise.resolve(store.seen),
  writeSeenAt: (_u: string, at: string) => {
    store.written.push(at);
    return Promise.resolve();
  },
}));
vi.mock('./recipes-api', () => ({ fetchShareTimes: () => Promise.resolve(store.times) }));

import { readSeenAtWithBaseline } from './recipe-seen';
import { newShareCount } from './recipes-logic';

beforeEach(() => {
  store.seen = null;
  store.written = [];
  store.times = [];
});

describe('readSeenAtWithBaseline', () => {
  it('first open: existing shares are baselined as seen and nothing is new', async () => {
    store.times = ['2026-12-01T00:00:00Z', '2026-12-05T00:00:00Z'];
    const seen = await readSeenAtWithBaseline('u', 'w');
    expect(seen).toBe('2026-12-05T00:00:00Z');
    expect(store.written).toEqual(['2026-12-05T00:00:00Z']);
    expect(newShareCount(store.times, seen)).toBe(0);
    expect(newShareCount([...store.times, '2026-12-09T00:00:00Z'], seen)).toBe(1);
  });
  it('keeps a stored time and writes nothing', async () => {
    store.seen = '2026-12-02T00:00:00Z';
    store.times = ['2026-12-05T00:00:00Z'];
    expect(await readSeenAtWithBaseline('u', 'w')).toBe('2026-12-02T00:00:00Z');
    expect(store.written).toEqual([]);
  });
  it('no shares yet: stores now, so a share that comes later is new', async () => {
    const seen = await readSeenAtWithBaseline('u', 'w');
    expect(seen).not.toBeNull();
    expect(store.written).toEqual([seen]);
    expect(newShareCount([new Date(Date.parse(seen!) + 1000).toISOString()], seen)).toBe(1);
  });
});
