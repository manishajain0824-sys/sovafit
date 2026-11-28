import { dropSetWeightKg } from '../progression/progression';
import type { Units } from '../units/units';
import { groupDropSets } from '../workouts/drop-sets';
import { targetFieldsFor } from '../workouts/targets';
import type { ResultSet } from './format';
import { liveExercises } from './flow';
import { addLogDrop, updateActual, type ActualPatch } from './ops';
import { resolveSetValues } from './prefill';
import type { LogBlockDoc, LogExerciseDoc, LogSetDoc, WorkoutLogDoc } from './schema';

/**
 * Drop sets added from the logger's "↓ Drop set" button (approved logger board, 2026-11-28), on the client's phone and
 * the coach's session logger alike. The drop goes after the last set ticked (and that set's earlier drops), at 75% of
 * the set just above it rounded down to the plate step (dropSetWeightKg: 5 lb / 2.5 kg), with the same reps. A ticked
 * drop can take another drop after it (cascading drops).
 */

/** Where a drop would go and what it starts with. */
export type DropPlan = {
  /** The working set the drop hangs from. */
  parentId: string;
  /** The set the new drop goes straight after: the parent, or its last drop. */
  afterId: string;
  /** Null when the set above has no weight to start from (the drop's weight box starts empty). */
  weightKg: number | null;
  reps: number | null;
};

const isWeighted = (ex: Pick<LogExerciseDoc, 'trackingType'>) => targetFieldsFor(ex.trackingType).includes('weight');

/**
 * The drop for this set: after the set's own drops, at 75% of the set above it (done, else as planned), the same reps
 * as the set above. A drop's set means its working set. Null when it can have none: the exercise has no weight, the set
 * is a warm-up, or 75% is under one plate step. An unknown weight still allows one, its weight empty.
 */
export function dropPlan(ex: LogExerciseDoc, setId: string, units: Units, lastSets: readonly ResultSet[]): DropPlan | null {
  if (!isWeighted(ex)) return null;
  let parentAt = ex.sets.findIndex((s) => s.id === setId);
  if (parentAt < 0) return null;
  while (parentAt > 0 && ex.sets[parentAt]!.setType === 'drop') parentAt -= 1;
  const parent = ex.sets[parentAt]!;
  if (parent.setType !== 'normal') return null;
  let aboveAt = parentAt;
  while (ex.sets[aboveAt + 1]?.setType === 'drop') aboveAt += 1;
  const above = ex.sets[aboveAt]!;
  const planned = resolveSetValues(ex, above.id, lastSets, units);
  const reps = targetFieldsFor(ex.trackingType).includes('reps') ? (above.actualReps ?? planned.reps) : null;
  const baseKg = above.actualWeightKg ?? planned.weightKg;
  if (baseKg === null || baseKg <= 0) return { parentId: parent.id, afterId: above.id, weightKg: null, reps };
  const weightKg = dropSetWeightKg(baseKg, units);
  return weightKg === null ? null : { parentId: parent.id, afterId: above.id, weightKg, reps };
}

/** Adds the drop dropPlan describes for this set, with its weight and reps typed in. Same doc when it can't. */
export function addDropSet(
  log: WorkoutLogDoc,
  logExerciseId: string,
  setId: string,
  dropId: string,
  units: Units,
  lastSets: readonly ResultSet[],
  nowIso: string,
): WorkoutLogDoc {
  const ex = log.blocks.flatMap((b) => b.exercises).find((e) => e.id === logExerciseId);
  const plan = ex ? dropPlan(ex, setId, units, lastSets) : null;
  if (!plan) return log;
  const added = addLogDrop(log, logExerciseId, plan.parentId, () => dropId, nowIso);
  if (added === log) return log;
  const patch: ActualPatch = {
    ...(plan.weightKg === null ? {} : { actualWeightKg: plan.weightKg }),
    ...(plan.reps === null ? {} : { actualReps: plan.reps }),
  };
  return Object.keys(patch).length === 0 ? added : updateActual(added, dropId, patch);
}

/** The time a set was ticked, for "last ticked": unparseable times count as earliest. */
const tickedAt = (s: LogSetDoc) => {
  const t = s.completedAt === null ? NaN : Date.parse(s.completedAt);
  return Number.isNaN(t) ? -Infinity : t;
};

/**
 * The working set or drop ticked most recently (a tie, as after Mark all, goes to the later set), or null. Warm-ups
 * never count: a drop never follows a warm-up.
 */
export function lastTickedSetId(ex: Pick<LogExerciseDoc, 'sets'>): string | null {
  let best: LogSetDoc | null = null;
  for (const s of ex.sets) {
    if (s.setType === 'warmup' || s.completedAt === null) continue;
    if (best === null || tickedAt(s) >= tickedAt(best)) best = s;
  }
  return best?.id ?? null;
}

/** Why "↓ Drop set" can't add a drop now. */
export type DropBlocked = 'not_weighted' | 'none_ticked' | 'too_light';

/** "↓ Drop set" on a single exercise: ready (with where it goes) or disabled with a reason. */
export type DropButtonState =
  | { kind: 'ready'; setId: string; plan: DropPlan; /** "set 2", or "set 2's drop set" when it goes after a drop. */ after: string }
  | { kind: 'blocked'; reason: DropBlocked };

/** The working set's number among the exercise's working sets (warm-ups and drops not counted). */
function workingNumber(ex: Pick<LogExerciseDoc, 'sets'>, setId: string): number {
  const at = ex.sets.findIndex((s) => s.id === setId);
  return ex.sets.slice(0, at + 1).filter((s) => s.setType === 'normal').length;
}

