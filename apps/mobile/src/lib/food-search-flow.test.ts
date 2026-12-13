import { describe, expect, it } from 'vitest';
import type { FoodHit, RefFood } from '@caltracker/shared';
import { keepSameRegions, regionsKey, runLocalFirstSearch, usdaState } from './food-search-flow';

const ref = (name: string): RefFood =>
  ({ versionId: name, source: 'ref', attribution: null, foodId: null, snapshot: { name } as never, regions: ['IN'], sourceId: 'sov-in:x', score: 1 });
const hit = (name: string): FoodHit => ({ fdcId: '1', name, brand: null, kcal: 1, protein: 1, carbs: 1, fat: 1 });
const never = <T,>() => new Promise<T>(() => undefined);

function harness() {
  const log: string[] = [];
  let alive = true;
  return {
    log,
    kill: () => (alive = false),
    cb: {
      onLocal: (f: RefFood[]) => log.push(`local:${f.map((x) => x.snapshot.name).join(',')}`),
      onUsda: (h: FoodHit[]) => log.push(`usda:${h.length}`),
      onUsdaError: () => log.push('usda-error'),
      alive: () => alive,
    },
  };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('runLocalFirstSearch', () => {
  it('shows local results while USDA is still pending (never blocks on USDA)', async () => {
    const h = harness();
    void runLocalFirstSearch('dal', { ref: () => Promise.resolve([ref('Dal tadka')]), usda: () => never<FoodHit[]>() }, h.cb);
    await tick();
    expect(h.log).toEqual(['local:Dal tadka']);
  });
  it('appends USDA after local when it arrives', async () => {
    const h = harness();
    let release: (v: FoodHit[]) => void = () => undefined;
    const p = runLocalFirstSearch('dal', { ref: () => Promise.resolve([ref('Dal tadka')]), usda: () => new Promise((r) => (release = r)) }, h.cb);
    await tick();
    release([hit('Lentils')]);
    await p;
    expect(h.log).toEqual(['local:Dal tadka', 'usda:1']);
  });
  it('a failed regional search still shows USDA, and a failed USDA keeps local', async () => {
    const a = harness();
    await runLocalFirstSearch('x', { ref: () => Promise.reject(new Error('no')), usda: () => Promise.resolve([hit('A')]) }, a.cb);
    expect(a.log).toEqual(['local:', 'usda:1']);
    const b = harness();
    await runLocalFirstSearch('x', { ref: () => Promise.resolve([ref('R')]), usda: () => Promise.reject(new Error('busy')) }, b.cb);
    expect(b.log).toEqual(['local:R', 'usda-error']);
  });
  it('reports nothing once the search is replaced', async () => {
    const h = harness();
    h.kill();
    await runLocalFirstSearch('x', { ref: () => Promise.resolve([ref('R')]), usda: () => Promise.resolve([hit('A')]) }, h.cb);
    expect(h.log).toEqual([]);
  });
});

describe('usdaState', () => {
  const base = { localDone: true, usdaDone: false, usdaError: false, localCount: 0, usdaCount: 0 };
  it('says searching until USDA answers, whatever local found', () => {
    expect(usdaState({ ...base, localCount: 3 })).toBe('searching');
  });
  it('error, results, empty, none', () => {
    expect(usdaState({ ...base, usdaError: true })).toBe('error');
    expect(usdaState({ ...base, usdaDone: true, usdaCount: 2 })).toBe('results');
    expect(usdaState({ ...base, usdaDone: true })).toBe('empty');
    expect(usdaState({ ...base, usdaDone: true, localCount: 1 })).toBe('none');
  });
});

describe('regions identity (refocus must not re-search)', () => {
  it('same codes in a new array keep the old array and key', () => {
    const a = ['IN', 'BR'];
    expect(keepSameRegions(a, ['IN', 'BR'])).toBe(a);
    expect(regionsKey(['IN', 'BR'])).toBe(regionsKey(a));
  });
  it('a real change, or null/undefined, is told apart', () => {
    const a = ['IN'];
    expect(keepSameRegions(a, ['BR'])).toEqual(['BR']);
    expect(regionsKey(undefined)).not.toBe(regionsKey(null));
    expect(keepSameRegions(null, null)).toBeNull();
  });
});

describe('usdaState with recents and my foods counted as local', () => {
  it('hides the USDA section when nothing came and local rows exist', () => {
    expect(usdaState({ localDone: true, usdaDone: true, usdaError: false, localCount: 2, usdaCount: 0 })).toBe('none');
  });
});
