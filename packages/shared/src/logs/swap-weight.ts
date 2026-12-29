import { normalizeInstant } from '../awards/ladder';
import { loadStyleOf } from '../awards/load-style';
import { toTrackingType } from '../exercises/tracking';
import { showsWeightPerSide } from '../workouts/measurements';
import { targetFieldsFor } from '../workouts/targets';
import type { LogExerciseDoc, LogSetDoc, LogSwapSnapshot } from './schema';

const MAX_WEIGHT_KG = 1000;
/** A weight times a factor, rounded to the 3 decimals a saved log keeps (so the doc and the saved log agree) and within the schema's limit. */
export const scaledKg = (kg: number, factor: number): number => Math.min(MAX_WEIGHT_KG, Math.round(kg * factor * 1000) / 1000);

/**
 * What one weight means when a swap changes between a total (barbell, machine) and a per-dumbbell weight ("each"):
 * the same load is half the number each, so going to each halves and going to a total doubles. (A pair of dumbbells
 * counts twice the entry, logs/volume.ts.)
 */
export const swapWeightFactor = (toEach: boolean): number => (toEach ? 0.5 : 2);

type Weighed = Pick<LogExerciseDoc, 'trackingType'> & { weightPerSide?: boolean | undefined };
/**
 * Whether a number on this exercise is per dumbbell. The stored flag alone doesn't say so: an exercise that measures no
 * weight ("Plyo Kettlebell Pushups", reps only) can carry it, and its added weight counts once (logs/volume.ts).
 */
export const weightReadsEach = (x: Weighed): boolean => showsWeightPerSide({ trackingType: toTrackingType(x.trackingType), weightPerSide: x.weightPerSide });
const each = weightReadsEach;

/**
 * The swap was made or last saved by a build that doesn't write marks, and the exercise now means the other thing than
 * its original did. Then a kg equal to the original was kept as typed (still the original's meaning); any other kg is
 * read as what it says now.
 */
export const swapUnmarked = (snap: LogSwapSnapshot, ex: Weighed): boolean => snap.done === undefined && each(snap) !== each(ex);

/**
 * The sets whose weight was not typed for the exercise as it is now: a swap or an Undo converted it (total <-> each), or
 * an older build carried it over, and the client has not changed it since. Such a weight never pre-fills another set
 * (prefill.ts) or a drop (drops.ts). Read from what the log saves, so it holds after an offline save and re-read:
 * - marked (swappedFrom.done, `convertedKg`): the set still has exactly the kg its mark names;
 * - no marks (swapUnmarked): the set has its original's kg, or that kg converted.
 * A set the client changed is their own number; one changed back to the same value, or un-ticked and ticked again with
 * it, cannot be told apart and counts as converted (empty is safer than a wrong number). 0 kg means the same either way.
 */
export function convertedWeightSetIds(ex: Pick<LogExerciseDoc, 'swappedFrom' | 'trackingType' | 'weightPerSide' | 'sets'>): ReadonlySet<string> {
  const out = new Set<string>();
  const snap = ex.swappedFrom;
  if (!snap) return out;
  const kg = new Map(ex.sets.map((s) => [s.id, s.actualWeightKg]));
  const add = (id: string, ...from: number[]) => {
    const now = kg.get(id);
    if (now && from.includes(now)) out.add(id);
  };
  for (const d of snap.done ?? []) if (d.convertedKg !== undefined) add(d.setId, d.convertedKg);
  if (swapUnmarked(snap, ex)) for (const s of snap.sets) if (s.actualWeightKg !== null) add(s.id, s.actualWeightKg, scaledKg(s.actualWeightKg, swapWeightFactor(each(ex))));
  return out;
}

/** The exercise as it is now, for Undo of the swap about to happen. */
export function swapSnapshot(ex: LogExerciseDoc): LogSwapSnapshot {
  const converted = convertedWeightSetIds(ex);
  return {
    exerciseId: ex.exerciseId,
    exerciseName: ex.exerciseName,
    trackingType: ex.trackingType,
    swappedFromExerciseId: ex.swappedFromExerciseId,
    ...(ex.eachSide !== undefined ? { eachSide: ex.eachSide } : {}),
    ...(ex.weightPerSide !== undefined ? { weightPerSide: ex.weightPerSide } : {}),
    ...(ex.tempo !== undefined ? { tempo: ex.tempo } : {}),
    substituteId: ex.substituteId,
    substituteOptions: ex.substituteOptions,
    sets: ex.sets.map((s) => ({
      id: s.id,
      setType: s.setType,
      target: { ...s.target },
      actualReps: s.actualReps,
      actualWeightKg: s.actualWeightKg,
      actualDurationS: s.actualDurationS,
      actualDistanceM: s.actualDistanceM,
      ...(s.actualInclinePct !== undefined ? { actualInclinePct: s.actualInclinePct } : {}),
      ...(s.actualLevel !== undefined ? { actualLevel: s.actualLevel } : {}),
      ...(converted.has(s.id) ? { converted: true } : {}),
    })),
  };
}

