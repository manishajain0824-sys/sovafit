import { describe, expect, it } from 'vitest';
import { addDays } from '../../src/dates/dates';
import {
  ZIGZAG_MAX_HIGH_DAYS,
  dayKindOf,
  resolveWeekPlan,
  scheduledHighDays,
  trainingDaySet,
  validateWeekPlan,
  weekTargets,
  type WeekPlan,
  type ZigzagPlan,
} from '../../src/food/week-plan';
import {
  daySwapEvents,
  isExtraWorkoutDay,
  missedHighDay,
} from '../../src/food/energy-alerts';
import type { NutritionGoal } from '../../src/nutrition/macro-calculator';

const base: NutritionGoal = { calories: 2000, protein: 150, carbs: 200, fat: 67 };
const MON = '2026-12-07';
const d = (i: number) => addDays(MON, i); // 0 = Mon ... 6 = Sun
const sched = (highDays: number[] = [1, 3]): ZigzagPlan => ({
  pattern: 'zigzag',
  highDays,
  extra: { protein: 0, carbs: 100, fat: 0 },
  highDaysFrom: 'scheduled',
});

describe('scheduledHighDays', () => {
  it('is the ISO weekdays of the distinct scheduled dates in that week, sorted', () => {
    expect(scheduledHighDays([d(4), d(1), d(1)], MON)).toEqual([2, 5]);
  });
  it('ignores dates outside the week', () => {
    expect(scheduledHighDays([addDays(MON, -1), d(2), addDays(MON, 7)], d(3))).toEqual([3]);
  });
  it('caps at 3, earliest first', () => {
    expect(ZIGZAG_MAX_HIGH_DAYS).toBe(3);
    expect(scheduledHighDays([d(6), d(0), d(2), d(4), d(5)], MON)).toEqual([1, 3, 5]);
  });
});

describe('weekTargets: weekdays mode is untouched', () => {
  it('a plan without highDaysFrom equals one with "weekdays", whatever the schedule', () => {
    const a: WeekPlan = { pattern: 'zigzag', highDays: [1, 3], extra: { protein: 0, carbs: 100, fat: 0 } };
    const b: WeekPlan = { ...a, highDaysFrom: 'weekdays' };
    const t = trainingDaySet([d(0), d(4)]);
    expect(weekTargets(base, a, MON, t)).toEqual(weekTargets(base, b, MON, t));
    expect(weekTargets(base, a, MON, t).days.map((x) => x.kind)).toEqual(['higher', 'lower', 'higher', 'lower', 'lower', 'lower', 'lower']);
  });
});

describe('weekTargets: scheduled mode', () => {
  it.each([1, 2, 3])('%i workout(s): high days follow the schedule and the week still totals 7 x base', (n) => {
    const dates = [d(1), d(3), d(5)].slice(0, n);
    const w = weekTargets(base, sched(), MON, trainingDaySet(dates));
    expect(w.balanced).toBe(true);
    expect(w.totalCalories).toBe(14000);
    expect(w.days.filter((x) => x.kind === 'higher').map((x) => x.date)).toEqual(dates);
  });
  it('0 workouts -> a linear week (every day standard, base)', () => {
    const w = weekTargets(base, sched(), MON, trainingDaySet([]));
    expect(w.days.every((x) => x.kind === 'standard' && x.calories === 2000)).toBe(true);
    expect(w.balanced).toBe(true);
  });
  it('4..7 workouts: only the earliest three are high, the rest are ordinary low days; still balanced', () => {
    for (let n = 4; n <= 7; n++) {
      const dates = Array.from({ length: n }, (_, i) => d(i));
      const w = weekTargets(base, sched(), MON, trainingDaySet(dates));
      expect(w.days.filter((x) => x.kind === 'higher').map((x) => x.date)).toEqual([d(0), d(1), d(2)]);
      expect(w.balanced).toBe(true);
    }
  });
  it('two workouts on one day make one high day', () => {
    const w = weekTargets(base, sched(), MON, trainingDaySet([d(2), d(2), d(4)]));
    expect(w.days.filter((x) => x.kind === 'higher')).toHaveLength(2);
  });
  it('a swap inside the week moves the high day with the workout', () => {
    const before = weekTargets(base, sched(), MON, trainingDaySet([d(1), d(3)]));
    const after = weekTargets(base, sched(), MON, trainingDaySet([d(1), d(4)]));
    expect(before.days[3]?.kind).toBe('higher');
    expect(after.days[3]?.kind).toBe('lower');
    expect(after.days[4]?.kind).toBe('higher');
    expect(after.balanced).toBe(true);
  });
  it('a mid-week coach add re-balances the whole week (past days may change)', () => {
    const one = weekTargets(base, sched(), MON, trainingDaySet([d(4)]));
    const two = weekTargets(base, sched(), MON, trainingDaySet([d(0), d(4)]));
    expect(one.days[0]?.calories).not.toBe(two.days[0]?.calories);
    expect(two.balanced).toBe(true);
  });
  it('other weeks share the same plan but use their own schedule', () => {
    const t = trainingDaySet([d(1), addDays(MON, 7 + 2)]);
    expect(weekTargets(base, sched(), addDays(MON, 7), t).days.filter((x) => x.kind === 'higher').map((x) => x.date)).toEqual([addDays(MON, 9)]);
  });
  it('linear and training_rest plans are unaffected', () => {
    const t = trainingDaySet([d(1)]);
    expect(resolveWeekPlan({ pattern: 'linear' }, MON, t)).toEqual({ pattern: 'linear' });
    const tr: WeekPlan = { pattern: 'training_rest', train: { protein: 0, carbs: 50, fat: 0 }, rest: { protein: 0, carbs: -50, fat: 0 } };
    expect(resolveWeekPlan(tr, MON, t)).toBe(tr);
  });
  it('floor lifted on a low day still applies', () => {
    const tight: NutritionGoal = { calories: 1300, protein: 100, carbs: 150, fat: 40 };
    const w = weekTargets(tight, sched(), MON, trainingDaySet([d(0), d(2), d(4)]));
    expect(w.days.every((x) => x.calories >= 1200)).toBe(true);
  });
});

