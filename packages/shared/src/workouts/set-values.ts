// Whether a planned set has numbers in it, for the builder's auto-fill (autofill.ts) and the schema. Pure.
import type { TrackingType } from '../exercises/tracking';
import type { WorkoutSetDoc } from './schema';
import { targetFieldsFor } from './targets';

type ValueSet = Pick<WorkoutSetDoc, 'targetRepsMin' | 'targetRepsMax' | 'targetWeightKg' | 'targetDurationS' | 'targetDistanceM' | 'toFailure'> &
  Partial<Pick<WorkoutSetDoc, 'targetInclinePct' | 'targetLevel'>>;

/**
 * True when the set has any value the exercise measures: reps, weight, time, distance, incline or level, or "to failure" on an
 * exercise that counts reps (the client reads "max"). Values the exercise doesn't measure don't count.
 */
export function setHasAnyValue(set: ValueSet, trackingType: TrackingType): boolean {
  const fields = targetFieldsFor(trackingType);
  return (
    (fields.includes('reps') && (set.targetRepsMin !== null || set.targetRepsMax !== null || set.toFailure)) ||
    (fields.includes('weight') && set.targetWeightKg !== null) ||
    (fields.includes('duration') && set.targetDurationS !== null) ||
    (fields.includes('distance') && set.targetDistanceM !== null) ||
    (fields.includes('incline') && set.targetInclinePct !== null && set.targetInclinePct !== undefined) ||
    (fields.includes('level') && set.targetLevel !== null && set.targetLevel !== undefined)
  );
}
