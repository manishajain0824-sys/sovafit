import { loadStyleOf, type LoadStyle } from '../awards/load-style';
import { epley1rm, heavierLift } from '../awards/prs';
import { liveExercises } from '../logs/flow';
import type { WorkoutLogDoc } from '../logs/schema';
import { logVolumeKg } from '../logs/summary';
import { formatDistance, formatDuration, formatSideWeight, formatTotalWeight, fromKg, groupThousands, weightUnitOf, type UnitsLike } from '../units/units';
import { showsWeightPerSide } from '../workouts/measurements';
import { countsWeightTimesReps } from '../workouts/targets';
import { loadText } from './heaviest';

/**
 * The workout summary's progress recap (head coach #46, 9 Dec 2026): the workout's total load against the previous
 * time the same workout was done, each exercise against the last time it was done (two bars and a short badge), and
 * one overall percentage. Everything comes from completed, non-warm-up sets. Pure, so it is unit tested.
 *
 * Each exercise is measured by what it logs: weight × reps (its volume) for loaded lifts; total reps for bodyweight
 * and assisted moves; distance, else time, for carries, holds and cardio. The badge reads the best set, and a lighter
 * weight done for more reps is judged by the estimated 1-rep max of the two sets, so trading weight for reps is not
 * automatically a step back.
 */

export type RecapMetric = 'load' | 'reps' | 'time' | 'distance';
export type RecapTone = 'up' | 'down' | 'same' | 'first';
export type RecapBadge = { text: string; tone: RecapTone };

/** What one exercise did in one log (completed sets, warm-ups left out). */
export type ExerciseTally = {
  exerciseId: string;
  name: string;
  style: LoadStyle;
  perSide: boolean;
  /** Σ weight × reps over sets with both (kg). */
  volumeKg: number;
  /** The heaviest set with a weight and reps (less help when assisted), or null. */
  top: { weightKg: number; reps: number } | null;
  reps: number;
  bestReps: number;
  seconds: number;
  bestSeconds: number;
  meters: number;
};

