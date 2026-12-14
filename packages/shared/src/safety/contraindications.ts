/**
 * Which exercises to look at again for a client's open flags (workout-logic audit, PR 3). Hints for the coach, never a
 * block and never a medical check: no caution does NOT mean an exercise is safe, and `checked: false` means the
 * rules do not know the exercise at all.
 *
 * A row is a draft until the head coach signs it off (`signedOff`); screens must say so for unsigned rows.
 * All rows below were approved as written by the head coach on 15 Dec 2026. A new or changed row needs a new sign-off.
 */

import type { ClientFlag, FlagType } from '../anatomy/flags';
import { FLAG_TYPES } from '../anatomy/flags';
import type { BodyRegionId, MuscleId } from '../anatomy/muscles';
import { muscleIdsOf } from '../exercises/muscle-map';
import { jointLoads, movementPattern, type JointLoad, type MovementPattern, type PatternInput } from '../exercises/patterns';

export const CAUTION_LEVELS = ['avoid', 'modify', 'watch'] as const;
export type CautionLevel = (typeof CAUTION_LEVELS)[number];

export const CONTRAINDICATION_SOURCE = 'General strength-coaching practice, approved by the head coach; not clinical guidance.';

export type ContraindicationRow = {
  id: string;
  region: BodyRegionId;
  loads?: readonly JointLoad[];
  patterns?: readonly MovementPattern[];
  /** Also match exercises that train this muscle (by their primary muscles). */
  muscle?: MuscleId;
  types: readonly FlagType[];
  level: CautionLevel;
  reason: string;
  /** "Consider swapping" suggestion. */
  swap: string;
  source: string;
  signedOff: boolean;
  reviewedBy: string;
  /** YYYY-MM-DD. */
  reviewedOn: string;
};

type Draft = Pick<ContraindicationRow, 'loads' | 'patterns' | 'muscle' | 'level' | 'reason' | 'swap'> & { suffix?: string };
const row = (region: BodyRegionId, { suffix, ...d }: Draft): ContraindicationRow => ({
  id: suffix ? `${region}-${suffix}` : region,
  region,
  types: FLAG_TYPES,
  source: CONTRAINDICATION_SOURCE,
  signedOff: true,
  reviewedBy: 'Luis',
  reviewedOn: '2026-12-15',
  ...d,
});

const SHOULDER: readonly JointLoad[] = ['shoulder_overhead', 'shoulder_end_range'];
const shoulderRows = (region: 'shoulders' | 'rotator_cuff'): ContraindicationRow[] => [
  row(region, { loads: SHOULDER, muscle: region, level: 'modify', reason: 'Works the shoulder overhead or at the end of its range.', swap: 'a landmine press or a neutral-grip press in a comfortable range' }),
  row(region, { suffix: 'press', patterns: ['horizontal_push'], level: 'watch', reason: 'Pressing loads the shoulder.', swap: 'a neutral-grip dumbbell press or a floor press' }),
];
const muscleRow = (region: MuscleId, swap: string, extra: Partial<Draft> = {}) =>
  row(region, { muscle: region, level: 'watch', reason: 'Trains the flagged muscle.', swap, ...extra });