/** A set's weight after a swap or an Undo. `restored`: it is the original's own number, not worked out. */
export type SwappedWeight = { kg: number | null; converted: boolean; restored: boolean };

/**
 * THE one rule for a weight when the exercise changes from `ex` to one whose weight reads `toEach` (swaps and Undo alike),
 * worked out from the original (`snap`, null on a first swap) and what the number means now:
 * - the meaning stays: the number stays, and so does its mark;
 * - back to the original's meaning, and the number is the original's untouched (converted; or kept as it was by an older
 *   build, see swapUnmarked; or cleared by the swap on a set not ticked): the original number exactly, so halves never
 *   drift, converted only if it already was before the swap;
 * - anything else: the same load in the new meaning, converted.
 * Undo adds what undoneWeight says.
 */
export function swappedWeight(ex: LogExerciseDoc, snap: LogSwapSnapshot | null, toEach: boolean): (s: LogSetDoc) => SwappedWeight {
  const converted = convertedWeightSetIds(ex);
  const originals = new Map(snap?.sets.map((s) => [s.id, s]));
  return (s) => {
    const kg = s.actualWeightKg;
    if (each(ex) === toEach) return { kg, converted: converted.has(s.id), restored: false };
    if (snap && each(snap) === toEach) {
      const was = originals.get(s.id);
      const original = was?.actualWeightKg ?? null;
      const untouched =
        kg === null
          ? s.completedAt === null
          : original !== null && (kg === scaledKg(original, swapWeightFactor(each(ex))) || (swapUnmarked(snap, ex) && kg === original));
      if (untouched) return { kg: original, converted: was?.converted === true, restored: true };
    }
    if (kg === null) return { kg, converted: false, restored: false };
    return { kg: scaledKg(kg, swapWeightFactor(toEach)), converted: kg !== 0, restored: false };
  };
}

/**
 * A set's weight after Undo back to `snap`: the original number exactly
 * - when the swapped-in exercise measures no weight, unless the set is ticked with an added weight above 0 (lifted);
 * - when it is empty because an exercise in between measured none (`cleared`).
 * Otherwise swappedWeight's rule: what was typed since keeps its load. A set added after the swap has no original.
 */
export function undoneWeight(ex: LogExerciseDoc, snap: LogSwapSnapshot): (s: LogSetDoc) => SwappedWeight {
  const weigh = swappedWeight(ex, snap, each(snap));
  const originals = new Map(snap.sets.map((s) => [s.id, s]));
  const weighs = targetFieldsFor(ex.trackingType).includes('weight');
  return (s) => {
    const was = originals.get(s.id);
    const lifted = s.completedAt !== null && (s.actualWeightKg ?? 0) > 0;
    const back = weighs ? s.actualWeightKg === null && snap.cleared?.includes('weight') === true : !lifted;
    return was && back ? { kg: was.actualWeightKg, converted: was.converted === true, restored: true } : weigh(s);
  };
}

const SNAPSHOT_FIELDS = {
  reps: 'actualReps',
  weight: 'actualWeightKg',
  duration: 'actualDurationS',
  distance: 'actualDistanceM',
  incline: 'actualInclinePct',
  level: 'actualLevel',
} as const;
type NumberKind = keyof typeof SNAPSHOT_FIELDS;

/** `snap.cleared` once the exercise is also swapped to one that measures only `used`: see LogSwapSnapshot. */
export function clearedBySwap(snap: LogSwapSnapshot, used: Record<NumberKind, boolean>): NumberKind[] {
  return (Object.keys(SNAPSHOT_FIELDS) as NumberKind[]).filter(
    (k) => snap.cleared?.includes(k) || (!used[k] && snap.sets.some((s) => (s[SNAPSHOT_FIELDS[k]] ?? null) !== null)),
  );
}

type Mark = NonNullable<LogSwapSnapshot['done']>[number];

/**
 * The marks to save for these sets: one entry at most per set there is (so never more than the 30 a snapshot may hold,
 * and none for a removed set), with the converted kg where `converted` says so. What else an earlier entry says is kept.
 */
