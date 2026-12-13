import { describe, expect, it } from 'vitest';
import { dailyTotals, groupNumber, kcalCard } from '@caltracker/shared';
import { applyFoodOps, logAgainOp } from './food-logic';
import { EMPTY_PLAN_STATE, foodDayTarget, foodWeekOf, parsePlanCache, trainingSetFor, withTrainingWeek, type PlanState } from './week-plan-logic';

const zig = { effectiveFrom: '2026-12-01', plan: { pattern: 'zigzag' as const, highDays: [5, 6], extra: { protein: 0, carbs: 60, fat: 10 } } };

describe('parsePlanCache', () => {
  it('empty or broken copies are "no plan" (the Food tab as before)', () => {
    expect(parsePlanCache(null)).toEqual(EMPTY_PLAN_STATE);
    expect(parsePlanCache('{')).toEqual(EMPTY_PLAN_STATE);
    expect(parsePlanCache('[]')).toEqual(EMPTY_PLAN_STATE);
  });
  it('reads back what was saved, dropping bad parts', () => {
    const s: PlanState = { records: [zig], minCalories: 1300, trainingWeeks: { '2026-12-07': ['2026-12-07', '2026-12-09'] } };
    expect(parsePlanCache(JSON.stringify(s))).toEqual(s);
    const bad = { records: [zig, { effectiveFrom: 'x', plan: {} }, 5], minCalories: 'a', trainingWeeks: { nope: ['2026-12-07'], '2026-12-07': ['bad', '2026-12-08'] } };
    expect(parsePlanCache(JSON.stringify(bad))).toEqual({ records: [zig], minCalories: null, trainingWeeks: { '2026-12-07': ['2026-12-08'] } });
  });
});

describe('training weeks', () => {
  it('unknown week = null (Training / rest keeps the base), known week = its dates', () => {
    const s = withTrainingWeek(EMPTY_PLAN_STATE, '2026-12-07', ['2026-12-07']);
    expect(trainingSetFor(s, '2026-12-09')).toEqual(new Set(['2026-12-07']));
    expect(trainingSetFor(s, '2026-12-14')).toBeNull();
  });
  it('keeps at most 8 weeks', () => {
    let s = EMPTY_PLAN_STATE;
    for (let i = 0; i < 10; i++) s = withTrainingWeek(s, `2026-10-${String(5 + i).padStart(2, '0')}`, []);
    expect(Object.keys(s.trainingWeeks)).toHaveLength(8);
    expect(Object.keys(s.trainingWeeks).sort()[0]).toBe('2026-10-07');
  });
});

// Critical Food journey: logging a meal works the same with a plan on, off, and offline with no saved plan. The meal goes
// through the real queue logic (logAgainOp + applyFoodOps); only the target it is measured against changes.
describe('log a meal with the weekly plan on / off / offline', () => {
  const base = { calories: 2000, protein: 150, carbs: 200, fat: 66 };
  const today = '2026-12-11'; // Fri, a higher day below
  const zigPlan: PlanState = { records: [{ effectiveFrom: '2026-12-01', plan: { pattern: 'zigzag', highDays: [5, 6], extra: { protein: 0, carbs: 60, fat: 10 } } }], minCalories: null, trainingWeeks: {} };
  const item = { key: 'k', source: 'own' as const, name: 'Oats', macros: { calories: 420, protein: 15, carbs: 60, fat: 9 }, coachMealId: null, count: 1, lastEatenAt: null, lastEatenOn: null };
  const ids = { opId: 'o1', mealId: 'm1', userId: 'me', workspaceId: 'ws', now: '2026-12-11T08:00:00.000Z' };
  const shown = applyFoodOps([], [logAgainOp(item, ids, today, new Date(2026, 11, 11, 8, 0))]);

  it('the queued meal shows and counts on the day (independent of the plan)', () => {
    expect(shown).toHaveLength(1);
    expect(shown[0].pending).not.toBeNull();
    expect(dailyTotals(shown.map((m) => m.macros)).calories).toBe(420);
  });

  it('plan off: exactly the base targets, the card as before, no week view', () => {
    const t = foodDayTarget(base, EMPTY_PLAN_STATE, today);
    expect(t).toEqual({ targets: base, kind: null, floorApplied: false });
    expect(kcalCard(dailyTotals(shown.map((m) => m.macros)), t.targets, today, today)).toEqual(kcalCard(dailyTotals(shown.map((m) => m.macros)), base, today, today));
    expect(foodWeekOf({ targets: base, plan: EMPTY_PLAN_STATE, history: [], shown, day: today, today, knownFrom: '2026-10-01' })).toBeNull();
  });

  it('offline with no saved plan (broken or empty copy): same as plan off', () => {
    const plan = parsePlanCache(null);
    expect(foodDayTarget(base, plan, today).targets).toBe(base);
    expect(foodDayTarget(null, plan, today).targets).toBeNull();
  });

  it('plan on: the meal counts against the higher day target and in the week', () => {
    const t = foodDayTarget(base, zigPlan, today);
    expect(t.kind).toBe('higher');
    const card = kcalCard(dailyTotals(shown.map((m) => m.macros)), t.targets, today, today);
    expect(card.caption).toBe('kcal left today');
    expect(card.headline).toBe(groupNumber(t.targets!.calories! - 420));
    const week = foodWeekOf({ targets: base, plan: zigPlan, history: [], shown, day: today, today, knownFrom: '2026-10-01' })!;
    const fri = week.rows.find((r) => r.date === today)!;
    expect(fri).toMatchObject({ kind: 'higher', eaten: 420, status: 'today' });
    expect(week.loggedSoFar).toBe(420);
  });

  it('a meal in both history and the shown list counts once', () => {
    const week = foodWeekOf({ targets: base, plan: zigPlan, history: shown, shown, day: today, today, knownFrom: '2026-10-01' })!;
    expect(week.loggedSoFar).toBe(420);
  });

  it('Training / rest with the calendar unknown offline: base targets, no guess', () => {
    const tr: PlanState = { records: [{ effectiveFrom: '2026-12-01', plan: { pattern: 'training_rest', train: { protein: 0, carbs: 40, fat: 0 }, rest: { protein: 0, carbs: -40, fat: 0 } } }], minCalories: null, trainingWeeks: {} };
    expect(foodDayTarget(base, tr, today).targets).toBe(base);
    expect(foodDayTarget(base, withTrainingWeek(tr, '2026-12-07', [today]), today).kind).toBe('training');
  });
});
