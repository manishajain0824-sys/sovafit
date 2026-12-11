import { loadStyleOf } from '../awards/load-style';
import { toTrackingType } from '../exercises/tracking';
import { showsWeightPerSide } from '../workouts/measurements';
import { countsWeightTimesReps } from '../workouts/targets';
import type { LogExerciseDoc, LogSetDoc } from './schema';

type Lift = Pick<LogExerciseDoc, 'trackingType' | 'exerciseName'> & Pick<Partial<LogExerciseDoc>, 'weightPerSide'>;

/**
 * An exercise done with the body as the load, where weight is optional and ADDED to the body: every reps-only exercise
 * (push-ups, leg raises), and a weight-and-reps exercise whose name says bodyweight (weighted pull-up, dips). An
 * assisted one (band, machine) is not: its weight is help, not load.
 */
export function isBodyweightLoad(ex: Pick<LogExerciseDoc, 'trackingType' | 'exerciseName'>): boolean {
  const style = loadStyleOf(ex.exerciseName);
  if (style === 'assisted') return false;
  const type = toTrackingType(ex.trackingType);
  if (type === 'reps') return true;
  return type === 'weight_reps' && style === 'added';
}

/**
 * Whether the exercise's sets add weight x reps to the total lifted: weight-and-reps ones, and bodyweight ones with added
 * weight. Never an assisted one (band, machine): its weight is help, not load.
 */
export function countsTowardVolume(ex: Lift): boolean {
  if (loadStyleOf(ex.exerciseName) === 'assisted') return false;
  return countsWeightTimesReps(toTrackingType(ex.trackingType)) || isBodyweightLoad(ex);
}

/**
 * The weight lifted by one set, the ONE rule behind the recap, history, community cards and awards totals: weight x
 * reps (reps once even when done each side), 0 for an exercise that doesn't count. Warm-ups and drops count (owner,
 * 11 Dec 2026; PRs, best sets and progress still ignore warm-ups, they just don't go through this). Whether
 * the set was ticked is the caller's call. A "weight per side" exercise (plates per side, dumbbell pairs) was entered
 * per side, so the load is 2 x the entry; the log keeps no bar weight, so none is added. PRs and progress still
 * compare the per-side number as entered.
 */
export function setLiftedKg(ex: Lift, set: Pick<LogSetDoc, 'actualWeightKg' | 'actualReps'>): number {
  if (!countsTowardVolume(ex)) return 0;
  return (set.actualWeightKg ?? 0) * (set.actualReps ?? 0) * (showsWeightPerSide({ trackingType: toTrackingType(ex.trackingType), weightPerSide: ex.weightPerSide }) ? 2 : 1);
}
