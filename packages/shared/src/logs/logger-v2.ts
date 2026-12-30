// Rules for the new client logger (Luis's direction, owner-approved mock-up 30 Nov 2026), shipped behind a switch.
// Pure functions on the existing log doc: no new fields, no schema change. Bodyweight added weight lives in the
// sets' existing actualWeightKg ("+25" = bodyweight + 25 lb).
import { loadStyleOf } from '../awards/load-style';
import { toTrackingType } from '../exercises/tracking';
import { dropSetWeightKg } from '../progression/progression';
import { formatTotalWeight, formatWeight, type Units } from '../units/units';
import { logSetCount } from '../workouts/set-count';
import { targetFieldsFor } from '../workouts/targets';
import { isAmrap } from './amrap';
import { addDropSet, dropPlan, lastTickedSetId } from './drops';
import { blockRoundCount, blockSteps, cursorStep, liveExercises, needsPick, supersetRoundSets, type Step } from './flow';
import type { ResultSet } from './format';
import { addLogDrop, updateActual, type ActualPatch } from './ops';
import { noCarryWeightSetIds } from './swap-weight';
import { resolveSetValues, resolveWeightKg, type SetValues } from './prefill';
import type { LogBlockDoc, LogExerciseDoc, LogSetDoc, WorkoutLogDoc } from './schema';
import { countsTowardVolume, isBodyweightLoad, setLiftedKg } from './volume';

export { isBodyweightLoad };

// ---------------------------------------------------------------------------------------------------------------
// Bodyweight: an optional "+LB" column

type Named = Pick<LogExerciseDoc, 'trackingType' | 'exerciseName'> & Pick<Partial<LogExerciseDoc>, 'weightPerSide'>;

/**
 * The added weight as the "+LB" box shows it: "" for none (the box then shows a faint "BW"), "+25" for 25 lb on top
 * of the body. 0 reads as none.
 */
export function addedWeightBox(kg: number | null, units: Units): string {
  if (kg === null || !(kg > 0)) return '';
  return `+${formatWeight(kg, units).replace(/ (kg|lb)$/, '')}`;
}

/** "BW" or "BW +25": the load of a bodyweight set in words (history, Last time). */
export function formatBodyweightLoad(kg: number | null, units: Units): string {
  const box = addedWeightBox(kg, units);
  return box === '' ? 'BW' : `BW ${box}`;
}

/** "BW × 12", "BW +25 × 8"; "BW +25" without reps; null when nothing was logged. */
export function formatBodyweightSet(set: Pick<ResultSet, 'actualWeightKg' | 'actualReps'>, units: Units): string | null {
  const added = set.actualWeightKg !== null && set.actualWeightKg > 0;
  if (set.actualReps === null) return added ? formatBodyweightLoad(set.actualWeightKg, units) : null;
  return `${formatBodyweightLoad(set.actualWeightKg, units)} × ${set.actualReps}`;
}

/** Any set of the exercise carries added weight (above 0). */
export const hasAddedWeight = (ex: Pick<LogExerciseDoc, 'sets'>): boolean => ex.sets.some((s) => s.actualWeightKg !== null && s.actualWeightKg > 0);

/**
 * What ✓ saves on the new logger: the shared pre-fill, plus a bodyweight exercise's added weight, pre-filled the way
 * weights are (the client's own, carried forward, the plan's, then last time's; 0 reads as none). For every other
 * exercise it is exactly resolveSetValues.
 */
export function loggerSetValues(ex: LogExerciseDoc, setId: string, lastTime: readonly ResultSet[], units?: Units): SetValues {
  const v = resolveSetValues(ex, setId, lastTime, units);
  if (v.weightKg !== null || !isBodyweightLoad(ex)) return v;
  const w = resolveWeightKg(ex, setId, lastTime, units);
  return { ...v, weightKg: w !== null && w > 0 ? w : null };
}

/**
 * After a bulk tick (Mark all, Tick all) on the new logger: each of these sets of a bodyweight exercise that was saved
 * without its added weight takes its pre-fill (loggerSetValues), in set order, so it matches what the box showed.
 */