export function swapMarks(sets: readonly LogSetDoc[], converted: (s: LogSetDoc) => boolean, earlier: readonly Mark[] = []): Mark[] {
  const before = new Map(earlier.map((d) => [d.setId, d]));
  return sets.flatMap((s): Mark[] => {
    const rest: Mark = { ...before.get(s.id), setId: s.id };
    delete rest.convertedKg;
    if (s.actualWeightKg !== null && converted(s)) return [{ ...rest, convertedKg: s.actualWeightKg }];
    return rest.exerciseId !== undefined || rest.completedAt !== undefined ? [rest] : [];
  });
}

/** A saved time as ms: any spelling the server or the app writes, with the 1-2 digit fractions Postgres trims to filled in. */
const instant = (iso: string): number => Date.parse(normalizeInstant(iso).replace(/\.(\d{1,2})(?=\D|$)/, (_, d: string) => `.${d.padEnd(3, '0')}`));

/** The exercise a mark says this set was ticked on; null when it doesn't say, or the set was ticked again since. */
function tickedOn(s: Pick<LogSetDoc, 'completedAt'>, mark: Mark | undefined): string | null {
  if (s.completedAt === null || mark?.exerciseId === undefined || mark.completedAt === undefined) return null;
  return instant(mark.completedAt) === instant(s.completedAt) ? mark.exerciseId : null;
}

/**
 * The ticked sets that were done on another exercise, before a free swap to the one this is now: they never count for a
 * best of either exercise, and never pre-fill another set (volume, set counts and streaks still count them). Only sets their mark (swappedFrom.done) says
 * so about, with the same tick time: a set ticked again since was done on this exercise; no mark, as every log from before
 * marks, means unknown and counts as it always did.
 */
export function doneBeforeSwapSetIds(ex: Pick<LogExerciseDoc, 'exerciseId' | 'swappedFrom'> & { sets: readonly Pick<LogSetDoc, 'id' | 'completedAt'>[] }): ReadonlySet<string> {
  const marks = new Map(ex.swappedFrom?.done?.map((d) => [d.setId, d]));
  const out = new Set<string>();
  if (marks.size === 0) return out;
  for (const s of ex.sets) {
    const on = tickedOn(s, marks.get(s.id));
    if (on !== null && on !== ex.exerciseId) out.add(s.id);
  }
  return out;
}

/**
 * On an assisted exercise (its weight is help): the ticked sets whose number is weight that was LIFTED, since they were
 * ticked on an exercise that is not assisted before the swap to this one. A set unticked and ticked again since is help.
 * Only what the mark says; never guessed from the number. Empty on every other exercise.
 */
export function liftedBeforeSwapSetIds(ex: Pick<LogExerciseDoc, 'exerciseName' | 'swappedFrom'> & { sets: readonly Pick<LogSetDoc, 'id' | 'completedAt'>[] }): ReadonlySet<string> {
  const out = new Set<string>();
  if (!isAssistedName(ex.exerciseName)) return out;
  const marks = new Map(ex.swappedFrom?.done?.map((d) => [d.setId, d]));
  for (const s of ex.sets) {
    const mark = marks.get(s.id);
    if (mark?.assisted === false && tickedOn(s, mark) !== null) out.add(s.id);
  }
  return out;
}

/** The sets whose weight never starts another set's: done on another exercise before a swap, or converted by one. */
export const noCarryWeightSetIds = (ex: LogExerciseDoc): ReadonlySet<string> => new Set([...convertedWeightSetIds(ex), ...doneBeforeSwapSetIds(ex)]);

/**
 * The marks of an exercise about to be swapped (`to`: the exercise it becomes), each ticked set with the exercise it was
 * ticked on: what its mark says, else the exercise being left. One ticked on `to` needs none. A swap BACK over a swap
 * without marks (`unknown`, older build) can't tell whose tick it was, so it says nothing.
 */
export function tickMarks(ex: LogExerciseDoc, to: string, unknown = false, toAssisted?: boolean): Mark[] {
  const earlier = new Map(ex.swappedFrom?.done?.map((d) => [d.setId, d]));
  return ex.sets.flatMap((s): Mark[] => {
    const on = tickedOn(s, earlier.get(s.id)) ?? (unknown ? null : ex.exerciseId);
    if (s.completedAt === null || on === null) return [];
    // Back on the exercise it was ticked on: no mark needed, unless its number was entered on the OTHER kind since (a
    // corrected weight): the saved kind stays, or the number would read as this exercise's.
    if (on === to && !(toAssisted !== undefined && earlier.get(s.id)?.assisted !== undefined && earlier.get(s.id)?.assisted !== toAssisted)) return [];
    // The kind goes with the tick: carried from the earlier mark, else the kind of the exercise it was ticked on (this one).
    const was = tickedOn(s, earlier.get(s.id)) !== null ? earlier.get(s.id)?.assisted : isAssistedName(ex.exerciseName);
    return [{ setId: s.id, exerciseId: on, completedAt: s.completedAt, ...(was !== undefined ? { assisted: was } : {}) }];
  });
}

