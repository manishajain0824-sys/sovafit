import { isEarlierPoint, type StrengthPoint, type ZeroHelp } from '../awards/strength-series';
import { localDay } from '../awards/streak';
import { loadStyleOf, type LoadStyle } from '../awards/load-style';
import { beatsWeight, epley1rm, heavierLift, zeroHelpExercises } from '../awards/prs';
import { isAmrap } from '../logs/amrap';
import { liveExercises } from '../logs/flow';
import type { WorkoutLogDoc } from '../logs/schema';
import { logVolumeKg } from '../logs/summary';
import { doneBeforeSwapSetIds } from '../logs/swap-weight';
import {
  displayWeight,
  distanceUnitFor,
  formatDistance,
  formatDuration,
  formatSideWeight,
  formatTotalWeight,
  fromKg,
  fromMeters,
  groupThousands,
  weightUnitOf,
  type UnitsLike,
} from '../units/units';
import { showsWeightPerSide } from '../workouts/measurements';
import { countsWeightTimesReps } from '../workouts/targets';
import { loadText } from './heaviest';

/**
 * The workout summary's progress recap (head coach #46, 9 Dec 2026): the workout's total load against the previous
 * time the same workout was done, each exercise against the last time it was done (two bars and a short badge), and
 * one overall percentage. Everything comes from completed, non-warm-up sets. Pure, so it is unit tested.
 *
 * Each exercise has ONE measure, used for both its bars and its badge's colour, so a bar never contradicts its badge:
 * - loaded lifts: the best set's estimated 1-rep max (Epley, any reps). The badge says what changed in that set (the
 *   weight first, else the reps) and is coloured by the estimate: 105 × 1 after 100 × 10 reads "+5 lb" in coral, and
 *   105 × 12 after 115 × 8 reads "−10 lb" in blue (the lighter weight for more reps was the stronger set);
 * - bodyweight and assisted moves: the best set's reps (equal reps: less help on an assisted lift is up);
 * - holds and timed work: the best set's seconds; carries and cardio: the total distance.
 * Nothing is invented: an exercise not found in a history that may be cut short gets no badge and no last-time bar.
 */

export type RecapMetric = 'load' | 'reps' | 'time' | 'distance';
export type RecapTone = 'up' | 'down' | 'same' | 'first';
export type RecapBadge = { text: string; tone: RecapTone };

type Set_ = { weightKg: number; reps: number };

/**
 * Optional rules on top of the recap's (all off by default, so the recap reads as it always has). The painter Workout
 * Summary (workouts/session-compare.ts) turns them on with SUMMARY_RULES:
 * - asShown: compare what the screen shows: weights through displayWeight (an lb-entered weight viewed in kg goes to
 *   0.5 kg), a distance change too small for the unit (a few metres in miles) is Same, seconds whole; when the shown
 *   weight is equal the reps decide the tone.
 * - bandByReps: a band that isn't helping (band pull-apart, banded row) is measured by reps, never by its "weight".
 * - percentDecimals: the overall percentage's decimals (default 1: "+5.8%").
 */
export type RecapRules = { asShown?: boolean; bandByReps?: boolean; percentDecimals?: number };
export const SUMMARY_RULES: Readonly<RecapRules> = { asShown: true, bandByReps: true, percentDecimals: 0 };

const BAND = /\bband(ed|s)?\b/i;

/** What one exercise did in one log (completed sets; warm-ups and sets done on another exercise before a swap left out). */
export type ExerciseTally = {
  exerciseId: string;
  name: string;
  style: LoadStyle;
  perSide: boolean;
  /** The best set with a weight and reps: the best estimated 1-rep max (assisted: the least help), or null. */
  best: Set_ | null;
  /** The heaviest weight lifted (assisted: the least help), or null. */
  heaviestKg: number | null;
  bestReps: number;
  bestSeconds: number;
  meters: number;
};

/** The estimated 1-rep max of a set (Epley; a single is its own max), in kg. */
const e1rm = (s: Set_) => epley1rm(s.weightKg, s.reps);

