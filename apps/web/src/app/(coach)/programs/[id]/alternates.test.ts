import { describe, expect, it } from 'vitest';
import { dayAlternates, replaceDayAlternates, sameEveryWeek, type Alternate } from './alternates';

const alt = (week: number, day: number, position: number, workoutId: string): Alternate => ({
  week,
  day,
  position,
  workoutId,
  workoutName: workoutId.toUpperCase(),
});
const z2 = { id: 'z2', name: 'Zone 2 Cardio' };
const db = { id: 'db', name: 'Pull – Dumbbells only' };

describe('program day alternates', () => {
  it('lists a day’s alternates in order', () => {
    expect(dayAlternates([alt(1, 6, 1, 'b'), alt(1, 6, 0, 'a'), alt(2, 6, 0, 'c')], 1, 6).map((a) => a.workoutId)).toEqual(['a', 'b']);
  });

  it('replaces one day, keeping other days and weeks', () => {
    const next = replaceDayAlternates([alt(1, 6, 0, 'old'), alt(2, 6, 0, 'keep'), alt(1, 5, 0, 'other')], {
      week: 1,
      day: 6,
      everyWeek: false,
      weeks: 2,
      workouts: [z2, db, z2],
    });
    expect(next.map((a) => `${a.week}-${a.day}-${a.position}-${a.workoutId}`).sort()).toEqual(['1-5-0-other', '1-6-0-z2', '1-6-1-db', '2-6-0-keep']);
  });

  it('copies them to the same day of every week', () => {
    const next = replaceDayAlternates([alt(2, 6, 0, 'old')], { week: 1, day: 6, everyWeek: true, weeks: 3, workouts: [z2] });
    expect(next.map((a) => [a.week, a.workoutId, a.workoutName])).toEqual([
      [1, 'z2', 'Zone 2 Cardio'],
      [2, 'z2', 'Zone 2 Cardio'],
      [3, 'z2', 'Zone 2 Cardio'],
    ]);
  });

  it('ticks "every week" only when every week has the same, non-empty alternates', () => {
    const both = [alt(1, 6, 0, 'a'), alt(2, 6, 0, 'a')];
    expect(sameEveryWeek(both, 1, 6, 2)).toBe(true);
    expect(sameEveryWeek([alt(1, 6, 0, 'a')], 1, 6, 2)).toBe(false);
    expect(sameEveryWeek([], 1, 6, 2)).toBe(false);
    expect(sameEveryWeek([alt(1, 6, 0, 'a')], 1, 6, 1)).toBe(false);
  });
});