export function dropButtonState(ex: LogExerciseDoc, units: Units, lastSets: readonly ResultSet[]): DropButtonState {
  if (!isWeighted(ex)) return { kind: 'blocked', reason: 'not_weighted' };
  const setId = lastTickedSetId(ex);
  if (setId === null) return { kind: 'blocked', reason: 'none_ticked' };
  const plan = dropPlan(ex, setId, units, lastSets);
  if (!plan) return { kind: 'blocked', reason: 'too_light' };
  const n = workingNumber(ex, plan.parentId);
  return { kind: 'ready', setId, plan, after: plan.afterId === plan.parentId ? `set ${n}` : `set ${n}'s drop set` };
}

/** The line under "↓ Drop set" on a single exercise: where the drop goes, or why it can't. */
export function dropHint(state: DropButtonState): string {
  if (state.kind === 'ready') return `Drop set goes after ${state.after}, the last set you ticked.`;
  switch (state.reason) {
    case 'not_weighted':
      return 'Drop sets need a weight. This exercise has none.';
    case 'none_ticked':
      return 'Tick a set first: the drop goes after it.';
    case 'too_light':
      return 'This set is too light to drop from.';
  }
}

/** One exercise in the superset drop picker ("Drop set for which exercise?"). */
export type SupersetDropChoice = {
  logExerciseId: string;
  exerciseName: string;
  /** 1-based place in the superset (its colour number). */
  number: number;
  /** The working set the drop follows, when this exercise can take one. */
  setId: string | null;
  plan: DropPlan | null;
  /** Why it is greyed out, or null when it can take a drop. */
  reason: string | null;
};

export type SupersetDropState =
  | {
      kind: 'ready';
      /** The round the drop goes after: the round of the set ticked last (1-based, in the block's rounds). */
      round: number;
      /** That round's name in the grid: its working-round number ("round 2"). */
      roundLabel: string;
      choices: SupersetDropChoice[];
      /** "All exercises · one drop each": only when every exercise can take a drop in that round. */
      all: boolean;
    }
  | { kind: 'blocked'; reason: DropBlocked };

/**
 * "↓ Drop set" in a superset. The drop goes after the round of the set ticked last (or `forRound`, a row's "Add drop
 * set after this"). Only exercises whose set in that round is ticked can take one; the others are greyed with their
 * reason. "All exercises" only when all can.
 */
export function supersetDropState(
  block: LogBlockDoc,
  units: Units,
  lastSetsOf: (exerciseId: string) => readonly ResultSet[],
  forRound?: number,
): SupersetDropState {
  const live = liveExercises(block);
  if (!live.some(({ exercise }) => isWeighted(exercise))) return { kind: 'blocked', reason: 'not_weighted' };
  // The set ticked last in the whole block, and its round (group index) in its exercise.
  let last: { at: number; round: number; exercise: LogExerciseDoc } | null = null;
  for (const { exercise } of live) {
    groupDropSets(exercise.sets).forEach((g, gi) => {
      if (g.set.setType !== 'normal') return;
      for (const s of [g.set, ...g.drops]) {
        if (s.completedAt === null) continue;
        if (last === null || tickedAt(s) >= last.at) last = { at: tickedAt(s), round: gi + 1, exercise };
      }
    });
  }
  if (forRound !== undefined) {
    const owner = live.find(({ exercise }) => groupDropSets(exercise.sets)[forRound - 1]);
    if (!owner) return { kind: 'blocked', reason: 'none_ticked' };
    last = { at: 0, round: forRound, exercise: owner.exercise };
  }
  if (last === null) return { kind: 'blocked', reason: 'none_ticked' };
  const { round, exercise: lastEx } = last as { at: number; round: number; exercise: LogExerciseDoc };
  const lastGroups = groupDropSets(lastEx.sets);
  const roundLabel = `round ${lastGroups.slice(0, round).filter((g) => g.set.setType === 'normal').length}`;
  const choices = live.map(({ exercise, exerciseIndex }): SupersetDropChoice => {
    const base = { logExerciseId: exercise.id, exerciseName: exercise.exerciseName, number: exerciseIndex + 1 };
    const g = groupDropSets(exercise.sets)[round - 1];
    if (!isWeighted(exercise)) return { ...base, setId: null, plan: null, reason: 'no weight to drop' };
    if (!g || g.set.setType !== 'normal') return { ...base, setId: null, plan: null, reason: `no ${roundLabel} set` };
    if (g.set.completedAt === null) return { ...base, setId: null, plan: null, reason: `tick its ${roundLabel} set first` };
    const plan = dropPlan(exercise, g.set.id, units, lastSetsOf(exercise.exerciseId));
    if (!plan) return { ...base, setId: null, plan: null, reason: 'too light to drop' };
    return { ...base, setId: g.set.id, plan, reason: null };
  });
  if (!choices.some((c) => c.reason === null)) {
    // Nothing can take a drop in that round: nothing ticked there yet, or every set too light.
    return { kind: 'blocked', reason: choices.some((c) => c.reason?.startsWith('tick')) ? 'none_ticked' : 'too_light' };
  }
  return { kind: 'ready', round, roundLabel, choices, all: choices.length > 1 && choices.every((c) => c.reason === null) };
}

/** The line under "↓ Drop set" in a superset. */
export function supersetDropHint(state: SupersetDropState): string {
  if (state.kind === 'ready') return `Drop set goes after ${state.roundLabel}, the last round you ticked.`;
  switch (state.reason) {
    case 'not_weighted':
      return 'Drop sets need a weight. These exercises have none.';
    case 'none_ticked':
      return 'Tick a set first: the drop goes after it.';
    case 'too_light':
      return 'These sets are too light to drop from.';
  }
}
