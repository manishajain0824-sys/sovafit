import { amrapLabel, isAmrap } from '../logs/amrap';
import type { UnitsLike } from '../units/units';
import { formatWeight, kgToInput, toKg, weightUnitOf } from '../units/units';
import { amrapTargetReps, type WorkoutDoc, type WorkoutExerciseDoc, type WorkoutSetDoc } from './schema';
import { sectionRuns } from './sections';
import { planSetRange, setRangeNumber } from './set-count';
import { targetFieldsFor } from './targets';
import { exerciseSummaryLine, topSet } from './summary';
import { MAX_SETS, addRound, addSet, removeRound, updateSet } from './doc-ops';
import { copyName } from './duplicate';

/**
 * The coach's Planner (Library > Planner, board luis-dec8): workouts side by side as whole workouts, repeats marked,
 * and an in-place edit of one exercise (swap it, or its sets × reps). Pure helpers only; the web page draws them.
 */

/** One exercise line of a Planner column: "Bench Press · 4 × 6 · 185 lb". */
export type PlannerRow = {
  /** The workout exercise's id (unique in the doc). */
  key: string;
  blockId: string;
  /** The library exercise (what "repeated" compares). */
  exerciseId: string;
  name: string;
  /** "4 × 6", "3 × 8–10", "3 × to failure"; for a type without reps, the summary line ("1 set · 45:00"). */
  prescription: string;
  /** The top set's weight ("185 lb"), when the type has one and it is set. */
  load: string | null;
  /** Sets × reps can be edited here (the type has reps). Any row can be swapped. */
  repsEditable: boolean;
  /** A superset's exercise or a pick-one option, for a small tag. */
  group: 'superset' | 'choice' | null;
};

export type PlannerSection = { key: string; name: string | null; rows: PlannerRow[] };
export type PlannerColumn = { sections: PlannerSection[]; exercises: number; sets: string };

const nonDrop = (sets: readonly WorkoutSetDoc[]) => sets.filter((s) => s.setType !== 'drop');

/** "6", "8–10", "to failure", or null when the top set has no reps. */
function repsText(set: WorkoutSetDoc | undefined): string | null {
  if (!set) return null;
  if (set.toFailure) return 'to failure';
  const min = set.targetRepsMin ?? set.targetRepsMax;
  const max = set.targetRepsMax ?? set.targetRepsMin;
  if (min === null || max === null) return null;
  return min === max ? String(min) : `${min}–${max}`;
}

/** One exercise as a Planner row. */
export function plannerRow(
  e: Pick<WorkoutExerciseDoc, 'id' | 'exerciseId' | 'exerciseName' | 'sets' | 'trackingType'>,
  blockId: string,
  group: PlannerRow['group'],
  units: UnitsLike,
): PlannerRow {
  const fields = targetFieldsFor(e.trackingType);
  const top = topSet(e.sets);
  const count = nonDrop(e.sets).length;
  const reps = fields.includes('reps') ? repsText(top) : null;
  const load = fields.includes('weight') && top?.targetWeightKg != null ? formatWeight(top.targetWeightKg, units) : null;
  const prescription = reps !== null ? `${count} × ${reps}` : exerciseSummaryLine(e, units);
  return {
    key: e.id,
    blockId,
    exerciseId: e.exerciseId,
    name: e.exerciseName,
    prescription,
    // The summary line already carries the weight when there are no reps to show.
    load: reps !== null ? load : null,
    repsEditable: fields.includes('reps'),
    group,
  };
}

/** A whole workout as a Planner column: its sections in order, each exercise a row, plus the header counts. */
export function plannerColumn(doc: Pick<WorkoutDoc, 'blocks' | 'sections'>, units: UnitsLike): PlannerColumn {
  const sections = sectionRuns(doc.blocks, doc.sections).map((run, i) => ({
    key: `${run.section?.id ?? 'none'}-${i}`,
    name: run.section?.name ?? null,
    rows: run.blockIndexes.flatMap((bi) => {
      const b = doc.blocks[bi]!;
      const group = b.kind === 'straight' ? null : b.kind;
      if (isAmrap(b)) {
        // An AMRAP's sets × reps aren't edited here (1 set each, the reps per round): "AMRAP · 20 min · 5".
        return b.exercises.map((e) => {
          const reps = e.sets[0] ? amrapTargetReps(e.sets[0]) : null;
          return { ...plannerRow(e, b.id, group, units), prescription: `${amrapLabel(b)}${reps === null ? '' : ` · ${reps}`}`, load: null, repsEditable: false };
        });
      }
      return b.exercises.map((e) => plannerRow(e, b.id, group, units));
    }),
  }));
  const exercises = doc.blocks.reduce((n, b) => n + (b.kind === 'choice' ? Math.min(1, b.exercises.length) : b.exercises.length), 0);
  return { sections, exercises, sets: setRangeNumber(planSetRange(doc.blocks)) };
}

