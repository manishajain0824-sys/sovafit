import { describe, expect, it } from 'vitest';
import { PLAN_DAY_WORDS, onOtherPlanLine } from '../../src/food/plan-day-targets';

describe('Addendum 3 words', () => {
  it('f: other-plan lines for 1, 2 and 3 or more clients', () => {
    expect(onOtherPlanLine([])).toBeNull();
    expect(onOtherPlanLine([{ firstName: 'Priya', planName: 'Summer cut' }])).toBe('Priya is on Summer cut now. Assigning ends it.');
    expect(onOtherPlanLine([{ firstName: 'Priya', planName: 'A' }, { firstName: 'Sam', planName: 'B' }])).toBe('Priya and Sam are on other plans now. Assigning ends them.');
    expect(onOtherPlanLine([{ firstName: 'P', planName: 'A' }, { firstName: 'S', planName: 'B' }, { firstName: 'R', planName: 'C' }])).toBe('3 clients are on other plans now. Assigning ends them.');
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
