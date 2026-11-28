import { groupDropSets } from '../workouts/drop-sets';
import { liveExercises } from './flow';
import { addLogSet, removeLogSet } from './ops';
import type { LogBlockDoc, LogExerciseDoc, LogSetDoc, WorkoutLogDoc } from './schema';

/**
 * Deleting sets in the logger without "Are you sure?" (approved logger board, 2026-11-28): the sets go at once and an
 * Undo puts them back in their place with their numbers and ticks. A set's drops go with it. An exercise keeps at
 * least one set (removeLogSet's rule), so the last one can't be deleted.
 */

/** Sets taken out of one exercise: where they were and what they were, for Undo. */
export type RemovedSets = { logExerciseId: string; index: number; sets: LogSetDoc[] };

/** Whether removeLogSet would take this set out (false for the exercise's last set, or an unknown set). */
export function canRemoveLogSet(ex: Pick<LogExerciseDoc, 'sets'>, setId: string): boolean {
  const target = ex.sets.find((s) => s.id === setId);
  if (!target) return false;
  return target.setType === 'drop' || ex.sets.filter((s) => s.setType !== 'drop').length > 1;
}

/** What removeLogSet takes out for this set (the set and, for a working set, its drops), or null when it can't. */
export function setRemoval(ex: LogExerciseDoc, setId: string): RemovedSets | null {
  if (!canRemoveLogSet(ex, setId)) return null;
  const index = ex.sets.findIndex((s) => s.id === setId);
  let end = index + 1;
  if (ex.sets[index]!.setType !== 'drop') while (ex.sets[end]?.setType === 'drop') end += 1;
  return { logExerciseId: ex.id, index, sets: ex.sets.slice(index, end) };
}

/** Takes out what the removals name (each as setRemoval described it), in one go. Same doc when nothing changed. */
export function removeLogSets(log: WorkoutLogDoc, removed: readonly RemovedSets[], nowIso: string): WorkoutLogDoc {
  return removed.reduce((l, r) => (r.sets[0] ? removeLogSet(l, r.logExerciseId, r.sets[0].id, nowIso) : l), log);
}

/**
 * Undo: puts removed sets back where they were, with their numbers and ticks. A removal whose sets are already back
 * (or whose exercise is gone) is skipped. Same doc when nothing changed.
 */
export function restoreLogSets(log: WorkoutLogDoc, removed: readonly RemovedSets[], nowIso: string): WorkoutLogDoc {
  let changed = false;
  const blocks = log.blocks.map((b) => ({
    ...b,
    exercises: b.exercises.map((e) => {
      let sets = e.sets;
      for (const r of removed) {
        if (r.logExerciseId !== e.id || r.sets.length === 0) continue;
        if (r.sets.some((s) => sets.some((x) => x.id === s.id))) continue;
        const at = Math.min(r.index, sets.length);
        sets = [...sets.slice(0, at), ...r.sets, ...sets.slice(at)];
      }
      if (sets === e.sets) return e;
      changed = true;
      return { ...e, sets };
    }),
  }));
  return changed ? { ...log, blocks, lastActivityAt: nowIso, revision: log.revision + 1 } : log;
}

/**
 * A superset round to delete: each exercise's set in that round (1-based group index) with its drops. Null when it
 * can't go: it is the block's only round, or it would take an exercise's last set.
 */
export function roundRemoval(block: LogBlockDoc, round: number): RemovedSets[] | null {
  const out: RemovedSets[] = [];
  for (const { exercise } of liveExercises(block)) {
    const g = groupDropSets(exercise.sets)[round - 1];
    if (!g) continue;
    const r = setRemoval(exercise, g.set.id);
    if (!r) return null;
    out.push(r);
  }
  return out.length > 0 ? out : null;
}

/** Whether any set of the removal is ticked (deleting a superset round with ticked sets still asks first). */
export const removalHasTicks = (removed: readonly RemovedSets[]): boolean => removed.some((r) => r.sets.some((s) => s.completedAt !== null));

/**
 * "+ Add round" in a superset: every exercise gets sets up to one round more than the longest, so uneven exercises
 * line up again (same rule as the client app).
 */
export function addLogRound(log: WorkoutLogDoc, blockId: string, makeId: () => string, nowIso: string): WorkoutLogDoc {
  const block = log.blocks.find((b) => b.id === blockId);
  if (!block) return log;
  const live = liveExercises(block);
  const counts = live.map(({ exercise }) => groupDropSets(exercise.sets).length);
  const longest = Math.max(0, ...counts);
  let next = log;
  live.forEach(({ exercise }, i) => {
    for (let k = counts[i]!; k < longest + 1; k += 1) next = addLogSet(next, exercise.id, makeId, nowIso);
  });
  return next;
}
