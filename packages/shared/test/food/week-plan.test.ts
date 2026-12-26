import { describe, expect, it } from 'vitest';
import { addDays } from '../../src/dates/dates';
import {
  DAY_FLOOR_KCAL,
  dayTargets,
  gramsKcal,
  trainingDaySet,
  validateWeekPlan,
  weekTargets,
  zigzagSplit,
  type TrainingRestPlan,
  type ZigzagPlan,
} from '../../src/food/week-plan';
import type { NutritionGoal } from '../../src/nutrition/macro-calculator';

const base: NutritionGoal = { calories: 2000, protein: 150, carbs: 200, fat: 67 };
const MON = '2026-12-07';
const zig = (highDays: number[], extra = { protein: 0, carbs: 100, fat: 0 }): ZigzagPlan => ({ pattern: 'zigzag', highDays, extra });

describe('dayTargets: linear', () => {
  it('is the base on every day, unchanged', () => {
    const t = dayTargets(base, { pattern: 'linear' }, MON, true);
    expect(t).toEqual({ ...base, kind: 'standard', floorApplied: false });
  });
  it('does not lift a linear goal below the floor (N1 rules own that)', () => {
    expect(dayTargets({ ...base, calories: 1100 }, { pattern: 'linear' }, MON, false).calories).toBe(1100);
  });
});

describe('zigzag', () => {
  it('higher days add the grams, lower days give them back', () => {
    const plan = zig([6, 7]); // Sat, Sun
    const sat = dayTargets(base, plan, '2026-12-12', false);
    expect(sat).toMatchObject({ kind: 'higher', calories: 2400, carbs: 300, protein: 150 });
    const mon = dayTargets(base, plan, MON, false);
    expect(mon.kind).toBe('lower');
    // 2 x 400 kcal over 5 lower days = 160 each, 40 g carbs each
    expect(mon).toMatchObject({ calories: 1840, carbs: 160 });
  });
  it('week kcal and grams are exactly 7 x base for every 1-3 day combo and odd deltas', () => {
    const days = [1, 2, 3, 4, 5, 6, 7];
    const combos: number[][] = [];
    for (const a of days) {
      combos.push([a]);
      for (const b of days) if (b > a) {
        combos.push([a, b]);
        for (const c of days) if (c > b) combos.push([a, b, c]);
      }
    }
    for (const extra of [{ protein: 0, carbs: 100, fat: 0 }, { protein: 13, carbs: 37, fat: 7.5 }, { protein: 1, carbs: 0, fat: 3 }]) {
      for (const hd of combos) {
        const s = zigzagSplit(base, hd, extra);
        const rows = days.map((d) => s[d as 1]);
        expect(rows.reduce((a, r) => a + r.calories, 0)).toBe(7 * base.calories);
        for (const k of ['protein', 'carbs', 'fat'] as const) {
          expect(Math.round(rows.reduce((a, r) => a + r[k], 0) * 10)).toBe(Math.round(7 * base[k] * 10));
        }
      }
    }
  });
  it('spreads the remainder over the earliest lower days (Monday first)', () => {
    // one high day (Sun), +100 kcal: 100 / 6 lower days = 16 r 4 -> Mon..Thu drop 17, Fri, Sat drop 16
    const s = zigzagSplit(base, [7], { protein: 25, carbs: 0, fat: 0 });
    expect([1, 2, 3, 4, 5, 6].map((d) => 2000 - s[d as 1].calories)).toEqual([17, 17, 17, 17, 16, 16]);
  });
  it('weekTargets balances for a Mon-Sun week and flags it', () => {
    const w = weekTargets(base, zig([2, 5]), '2026-12-10', new Set());
    expect(w.days).toHaveLength(7);
    expect(w.days[0]?.date).toBe(MON);
    expect(w.balanced).toBe(true);
    expect(w.totalCalories).toBe(14000);
  });
  it('invalid high-day sets fall back to the base', () => {
    expect(dayTargets(base, zig([]), MON, false)).toMatchObject({ kind: 'standard', calories: 2000 });
    expect(dayTargets(base, zig([1, 2, 3, 4, 5, 6, 7]), MON, false)).toMatchObject({ kind: 'standard', calories: 2000 });
  });
  it('lifts a day under the floor and says so (week no longer balanced)', () => {
    const w = weekTargets({ ...base, calories: 1300 }, zig([1, 2, 3], { protein: 0, carbs: 100, fat: 0 }), MON, new Set());
    expect(w.days.every((d) => d.calories >= DAY_FLOOR_KCAL)).toBe(true);
    expect(w.days.some((d) => d.floorApplied)).toBe(true);
    expect(w.balanced).toBe(false);
  });
});

