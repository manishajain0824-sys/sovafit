import { describe, expect, it } from 'vitest';
import { loadFoodWeek } from './load';

const calls: string[] = [];
const db = (results: Record<string, unknown>) => ({
  from: (table: string) => {
    calls.push(table);
    const q: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'order', 'limit', 'gte', 'lte']) q[m] = () => q;
    q.maybeSingle = () => Promise.resolve(results[table]);
    q.then = (ok: (v: unknown) => unknown) => Promise.resolve(results[table]).then(ok);
    return q;
  },
}) as never;
const ok = (data: unknown) => ({ data, error: null });
const temp = (over: object) => ({ id: 't', starts_on: '2026-12-23', ends_on: '2026-12-24', label: null, calories: 2300, protein_g: 150, carbs_g: 250, fat_g: 70, pattern: 'linear', high_days: null, high_days_from: 'weekdays', extra_protein_g: null, extra_carbs_g: null, extra_fat_g: null, ...over });
const zig = { effective_from: '2026-12-01', pattern: 'zigzag', high_days: [6], high_days_from: 'weekdays', extra_protein_g: 0, extra_carbs_g: 60, extra_fat_g: 0 };
const tables = (temps: unknown, plans: unknown = ok([])) => ({ nutrition_week_plans: plans, meals: ok([]), nutrition_targets: ok({ calories: 1900, protein_g: 120, carbs_g: 200, fat_g: 60 }), nutrition_temp_goals: temps, workouts: ok([{ scheduled_on: '2026-12-23' }]) });

describe('loadFoodWeek: temporary calorie weeks', () => {
  it('only the days of a stretch have their own target; the normal goal stays', async () => {
    const w = await loadFoodWeek(db(tables(ok([temp({})]))), 'w', 'c', '2026-12-21');
    expect(w.targets?.calories).toBe(1900);
    expect(Object.keys(w.dayTargets)).toEqual(['2026-12-23', '2026-12-24']);
    expect(w.stretches).toHaveLength(1);
    expect(w.stretches[0]).toMatchObject({ endsOn: '2026-12-24' });
    expect(w.dayTargets['2026-12-23']?.calories).toBe(2300);
    expect(calls).not.toContain('workouts');
  });
  it('a zigzag on workout days reads which days those are', async () => {
    const w = await loadFoodWeek(db(tables(ok([temp({ pattern: 'zigzag', high_days: [6], high_days_from: 'scheduled', extra_protein_g: 0, extra_carbs_g: 60, extra_fat_g: 0 })]))), 'w', 'c', '2026-12-21');
    expect(w.dayTargets['2026-12-23']!.calories!).toBeGreaterThan(w.dayTargets['2026-12-24']!.calories!);
  });
  it('no table yet is none; another failure is an error', async () => {
    expect((await loadFoodWeek(db(tables({ data: null, error: { code: '42P01', message: 'x' } })), 'w', 'c', '2026-12-21')).dayTargets).toEqual({});
    await expect(loadFoodWeek(db(tables({ data: null, error: { message: 'boom' } })), 'w', 'c', '2026-12-21')).rejects.toThrow('boom');
  });
});

describe('loadFoodWeek: the weekly plan', () => {
  it('a zigzag week plan gives its higher day a higher target and the other days the lower one', async () => {
    const w = await loadFoodWeek(db(tables(ok([]), ok([zig]))), 'w', 'c', '2026-12-21');
    const sat = w.dayTargets['2026-12-26']!.calories!;
    const mon = w.dayTargets['2026-12-21']!.calories!;
    expect(sat).toBeGreaterThan(1900);
    expect(mon).toBeLessThan(1900);
  });
  it('a temporary calorie week still wins over the weekly plan on its days', async () => {
    const w = await loadFoodWeek(db(tables(ok([temp({ starts_on: '2026-12-26', ends_on: '2026-12-26' })]), ok([zig]))), 'w', 'c', '2026-12-21');
    expect(w.dayTargets['2026-12-26']?.calories).toBe(2300);
    expect(w.dayTargets['2026-12-21']!.calories!).toBeLessThan(1900);
  });
  it('a plan that starts mid-week only applies from its first day; no plan or a linear one adds nothing', async () => {
    const mid = await loadFoodWeek(db(tables(ok([]), ok([{ ...zig, effective_from: '2026-12-24' }]))), 'w', 'c', '2026-12-21');
    expect(mid.dayTargets['2026-12-21']).toBeUndefined();
    expect(mid.dayTargets['2026-12-26']!.calories!).toBeGreaterThan(1900);
    const none = await loadFoodWeek(db(tables(ok([]), ok([{ ...zig, pattern: 'linear' }]))), 'w', 'c', '2026-12-21');
    expect(none.dayTargets).toEqual({});
  });
  it('a failed read of the weekly plan is an error, never a silent plain goal', async () => {
    await expect(loadFoodWeek(db(tables(ok([]), { data: null, error: { message: 'plans down' } })), 'w', 'c', '2026-12-21')).rejects.toThrow('plans down');
  });
  it('a hand-picked zigzag with no picked date this week falls back to the workout days, like the phone', async () => {
    const manual = { ...zig, high_days_from: 'manual', manual_high_dates: ['2026-12-01'] };
    const w = await loadFoodWeek(db(tables(ok([]), ok([manual]))), 'w', 'c', '2026-12-21');
    // The scheduled workout is Wednesday 23 Dec: that day is the higher one.
    expect(w.dayTargets['2026-12-23']!.calories!).toBeGreaterThan(w.dayTargets['2026-12-24']!.calories!);
    expect(calls).toContain('workouts');
  });
});