/**
 * A weight typed on a set that has a swap mark: it is entered on the exercise this is NOW, so the mark's kind follows it
 * (a barbell-ticked 60 corrected to 30 on an assisted exercise is help from then on). `exerciseId`, which says where the
 * set was ticked (for bests), stays. Same object back when the set has no mark.
 */
export function withTypedKind(ex: LogExerciseDoc, setId: string): LogExerciseDoc {
  const done = ex.swappedFrom?.done;
  const kind = isAssistedName(ex.exerciseName);
  if (!ex.swappedFrom || !done || !done.some((d) => d.setId === setId && d.assisted !== kind)) return ex;
  return { ...ex, swappedFrom: { ...ex.swappedFrom, done: done.map((d) => (d.setId === setId ? { ...d, assisted: kind } : d)) } };
}

/** A ticked set's weight was emptied by hand: the swap's snapshot forgets the original's number for it. Same object back otherwise. */
export function emptiedWeight(ex: LogExerciseDoc, setId: string): LogExerciseDoc {
  const sf = ex.swappedFrom;
  const done = ex.sets.find((x) => x.id === setId)?.completedAt !== null;
  if (!sf || !done || !sf.sets.some((o) => o.id === setId && o.actualWeightKg !== null)) return ex;
  return { ...ex, swappedFrom: { ...sf, sets: sf.sets.map((o) => (o.id === setId ? { ...o, actualWeightKg: null } : o)) } };
}

/** An assisted exercise's weight is help, not load (volume.ts). */
export const isAssistedName = (name: string): boolean => loadStyleOf(name) === 'assisted';

/**
 * THE one rule for help versus load when an exercise changes between assisted and not (swaps, Undo and swapping back
 * alike): which sets lose their weight. `ex` is the exercise as it is, `snap` its original (null on a first swap),
 * `toAssisted` what it becomes, `undoing` going back to `snap`.
 * A weight survives only if it was entered on an exercise of the kind it is going to: a set ticked before the swap whose
 * mark names such an exercise (a mark naming one nobody knows the kind of is kept), or one still holding the
 * original's own number when the original is of that kind. Any other number was typed for the other kind: it goes
 * (Undo brings the original's own back, via `cleared` and the snapshot). Not dropped: a ticked set going to assisted on
 * a plain swap (it keeps the total it had, as before), and anything on a swap that older builds saved without marks.
 */
export function dropsAcrossKind(ex: LogExerciseDoc, snap: LogSwapSnapshot | null, toAssisted: boolean, undoing: boolean): (s: LogSetDoc) => boolean {
  const now = isAssistedName(ex.exerciseName);
  if (snap !== null && snap.done === undefined) return () => false;
  const marks = new Map(ex.swappedFrom?.done?.map((d) => [d.setId, d]));
  const originals = new Map(snap?.sets.map((o) => [o.id, o]));
  const originalAssisted = snap ? isAssistedName(snap.exerciseName) : null;
  return (s) => {
    const kg = s.actualWeightKg;
    // An empty unticked box has no kind. A TICKED set always has one (where it was ticked), number or not: an empty one
    // must not get the original's number back either.
    if (kg === null && s.completedAt === null) return false;
    const mark = marks.get(s.id);
    const on = tickedOn(s, mark);
    const before = on !== null && on !== ex.exerciseId;
    let survives: boolean;
    // A mark naming the exercise it is on now is kept only when its kind differs from this exercise's: it speaks.
    if (on !== null && mark?.assisted !== undefined) survives = mark.assisted === toAssisted;
    else if (!before) survives = now === toAssisted; // entered on this exercise (an unticked number always is)
    else {
      // A mark from before the kind was saved: the old guess from the numbers (this log has no better).
      const original = originals.get(s.id)?.actualWeightKg ?? null;
      if (kg === null || now === toAssisted) return false;
      const ownNumber = originalAssisted === toAssisted && original !== null && (kg === original || kg === scaledKg(original, 0.5) || kg === scaledKg(original, 2));
      survives = ownNumber || on !== snap?.exerciseId || originalAssisted === toAssisted;
    }
    return !survives && (undoing || !toAssisted || s.completedAt === null);
  };
}
