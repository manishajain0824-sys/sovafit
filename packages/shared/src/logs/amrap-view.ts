import { amrapLabel, amrapRoundTimes, amrapSetDone, compareAmrap, hasOwnReps, isAmrap, logKey, roundsText, type AmrapScore } from './amrap';
import type { WorkoutLogDoc } from './schema';
import { logSetCount } from '../workouts/set-count';
import { completedSetCount } from './summary';

/** One AMRAP of a finished workout as the summary shows it (drawing frame 10). */
export interface AmrapSummaryCard {
  blockId: string;
  /** "AMRAP · 20 min". */
  label: string;
  /** "14 rounds". */
  rounds: string;
  /** "Your best so far. Last time: 13 rounds", "Last time: 13 rounds", or null (first time, own reps). */
  compare: string | null;
  totals: Array<{ logExerciseId: string; exerciseId: string; name: string; total: number }>;
  times: Array<{ label: string; time: string; spoken: string }>;
}

const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** The cards for every AMRAP with something counted; `scores` are the client's earlier finished scores. */
export function amrapSummaryCards(log: WorkoutLogDoc, scores: readonly AmrapScore[]): AmrapSummaryCard[] {
  return log.blocks.flatMap((block) => {
    if (!isAmrap(block) || !amrapSetDone(block)) return [];
    const n = block.amrap?.rounds ?? 0;
    // The same moment as "Time is up" compares against: only workouts finished before this one started.
    const cmp = compareAmrap(logKey(block, true), scores, log.id, log.startedAt, n);
    const last = cmp.last ? `Last time: ${roundsText(cmp.last.rounds)}` : null;
    return [
      {
        blockId: block.id,
        label: amrapLabel(block),
        rounds: roundsText(n),
        compare: last && cmp.isBest ? `Your best so far. ${last}` : last,
        totals: block.exercises.map((e) => ({ logExerciseId: e.id, exerciseId: e.exerciseId, name: e.exerciseName, total: e.sets[0]?.actualReps ?? 0 })),
        times: amrapRoundTimes(block).map((t) => {
          const label = `Round ${t.round}`;
          if (t.seconds === null) return { label, time: '–', spoken: `${label}, no time` };
          return { label, time: clock(t.seconds), spoken: `${label}, ${clock(t.seconds)}` };
        }),
      },
    ];
  });
}

/** The summary's exercise count with AMRAP exercises in it, and whether nothing but AMRAPs was ticked (`rowIds` = its progress rows). */
export function summaryShape(log: Pick<WorkoutLogDoc, 'blocks'>, rowIds: readonly string[]): { exercises: number; amrapOnly: boolean } {
  const amrap = log.blocks.filter((b) => isAmrap(b) && amrapSetDone(b)).flatMap((b) => b.exercises.map((e) => e.exerciseId));
  const other = log.blocks.some((b) => !isAmrap(b) && b.exercises.some((e) => e.sets.some((s) => s.completedAt !== null)));
  return { exercises: amrap.length === 0 ? rowIds.length : new Set([...rowIds, ...amrap]).size, amrapOnly: amrap.length > 0 && !other };
}

/** An exercise's AMRAP in a log: the rounds and its reps; null when it was in no AMRAP that counted. */
export function amrapResultOf(log: Pick<WorkoutLogDoc, 'blocks'>, exerciseId: string): { rounds: number; reps: number } | null {
  for (const block of [...log.blocks].reverse()) {
    if (!isAmrap(block) || !amrapSetDone(block)) continue;
    const e = block.exercises.find((x) => x.exerciseId === exerciseId);
    if (e) return { rounds: block.amrap?.rounds ?? 0, reps: e.sets[0]?.actualReps ?? 0 };
  }
  return null;
}

/** "14 rounds · 70 reps": an AMRAP in an exercise's history (rounds and reps, never "1 set of 70"). */
export const amrapResultText = (rounds: number, reps: number): string => `${roundsText(rounds)} · ${reps} ${reps === 1 ? 'rep' : 'reps'}`;

/** "14 rounds" for each AMRAP with something counted. */
const amrapRoundsOf = (log: Pick<WorkoutLogDoc, 'blocks'>): string[] =>
  log.blocks.flatMap((b) => (isAmrap(b) && amrapSetDone(b) ? [roundsText(b.amrap?.rounds ?? 0)] : []));

/**
 * For a log with no sets to count (only AMRAPs): what to say instead of "0 of 0 sets", its rounds ("14 rounds"), or
 * "AMRAP" while none is in. Null for any other log.
 */
export function amrapOnlyText(log: Pick<WorkoutLogDoc, 'blocks'>): string | null {
  if (!log.blocks.some(isAmrap) || logSetCount(log).total.max > 0) return null;
  return amrapRoundsOf(log).join(' · ') || 'AMRAP';
}

/** A finished log's counts for a facts line: "12 sets", "14 rounds", or both. An AMRAP is never counted as a set. */
export function logCountFacts(log: WorkoutLogDoc): string[] {
  const hasAmrap = log.blocks.some(isAmrap);
  const sets = hasAmrap ? logSetCount(log).done : completedSetCount(log);
  const text = `${sets} ${sets === 1 ? 'set' : 'sets'}`;
  if (!hasAmrap) return [text];
  return [...(sets > 0 ? [text] : []), ...amrapRoundsOf(log)];
}

/** One scored AMRAP of a finished workout, for a client's score history (the coach's pages). */
export interface AmrapHistoryEntry {
  logId: string;
  blockId: string;
  at: string;
  workoutName: string;
  /** "AMRAP · 20 min". */
  label: string;
  name: string | null;
  rounds: number;
  /** The client changed the reps: shown beside the score, never compared or a best. */
  ownReps: boolean;
  /** Null with own reps. */
  key: string | null;
}

export function amrapHistoryOf(log: WorkoutLogDoc): AmrapHistoryEntry[] {
  if (log.status !== 'completed') return [];
  return log.blocks.flatMap((b) => {
    if (!isAmrap(b) || !b.amrap || b.amrap.rounds === null || !amrapSetDone(b)) return [];
    return [
      {
        logId: log.id,
        blockId: b.id,
        at: log.finishedAt ?? log.startedAt,
        workoutName: log.name,
        label: amrapLabel(b),
        name: b.amrap.name,
        rounds: b.amrap.rounds,
        ownReps: hasOwnReps(b),
        key: logKey(b, true),
      },
    ];
  });
}
