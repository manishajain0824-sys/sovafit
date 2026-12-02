// The coach builder's auto-fill (PO-approved boards WB1 and WB2, 2026-11-23). Pure.
//
// WB1: the exercise's first working set (a normal set, to failure or not) is the source. Every later normal set
// marked `autoFilled` copies its values (reps, weight, time, distance, to failure, and the rest when both sets show a
// rest box) until the coach edits it; an edited set is never overwritten again. Warm-ups and drops are never copied
// to or from. "+ Set" still copies the last set, and the new set keeps following the source.
// WB2: on Save or Assign, a blank working set under a filled one takes the values of the nearest filled working set
// above it ("Filled N empty sets from set 1"), and an exercise with no values at all is asked about once
// (exercisesWithoutValues): the coach adds values or marks it "Client picks".
import type { TrackingType } from '../exercises/tracking';
import type { WorkoutBlockDoc, WorkoutDoc, WorkoutExerciseDoc, WorkoutSetDoc } from './schema';
import { setHasAnyValue } from './set-values';
import { targetFieldsFor } from './targets';
import type { TargetField } from './targets';

const VALUE_KEYS = ['targetRepsMin', 'targetRepsMax', 'targetWeightKg', 'targetDurationS', 'targetDistanceM', 'toFailure'] as const;
type ValueKey = (typeof VALUE_KEYS)[number];

const isWorking = (s: WorkoutSetDoc) => s.setType === 'normal';

/** The index of the exercise's first working set (the auto-fill source), or -1 when it has none. */
export function autoFillSource(sets: readonly WorkoutSetDoc[]): number {
  return sets.findIndex(isWorking);
}

/** Whether set `index` still follows the source: a later working set marked auto-filled. */
export function followsSource(sets: readonly WorkoutSetDoc[], index: number): boolean {
  const s = sets[index];
  const src = autoFillSource(sets);
  return !!s && src >= 0 && index > src && isWorking(s) && s.autoFilled === true;
}

/** Whether the builder shows set `index` as auto-filled (dashed box, lighter text): it follows and has values. */
export function showsAutoFilled(sets: readonly WorkoutSetDoc[], index: number, trackingType: TrackingType): boolean {
  return followsSource(sets, index) && setHasAnyValue(sets[index]!, trackingType);
}

// Incline is optional on the doc: no key and null are the same value.
const sameValues = (a: WorkoutSetDoc, b: WorkoutSetDoc) =>
  VALUE_KEYS.every((k) => a[k] === b[k]) &&
  (a.targetInclinePct ?? null) === (b.targetInclinePct ?? null) &&
  (a.targetLevel ?? null) === (b.targetLevel ?? null);

const copyValues = (from: WorkoutSetDoc): Pick<WorkoutSetDoc, ValueKey | 'targetInclinePct' | 'targetLevel'> => ({
  targetRepsMin: from.targetRepsMin,
  targetRepsMax: from.targetRepsMax,
  targetWeightKg: from.targetWeightKg,
  targetDurationS: from.targetDurationS,
  targetDistanceM: from.targetDistanceM,
  ...(from.targetInclinePct !== undefined ? { targetInclinePct: from.targetInclinePct } : {}),
  ...(from.targetLevel !== undefined ? { targetLevel: from.targetLevel } : {}),
  toFailure: from.toFailure,
});

/**
 * The sets with every follower given the source's values, and its rest where both show a rest box (`restShown`, per
 * set: false for a drop, a superset exercise that runs straight on, or Rest off). Unchanged sets keep their object.
 */
export function followSource(sets: readonly WorkoutSetDoc[], restShown: (index: number) => boolean): WorkoutSetDoc[] {
  const srcIndex = autoFillSource(sets);
  const src = sets[srcIndex];
  if (!src) return [...sets];
  const copyRest = restShown(srcIndex);
  return sets.map((s, i) => {
    if (!followsSource(sets, i)) return s;
    const rest = copyRest && restShown(i) ? src.restSeconds : s.restSeconds;
    if (sameValues(s, src) && rest === s.restSeconds) return s;
    return { ...s, ...copyValues(src), restSeconds: rest };
  });
}

/**
 * The 1-based numbers of the sets that follow the source and the source's own number, for the hint under the table
 * ("Sets 2–3 copy set 1 until you change them"). Null when no set follows.
 */
export function followerNumbers(sets: readonly WorkoutSetDoc[]): { source: number; followers: number[] } | null {
  const src = autoFillSource(sets);
  const followers = sets.flatMap((_, i) => (followsSource(sets, i) ? [i + 1] : []));
  return src < 0 || followers.length === 0 ? null : { source: src + 1, followers };
}

/** "Sets 2–3 copy set 1 until you change them", "Set 2 copies set 1 until you change it", "Sets 2, 4 copy set 1…". */
export function followerHint(sets: readonly WorkoutSetDoc[]): string | null {
  const f = followerNumbers(sets);
  if (!f) return null;
  const n = f.followers;
  if (n.length === 1) return `Set ${n[0]} copies set ${f.source} until you change it`;
  const contiguous = n.every((x, i) => i === 0 || x === n[i - 1]! + 1);
  const list = contiguous ? `${n[0]}–${n[n.length - 1]}` : n.join(', ');
  return `Sets ${list} copy set ${f.source} until you change them`;
}

// WB2 ------------------------------------------------------------------------------------------------------------

