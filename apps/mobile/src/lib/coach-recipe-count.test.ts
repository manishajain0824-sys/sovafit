import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted((): { kept: number | null; written: number[]; server: number | Error } => ({ kept: null, written: [], server: 0 }));
vi.mock('./recipe-local', () => ({
  readRecipeCount: () => Promise.resolve(store.kept),
  writeRecipeCount: (_u: string, _w: string, n: number) => {
    store.written.push(n);
    return Promise.resolve();
  },
}));
vi.mock('./recipes-api', () => ({ fetchCoachRecipeCount: () => (store.server instanceof Error ? Promise.reject(store.server) : Promise.resolve(store.server)) }));

import { loadCoachRecipeCount } from './coach-recipe-count';

beforeEach(() => {
  store.kept = null;
  store.written = [];
  store.server = 0;
});

const run = async () => {
  const seen: number[] = [];
  await loadCoachRecipeCount('u', 'w', (n) => seen.push(n));
  return seen;
};

describe('loadCoachRecipeCount (the number on the Coach button)', () => {
  it('shows the last known number, then the new one, and keeps it', async () => {
    store.kept = 3;
    store.server = 4;
    expect(await run()).toEqual([3, 4]);
    expect(store.written).toEqual([4]);
  });

  it('without signal the last known number stays', async () => {
    store.kept = 3;
    store.server = new Error('offline');
    expect(await run()).toEqual([3]);
    expect(store.written).toEqual([]);
  });

  it('a real 0 replaces the kept number', async () => {
    store.kept = 3;
    expect(await run()).toEqual([3, 0]);
    expect(store.written).toEqual([0]);
  });

  it('says nothing when there is no kept number and no signal', async () => {
    store.server = new Error('offline');
    expect(await run()).toEqual([]);
  });
});
