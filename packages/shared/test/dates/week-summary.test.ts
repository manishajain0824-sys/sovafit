import { describe, expect, it } from 'vitest';
import { DEFAULT_CALENDAR_VIEW, calendarDayState, weekWorkoutCounts, type WorkoutState } from '../../src/index';

const w = (date: string, state: WorkoutState) => ({ date, state });
// The drawing's week: Mon and Tue done, Wed missed, Thu (today) and two on Sat planned.
const WEEK = [w('2026-12-21', 'done'), w('2026-12-22', 'done'), w('2026-12-23', 'missed'), w('2026-12-24', 'planned'), w('2026-12-26', 'planned'), w('2026-12-26', 'planned')];

describe('DEFAULT_CALENDAR_VIEW', () => {
  it('is one week', () => expect(DEFAULT_CALENDAR_VIEW).toBe('1w'));
});

describe('calendarDayState', () => {
  it('is none for a day without workouts', () => expect(calendarDayState([])).toBe('none'));
  it('is done only when every workout is', () => {
    expect(calendarDayState(['done', 'done'])).toBe('done');
    expect(calendarDayState(['done', 'planned'])).toBe('planned');
  });
  it('puts in progress first, then missed', () => {
    expect(calendarDayState(['missed', 'in progress', 'done'])).toBe('in progress');
    expect(calendarDayState(['done', 'missed'])).toBe('missed');
    expect(calendarDayState(['planned', 'missed'])).toBe('missed');
  });
});

describe('weekWorkoutCounts', () => {
  it("counts the week's workouts, whichever of its days is picked", () => {
    const counts = { start: '2026-12-21', end: '2026-12-27', total: 6, done: 2, missed: 1, planned: 3, percent: 33 };
    expect(weekWorkoutCounts(WEEK, '2026-12-24')).toEqual(counts);
    expect(weekWorkoutCounts(WEEK, '2026-12-21')).toEqual(counts);
    expect(weekWorkoutCounts(WEEK, '2026-12-27')).toEqual(counts);
  });
  it('leaves out the weeks around it', () => {
    const others = [w('2026-12-20', 'done'), w('2026-12-28', 'planned')];
    expect(weekWorkoutCounts([...others, ...WEEK], '2026-12-24')).toMatchObject({ total: 6, done: 2 });
    expect(weekWorkoutCounts(others, '2026-12-24')).toEqual({ start: '2026-12-21', end: '2026-12-27', total: 0, done: 0, missed: 0, planned: 0, percent: 0 });
  });
  it('counts one being logged as still planned, so the parts add up to the total', () => {
    expect(weekWorkoutCounts([w('2026-12-24', 'in progress'), w('2026-12-22', 'done')], '2026-12-24')).toMatchObject({ total: 2, done: 1, missed: 0, planned: 1, percent: 50 });
  });
  it('spans a year end', () => {
    expect(weekWorkoutCounts([w('2027-01-02', 'done'), w('2026-12-28', 'done')], '2027-01-01')).toMatchObject({ start: '2026-12-28', end: '2027-01-03', done: 2, percent: 100 });
  });
});
