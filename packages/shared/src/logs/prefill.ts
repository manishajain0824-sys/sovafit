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

/**
 * The plan's weight for this set, or the weight really lifted last time while the plan's number for it is the one it had
 * then. (No plan weight on the last result, as from an older server: the plan's number.)
 */
function plannedWeight(sets: readonly LogSetDoc[], index: number, lastTime: readonly ResultSet[]): number | null {
  const coach = targetOf(sets[index]!, 'weightKg');
  const last = lastTimeFor(sets, index, lastTime);
  return last && last.targetWeightKg === coach ? (last.actualWeightKg ?? coach) : coach;
}

/** The logged number is the one that was filled in: exact, rounded as the client's unit shows it, or as saved (3 decimals). */
const asFilled = (logged: number, filled: number | null): boolean =>
  filled !== null && [filled, prefillWeightKg(filled, 'kg'), prefillWeightKg(filled, 'lb')].some((w) => Math.abs(w - logged) < 0.001);

/**
 * The weight of a set that isn't a drop and has no entry of its own. In order: a number the client CHANGED on an earlier
 * set of the same type (unless the coach planned a different weight here), the plan's (plannedWeight), last time's, then
 * the nearest earlier set's. A set ticked as it was filled in is no change, so it doesn't override later sets' own.
 */
function setWeight(sets: readonly LogSetDoc[], index: number, lastTime: readonly ResultSet[], carries: (s: LogSetDoc) => boolean): number | null {
  const type = sets[index]!.setType;
  let changed: LogSetDoc | null = null;
  let logged: number | null = null;
  const fill = (i: number): number | null => {
    const coach = targetOf(sets[i]!, 'weightKg');
    if (changed && (coach === null || coach === targetOf(changed, 'weightKg'))) return changed.actualWeightKg;
    if (coach !== null) return plannedWeight(sets, i, lastTime);
    return lastOf(lastTimeFor(sets, i, lastTime), 'weightKg') ?? logged;
  };
  for (let i = 0; i < index; i++) {
    const s = sets[i]!;
    if (s.setType !== type || s.actualWeightKg === null || !carries(s)) continue;
    const coach = targetOf(s, 'weightKg');
    if (!asFilled(s.actualWeightKg, fill(i))) changed = s;
    // An earlier change stops at a ticked set the coach planned differently, as before.
    else if (changed && coach !== null && coach !== targetOf(changed, 'weightKg')) changed = null;
    logged = s.actualWeightKg;
  }
  return fill(index);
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

  if (f === 'weightKg') {
    if (set.setType === 'drop') {
      // 3. The coach's drop weight (or last time's, as above), else the step above (main set or previous drop).
      if (coach !== null) return plannedWeight(sets, index, lastTime);
      if (index > 0 && sets[index - 1]!.setType !== 'warmup' && carries(sets[index - 1]!)) {
        const above = resolveField(sets, index - 1, f, lastTime, noCarry);
        if (above !== null) return above;
      }
    } else {
      // 2. A change the client made carries forward, else the plan's or last time's (setWeight).
      return setWeight(sets, index, lastTime, carries);
    }
  }

  // 4. The coach's number.
  if (coach !== null) return coach;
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
