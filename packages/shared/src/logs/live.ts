// The coach's "watching live" view of a workout in progress: where the client is, the header's numbers, and each
// exercise's set line. Pure, so the dashboard and any later phone view word it the same way.
import { awardPrEvents } from '../awards/week-prs';
import { toTrackingType } from '../exercises/tracking';
import { formatClock, fromKg, weightUnitOf } from '../units/units';
import type { UnitsLike } from '../units/units';
import { formatSetsSummary, targetFieldsFor } from '../workouts/targets';
import { amrapDone, amrapLabel, isAmrap } from './amrap';
import { blockRoundCount, cursorStep, liveExercises, needsPick } from './flow';
import { formatResult, stepName } from './format';
import type { LogBlockDoc, LogExerciseDoc, LogSetDoc, WorkoutLogDoc } from './schema';
import { logVolumeKg } from './summary';
import { logSetCount, setRangeNumber } from '../workouts/set-count';

/** Where the client is in the workout, for the "ON NOW" section and the "<NAME> IS HERE" exercise. */
export type LivePosition = {
  blockIndex: number;
  /** The log exercise they are on; null for a pick-one group they have not picked from yet. */
  exerciseId: string | null;
  /** The superset round they are on (1-based) and how many there are; null outside a superset. */
  round: number | null;
  rounds: number | null;
  /** The most recently ticked set of the whole workout, or null before the first tick. */
  lastTicked: { exerciseId: string; setIndex: number; completedAt: string } | null;
};

type Entry = { blockIndex: number; exercise: LogExerciseDoc | null; amrap?: { open: boolean; running: boolean; name: string } };

/**
 * Every exercise being done, in log order; a pick-one group not yet picked is one entry with no exercise. An AMRAP is
 * one entry (its first exercise), open until its clock ends: its sets are ticked from round 1.
 */
function entries(log: WorkoutLogDoc): Entry[] {
  return log.blocks.flatMap((block, blockIndex): Entry[] => {
    if (needsPick(block)) return [{ blockIndex, exercise: null }];
    if (isAmrap(block)) {
      const st = block.amrap?.state;
      const running = st !== null && st !== undefined && st.startedAt !== null && st.endedAt === null;
      return [{ blockIndex, exercise: block.exercises[0] ?? null, amrap: { open: !amrapDone(block), running, name: amrapLabel(block) } }];
    }
    return liveExercises(block).map(({ exercise }) => ({ blockIndex, exercise }));
  });
}

const hasOpenSet = (e: Entry) => (e.amrap ? e.amrap.open : e.exercise === null || e.exercise.sets.some((s) => s.completedAt === null));

/**
 * Where they are: starting at the exercise of the most recently ticked set (the first exercise before any tick), the
 * first exercise that still has unticked sets, wrapping round to the start when everything after it is done. So a
 * client who skipped ahead is shown where they went, and one who just finished an exercise is shown on the next.
 * Null once every set is ticked.
 */
export function whereTheyAre(log: WorkoutLogDoc): LivePosition | null {
  const list = entries(log);
  let lastTicked: LivePosition['lastTicked'] = null;
  let lastMs = -Infinity;
  let start = 0;
  list.forEach((entry, k) => {
    entry.exercise?.sets.forEach((s, setIndex) => {
      if (s.completedAt === null) return;
      const ms = Date.parse(s.completedAt);
      // A tie goes to the later set in the workout (Mark all ticks a whole block at one time).
      if (ms >= lastMs) {
        lastMs = ms;
        lastTicked = { exerciseId: entry.exercise!.id, setIndex, completedAt: s.completedAt };
        start = k;
      }
    });
  });
  const order = [...list.slice(start), ...list.slice(0, start)];
  // A started AMRAP that has not ended is where they are, also at 0 rounds and out of order (plan group 12).
  const here = list.find((e) => e.amrap?.running) ?? order.find(hasOpenSet);
  if (!here) return null;
  const block = log.blocks[here.blockIndex]!;
  // An AMRAP's rounds are its taps (amrapClock), not superset rounds.
  const superset = block.kind === 'superset' && !isAmrap(block);
  const rounds = superset ? blockRoundCount(block) : null;
  return {
    blockIndex: here.blockIndex,
    exerciseId: here.exercise?.id ?? null,
    // The same round the client's own header shows (the set after their last tick).
    round: superset ? (cursorStep(block)?.round ?? rounds) : null,
    rounds,
    lastTicked,
  };
}

/** One exercise still to come, for the live view's "Up next" list. */
export type UpNextItem = {
  blockIndex: number;
  /** The log exercise; null for a pick-one group not picked yet (named by its options). */
  exerciseId: string | null;
  name: string;
  /** Sets not ticked yet (for a pick-one group, the most any option has). */
  setsLeft: number;
  /** The section the exercise is in, or null. */
  section: string | null;
};

