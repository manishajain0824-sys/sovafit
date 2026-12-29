import { isAmrap } from './amrap';
import { dropSetWeightKg } from '../progression/progression';
import type { Units } from '../units/units';
import { groupDropSets } from '../workouts/drop-sets';
import { targetFieldsFor } from '../workouts/targets';
import type { ResultSet } from './format';
import { liveExercises } from './flow';
import { addLogDrop, updateActual, type ActualPatch } from './ops';
import { resolveSetValues } from './prefill';
import type { LogBlockDoc, LogExerciseDoc, LogSetDoc, WorkoutLogDoc } from './schema';
import { noCarryWeightSetIds } from './swap-weight';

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
  /** Null when the set above has no weight to start from, or one that isn't this exercise's own (noCarryWeightSetIds): the drop's weight box starts empty. */
  weightKg: number | null;
  reps: number | null;
};

const isWeighted = (ex: Pick<LogExerciseDoc, 'trackingType'>) => targetFieldsFor(ex.trackingType).includes('weight');

/**
 * The drop for this set: after the set's own drops, at 75% of the set above it (done, else as planned), the same reps
 * as the set above. A drop's set means its working set. Null when it can have none: the exercise has no weight, the set
 * is a warm-up, the set above weighs 0 (bodyweight: nothing to drop), or 75% is under one plate step. An unknown weight
 * (nothing typed or planned) still allows one, its weight empty.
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
  if (baseKg === null) return { parentId: parent.id, afterId: above.id, weightKg: null, reps };
  if (baseKg <= 0) return null;
  // A weight a swap converted, or lifted on another exercise before it, is not a number to drop from: the drop starts empty.
  if (noCarryWeightSetIds(ex).has(above.id)) return { parentId: parent.id, afterId: above.id, weightKg: null, reps };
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
export type DropBlocked = 'not_weighted' | 'none_ticked' | 'no_working_set' | 'too_light';

/** "↓ Drop set" on a single exercise: ready (with where it goes) or disabled with a reason. */
export type DropButtonState =
  | {
      kind: 'ready';
      setId: string;
      plan: DropPlan;
      /** "set 3"; "set 3's drop set" when the last set already has a drop. */
      after: string;
    }
  /** `zeroWeight`: 'not_weighted' because the set weighs 0, though the exercise tracks weight. */
  | { kind: 'blocked'; reason: DropBlocked; zeroWeight?: true };

/** The weight of the set a drop would start from (done, else planned), or null when nothing is known. */
function dropBaseKg(ex: LogExerciseDoc, setId: string, units: Units, lastSets: readonly ResultSet[]): number | null {
  let at = ex.sets.findIndex((s) => s.id === setId);
  if (at < 0) return null;
  while (at > 0 && ex.sets[at]!.setType === 'drop') at -= 1;
  while (ex.sets[at + 1]?.setType === 'drop') at += 1;
  const above = ex.sets[at]!;
  return above.actualWeightKg ?? resolveSetValues(ex, above.id, lastSets, units).weightKg;
}

/** The working set's number among the exercise's working sets (warm-ups and drops not counted). */
function workingNumber(ex: Pick<LogExerciseDoc, 'sets'>, setId: string): number {
  const at = ex.sets.findIndex((s) => s.id === setId);
  return ex.sets.slice(0, at + 1).filter((s) => s.setType === 'normal').length;
}

/** The exercise's last working set (warm-ups and drops aren't), or null. */
function lastWorkingSetId(ex: Pick<LogExerciseDoc, 'sets'>): string | null {
  return [...ex.sets].reverse().find((s) => s.setType === 'normal')?.id ?? null;
}

/**
 * "↓ Drop set" on one exercise (owner's decision, 30 Nov: option 2): the drop always goes after the exercise's LAST
 * working set (and its drops), ticked or not. A set row's "Add drop set" still goes after that row's set (dropPlan).
 */
export function dropButtonState(ex: LogExerciseDoc, units: Units, lastSets: readonly ResultSet[]): DropButtonState {
  if (!isWeighted(ex)) return { kind: 'blocked', reason: 'not_weighted' };
  const setId = lastWorkingSetId(ex);
  if (setId === null) return { kind: 'blocked', reason: 'no_working_set' };
  const plan = dropPlan(ex, setId, units, lastSets);
  if (!plan) {
    const base = dropBaseKg(ex, setId, units, lastSets);
    return base !== null && base <= 0 ? { kind: 'blocked', reason: 'not_weighted', zeroWeight: true } : { kind: 'blocked', reason: 'too_light' };
  }
  const n = workingNumber(ex, plan.parentId);
  const after = plan.afterId === plan.parentId ? `set ${n}` : `set ${n}'s drop set`;
  return { kind: 'ready', setId, plan, after };
}

