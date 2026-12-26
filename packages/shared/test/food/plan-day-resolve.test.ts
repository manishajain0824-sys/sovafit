import { describe, expect, it } from 'vitest';
import { planDayTargets } from '../../src/food/plan-day-targets';
import type { WeekPlan } from '../../src/food/week-plan';

const base = { calories: 2000, protein: 150, carbs: 200, fat: 60 };
const extra = { protein: 10, carbs: 20, fat: 5 };

describe('planDayTargets resolves scheduled / manual higher days (review r3, item 1)', () => {
  it('scheduled: the higher days are the workout days of the week, not the stored fallback days', () => {
    const plan: WeekPlan = { pattern: 'zigzag', highDays: [2, 4], extra, highDaysFrom: 'scheduled' };
    const out = planDayTargets({ base, plan, weekOf: '2026-12-21', trainingDays: new Set(['2026-12-26', '2026-12-27']) });
    expect(out.days?.flatMap((d) => (d.higher ? [d.day] : []))).toEqual([6, 7]);
  });
  it('scheduled with no workout this week is Linear', () => {
    const plan: WeekPlan = { pattern: 'zigzag', highDays: [2, 4], extra, highDaysFrom: 'scheduled' };
    const out = planDayTargets({ base, plan, weekOf: '2026-12-21', trainingDays: new Set() });
    expect(out.days?.every((d) => !d.higher && d.kcal === 2000)).toBe(true);
  });
  it('manual: the picked dates of that week', () => {
    const plan: WeekPlan = { pattern: 'zigzag', highDays: [2, 4], extra, highDaysFrom: 'manual', manualHighDates: ['2026-12-23'] };
    const out = planDayTargets({ base, plan, weekOf: '2026-12-21', trainingDays: new Set() });
    expect(out.days?.flatMap((d) => (d.higher ? [d.day] : []))).toEqual([3]);
  });
  it('a weekdays zigzag is unchanged', () => {
    const plan: WeekPlan = { pattern: 'zigzag', highDays: [2, 4], extra };
    const out = planDayTargets({ base, plan, weekOf: '2026-12-21', trainingDays: new Set(['2026-12-26']) });
    expect(out.days?.flatMap((d) => (d.higher ? [d.day] : []))).toEqual([2, 4]);
  });
});
