import { describe, expect, it } from 'vitest';
import { gramsKcal, zigzagSplit } from '../src/food/week-plan';
import { levelDays, levelExtra, levelExtraForLowest, levelLimits, levelRatio, levelStep, levelTarget } from '../src/food/week-level';

const base = { calories: 1550, protein: 155, carbs: 138, fat: 42 };
const ratio = levelRatio({ protein: 0, carbs: 52, fat: 18 });
const two = [6, 7];

describe('levelRatio', () => {
  it('keeps the grams as typed', () => expect(ratio).toEqual({ protein: 0, carbs: 52, fat: 18 }));
  it('is carbs only when all are zero', () => expect(levelRatio({ protein: 0, carbs: 0, fat: 0 })).toEqual({ protein: 0, carbs: 1, fat: 0 }));
});

describe('levelExtra', () => {
  it('turns a kcal extra into whole grams in the same ratio', () => {
    expect(levelExtra(base, ratio, 2, 370)).toEqual({ protein: 0, carbs: 52, fat: 18 });
    expect(levelDays(base, 2, levelExtra(base, ratio, 2, 370))).toEqual({ high: 1920, low: 1402 });
  });
  it('uses carbs only from zero', () => expect(levelExtra(base, levelRatio({ protein: 0, carbs: 0, fat: 0 }), 2, 200)).toEqual({ protein: 0, carbs: 50, fat: 0 }));
  it('never goes below 0 kcal extra', () => expect(levelExtra(base, ratio, 2, -50)).toEqual({ protein: 0, carbs: 0, fat: 0 }));
  it('stops at 300 g of a macro', () => {
    const rich = { calories: 4000, protein: 300, carbs: 900, fat: 200 };
    expect(levelExtra(rich, ratio, 1, 100000).carbs).toBe(300);
  });
  it('stops before a lower day goes below 0 g of a macro', () => {
    for (const n of [1, 2, 3]) {
      const extra = levelExtra(base, ratio, n, 100000);
      const split = zigzagSplit(base, [1, 2, 3].slice(0, n), extra);
      expect(Math.min(...Object.values(split).flatMap((d) => [d.protein, d.carbs, d.fat]))).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('levelLimits', () => {
  it('gives the most for higher days and the lowest for lower days', () => {
    const l = levelLimits(base, ratio, 2);
    const extra = levelExtra(base, ratio, 2, 100000);
    expect(l.max).toBe(1550 + gramsKcal(extra));
    expect(l.lowest).toBe(levelDays(base, 2, extra).low);
  });
  it('keeps the extra safe for the worst week when asked (scheduled / picked days)', () => {
    expect(levelLimits(base, ratio, 1, 3).max).toBe(levelLimits(base, ratio, 3).max);
  });
});

describe('levelTarget (kcal on the picked group -> grams)', () => {
  it('higher days', () => expect(levelDays(base, 2, levelTarget(base, ratio, 2, 'high', 1920)).high).toBe(1920));
  it('lower days raise the higher days', () => {
    const d = levelDays(base, 2, levelTarget(base, ratio, 2, 'low', 1250));
    expect(Math.abs(d.low - 1250)).toBeLessThanOrEqual(2);
    expect(d.high).toBeGreaterThan(2200);
  });
});

describe('levelStep', () => {
  it('moves the picked group about 10 kcal and always moves', () => {
    const extra = { protein: 0, carbs: 52, fat: 18 };
    for (const group of ['high', 'low'] as const) {
      for (const dir of [1, -1] as const) {
        const before = levelDays(base, 2, extra)[group];
        const after = levelDays(base, 2, levelStep(base, ratio, 2, group, extra, dir))[group];
        expect(Math.sign(after - before)).toBe(dir);
        expect(Math.abs(after - before)).toBeLessThanOrEqual(20);
      }
    }
  });
  it('stays at the end', () => {
    const none = { protein: 0, carbs: 0, fat: 0 };
    expect(levelStep(base, ratio, 2, 'high', none, -1)).toEqual(none);
  });
});

describe('levelExtraForLowest ("Back to 1,333")', () => {
  it('sets the lower days to exactly that number, for 1, 2 and 3 higher days', () => {
    for (const n of [1, 2, 3]) {
      for (const floor of [1333, 1402, 1500, 1201]) {
        expect(levelDays(base, n, levelExtraForLowest(base, ratio, n, floor)).low).toBe(floor);
      }
    }
  });
  it('keeps one decimal at most', () => {
    const e = levelExtraForLowest(base, ratio, 2, 1333);
    for (const v of Object.values(e)) expect(Math.round(v * 10) / 10).toBe(v);
  });
});