describe('training / rest', () => {
  const plan: TrainingRestPlan = {
    pattern: 'training_rest',
    train: { protein: 0, carbs: 50, fat: 0 },
    rest: { protein: 0, carbs: -40, fat: 0 },
  };
  it('uses scheduled workouts to pick the kind', () => {
    const train = trainingDaySet([MON, addDays(MON, 2)]);
    const w = weekTargets(base, plan, MON, train);
    expect(w.days.map((d) => d.kind)).toEqual(['training', 'rest', 'training', 'rest', 'rest', 'rest', 'rest']);
    expect(w.days[0]).toMatchObject({ calories: 2200, carbs: 250 });
    expect(w.days[1]).toMatchObject({ calories: 1840, carbs: 160 });
    expect(w.balanced).toBe(false);
  });
  it('a per-kind override replaces the computed target', () => {
    const o = { ...plan, overrides: { rest: { calories: 1700, protein: 140, carbs: 150, fat: 60 } } };
    expect(dayTargets(base, o, MON, false)).toMatchObject({ kind: 'rest', calories: 1700, protein: 140 });
    expect(dayTargets(base, o, MON, true).calories).toBe(2200);
  });
  it('gramsKcal rounds an exact half up, as the database does (38.4 P + 13.7 C + 2.9 F = 234.5)', () => {
    expect(gramsKcal({ protein: 38.4, carbs: 13.7, fat: 2.9 })).toBe(235);
  });
  it('gramsKcal equals the exact sum in tenths of a gram, rounded half up, also below zero', () => {
    let seed = 42;
    const next = (min: number, max: number) => {
      seed = (seed * 48271) % 2147483647;
      return min + (seed % (max - min + 1));
    };
    let halves = 0;
    for (let i = 0; i < 20000; i++) {
      const [p, c, f] = [next(-2000, 6000), next(-2000, 6000), next(-1000, 3000)];
      const tenthsKcal = p * 4 + c * 4 + f * 9; // whole numbers: no floating-point error
      if (Math.abs(tenthsKcal % 10) === 5) halves++;
      const got = gramsKcal({ protein: p / 10, carbs: c / 10, fat: f / 10 });
      if (got - Math.floor((tenthsKcal + 5) / 10) !== 0) expect.fail(`${p / 10} P, ${c / 10} C, ${f / 10} F gave ${got}`);
    }
    expect(halves).toBeGreaterThan(1000);
  });
  it('gramsKcal is 4/4/9 rounded', () => {
    expect(gramsKcal({ protein: 10, carbs: 10, fat: 1.5 })).toBe(94);
  });
});