describe('dayKindOf', () => {
  it('higher / lower / standard from the schedule', () => {
    const t = trainingDaySet([d(1)]);
    expect(dayKindOf(sched(), d(1), t)).toBe('higher');
    expect(dayKindOf(sched(), d(2), t)).toBe('lower');
    expect(dayKindOf(sched(), d(2), trainingDaySet([]))).toBe('standard');
    expect(dayKindOf({ pattern: 'linear' }, d(2), t)).toBe('standard');
  });
});

describe('validateWeekPlan: scheduled mode checks N = 1..3 high days', () => {
  const tight: NutritionGoal = { calories: 1400, protein: 120, carbs: 150, fat: 50 };
  it('passes when the deepest low day (3 high days) stays above the floor', () => {
    expect(validateWeekPlan(base, sched()).errors).toEqual([]);
  });
  it('floor error appears only because of the larger N, with fix options', () => {
    const plan: ZigzagPlan = { ...sched([1]), extra: { protein: 0, carbs: 80, fat: 0 } }; // +320 kcal
    const one = validateWeekPlan(tight, { ...plan, highDaysFrom: 'weekdays' });
    expect(one.errors).toEqual([]);
    const s = validateWeekPlan(tight, plan);
    const e = s.errors.find((x) => x.code === 'floor_week_total');
    expect(e).toBeDefined();
    expect(e?.lowestKcal).toBe(1400 - Math.ceil((320 * 3) / 4));
    expect(s.errors.filter((x) => x.code === 'floor_week_total')).toHaveLength(1);
  });
  it('macro below zero for a larger N is reported', () => {
    const lean: NutritionGoal = { calories: 2000, protein: 150, carbs: 50, fat: 67 };
    const plan: ZigzagPlan = { ...sched([1]), extra: { protein: 0, carbs: 100, fat: 0 } };
    expect(validateWeekPlan(lean, plan).errors.map((x) => x.code)).toContain('macro_below_zero');
  });
  it('weekdays mode validation is unchanged', () => {
    const plan: ZigzagPlan = { pattern: 'zigzag', highDays: [1], extra: { protein: 0, carbs: 80, fat: 0 } };
    expect(validateWeekPlan(tight, plan).errors).toEqual([]);
  });
  it('still requires a valid stored fallback high-day list and grams', () => {
    expect(validateWeekPlan(base, sched([])).errors.map((x) => x.code)).toContain('bad_high_days');
    expect(validateWeekPlan(base, { ...sched(), extra: { protein: 0, carbs: 0, fat: 0 } }).errors.map((x) => x.code)).toContain('bad_grams');
  });
});

