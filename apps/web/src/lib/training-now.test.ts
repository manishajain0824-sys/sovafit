import { describe, expect, it } from 'vitest';
import { sessionWorkoutId } from './training-now';

describe('sessionWorkoutId', () => {
  it('a planned workout\'s session is that workout', () => {
    expect(sessionWorkoutId({ workout_id: 'w', any_time_workout_id: null })).toBe('w');
  });
  it('a list session has no workout of its own: it is the item it names, so the coach\'s own is found through the link', () => {
    expect(sessionWorkoutId({ workout_id: null, any_time_workout_id: 'item' })).toBe('item');
  });
  it('started from the list on a day with a planned copy: the copy', () => {
    expect(sessionWorkoutId({ workout_id: 'copy', any_time_workout_id: 'item' })).toBe('copy');
  });
  it('neither: nothing to open (watch only)', () => {
    expect(sessionWorkoutId({ workout_id: null, any_time_workout_id: null })).toBeNull();
  });
});
