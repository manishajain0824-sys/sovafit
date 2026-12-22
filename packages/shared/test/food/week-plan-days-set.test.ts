import { describe, expect, it } from 'vitest';
import { kcalOfMacros, macrosForKcal, setDayTarget, type DayMacros } from '../../src/food/week-plan-days';

const day = (calories: number, protein = 150, carbs = 200, fat = 60): DayMacros => ({ calories, protein, carbs, fat });
const week = (k: number) => Array.from({ length: 7 }, () => day(k));

describe('kcalOfMacros / macrosForKcal', () => {
  it('counts 4 / 4 / 9 per gram', () => {
    expect(kcalOfMacros({ protein: 150, carbs: 200, fat: 60 })).toBe(1940);
  });
  it('keeps the macro ratio when calories change, to one decimal', () => {
    const m = macrosForKcal(day(2000, 100, 200, 44.4), 1000);
    expect(m).toEqual({ calories: 1000, protein: 50, carbs: 100, fat: 22.2 });
  });
});

describe('setDayTarget', () => {
  it('sets the day and takes the extra evenly off the other six, keeping the total', () => {
    const r = setDayTarget(week(2000), 4, { calories: 2300 }, 1200);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.days[4]?.calories).toBe(2300);
    expect(r.days.filter((_, i) => i !== 4).every((d) => d.calories === 1950)).toBe(true);
    expect(r.days.reduce((a, d) => a + d.calories, 0)).toBe(14000);
    expect(r.days[0]?.protein).toBe(146.3);
  });
  it('typed macros set the day calories (4/4/9)', () => {
    const r = setDayTarget(week(2000), 0, { protein: 200, carbs: 200, fat: 60 }, 1200);
    expect(r.ok && r.days[0]?.calories).toBe(2140);
    expect(r.ok && r.days[0]?.protein).toBe(200);
  });
  it('is blocked when the other days would go under the floor, naming them (Monday = 1)', () => {
    expect(setDayTarget(week(2000), 4, { calories: 3700 }, 1750)).toEqual({ ok: false, code: 'others_below_floor', days: [1, 2, 3, 4, 6, 7], floor: 1750 });
  });
  it('is blocked when the typed day itself is under the floor', () => {
    expect(setDayTarget(week(2000), 2, { calories: 1000 }, 1200)).toEqual({ ok: false, code: 'day_below_floor', days: [3], floor: 1200 });
  });
});