describe('isExtraWorkoutDay', () => {
  const t = [d(1), d(3)];
  it('an unscheduled workout on a lower day is extra', () => {
    expect(isExtraWorkoutDay(d(2), t, sched(), { completedOn: d(2) })).toBe(true);
    expect(isExtraWorkoutDay(d(2), t, { ...sched([2, 4]), highDaysFrom: 'weekdays' }, { completedOn: d(2) })).toBe(true);
  });
  it('a scheduled day is planned, not extra', () => {
    expect(isExtraWorkoutDay(d(1), t, sched(), { completedOn: d(1) })).toBe(false);
    expect(isExtraWorkoutDay(d(5), [d(5)], sched(), { completedOn: d(5) })).toBe(false);
  });
  it('a workout on a high day that was not scheduled (weekdays mode) is not extra: not a lower day', () => {
    const w: ZigzagPlan = { pattern: 'zigzag', highDays: [1], extra: { protein: 0, carbs: 100, fat: 0 } };
    expect(isExtraWorkoutDay(d(0), [], w, { completedOn: d(0) })).toBe(false);
  });
  it('a scheduled workout beyond the cap on a low day is planned', () => {
    const four = [d(0), d(1), d(2), d(3)];
    expect(isExtraWorkoutDay(d(3), four, sched(), { completedOn: d(3) })).toBe(false);
  });
  it('linear, training_rest and a zero-workout scheduled week never alert (no low day)', () => {
    expect(isExtraWorkoutDay(d(2), t, { pattern: 'linear' }, { completedOn: d(2) })).toBe(false);
    const tr: WeekPlan = { pattern: 'training_rest', train: { protein: 0, carbs: 0, fat: 0 }, rest: { protein: 0, carbs: 0, fat: 0 } };
    expect(isExtraWorkoutDay(d(2), t, tr, { completedOn: d(2) })).toBe(false);
    expect(isExtraWorkoutDay(d(2), [], sched(), { completedOn: d(2) })).toBe(false);
  });
  it('false when the log is not on that date', () => {
    expect(isExtraWorkoutDay(d(2), t, sched(), { completedOn: d(3) })).toBe(false);
  });
});

describe('daySwapEvents', () => {
  it('reports moved workouts and pairs swaps; ignores unchanged, new and removed ones', () => {
    const before = [
      { id: 'a', scheduledOn: d(1) },
      { id: 'b', scheduledOn: d(3) },
      { id: 'c', scheduledOn: d(5) },
      { id: 'gone', scheduledOn: d(6) },
    ];
    const after = [
      { id: 'a', scheduledOn: d(3) },
      { id: 'b', scheduledOn: d(1) },
      { id: 'c', scheduledOn: d(5) },
      { id: 'new', scheduledOn: d(2) },
    ];
    expect(daySwapEvents(before, after)).toEqual([
      { workoutId: 'a', from: d(1), to: d(3), swappedWith: 'b' },
      { workoutId: 'b', from: d(3), to: d(1), swappedWith: 'a' },
    ]);
  });
  it('a plain move has no partner', () => {
    expect(daySwapEvents([{ id: 'a', scheduledOn: d(1) }], [{ id: 'a', scheduledOn: d(4) }])).toEqual([
      { workoutId: 'a', from: d(1), to: d(4), swappedWith: null },
    ]);
  });
});

describe('missedHighDay', () => {
  const today = d(4);
  it('a scheduled high day in the past with no completed log is missed', () => {
    expect(missedHighDay(d(1), [d(1), d(3)], [], sched(), today)).toBe(true);
  });
  it('a done day is not missed; today and the future are not yet missed', () => {
    expect(missedHighDay(d(1), [d(1)], [d(1)], sched(), today)).toBe(false);
    expect(missedHighDay(d(4), [d(4)], [], sched(), today)).toBe(false);
    expect(missedHighDay(d(5), [d(5)], [], sched(), today)).toBe(false);
  });
  it('an unscheduled day or a low day is not a missed high day', () => {
    expect(missedHighDay(d(2), [d(1)], [], sched(), today)).toBe(false);
    const w: ZigzagPlan = { pattern: 'zigzag', highDays: [1], extra: { protein: 0, carbs: 100, fat: 0 } };
    expect(missedHighDay(d(1), [d(1)], [], w, today)).toBe(false);
  });
  it('linear plan: no high day, never missed', () => {
    expect(missedHighDay(d(1), [d(1)], [], { pattern: 'linear' }, today)).toBe(false);
  });
});
