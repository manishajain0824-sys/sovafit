import type { StrengthPoint } from '../awards/strength-series';
import type { WorkoutLogDoc } from '../logs/schema';
import { exerciseTallies, metricOf, metricValue, weightRecords, type ExerciseTally, type RecapMetric, type RecapTone } from '../progress/recap';
import { liveExercises } from '../logs/flow';
import { logVolumeKg } from '../logs/summary';
import {
  displayWeight,
  distanceUnitFor,
  formatDistance,
  formatDuration,
  formatTotalWeight,
  fromMeters,
  groupThousands,
  weightUnitOf,
  type UnitsLike,
} from '../units/units';

/**
 * The Workout Summary's "this time vs last time" (painter P6, mockup workout-summary.html): one finished log against the
 * previous finished log of the same workout (the caller picks it, e.g. with previousComparableLog). Pure; stored values
 * are kg and metres, converted only for the texts (lb whole pounds, kg to the 0.5 kg an lb-entered weight shows as).
 *
 * - improved: how many of this session's measured exercises went up ("6/8"). Exercises with no completed sets are
 *   not counted (nothing was done to compare).
 * - total: Total load (weight x reps, the one volume rule) when this session lifted any load, else Total reps; last
 *   time's value of the SAME measure, or null (first time, or last time had none). Percent: whole number ("+6%").
 * - exercises: each one's status: First time (not in the previous session, or measured another way then), Same, Up or
 *   Down, with "+10 lb" / "+2 reps" / "+500 m" / "+15 s" text, and a Heaviest yet flag (an all-time weight record from
 *   the strength series, so it needs the series; without one it is never set).
 * Each exercise has one measure: loaded lifts the best set (estimated 1-rep max for the tone; the text says the weight
 * change, else the reps change); bodyweight, band and assisted moves reps; cardio and carries distance; holds seconds.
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
  /** An all-time heaviest weight for this exercise (needs `strengthHistory`). */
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
  /** The client's time zone, for the strength series' days (required with strengthHistory). */
  timeZone?: string;
};

// A band that isn't helping on a pull-up/dip (band pull-apart, banded row): its "weight" is a band, so reps only.
const BAND = /\bband(ed|s)?\b/i;
const isBand = (t: ExerciseTally) => t.style !== 'assisted' && BAND.test(t.name);

/** The measure this exercise is compared by. */
function measureOf(t: ExerciseTally): RecapMetric | null {
  const m = metricOf(t);
  if (m === 'load' && isBand(t)) return t.bestReps > 0 ? 'reps' : null;
  return m;
}

const kgShown = (kg: number, units: UnitsLike) => displayWeight(kg, weightUnitOf(units));
const signed = (n: number, text: string) => `${n > 0 ? '+' : '−'}${text}`;
const repsText = (n: number) => `${Math.abs(n)} ${Math.abs(n) === 1 ? 'rep' : 'reps'}`;
const round1 = (n: number) => Math.round(n * 10) / 10;
const weightText = (n: number, units: UnitsLike) => `${groupThousands(String(Math.abs(n)))} ${weightUnitOf(units)}`;
const byDiff = (d: number): CompareStatus => (d > 0 ? 'up' : d < 0 ? 'down' : 'same');
const same = { status: 'same' as const, text: 'Same' };

function statusOf(cur: ExerciseTally, prev: ExerciseTally | null, metric: RecapMetric, units: UnitsLike): { status: CompareStatus; text: string } {
  if (!prev || measureOf(prev) !== metric) return { status: 'first', text: 'First time' };
  if (metric === 'load' && cur.best && prev.best) {
    const diff = round1(kgShown(cur.best.weightKg, units) - kgShown(prev.best.weightKg, units));
    const reps = cur.best.reps - prev.best.reps;
    if (diff === 0 && reps === 0) return same;
    if (diff === 0) return { status: byDiff(reps), text: signed(reps, repsText(reps)) };
    // The weight changed: coloured by the stronger set (105 × 12 after 115 × 8 is the stronger set).
    const now = metricValue(cur, metric);
    const then = metricValue(prev, metric);
    return { status: now === then ? byDiff(diff) : byDiff(now - then), text: signed(diff, weightText(diff, units)) };
  }
  if (metric === 'reps') {
    const d = cur.bestReps - prev.bestReps;
    if (d !== 0) return { status: byDiff(d), text: signed(d, repsText(d)) };
    if (cur.style === 'assisted' && cur.best && prev.best) {
      const diff = round1(kgShown(cur.best.weightKg, units) - kgShown(prev.best.weightKg, units));
      if (diff !== 0) return { status: diff < 0 ? 'up' : 'down', text: `${signed(diff, weightText(diff, units))} assist` };
    }
    return same;
  }
  if (metric === 'distance') {
    const unit = distanceUnitFor(units);
    const d = Math.round(cur.meters - prev.meters);
    // Below what the unit shows (a few metres in miles): the same distance.
    if (d === 0 || (unit === 'mi' && fromMeters(Math.abs(d), 'mi') === 0)) return same;
    return { status: byDiff(d), text: signed(d, formatDistance(Math.abs(d), units)) };
  }
  const d = Math.round(cur.bestSeconds) - Math.round(prev.bestSeconds);
  return d === 0 ? same : { status: byDiff(d), text: signed(d, formatDuration(Math.abs(d))) };
}

