import { prefillWeightKg, type Units } from '../units/units';
import { targetFieldsFor } from '../workouts/targets';
import type { TargetField } from '../workouts/targets';

export { prefillWeightKg };
import type { ResultSet } from './format';
import type { ActualPatch } from './ops';
import type { LogExerciseDoc, LogSetDoc } from './schema';
import { convertedWeightSetIds, doneBeforeSwapSetIds } from './swap-weight';

export type SetValues = {
  reps: number | null;
  weightKg: number | null;
  durationS: number | null;
  distanceM: number | null;
  /** Cardio with incline only (cardio_incline); left out for everything else. */
  inclinePct?: number | null;
  /** Cardio with a machine level only (cardio_level); left out for everything else. */
  level?: number | null;
};

export const EMPTY_VALUES: SetValues = { reps: null, weightKg: null, durationS: null, distanceM: null };

/** The matching set from last time: nth set of the same type, else the last of that type, else null. */
export function lastTimeFor(
  sets: readonly LogSetDoc[],
  setIndex: number,
  lastTime: readonly ResultSet[],
): ResultSet | null {
  const set = sets[setIndex];
  if (!set) return null;
  const nth = sets.slice(0, setIndex).filter((s) => s.setType === set.setType).length;
  const sameType = lastTime.filter((r) => r.setType === set.setType);
  return sameType[nth] ?? sameType[sameType.length - 1] ?? null;
}

type Field = keyof Required<SetValues>;
const FIELDS: readonly Field[] = ['reps', 'weightKg', 'durationS', 'distanceM', 'inclinePct', 'level'];
const TRACK_KEY: Record<Field, TargetField> = {
  reps: 'reps',
  weightKg: 'weight',
  durationS: 'duration',
  distanceM: 'distance',
  inclinePct: 'incline',
  level: 'level',
};

function actualOf(s: LogSetDoc, f: Field): number | null {
  switch (f) {
    case 'reps':
      return s.actualReps;
    case 'weightKg':
      return s.actualWeightKg;
    case 'durationS':
      return s.actualDurationS;
    case 'distanceM':
      return s.actualDistanceM;
    case 'inclinePct':
      return s.actualInclinePct ?? null;
    case 'level':
      return s.actualLevel ?? null;
  }
}

function targetOf(s: LogSetDoc, f: Field): number | null {
  switch (f) {
    case 'reps':
      return s.target.repsMax ?? s.target.repsMin;
    case 'weightKg':
      return s.target.weightKg;
    case 'durationS':
      return s.target.durationS;
    case 'distanceM':
      return s.target.distanceM;
    case 'inclinePct':
      return s.target.inclinePct ?? null;
    case 'level':
      return s.target.level ?? null;
  }
}

function lastOf(r: ResultSet | null, f: Field): number | null {
  if (!r) return null;
  switch (f) {
    case 'reps':
      return r.actualReps;
    case 'weightKg':
      return r.actualWeightKg;
    case 'durationS':
      return r.actualDurationS;
    case 'distanceM':
      return r.actualDistanceM;
    case 'inclinePct':
      return r.actualInclinePct ?? null;
    case 'level':
      return r.actualLevel ?? null;
  }
}

type Prefilled = Pick<LogExerciseDoc, 'sets' | 'trackingType'> & Partial<Pick<LogExerciseDoc, 'exerciseId' | 'swappedFrom' | 'weightPerSide'>>;
/** Sets that never pre-fill another one: `other` were done on another exercise before a swap, `converted` only for their weight. */
type NoCarry = { other: ReadonlySet<string>; converted: ReadonlySet<string> };

/** Those sets when the caller passed the swap fields (an object without them has none). */
function noCarryOf(ex: Prefilled): NoCarry {
  const { swappedFrom, exerciseId, trackingType, weightPerSide, sets } = ex;
  return {
    other: swappedFrom && exerciseId !== undefined ? doneBeforeSwapSetIds({ exerciseId, swappedFrom, sets }) : new Set(),
    converted: swappedFrom ? convertedWeightSetIds({ swappedFrom, trackingType, weightPerSide, sets }) : new Set(),
  };
}