/** The line under "↓ Drop set" on a single exercise: where the drop goes, or why it can't. */
export function dropHint(state: DropButtonState): string {
  if (state.kind === 'ready') return `Drop set goes after ${state.after}, your last set.`;
  switch (state.reason) {
    case 'not_weighted':
      return state.zeroWeight ? 'Drop sets need a weight. This set has none (0).' : 'Drop sets need a weight. This exercise has none.';
    case 'none_ticked':
      return 'Tick a set first: the drop goes after it.';
    case 'no_working_set':
      return 'Add a set first: the drop goes after your last set.';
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
      /** The round the drop goes after (1-based working round: each exercise's n-th working set; warm-ups aren't rounds). */
      round: number;
      /** That round's name in the grid: its working-round number ("round 2"). */
      roundLabel: string;
      choices: SupersetDropChoice[];
      /** "All exercises · one drop each": only when every exercise can take a drop in that round. */
      all: boolean;
    }
  | { kind: 'blocked'; reason: DropBlocked };

/**
 * "↓ Drop set" in a superset (owner's decision, 30 Nov: option 2): the drop goes after the LAST round, ticked or not;
 * every exercise with a set (and a weight) in it can take one. With `forRound` (a row's "Add drop set after this"),
 * that round, ticked or not, as a set row's "Add drop set" on the phone (review of #98). The others are greyed with
 * their reason. "All exercises" only when all can.
 */
export function supersetDropState(
  block: LogBlockDoc,
  units: Units,
  /** Last time's sets for an exercise; also given the log exercise's id (the same exercise can be in twice). */
  lastSetsOf: (exerciseId: string, logExerciseId: string) => readonly ResultSet[],
  forRound?: number,
): SupersetDropState {
  const live = liveExercises(block);
  // An AMRAP has no weight and no drop sets (its sets are round totals).
  if (isAmrap(block) || !live.some(({ exercise }) => isWeighted(exercise))) return { kind: 'blocked', reason: 'not_weighted' };
  // Rounds line up by working set: each exercise's n-th working set (with its drops) is round n; warm-ups aren't rounds.
  const rounds = live.map(({ exercise }) => workingGroups(exercise.sets));
  const lastRound = Math.max(0, ...rounds.map((groups) => groups.length));
  const round: number | null = forRound ?? (lastRound > 0 ? lastRound : null);
  if (round === null || !rounds.some((groups) => groups[round - 1])) {
    // No working set at all (only warm-ups), or a round with no set in it.
    return { kind: 'blocked', reason: 'no_working_set' };
  }
  const r = round;
  const roundLabel = `round ${r}`;
  const choices = live.map(({ exercise, exerciseIndex }, li): SupersetDropChoice => {
    const base = { logExerciseId: exercise.id, exerciseName: exercise.exerciseName, number: exerciseIndex + 1 };
    const g = rounds[li]![r - 1];
    if (!isWeighted(exercise)) return { ...base, setId: null, plan: null, reason: 'no weight to drop' };
    if (!g) return { ...base, setId: null, plan: null, reason: `no ${roundLabel} set` };
    const lastSets = lastSetsOf(exercise.exerciseId, exercise.id);
    const plan = dropPlan(exercise, g.set.id, units, lastSets);
    if (!plan) {
      const zero = (dropBaseKg(exercise, g.set.id, units, lastSets) ?? 1) <= 0;
      return { ...base, setId: null, plan: null, reason: zero ? 'no weight to drop' : 'too light to drop' };
    }
    return { ...base, setId: g.set.id, plan, reason: null };
  });
  if (!choices.some((c) => c.reason === null)) {
    // Nothing can take a drop in that round: no weight, or every set too light.
    return { kind: 'blocked', reason: choices.every((c) => c.reason === 'no weight to drop') ? 'not_weighted' : 'too_light' };
  }
  return { kind: 'ready', round: r, roundLabel, choices, all: choices.length > 1 && choices.every((c) => c.reason === null) };
}

/** An exercise's working sets, each with its drops, in order: round n is the n-th. */
export function workingGroups<T extends LogSetDoc>(sets: readonly T[]): Array<{ set: T; drops: T[] }> {
  return groupDropSets(sets).filter((g) => g.set.setType === 'normal');
}

/** The line under "↓ Drop set" in a superset. */
export function supersetDropHint(state: SupersetDropState): string {
  if (state.kind === 'ready') {
    return `Drop set goes after ${state.roundLabel}, the last round.`;
  }
  switch (state.reason) {
    case 'not_weighted':
      return 'Drop sets need a weight. These exercises have none.';
    case 'none_ticked':
      return 'Tick a set first: the drop goes after it.';
    case 'no_working_set':
      return 'Add a set first: the drop goes after your last set.';
    case 'too_light':
      return 'These sets are too light to drop from.';
  }
}