export const CONTRAINDICATIONS: readonly ContraindicationRow[] = [
  row('neck', { loads: ['neck'], muscle: 'neck', level: 'modify', reason: 'Loads the neck.', swap: 'a supported row or raise that keeps the neck relaxed' }),
  row('upper_traps', { loads: ['neck'], muscle: 'upper_traps', level: 'watch', reason: 'Loads the neck and upper traps.', swap: 'a chest-supported row' }),
  muscleRow('mid_lower_traps', 'a lighter, supported pull'),
  muscleRow('chest', 'a shorter-range press'),
  ...shoulderRows('shoulders'),
  ...shoulderRows('rotator_cuff'),
  muscleRow('lats', 'a lighter, supported pull'),
  muscleRow('biceps', 'a neutral-grip curl with less load'),
  muscleRow('triceps', 'a cable pushdown in a comfortable range'),
  row('forearms', { loads: ['wrist', 'elbow'], muscle: 'forearms', level: 'watch', reason: 'Loads the wrist, elbow or forearm.', swap: 'straps or a neutral-grip version' }),
  muscleRow('abs', 'an easier brace such as a dead bug'),
  muscleRow('obliques', 'an easier brace such as a side plank'),
  row('lower_back', { loads: ['lumbar_axial', 'lumbar_flexion'], muscle: 'lower_back', level: 'modify', reason: 'Loads or rounds the lower back.', swap: 'a supported version such as a leg press or chest-supported row' }),
  row('lower_back', { suffix: 'hinge', patterns: ['hinge'], level: 'watch', reason: 'A hip hinge asks the lower back to hold position.', swap: 'a hip thrust or glute bridge' }),
  row('hip_flexors', { loads: ['lumbar_flexion'], patterns: ['lunge'], level: 'watch', reason: 'Works the hip flexors under stretch or load.', swap: 'a dead bug or a glute bridge' }),
  muscleRow('tfl', 'a two-leg exercise', { patterns: ['lunge'] }),
  muscleRow('glute_medius', 'a two-leg exercise'),
  muscleRow('glute_max', 'a shorter-range hinge'),
  muscleRow('adductors', 'a narrower, two-leg exercise', { patterns: ['lunge'] }),
  muscleRow('quads', 'a shorter-range squat or leg press'),
  muscleRow('hamstrings', 'a glute bridge with a short range', { patterns: ['hinge'] }),
  row('shins', { loads: ['ankle'], level: 'watch', reason: 'Loads the ankle and shin.', swap: 'a seated or supported exercise' }),
  row('calves', { loads: ['ankle'], muscle: 'calves', level: 'watch', reason: 'Loads the ankle and calf.', swap: 'a seated or supported exercise' }),
  row('elbow', { loads: ['elbow'], level: 'modify', reason: 'Loads the elbow.', swap: 'a cable or neutral-grip version with less load' }),
  row('wrist', { loads: ['wrist'], level: 'modify', reason: 'Puts weight through a bent wrist.', swap: 'push-up handles, straps or a neutral grip' }),
  row('hip', { patterns: ['squat', 'hinge', 'lunge'], level: 'watch', reason: 'Moves the hip under load.', swap: 'a shorter range of motion' }),
  row('knee', { loads: ['knee_flexion'], level: 'modify', reason: 'Bends the knee under load.', swap: 'a box squat to a comfortable depth or a hip hinge' }),
  row('ankle', { loads: ['ankle'], level: 'watch', reason: 'Loads the ankle.', swap: 'a seated or supported exercise' }),
  row('foot', { loads: ['ankle'], level: 'watch', reason: 'Puts load through the foot.', swap: 'a seated or supported exercise' }),
];

export type ExerciseCaution<F> = {
  flag: F;
  rowId: string;
  level: CautionLevel;
  reason: string;
  swap: string;
  /** What matched: joint loads, a movement pattern, or the flagged muscle. */
  matched: (JointLoad | MovementPattern | MuscleId)[];
  signedOff: boolean;
};

export type ExerciseCautions<F> = {
  /** False: the rules do not know this exercise, so show "not checked", never "no cautions". */
  checked: boolean;
  cautions: ExerciseCaution<F>[];
};

/** The open flags that call for a look at this exercise, in the order given. A General flag (no region) matches nothing. */
export function exerciseCautions<F extends Pick<ClientFlag, 'region' | 'type' | 'status'>>(
  exercise: PatternInput,
  flags: readonly F[],
): ExerciseCautions<F> {
  const loads = jointLoads(exercise);
  const pattern = movementPattern(exercise);
  // Nearby muscles count here (a shoulder exercise also works the rotator cuff).
  const muscles = muscleIdsOf(exercise.primaryMuscles ?? [], { related: true });
  const cautions: ExerciseCaution<F>[] = [];
  for (const flag of flags) {
    if (flag.status !== 'open' || flag.region === null) continue;
    for (const r of CONTRAINDICATIONS) {
      if (r.region !== flag.region || !r.types.includes(flag.type)) continue;
      const matched: ExerciseCaution<F>['matched'] = [
        ...(r.loads ?? []).filter((l) => loads?.includes(l)),
        ...(pattern && r.patterns?.includes(pattern) ? [pattern] : []),
        ...(r.muscle && muscles.includes(r.muscle) ? [r.muscle] : []),
      ];
      if (matched.length > 0) cautions.push({ flag, rowId: r.id, level: r.level, reason: r.reason, swap: r.swap, matched, signedOff: r.signedOff });
    }
  }
  return { checked: loads !== null, cautions };
}
