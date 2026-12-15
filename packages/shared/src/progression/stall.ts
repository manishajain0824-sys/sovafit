// Stall hint and return-from-break re-entry (workout-logic audit PR 9). Pure; nothing here changes nextSuggestion.
// The hint is advice to the coach only: it never changes a weight. The re-entry is a suggestion in the same shape as
// the progression one, so the caller can show it the same way.
import type { Units } from '../units/units';
import { countsWeightTimesReps } from '../workouts/targets';
import { PLATE, heaviest, liftedWeight, onPlates, suggestion, working, type Prescription, type ProgressionSession, type Suggestion } from './progression';

/** Sessions in a row with no progress before the coach is told the lift has stalled. */
export const STALL_SESSIONS = 3;
/** A gap longer than this (days) makes the next session a re-entry. */
export const REENTRY_GAP_DAYS = 21;
const REENTRY = 0.9;
export const STALL_HINT = 'Stalled: change rep range / swap';

const repsDone = (s: ProgressionSession): number => working(s.sets).reduce((n, x) => n + (x.completed ? (x.reps ?? 0) : 0), 0);

/** Better than the older session: a heavier top weight, or the same weight with more reps in total. */
function progressed(newer: ProgressionSession, older: ProgressionSession): boolean {
  const a = heaviest(newer);
  const b = heaviest(older);
  if (a === null || b === null) return false;
  return a > b || (a === b && repsDone(newer) > repsDone(older));
}

/**
 * "Stalled: change rep range / swap" when the last 3 sessions made no progress (neither session beat the one before:
 * not heavier, and no more total reps at the same weight), else null. Quiet when the last session was at the top of
 * the range (the weight goes up instead), when the coach typed a weight, or for lifts without weight and reps.
 */
export function stallHint(history: readonly ProgressionSession[], prescription: Prescription): string | null {
  if (!countsWeightTimesReps(prescription.trackingType)) return null;
  const planned = working(prescription.sets);
  if (planned.some((s) => s.weightKg !== null)) return null;
  const recent = history.slice(0, STALL_SESSIONS);
  if (recent.length < STALL_SESSIONS || recent.some((s) => heaviest(s) === null)) return null;
  const tops = planned.map((s) => s.repsMax ?? s.repsMin);
  if (tops.length === 0 || tops.some((t) => t === null)) return null;
  const last = working(recent[0]!.sets);
  if (last.length > 0 && last.every((x, n) => x.completed && x.reps !== null && x.reps >= tops[Math.min(n, tops.length - 1)]!)) return null;
  return progressed(recent[0]!, recent[1]!) || progressed(recent[1]!, recent[2]!) ? null : STALL_HINT;
}

/**
 * First session after more than 3 weeks away: -10% of the last session's heaviest weight, rounded to the nearest
 * plate step (same rounding as the miss-twice deload). Null with no dated history, a gap of 21 days or less, a
 * coach-typed weight, or when -10% would not drop a plate.
 */
export function reentrySuggestion(
  history: readonly ProgressionSession[],
  prescription: Prescription,
  units: Units,
  now: Date,
): Suggestion | null {
  if (!countsWeightTimesReps(prescription.trackingType)) return null;
  if (working(prescription.sets).some((s) => s.weightKg !== null)) return null;
  const last = history[0];
  const ended = last?.endedAt ? Date.parse(last.endedAt) : NaN;
  if (!last || Number.isNaN(ended) || now.getTime() - ended <= REENTRY_GAP_DAYS * 86400000) return null;
  const fromWeightKg = heaviest(last);
  if (fromWeightKg === null) return null;
  const from = onPlates(fromWeightKg, units);
  const to = Math.round((from * REENTRY) / PLATE[units]) * PLATE[units];
  if (to <= 0 || to >= from || to >= liftedWeight(fromWeightKg, units)) return null;
  return suggestion('down', fromWeightKg, to, units, prescription);
}
