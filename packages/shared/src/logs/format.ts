// Display text for logs, in the viewer's units. Pure, shared by the phone and the dashboard.
import { toTrackingType } from '../exercises/tracking';
import type { TrackingType } from '../exercises/tracking';
import { formatDistance, formatDuration, formatSideWeight, formatTotalWeight } from '../units/units';
import type { UnitsLike } from '../units/units';
import { formatSetTarget, targetFieldsFor } from '../workouts/targets';
import { formatIncline, formatLevel } from '../workouts/cardio';
import type { PerSide } from '../exercises/tracking';
import { isCardio } from '../exercises/tracking';
import type { SetType } from '../workouts/schema';
import type { LogExerciseDoc, LogSetTarget } from './schema';
import type { SetValues } from './prefill';

/** Display options for a log exercise: Weight per side reads every weight as "60 lb / side". */
export type WeightOpts = {
  weightPerSide?: boolean | undefined;
  /** With weightPerSide: a dumbbell or kettlebell exercise, read "8 lb each" (WB4) instead of "/ side". */
  weightEach?: boolean | undefined;
  /** The library's per-side wording: "12 reps per leg". */
  perSide?: PerSide | null | undefined;
  /** Results of an assisted exercise: its weight is help, so it reads "40 lb assist". */
  assist?: boolean | undefined;
};

/** A log set's target snapshot, worded exactly like the planned workout ("8–10 reps · 135 lb"). */
export function formatLogSetTarget(target: LogSetTarget, trackingType: TrackingType, units: UnitsLike, opts: WeightOpts = {}): string {
  return formatSetTarget(
    {
      toFailure: target.toFailure,
      targetRepsMin: target.repsMin,
      targetRepsMax: target.repsMax,
      targetWeightKg: target.weightKg,
      targetDurationS: target.durationS,
      targetDistanceM: target.distanceM,
      targetInclinePct: target.inclinePct ?? null,
      targetLevel: target.level ?? null,
    },
    trackingType,
    units,
    opts,
  );
}

export type ResultSet = {
  setType: SetType;
  actualReps: number | null;
  actualWeightKg: number | null;
  actualDurationS: number | null;
  actualDistanceM: number | null;
  /** Cardio with incline only; missing on sets from before cardio. */
  actualInclinePct?: number | null | undefined;
  /** Cardio with a machine level only; missing on sets from before cardio. */
  actualLevel?: number | null | undefined;
  /** The plan's weight for this set in that session; missing from an older server's or an offline copy's rows. */
  targetWeightKg?: number | null | undefined;
};

const reps = (n: number) => `${n} ${n === 1 ? 'rep' : 'reps'}`;

function resultText(s: ResultSet, trackingType: TrackingType, units: UnitsLike, opts: WeightOpts = {}): string | null {
  const formatWeight = (kg: number, u: UnitsLike) => `${formatSideWeight(kg, u, opts.weightPerSide, opts.weightEach)}${opts.assist ? ' assist' : ''}`;
  // A type this build doesn't know (a newer server's) is worded as the fallback.
  switch (toTrackingType(trackingType)) {
    case 'weight_reps':
      if (s.actualWeightKg !== null && s.actualReps !== null) return `${formatWeight(s.actualWeightKg, units)} × ${s.actualReps}`;
      if (s.actualReps !== null) return reps(s.actualReps);
      if (s.actualWeightKg !== null) return formatWeight(s.actualWeightKg, units);
      return null;
    case 'reps':
      return s.actualReps !== null ? reps(s.actualReps) : null;
    case 'time':
      return s.actualDurationS !== null ? formatDuration(s.actualDurationS) : null;
    case 'distance':
      return s.actualDistanceM !== null ? formatDistance(s.actualDistanceM, units) : null;
    // Cardio: "30:00 · 3 km · 5% incline".
    case 'cardio':
    case 'cardio_incline':
    case 'cardio_level': {
      const parts: string[] = [];
      if (s.actualDurationS !== null) parts.push(formatDuration(s.actualDurationS));
      if (s.actualDistanceM !== null) parts.push(formatDistance(s.actualDistanceM, units));
      if (trackingType === 'cardio_incline' && s.actualInclinePct !== null && s.actualInclinePct !== undefined) {
        parts.push(`${formatIncline(s.actualInclinePct)} incline`);
      }
      if (trackingType === 'cardio_level' && s.actualLevel !== null && s.actualLevel !== undefined) parts.push(formatLevel(s.actualLevel));
      return parts.length > 0 ? parts.join(' · ') : null;
    }
    // A load moved over a distance (sled push, yoke walk): "60 lb × 40 m".
    case 'weight_distance':
      if (s.actualWeightKg !== null && s.actualDistanceM !== null) {
        return `${formatWeight(s.actualWeightKg, units)} × ${formatDistance(s.actualDistanceM, units)}`;
      }
      if (s.actualDistanceM !== null) return formatDistance(s.actualDistanceM, units);
      if (s.actualWeightKg !== null) return formatWeight(s.actualWeightKg, units);
      return null;
    case 'weight_time': {
      const parts: string[] = [];
      if (s.actualWeightKg !== null) parts.push(formatWeight(s.actualWeightKg, units));
      if (s.actualDurationS !== null) parts.push(formatDuration(s.actualDurationS));
      return parts.length > 0 ? parts.join(' · ') : null;
    }
    // A workout exercise's own measurements (weight only, reps and time, all three): "135 lb × 8 · 0:45".
    case 'weight':
    case 'reps_time':
    case 'weight_reps_time': {
      const fields = targetFieldsFor(trackingType);
      const parts: string[] = [];
      const w = fields.includes('weight') ? s.actualWeightKg : null;
      const r = fields.includes('reps') ? s.actualReps : null;
      if (w !== null && r !== null) parts.push(`${formatWeight(w, units)} × ${r}`);
      else if (w !== null) parts.push(formatWeight(w, units));
      else if (r !== null) parts.push(reps(r));
      if (fields.includes('duration') && s.actualDurationS !== null) parts.push(formatDuration(s.actualDurationS));
      return parts.length > 0 ? parts.join(' · ') : null;
    }
  }
}

