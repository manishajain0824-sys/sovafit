/**
 * Which exercises to look at again for a client's open flags (workout-logic audit, PR 3). Hints for the coach, never a
 * block and never a medical check: no caution does NOT mean an exercise is safe.
 *
 * Every row is a draft until the head coach signs it off (`signedOff`); screens must say so.
 */

import type { ClientFlag, FlagType } from '../anatomy/flags';
import { FLAG_TYPES } from '../anatomy/flags';
import type { BodyRegionId, MuscleId } from '../anatomy/muscles';
import { muscleIdsOf } from '../exercises/muscle-map';
import { jointLoads, movementPattern, type JointLoad, type MovementPattern, type PatternInput } from '../exercises/patterns';

export type ContraindicationRow = {
  loads?: readonly JointLoad[];
  patterns?: readonly MovementPattern[];
  /** Also caution exercises that train this muscle (by their primary muscles). */
  muscle?: MuscleId;
  types: readonly FlagType[];
  signedOff: boolean;
};

const row = (r: Pick<ContraindicationRow, 'loads' | 'patterns' | 'muscle'>): ContraindicationRow => ({ ...r, types: FLAG_TYPES, signedOff: false });
const SHOULDER: readonly JointLoad[] = ['shoulder_overhead', 'shoulder_end_range'];

/** One row per flag region (the type makes a missing one a compile error). */
export const CONTRAINDICATIONS: Readonly<Record<BodyRegionId, ContraindicationRow>> = {
  neck: row({ loads: ['neck'], muscle: 'neck' }),
  upper_traps: row({ loads: ['neck'], muscle: 'upper_traps' }),
  mid_lower_traps: row({ muscle: 'mid_lower_traps' }),
  chest: row({ muscle: 'chest' }),
  shoulders: row({ loads: SHOULDER, muscle: 'shoulders' }),
  rotator_cuff: row({ loads: SHOULDER, muscle: 'rotator_cuff' }),
  lats: row({ muscle: 'lats' }),
  biceps: row({ muscle: 'biceps' }),
  triceps: row({ muscle: 'triceps' }),
  forearms: row({ loads: ['wrist', 'elbow'], muscle: 'forearms' }),
  abs: row({ muscle: 'abs' }),
  obliques: row({ muscle: 'obliques' }),
  lower_back: row({ loads: ['lumbar_axial', 'lumbar_flexion'], muscle: 'lower_back' }),
  hip_flexors: row({ loads: ['lumbar_flexion'], patterns: ['lunge'] }),
  tfl: row({ patterns: ['lunge'], muscle: 'tfl' }),
  glute_medius: row({ muscle: 'glute_medius' }),
  glute_max: row({ muscle: 'glute_max' }),
  adductors: row({ patterns: ['lunge'], muscle: 'adductors' }),
  quads: row({ muscle: 'quads' }),
  hamstrings: row({ patterns: ['hinge'], muscle: 'hamstrings' }),
  shins: row({ loads: ['ankle'] }),
  calves: row({ loads: ['ankle'], muscle: 'calves' }),
  elbow: row({ loads: ['elbow'] }),
  wrist: row({ loads: ['wrist'] }),
  hip: row({ patterns: ['squat', 'hinge', 'lunge'] }),
  knee: row({ loads: ['knee_flexion'] }),
  ankle: row({ loads: ['ankle'] }),
  foot: row({ loads: ['ankle'] }),
};

export type ExerciseCaution<F> = {
  flag: F;
  /** What matched: joint loads, a movement pattern, or the flagged muscle. */
  reasons: (JointLoad | MovementPattern | MuscleId)[];
  signedOff: boolean;
};

/**
 * The open flags that call for a look at this exercise, in the order given. A General flag (no region) matches nothing:
 * the coach still sees it in the flag reminder.
 */
export function exerciseCautions<F extends Pick<ClientFlag, 'region' | 'type' | 'status'>>(
  exercise: PatternInput,
  flags: readonly F[],
): ExerciseCaution<F>[] {
  // Unknown loads (null) can't match a row; the flagged muscle still can. An empty result never means safe.
  const loads = jointLoads(exercise) ?? [];
  const pattern = movementPattern(exercise);
  // Nearby muscles count here (a shoulder exercise also works the rotator cuff).
  const muscles = muscleIdsOf(exercise.primaryMuscles ?? [], { related: true });
  const out: ExerciseCaution<F>[] = [];
  for (const flag of flags) {
    if (flag.status !== 'open' || flag.region === null) continue;
    const r: ContraindicationRow | undefined = CONTRAINDICATIONS[flag.region];
    if (!r || !r.types.includes(flag.type)) continue;
    const reasons: ExerciseCaution<F>['reasons'] = [
      ...(r.loads ?? []).filter((l) => loads.includes(l)),
      ...(pattern && r.patterns?.includes(pattern) ? [pattern] : []),
      ...(r.muscle && muscles.includes(r.muscle) ? [r.muscle] : []),
    ];
    if (reasons.length > 0) out.push({ flag, reasons, signedOff: r.signedOff });
  }
  return out;
}
