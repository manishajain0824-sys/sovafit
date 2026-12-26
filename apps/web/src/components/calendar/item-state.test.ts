import { describe, expect, it } from 'vitest';
import { dayState, exerciseCount, isMissed, workoutState } from './item-state';
import type { CalendarItem } from './calendar-item';

const item = (over: Partial<CalendarItem> = {}): CalendarItem => ({ id: 'w', name: 'Knee strengthening', programName: null, logId: null, ...over });
const TODAY = '2026-12-04';

describe('isMissed', () => {
  it('is a planned workout whose day has passed with no finished log', () => {
    expect(isMissed(item(), '2026-12-02', TODAY)).toBe(true);
    expect(isMissed(item(), TODAY, TODAY)).toBe(false);
    expect(isMissed(item({ logId: 'l' }), '2026-12-02', TODAY)).toBe(false);
    expect(isMissed(item({ swapped: true }), '2026-12-02', TODAY)).toBe(false);
    expect(isMissed(item({ swappedFor: 'B' }), '2026-12-02', TODAY)).toBe(false);
    // Before the viewer's today is known, nothing is called missed.
    expect(isMissed(item(), '2026-12-02', null)).toBe(false);
  });
});

describe('workoutState', () => {
  it('follows the log, the day and any swap', () => {
    expect(workoutState(item({ logId: 'l' }), TODAY, TODAY)).toBe('done');
    expect(workoutState(item({ inProgress: true }), TODAY, TODAY)).toBe('in progress');
    // A past day's unfinished log stays missed.
    expect(workoutState(item({ inProgress: true }), '2026-12-01', TODAY)).toBe('missed');
    expect(workoutState(item(), '2026-12-08', TODAY)).toBe('planned');
    // Swapped for another workout the client did: dealt with. A swap not done yet is still to do, never missed.
    expect(workoutState(item({ swapped: true }), '2026-12-01', TODAY)).toBe('done');
    expect(workoutState(item({ swappedFor: 'B' }), '2026-12-01', TODAY)).toBe('planned');
  });
});

describe('dayState', () => {
  it("is the day's one mark", () => {
    expect(dayState([], TODAY, TODAY)).toBe('none');
    expect(dayState([item({ logId: 'l' }), item()], '2026-12-01', TODAY)).toBe('missed');
    expect(dayState([item({ logId: 'l' }), item({ logId: 'm', addedByClient: true })], TODAY, TODAY)).toBe('done');
  });
});

describe('exerciseCount', () => {
  it('counts the lines shown and the rest', () => {
    expect(exerciseCount(item({ preview: { lines: [{ text: 'Squat', spoken: 'Squat' }], more: 4 } }))).toBe(5);
    expect(exerciseCount(item())).toBe(0);
  });
});