describe('validateWeekPlan', () => {
  it('a fine plan has no errors', () => {
    expect(validateWeekPlan(base, zig([6, 7])).errors).toEqual([]);
  });
  it('18b: 4 or more higher days, or an extra over 300 g or below 0, is refused', () => {
    const codes = (r: ReturnType<typeof validateWeekPlan>) => r.errors.map((x) => x.code);
    expect(codes(validateWeekPlan(base, zig([4, 5, 6, 7])))).toContain('bad_high_days');
    expect(codes(validateWeekPlan(base, zig([6, 7], { protein: 350, carbs: 50, fat: 10 })))).toContain('bad_grams');
    expect(codes(validateWeekPlan(base, zig([6, 7], { protein: -5, carbs: 50, fat: 10 })))).toContain('bad_number');
    expect(validateWeekPlan(base, zig([5, 6, 7])).errors.map((x) => x.code)).not.toContain('bad_high_days');
  });
  it('zigzag under the floor: floor error with fix options as data', () => {
    const r = validateWeekPlan({ ...base, calories: 1300 }, zig([5, 6, 7], { protein: 0, carbs: 100, fat: 0 }));
    const e = r.errors.find((x) => x.code === 'floor_week_total');
    expect(e).toMatchObject({ kinds: ['lower'], floorKcal: 1200 });
    expect(e?.lowestKcal).toBe(1300 - 300); // 3 x 400 / 4 lower days
    // each option actually fixes it
    const reduce = e?.options.find((o) => o.kind === 'reduce_extra');
    expect(reduce).toEqual({ kind: 'reduce_extra', maxExtraKcal: 133 }); // 100 room x 4 / 3
    expect(e?.options.find((o) => o.kind === 'raise_base')).toEqual({ kind: 'raise_base', minBaseKcal: 1500 });
    expect(e?.options.find((o) => o.kind === 'fewer_high_days')).toEqual({ kind: 'fewer_high_days', maxHighDays: 1 });
  });
  it('the offered fixes pass validation', () => {
    const b = { ...base, calories: 1300 };
    const plan = zig([5, 6, 7], { protein: 0, carbs: 100, fat: 0 });
    expect(validateWeekPlan({ ...b, calories: 1500 }, plan).errors).toEqual([]);
    expect(validateWeekPlan(b, zig([7], { protein: 0, carbs: 100, fat: 0 })).errors).toEqual([]);
    expect(validateWeekPlan(b, zig([5, 6, 7], { protein: 0, carbs: 33, fat: 0 })).errors).toEqual([]);
  });
  it('no fewer_high_days option when even one higher day breaks the floor', () => {
    const r = validateWeekPlan({ ...base, calories: 1250 }, zig([6, 7], { protein: 0, carbs: 200, fat: 0 }));
    const e = r.errors.find((x) => x.code === 'floor_week_total');
    expect(e?.options.some((o) => o.kind === 'fewer_high_days')).toBe(false);
  });
  it('training / rest under the floor', () => {
    const plan: TrainingRestPlan = { pattern: 'training_rest', train: { protein: 0, carbs: 0, fat: 0 }, rest: { protein: 0, carbs: -150, fat: 0 } };
    const e = validateWeekPlan({ ...base, calories: 1700 }, plan).errors[0];
    expect(e).toMatchObject({ code: 'floor_day', kinds: ['rest'], lowestKcal: 1100 });
    expect(e?.options).toEqual([
      { kind: 'reduce_cut', maxCutKcal: 500 },
      { kind: 'raise_base', minBaseKcal: 1800 },
    ]);
  });
  it('training / rest with the base exactly at the floor still offers raising the days to it', () => {
    const plan: TrainingRestPlan = { pattern: 'training_rest', train: { protein: 0, carbs: 0, fat: 0 }, rest: { protein: 0, carbs: -50, fat: 0 } };
    const e = validateWeekPlan({ ...base, calories: 1200 }, plan).errors[0];
    expect(e).toMatchObject({ code: 'floor_day', kinds: ['rest'], lowestKcal: 1000 });
    expect(e?.options).toEqual([
      { kind: 'reduce_cut', maxCutKcal: 0 },
      { kind: 'raise_base', minBaseKcal: 1400 },
    ]);
  });
  it('an override under the floor asks to raise the override', () => {
    const plan: TrainingRestPlan = {
      pattern: 'training_rest',
      train: { protein: 0, carbs: 0, fat: 0 },
      rest: { protein: 0, carbs: 0, fat: 0 },
      overrides: { rest: { calories: 1000, protein: 100, carbs: 100, fat: 20 } },
    };
    expect(validateWeekPlan(base, plan).errors[0]?.options).toEqual([{ kind: 'raise_override', minKcal: 1200 }]);
  });
  it('too many higher days and an out-of-range extra report both errors', () => {
    const codes = validateWeekPlan(base, zig([1, 2, 3, 4], { protein: 350, carbs: 50, fat: 10 })).errors.map((e) => e.code);
    expect(codes).toEqual(['bad_high_days', 'bad_grams']);
  });
  it('base under the floor, bad days, bad grams', () => {
    expect(validateWeekPlan({ ...base, calories: 1100 }, zig([6])).errors[0]?.options).toEqual([{ kind: 'raise_base', minBaseKcal: 1200 }]);
    expect(validateWeekPlan(base, zig([1, 2, 3, 4])).errors[0]?.code).toBe('bad_high_days');
    expect(validateWeekPlan(base, zig([3, 3])).errors[0]?.code).toBe('bad_high_days');
    expect(validateWeekPlan(base, zig([6], { protein: 0, carbs: 0, fat: 0 })).errors[0]?.code).toBe('bad_grams');
    expect(validateWeekPlan(base, zig([6], { protein: 0, carbs: 301, fat: 0 })).errors[0]?.code).toBe('bad_grams');
  });
  it('warns on a large higher day and under the sex minimum', () => {
    expect(validateWeekPlan(base, zig([7], { protein: 0, carbs: 300, fat: 0 })).warnings[0]?.code).toBe('higher_day_large');
    expect(validateWeekPlan({ ...base, calories: 1300 }, zig([7], { protein: 0, carbs: 25, fat: 0 }), 1200, 1500).warnings).toEqual([
      { code: 'under_min_kcal', kcal: 1283 },
    ]);
  });
});