/** Each exercise's tally in a log, in workout order (an exercise done twice is added up). */
export function exerciseTallies(log: WorkoutLogDoc): Map<string, ExerciseTally> {
  const out = new Map<string, ExerciseTally>();
  for (const b of log.blocks) {
    // An AMRAP total (70 pull-ups) is not a set: it would read as a "best" (plan section 3). Its reps stay in totalOf.
    if (isAmrap(b)) continue;
    for (const { exercise: e } of liveExercises(b)) {
      const other = doneBeforeSwapSetIds(e);
      const done = e.sets.filter((s) => s.setType !== 'warmup' && s.completedAt !== null && !other.has(s.id));
      if (done.length === 0) continue;
      const style = loadStyleOf(e.exerciseName);
      const t: ExerciseTally = out.get(e.exerciseId) ?? {
        exerciseId: e.exerciseId,
        name: e.exerciseName,
        style,
        perSide: showsWeightPerSide(e),
        best: null,
        heaviestKg: null,
        bestReps: 0,
        bestSeconds: 0,
        meters: 0,
      };
      const weighted = countsWeightTimesReps(e.trackingType);
      for (const s of done) {
        const w = s.actualWeightKg ?? 0;
        const r = s.actualReps ?? 0;
        if (weighted && w > 0 && r > 0) {
          const set = { weightKg: w, reps: r };
          const better = style === 'assisted' ? heavierLift(set, t.best ?? set, style) : e1rm(set) > (t.best ? e1rm(t.best) : 0);
          if (!t.best || better) t.best = set;
          if (t.heaviestKg === null || (style === 'assisted' ? w < t.heaviestKg : w > t.heaviestKg)) t.heaviestKg = w;
        }
        t.bestReps = Math.max(t.bestReps, r);
        t.bestSeconds = Math.max(t.bestSeconds, s.actualDurationS ?? 0);
        t.meters += s.actualDistanceM ?? 0;
      }
      out.set(e.exerciseId, t);
    }
  }
  for (const [id, t] of out) if (metricOf(t) === null) out.delete(id);
  return out;
}

/** How an exercise is measured: its load, else reps, else distance, else time (null: nothing to measure). */
export function metricOf(t: ExerciseTally, rules: RecapRules = {}): RecapMetric | null {
  if (t.best && t.style !== 'assisted' && !(rules.bandByReps && BAND.test(t.name))) return 'load';
  if (t.bestReps > 0) return 'reps';
  if (t.meters > 0) return 'distance';
  if (t.bestSeconds > 0) return 'time';
  return null;
}

/** The exercise's one measure (bars and badge colour): best-set 1RM estimate (kg), best reps, total metres or best seconds. */
export function metricValue(t: ExerciseTally, metric: RecapMetric): number {
  if (metric === 'load') return t.best ? e1rm(t.best) : 0;
  if (metric === 'reps') return t.bestReps;
  if (metric === 'distance') return t.meters;
  return t.bestSeconds;
}

const shown = (kg: number, units: UnitsLike, rules: RecapRules = {}) =>
  Math.round((rules.asShown ? displayWeight(kg, weightUnitOf(units)) : fromKg(kg, weightUnitOf(units))) * 10) / 10;
const signed = (n: number, text: string) => `${n > 0 ? '+' : '−'}${text}`;
const repsText = (n: number) => `${Math.abs(n)} ${Math.abs(n) === 1 ? 'rep' : 'reps'}`;
const weightText = (n: number, units: UnitsLike) => `${groupThousands(String(Math.abs(n)))} ${weightUnitOf(units)}`;

/** The best set as read under the name: "100 lb × 8", "60 lb / side × 8", "12 reps", "1:30", "400 m". */
export function bestText(t: ExerciseTally, units: UnitsLike): string {
  const metric = metricOf(t);
  if (t.best && (metric === 'load' || t.style === 'assisted')) {
    const load = t.perSide && t.style === 'weight' ? formatSideWeight(t.best.weightKg, units, true) : loadText(t.best.weightKg, weightUnitOf(units), t.style);
    return `${load} × ${t.best.reps}`;
  }
  if (metric === 'reps') return repsText(t.bestReps);
  if (metric === 'distance') return formatDistance(t.meters, units);
  return formatDuration(t.bestSeconds);
}

