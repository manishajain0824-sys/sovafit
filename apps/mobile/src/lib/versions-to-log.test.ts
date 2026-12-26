import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let answer: () => Promise<{ data: unknown; error?: unknown }>;
const asked = vi.fn();
vi.mock('expo-crypto', () => ({ randomUUID: () => 'id' }));
vi.mock('./supabase', () => ({
  supabase: {
    from: () => ({
      select: () => ({
        in: (_c: string, ids: string[]) => {
          asked(ids);
          return answer();
        },
        eq: (_c: string, id: string) => ({ single: () => Promise.resolve({ data: { ...v(id), food_id: 'f', name: id, brand: null, fiber_g: null, sugar_g: null, sat_fat_g: null, sodium_mg: null, micros: null, foods: { kind: 'ref', source_id: 'taco:1' } }, error: null }) }),
      }),
    }),
    rpc: () => Promise.resolve({ error: null, data: [{ food_id: 'f', version_id: 'v1', name: 'Rice', brand: null, source_id: 'taco:1', regions: [], score: 1, kcal: 128, protein_g: 2, carbs_g: 28, fat_g: 0, fiber_g: 1, servings: [] }] }),
  },
}));
const { fetchFoodToLog, searchRefFoods, versionsToLog } = await import('./food-items-api');

const v = (id: string, kcal = 100) => ({ id, kcal, protein_g: 1, carbs_g: 2, fat_g: 3, servings: [{ label: 'cup', grams: 200 }] });
const row = (id: string, newest: ReturnType<typeof v> | null) => ({ ...v(id), foods: { food_versions: newest } });
const list = ['a', 'b', 'a'].map((versionId) => ({ versionId, servingLabel: 'cup' }));

beforeEach(() => asked.mockClear());
afterEach(() => vi.useRealTimers());

describe('versionsToLog', () => {
  it('answers in order, one read for all, the newest only where nothing changes', async () => {
    answer = () => Promise.resolve({ data: [row('b', v('b2', 101)), row('a', v('a2'))] });
    expect(await versionsToLog(list)).toEqual(['a2', 'b', 'a2']);
    expect(asked.mock.calls).toEqual([[['a', 'b']]]);
  });
  it('keeps the logged versions on an error, a missing row or a dropped connection', async () => {
    answer = () => Promise.resolve({ data: null, error: { message: 'x' } });
    expect(await versionsToLog(list)).toEqual(['a', 'b', 'a']);
    answer = () => Promise.resolve({ data: [row('a', null)] });
    expect(await versionsToLog(list)).toEqual(['a', 'b', 'a']);
    answer = () => Promise.reject(new Error('offline'));
    expect(await versionsToLog(list)).toEqual(['a', 'b', 'a']);
  });
  it('does not hold up an add for longer than 3 seconds', async () => {
    vi.useFakeTimers();
    answer = () => new Promise(() => {});
    const got = versionsToLog(list);
    await vi.advanceTimersByTimeAsync(3000);
    expect(await got).toEqual(['a', 'b', 'a']);
  });
});

describe('fetchFoodToLog', () => {
  const last = { servingLabel: 'cup', quantity: 2 };
  it('opens the newest version when nothing changes, at the usual amount', async () => {
    answer = () => Promise.resolve({ data: [row('a', v('a2'))] });
    expect(await fetchFoodToLog('a', last)).toMatchObject({ versionId: 'a2', dbFoodId: 'f', last });
  });
  it('opens the logged version when the numbers changed or the newest cannot be read', async () => {
    answer = () => Promise.resolve({ data: [row('a', v('a2', 101))] });
    expect((await fetchFoodToLog('a', last)).versionId).toBe('a');
    answer = () => Promise.reject(new Error('offline'));
    expect((await fetchFoodToLog('a', last)).versionId).toBe('a');
  });
});

describe('searchRefFoods', () => {
  it('shows the foods after 3 seconds when the label numbers do not come', async () => {
    vi.useFakeTimers();
    answer = () => new Promise(() => {});
    const got = searchRefFoods('rice', null);
    await vi.advanceTimersByTimeAsync(3000);
    expect((await got)[0]?.snapshot.per100g.unknown).toEqual(['sugar', 'satFat', 'sodium']);
  });
  it('shows known label numbers, and not known (never 0) when they cannot be read', async () => {
    answer = () => Promise.resolve({ data: [{ id: 'v1', sugar_g: 0.5, sat_fat_g: null, sodium_mg: 4, micros: null }], error: null });
    expect((await searchRefFoods('rice', null))[0]?.snapshot.per100g).toMatchObject({ sugar: 0.5, sodium: 4, unknown: ['satFat'] });
    answer = () => Promise.resolve({ data: null, error: { message: 'x' } });
    expect((await searchRefFoods('rice', null))[0]?.snapshot.per100g.unknown).toEqual(['sugar', 'satFat', 'sodium']);
  });
});