export function fillAddedWeights(
  log: WorkoutLogDoc,
  setIds: readonly string[],
  lastFor: (ex: LogExerciseDoc) => readonly ResultSet[],
  units: Units,
): WorkoutLogDoc {
  const wanted = new Set(setIds);
  let out = log;
  for (const block of log.blocks) {
    for (const ex of block.exercises) {
      if (!isBodyweightLoad(ex) || toTrackingType(ex.trackingType) !== 'reps') continue;
      for (const set of ex.sets) {
        if (!wanted.has(set.id) || set.actualWeightKg !== null) continue;
        const now = out.blocks.flatMap((b) => b.exercises).find((e) => e.id === ex.id);
        if (!now) continue;
        const w = loggerSetValues(now, set.id, lastFor(now), units).weightKg;
        if (w !== null) out = updateActual(out, set.id, { actualWeightKg: w });
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Drop sets: shown only when one can be added

/** Index of the set a drop for `setId` goes straight after (the working set's last drop, or the set itself). */
function chainEnd(ex: LogExerciseDoc, setId: string): { parent: LogSetDoc; above: LogSetDoc } | null {
  let at = ex.sets.findIndex((s) => s.id === setId);
  if (at < 0) return null;
  while (at > 0 && ex.sets[at]!.setType === 'drop') at -= 1;
  const parent = ex.sets[at]!;
  if (parent.setType !== 'normal') return null;
  while (ex.sets[at + 1]?.setType === 'drop') at += 1;
  return { parent, above: ex.sets[at]! };
}

/**
 * A drop on a bodyweight exercise: 75% of the added weight above it on the plate grid, down to bodyweight alone when
 * that is under one plate (a drop from +10 lb to BW); the same reps. Null when the exercise has no added weight at
 * all (nothing to drop from), or the set is a warm-up.
 */
export function bodyweightDropPlan(
  ex: LogExerciseDoc,
  setId: string,
  units: Units,
): { parentId: string; afterId: string; weightKg: number | null; reps: number | null } | null {
  if (!hasAddedWeight(ex)) return null;
  const chain = chainEnd(ex, setId);
  if (!chain) return null;
  // A weight a swap converted, or lifted on another exercise before it, is not a number to drop from (as dropPlan).
  const base = noCarryWeightSetIds(ex).has(chain.above.id) ? null : chain.above.actualWeightKg;
  const weightKg = base !== null && base > 0 ? dropSetWeightKg(base, units) : null;
  const reps = chain.above.actualReps ?? resolveSetValues(ex, chain.above.id, [], units).reps;
  return { parentId: chain.parent.id, afterId: chain.above.id, weightKg, reps };
}

/** The exercise's last working set (warm-ups and drops aren't), or null. */
const lastWorkingSetId = (ex: Pick<LogExerciseDoc, 'sets'>): string | null => [...ex.sets].reverse().find((s) => s.setType === 'normal')?.id ?? null;

/**
 * A superset step's drop: under its round set, unless the set last ticked while on this step (`tickedHere`, kept in
 * memory per step) is a later, still-ticked set of the exercise. Production bug, 3 Dec: all sets logged on "Round 1",
 * then "↓ Drop set" after set 3 went under set 1. Not the persisted last tick: rounds ticked on their own steps, then
 * Prev to Round 1 for a forgotten drop, must still drop under set 1 (review of #180).
 */
function roundDropFrom(ex: Pick<LogExerciseDoc, 'sets'>, roundSetId: string, tickedHere: string | null): string {
  const at = (id: string) => ex.sets.findIndex((s) => s.id === id);
  const here = tickedHere === null ? undefined : ex.sets.find((s) => s.id === tickedHere);
  return here && here.setType !== 'warmup' && here.completedAt !== null && at(here.id) > at(roundSetId) ? here.id : roundSetId;
}

/**
 * "↓ Drop set" on the new logger: shown only when it can add one, never greyed out (owner, 30 Nov: a disabled button
 * looked broken). The drop goes directly under the set it drops from (Luis, 1 Dec): `from` when given (a superset
 * step's round set, or a later set ticked on that step: roundDropFrom with `tickedHere`; null for a superset step with
 * no working set, which hides the button rather than dropping into another round), else the set ticked last, else the
 * exercise's last working set; never simply at the end (sets 1 2 3 with set 1 ticked: 1, 1↓, 2, 3). A bodyweight
 * exercise shows it only once some set of the exercise has added weight (hasAddedWeight).
 */
export function loggerDropButton(
  ex: LogExerciseDoc,
  units: Units,
  lastSets: readonly ResultSet[],
  from?: string | null,
  tickedHere: string | null = null,
): { show: true; afterSetId: string } | { show: false } {
  if (from === null) return { show: false };
  const target = from === undefined ? (lastTickedSetId(ex) ?? lastWorkingSetId(ex)) : roundDropFrom(ex, from, tickedHere);
  if (target === null) return { show: false };
  const ok = isBodyweightLoad(ex) ? bodyweightDropPlan(ex, target, units) !== null : dropPlan(ex, target, units, lastSets) !== null;
  return ok ? { show: true, afterSetId: target } : { show: false };
}

/** A set row's "Add drop set" (its ··· menu): the same rules, for that row's set. */
export function loggerRowCanDrop(ex: LogExerciseDoc, setId: string, units: Units, lastSets: readonly ResultSet[]): boolean {
  if (isBodyweightLoad(ex)) return bodyweightDropPlan(ex, setId, units) !== null;
  return dropPlan(ex, setId, units, lastSets) !== null;
}

/** Adds the drop for `setId` (after its chain), numbers typed in. The same doc when none can be added. */
export function addLoggerDrop(
  log: WorkoutLogDoc,
  logExerciseId: string,
  setId: string,
  dropId: string,
  units: Units,
  lastSets: readonly ResultSet[],
  nowIso: string,
): WorkoutLogDoc {
  const ex = log.blocks.flatMap((b) => b.exercises).find((e) => e.id === logExerciseId);
  if (!ex) return log;
  if (!isBodyweightLoad(ex)) return addDropSet(log, logExerciseId, setId, dropId, units, lastSets, nowIso);
  const plan = bodyweightDropPlan(ex, setId, units);
  if (!plan) return log;
  const added = addLogDrop(log, logExerciseId, plan.parentId, () => dropId, nowIso);
  if (added === log) return log;
  const patch: ActualPatch = {
    ...(plan.weightKg === null ? {} : { actualWeightKg: plan.weightKg }),
    ...(plan.reps === null ? {} : { actualReps: plan.reps }),
  };
  return Object.keys(patch).length === 0 ? added : updateActual(added, dropId, patch);
}

// ---------------------------------------------------------------------------------------------------------------
// Progress: one count for the whole workout

/**
 * "7 of 21 sets": every tickable set of the workout (a pick-one group not yet picked counts its smallest option).
 * An AMRAP is no set (set-count.ts): an AMRAP-only workout has total 0 and an empty label.
 */
export function workoutSetProgress(log: WorkoutLogDoc): { done: number; total: number; fraction: number; label: string } {
  const counts = logSetCount(log);
  const done = counts.done;
  const total = counts.total.min;
  return { done, total, fraction: total === 0 ? 0 : done / total, label: total === 0 ? '' : `${done} of ${total} ${total === 1 ? 'set' : 'sets'}` };
}

// ---------------------------------------------------------------------------------------------------------------
// Steps: the one fixed path through the workout (approved mock-up v16, 1 Dec 2026)
//
// Every page is one step, except a superset: one step per exercise per round, in the superset's fixed order (1 → 2
// (→ 3), then round 2 from 1 again), never 1 → 2 → 1. The path comes from the plan's sets alone, never from what is
// ticked, so Next and Prev always reach every step and the end: v2's first navigation looped a superset back to its
// exercise 1 while a round was unticked, which left the owner unable to reach the next exercise (rolled back 30 Nov).

/** One step: an exercise of a page and, in a superset, the round (1 elsewhere). */
export type Stop = { blockIndex: number; exerciseIndex: number; round: number };

/** A side card of a superset (the step before or after, in the same superset). */
export type SideCard = Stop & {
  name: string;
  /** Its place in the superset (1, 2, 3: its colour number). */
  number: number;
  /** Its sets of that round are all ticked (the card's small ✓). */
  done: boolean;
};

/** The set indexes of each round of each exercise of a superset, by exercise index. */
function roundGroups(block: LogBlockDoc): Map<number, number[][]> {
  const out = new Map<number, number[][]>(liveExercises(block).map(({ exerciseIndex }) => [exerciseIndex, []]));
  for (const r of supersetRoundSets(block)) for (const e of r.entries) out.get(e.exerciseIndex)?.push(e.setIndexes);
  return out;
}

/** A superset laid out round by round. An AMRAP is a superset to old apps, but ONE stop here: its rounds are taps. */
const byRounds = (block: LogBlockDoc | undefined): boolean => block?.kind === 'superset' && !isAmrap(block);

/** A superset's steps one per exercise per round, before same-exercise runs are merged (see stopsOf). */
function rawStopsOf(log: WorkoutLogDoc, blockIndex: number): Stop[] {
  const block = log.blocks[blockIndex];
  if (!block) return [];
  if (block.kind === 'choice') return [{ blockIndex, exerciseIndex: liveExercises(block)[0]?.exerciseIndex ?? 0, round: 1 }];
  if (!byRounds(block)) return [{ blockIndex, exerciseIndex: 0, round: 1 }];
  const groups = roundGroups(block);
  const rounds = Math.max(1, ...[...groups.values()].map((g) => g.length));
  const out: Stop[] = [];
  for (let round = 1; round <= rounds; round += 1) {
    for (const [exerciseIndex, g] of groups) {
      // An exercise with fewer rounds sits the later ones out; one with no sets at all still gets round 1, so it can
      // be reached (to add a set or swap it).
      if (g.length >= round || (round === 1 && g.length === 0)) out.push({ blockIndex, exerciseIndex, round });
    }
  }
  return out;
}

/**
 * The steps one page holds, in order. A superset's uneven sets leave the longer exercise alone in its last rounds; two
 * or more steps in a row of the same exercise are ONE screen (owner, 22 Dec 2026: "show it once"), keyed by the first
 * of those rounds. Its sets are all of those rounds' sets; see stopSetIndexes.
 */
function stopsOf(log: WorkoutLogDoc, blockIndex: number): Stop[] {
  const raw = rawStopsOf(log, blockIndex);
  return raw.filter((s, i) => {
    const before = raw[i - 1];
    return !(before && before.exerciseIndex === s.exerciseIndex);
  });
}

/** The rounds one screen holds: its own round, plus the rounds after it that are the same exercise alone. */
function runRounds(log: WorkoutLogDoc, at: Stop): number[] {
  const raw = rawStopsOf(log, at.blockIndex);
  const i = raw.findIndex((s) => sameStop(s, at));
  if (i < 0) return [at.round];
  const out = [at.round];
  for (let j = i + 1; j < raw.length && raw[j]!.exerciseIndex === at.exerciseIndex; j += 1) out.push(raw[j]!.round);
  return out;
}

/** The screen that holds a round of an exercise (its own step, or the run it was merged into). */
function screenOfRound(log: WorkoutLogDoc, blockIndex: number, exerciseIndex: number, round: number): Stop {
  const mine = stopsOf(log, blockIndex).filter((s) => s.exerciseIndex === exerciseIndex && s.round <= round);
  return mine[mine.length - 1] ?? { blockIndex, exerciseIndex, round };
}

/** Every step of the workout, page by page (`blockOrder`: the pages' blocks in the order the logger shows them). */
export function loggerStops(log: WorkoutLogDoc, blockOrder: readonly number[]): Stop[] {
  return blockOrder.flatMap((bi) => stopsOf(log, bi));
}

export const sameStop = (a: Stop, b: Stop): boolean => a.blockIndex === b.blockIndex && a.exerciseIndex === b.exerciseIndex && a.round === b.round;

/** A short key for a step (React keys, timers). */
export const stopKey = (s: Stop): string => `${s.blockIndex}:${s.exerciseIndex}:${s.round}`;

/**
 * A step as this log has it now: the same step if it is still there; else the same exercise's last round up to it (a
 * set was deleted); else that page's last step up to that round; else the page's first step; else the workout's first.
 */
export function settleStop(log: WorkoutLogDoc, blockOrder: readonly number[], at: Stop): Stop | null {
  const all = loggerStops(log, blockOrder);
  const exact = all.find((s) => sameStop(s, at));
  if (exact) return exact;
  const page = all.filter((s) => s.blockIndex === at.blockIndex);
  const before = page.filter((s) => s.round <= at.round);
  const sameExercise = before.filter((s) => s.exerciseIndex === at.exerciseIndex);
  return sameExercise[sameExercise.length - 1] ?? before[before.length - 1] ?? page[0] ?? all[0] ?? null;
}

/** The step holding a set (its round in a superset); null when the set is on none of these pages. */
function stopOfSet(log: WorkoutLogDoc, blockOrder: readonly number[], setId: string): Stop | null {
  for (const blockIndex of blockOrder) {
    const block = log.blocks[blockIndex];
    const exerciseIndex = block?.exercises.findIndex((e) => e.sets.some((x) => x.id === setId)) ?? -1;
    if (!block || exerciseIndex < 0) continue;
    if (isAmrap(block)) return stopsOf(log, blockIndex)[0] ?? null;
    if (block.kind !== 'superset') return stopsOf(log, blockIndex).find((s) => s.exerciseIndex === exerciseIndex) ?? null;
    const setIndex = block.exercises[exerciseIndex]!.sets.findIndex((x) => x.id === setId);
    const g = roundGroups(block).get(exerciseIndex) ?? [];
    const r = g.findIndex((idx) => idx.includes(setIndex));
    return r < 0 ? null : screenOfRound(log, blockIndex, exerciseIndex, r + 1);
  }
  return null;
}

/** The next exercise of a superset with a set or drop left, after `exerciseIndex` and wrapping round; itself last. */
function nextExerciseLeft(block: LogBlockDoc, exerciseIndex: number): number | null {
  const live = liveExercises(block);
  const here = live.findIndex((e) => e.exerciseIndex === exerciseIndex);
  const from = [...live.slice(here + 1), ...live.slice(0, here + 1)];
  return from.find(({ exercise }) => exercise.sets.some((s) => s.completedAt === null))?.exerciseIndex ?? null;
}

/**
 * The partner whose turn it is after a tick, although this exercise's screen still has sets left (29 Dec 2026):
 * - the ticked set's round (with its drops) is done and the next exercise with sets left still owes that same round: a
 *   screen holding several rounds (uneven sets) doesn't keep it waiting. A partner further behind than that: as before,
 *   the screen is finished first;
 * - a warm-up only one side of a pair has: once they are all ticked, the partner's set 1 goes before this one's.
 * null: carry on here.
 */
function partnerTurn(block: LogBlockDoc, exerciseIndex: number, setIndex: number): number | null {
  const left = nextExerciseLeft(block, exerciseIndex);
  if (left === null || left === exerciseIndex) return null;
  const groups = roundGroups(block);
  const sets = block.exercises[exerciseIndex]!.sets;
  const theirs = block.exercises[left]!.sets;
  const round = (groups.get(exerciseIndex) ?? []).findIndex((g) => g.includes(setIndex));
  const theirRound = (groups.get(left) ?? []).findIndex((g) => g.some((i) => theirs[i]!.completedAt === null));
  if (round < 0 || theirRound !== round) return null;
  if (groups.get(exerciseIndex)![round]!.every((i) => sets[i]!.completedAt !== null)) return left;
  const onlyMine = liveExercises(block).length === 2 && !theirs.some((s) => s.setType === 'warmup');
  const warmupsDone = sets.every((s) => s.setType !== 'warmup' || s.completedAt !== null);
  return onlyMine && sets[setIndex]!.setType === 'warmup' && warmupsDone ? left : null;
}

/**
 * The set to do now in a block, by the same rule as the move after a tick (advanceAfterTick; MJ, 24 Dec 2026), for the
 * places that only have the log: reopening a superset, the lock-screen card and its "Round 2 of 3". From the newest
 * tick (a tie, Mark all, goes to the later step): what is left on its screen (unless it is the partner's turn:
 * partnerTurn), else the next exercise with sets left at its first unticked one. Before any tick, the first set. Not a superset: cursorStep. null when all is ticked.
 */
export function supersetNextStep(log: WorkoutLogDoc, blockIndex: number): Step | null {
  const block = log.blocks[blockIndex];
  if (!block) return null;
  if (block.kind !== 'superset') return cursorStep(block);
  const steps = blockSteps(block);
  const doneAt = (s: Step) => block.exercises[s.exerciseIndex]!.sets[s.setIndex]!.completedAt;
  const open = steps.filter((s) => doneAt(s) === null);
  let last: Step | null = null;
  let lastMs = -Infinity;
  for (const s of steps) {
    const done = doneAt(s);
    if (done === null || Date.parse(done) < lastMs) continue;
    last = s;
    lastMs = Date.parse(done);
  }
  const screen = last ? stopOfSet(log, [blockIndex], last.setId) : null;
  if (!last || !screen) return open[0] ?? null;
  const here = stopSetIndexes(log, screen);
  const onScreen = open.find((s) => s.exerciseIndex === screen.exerciseIndex && here.includes(s.setIndex));
  if (onScreen) {
    const turn = partnerTurn(block, last.exerciseIndex, last.setIndex);
    return open.find((s) => s.exerciseIndex === turn) ?? onScreen;
  }
  const left = nextExerciseLeft(block, last.exerciseIndex);
  return open.find((s) => s.exerciseIndex === left) ?? null;
}

/**
 * Where a page opens (from the overview, a deep link, or on start): a superset at the step the move after its newest
 * tick goes to (supersetNextStep; its first step once all are ticked), any other page at its step.
 */
export function openingStop(log: WorkoutLogDoc, blockOrder: readonly number[], blockIndex: number): Stop | null {
  const block = log.blocks[blockIndex];
  const own = stopsOf(log, blockIndex);
  if (byRounds(block)) {
    const at = supersetNextStep(log, blockIndex);
    if (at) {
      const s = stopOfSet(log, blockOrder, at.setId);
      if (s) return s;
    }
  }
  return own[0] ?? loggerStops(log, blockOrder)[0] ?? null;
}

/**
 * One exercise's step on its page: in a superset, the round of its first set not ticked yet (its last round once all
 * are ticked); elsewhere the page's step. After "Superset with next" the screen stays on the same exercise, at the
 * round it is up to.
 */
export function exerciseStop(log: WorkoutLogDoc, blockIndex: number, exerciseIndex: number): Stop {
  const block = log.blocks[blockIndex];
  if (block && isAmrap(block)) return { blockIndex, exerciseIndex: 0, round: 1 };
  if (block?.kind !== 'superset') return { blockIndex, exerciseIndex, round: 1 };
  const g = roundGroups(block).get(exerciseIndex) ?? [];
  const sets = block.exercises[exerciseIndex]?.sets ?? [];
  const open = g.findIndex((idx) => idx.some((i) => sets[i]?.completedAt === null));
  return screenOfRound(log, blockIndex, exerciseIndex, open >= 0 ? open + 1 : Math.max(1, g.length));
}

/**
 * Following someone else's tick (the coach logging while the client watches): the step that holds `setId`, on
 * whichever page it is; null when the set is gone or on no page, so the screen stays put.
 */
export function tickedSetStop(log: WorkoutLogDoc, blockOrder: readonly number[], setId: string | null): Stop | null {
  return setId ? stopOfSet(log, blockOrder, setId) : null;
}

function indexOfStop(all: readonly Stop[], at: Stop): number {
  return all.findIndex((s) => sameStop(s, at));
}

/** Next (and a swipe left): the following step of the path; null on the last one (its button says "Finish workout"). */
export function nextStop(log: WorkoutLogDoc, blockOrder: readonly number[], at: Stop): Stop | null {
  const all = loggerStops(log, blockOrder);
  const i = indexOfStop(all, at);
  return i < 0 ? (all[0] ?? null) : (all[i + 1] ?? null);
}

/** Prev (and a swipe right): the step before; null on the workout's first step. */
export function prevStop(log: WorkoutLogDoc, blockOrder: readonly number[], at: Stop): Stop | null {
  const all = loggerStops(log, blockOrder);
  const i = indexOfStop(all, at);
  return i <= 0 ? null : all[i - 1]!;
}

/**
 * Skip superset (owner, 2 Dec 2026): from any step of a superset, the first step of the next page after it, leaving
 * its unticked sets as they are (Finish still asks about them). null on a step that is not a superset, or when the
 * superset is the last page (no wrap).
 */
export function skipSupersetStop(log: WorkoutLogDoc, blockOrder: readonly number[], at: Stop): Stop | null {
  if (!byRounds(log.blocks[at.blockIndex])) return null;
  const all = loggerStops(log, blockOrder);
  const i = indexOfStop(all, at);
  if (i < 0) return null;
  return all.slice(i + 1).find((s) => s.blockIndex !== at.blockIndex) ?? null;
}

/** "Step 4 of 15" in numbers: this step's place on the path (1-based) and the path's length. */
export function stopPosition(log: WorkoutLogDoc, blockOrder: readonly number[], at: Stop): { index: number; count: number } {
  const all = loggerStops(log, blockOrder);
  return { index: indexOfStop(all, at) + 1, count: all.length };
}

/** The set indexes of a step: a superset's round group of that exercise (with its drops); elsewhere every set. */
export function stopSetIndexes(log: WorkoutLogDoc, at: Stop): number[] {
  const block = log.blocks[at.blockIndex];
  const ex = block?.exercises[at.exerciseIndex];
  if (!block || !ex) return [];
  if (block.kind !== 'superset') return ex.sets.map((_, i) => i);
  const g = roundGroups(block).get(at.exerciseIndex) ?? [];
  return runRounds(log, at).flatMap((r) => g[r - 1] ?? []);
}

/**
 * The set a superset screen's Drop set goes under. Normally the outlined round's first working set; on a merged screen
 * (several rounds of one exercise) a set ticked there earlier than the outlined one still gets the drop: set 3 ticked,
 * set 4 open, the drop goes under set 3 as it did before the merge. null: no working set (the button hides).
 */
export function stopDropBase(log: WorkoutLogDoc, at: Stop, tickedId: string | null): string | null {
  const ex = log.blocks[at.blockIndex]?.exercises[at.exerciseIndex];
  if (!ex) return null;
  const current = stopCurrentSetIds(log, at);
  const own = current.find((id) => ex.sets.find((x) => x.id === id)?.setType === 'normal') ?? null;
  const screen = stopSetIds(log, at);
  const t = tickedId !== null && screen.includes(tickedId) && !current.includes(tickedId) ? ex.sets.find((x) => x.id === tickedId) : undefined;
  return t && t.setType !== 'warmup' && t.completedAt !== null ? t.id : own;
}

/** The rows a screen outlines: its round's sets; on a merged screen, the first round not fully ticked (the last once all are). */
export function stopCurrentSetIds(log: WorkoutLogDoc, at: Stop): string[] {
  const block = log.blocks[at.blockIndex];
  const ex = block?.exercises[at.exerciseIndex];
  if (!block || !ex) return [];
  if (block.kind !== 'superset') return stopSetIds(log, at);
  const g = roundGroups(block).get(at.exerciseIndex) ?? [];
  const rounds = runRounds(log, at);
  const open = rounds.find((r) => (g[r - 1] ?? []).some((i) => ex.sets[i]!.completedAt === null));
  return (g[(open ?? rounds[rounds.length - 1]!) - 1] ?? []).map((i) => ex.sets[i]!.id);
}

/** The set ids of a step (see stopSetIndexes): the rows a superset's Sets card outlines for this round. */
export function stopSetIds(log: WorkoutLogDoc, at: Stop): string[] {
  const ex = log.blocks[at.blockIndex]?.exercises[at.exerciseIndex];
  return ex ? stopSetIndexes(log, at).map((i) => ex.sets[i]!.id) : [];
}

/** A superset's rounds: "Round 2 of 3". */
export function stopRounds(log: WorkoutLogDoc, at: Stop): { round: number; rounds: number } {
  const block = log.blocks[at.blockIndex];
  const ex = block?.exercises[at.exerciseIndex];
  const ids = block && ex && block.kind === 'superset' ? stopCurrentSetIds(log, at) : [];
  const g = block ? (roundGroups(block).get(at.exerciseIndex) ?? []) : [];
  const shown = ids.length > 0 && ex ? g.findIndex((idx) => idx.includes(ex.sets.findIndex((x) => x.id === ids[0]))) + 1 : 0;
  return { round: shown > 0 ? shown : at.round, rounds: block ? Math.max(1, blockRoundCount(block)) : 1 };
}

/** The step's name: the exercise's, or a pick-one group's options ("Goblet Squat or Leg Press") before a pick. */
export function stopName(log: WorkoutLogDoc, s: Stop): string {
  const block = log.blocks[s.blockIndex];
  if (!block) return '';
  if (needsPick(block)) return block.exercises.map((e) => e.exerciseName).join(' or ');
  return block.exercises[s.exerciseIndex]?.exerciseName ?? '';
}

/** Where a tick moves on to ("Moving to …"): the step's name, or its round when it is the same exercise again. */
export function moveName(log: WorkoutLogDoc, from: Stop, to: Stop): string {
  const same = from.blockIndex === to.blockIndex && from.exerciseIndex === to.exerciseIndex;
  return same ? `round ${stopRounds(log, to).round}` : stopName(log, to);
}

/**
 * The workout overview's jump (owner, 2 Dec 2026: tap an exercise to go straight to it): the step of that exercise's
 * first unticked set; once all are ticked, its first step. In a superset that is the round holding that set; a single
 * or a pick-one page has one step. null when the exercise is on none of the pages.
 */
export function jumpStop(log: WorkoutLogDoc, blockOrder: readonly number[], blockIndex: number, exerciseIndex: number): Stop | null {
  if (!blockOrder.includes(blockIndex)) return null;
  const block = log.blocks[blockIndex];
  const ex = block?.exercises[exerciseIndex];
  if (!block || !ex) return null;
  const own = stopsOf(log, blockIndex);
  if (!byRounds(block)) return own[0] ?? null;
  const mine = own.filter((s) => s.exerciseIndex === exerciseIndex);
  const open = mine.find((s) => stopSetIndexes(log, s).some((i) => ex.sets[i]!.completedAt === null));
  return open ?? mine[0] ?? own[0] ?? null;
}

/**
 * One exercise's sets ticked of all its rows (the overview's "2/3"), counted as the footer's "7 of 21 done" counts
 * (workoutSetProgress: every tickable row, a drop too).
 */
export function exerciseSetProgress(ex: Pick<LogExerciseDoc, 'sets'>): { done: number; total: number; started: boolean; complete: boolean } {
  const total = ex.sets.length;
  const done = ex.sets.filter((x) => x.completedAt !== null).length;
  return { done, total, started: done > 0, complete: total > 0 && done === total };
}

/** A step as a side card (the strip's gallery also draws the step itself and its neighbours this way). */
export function sideCard(log: WorkoutLogDoc, s: Stop): SideCard {
  const ex = log.blocks[s.blockIndex]!.exercises[s.exerciseIndex]!;
  const idx = stopSetIndexes(log, s);
  return { ...s, name: stopName(log, s), number: s.exerciseIndex + 1, done: idx.length > 0 && idx.every((i) => ex.sets[i]!.completedAt !== null) };
}

/**
 * A superset's side cards (approved mock-up v16; Luis, 1 Dec): only steps of the SAME superset, never wrapping round
 * (nothing on the left on its first step, nothing on the right after its last round). A 2-exercise superset shows only
 * the next card on the right (left and right would be the same exercise); 3 or more show the previous on the left
 * too. Any other page has none.
 */
export function sideCards(log: WorkoutLogDoc, blockOrder: readonly number[], at: Stop): { left: SideCard | null; right: SideCard | null } {
  const block = log.blocks[at.blockIndex];
  if (!block || block.kind !== 'superset') return { left: null, right: null };
  const prev = prevStop(log, blockOrder, at);
  const next = nextStop(log, blockOrder, at);
  const inside = (s: Stop | null): s is Stop => s !== null && s.blockIndex === at.blockIndex;
  return {
    left: inside(prev) && liveExercises(block).length > 2 ? sideCard(log, prev) : null,
    right: inside(next) ? sideCard(log, next) : null,
  };
}

/** A single exercise's bottom button: "Next: Close-Grip Lat Pulldown", or "Finish workout" on the last step. */
export function loggerNextLabel(log: WorkoutLogDoc, blockOrder: readonly number[], at: Stop): string {
  const next = nextStop(log, blockOrder, at);
  return next ? `Next: ${stopName(log, next)}` : 'Finish workout';
}

/**
 * After a tick (Luis, 1 Dec: "once a set is marked as completed, the panel should move automatically to the next
 * exercise"): in a superset, once the step's sets of its round (with any drops) are all ticked. Where to (MJ, 24 Dec
 * 2026): the next exercise of the superset that still has a set or drop left, wrapping round, at its first unticked one,
 * so never a step that is done; with only this exercise left, its own first unticked one; with none left, the next
 * page. Sooner when it is the partner's turn (partnerTurn). null: stay (a single exercise, whose sets are done one
 * after another; a round not finished; the last page done).
 */
export function advanceAfterTick(log: WorkoutLogDoc, blockOrder: readonly number[], at: Stop, tickedSetId: string): Stop | null {
  const block = log.blocks[at.blockIndex];
  const ex = block?.exercises[at.exerciseIndex];
  if (!block || !ex || block.kind !== 'superset') return null;
  const idx = stopSetIndexes(log, at);
  const ticked = idx.find((i) => ex.sets[i]!.id === tickedSetId);
  if (ticked === undefined) return null;
  if (!idx.every((i) => ex.sets[i]!.completedAt !== null)) {
    // A tick taken back while "Moving to …" waits is no reason to move.
    const turn = ex.sets[ticked]!.completedAt === null ? null : partnerTurn(block, at.exerciseIndex, ticked);
    return turn === null ? null : exerciseStop(log, at.blockIndex, turn);
  }
  const left = nextExerciseLeft(block, at.exerciseIndex);
  return left !== null ? exerciseStop(log, at.blockIndex, left) : skipSupersetStop(log, blockOrder, at);
}
// ---------------------------------------------------------------------------------------------------------------
// Last time: "Use these numbers"

/** Which of a set's numbers an exercise logs (plus the added weight of a bodyweight exercise). */
function loggedFields(ex: Named): {
  weight: boolean;
  reps: boolean;
  duration: boolean;
  distance: boolean;
  incline: boolean;
  level: boolean;
} {
  const f = targetFieldsFor(toTrackingType(ex.trackingType));
  return {
    weight: f.includes('weight') || isBodyweightLoad(ex),
    reps: f.includes('reps'),
    duration: f.includes('duration'),
    distance: f.includes('distance'),
    incline: f.includes('incline'),
    level: f.includes('level'),
  };
}

/**
 * "Use these numbers" on the Last time sheet (owner-approved rule): today's sets take that session's numbers IN ORDER,
 * one for one (today's 1st set gets its 1st set, and so on, warm-ups and drops included). When today has more sets, the
 * extras keep the coach's planned numbers; when that session had more, no set is added (the coach's plan decides the
 * count). A ticked set is never changed. Only the numbers the exercise logs are copied, and a number missing from
 * that session leaves today's as it is; so does a set done on another exercise before a swap (`beforeSwap`), and the
 * sets after it keep their place. Returns the same doc when nothing changes, with the sets filled.
 */
export function fillFromPast(
  log: WorkoutLogDoc,
  logExerciseId: string,
  past: readonly (ResultSet & { beforeSwap?: boolean })[],
): { log: WorkoutLogDoc; filledSetIds: string[] } {
  const ex = log.blocks.flatMap((b) => b.exercises).find((e) => e.id === logExerciseId);
  if (!ex) return { log, filledSetIds: [] };
  const fields = loggedFields(ex);
  let out = log;
  const filled: string[] = [];
  ex.sets.forEach((set, i) => {
    const from = past[i];
    if (!from || from.beforeSwap || set.completedAt !== null) return;
    const patch: ActualPatch = {
      ...(fields.weight && from.actualWeightKg !== null ? { actualWeightKg: from.actualWeightKg } : {}),
      ...(fields.reps && from.actualReps !== null ? { actualReps: from.actualReps } : {}),
      ...(fields.duration && from.actualDurationS !== null ? { actualDurationS: from.actualDurationS } : {}),
      ...(fields.distance && from.actualDistanceM !== null ? { actualDistanceM: from.actualDistanceM } : {}),
      ...(fields.incline && from.actualInclinePct !== null && from.actualInclinePct !== undefined
        ? { actualInclinePct: from.actualInclinePct }
        : {}),
      ...(fields.level && from.actualLevel !== null && from.actualLevel !== undefined ? { actualLevel: from.actualLevel } : {}),
    };
    const changes = (Object.keys(patch) as Array<keyof ActualPatch>).some((k) => set[k] !== patch[k]);
    if (!changes) return;
    out = updateActual(out, set.id, patch);
    filled.push(set.id);
  });
  return { log: out, filledSetIds: filled };
}

// ---------------------------------------------------------------------------------------------------------------
// Last time: one past session in short

/** One row of a past session in the Sets card style: "1", "W" or "↓"; the load ("135", "BW +25", "BW"); the reps. */
export type PastRow = { tag: string; load: string; reps: string; best: boolean };

export type PastSummary = {
  rows: PastRow[];
  /** "Total" (weight × reps) or "Added weight" (a bodyweight exercise), with its value ("3,850 lb"); null when 0. */
  total: { label: string; text: string } | null;
  /** The best set's load in kg (heaviest, or most added), for the trend; null when there is none. */
  bestKg: number | null;
  /** The best set's reps, for a reps-only trend; null when none. */
  bestReps: number | null;
  /** Only on an assisted exercise (the weight is help): the best set is the LEAST help, and the trend says "less help". */
  assisted?: true;
};

/** Load that "best" compares: the weight (or added weight); null when the exercise logs none. */
const loadOf = (s: ResultSet) => s.actualWeightKg ?? 0;

/**
 * A past session as the Last time sheet shows it: its rows (drops as ↓, BW / "BW +25" on a bodyweight exercise), the
 * best (top) set marked, and the total. A set done on another exercise before a swap (`beforeSwap`) is listed and in the
 * total, never the best. The best set is the heaviest working set or drop (more reps breaks a tie); a
 * reps-only exercise without added weight, the most reps. Warm-ups are never the best set (they do count in the Total).
 */
export function pastSummary(ex: Named, sets: readonly (ResultSet & { beforeSwap?: boolean })[], units: Units): PastSummary {
  const bw = isBodyweightLoad(ex);
  const fields = loggedFields(ex);
  const unitless = (kg: number) => formatWeight(kg, units).replace(/ (kg|lb)$/, '');
  const assisted = loadStyleOf(ex.exerciseName) === 'assisted';
  let best = -1;
  sets.forEach((s, i) => {
    if (s.setType === 'warmup' || s.beforeSwap) return;
    if (best < 0) return void (best = i);
    const b = sets[best]!;
    // Assisted: the least help wins (a set with no weight has none to compare, so it never beats one that has).
    const help = (x: ResultSet) => x.actualWeightKg ?? Infinity;
    const better = assisted ? help(s) < help(b) || (help(s) === help(b) && (s.actualReps ?? 0) > (b.actualReps ?? 0)) : loadOf(s) > loadOf(b) || (loadOf(s) === loadOf(b) && (s.actualReps ?? 0) > (b.actualReps ?? 0));
    if (better) best = i;
  });
  let working = 0;
  const rows = sets.map((s, i) => {
    const tag = s.setType === 'warmup' ? 'W' : s.setType === 'drop' ? '↓' : String((working += 1));
    const load = bw ? formatBodyweightLoad(s.actualWeightKg, units) : fields.weight && s.actualWeightKg !== null ? unitless(s.actualWeightKg) : '–';
    return { tag, load, reps: s.actualReps === null ? '–' : String(s.actualReps), best: i === best };
  });
  // The same rule as the workout total (volume.ts); these sets are all finished ones.
  const volume = sets.reduce((sum, s) => sum + setLiftedKg(ex, s), 0);
  const weighs = countsTowardVolume(ex);
  const top = best >= 0 ? sets[best]! : null;
  return {
    rows,
    total: weighs && volume > 0 ? { label: bw ? 'Added weight' : 'Total', text: formatTotalWeight(volume, units) } : null,
    bestKg: top && top.actualWeightKg !== null && top.actualWeightKg > 0 ? top.actualWeightKg : null,
    bestReps: top?.actualReps ?? null,
    ...(assisted ? { assisted: true as const } : {}),
  };
}

/**
 * The best set's change since the session before: "Top set ↑ 5 lb" / "↓ 10 lb" / "Top set same" (by weight); a
 * reps-only exercise without weight, "Top set ↑ 2 reps". Null without a session before, or nothing to compare.
 */
export function topSetTrend(now: PastSummary, before: PastSummary | null, units: Units): { text: string; dir: 'up' | 'down' | 'same' } | null {
  if (!before) return null;
  if (now.bestKg !== null && before.bestKg !== null) {
    const diff = now.bestKg - before.bestKg;
    const shown = formatWeight(Math.abs(diff), units);
    if (Math.abs(diff) < 1e-6 || shown.startsWith('0 ')) return { text: 'Top set same', dir: 'same' };
    // Assisted: less help is progress (green, "up"), more help is plain text ("down"); words, no arrows.
    if (now.assisted && before.assisted) return diff < 0 ? { text: `Top set: ${shown} less help`, dir: 'up' } : { text: `Top set: ${shown} more help`, dir: 'down' };
    return diff > 0 ? { text: `Top set ↑ ${shown}`, dir: 'up' } : { text: `Top set ↓ ${shown}`, dir: 'down' };
  }
  if (now.bestKg === null && before.bestKg === null && now.bestReps !== null && before.bestReps !== null) {
    const diff = now.bestReps - before.bestReps;
    if (diff === 0) return { text: 'Top set same', dir: 'same' };
    const n = Math.abs(diff);
    return { text: `Top set ${diff > 0 ? '↑' : '↓'} ${n} ${n === 1 ? 'rep' : 'reps'}`, dir: diff > 0 ? 'up' : 'down' };
  }
  return null;
}