/** One exercise of the doc that has no values at all (and isn't marked Client picks). */
export type BlankExercise = {
  blockId: string;
  /** The workout exercise's id. */
  id: string;
  name: string;
  trackingType: TrackingType;
  sets: number;
};

const FIELD_WORDS: Record<TargetField, string> = {
  reps: 'reps',
  weight: 'weight',
  duration: 'time',
  distance: 'distance',
  incline: 'incline',
  level: 'level',
};

/** What the exercise is missing, for the prompt: "reps or weight", "time", "weight, reps or time". */
export function missingValuesText(trackingType: TrackingType): string {
  // Incline and level are extras on a cardio machine, never what a session is missing.
  const words = targetFieldsFor(trackingType)
    .filter((f) => f !== 'incline' && f !== 'level')
    .map((f) => FIELD_WORDS[f]);
  if (words.length <= 1) return words[0] ?? 'values';
  return `${words.slice(0, -1).join(', ')} or ${words[words.length - 1]}`;
}

const isBlank = (e: WorkoutExerciseDoc) => !e.sets.some((s) => setHasAnyValue(s, e.trackingType));

/** The exercises with no values in any set, not marked Client picks, in workout order (the Save/Assign prompt). */
export function exercisesWithoutValues(doc: WorkoutDoc): BlankExercise[] {
  return doc.blocks.flatMap((b) =>
    b.exercises.flatMap((e) =>
      isBlank(e) && e.clientPicks !== true
        ? [{ blockId: b.id, id: e.id, name: e.exerciseName, trackingType: e.trackingType, sets: e.sets.length }]
        : [],
    ),
  );
}

/** "Client picks" in the prompt: these exercises are left open on purpose. Exercises with values are never marked. */
export function markClientPicks(doc: WorkoutDoc, exerciseIds: readonly string[]): WorkoutDoc {
  const ids = new Set(exerciseIds);
  return {
    ...doc,
    blocks: doc.blocks.map((b) => ({
      ...b,
      exercises: b.exercises.map((e) => (ids.has(e.id) && isBlank(e) ? { ...e, clientPicks: true } : e)),
    })),
  };
}

/** Whether the builder shows the "Client picks" tag: marked, and still blank. */
export function showsClientPicks(e: WorkoutExerciseDoc): boolean {
  return e.clientPicks === true && isBlank(e);
}

/**
 * Blank working sets take the values of the nearest filled working set above them. With `link`, a set filled from the
 * source (the first working set) then follows it (auto-filled); one filled from any other set gets plain values of
 * its own (not auto-filled), so a later change to set 1 never overwrites them. Warm-ups and drops are never copied to
 * or from; a blank set with no filled working set above stays blank. Returns the sets, how many were filled, and how
 * many of those came from another set than the source.
 */
function fillSets(
  sets: readonly WorkoutSetDoc[],
  trackingType: TrackingType,
  link: boolean,
): { sets: WorkoutSetDoc[]; filled: number; fromOther: number } {
  const source = autoFillSource(sets);
  let filled = 0;
  let fromOther = 0;
  let above: WorkoutSetDoc | null = null;
  let aboveIsSource = false;
  const out = sets.map((s, i) => {
    if (!isWorking(s)) return s;
    if (setHasAnyValue(s, trackingType)) {
      above = s;
      aboveIsSource = i === source;
      return s;
    }
    if (!above) return s;
    filled += 1;
    if (!aboveIsSource) fromOther += 1;
    return { ...s, ...copyValues(above), ...(link ? { autoFilled: aboveIsSource } : {}) };
  });
  return { sets: out, filled, fromOther };
}

/**
 * On Save or Assign: every exercise's (and substitute's) blank working sets under a filled one, filled from the
 * nearest filled set above (fillSets). `filled` counts them, for the toast; the same doc when none.
 */
export function fillEmptySets(doc: WorkoutDoc): { doc: WorkoutDoc; filled: number; fromSet1: boolean } {
  let filled = 0;
  let fromOther = 0;
  const blocks = doc.blocks.map((b): WorkoutBlockDoc => {
    let changed = false;
    const exercises = b.exercises.map((e) => {
      const main = fillSets(e.sets, e.trackingType, true);
      let subChanged = false;
      const substitutes = e.substitutes.map((sub) => {
        const r = fillSets(sub.sets, sub.trackingType, false);
        if (r.filled === 0) return sub;
        filled += r.filled;
        fromOther += r.fromOther;
        subChanged = true;
        return { ...sub, sets: r.sets };
      });
      if (main.filled === 0 && !subChanged) return e;
      filled += main.filled;
      fromOther += main.fromOther;
      changed = true;
      return { ...e, sets: main.filled > 0 ? main.sets : e.sets, substitutes };
    });
    return changed ? { ...b, exercises } : b;
  });
  const fromSet1 = fromOther === 0;
  return filled === 0 ? { doc, filled, fromSet1 } : { doc: { ...doc, blocks }, filled, fromSet1 };
}

/**
 * The toast after a fill: "Filled 4 empty sets from set 1", "Filled 1 empty set from set 1"; when some came from
 * another set, "Filled 3 empty sets from the sets above".
 */
export function filledToast(n: number, fromSet1 = true): string {
  const what = `Filled ${n} empty ${n === 1 ? 'set' : 'sets'}`;
  return fromSet1 ? `${what} from set 1` : `${what} from the ${n === 1 ? 'set' : 'sets'} above`;
}
