import { z } from 'zod';
import type { WorkoutLogDoc } from '../logs/schema';
import { exerciseTallies, previousComparableLog, totalOf, type ExerciseTally } from '../progress/recap';
import type { UnitsLike } from '../units/units';
import { compareTallies, totalCompareFrom, type CompareStatus } from '../workouts/session-compare';
import { compareCard, exerciseRowsFromTallies, firstTotal, summaryHero, summaryStats, type SummaryView } from '../workouts/summary-view';

// What a shared workout card carries of the Workout Summary, so the post looks like the summary the client saw.
// award-workout works it out (shareSummary) and stores it in the award; build_community_card copies it onto the card;
// every reader's phone draws it in their own units (shareSummaryView). All numbers are kg / counts, never text.
//
// Two separate card fields so the second can be dropped without another migration:
//   summary          the headline and the total (this time vs last time): the "Stronger session" card
//   summaryExercises each exercise's best set this time and last time (names and weights)

/** At most this many exercises on a card. */
export const SHARE_EXERCISES_MAX = 40;

const num = z.number().finite().nonnegative();
const tally = z.object({
  exerciseId: z.string().min(1).max(64),
  name: z.string().min(1).max(120),
  style: z.enum(['weight', 'added', 'assisted']),
  perSide: z.boolean(),
  best: z.object({ weightKg: num, reps: num }).nullable(),
  heaviestKg: num.nullable(),
  bestReps: num,
  bestSeconds: num,
  meters: num,
});

export const ShareSummary = z.object({
  hasPrevious: z.boolean(),
  metric: z.enum(['load', 'reps']).nullable(),
  /** The total in kg (load) or a count (reps). */
  current: num,
  previous: num.nullable(),
  /** How the measured exercises went against last time (all zero when there was no last time). */
  up: z.number().int().nonnegative(),
  same: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
});
export type ShareSummary = z.infer<typeof ShareSummary>;

export const ShareExercise = z.object({ now: tally, before: tally.nullable() });
export type ShareExercise = z.infer<typeof ShareExercise>;
export const ShareExercises = z.array(ShareExercise).max(SHARE_EXERCISES_MAX);

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const clean = (t: ExerciseTally): z.infer<typeof tally> => ({
  exerciseId: t.exerciseId,
  name: t.name.slice(0, 120),
  style: t.style,
  perSide: t.perSide,
  best: t.best ? { weightKg: r3(t.best.weightKg), reps: t.best.reps } : null,
  heaviestKg: t.heaviestKg === null ? null : r3(t.heaviestKg),
  bestReps: t.bestReps,
  bestSeconds: r3(t.bestSeconds),
  meters: r3(t.meters),
});

const KG: UnitsLike = { weight: 'kg', distance: 'km' };

/** The shareable summary of a finished log against the client's earlier finished logs. */
export function shareSummary(log: WorkoutLogDoc, earlier: readonly WorkoutLogDoc[]): { summary: ShareSummary; exercises: ShareExercise[] } {
  const last = previousComparableLog(log, earlier);
  const lastLog = last && last.id !== log.id ? last : null;
  const metric: 'load' | 'reps' | null = totalOf(log, 'load') > 0 ? 'load' : totalOf(log, 'reps') > 0 ? 'reps' : null;
  const prev = lastLog && metric ? totalOf(lastLog, metric) : 0;
  const nowMap = exerciseTallies(log);
  const before = lastLog ? exerciseTallies(lastLog) : null;
  const compare = compareTallies([...nowMap.values()], before, totalCompareFrom(metric, metric ? totalOf(log, metric) : 0, prev, KG), KG);
  return {
    summary: {
      hasPrevious: lastLog !== null,
      metric,
      current: metric ? r3(totalOf(log, metric)) : 0,
      previous: prev > 0 ? r3(prev) : null,
      up: compare.exercises.filter((e) => e.status === 'up').length,
      same: compare.exercises.filter((e) => e.status === 'same').length,
      total: compare.exercises.length,
    },
    exercises: [...nowMap.values()].slice(0, SHARE_EXERCISES_MAX).map((t) => ({
      now: clean(t),
      before: before?.get(t.exerciseId) ? clean(before.get(t.exerciseId)!) : null,
    })),
  };
}

/**
 * The summary a card carries, drawn for the reader's units with the same view model the author's own summary uses.
 * `exercises` null (the card has no exercise list): the headline and the total only, no rows.
 */
export function shareSummaryView(summary: ShareSummary, exercises: readonly ShareExercise[] | null, units: UnitsLike): SummaryView {
  const now = new Map<string, ExerciseTally>();
  const before = new Map<string, ExerciseTally>();
  for (const e of exercises ?? []) {
    now.set(e.now.exerciseId, e.now);
    if (e.before) before.set(e.now.exerciseId, e.before);
  }
  const total = totalCompareFrom(summary.metric, summary.current, summary.previous, units);
  const compare = compareTallies([...now.values()], summary.hasPrevious ? before : null, total, units);
  // The headline reads the stored counts, so it is the same with or without the exercise list.
  const rep = (n: number, status: CompareStatus): CompareStatus[] => Array.from({ length: Math.max(0, n) }, () => status);
  const statuses = [...rep(summary.up, 'up'), ...rep(summary.same, 'same'), ...rep(summary.total - summary.up - summary.same, 'down')];
  const counted = {
    ...compare,
    hasPrevious: summary.hasPrevious,
    improved: { count: summary.up, total: summary.total, text: `${summary.up}/${summary.total}` },
    exercises: statuses.map((status, i) => ({ exerciseId: String(i), name: '', metric: 'load' as const, status, text: '', current: 0, previous: null, heaviestYet: false })),
  };
  return {
    known: true,
    hero: summaryHero(counted),
    stats: summaryStats(compare, true),
    compare: compareCard(compare, true),
    rows: exercises ? exerciseRowsFromTallies(compare, now, before, units, true) : [],
    // Matches the author's view; the community card itself still draws the comparison cards.
    firstTotal: firstTotal(counted, true),
  };
}
