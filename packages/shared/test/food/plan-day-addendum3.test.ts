import { describe, expect, it } from 'vitest';
import { PLAN_DAY_WORDS, onOtherPlanLine, otherPlanEntry } from '../../src/food/plan-day-targets';

describe('Addendum 3 words', () => {
  const now = (firstName: string, planName = 'Summer cut') => ({ firstName, planName, startsOn: null });
  const later = (firstName: string, planName = 'Summer cut') => ({ firstName, planName, startsOn: '2026-01-04' as const });
  it('f: running-today lines for 1, 2 and 3 or more clients', () => {
    expect(onOtherPlanLine([])).toBeNull();
    expect(onOtherPlanLine([now('Priya')])).toBe('Priya is on Summer cut now. Assigning ends it.');
    expect(onOtherPlanLine([now('Priya'), now('Sam')])).toBe('Priya and Sam are on other plans now. Assigning ends them.');
    expect(onOtherPlanLine([now('P'), now('S'), now('R')])).toBe('3 clients are on other plans now. Assigning ends them.');
  });
  it('f: when one has not started yet', () => {
    expect(onOtherPlanLine([later('Priya')])).toBe('Priya starts Summer cut on 4 Jan. Assigning replaces it.');
    expect(onOtherPlanLine([later('Priya'), now('Sam')])).toBe('Priya and Sam have other plans, now or coming up. Assigning replaces them.');
    expect(onOtherPlanLine([later('P'), now('S'), now('R')])).toBe('3 clients have other plans, now or coming up. Assigning replaces them.');
  });
  it('f: one client with a running and an upcoming plan: both are named, nothing is lost', () => {
    expect(onOtherPlanLine([{ firstName: 'Priya', planName: 'A', startsOn: null, both: true }])).toBe('Priya has other plans, now or coming up. Assigning replaces them.');
    expect(onOtherPlanLine([{ firstName: 'Priya', planName: 'A', startsOn: null, both: true }, now('Sam')])).toBe('Priya and Sam have other plans, now or coming up. Assigning replaces them.');
    expect(onOtherPlanLine([{ firstName: 'P', planName: 'A', startsOn: null, both: true }, now('S'), now('R')])).toBe('3 clients have other plans, now or coming up. Assigning replaces them.');
  });
  it('N1: read-only lines', () => {
    expect(PLAN_DAY_WORDS.followsSchedule('Priya')).toBe('Read only · Priya’s higher days follow her scheduled workouts. Change it on the Nutrition tab');
    expect(PLAN_DAY_WORDS.followsManual('Priya')).toBe('Read only · Priya’s higher days are picked week by week. Change it on the Nutrition tab');
  });
  it('g: goal saved lines', () => {
    expect(PLAN_DAY_WORDS.goalSavedReset(1400, 'Priya')).toBe('Goal saved: 1,400 kcal. Every day was recalculated. Priya’s own weekly plan is back to Linear.');
    expect(PLAN_DAY_WORDS.goalSavedPlain(1400)).toBe('Goal saved: 1,400 kcal. Every day was recalculated.');
    expect(PLAN_DAY_WORDS.goalSaved(2000)).toBe('Goal saved: 2,000 kcal. Every day was recalculated. Higher days stay.');
  });
});

describe('otherPlanEntry: which other-plan runs assigning would end (assign_meal_plan: ends_on >= Starts and starts_on <= Starts + weeks*7 - 1)', () => {
  // New run: Starts 2026-12-22, 4 weeks = last day 2027-01-18. Today 2026-12-22.
  const o = { thisPlanId: 'p1', starts: '2026-12-22' as const, weeks: 4, today: '2026-12-22' as const };
  const run = (planId: string, startsOn: string, endsOn: string, name = 'Summer cut') => ({ planId, name, startsOn: startsOn as '2026-01-01', endsOn: endsOn as '2026-01-01' });
  it('ended yesterday, or before Starts: nothing', () => {
    expect(otherPlanEntry([run('p9', '2026-11-01', '2026-12-21')], o)).toBeNull();
    expect(otherPlanEntry([run('p9', '2026-11-01', '2026-12-10')], { ...o, starts: '2026-12-30' })).toBeNull();
  });
  it('running now and overlapping: running (startsOn null)', () => {
    expect(otherPlanEntry([run('p9', '2026-12-01', '2027-01-10')], o)).toEqual({ planName: 'Summer cut', startsOn: null });
  });
  it('upcoming and overlapping: the date it starts', () => {
    expect(otherPlanEntry([run('p9', '2027-01-04', '2027-02-01')], o)).toEqual({ planName: 'Summer cut', startsOn: '2027-01-04' });
  });
  it('upcoming that starts after the new run ends: nothing', () => {
    expect(otherPlanEntry([run('p9', '2027-01-19', '2027-02-16')], o)).toBeNull();
  });
  it('a client on this plan and another: the other still counts', () => {
    expect(otherPlanEntry([run('p1', '2026-12-01', '2027-01-10', 'This'), run('p9', '2026-12-01', '2027-01-10', 'Other')], o)).toEqual({ planName: 'Other', startsOn: null });
  });
  it('running and upcoming other plans: the running one', () => {
    expect(otherPlanEntry([run('p8', '2027-01-04', '2027-02-01', 'Later'), run('p9', '2026-12-01', '2027-01-10', 'Now')], o)).toEqual({ planName: 'Now', startsOn: null, both: true });
  });
});