/**
 * What comes after where they are now (whereTheyAre): the next exercises that still have unticked sets, in workout
 * order and wrapping round to any they skipped, at most `limit` of them. The current one is not included.
 */
export function upNext(log: WorkoutLogDoc, limit = 3): UpNextItem[] {
  const here = whereTheyAre(log);
  if (!here) return [];
  const list = entries(log);
  const at = list.findIndex((e) => e.blockIndex === here.blockIndex && (e.exercise?.id ?? null) === here.exerciseId);
  const order = [...list.slice(at + 1), ...list.slice(0, Math.max(0, at))];
  const open = (sets: readonly LogSetDoc[]) => sets.filter((s) => s.completedAt === null).length;
  return order
    .filter(hasOpenSet)
    .slice(0, Math.max(0, limit))
    .map(({ blockIndex, exercise, amrap }) => {
      const block = log.blocks[blockIndex]!;
      const section = log.sections.find((s) => s.id === block.sectionId)?.name ?? null;
      if (amrap) return { blockIndex, exerciseId: exercise?.id ?? null, name: amrap.name, setsLeft: 1, section };
      if (exercise) return { blockIndex, exerciseId: exercise.id, name: exercise.exerciseName, setsLeft: open(exercise.sets), section };
      return {
        blockIndex,
        exerciseId: null,
        name: block.exercises.map((e) => e.exerciseName).join(' or '),
        setsLeft: Math.max(0, ...block.exercises.map((e) => open(e.sets))),
        section,
      };
    });
}

export type LiveStats = {
  done: number;
  /** The most it can be (a pick-one group still to choose counts its largest option), for the progress bar. */
  total: number;
  /** "19" or "18–19" while a pick-one group is still to choose (the shared set-count rule, as the app shows it). */
  totalText: string;
  /** Volume by the shared rule (logVolumeKg); format it with formatTotalWeight. */
  volumeKg: number;
  /** Lifts with a personal record in the award (once each), when the workout has an award. */
  prCount: number;
  prExerciseIds: string[];
  /** done / total, 0 to 1, for the progress bar. */
  fraction: number;
};

/** The live header's numbers. `award` is the stored awards.result (untyped jsonb), or null when there is none. */
export function liveStats(log: WorkoutLogDoc, award: unknown): LiveStats {
  const counts = logSetCount(log);
  const done = counts.done;
  const total = counts.total.max;
  const prExerciseIds = [...new Set(awardPrEvents('', award).map((p) => p.exerciseId))];
  return {
    done,
    total,
    totalText: setRangeNumber(counts.total),
    volumeKg: logVolumeKg(log),
    prCount: prExerciseIds.length,
    prExerciseIds,
    fraction: total === 0 ? 0 : done / total,
  };
}

/** Time since the start as a clock ("32:14", "1:02:05"), never below zero. */
export function elapsedClock(startedAt: string, nowMs: number): string {
  return formatClock(Math.max(0, Math.floor((nowMs - Date.parse(startedAt)) / 1000)));
}

function plannedText(set: LogSetDoc, ex: LogExerciseDoc, units: UnitsLike): string {
  const t = set.target;
  return formatSetsSummary(
    [
      {
        id: set.id,
        setType: set.setType,
        targetRepsMin: t.repsMin,
        targetRepsMax: t.repsMax,
        targetWeightKg: t.weightKg,
        targetDurationS: t.durationS,
        targetDistanceM: t.distanceM,
        targetInclinePct: t.inclinePct ?? null,
        targetLevel: t.level ?? null,
        toFailure: t.toFailure,
        restSeconds: t.restSeconds ?? 0,
        note: null,
      },
    ],
    toTrackingType(ex.trackingType),
    units,
    { weightPerSide: ex.weightPerSide === true },
  ).text;
}

/**
 * One exercise's sets as text: the ticked ones with what was actually done ("10 lb × 12"), then the ones still
 * planned, worded like the workout preview ("8 lb × 12").
 */
export function liveSetLine(ex: LogExerciseDoc, units: UnitsLike): { done: string[]; planned: string[] } {
  const tt = toTrackingType(ex.trackingType);
  const done: string[] = [];
  const planned: string[] = [];
  for (const s of ex.sets) {
    if (s.completedAt === null) {
      planned.push(plannedText(s, ex, units));
    } else {
      const text = formatResult(
        {
          reps: s.actualReps,
          weightKg: s.actualWeightKg,
          durationS: s.actualDurationS,
          distanceM: s.actualDistanceM,
          inclinePct: s.actualInclinePct ?? null,
          level: s.actualLevel ?? null,
        },
        tt,
        units,
        { weightPerSide: ex.weightPerSide === true },
      );
      done.push(text ?? 'done');
    }
  }
  return { done, planned };
}

