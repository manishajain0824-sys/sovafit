import { describe, expect, it } from 'vitest';
import { WEEK_TOTAL_TOLERANCE_KCAL, checkWeekDays, giveBackEvenly } from '../../src/food/week-plan-days';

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
  it('each other day gives back an equal share and keeps its own shape (the pictured week)', () => {
    const out = giveBackEvenly([1812, 1812, 1813, 1813, 2390, 2390, 2390], 4, 2555);
    expect(out).toEqual([1784, 1784, 1785, 1786, 2555, 2363, 2363]);
    expect(out.reduce((a, b) => a + b, 0)).toBe(14420);
  });
  it('lowering a day raises the others', () => {
    const out = giveBackEvenly([2000, 2000, 2000, 2000, 2000, 2000, 2000], 6, 1700);
    expect(out.slice(0, 6)).toEqual([2050, 2050, 2050, 2050, 2050, 2050]);
  });
});

describe('checkWeekDays', () => {
  const ok = [2000, 2000, 2000, 2000, 2300, 1850, 1850];
  it('accepts a week at the fixed total with every day at or over the floor', () => {
    expect(checkWeekDays(ok, 2000, 1500)).toEqual({ ok: true });
  });
  it('names the days under the floor', () => {
    const r = checkWeekDays([1450, 1450, 1450, 1450, 3000, 2600, 2600], 2000, 1500);
    expect(r).toEqual({ ok: false, code: 'below_floor', days: [1, 2, 3, 4], floor: 1500 });
  });
  it('refuses a week whose total moved more than the tolerance', () => {
    expect(checkWeekDays([2000, 2000, 2000, 2000, 2000, 2000, 2000 + WEEK_TOTAL_TOLERANCE_KCAL + 1], 2000, 1500).ok).toBe(false);
    expect(checkWeekDays([2000, 2000, 2000, 2000, 2000, 2000, 2000 + WEEK_TOTAL_TOLERANCE_KCAL], 2000, 1500).ok).toBe(true);
  });
  it('accepts days exactly at the floor', () => {
    expect(checkWeekDays([1500, 1500, 1500, 1500, 2667, 2667, 2666], 2000, 1500).ok).toBe(true);
  });
});
