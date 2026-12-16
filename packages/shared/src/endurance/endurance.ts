import { CARDIO_TRACKING_TYPES } from '../exercises/tracking';
import { fromMeters, type DistanceUnit } from '../units/units';

/** One endurance tier. Ids and thresholds only: names and art belong to the UI layer. */
export interface EnduranceTier {
  id: string;
  /** Display label (owner-approved names). */
  label: string;
  /** Cumulative km needed to reach the tier. */
  thresholdKm: number;
}

/** The 11 tiers, Rookie to Immortal (owner-approved thresholds, 15 Dec 2026). */
export const ENDURANCE_TIERS: readonly EnduranceTier[] = [
  { id: 'rookie', label: 'Rookie', thresholdKm: 1 },
  { id: 'challenger', label: 'Challenger', thresholdKm: 5 },
  { id: 'contender', label: 'Contender', thresholdKm: 10 },
  { id: 'competitor', label: 'Competitor', thresholdKm: 25 },
  { id: 'endurance', label: 'Endurance', thresholdKm: 50 },
  { id: 'elite', label: 'Elite', thresholdKm: 100 },
  { id: 'champion', label: 'Champion', thresholdKm: 250 },
  { id: 'legend', label: 'Legend', thresholdKm: 500 },
  { id: 'unstoppable', label: 'Unstoppable', thresholdKm: 1000 },
  { id: 'icon', label: 'Icon', thresholdKm: 2500 },
  { id: 'immortal', label: 'Immortal', thresholdKm: 5000 },
];

/**
 * Exercises count by tracking type, not by name: 'distance' plus every cardio
 * type (cardio, cardio_incline, cardio_level; Stairmaster is cardio_level and
 * logs distance). weight_distance (sled, yoke) is OUT until the owner decides.
 */
export const COUNTED_TRACKING_TYPES: readonly string[] = ['distance', ...CARDIO_TRACKING_TYPES];

/** True when an exercise's tracking type counts toward endurance. */
export function countsTowardEndurance(trackingType: string): boolean {
  return COUNTED_TRACKING_TYPES.includes(trackingType);
}

/** Largest single-entry distance accepted (400 km); anything above is a typo and is ignored. */
export const MAX_ENTRY_DISTANCE_M = 400_000;

/** A usable distance: finite, above 0 and within the cap; otherwise null (missing). */
export function validDistanceM(d: number | null | undefined): number | null {
  return typeof d === 'number' && Number.isFinite(d) && d > 0 && d <= MAX_ENTRY_DISTANCE_M ? d : null;
}

/** A distance entry from any source: a logged set or an Apple Health import. */
export interface DistanceEntry {
  id: string;
  source: 'manual' | 'apple_health';
  /**
   * The exercise's resolved kind: libraryKind(tracking_type, tracking_type_v2), so sled/yoke rows read
   * 'weight_distance' rather than their older 'distance' fallback. Only COUNTED_TRACKING_TYPES count.
   */
  trackingType: string;
  /** Start time, epoch ms. */
  startMs: number;
  /** Duration in seconds, or null when unknown. */
  durationS: number | null;
  distanceM: number | null;
  /** Apple Health workout id, to collapse the same import appearing twice. */
  externalId?: string;
}

/** With no duration on a side, starts this close count as the same activity. */
export const DUPLICATE_START_WINDOW_MS = 15 * 60 * 1000;
/** Distances within this share of the larger one count as the same effort. */
export const DUPLICATE_DISTANCE_TOLERANCE = 0.3;
/** Time overlap needed, as a share of the shorter activity. */
export const DUPLICATE_MIN_OVERLAP = 0.5;

function validDuration(s: number | null): number | null {
  return s !== null && Number.isFinite(s) && s > 0 ? s * 1000 : null;
}

/**
 * Apple Health double-count rule (not in the spec; needs owner approval).
 * Pure matching only: nothing is imported yet. An Apple Health workout is a
 * duplicate of a manual entry when BOTH sides have a valid distance, the
 * distances are within 30% of the larger, and the times match: the overlap is
 * at least 50% of the shorter activity, or, when either duration is missing,
 * the starts are within 15 minutes. Workouts only, never daily totals.
 */
