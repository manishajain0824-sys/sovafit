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
 * PLACEHOLDER, NOT CONFIRMED: metres climbed per stair-master floor. Luis's
 * chat will confirm the real value; change it here only.
 */
export const STAIR_FLOOR_DISTANCE_M = 3;

/**
 * Exercise kinds whose distance counts toward the endurance total. Add a kind
 * here to count it. Stair master counts (owner decision): when it logs floors,
 * they convert to distance with STAIR_FLOOR_DISTANCE_M; if it logs a distance
 * instead, that is used as is.
 */
export const COUNTED_DISTANCE_KINDS = ['walk', 'run', 'cycle', 'swim', 'row', 'stair_master'] as const;
export type CountedDistanceKind = (typeof COUNTED_DISTANCE_KINDS)[number];

/** True when an exercise kind's distance counts toward endurance. */
export function countsTowardEndurance(kind: string): boolean {
  return (COUNTED_DISTANCE_KINDS as readonly string[]).includes(kind);
}

/** A distance entry from any source: a logged set or an Apple Health import. */
export interface DistanceEntry {
  id: string;
  source: 'manual' | 'apple_health';
  /** Exercise kind, e.g. 'run'; only kinds in COUNTED_DISTANCE_KINDS count. */
  kind: string;
  /** Start time, epoch ms. */
  startMs: number;
  /** Duration in seconds, or null when unknown. */
  durationS: number | null;
  distanceM: number | null;
  /** Floors climbed (stair master); converted with STAIR_FLOOR_DISTANCE_M. */
  floors?: number | null;
}

/** An entry's distance in metres: stair-master floors are converted, everything else is as logged. */
export function entryDistanceM(e: DistanceEntry): number | null {
  if (e.kind === 'stair_master' && e.floors != null) return e.floors * STAIR_FLOOR_DISTANCE_M;
  return e.distanceM;
}

/** Imports starting within this window of a manual entry may be the same activity. */
export const DUPLICATE_START_WINDOW_MS = 15 * 60 * 1000;
/** Distances within this share of the larger one count as the same effort. */
export const DUPLICATE_DISTANCE_TOLERANCE = 0.2;

function endMs(e: DistanceEntry): number {
  return e.startMs + (e.durationS ?? 0) * 1000;
}

/**
 * Apple Health double-count rule. An Apple Health entry is a duplicate of a
 * manual entry when BOTH hold: (1) the time ranges overlap, or the starts are
 * within 15 minutes; and (2) the distances are within 20% of the larger one.
 * The manual entry wins (the client or coach typed it); the import is dropped.
 * Two manual entries, or two imports, are never merged: they are separate efforts.
 * The spec does not define this rule; it is a proposal flagged for owner approval.
 */
export function isAppleHealthDuplicate(imported: DistanceEntry, manual: DistanceEntry): boolean {
  if (imported.source !== 'apple_health' || manual.source !== 'manual') return false;
  const a = entryDistanceM(imported) ?? 0;
  const b = entryDistanceM(manual) ?? 0;
  const larger = Math.max(a, b);
  if (larger <= 0) return false;
  if (Math.abs(a - b) / larger > DUPLICATE_DISTANCE_TOLERANCE) return false;
  const closeStarts = Math.abs(imported.startMs - manual.startMs) <= DUPLICATE_START_WINDOW_MS;
  const overlaps = imported.startMs <= endMs(manual) && manual.startMs <= endMs(imported);
  return closeStarts || overlaps;
}

/** Entries with Apple Health duplicates of manual entries removed. */
export function dedupeDistanceEntries(entries: readonly DistanceEntry[]): DistanceEntry[] {
  const manual = entries.filter((e) => e.source === 'manual');
  return entries.filter((e) => e.source === 'manual' || !manual.some((m) => isAppleHealthDuplicate(e, m)));
}

/**
 * Cumulative distance in metres across all entries, any distance exercise
 * (run, walk, ride, swim, row...). Missing, negative or non-finite distances count 0.
 */
export function cumulativeDistanceM(entries: readonly DistanceEntry[]): number {
  return dedupeDistanceEntries(entries.filter((e) => countsTowardEndurance(e.kind))).reduce((sum, e) => {
    const d = entryDistanceM(e);
    return d !== null && Number.isFinite(d) && d > 0 ? sum + d : sum;
  }, 0);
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
