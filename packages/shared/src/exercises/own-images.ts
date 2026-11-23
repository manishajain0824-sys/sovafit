/**
 * Pictures rule (UI rules §2.10, PO 2026-11-23): the apps show ONLY CalTracker's own exercise illustrations (the
 * bucket's caltracker/ folder, from scripts/exercise-images/caltracker), never the scraped free-exercise-db photos.
 * An exercise without its own illustration shows the placeholder instead.
 */
export const OWN_EXERCISE_IMAGE_PREFIX = 'caltracker/';

/** True for a storage path of one of our own illustrations. */
export function isOwnExerciseImage(path: string | null | undefined): path is string {
  return typeof path === 'string' && path.startsWith(OWN_EXERCISE_IMAGE_PREFIX);
}

/** The exercise's pictures the apps may show: our own illustrations only, in their stored order. */
export function ownExerciseImages(paths: readonly (string | null | undefined)[] | null | undefined): string[] {
  return (paths ?? []).filter(isOwnExerciseImage);
}
