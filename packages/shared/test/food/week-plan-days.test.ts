import { describe, expect, it } from 'vitest';
import type { WeekDay } from '../../src/food/week-plan-days';
import { WEEK_MAX_HIGHER_DAYS, WEEK_TOTAL_TOLERANCE_KCAL, checkWeekDays, giveBackEvenly } from '../../src/food/week-plan-days';

describe('giveBackEvenly', () => {
  it('takes a typed day extra evenly off the other six, keeping the total', () => {
    const out = giveBackEvenly([2000, 2000, 2000, 2000, 2000, 2000, 2000], 4, 2300);
    expect(out[4]).toBe(2300);
    expect(out.filter((_, i) => i !== 4)).toEqual([1950, 1950, 1950, 1950, 1950, 1950]);
    expect(out.reduce((a, b) => a + b, 0)).toBe(14000);
  });
  it('keeps the total exactly when the share does not divide (remainder to the first days)', () => {
    const out = giveBackEvenly([2000, 2000, 2000, 2000, 2000, 2000, 2000], 0, 2001);
    expect(out.reduce((a, b) => a + b, 0)).toBe(14000);
    expect(Math.max(...out.slice(1)) - Math.min(...out.slice(1))).toBeLessThanOrEqual(1);
  });
  it('lowering a day raises the others', () => {
    const out = giveBackEvenly([2000, 2000, 2000, 2000, 2000, 2000, 2000], 6, 1700);
    expect(out.slice(0, 6)).toEqual([2050, 2050, 2050, 2050, 2050, 2050]);
  });
  it('typing a 2nd day keeps the 1st typed day and spreads only the change over the untyped days', () => {
    const first = giveBackEvenly([2000, 2000, 2000, 2000, 2000, 2000, 2000], 4, 2300);
    const typed = [false, false, false, false, true, false, false];
    const out = giveBackEvenly(first, 6, 2200, typed);
    expect(out[4]).toBe(2300);
    expect(out[6]).toBe(2200);
    expect([out[0], out[1], out[2], out[3], out[5]]).toEqual([1900, 1900, 1900, 1900, 1900]);
    expect(out.reduce((a, b) => a + b, 0)).toBe(14000);
  });
  it('leaves typed days alone and shares remainders over the untyped ones', () => {
    const out = giveBackEvenly([2000, 2000, 2000, 2000, 2000, 2000, 2000], 0, 2001, [false, true, true, false, false, false, false]);
    expect(out[1]).toBe(2000);
    expect(out[2]).toBe(2000);
    expect(out.reduce((a, b) => a + b, 0)).toBe(14000);
  });
  it('shares over all other days when every other day is typed', () => {
    const out = giveBackEvenly([2000, 2000, 2000, 2000, 2000, 2000, 2000], 0, 2060, [false, true, true, true, true, true, true]);
    expect(out.slice(1)).toEqual([1990, 1990, 1990, 1990, 1990, 1990]);
  });
  it('a give-back can push untyped days under the floor, which checkWeekDays then names', () => {
    const out = giveBackEvenly([2000, 2000, 2000, 2000, 2000, 2000, 2000], 4, 3000, [false, false, false, false, true, false, false]);
    expect(out[0]).toBe(1834);
    const out2 = giveBackEvenly([1500, 1500, 1500, 1500, 2500, 2500, 2500], 6, 3000, [false, false, false, false, true, true, true]);
    expect(out2.slice(0, 4)).toEqual([1375, 1375, 1375, 1375]);
    expect(checkWeekDays(out2.map((kcal) => ({ kcal, higher: false })), 2000, 1500)).toMatchObject({ ok: false, code: 'below_floor', days: [1, 2, 3, 4] });
  });
});

describe('checkWeekDays', () => {
  // kcal values Monday first; `high` lists the 0-based days flagged higher
  const week = (kcal: number[], high: number[] = []): WeekDay[] => kcal.map((k, i) => ({ kcal: k, higher: high.includes(i) }));
  it('accepts a week at the fixed total with every day at or over the floor', () => {
    expect(checkWeekDays(week([2000, 2000, 2000, 2000, 2300, 1850, 1850], [4]), 2000, 1500)).toEqual({ ok: true });
  });
  it('names the days under the floor', () => {
    const r = checkWeekDays(week([1450, 1450, 1450, 1450, 3000, 2600, 2600], [4, 5, 6]), 2000, 1500);
    expect(r).toEqual({ ok: false, code: 'below_floor', days: [1, 2, 3, 4], floor: 1500 });
  });
  it('refuses a week whose total moved more than the tolerance', () => {
    expect(checkWeekDays(week([2000, 2000, 2000, 2000, 2000, 2000, 2000 + WEEK_TOTAL_TOLERANCE_KCAL + 1]), 2000, 1500).ok).toBe(false);
    expect(checkWeekDays(week([2000, 2000, 2000, 2000, 2000, 2000, 2000 + WEEK_TOTAL_TOLERANCE_KCAL]), 2000, 1500).ok).toBe(true);
  });
  it('accepts days exactly at the floor', () => {
    expect(checkWeekDays(week([1500, 1500, 1500, 1500, 2667, 2667, 2666], [4, 5, 6]), 2000, 1500).ok).toBe(true);
  });
  it('lowering one day is fine: the others rise above the goal but carry no flag', () => {
    expect(checkWeekDays(week([2050, 2050, 2050, 2050, 2050, 2050, 1700]), 2000, 1500)).toEqual({ ok: true });
  });
  it('counts the flags, not kcal against the goal: 3 flags pass, a 4th is refused', () => {
    expect(WEEK_MAX_HIGHER_DAYS).toBe(3);
    expect(checkWeekDays(week([1925, 1925, 1925, 1925, 2100, 2100, 2100], [4, 5, 6]), 2000, 1500).ok).toBe(true);
    expect(checkWeekDays(week([1800, 1800, 1800, 2150, 2150, 2150, 2150], [3, 4, 5, 6]), 2000, 1500)).toEqual({
      ok: false, code: 'too_many_higher_days', days: [4, 5, 6, 7], max: 3,
    });
  });

  it('refuses NaN / Infinity instead of passing them', () => {
    expect(checkWeekDays(week([2000, 2000, 2000, 2000, 2000, 2000, NaN]), 2000, 1500)).toEqual({ ok: false, code: 'bad_number' });
    expect(checkWeekDays(week([2000, 2000, 2000, 2000, 2000, 2000, Infinity]), 2000, 1500)).toEqual({ ok: false, code: 'bad_number' });
    expect(checkWeekDays(week([2000, 2000, 2000, 2000, 2000, 2000, 2000]), NaN, 1500)).toEqual({ ok: false, code: 'bad_number' });
    expect(checkWeekDays(week([2000, 2000, 2000, 2000, 2000, 2000, 2000]), 2000, NaN)).toEqual({ ok: false, code: 'bad_number' });
  });
  it('refuses a day whose grams are nowhere near its kcal (1,800 kcal with 0 g)', () => {
    const days = week([2000, 2000, 2000, 2000, 2000, 2000, 2000]).map((d) => ({ ...d, protein: 150, carbs: 200, fat: 60 }));
    expect(checkWeekDays(days, 2000, 1500).ok).toBe(true);
    days[3] = { ...days[3]!, protein: 0, carbs: 0, fat: 0 };
    expect(checkWeekDays(days, 2000, 1500)).toEqual({ ok: false, code: 'macros_off_kcal', days: [4] });
  });
});