/** Library exercise ids that appear in more than one of the workouts (each workout counts once). */
export function repeatedExerciseIds(docs: ReadonlyArray<Pick<WorkoutDoc, 'blocks'>>): Set<string> {
  const seenIn = new Map<string, number>();
  for (const doc of docs) {
    const mine = new Set(doc.blocks.flatMap((b) => b.exercises.map((e) => e.exerciseId)));
    for (const id of mine) seenIn.set(id, (seenIn.get(id) ?? 0) + 1);
  }
  return new Set([...seenIn].filter(([, n]) => n > 1).map(([id]) => id));
}

/**
 * What the in-place editor starts with: the set count, the top set's reps ("8" or "8-10") and load in the coach's
 * unit ("85"); empty strings when it has none. `hasLoad` is false for a type without a weight.
 */
export function setsAndRepsOf(
  e: Pick<WorkoutExerciseDoc, 'sets' | 'trackingType'>,
  units: UnitsLike,
): { sets: number; reps: string; load: string; hasLoad: boolean } {
  const top = topSet(e.sets);
  const min = top?.targetRepsMin ?? top?.targetRepsMax ?? null;
  const max = top?.targetRepsMax ?? top?.targetRepsMin ?? null;
  const reps = min === null || max === null ? '' : min === max ? String(min) : `${min}-${max}`;
  const hasLoad = targetFieldsFor(e.trackingType).includes('weight');
  const kg = top?.targetWeightKg ?? null;
  const load = hasLoad && kg !== null ? String(kgToInput(kg, weightUnitOf(units))) : '';
  return { sets: nonDrop(e.sets).length, reps, load, hasLoad };
}

export type RepsInput = { min: number; max: number };

/** "8", "8-10" or "8–10" as a reps target (1-1000, min ≤ max); null when it isn't one. */
export function parseReps(text: string): RepsInput | null {
  // Split on the dash and trim each side: no backtracking regex over runs of spaces (CodeQL polynomial-redos).
  const parts = text.split(/[-–]/);
  if (parts.length > 2) return null;
  const nums = parts.map((p) => p.trim());
  if (!nums.every((n) => /^\d{1,4}$/.test(n))) return null;
  const min = Number(nums[0]);
  const max = nums.length === 1 ? min : Number(nums[1]);
  if (min < 1 || max > 1000 || min > max) return null;
  return { min, max };
}

/** A typed load in the coach's unit as kg: null for an empty box (no load), undefined when it isn't a weight. */
export function parseLoadKg(text: string, units: UnitsLike): number | null | undefined {
  const t = text.trim().replace(',', '.');
  if (t === '') return null;
  if (!/^\d{1,4}(\.\d{1,3})?$/.test(t)) return undefined;
  const kg = toKg(Number(t), weightUnitOf(units));
  return kg <= 1000 ? kg : undefined;
}

/** Why the in-place edit can't be applied, or null when it can. `load` is only checked when given. */
export function setsAndRepsError(sets: number, reps: string, load?: { text: string; units: UnitsLike }): string | null {
  if (!Number.isInteger(sets) || sets < 1 || sets > MAX_SETS) return `Sets must be 1 to ${MAX_SETS}.`;
  if (parseReps(reps) === null) return 'Reps must be a number like 8 or a range like 8-10.';
  if (load && parseLoadKg(load.text, load.units) === undefined) return 'Load must be a weight like 60 or 62.5.';
  return null;
}

function findExercise(doc: WorkoutDoc, blockId: string, workoutExerciseId: string) {
  const block = doc.blocks.find((b) => b.id === blockId);
  return { block, exercise: block?.exercises.find((e) => e.id === workoutExerciseId) };
}

/** The sets up to and including the `n`th non-drop set's drops. */
function firstRounds(sets: readonly WorkoutSetDoc[], n: number): WorkoutSetDoc[] {
  let seen = 0;
  const out: WorkoutSetDoc[] = [];
  for (const s of sets) {
    if (s.setType !== 'drop') seen += 1;
    if (seen > n) break;
    out.push(s);
  }
  return out;
}

