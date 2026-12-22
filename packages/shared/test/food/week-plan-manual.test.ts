import { describe, expect, it } from 'vitest';
import { addDays } from '../../src/dates/dates';
import {
  MANUAL_HIGH_DAYS_MAX_WEEKS_AHEAD,
  MANUAL_HIGH_DAYS_LAST_OFFSET,
  manualHighDatesIssue,
  manualHighWeekdays,
  resolveWeekPlan,
  validateWeekPlan,
  weekTargets,
  type ZigzagPlan,
} from '../../src/food/week-plan';
import type { NutritionGoal } from '../../src/nutrition/macro-calculator';

const base: NutritionGoal = { calories: 2000, protein: 150, carbs: 200, fat: 67 };
const MON = '2026-12-07';
const d = (i: number) => addDays(MON, i); // 0 = Mon ... 6 = Sun
const manual = (manualHighDates: string[]): ZigzagPlan => ({
  pattern: 'zigzag',
  highDays: [1, 3],
  extra: { protein: 0, carbs: 100, fat: 0 },
  highDaysFrom: 'manual',
  manualHighDates,
});

describe('manualHighWeekdays', () => {
  it('is the ISO weekdays of the chosen dates in that week, sorted, distinct', () => {
    expect(manualHighWeekdays([d(4), d(1), d(1)], MON)).toEqual([2, 5]);
  });
  it('ignores dates outside the week', () => {
    expect(manualHighWeekdays([addDays(MON, -1), d(2), d(7)], d(3))).toEqual([3]);
  });
  it('keeps at most 3, earliest first', () => {
    expect(manualHighWeekdays([d(6), d(0), d(2), d(4)], MON)).toEqual([1, 3, 5]);
  });
});

describe('resolveWeekPlan: manual', () => {
  it('becomes a weekdays zigzag over the chosen dates of that week', () => {
    expect(resolveWeekPlan(manual([d(0), d(4), d(8)]), d(2), new Set())).toEqual({
      pattern: 'zigzag',
      highDays: [1, 5],
      extra: { protein: 0, carbs: 100, fat: 0 },
      highDaysFrom: 'weekdays',
    });
  });
  it('ignores the scheduled workouts when dates are chosen', () => {
    const r = resolveWeekPlan(manual([d(2)]), MON, new Set([d(0), d(1)]));
    expect(r).toMatchObject({ highDays: [3] });
  });
  it('falls back to scheduled workout days when the week has no chosen date', () => {
    const r = resolveWeekPlan(manual([addDays(MON, 7)]), MON, new Set([d(1), d(4)]));
    expect(r).toMatchObject({ pattern: 'zigzag', highDays: [2, 5] });
  });
  it('is linear when nothing is chosen and nothing is scheduled', () => {
    expect(resolveWeekPlan(manual([]), MON, new Set())).toEqual({ pattern: 'linear' });
  });
  it('a week of 3 manual days still totals 7 x base', () => {
    const wt = weekTargets(base, manual([d(0), d(2), d(4)]), MON, new Set());
    expect(wt.days.reduce((s, x) => s + x.calories, 0)).toBeCloseTo(7 * 2000, 0);
    expect(wt.days.filter((x) => x.kind === 'higher')).toHaveLength(3);
  });
});

describe('manualHighDatesIssue (Q5b)', () => {
  it('the last allowed date is 62 days after this week\'s Monday (the database uses the same bound)', () => {
    expect(MANUAL_HIGH_DAYS_LAST_OFFSET).toBe(62);
  });
  const today = d(2);
  it('accepts up to 3 dates per week, from this week to 8 weeks ahead', () => {
    expect(manualHighDatesIssue([d(0), d(1), d(2)], today)).toBeNull();
    expect(manualHighDatesIssue([addDays(MON, 7 * MANUAL_HIGH_DAYS_MAX_WEEKS_AHEAD + 6)], today)).toBeNull();
  });
  it('rejects a 4th date in one week', () => {
    expect(manualHighDatesIssue([d(0), d(1), d(2), d(3)], today)).toBe('too_many_in_week');
  });
  it('allows 3 in each of two weeks', () => {
    expect(manualHighDatesIssue([d(0), d(1), d(2), d(7), d(8), d(9)], today)).toBeNull();
  });
  it('rejects a date before this week', () => {
    expect(manualHighDatesIssue([addDays(MON, -1)], today)).toBe('out_of_range');
  });
  it('rejects a date beyond 8 weeks ahead', () => {
    expect(manualHighDatesIssue([addDays(MON, 7 * (MANUAL_HIGH_DAYS_MAX_WEEKS_AHEAD + 1))], today)).toBe('out_of_range');
  });
  it('rejects duplicates', () => {
    expect(manualHighDatesIssue([d(1), d(1)], today)).toBe('duplicate');
  });
});

describe('validateWeekPlan: manual checks N = 1..3 high days like scheduled', () => {
  it('flags a plan whose 3-day case breaks the floor', () => {
    const p = { ...manual([]), extra: { protein: 0, carbs: 400, fat: 0 } };
    expect(validateWeekPlan({ ...base, calories: 1500 }, p).errors.length).toBeGreaterThan(0);
  });
  it('passes a modest plan', () => {
    expect(validateWeekPlan(base, manual([])).errors).toEqual([]);
  });
});
