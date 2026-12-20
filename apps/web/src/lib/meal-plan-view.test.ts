import { describe, expect, it } from 'vitest';
import type { DayComparison } from '@caltracker/shared';
import { gridCell, planBarForWeek, planBarsForRange, weekCounts, weekSummary } from './meal-plan-view';

const slot = (state: DayComparison['slots'][number]['state'], kcal = 0) => ({ slot: 'Lunch' as const, state, planned: kcal ? { kcal, protein: 0, carbs: 0, fat: 0 } : null, eaten: null });
const day = (date: string, states: DayComparison['slots'][number]['state'][], planned: number | null, eaten: number | null): DayComparison => ({
  date,
  slots: states.map((s) => slot(s, 100)),
  planned: planned === null ? null : { kcal: planned, protein: 0, carbs: 0, fat: 0 },
  eaten: eaten === null ? null : { kcal: eaten, protein: 0, carbs: 0, fat: 0 },
});

describe('gridCell', () => {
  it('gives each state a mark and plain words, never red or "missed"', () => {
    expect(gridCell('as_planned')).toEqual({ mark: 'tick', label: 'As planned' });
    expect(gridCell('swapped')).toEqual({ mark: 'swap', label: 'Swapped within plan' });
    expect(gridCell('other')).toEqual({ mark: 'pencil', label: 'Something else' });
    expect(gridCell('not_logged')).toEqual({ mark: 'none', label: 'Not logged' });
    expect(gridCell('free')).toEqual({ mark: 'dash', label: 'Free' });
  });
});

describe('weekSummary', () => {
  const days = [
    day('2026-12-21', ['as_planned', 'swapped', 'other', 'not_logged'], 1800, 1750),
    day('2026-12-22', ['as_planned', 'free', 'free', 'free'], 1500, null),
    day('2026-12-23', ['free', 'free', 'free', 'free'], null, null),
  ];
  it('counts meals logged as planned out of the planned meals', () => {
    expect(weekSummary(days).line).toBe('2 of 5 meals logged as planned');
  });
  it('averages planned over planned days and eaten over logged days only', () => {
    const s = weekSummary(days);
    expect(s.plannedPerDay).toBe(1650);
    expect(s.eatenPerDay).toBe(1750);
  });
  it('has no numbers for a week with nothing planned or logged', () => {
    const s = weekSummary([day('2026-12-23', ['free', 'free', 'free', 'free'], null, null)]);
    expect(s).toMatchObject({ line: 'Nothing planned this week', plannedPerDay: null, eatenPerDay: null });
  });
});

describe('planBarForWeek', () => {
  const span = { name: 'Steady week', startsOn: '2026-12-22', endsOn: '2027-02-15', cycleWeeks: 2 };
  it('names the plan and its cycle week for a week it covers', () => {
    expect(planBarForWeek([span], '2026-12-21')).toEqual({ name: 'Steady week', cycleLabel: 'Week 1 of 2' });
    expect(planBarForWeek([span], '2026-12-28')).toEqual({ name: 'Steady week', cycleLabel: 'Week 2 of 2' });
  });
  it('is null outside the plan', () => {
    expect(planBarForWeek([span], '2026-12-14')).toBeNull();
    expect(planBarForWeek([span], '2027-02-22')).toBeNull();
  });
  it('omits the cycle label for a one-week plan', () => {
    expect(planBarForWeek([{ ...span, cycleWeeks: 1 }], '2026-12-28')).toEqual({ name: 'Steady week', cycleLabel: null });
  });
});

describe('planBarsForRange', () => {
  const a = { name: 'Steady week', startsOn: '2026-12-21', endsOn: '2027-01-03', cycleWeeks: 2 };
  const b = { name: 'Cut phase', startsOn: '2027-01-04', endsOn: '2027-02-28', cycleWeeks: 1 };
  it('one week shows the cycle label; several weeks list each plan once, in order', () => {
    expect(planBarsForRange([a, b], '2026-12-28', '2027-01-03')).toEqual([{ name: 'Steady week', cycleLabel: 'Week 2 of 2' }]);
    expect(planBarsForRange([a, b], '2026-12-21', '2027-01-10')).toEqual([{ name: 'Steady week', cycleLabel: null }, { name: 'Cut phase', cycleLabel: null }]);
  });
  it('is empty when no plan covers the range', () => {
    expect(planBarsForRange([a], '2027-03-01', '2027-03-14')).toEqual([]);
  });
});

describe('weekCounts', () => {
  it('counts every planned meal once, and free days separately, so the rows add up', () => {
    const week = [
      day('2026-12-21', ['as_planned', 'as_planned', 'swapped'], 1700, 1650),
      day('2026-12-22', ['as_planned', 'other', 'not_logged'], 1700, null),
      day('2026-12-23', ['free', 'free'], null, null),
    ];
    const c = weekCounts(week);
    expect(c).toEqual({ asPlanned: 3, swapped: 1, other: 1, notLogged: 1, freeDays: 1 });
    expect(c.asPlanned + c.swapped + c.other + c.notLogged).toBe(6);
  });
  it('counts a day with no meal slots as free', () => {
    expect(weekCounts([day('2026-12-21', [], null, null)]).freeDays).toBe(1);
  });
  it('counts a free day only when every meal that day is free', () => {
    expect(weekCounts([day('2026-12-21', ['free', 'as_planned'], 100, 100)]).freeDays).toBe(0);
  });
});
