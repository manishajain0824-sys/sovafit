import { amrapLabel, amrapRoundTimes, amrapSetDone, compareAmrap, isAmrap, logKey, roundsText, type AmrapScore } from './amrap';
import type { WorkoutLogDoc } from './schema';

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
