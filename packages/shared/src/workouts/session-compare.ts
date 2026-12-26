import type { StrengthPoint, ZeroHelp } from '../awards/strength-series';
import type { WorkoutLogDoc } from '../logs/schema';
import {
  SUMMARY_RULES,
  exerciseTallies,
  metricOf,
  metricValue,
  overallChange,
  recapBadge,
  totalOf,
  totalText,
  weightRecords,
  type ExerciseTally,
  type RecapMetric,
  type RecapTone,
} from '../progress/recap';
import type { UnitsLike } from '../units/units';

/**
 * The Workout Summary's "this time vs last time" (painter P6, mockup workout-summary.html): one finished log against the
 * previous finished log of the same workout (the caller picks it, e.g. with previousComparableLog). Pure. Every rule is
 * the recap's (progress/recap.ts) read with SUMMARY_RULES, so the recap and the Summary never disagree:
 * - improved: how many of this session's measured exercises went up ("6/8"); exercises with no completed sets are left
 *   out (nothing was done to compare).
 * - total: Total load (the one volume rule) when this session lifted any load, else Total reps; last time's value of the
 *   SAME measure, or null (first time, or none last time); the change as a whole percent ("+6%").
 * - exercises: the recap badge (First time, Same, "+10 lb", "+2 reps", "+500 m", "+15 s") and a Heaviest yet flag (an
 *   all-time weight record from the strength series, so it needs the series; without one it is never set).
 */

export type CompareStatus = RecapTone;

export type ExerciseCompare = {
  exerciseId: string;
  name: string;
  metric: RecapMetric;
  status: CompareStatus;
  /** "First time", "Same", "+10 lb", "−2 reps", "+500 m", "+15 s". */
  text: string;
  /** This time and last time in the one measure (kg 1RM estimate, reps, metres or seconds); previous null when first. */
  current: number;
  previous: number | null;
  /** An all-time heaviest weight for this exercise, or the least help on an assisted one (needs `strengthHistory`). */
  heaviestYet: boolean;
};

export type TotalSide = { value: string; unit: string; text: string };

export type SessionTotalCompare = {
  metric: 'load' | 'reps';
  /** Stored measure: kg for load, a count for reps. */
  current: number;
  previous: number | null;
  thisTime: TotalSide;
  /** Null the first time (or when last time had none of this measure). */
  lastTime: TotalSide | null;
  /** Whole percent against last time, null without a last value. */
  percent: number | null;
  /** "+6%", "−3%", "0%", or null. */
  percentText: string | null;
  tone: 'up' | 'down' | 'same' | null;
};

export type LastSessionCompare = {
  /** Exercises that went up, of all measured exercises this time ("6/8"). */
  improved: { count: number; total: number; text: string };
  /** Null when nothing measurable was done (no load and no reps). */
  total: SessionTotalCompare | null;
  exercises: ExerciseCompare[];
  /** A previous session was given (so badges compare, not "First time" for everything). */
  hasPrevious: boolean;
};

export type CompareOptions = {
  /** Each exercise's strength series (the Progress tab's, oldest first), for Heaviest yet. */
  strengthHistory?: ReadonlyMap<string, readonly StrengthPoint[]> | null;
  /** When assisted exercises were done with 0 help (zeroHelpAll of the same logs); without it they never say Least help yet. */
  zeroHelp?: ZeroHelp | null;
  /** The client's time zone, for the strength series' days (required with strengthHistory). */
  timeZone?: string;
};

/** The total's two sides in one measure (kg of load or a count of reps); previous 0 or null: no last value. */
export function totalCompareFrom(
  metric: 'load' | 'reps' | null,
  current: number,
  prevRaw: number | null,
  units: UnitsLike,
): SessionTotalCompare | null {
  if (!metric) return null;
  const prev = prevRaw !== null && prevRaw > 0 ? prevRaw : null;
  const change = prev !== null ? overallChange(current, prev, SUMMARY_RULES.percentDecimals) : null;
  return {
    metric,
    current,
    previous: prev,
    thisTime: totalText(current, metric, units),
    lastTime: prev !== null ? totalText(prev, metric, units) : null,
    percent: change?.percent ?? null,
    percentText: change?.text ?? null,
    tone: change?.tone ?? null,
  };
}

function totalCompare(log: WorkoutLogDoc, previous: WorkoutLogDoc | null, units: UnitsLike): SessionTotalCompare | null {
  const metric: 'load' | 'reps' | null = totalOf(log, 'load') > 0 ? 'load' : totalOf(log, 'reps') > 0 ? 'reps' : null;
  return totalCompareFrom(metric, metric ? totalOf(log, metric) : 0, previous && metric ? totalOf(previous, metric) : 0, units);
}

/**
 * This session against the previous session of the same workout (`previous` null: the first time). `previous` equal
 * to `log` itself is ignored.
 */
export function compareWithLastSession(
  log: WorkoutLogDoc,
  previous: WorkoutLogDoc | null,
  units: UnitsLike,
  options: CompareOptions = {},
): LastSessionCompare {
  const last = previous && previous.id !== log.id ? previous : null;
  const records =
    options.strengthHistory && options.timeZone ? weightRecords(log, options.strengthHistory, options.timeZone, options.zeroHelp) : new Set<string>();
  return compareTallies(
    [...exerciseTallies(log).values()],
    last ? exerciseTallies(last) : null,
    totalCompare(log, last, units),
    units,
    records,
  );
}

/**
 * The comparison from what it is made of: this time's tallies, last time's (null: the first time), the total's two
 * sides and the heaviest-yet exercise ids. compareWithLastSession works those out from the logs; a shared workout card
 * stores them (community/share-summary.ts) and builds the same comparison for any reader's units.
 */
export function compareTallies(
  now: readonly ExerciseTally[],
  beforeTallies: ReadonlyMap<string, ExerciseTally> | null,
  total: SessionTotalCompare | null,
  units: UnitsLike,
  records: ReadonlySet<string> = new Set(),
): LastSessionCompare {
  const before = beforeTallies ?? new Map<string, ExerciseTally>();
  const exercises: ExerciseCompare[] = [];
  for (const cur of now) {
    const metric = metricOf(cur, SUMMARY_RULES);
    if (!metric) continue;
    const prev = before.get(cur.exerciseId) ?? null;
    const badge = recapBadge(cur, prev, units, SUMMARY_RULES);
    exercises.push({
      exerciseId: cur.exerciseId,
      name: cur.name,
      metric,
      status: badge.tone,
      text: badge.text,
      current: metricValue(cur, metric),
      previous: badge.tone !== 'first' && prev ? metricValue(prev, metric) : null,
      // Assisted sets compare by reps but do have a weight record (the least help); a band's number is no weight.
      heaviestYet: (metric === 'load' || cur.style === 'assisted') && records.has(cur.exerciseId),
    });
  }
  const count = exercises.filter((e) => e.status === 'up').length;
  return {
    improved: { count, total: exercises.length, text: `${count}/${exercises.length}` },
    total,
    exercises,
    hasPrevious: beforeTallies !== null,
  };
}