const byDiff = (d: number): RecapTone => (d > 0 ? 'up' : d < 0 ? 'down' : 'same');

/**
 * The badge against the last time: "+10 lb", "+2 reps", "Same", "−20 lb", or "First time" (never done, or measured
 * another way last time: weighted now, bodyweight before). Its colour is the exercise's one measure (metricValue).
 * `rules`: see RecapRules (off by default).
 */
export function recapBadge(cur: ExerciseTally, prev: ExerciseTally | null, units: UnitsLike, rules: RecapRules = {}): RecapBadge {
  const metric = metricOf(cur, rules);
  if (!prev || !metric || metricOf(prev, rules) !== metric) return { text: 'First time', tone: 'first' };
  if (metric === 'load' && cur.best && prev.best) {
    const diff = Math.round((shown(cur.best.weightKg, units, rules) - shown(prev.best.weightKg, units, rules)) * 10) / 10;
    const reps = cur.best.reps - prev.best.reps;
    if (diff === 0 && reps === 0) return { text: 'Same', tone: 'same' };
    const now = metricValue(cur, metric);
    const then = metricValue(prev, metric);
    let tone: RecapTone = now > then ? 'up' : now < then ? 'down' : 'same';
    // As shown: an equal shown weight lets the reps decide; a changed weight with an equal estimate goes by the weight.
    if (rules.asShown) tone = diff === 0 ? byDiff(reps) : now === then ? byDiff(diff) : tone;
    return { text: diff !== 0 ? signed(diff, weightText(diff, units)) : signed(reps, repsText(reps)), tone };
  }
  if (metric === 'reps') {
    const d = cur.bestReps - prev.bestReps;
    if (d !== 0) return { text: signed(d, repsText(d)), tone: byDiff(d) };
    if (cur.style === 'assisted' && cur.best && prev.best) {
      const diff = Math.round((shown(cur.best.weightKg, units, rules) - shown(prev.best.weightKg, units, rules)) * 10) / 10;
      if (diff !== 0) return { text: `${signed(diff, weightText(diff, units))} assist`, tone: diff < 0 ? 'up' : 'down' };
    }
    return { text: 'Same', tone: 'same' };
  }
  if (metric === 'distance') {
    const d = Math.round(cur.meters - prev.meters);
    // As shown: a change below what miles show (a few metres) is the same distance.
    const hidden = rules.asShown && distanceUnitFor(units) === 'mi' && fromMeters(Math.abs(d), 'mi') === 0;
    return d === 0 || hidden ? { text: 'Same', tone: 'same' } : { text: signed(d, formatDistance(Math.abs(d), units)), tone: byDiff(d) };
  }
  const d = rules.asShown ? Math.round(cur.bestSeconds) - Math.round(prev.bestSeconds) : cur.bestSeconds - prev.bestSeconds;
  return d === 0 ? { text: 'Same', tone: 'same' } : { text: signed(d, formatDuration(Math.abs(d))), tone: byDiff(d) };
}

export type RecapExercise = {
  exerciseId: string;
  name: string;
  metric: RecapMetric;
  /** The bars: this time and last time in the one measure (previous null: nothing to compare with, or not known). */
  current: number;
  previous: number | null;
  best: string;
  /** Last time's best set, or null. */
  lastBest: string | null;
  /** Null while the last time isn't known (no signal, or a history that may be cut short). */
  badge: RecapBadge | null;
};

export type RecapTotal = {
  metric: 'load' | 'reps';
  current: number;
  previous: number | null;
  /** "27,780" and "lb" (or "reps"), for the big number. */
  value: string;
  unit: string;
  /** "27,780 lb". */
  text: string;
  previousText: string | null;
  up: boolean;
};