/** Each exercise's tally in a log, in workout order (an exercise done twice is added up). */
export function exerciseTallies(log: WorkoutLogDoc): Map<string, ExerciseTally> {
  const out = new Map<string, ExerciseTally>();
  for (const b of log.blocks) {
    for (const { exercise: e } of liveExercises(b)) {
      const done = e.sets.filter((s) => s.setType !== 'warmup' && s.completedAt !== null);
      if (done.length === 0) continue;
      const style = loadStyleOf(e.exerciseName);
      const t = out.get(e.exerciseId) ?? {
        exerciseId: e.exerciseId,
        name: e.exerciseName,
        style,
        perSide: showsWeightPerSide(e),
        volumeKg: 0,
        top: null,
        reps: 0,
        bestReps: 0,
        seconds: 0,
        bestSeconds: 0,
        meters: 0,
      };
      const weighted = countsWeightTimesReps(e.trackingType);
      for (const s of done) {
        const w = s.actualWeightKg ?? 0;
        const r = s.actualReps ?? 0;
        if (weighted && w > 0 && r > 0) {
          t.volumeKg += w * r;
          const set = { weightKg: w, reps: r };
          if (!t.top || heavierLift(set, t.top, style)) t.top = set;
        }
        t.reps += r;
        t.bestReps = Math.max(t.bestReps, r);
        t.seconds += s.actualDurationS ?? 0;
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
export function metricOf(t: ExerciseTally): RecapMetric | null {
  if (t.top && t.style !== 'assisted') return 'load';
  if (t.reps > 0) return 'reps';
  if (t.meters > 0) return 'distance';
  if (t.seconds > 0) return 'time';
  return null;
}

/** The tally's number for a metric (kg, reps, seconds or metres). */
export function metricValue(t: ExerciseTally, metric: RecapMetric): number {
  if (metric === 'load') return Math.round(t.volumeKg * 10) / 10;
  if (metric === 'reps') return t.reps;
  if (metric === 'distance') return t.meters;
  return t.seconds;
}

const shown = (kg: number, units: UnitsLike) => Math.round(fromKg(kg, weightUnitOf(units)) * 10) / 10;
const signed = (n: number, text: string) => `${n > 0 ? '+' : '−'}${text}`;
const repsText = (n: number) => `${Math.abs(n)} ${Math.abs(n) === 1 ? 'rep' : 'reps'}`;
const weightText = (n: number, units: UnitsLike) => `${groupThousands(String(Math.abs(n)))} ${weightUnitOf(units)}`;
/** A heavier set's estimated max counts as kept when within this share of the last one. */
const EVEN_SHARE = 0.02;

/** The best set as read under the name: "100 lb × 8", "60 lb / side × 8", "12 reps", "1:30", "400 m". */
export function bestText(t: ExerciseTally, units: UnitsLike): string {
  const metric = metricOf(t);
  if (t.top && (metric === 'load' || t.style === 'assisted')) {
    const load = t.perSide && t.style === 'weight' ? formatSideWeight(t.top.weightKg, units, true) : loadText(t.top.weightKg, weightUnitOf(units), t.style);
    return `${load} × ${t.top.reps}`;
  }
  if (metric === 'reps') return repsText(t.bestReps);
  if (metric === 'distance') return formatDistance(t.meters, units);
  return formatDuration(t.bestSeconds);
}

/**
 * The badge against the last time: "+10 lb", "+2 reps", "Same", "−20 lb", "First time". Up and down are progress,
 * not direction: less help on an assisted lift is up.
 */
export function recapBadge(cur: ExerciseTally, prev: ExerciseTally | null, units: UnitsLike): RecapBadge {
  if (!prev) return { text: 'First time', tone: 'first' };
  const metric = metricOf(cur);
  if (cur.top && prev.top && (metric === 'load' || cur.style === 'assisted')) {
    const diff = Math.round((shown(cur.top.weightKg, units) - shown(prev.top.weightKg, units)) * 10) / 10;
    const reps = cur.top.reps - prev.top.reps;
    if (cur.style === 'assisted' && diff !== 0) return { text: `${signed(diff, weightText(diff, units))} assist`, tone: diff < 0 ? 'up' : 'down' };
    if (diff > 0) return { text: signed(diff, weightText(diff, units)), tone: 'up' };
    if (diff === 0) return reps === 0 ? { text: 'Same', tone: 'same' } : { text: signed(reps, repsText(reps)), tone: reps > 0 ? 'up' : 'down' };
    // Lighter: more reps can make up for it (judged by the two sets' estimated 1-rep max).
    if (reps > 0) {
      const now = epley1rm(cur.top.weightKg, cur.top.reps);
      const then = epley1rm(prev.top.weightKg, prev.top.reps);
      if (now >= then) return { text: signed(reps, repsText(reps)), tone: 'up' };
      if (now >= then * (1 - EVEN_SHARE)) return { text: signed(reps, repsText(reps)), tone: 'same' };
    }
    return { text: signed(diff, weightText(diff, units)), tone: 'down' };
  }
  if (metric === 'load') return { text: 'New', tone: 'first' }; // weighted now, none last time
  if (metric === 'reps') {
    const d = cur.bestReps - prev.bestReps;
    return d === 0 ? { text: 'Same', tone: 'same' } : { text: signed(d, repsText(d)), tone: d > 0 ? 'up' : 'down' };
  }
  if (metric === 'distance') {
    const d = Math.round(cur.meters - prev.meters);
    return d === 0 ? { text: 'Same', tone: 'same' } : { text: signed(d, formatDistance(Math.abs(d), units)), tone: d > 0 ? 'up' : 'down' };
  }
  const d = cur.bestSeconds - prev.bestSeconds;
  return d === 0 ? { text: 'Same', tone: 'same' } : { text: signed(d, formatDuration(Math.abs(d))), tone: d > 0 ? 'up' : 'down' };
}

export type RecapExercise = {
  exerciseId: string;
  name: string;
  metric: RecapMetric;
  /** The bars: this time and last time in the metric (null: no last time, or not known). */
  current: number;
  previous: number | null;
  best: string;
  /** Last time's best set, or null. */
  lastBest: string | null;
  /** Null while earlier workouts aren't known (no signal). */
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
};

const finishedAt = (l: WorkoutLogDoc) => l.finishedAt ?? l.lastActivityAt;
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Finished logs before `log`, newest first (never `log` itself). */
function earlierThan(log: WorkoutLogDoc, logs: readonly WorkoutLogDoc[]): WorkoutLogDoc[] {
  const at = finishedAt(log);
  return logs
    .filter((l) => l.id !== log.id && l.status === 'completed' && finishedAt(l) < at)
    .sort((a, b) => finishedAt(b).localeCompare(finishedAt(a)));
}

/** The last time this workout was done: the same planned workout, or a finished log with the same name. */
export function previousComparableLog(log: WorkoutLogDoc, logs: readonly WorkoutLogDoc[]): WorkoutLogDoc | null {
  return earlierThan(log, logs).find((l) => (log.workoutId !== null && l.workoutId === log.workoutId) || sameName(l.name, log.name)) ?? null;
}

function totalOf(log: WorkoutLogDoc, metric: 'load' | 'reps'): number {
  if (metric === 'load') return logVolumeKg(log);
  let n = 0;
  for (const t of exerciseTallies(log).values()) n += t.reps;
  return n;
}

function totalText(n: number, metric: 'load' | 'reps', units: UnitsLike): { value: string; unit: string; text: string } {
  if (metric === 'load') {
    const text = formatTotalWeight(n, units);
    const unit = weightUnitOf(units);
    return { value: text.slice(0, -(unit.length + 1)), unit, text };
  }
  const value = groupThousands(String(n));
  return { value, unit: n === 1 ? 'rep' : 'reps', text: `${value} ${n === 1 ? 'rep' : 'reps'}` };
}

/**
 * The recap for a finished log. `earlier` is the client's earlier finished logs (any order; this log is ignored if
 * there), or null while they aren't known: then nothing is compared (no badges, no last-time bars, no percentage).
 */
export function progressRecap(log: WorkoutLogDoc, earlier: readonly WorkoutLogDoc[] | null, units: UnitsLike): ProgressRecap {
  const before = earlier ? earlierThan(log, earlier) : null;
  const talliesBefore = (before ?? []).map(exerciseTallies);
  const lastTally = (id: string): ExerciseTally | null => talliesBefore.find((m) => m.has(id))?.get(id) ?? null;
  const exercises: RecapExercise[] = [];
  for (const cur of exerciseTallies(log).values()) {
    const metric = metricOf(cur)!;
    const prev = before ? lastTally(cur.exerciseId) : null;
    const previous = prev ? metricValue(prev, metric) : null;
    exercises.push({
      exerciseId: cur.exerciseId,
      name: cur.name,
      metric,
      current: metricValue(cur, metric),
      previous: previous && previous > 0 ? previous : null,
      best: bestText(cur, units),
      lastBest: prev ? bestText(prev, units) : null,
      badge: before ? recapBadge(cur, prev, units) : null,
    });
  }

  const volume = logVolumeKg(log);
  const metric: 'load' | 'reps' | null = volume > 0 ? 'load' : exercises.some((e) => e.metric === 'reps') ? 'reps' : null;
  if (!metric) return { total: null, exercises, overall: null };
  const comparable = before ? previousComparableLog(log, before) : null;
  const current = totalOf(log, metric);
  const prevRaw = comparable ? totalOf(comparable, metric) : 0;
  const previous = prevRaw > 0 ? prevRaw : null;
  const now = totalText(current, metric, units);
  const total: RecapTotal = {
    metric,
    current,
    previous,
    ...now,
    previousText: previous !== null ? totalText(previous, metric, units).text : null,
    up: previous !== null && current > previous,
  };
  return { total, exercises, overall: previous !== null ? overallChange(current, previous) : null };
}

/** "+5.8%", "−3.2%", "0%": the total against last time, to one decimal. */
export function overallChange(current: number, previous: number): RecapOverall {
  const percent = Math.round(((current - previous) / previous) * 1000) / 10;
  if (percent === 0) return { percent: 0, text: '0%', tone: 'same' };
  return { percent, text: `${percent > 0 ? '+' : '−'}${Math.abs(percent)}%`, tone: percent > 0 ? 'up' : 'down' };
}