describe('floor boundary', () => {
  const lin = { pattern: 'training_rest', train: { protein: 0, carbs: 0, fat: 0 }, rest: { protein: 0, carbs: 0, fat: 0 } } as const;
  it('exactly 1,200 is not lifted; 1,199 is lifted and flagged', () => {
    expect(dayTargets({ ...base, calories: 1200 }, lin, MON, false)).toMatchObject({ calories: 1200, floorApplied: false });
    expect(dayTargets({ ...base, calories: 1199 }, lin, MON, false)).toMatchObject({ calories: 1200, floorApplied: true });
  });
  it('validation: 1,200 passes, 1,199 fails', () => {
    expect(validateWeekPlan({ ...base, calories: 1200 }, lin).errors).toEqual([]);
    expect(validateWeekPlan({ ...base, calories: 1199 }, lin).errors[0]?.code).toBe('floor_day');
  });
});

describe('bad numbers', () => {
  const tr = (rest: number): TrainingRestPlan => ({ pattern: 'training_rest', train: { protein: 0, carbs: 0, fat: 0 }, rest: { protein: 0, carbs: rest, fat: 0 } });
  it('dayTargets throws on NaN, Infinity and negative inputs instead of lifting to the floor', () => {
    expect(() => dayTargets({ ...base, calories: NaN }, { pattern: 'linear' }, MON, false)).toThrow(RangeError);
    expect(() => dayTargets({ ...base, protein: -1 }, { pattern: 'linear' }, MON, false)).toThrow(RangeError);
    expect(() => dayTargets(base, tr(NaN), MON, false)).toThrow(RangeError);
    expect(() => dayTargets(base, tr(Infinity), MON, false)).toThrow(RangeError);
    expect(() => dayTargets(base, zig([6], { protein: -5, carbs: 0, fat: 0 }), MON, false)).toThrow(RangeError);
    expect(() => dayTargets(base, zig([NaN]), MON, false)).toThrow(RangeError);
    expect(() => dayTargets(base, { ...tr(0), overrides: { rest: { calories: -1, protein: 0, carbs: 0, fat: 0 } } }, MON, false)).toThrow(RangeError);
    expect(() => dayTargets(base, { pattern: 'linear' }, MON, false, NaN)).toThrow(RangeError);
  });
  it('validateWeekPlan returns bad_number for the same inputs, and a negative rest delta stays valid', () => {
    expect(validateWeekPlan({ ...base, calories: Infinity }, zig([6])).errors[0]?.code).toBe('bad_number');
    expect(validateWeekPlan(base, { pattern: 'linear' }, NaN).errors[0]?.code).toBe('bad_number');
    expect(validateWeekPlan(base, tr(NaN)).errors[0]?.code).toBe('bad_number');
    expect(validateWeekPlan(base, zig([6], { protein: NaN, carbs: 10, fat: 0 })).errors[0]?.code).toBe('bad_number');
    expect(validateWeekPlan(base, { ...tr(0), overrides: { train: undefined, rest: { calories: NaN, protein: 1, carbs: 1, fat: 1 } } } as TrainingRestPlan).errors[0]?.code).toBe('bad_number');
    expect(validateWeekPlan(base, tr(-40)).errors).toEqual([]);
  });
});

describe('dayTargets: a goal lowered under a saved plan', () => {
  it('never returns a negative macro', () => {
    const base = { calories: 1500, protein: 20, carbs: 150, fat: 40 };
    const t = dayTargets(base, { pattern: 'zigzag', highDays: [1, 2, 3], extra: { protein: 60, carbs: 0, fat: 0 } }, '2026-12-24', false);
    expect(t.protein).toBe(0);
  });
});

describe('validateWeekPlan: which macro, and why grams are bad (v24)', () => {
  const base = { calories: 1900, protein: 150, carbs: 200, fat: 60 };
  it('names the macro that goes below 0 g', () => {
    const r = validateWeekPlan(base, { pattern: 'zigzag', highDays: [1, 2, 3], extra: { protein: 0, carbs: 0, fat: 100 } });
    expect(r.errors.find((x) => x.code === 'macro_below_zero')?.macros).toEqual(['fat']);
  });
  it('splits bad_grams into all zero and out of range', () => {
    const z = validateWeekPlan(base, { pattern: 'zigzag', highDays: [6], extra: { protein: 0, carbs: 0, fat: 0 } });
    expect(z.errors[0]).toMatchObject({ code: 'bad_grams', gramsProblem: 'all_zero' });
    const o = validateWeekPlan(base, { pattern: 'zigzag', highDays: [6], extra: { protein: 301, carbs: 0, fat: 0 } });
    expect(o.errors[0]).toMatchObject({ code: 'bad_grams', gramsProblem: 'out_of_range' });
  });
});
