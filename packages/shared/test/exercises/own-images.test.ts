import { describe, expect, it } from 'vitest';
import { FREE_EXERCISE_DB_IMAGE_PREFIX, isOwnExerciseImage, OWN_EXERCISE_IMAGE_PREFIX, ownExerciseImages } from '../../src/index';

describe('own exercise images only (UI rules §2.10)', () => {
  it('keeps CalTracker illustrations and drops free-exercise-db photos', () => {
    expect(
      ownExerciseImages([`${OWN_EXERCISE_IMAGE_PREFIX}bear-crawl/0.webp`, `${FREE_EXERCISE_DB_IMAGE_PREFIX}Squat/0.webp`, `${OWN_EXERCISE_IMAGE_PREFIX}bear-crawl/1.webp`]),
    ).toEqual(['caltracker/bear-crawl/0.webp', 'caltracker/bear-crawl/1.webp']);
  });
  it('handles empty and missing lists', () => {
    expect(ownExerciseImages(null)).toEqual([]);
    expect(ownExerciseImages([null, undefined, ''])).toEqual([]);
  });
  it('keeps a coach upload for a custom exercise', () => {
    expect(ownExerciseImages(['custom/ws/ex/a.webp', 'free-exercise-db/Squat/0.webp'])).toEqual(['custom/ws/ex/a.webp']);
  });
  it('rejects look-alike paths', () => {
    expect(isOwnExerciseImage('free-exercise-db/caltracker/0.webp')).toBe(false);
    expect(isOwnExerciseImage('caltracker/x/0.webp')).toBe(true);
  });
});
