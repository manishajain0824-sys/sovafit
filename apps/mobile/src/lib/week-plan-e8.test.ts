import { describe, expect, it } from 'vitest';
import { EMPTY_FEEDBACK, EMPTY_PLAN_STATE, foodDayTarget, foodWeekOf, needsCalendar, parsePlanCache, withTrainingWeek, type PlanState } from './week-plan-logic';

// E8: the phone follows the coach's scheduled and manual high days (no formula here: the shared resolver does it).
const base = { calories: 2000, protein: 150, carbs: 200, fat: 66 };
const extra = { protein: 0, carbs: 60, fat: 10 };
const MON = '2026-12-07';
const NEXT = '2026-12-14';
const plan = (highDaysFrom: 'scheduled' | 'manual', manualHighDates: string[] = []): PlanState => ({
  records: [{ effectiveFrom: '2026-12-01', plan: { pattern: 'zigzag', highDays: [5], extra, highDaysFrom, manualHighDates } }],
  temps: [],
  minCalories: null,
  trainingWeeks: {},
  feedback: EMPTY_FEEDBACK,
});

describe('E8 phone targets', () => {
  it('a scheduled or manual zigzag needs the workout calendar; a weekdays one does not', () => {
    expect(needsCalendar(plan('scheduled'))).toBe(true);
    expect(needsCalendar(plan('manual', ['2026-12-11']))).toBe(true);
    expect(needsCalendar({ ...EMPTY_PLAN_STATE, records: [{ effectiveFrom: '2026-12-01', plan: { pattern: 'zigzag', highDays: [5], extra } }] })).toBe(false);
  });
  it('(a) scheduled: workout days are higher', () => {
    const s = withTrainingWeek(plan('scheduled'), MON, ['2026-12-08', '2026-12-10']);
    expect(foodDayTarget(base, s, '2026-12-08')).toMatchObject({ kind: 'higher', highSource: 'scheduled' });
    expect(foodDayTarget(base, s, '2026-12-09').kind).toBe('lower');
  });
  it('(b) manual dates this week are higher and marked as the coach\'s', () => {
    const s = withTrainingWeek(plan('manual', ['2026-12-11']), MON, ['2026-12-08']);
    expect(foodDayTarget(base, s, '2026-12-11')).toMatchObject({ kind: 'higher', highSource: 'manual' });
    expect(foodDayTarget(base, s, '2026-12-08').kind).toBe('lower');
  });
  it('(c) next week without manual dates falls back to scheduled', () => {
    const s = withTrainingWeek(plan('manual', ['2026-12-11']), NEXT, ['2026-12-15']);
    expect(foodDayTarget(base, s, '2026-12-15')).toMatchObject({ kind: 'higher', highSource: 'scheduled' });
  });
  it('calendar not loaded yet: scheduled keeps the base targets', () => {
    expect(foodDayTarget(base, plan('scheduled'), '2026-12-08').targets).toBe(base);
  });
  it('the week view follows too', () => {
    const s = withTrainingWeek(plan('scheduled'), MON, ['2026-12-08']);
    const w = foodWeekOf({ targets: base, plan: s, history: [], shown: [], day: '2026-12-08', today: '2026-12-08', knownFrom: '2026-12-01' });
    expect(w?.rows.find((r) => r.date === '2026-12-08')?.kind).toBe('higher');
  });
  it('the saved copy keeps the new fields', () => {
    const s = withTrainingWeek(plan('manual', ['2026-12-11']), MON, ['2026-12-08']);
    expect(parsePlanCache(JSON.stringify(s))).toEqual(s);
  });
  it('a copy with a broken date list is ignored, not trusted', () => {
    const good = plan('manual', ['2026-12-11']);
    const bad = { ...good, records: [{ effectiveFrom: '2026-12-01', plan: { pattern: 'zigzag', highDays: [5], extra, highDaysFrom: 'manual', manualHighDates: ['nope'] } }] };
    expect(parsePlanCache(JSON.stringify(bad)).records).toEqual([]);
  });
});