/**
 * The Planner's in-place "sets × reps · load": the exercise gets `sets` sets (new ones copy its last set, as "+ Set"
 * does; extra ones go from the end, drops with their set) and every working set the reps and, when `load` is given
 * and the type has a weight, that load in the coach's unit (an empty box clears it). Warm-ups keep theirs. In a
 * superset the set count is the block's rounds, so every exercise in it follows (the counts match, #42), and only the
 * edited exercise gets the reps and load. Returns the same doc when the input isn't valid.
 */
export function setSetsAndReps(
  doc: WorkoutDoc,
  blockId: string,
  workoutExerciseId: string,
  input: { sets: number; reps: string; load?: string },
  makeId: () => string,
  units: UnitsLike = 'kg',
): WorkoutDoc {
  const reps = parseReps(input.reps);
  const loadCheck = input.load === undefined ? undefined : { text: input.load, units };
  if (setsAndRepsError(input.sets, input.reps, loadCheck) !== null || reps === null) return doc;
  const { block, exercise } = findExercise(doc, blockId, workoutExerciseId);
  if (!block || isAmrap(block) || !exercise || !targetFieldsFor(exercise.trackingType).includes('reps')) return doc;
  const kg = input.load !== undefined && targetFieldsFor(exercise.trackingType).includes('weight') ? parseLoadKg(input.load, units) : undefined;

  let next = doc;
  if (block.kind === 'superset') {
    const rounds = () => Math.max(...findExercise(next, blockId, workoutExerciseId).block!.exercises.map((e) => nonDrop(e.sets).length));
    for (let guard = 0; rounds() < input.sets && guard < MAX_SETS; guard += 1) next = addRound(next, blockId, makeId);
    for (let guard = 0; rounds() > input.sets && guard < MAX_SETS; guard += 1) {
      const after = removeRound(next, blockId);
      if (after === next) break;
      next = after;
    }
  } else {
    const count = () => nonDrop(findExercise(next, blockId, workoutExerciseId).exercise!.sets).length;
    for (let guard = 0; count() < input.sets && guard < MAX_SETS; guard += 1) {
      const after = addSet(next, blockId, workoutExerciseId, makeId);
      if (after === next) break;
      next = after;
    }
    if (count() > input.sets) {
      next = {
        ...next,
        blocks: next.blocks.map((b) =>
          b.id !== blockId
            ? b
            : { ...b, exercises: b.exercises.map((e) => (e.id === workoutExerciseId ? { ...e, sets: firstRounds(e.sets, input.sets) } : e)) },
        ),
      };
    }
  }

  const edited = findExercise(next, blockId, workoutExerciseId).exercise!;
  for (const s of edited.sets) {
    if (s.setType !== 'normal' || s.toFailure) continue;
    next = updateSet(next, blockId, workoutExerciseId, s.id, {
      targetRepsMin: reps.min,
      targetRepsMax: reps.max,
      ...(kg !== undefined ? { targetWeightKg: kg } : {}),
    });
  }
  return next;
}

const programTag = (programName: string) => programName.trim().slice(0, 60);
const escapeRe = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** " (Block 1)" or " (Block 1 2)" at the end of a name. */
const copySuffixRe = (programName: string) => new RegExp(` \\(${escapeRe(programTag(programName))}(?: \\d+)?\\)$`);

/** The workout's name without this program's copy suffixes, so a copy of a copy never reads "A (P) (P)". */
export function baseWorkoutName(name: string, programName: string): string {
  const re = copySuffixRe(programName);
  let base = name.trim();
  for (let i = 0; i < 5 && re.test(base); i += 1) base = base.replace(re, '').trimEnd();
  return base;
}

/**
 * "Upper A (Strength block)": the name of the copy "Only this program" saves, within the 100-character limit. `n` > 1
 * makes it unique when that name is taken by a workout that isn't this program's copy: "Upper A (Strength block 2)".
 */
export function programCopyName(name: string, programName: string, n = 1): string {
  const tag = programTag(programName);
  return copyName(baseWorkoutName(name, programName), 100, n > 1 ? ` (${tag} ${n})` : ` (${tag})`);
}

/** True when the name ends with this program's copy suffix (numbered or not). */
export function isProgramCopy(name: string, programName: string): boolean {
  return copySuffixRe(programName).test(name.trim());
}

/** A program week's seven days (1-7), each with its slots in order. */
export function programWeekDays<T extends { week: number; day: number; position: number }>(slots: readonly T[], week: number): T[][] {
  const days: T[][] = [[], [], [], [], [], [], []];
  for (const s of slots) if (s.week === week && s.day >= 1 && s.day <= 7) days[s.day - 1]!.push(s);
  return days.map((d) => d.sort((a, b) => a.position - b.position));
}