export type RecapOverall = { percent: number; text: string; tone: 'up' | 'down' | 'same' };

export type ProgressRecap = {
  total: RecapTotal | null;
  exercises: RecapExercise[];
  /** Null without a previous time to compare with. */
  overall: RecapOverall | null;
  /** Some exercise has a last time to compare with (the card's "vs. Last Time" and its bars). */
  compared: boolean;
};

/**
 * The client's earlier finished logs as read for the recap. `complete`: they are ALL of them (the read was not cut
 * short), so an exercise missing from them was never done before.
 */
export type RecapHistory = { logs: readonly WorkoutLogDoc[]; complete: boolean };

const finishedMs = (l: WorkoutLogDoc) => Date.parse(l.finishedAt ?? l.lastActivityAt);
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Finished logs before `log`, newest first (never `log` itself). */
function earlierThan(log: WorkoutLogDoc, logs: readonly WorkoutLogDoc[]): WorkoutLogDoc[] {
  const at = finishedMs(log);
  return logs.filter((l) => l.id !== log.id && l.status === 'completed' && finishedMs(l) < at).sort((a, b) => finishedMs(b) - finishedMs(a));
}

/**
 * The last time this workout was done: the same planned workout first, then the same shared "Any time" workout (so a
 * rename does not lose it), else a finished log with the same name.
 */
export function previousComparableLog(log: WorkoutLogDoc, logs: readonly WorkoutLogDoc[]): WorkoutLogDoc | null {
  const before = earlierThan(log, logs);
  return (
    (log.workoutId !== null ? before.find((l) => l.workoutId === log.workoutId) : undefined) ??
    (log.anyTimeWorkoutId ? before.find((l) => l.anyTimeWorkoutId === log.anyTimeWorkoutId) : undefined) ??
    before.find((l) => sameName(l.name, log.name)) ??
    null
  );
}

/** The workout's Total load (kg, the one volume rule) or Total reps (completed, no warm-ups). */
export function totalOf(log: WorkoutLogDoc, metric: 'load' | 'reps'): number {
  if (metric === 'load') return logVolumeKg(log);
  let n = 0;
  for (const b of log.blocks)
    for (const { exercise: e } of liveExercises(b))
      for (const s of e.sets) if (s.setType !== 'warmup' && s.completedAt !== null) n += s.actualReps ?? 0;
  return n;
}

/** A total as the big number reads: { value: "27,780", unit: "lb", text: "27,780 lb" } or "12 reps". */
export function totalText(n: number, metric: 'load' | 'reps', units: UnitsLike): { value: string; unit: string; text: string } {
  if (metric === 'load') {
    const text = formatTotalWeight(n, units);
    const unit = weightUnitOf(units);
    return { value: text.slice(0, -(unit.length + 1)), unit, text };
  }
  const value = groupThousands(String(n));
  const unit = n === 1 ? 'rep' : 'reps';
  return { value, unit, text: `${value} ${unit}` };
}

/**
 * The recap for a finished log. `history` is the client's earlier finished logs (this log is ignored if there), or
 * null while they aren't known: then nothing is compared (no badges, no last-time bars, no percentage).
 */