export function isAppleHealthDuplicate(imported: DistanceEntry, manual: DistanceEntry): boolean {
  if (imported.source !== 'apple_health' || manual.source !== 'manual') return false;
  const a = validDistanceM(imported.distanceM);
  const b = validDistanceM(manual.distanceM);
  if (a === null || b === null) return false;
  if (Math.abs(a - b) / Math.max(a, b) > DUPLICATE_DISTANCE_TOLERANCE) return false;
  const da = validDuration(imported.durationS);
  const db = validDuration(manual.durationS);
  if (da === null || db === null) return Math.abs(imported.startMs - manual.startMs) <= DUPLICATE_START_WINDOW_MS;
  const overlap = Math.min(imported.startMs + da, manual.startMs + db) - Math.max(imported.startMs, manual.startMs);
  return overlap >= DUPLICATE_MIN_OVERLAP * Math.min(da, db);
}

/**
 * Entries with Apple Health duplicates removed. Matching is 1:1: each manual
 * entry cancels at most one import, so one manual run never hides two imports.
 * The same Apple Health workout id appearing twice counts once. Manual wins.
 */
export function dedupeDistanceEntries(entries: readonly DistanceEntry[]): DistanceEntry[] {
  const manual = entries.filter((e) => e.source === 'manual');
  const used = new Set<string>();
  const seenIds = new Set<string>();
  return entries.filter((e) => {
    if (e.source === 'manual') return true;
    if (e.externalId !== undefined) {
      if (seenIds.has(e.externalId)) return false;
      seenIds.add(e.externalId);
    }
    const m = manual.find((x) => !used.has(x.id) && isAppleHealthDuplicate(e, x));
    if (!m) return true;
    used.add(m.id);
    return false;
  });
}

/**
 * Cumulative distance in metres across counted entries (see
 * COUNTED_TRACKING_TYPES). Missing, non-finite, non-positive or over-cap
 * distances count 0.
 */
export function cumulativeDistanceM(entries: readonly DistanceEntry[]): number {
  return dedupeDistanceEntries(entries.filter((e) => countsTowardEndurance(e.trackingType))).reduce(
    (sum, e) => sum + (validDistanceM(e.distanceM) ?? 0),
    0,
  );
}

export interface EnduranceProgress {
  totalM: number;
  /** Highest tier reached, or null below the first threshold. */
  current: EnduranceTier | null;
  /** The next tier to reach, or null at the top. */
  next: EnduranceTier | null;
  /** Metres still to go to the next tier; 0 at the top. */
  remainingM: number;
  /** 0 to 1 within the current band (1 at the top). */
  fraction: number;
}

/** Tier, next tier and distance left for a cumulative total in metres. */
export function enduranceProgress(totalM: number): EnduranceProgress {
  const total = Number.isFinite(totalM) && totalM > 0 ? totalM : 0;
  const reached = ENDURANCE_TIERS.filter((t) => total >= t.thresholdKm * 1000);
  const current = reached.length > 0 ? reached[reached.length - 1]! : null;
  const next = ENDURANCE_TIERS[reached.length] ?? null;
  if (!next) return { totalM: total, current, next: null, remainingM: 0, fraction: 1 };
  const from = current ? current.thresholdKm * 1000 : 0;
  const to = next.thresholdKm * 1000;
  return { totalM: total, current, next, remainingM: to - total, fraction: (total - from) / (to - from) };
}

/** Remaining distance in the viewer's unit (km thresholds, converted for mi users). */
export function remainingInUnit(progress: EnduranceProgress, unit: DistanceUnit): number {
  return fromMeters(progress.remainingM, unit);
}

/** A tier's threshold in the viewer's unit (km tiers converted for mi; whether mi uses round numbers is an owner decision). */
export function tierThresholdInUnit(tier: EnduranceTier, unit: DistanceUnit): number {
  return fromMeters(tier.thresholdKm * 1000, unit);
}