/** The right-hand count: "×3" before the first tick, "2/3" on the way, "3/3" when done ("Done" for a single set). */
export function exerciseProgressLabel(ex: Pick<LogExerciseDoc, 'sets'>): { text: string; state: 'todo' | 'partial' | 'done' } {
  const total = ex.sets.length;
  const done = ex.sets.filter((s) => s.completedAt !== null).length;
  if (done === 0) return { text: `×${total}`, state: 'todo' };
  if (done < total) return { text: `${done}/${total}`, state: 'partial' };
  return { text: total === 1 ? 'Done' : `${done}/${total}`, state: 'done' };
}

function ago(completedAt: string, nowMs: number): string {
  const s = Math.max(0, (nowMs - Date.parse(completedAt)) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  return `${Math.floor(s / 3600)} h ago`;
}

const signed = (n: number, unit: string) => `${n > 0 ? '+' : '−'}${Math.abs(n)} ${unit}`;

/** How a ticked set compares with its target: "+2 lb", "−2 reps", "as planned", or null when there is no target. */
function againstPlan(ex: LogExerciseDoc, set: LogSetDoc, prefs: UnitsLike): string | null {
  const units = weightUnitOf(prefs);
  const fields = targetFieldsFor(toTrackingType(ex.trackingType));
  const t = set.target;
  const parts: string[] = [];
  let compared = false;
  if (fields.includes('weight') && t.weightKg !== null && set.actualWeightKg !== null) {
    compared = true;
    const diff = Math.round((fromKg(set.actualWeightKg, units) - fromKg(t.weightKg, units)) * 10) / 10;
    if (diff !== 0) parts.push(signed(diff, units));
  }
  if (fields.includes('reps') && set.actualReps !== null && !t.toFailure && (t.repsMin !== null || t.repsMax !== null)) {
    compared = true;
    const min = t.repsMin ?? t.repsMax!;
    const max = t.repsMax ?? t.repsMin!;
    const diff = set.actualReps > max ? set.actualReps - max : set.actualReps < min ? set.actualReps - min : 0;
    if (diff !== 0) parts.push(signed(diff, Math.abs(diff) === 1 ? 'rep' : 'reps'));
  }
  if (fields.includes('duration') && t.durationS !== null && set.actualDurationS !== null) {
    compared = true;
    const diff = set.actualDurationS - t.durationS;
    if (diff !== 0) parts.push(signed(diff, 's'));
  }
  if (!compared) return null;
  return parts.length === 0 ? 'as planned' : `${parts.join(', ')} on plan`;
}

/** "Set 2 ticked just now · +2 lb on plan" for a ticked set; null for one that is not ticked. */
export function tickNote(ex: LogExerciseDoc, setIndex: number, nowMs: number, units: UnitsLike): string | null {
  const set = ex.sets[setIndex];
  if (!set || set.completedAt === null) return null;
  const name = stepName(ex, setIndex).replace(/ of \d+$/, '');
  const plan = againstPlan(ex, set, units);
  return `${name} ticked ${ago(set.completedAt, nowMs)}${plan ? ` · ${plan}` : ''}`;
}

/** tickNote for a row of the live view. None under an AMRAP: it is not a set, and "+5 reps on plan" would be wrong. */
export function blockTickNote(block: LogBlockDoc, ex: LogExerciseDoc, setIndex: number, nowMs: number, units: UnitsLike): string | null {
  return isAmrap(block) ? null : tickNote(ex, setIndex, nowMs, units);
}

/** The "Training now" tabs in a steady order: who started first, then first name, then log id. */
export function orderTrainingTabs<T extends { logId: string; firstName: string; startedAt: string }>(tabs: readonly T[]): T[] {
  return [...tabs].sort(
    (a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt) || a.firstName.localeCompare(b.firstName) || a.logId.localeCompare(b.logId),
  );
}

/**
 * A block's heading on the live view and phone list. Every superset names its own rounds: "SUPERSET · ROUND 2 OF 3"
 * (the round after its last tick), or "SUPERSET · 3 ROUNDS" once all are ticked. Not tied to where the client is now.
 */
export function blockHeading(block: LogBlockDoc): string | null {
  if (block.kind === 'choice') return 'PICK ONE';
  if (isAmrap(block)) return amrapLabel(block).toUpperCase();
  if (block.kind !== 'superset') return null;
  const rounds = blockRoundCount(block);
  if (rounds === 0) return 'SUPERSET';
  const step = cursorStep(block);
  return step ? `SUPERSET · ROUND ${step.round} OF ${rounds}` : `SUPERSET · ${rounds} ${rounds === 1 ? 'ROUND' : 'ROUNDS'}`;
}