export function progressRecap(log: WorkoutLogDoc, history: RecapHistory | null, units: UnitsLike, rules: RecapRules = {}): ProgressRecap {
  const before = history ? earlierThan(log, history.logs) : null;
  const talliesBefore = (before ?? []).map(exerciseTallies);
  const exercises: RecapExercise[] = [];
  for (const cur of exerciseTallies(log).values()) {
    const metric = metricOf(cur, rules)!;
    const prev = talliesBefore.find((m) => m.has(cur.exerciseId))?.get(cur.exerciseId) ?? null;
    // Not found and the history may be cut short: unknown, never "First time".
    const known = history !== null && (prev !== null || history.complete);
    const badge = known ? recapBadge(cur, prev, units, rules) : null;
    const previous = badge && badge.tone !== 'first' && prev ? metricValue(prev, metric) : null;
    exercises.push({
      exerciseId: cur.exerciseId,
      name: cur.name,
      metric,
      current: metricValue(cur, metric),
      previous: previous !== null && previous > 0 ? previous : null,
      best: bestText(cur, units),
      lastBest: prev ? bestText(prev, units) : null,
      badge,
    });
  }
  const compared = exercises.some((e) => e.previous !== null);

  const volume = logVolumeKg(log);
  const metric: 'load' | 'reps' | null = volume > 0 ? 'load' : totalOf(log, 'reps') > 0 ? 'reps' : null;
  if (!metric) return { total: null, exercises, overall: null, compared };
  const comparable = before ? previousComparableLog(log, before) : null;
  const current = totalOf(log, metric);
  const prevRaw = comparable ? totalOf(comparable, metric) : 0;
  const previous = prevRaw > 0 ? prevRaw : null;
  const total: RecapTotal = {
    metric,
    current,
    previous,
    ...totalText(current, metric, units),
    previousText: previous !== null ? totalText(previous, metric, units).text : null,
    up: previous !== null && current > previous,
  };
  return { total, exercises, overall: previous !== null ? overallChange(current, previous, rules.percentDecimals) : null, compared };
}

/** "+5.8%", "−3.2%", "0%": the total against last time, to `decimals` (default one); null when last time had none. */
export function overallChange(current: number, previous: number, decimals = 1): RecapOverall | null {
  if (!(previous > 0)) return null;
  const f = 10 ** decimals;
  const percent = Math.round(((current - previous) / previous) * (100 * f)) / f;
  if (percent === 0) return { percent: 0, text: '0%', tone: 'same' };
  return { percent, text: `${percent > 0 ? '+' : '−'}${Math.abs(percent)}%`, tone: percent > 0 ? 'up' : 'down' };
}

/**
 * "Heaviest yet": the exercises whose heaviest weight in `log` is a true all-time max, strictly more than every
 * earlier workout's heaviest (assisted: strictly less help), with at least one earlier workout. More reps at the same
 * weight is not a weight record. `history` is each exercise's strength series (the Progress tab's, oldest first).
 * Assisted: 0 help is the least there is, but the series has no point for it, so `zeroHelp` (zeroHelpAll) says when it was
 * done: the first time is a record, nothing after it is. Without `zeroHelp` an assisted exercise claims nothing.
 */
export function weightRecords(
  log: WorkoutLogDoc,
  history: ReadonlyMap<string, readonly StrengthPoint[]> | null,
  timeZone: string,
  zeroHelp: ZeroHelp | null = null,
): Set<string> {
  const out = new Set<string>();
  if (!history) return out;
  const day = localDay(log.finishedAt ?? log.lastActivityAt, timeZone);
  const noHelp = zeroHelpExercises(log);
  for (const t of exerciseTallies(log).values()) {
    const zeroNow = noHelp.has(t.exerciseId);
    if (t.heaviestKg === null && !zeroNow) continue;
    if (t.style === 'assisted' && (!zeroHelp || (zeroHelp[t.exerciseId] ?? []).some((z) => isEarlierPoint(z, log, day)))) continue;
    const earlier = (history.get(t.exerciseId) ?? []).filter((p) => isEarlierPoint(p, log, day));
    if (earlier.length === 0) continue;
    if (zeroNow || t.heaviestKg === null) {
      out.add(t.exerciseId);
      continue;
    }
    const kgs = earlier.map((p) => (p.heaviestSet ?? p.bestSet).weightKg);
    // The best that stands, oldest first, as the stored records build it: rounding-sized steps don't move it. Assisted:
    // less help is better, so compare with the signs flipped.
    const sign = t.style === 'assisted' ? -1 : 1;
    const standing = kgs.map((kg) => kg * sign).reduce((best, kg) => (beatsWeight(kg, best) ? kg : best));
    const record = beatsWeight(t.heaviestKg * sign, standing);
    if (record) out.add(t.exerciseId);
  }
  return out;
}
