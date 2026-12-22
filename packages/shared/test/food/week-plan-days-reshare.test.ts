import { describe, expect, it } from 'vitest';
import { reshareUntyped, type DayMacros } from '../../src/food/week-plan-days';

const day = (calories: number): DayMacros => ({ calories, protein: calories / 10, carbs: calories / 10, fat: calories / 30 });
const flat = [2000, 2000, 2000, 2000, 2000, 2000, 2000].map(day);

describe('reshareUntyped', () => {
  it('keeps typed days and moves only the untyped ones to hold the week total', () => {
    const r = reshareUntyped(flat, new Map([[4, day(2500)]]), 14000, 1750);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.days[4]!.calories).toBe(2500);
    expect(r.days.reduce((a, d) => a + d.calories, 0)).toBe(14000);
    expect(r.days[0]!.calories).toBeLessThan(2000);
  });
  it('fails when the untyped days would fall under the floor', () => {
    const typed = new Map([[4, day(3000)], [5, day(3000)], [6, day(3000)]]);
    expect(reshareUntyped(flat, typed, 14000, 1750).ok).toBe(false);
  });
});
