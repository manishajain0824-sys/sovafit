import { beforeEach, describe, expect, it, vi } from 'vitest';

type Answer = { data: unknown; error: { code?: string; message: string } | null };
const answers: Record<string, Answer[]> = {};
const reads: string[] = [];
const store = new Map<string, string>();
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: (k: string) => Promise.resolve(store.get(k) ?? null), setItem: (k: string, v: string) => Promise.resolve(void store.set(k, v)), removeItem: () => Promise.resolve() },
}));
vi.mock('./food-api', () => ({ fetchTargets: () => Promise.resolve(null) }));
vi.mock('./supabase', () => ({
  supabase: {
    from(table: string) {
      reads.push(table);
      const list = answers[table] ?? [];
      const got = (list.length > 1 ? list.shift() : list[0]) ?? { data: [], error: null };
      const q: Record<string, unknown> = { then: (ok: (a: Answer) => unknown) => Promise.resolve(got).then(ok) };
      for (const m of ['select', 'eq', 'gte', 'lte', 'order', 'limit']) q[m] = () => q;
      return q;
    },
  },
}));
const { fetchTempGoals, writePlanCache } = await import('./week-plan-api');
const { fetchFoodRange, readCachedFoodRange } = await import('./progress-hub-api');
const { foodRangeStatus } = await import('./progress-hub-logic');
const { EMPTY_PLAN_STATE } = await import('./week-plan-logic');

const T = 'nutrition_temp_goals';
const row = { starts_on: '2026-12-14', ends_on: '2026-12-20', label: null, calories: 2300, protein_g: null, carbs_g: null, fat_g: null, pattern: 'linear', high_days: null, high_days_from: 'weekdays', extra_protein_g: null, extra_carbs_g: null, extra_fat_g: null };
const boom: Answer = { data: null, error: { message: 'boom' } };
const good: Answer = { data: [row], error: null };
const get = () => fetchTempGoals('u', 'w', '2026-12-01');
beforeEach(() => {
  for (const k of Object.keys(answers)) delete answers[k];
  reads.length = 0;
  store.clear();
});

describe('fetchTempGoals', () => {
  it('only a missing table means "no stretches", with no second try', async () => {
    for (const code of ['PGRST205', '42P01']) {
      reads.length = 0;
      answers[T] = [{ data: null, error: { code, message: 'no table' } }];
      expect(await get()).toEqual([]);
      expect(reads).toEqual([T]);
    }
  });
  it('any other error is tried once more', async () => {
    answers[T] = [boom, good];
    expect(await get()).toHaveLength(1);
    expect(reads).toEqual([T, T]);
  });
  it('and then throws', async () => {
    answers[T] = [boom];
    await expect(get()).rejects.toThrow('boom');
    expect(reads).toEqual([T, T]);
  });
});

describe('Progress > Food with unread stretches', () => {
  const saved = { startsOn: '2026-12-01', endsOn: '2026-12-07', label: 'Old', targets: { calories: 2000, protein: null, carbs: null, fat: null }, plan: { pattern: 'linear' as const } };
  it('shows the saved copy with the offline mark', async () => {
    await writePlanCache('u', 'w', { ...EMPTY_PLAN_STATE, temps: [saved] });
    answers[T] = [boom];
    const r = await fetchFoodRange('u', 'w', '2026-12-17');
    expect(r).toMatchObject({ temps: [saved], tempsFailed: true });
    expect(foodRangeStatus('ready', r)).toBe('offline');
  });
  it('and leaves the last full copy as it was', async () => {
    answers[T] = [good];
    const full = await fetchFoodRange('u', 'w', '2026-12-17');
    answers[T] = [boom];
    await fetchFoodRange('u', 'w', '2026-12-17');
    expect((await readCachedFoodRange('u', 'w'))?.temps).toEqual(full.temps);
    expect(full.temps).toHaveLength(1);
  });
  it('a good read, or a table that is not there yet, has no mark', async () => {
    for (const a of [good, { data: null, error: { code: 'PGRST205', message: 'x' } }]) {
      answers[T] = [a];
      const r = await fetchFoodRange('u', 'w', '2026-12-17');
      expect(r.tempsFailed).toBeUndefined();
      expect(foodRangeStatus('ready', r)).toBe('ready');
    }
  });
});