function repsTotal(log: WorkoutLogDoc): number {
  let n = 0;
  for (const b of log.blocks)
    for (const { exercise: e } of liveExercises(b)) for (const s of e.sets) if (s.setType !== 'warmup' && s.completedAt !== null) n += s.actualReps ?? 0;
  return n;
}

function side(n: number, metric: 'load' | 'reps', units: UnitsLike): TotalSide {
  if (metric === 'load') {
    const text = formatTotalWeight(n, units);
    const unit = weightUnitOf(units);
    return { value: text.slice(0, -(unit.length + 1)), unit, text };
  }
  const value = groupThousands(String(n));
  const unit = n === 1 ? 'rep' : 'reps';
  return { value, unit, text: `${value} ${unit}` };
}

/** Whole-percent change, "+6%" / "−3%" / "0%"; null without a last value. */
export function percentChange(current: number, previous: number | null): { percent: number; text: string; tone: 'up' | 'down' | 'same' } | null {
  if (previous === null || !(previous > 0)) return null;
  const percent = Math.round(((current - previous) / previous) * 100);
  if (percent === 0) return { percent: 0, text: '0%', tone: 'same' };
  return { percent, text: `${percent > 0 ? '+' : '−'}${Math.abs(percent)}%`, tone: percent > 0 ? 'up' : 'down' };
}

function totalCompare(log: WorkoutLogDoc, previous: WorkoutLogDoc | null, units: UnitsLike): SessionTotalCompare | null {
  const load = logVolumeKg(log);
  const metric: 'load' | 'reps' | null = load > 0 ? 'load' : repsTotal(log) > 0 ? 'reps' : null;
  if (!metric) return null;
  const of = (l: WorkoutLogDoc) => (metric === 'load' ? logVolumeKg(l) : repsTotal(l));
  const current = of(log);
  const prevRaw = previous ? of(previous) : 0;
  const prev = prevRaw > 0 ? prevRaw : null;
  // The percent from the numbers as shown, so 13,400 lb -> 14,220 lb reads the same +6% the card's two values give.
  const shownNum = (n: number) => (metric === 'load' ? Number(side(n, metric, units).value.replace(/,/g, '')) : n);
  const change = prev !== null ? percentChange(shownNum(current), shownNum(prev)) : null;
  return {
    metric,
    current,
    previous: prev,
    thisTime: side(current, metric, units),
    lastTime: prev !== null ? side(prev, metric, units) : null,
    percent: change?.percent ?? null,
    percentText: change?.text ?? null,
    tone: change?.tone ?? null,
  };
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
  const before = last ? exerciseTallies(last) : new Map<string, ExerciseTally>();
  const records =
    options.strengthHistory && options.timeZone ? weightRecords(log, options.strengthHistory, options.timeZone) : new Set<string>();
  const exercises: ExerciseCompare[] = [];
  for (const cur of exerciseTallies(log).values()) {
    const metric = measureOf(cur);
    if (!metric) continue;
    const prev = before.get(cur.exerciseId) ?? null;
    const { status, text } = statusOf(cur, prev, metric, units);
    const previousValue = status !== 'first' && prev ? metricValue(prev, metric) : null;
    exercises.push({
      exerciseId: cur.exerciseId,
      name: cur.name,
      metric,
      status,
      text,
      current: metricValue(cur, metric),
      previous: previousValue,
      heaviestYet: metric === 'load' && records.has(cur.exerciseId),
    });
  }
  const count = exercises.filter((e) => e.status === 'up').length;
  return {
    improved: { count, total: exercises.length, text: `${count}/${exercises.length}` },
    total: totalCompare(log, last, units),
    exercises,
    hasPrevious: last !== null,
  };
}