/**
 * "Last time: 135 lb × 8" from the completed sets of the most recent log, using the first set that is not a
 * warm-up. Null when there is nothing worth showing (the line is then hidden).
 */
export function formatLastResult(
  sets: readonly ResultSet[],
  trackingType: TrackingType,
  units: UnitsLike,
  opts: WeightOpts = {},
): string | null {
  const first = sets.find((s) => s.setType !== 'warmup');
  if (!first) return null;
  const text = resultText(first, trackingType, units, opts);
  return text === null ? null : `Last time: ${text}`;
}

/** A workout's length for people: "53 min", "1 h", "1 h 5 min". Never below 1 min. */
export function formatLogDuration(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** formatLogDuration for a narrow stat tile: "53 min", "1h", "4h 10m". */
export function formatLogDurationShort(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/**
 * A workout's total volume (logVolumeKg) in the viewer's units, as a whole number with thousands grouped:
 * "8,420 lb lifted". Rounded once, from the unrounded conversion. The grouping is a regex rather than
 * toLocaleString, so the phone (Hermes) and the dashboard (Workers) always print the same text.
 */
export function formatLogVolume(volumeKg: number, units: UnitsLike): string {
  return `${formatTotalWeight(volumeKg, units)} lifted`;
}

/**
 * One set's numbers as text ("135 lb × 8", "8 reps", "0:45", "1.5 mi"; "60 lb / side × 12" for Weight per side), or
 * null when nothing is filled in.
 */
export function formatResult(v: SetValues, trackingType: TrackingType, units: UnitsLike, opts: WeightOpts = {}): string | null {
  return resultText(
    {
      setType: 'normal',
      actualReps: v.reps,
      actualWeightKg: v.weightKg,
      actualDurationS: v.durationS,
      actualDistanceM: v.distanceM,
      actualInclinePct: v.inclinePct ?? null,
      actualLevel: v.level ?? null,
    },
    trackingType,
    units,
    opts,
  );
}

type SetsOf = { sets: ReadonlyArray<Pick<LogExerciseDoc['sets'][number], 'setType'>>; trackingType?: TrackingType };
/** What planSummary and coachLine read: a log exercise, or one of its substitute options (sets without results). */
type PlanOf = {
  sets: ReadonlyArray<Pick<LogExerciseDoc['sets'][number], 'setType' | 'target'>>;
  trackingType: TrackingType;
  weightPerSide?: boolean | undefined;
  weightEach?: boolean | undefined;
  perSide?: PerSide | null | undefined;
};

// No weightEach given: the app's wording decides (setPerSideWording).
const sideOf = (ex: PlanOf): WeightOpts => ({
  weightPerSide: ex.weightPerSide === true,
  ...(ex.weightEach !== undefined ? { weightEach: ex.weightEach } : {}),
  ...(ex.perSide ? { perSide: ex.perSide } : {}),
});

/**
 * "Set 2 of 3", "Warm-up 1 of 2" or "Drop 1 of 2". Sets count working sets only; drops count within their group.
 * Cardio reads "Session" when it is one row, else "Interval 2 of 3".
 */
export function stepName(ex: SetsOf, setIndex: number): string {
  const sets = ex.sets;
  if (isCardio(ex.trackingType)) {
    return sets.length <= 1 ? 'Session' : `Interval ${Math.min(setIndex + 1, sets.length)} of ${sets.length}`;
  }
  const type = sets[setIndex]?.setType ?? 'normal';
  if (type === 'drop') {
    let start = setIndex;
    while (start > 0 && sets[start - 1]!.setType === 'drop') start -= 1;
    let end = setIndex;
    while (end + 1 < sets.length && sets[end + 1]!.setType === 'drop') end += 1;
    return `Drop ${setIndex - start + 1} of ${end - start + 1}`;
  }
  const same = sets.filter((s) => s.setType === type).length;
  const n = sets.slice(0, setIndex + 1).filter((s) => s.setType === type).length;
  return `${type === 'warmup' ? 'Warm-up' : 'Set'} ${n} of ${same}`;
}

/** The working sets' shared target as text, or null when they differ or there is nothing to say. */
function sharedTarget(ex: PlanOf, units: UnitsLike): string | null {
  const working = ex.sets.filter((s) => s.setType === 'normal');
  const first = working[0];
  if (!first) return null;
  const text = formatLogSetTarget(first.target, ex.trackingType, units, sideOf(ex));
  if (text === '—') return null;
  const same = working.every((s) => formatLogSetTarget(s.target, ex.trackingType, units, sideOf(ex)) === text);
  return same ? text : null;
}

/**
 * "3 × 10 reps · 50 lb" when the working sets share one target, else "3 sets" ("1 set"); null with no working sets.
 * An exercise the coach left open reads "3 sets · your pick", and reps with no weight "3 × 12 reps · weight your pick"
 * (board WB3: the client picks, from their last time).
 */
export function planSummary(ex: PlanOf, units: UnitsLike): string | null {
  const count = ex.sets.filter((s) => s.setType === 'normal').length;
  if (count === 0) return null;
  if (isCardio(ex.trackingType)) return cardioPlanSummary(ex, count, units);
  const sets = `${count} ${count === 1 ? 'set' : 'sets'}`;
  const pick = openPick(ex.sets.map((s) => s.target), ex.trackingType);
  if (pick === 'all') return `${sets} · your pick`;
  const shared = sharedTarget(ex, units);
  const base = shared !== null ? `${count} × ${shared}` : sets;
  return pick === 'weight' ? `${base} · weight your pick` : base;
}

/**
 * Cardio: "30:00 · 3 km · 5% incline" for one session (null with no target), "3 intervals · 2:00 · 0.4 km" when they
 * share a target, else "3 intervals". Never "sets".
 */
function cardioPlanSummary(ex: PlanOf, count: number, units: UnitsLike): string | null {
  const shared = sharedTarget(ex, units);
  if (count === 1) return shared;
  const intervals = `${count} intervals`;
  return shared !== null ? `${intervals} · ${shared}` : intervals;
}

/**
 * What the coach left to the client (board WB3): 'all' when no set has any target, 'weight' when an exercise that
 * measures weight and reps has reps but no weight in any set, else null.
 */
export function openPick(
  targets: ReadonlyArray<Pick<LogSetTarget, 'repsMin' | 'repsMax' | 'weightKg' | 'durationS' | 'distanceM' | 'toFailure'>>,
  trackingType: TrackingType,
): 'all' | 'weight' | null {
  if (targets.length === 0) return null;
  const fields = targetFieldsFor(trackingType);
  const has = (t: (typeof targets)[number]) =>
    (fields.includes('reps') && (t.repsMin !== null || t.repsMax !== null || t.toFailure)) ||
    (fields.includes('weight') && t.weightKg !== null) ||
    (fields.includes('duration') && t.durationS !== null) ||
    (fields.includes('distance') && t.distanceM !== null);
  if (!targets.some(has)) return 'all';
  if (fields.includes('weight') && fields.includes('reps') && targets.every((t) => t.weightKg === null)) return 'weight';
  return null;
}

/** The coach's line under a set: the whole plan on a working set when it is uniform, else this set's own target. */
export function coachLine(ex: PlanOf, setIndex: number, units: UnitsLike): string | null {
  const set = ex.sets[setIndex];
  if (!set) return null;
  const plan = set.setType === 'normal' && sharedTarget(ex, units) !== null ? planSummary(ex, units) : null;
  if (plan !== null) return `Coach: ${plan}`;
  const own = formatLogSetTarget(set.target, ex.trackingType, units, sideOf(ex));
  return own === '—' ? null : `Coach: ${own}`;
}
