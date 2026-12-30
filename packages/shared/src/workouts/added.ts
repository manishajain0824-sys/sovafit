// A workout a client added to a coming rest day (client_added_workouts). It points at the workout they picked (one they
// did before, or one from their coach) or at nothing yet ("Build my own"). These are the pure rules the phone and the
// website share: when it shows, what can be done with it, what it holds, and the words for a refusal. No network, no React.
import { diffDays, type IsoDate } from '../dates/dates';
import type { ErrorCode } from '../analytics/error-codes';
import { isCardio } from '../exercises/tracking';
import { swapLogFromPast } from '../logs/workout-swap';
import type { LogStatus, WorkoutLogDoc } from '../logs/schema';
import type { UnitsLike } from '../units/units';
import type { WorkoutBlockDoc, WorkoutDoc, WorkoutExerciseDoc, WorkoutSetDoc } from './schema';
import { formatSetTarget, formatSetsSummary } from './targets';

export type AddedSourceKind = 'past' | 'coach' | 'blank';

/** What the rules need of a row (the phone's and the web's own rows both fit). */
export type AddedWorkoutRow = { id: string; day: IsoDate; logId: string | null; removedAt?: string | null };
/** A log on this phone, perhaps not uploaded yet, that may have been started from an added workout. */
export type AddedWorkoutLog = { addedWorkoutId?: string | null | undefined; status: LogStatus };

/**
 * Whether its card shows: until its day is over and until it is started, when its log's own card takes over (so it never
 * shows twice). A saved offline copy skips the database's own rule, so the phone passes its `localLogs` too: one that
 * carries the id counts as started, except a discarded one (the workout is back to do).
 */
export function addedWorkoutVisible(row: AddedWorkoutRow, today: IsoDate, localLogs: readonly AddedWorkoutLog[] = []): boolean {
  if (row.removedAt || row.logId !== null || diffDays(today, row.day) < 0) return false;
  return !localLogs.some((l) => l.addedWorkoutId === row.id && l.status !== 'discarded');
}

/**
 * 'ready': it can be opened and moved. 'blank': "Build my own", nothing to open until the client starts it. 'deleted':
 * the workout it points at is gone, so it can only be removed.
 */
export type AddedWorkoutState = 'ready' | 'blank' | 'deleted';
export function addedWorkoutState(kind: AddedSourceKind, sourceFound: boolean): AddedWorkoutState {
  if (kind === 'blank') return 'blank';
  return sourceFound ? 'ready' : 'deleted';
}

/** Why the server refused moving or removing one (move_added_workout, remove_added_workout); null for anything else. */
export function addedWorkoutRefusal(error: { code?: string | null; hint?: string | null }): ErrorCode | null {
  if (error.hint === 'client_paused') return 'client_paused';
  if (error.hint === 'started') return 'added_started';
  if (error.hint === 'removed') return 'added_removed';
  if (error.hint === 'day') return 'added_day';
  return error.code === '42501' ? 'added_not_allowed' : null;
}

/** A past workout as the plan the client will do again: exactly what starting it copies (swapLogFromPast). */
export function addedWorkoutPlan(past: WorkoutLogDoc): Pick<WorkoutDoc, 'blocks'> {
  let n = 0;
  const again = swapLogFromPast(past, null, () => `added-${++n}`, past.startedAt);
  return {
    blocks: again.blocks.map((b): WorkoutBlockDoc => ({
      id: b.id,
      sectionId: b.sectionId,
      kind: b.kind,
      exercises: b.exercises.map((e): WorkoutExerciseDoc => ({
        id: e.id,
        exerciseId: e.exerciseId,
        exerciseName: e.exerciseName,
        trackingType: e.trackingType,
        note: null,
        eachSide: e.eachSide === true,
        weightPerSide: e.weightPerSide === true,
        // A display field the copy leaves out: the same exercise in the past log has it.
        perSide: e.perSide ?? sideOf(past, e.exerciseId),
        sets: e.sets.map((s): WorkoutSetDoc => ({
          id: s.id,
          setType: s.setType,
          targetRepsMin: s.target.repsMin,
          targetRepsMax: s.target.repsMax,
          targetWeightKg: s.target.weightKg,
          targetDurationS: s.target.durationS,
          targetDistanceM: s.target.distanceM,
          targetInclinePct: s.target.inclinePct ?? null,
          targetLevel: s.target.level ?? null,
          toFailure: s.target.toFailure,
          restSeconds: s.target.restSeconds ?? 0,
          note: null,
        })),
        substitutes: [],
      })),
    })),
  };
}
const sideOf = (past: WorkoutLogDoc, exerciseId: string) => past.blocks.flatMap((b) => b.exercises).find((e) => e.exerciseId === exerciseId)?.perSide ?? null;

/** One line of the read-only list: the exercise and its sets ("3 × 10 each side"). */
export type AddedWorkoutLine = { key: string; name: string; sets: string };

/** Its exercises to read, in order. A pick-one group is one line, with its first option's sets. */
export function addedWorkoutRows(doc: Pick<WorkoutDoc, 'blocks'>, units: UnitsLike): AddedWorkoutLine[] {
  return doc.blocks.flatMap((b) => {
    const [first] = b.exercises;
    if (b.kind === 'choice' && first) return [{ key: b.id, name: `Pick one: ${b.exercises.map((e) => e.exerciseName).join(' or ')}`, sets: setsLine(first, units) }];
    return b.exercises.map((e) => ({ key: e.id, name: e.exerciseName, sets: setsLine(e, units) }));
  });
}

/** "3 × 45 sec", "3 × 10 each side · 20 kg"; sets that differ are listed as the calendar's preview lists them. */
function setsLine(e: WorkoutExerciseDoc, units: UnitsLike): string {
  const [first] = e.sets;
  if (!first) return '';
  const count = e.sets.length;
  const opts = { weightPerSide: e.weightPerSide };
  const side = e.perSide ?? (e.eachSide ? 'side' : null);
  const targets = new Set(e.sets.map((s) => formatSetTarget(s, e.trackingType, units, opts)));
  if (targets.size > 1 || e.sets.some((s) => s.setType !== 'normal')) return formatSetsSummary(e.sets, e.trackingType, units, { ...opts, perSide: side }).text;
  const target = formatSetTarget(first, e.trackingType, units, opts);
  if (target === '—') return `${count} ${count === 1 ? 'set' : 'sets'}`;
  // The app's own target words, shortened as drawn: "10 reps" is 10 after the ×, "45 s" is "45 sec".
  const parts = target.split(' · ').map((p) => p.replace(/^([\d–]+) reps$/, '$1').replace(/^(\d+) s$/, '$1 sec'));
  if (side && !first.toFailure && (first.targetRepsMin ?? first.targetRepsMax ?? first.targetDurationS) !== null) parts[0] += ` each ${side}`;
  const line = parts.join(' · ').replace(/^To failure/, 'to failure');
  // Cardio is one session, not "1 ×".
  return isCardio(e.trackingType) && count === 1 ? line : `${count} × ${line}`;
}
