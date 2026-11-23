/**
 * Pictures rule (UI rules §2.10, PO 2026-11-23): the apps show ONLY CalTracker's own exercise illustrations (the
 * bucket's caltracker/ folder, from scripts/exercise-images/caltracker) and the coach's own uploads for custom
 * exercises (custom/<workspace>/...), never the scraped free-exercise-db photos. An exercise with nothing left shows
 * the placeholder instead.
 */
export const OWN_EXERCISE_IMAGE_PREFIX = 'caltracker/';
/** Photos a coach uploaded for a custom exercise (user uploads are allowed). */
export const CUSTOM_EXERCISE_IMAGE_PREFIX = 'custom/';

/** True for a storage path the apps may show: our own illustration or a coach's upload. */
export function isOwnExerciseImage(path: string | null | undefined): path is string {
  return typeof path === 'string' && (path.startsWith(OWN_EXERCISE_IMAGE_PREFIX) || path.startsWith(CUSTOM_EXERCISE_IMAGE_PREFIX));
}

/** The exercise's pictures the apps may show (own illustrations and coach uploads), in their stored order. */
export function ownExerciseImages(paths: readonly (string | null | undefined)[] | null | undefined): string[] {
  return (paths ?? []).filter(isOwnExerciseImage);
}