function resolveField(sets: readonly LogSetDoc[], index: number, f: Field, lastTime: readonly ResultSet[], noCarry: NoCarry): number | null {
  const set = sets[index]!;
  // 1. What the client already entered on this set.
  const own = actualOf(set, f);
  if (own !== null) return own;

  const earlier = sets.slice(0, index);
  // Never carried to another set (swap-weight.ts): any number of a set done on another exercise before a swap, and a
  // weight a swap converted (total <-> each).
  const carries = (s: LogSetDoc) => !noCarry.other.has(s.id) && !(f === 'weightKg' && noCarry.converted.has(s.id));
  const nearestSame = (pred: (s: LogSetDoc) => boolean) => {
    for (let i = earlier.length - 1; i >= 0; i--) if (pred(earlier[i]!) && carries(earlier[i]!)) return earlier[i]!;
    return null;
  };
  const coach = targetOf(set, f);
  // The plan's number, or the weight really lifted last time while the plan's number for this set is the one it had then.
  // (No plan weight on the last result, as from an older server: the plan's number.)
  const planned = () => {
    if (f !== 'weightKg') return coach;
    const last = lastTimeFor(sets, index, lastTime);
    return last && last.targetWeightKg === coach ? (last.actualWeightKg ?? coach) : coach;
  };

  if (f === 'weightKg') {
    if (set.setType === 'drop') {
      // 3. The coach's drop weight (or last time's, as above), else the step above (main set or previous drop).
      if (coach !== null) return planned();
      if (index > 0 && sets[index - 1]!.setType !== 'warmup' && carries(sets[index - 1]!)) {
        const above = resolveField(sets, index - 1, f, lastTime, noCarry);
        if (above !== null) return above;
      }
    } else {
      // 2. A change the client made carries forward, unless the coach planned a different weight here.
      const base = nearestSame((s) => s.setType === set.setType && actualOf(s, f) !== null);
      if (base && (coach === null || coach === targetOf(base, f))) return actualOf(base, f);
    }
  }

  // 4. The coach's number; for a weight, last time's while the plan is unchanged.
  if (coach !== null) return planned();
  // 5. The client's own numbers from the nearest earlier set of the same type.
  const sibling = nearestSame((s) => s.setType === set.setType && actualOf(s, f) !== null);
  if (sibling) return actualOf(sibling, f);
  // 6. Last time, 7. empty.
  return lastOf(lastTimeFor(sets, index, lastTime), f);
}

/**
 * Spec "Pre-fill" rules 1–7, per field tracked by ex.trackingType; untracked fields are null. Unknown setId → EMPTY_VALUES.
 * With `units` (the client app) a weight that isn't the client's own entry on this set is rounded the way it shows
 * (prefillWeightKg), so ticking it logs that number; the coach site passes none and gets the exact value.
 */
export function resolveSetValues(
  ex: Prefilled,
  setId: string,
  lastTime: readonly ResultSet[],
  units?: Units,
): SetValues {
  const noCarry = noCarryOf(ex);
  const index = ex.sets.findIndex((s) => s.id === setId);
  if (index < 0) return { ...EMPTY_VALUES };
  const tracked = targetFieldsFor(ex.trackingType);
  const out: SetValues = { ...EMPTY_VALUES };
  for (const f of FIELDS) {
    if (tracked.includes(TRACK_KEY[f])) out[f] = resolveField(ex.sets, index, f, lastTime, noCarry);
  }
  const own = ex.sets[index]!.actualWeightKg;
  if (units && out.weightKg !== null && own === null) out.weightKg = prefillWeightKg(out.weightKg, units);
  return out;
}

/**
 * The weight rules 1–7 for one set whatever the exercise tracks (logger v2: the optional added weight of a bodyweight
 * exercise pre-fills the way a weight does: the client's own, carried forward, the plan's, then last time's). Rounded
 * like resolveSetValues with `units`. Null for an unknown set or nothing to go on.
 */
export function resolveWeightKg(ex: Prefilled, setId: string, lastTime: readonly ResultSet[], units?: Units): number | null {
  const index = ex.sets.findIndex((s) => s.id === setId);
  if (index < 0) return null;
  const w = resolveField(ex.sets, index, 'weightKg', lastTime, noCarryOf(ex));
  if (units && w !== null && ex.sets[index]!.actualWeightKg === null) return prefillWeightKg(w, units);
  return w;
}

export function valuesToPatch(v: SetValues): ActualPatch {
  return {
    actualReps: v.reps,
    actualWeightKg: v.weightKg,
    actualDurationS: v.durationS,
    actualDistanceM: v.distanceM,
    ...(v.inclinePct !== undefined ? { actualInclinePct: v.inclinePct } : {}),
    ...(v.level !== undefined ? { actualLevel: v.level } : {}),
  };
}
